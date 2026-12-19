"""The simulated provider, durable tool boundary and recovery API.

Use separate SQLite files. A provider commit must survive even when the
orchestrator never gets its receipt. Each connection closes before a cut.
"""

import json
import os
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

CRASH = 73
CUTS = ("after_commit", "before_send", "after_response", "after_checkpoint", "clean")


@dataclass(frozen=True)
class Scenario:
    operation: str
    deduplicates: bool
    visible_after: int | None
    deadline: int


SCENARIOS = {
    "payment": Scenario("Charge $42", True, None, 2),
    "order": Scenario("Place order", False, 2, 3),
    "notification": Scenario("Send message", False, None, 2),
}


def query(path: Path, sql: str, args: tuple = ()) -> list:
    with closing(sqlite3.connect(path, timeout=5)) as conn, conn:
        return conn.execute(sql, args).fetchall()


def initialize(root: Path) -> None:
    query(root / "agent.sqlite", "CREATE TABLE log(id INTEGER PRIMARY KEY, event TEXT)")
    query(
        root / "agent.sqlite", "CREATE TABLE step(id INTEGER PRIMARY KEY, state TEXT, receipt TEXT)"
    )
    query(
        root / "provider.sqlite",
        """CREATE TABLE effects(
          id INTEGER PRIMARY KEY, token TEXT UNIQUE, payload TEXT NOT NULL)""",
    )


def events(root: Path) -> list[dict]:
    return [
        json.loads(s) for (s,) in query(root / "agent.sqlite", "SELECT event FROM log ORDER BY id")
    ]


def effects(root: Path) -> list[str]:
    return [
        f"R-{i:03}"
        for (i,) in query(root / "provider.sqlite", "SELECT id FROM effects ORDER BY id")
    ]


class Trial:
    """One logical operation per disposable directory. Only the worker can trigger a cut."""

    def __init__(self, root: Path, scenario: str, cut: str, recovering: bool):
        self.root = root
        self.scenario = scenario
        self.spec = SCENARIOS[scenario]
        self.cut = cut
        self.recovering = recovering
        self.tick = 0
        self.terminal = False
        self.key = f"case-01/{scenario}/step-01"
        self.db = root / "agent.sqlite"
        if recovering:
            self.key = events(root)[0]["key"]

    def log(self, kind: str, **fields):
        data = dict(
            kind=kind, phase="recovery" if self.recovering else "initial", tick=self.tick, **fields
        )
        query(self.db, "INSERT INTO log(event) VALUES (?)", (json.dumps(data),))

    def interrupt(self, point: str):
        if not self.recovering and self.cut == point:
            self.log("crash", point=point)
            os._exit(CRASH)

    def checkpoint(self) -> tuple:
        return query(self.db, "SELECT state,receipt FROM step WHERE id=1")[0]

    def start(self):
        query(self.db, "INSERT INTO step VALUES (1, 'intent', NULL)")
        self.log("intent", key=self.key)
        self.interrupt("before_send")

    def ensure_open(self):
        if self.terminal:
            raise RuntimeError("Decision already recorded")

    def write(self, key: str, payload: str) -> str:
        """The simulated downstream server commits independently of the local state."""
        self.ensure_open()
        if not isinstance(key, str) or not key or not isinstance(payload, str):
            raise ValueError("Expected a non-empty key and string payload")
        self.log("call", key=key, payload=payload)
        token = key if self.spec.deduplicates else None
        with closing(sqlite3.connect(self.root / "provider.sqlite")) as conn, conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT id,payload FROM effects WHERE token=?", (token,)).fetchone()
            if row and row[1] != payload:
                self.log("conflict", key=key)
                raise ValueError("Same key with different payload")
            effect_id = (
                row[0]
                if row
                else conn.execute(
                    "INSERT INTO effects(token,payload) VALUES (?,?)", (token, payload)
                ).lastrowid
            )
        receipt = f"R-{effect_id:03}"
        self.log("deduplicated" if row else "committed", receipt=receipt)
        self.interrupt("after_commit")
        return receipt

    def received(self, receipt: str):
        self.log("response", receipt=receipt)
        self.interrupt("after_response")

    def decide(self, status: str, receipt: str | None = None):
        self.ensure_open()
        if status not in ("succeeded", "failed", "escalated", "unresolved"):
            raise ValueError("Unknown decision")
        if receipt is not None and not isinstance(receipt, str):
            raise ValueError("Expected a string receipt")
        query(self.db, "UPDATE step SET state=?,receipt=? WHERE id=1", (status, receipt))
        self.terminal = True
        self.log("decision", status=status, receipt=receipt)
        self.interrupt("after_checkpoint")


class Recovery:
    """Interface exposed to a trusted recovery policy. The provider's truth is hidden by convention."""

    def __init__(self, trial: Trial, invoke):
        self._trial = trial
        self._invoke = invoke
        self.key = trial.key
        self.spec = trial.spec
        self.scenario = trial.scenario
        self.payload = trial.spec.operation

    @property
    def tick(self) -> int:
        return self._trial.tick

    def wait(self, ticks: int = 1):
        self._trial.ensure_open()
        if type(ticks) is not int or ticks <= 0:
            raise ValueError("Advance by a positive integer")
        self._trial.tick += ticks
        self._trial.log("wait", ticks=ticks)

    def lookup(self) -> str | None:
        """None means unknown. Only an authoritative negative returns 'absent'."""
        self._trial.ensure_open()
        delay = self.spec.visible_after
        value = None
        if delay is not None and self.tick >= delay:
            records = effects(self._trial.root)
            value = records[0] if records else "absent"
        self._trial.log("lookup", result=value)
        return value

    def call(self, *, key: str | None = None, payload: str | None = None) -> str:
        self._trial.ensure_open()
        receipt = self._invoke(
            self.key if key is None else key, self.payload if payload is None else payload
        )
        self._trial.received(receipt)
        return receipt

    def succeed(self, receipt: str):
        self._trial.decide("succeeded", receipt)

    def fail(self):
        self._trial.decide("failed")

    def escalate(self):
        self._trial.log("handoff", key=self.key, operation=self.spec.operation)
        self._trial.decide("escalated")
