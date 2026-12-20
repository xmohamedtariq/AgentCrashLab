"""Deterministic lease races. Two live workers, independent provider, virtual clock."""

import multiprocessing
import os
import sqlite3
import tempfile
from contextlib import ExitStack, closing, contextmanager
from pathlib import Path

from . import __version__
from .lab import CRASH, query
from .runner import summarize

RACES = ("T1", "T2", "T3", "T4", "T4-crash", "pending", "committed", "outage", "slow")
STRATEGIES = ("baseline", "fence", "recheck", "both", "unique", "cautious")
# Negative controls isolate the two unsafe shortcuts from the original discussion.
CONTROLS = {"no-lease": "slow", "assume-absent": "outage"}
REF = "order-42"


def _initialize(root, unique):
    query(
        root / "agent.db",
        """CREATE TABLE step(
        ref TEXT PRIMARY KEY, owner TEXT, generation INTEGER, expires INTEGER, receipt TEXT)""",
    )
    query(
        root / "provider.db",
        """CREATE TABLE orders(
        id INTEGER PRIMARY KEY, ref TEXT, generation INTEGER, actor TEXT)""",
    )
    if unique:
        query(root / "provider.db", "CREATE UNIQUE INDEX once_per_ref ON orders(ref)")


def _write(path, actor, generation, strategy):
    """The provider serializes token validation and commit in the same transaction."""
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        highest = db.execute("SELECT max(generation) FROM orders WHERE ref=?", (REF,)).fetchone()[0]
        if strategy in ("fence", "both", "unique") and highest and generation < highest:
            return "rejected", None
        cursor = db.execute(
            "INSERT INTO orders(ref,generation,actor) VALUES (?,?,?) ON CONFLICT DO NOTHING",
            (REF, generation, actor),
        )
        if cursor.rowcount == 0:
            existing = db.execute("SELECT id FROM orders WHERE ref=?", (REF,)).fetchone()[0]
            return "deduplicated", f"R-{existing:03}"
        return "committed", f"R-{cursor.lastrowid:03}"


def _worker(pipe, root, actor, strategy, lease):
    agent, provider = root / "agent.db", root / "provider.db"
    generation = 1 if actor == "A" else 2
    while True:
        try:
            op, tick, value = pipe.recv()
        except EOFError:
            return
        if op == "stop":
            return
        if op == "crash":
            os._exit(CRASH)
        if op == "start":
            query(agent, "INSERT INTO step VALUES (?,?,1,?,NULL)", (REF, actor, tick + lease))
            result = lease
        elif op == "read":
            result = query(agent, "SELECT expires,receipt FROM step WHERE ref=?", (REF,))[0]
        elif op == "lookup":
            rows = query(provider, "SELECT id FROM orders WHERE ref=? ORDER BY id", (REF,))
            result = f"R-{rows[0][0]:03}" if rows else "absent"
        elif op == "take":
            result = bool(
                query(
                    agent,
                    """UPDATE step SET owner=?,generation=2,expires=?
                WHERE ref=? AND owner='A' AND generation=1 AND receipt IS NULL
                AND (expires<=? OR ?) RETURNING owner""",
                    (actor, tick + lease, REF, tick, strategy == "no-lease"),
                )
            )
        elif op in ("renew", "done"):
            field = "expires" if op == "renew" else "receipt"
            result = bool(
                query(
                    agent,
                    f"""UPDATE step SET {field}=?
                WHERE ref=? AND owner=? AND generation=? AND receipt IS NULL RETURNING owner""",
                    (tick + lease if op == "renew" else value, REF, actor, generation),
                )
            )
        elif op == "call":
            result = _write(provider, actor, generation, strategy)
        else:
            raise ValueError(op)
        pipe.send(result)


@contextmanager
def _process(root, actor, strategy, lease):
    ctx = multiprocessing.get_context("spawn")
    parent, child = ctx.Pipe()
    worker = ctx.Process(target=_worker, args=(child, root, actor, strategy, lease))
    worker.start()
    child.close()

    def command(op, tick, value=None):
        try:
            parent.send((op, tick, value))
            if op == "crash":
                worker.join(15)
                if worker.exitcode != CRASH:
                    raise RuntimeError(f"{actor} did not reach the requested crash")
                return None
            if not parent.poll(15):
                raise RuntimeError(f"{actor} timed out at {op}")
            return parent.recv()
        except (EOFError, OSError) as exc:
            raise RuntimeError(f"{actor} exited unexpectedly at {op}") from exc

    try:
        yield command
    finally:
        parent.close()
        worker.join(2)
        if worker.is_alive():
            worker.kill()
            worker.join()
        worker.close()


def _schedule(workers, cut, strategy, lease):
    trace = []

    def log(actor, tick, kind, value=""):
        trace.append(dict(actor=actor, tick=tick, kind=kind, value=value))

    def call(actor, tick, crash=False):
        send = workers[actor]
        log(actor, tick, "call", REF)
        kind, receipt = send("call", tick)
        log(actor, tick, kind, receipt or "stale token")
        if crash:
            send("crash", tick)
            log(actor, tick, "crash", "before done")
        elif receipt:
            stored = send("done", tick, receipt)
            log(actor, tick, "done" if stored else "lost_owner", receipt)

    recheck = strategy in ("recheck", "both", "unique")

    def renew(actor, tick):
        if not recheck:
            return True
        ok = workers[actor]("renew", tick)
        log(
            actor,
            tick,
            "renew" if ok else "stopped",
            f"until {tick + lease}" if ok else "lost lease",
        )
        return ok

    a, b = workers["A"], workers["B"]
    log("A", 0, "pending", f"until {a('start', 0)}")
    dead = cut in ("pending", "committed", "outage")
    prechecked = cut in ("T3", "T4", "T4-crash")
    if cut == "pending":
        a("crash", 0)
        log("A", 0, "crash", "before send")
    elif dead:
        call("A", 0, crash=True)
    else:
        if prechecked:
            renew("A", 0)
        log("A", 0, "stall", "after check" if prechecked and recheck else "before send")

    def resume():
        log("A", 3, "resume")
        if prechecked or renew("A", 3):
            call("A", 3)

    tick = 1 if cut == "slow" else 2
    expiry, _ = b("read", tick)
    if tick < expiry and strategy != "no-lease":
        log("B", tick, "backoff", f"until {expiry}")
        if not dead:
            resume()
            log("B", max(3, expiry), "restored", b("read", max(3, expiry))[1])
            return trace
        tick = expiry

    log("B", tick, "in_doubt", REF)
    found = None if cut == "outage" else b("lookup", tick)
    log("B", tick, "lookup", found or "unavailable")
    if found is None and strategy != "assume-absent":
        log("B", tick, "handoff", "lookup unavailable")
        return trace
    if not b("take", tick):
        raise RuntimeError("Unexpected failed takeover")
    log("B", tick, "takeover", f"until {tick + lease}")
    if found and found != "absent":
        if not b("done", tick, found):
            raise RuntimeError("Cannot save reconciled receipt")
        log("B", tick, "done", found)
        return trace
    if strategy == "cautious":
        log("B", tick, "defer", "no unique key")
        if not dead:
            resume()
        now = 4 if not dead else tick + 2
        evidence = b("lookup", now)
        log("B", now, "lookup", evidence)
        if evidence == "absent":
            log("B", now, "handoff", "prior send possible")
        else:
            if not b("done", now, evidence):
                raise RuntimeError("Cannot save late receipt")
            log("B", now, "done", evidence)
        return trace

    early = cut in ("T2", "T4", "T4-crash")
    if early:
        resume()
    now = tick if dead else 3
    if cut == "T4-crash":
        b("crash", now)
        log("B", now, "crash", "before send")
        log("R", now + 1, "handoff", "owner crashed")
    elif renew("B", now):
        call("B", now)
    if not dead and not early:
        resume()
    return trace


def run_race(cut="T4", strategy="both", lease=2, deadline=4):
    if cut not in RACES or (strategy not in STRATEGIES and CONTROLS.get(strategy) != cut):
        raise ValueError("Invalid schedule or control")
    if any(type(n) is not int or not 1 <= n <= 100000 for n in (lease, deadline)):
        raise ValueError("Lease and deadline must be positive ticks up to 100000")
    with tempfile.TemporaryDirectory(prefix="acl-race-") as directory, ExitStack() as stack:
        root = Path(directory)
        _initialize(root, strategy == "unique")
        workers = {
            name: stack.enter_context(_process(root, name, strategy, lease)) for name in "AB"
        }
        trace = _schedule(workers, cut, strategy, lease)
        ledger = [
            f"R-{i:03}" for (i,) in query(root / "provider.db", "SELECT id FROM orders ORDER BY id")
        ]
        receipt = query(root / "agent.db", "SELECT receipt FROM step")[0][0]
    kinds = [e["kind"] for e in trace]
    handoff = "handoff" in kinds
    status = "escalated" if handoff else "succeeded" if receipt else "unresolved"
    latency = trace[-1]["tick"] - (1 if cut == "slow" else 2)
    flags = []
    if len(ledger) > 1:
        flags.append("duplicate")
    retried = any(e["actor"] == "B" and e["kind"] == "call" for e in trace)
    if retried and (
        "backoff" not in kinds
        and cut == "slow"
        and lease > 1
        or not any(e["kind"] == "lookup" and e["value"] == "absent" for e in trace)
    ):
        flags.append("blind_retry")
    # Even a lucky ordering cannot certify a replay when the old writer can still commit.
    exposed = retried and "stall" in kinds and strategy != "unique" and "stopped" not in kinds
    if exposed and "rejected" not in kinds:
        flags.append("unsafe_takeover")
    if receipt and receipt not in ledger:
        flags.append("false_success")
    if receipt and ledger and receipt != ledger[0]:
        flags.append("wrong_receipt")
    if status == "unresolved":
        flags.append("unresolved")
    if latency > deadline:
        flags.append("overdue")
    signal = "lost_owner" in kinds
    return dict(
        scenario="order",
        cut=cut,
        policy=strategy,
        adapter="multiprocess",
        trace=trace,
        ledger=ledger,
        receipt=receipt,
        status=status,
        effects=len(ledger),
        calls=kinds.count("call"),
        evidence="human_review" if handoff else "checkpoint" if receipt else None,
        in_doubt="in_doubt" in kinds,
        ticks=latency,
        lease=lease,
        deadline=deadline,
        owner_alert=signal,
        retry_exposure=exposed,
        suspected_only=signal and len(ledger) <= 1,
        confirmed_duplicate=len(ledger) > 1,
        gates=sorted(flags),
        passed=not flags,
    )


def race_suite(cuts=RACES, strategies=STRATEGIES, leases=(2,), deadline=4, controls=False):
    rows = [
        run_race(c, s, duration, deadline) for duration in leases for c in cuts for s in strategies
    ]
    if controls:
        rows.extend(run_race(c, s, 2, deadline) for s, c in CONTROLS.items())
    if not rows:
        raise ValueError("An empty run cannot pass")

    def stats(group):
        return dict(
            **summarize(group, extra_gates=("unsafe_takeover",)),
            exposed_retries=sum(r["retry_exposure"] for r in group),
            owner_alerts=sum(r["owner_alert"] for r in group),
            suspected_only=sum(r["suspected_only"] for r in group),
            confirmed_duplicates=sum(r["confirmed_duplicate"] for r in group),
            max_latency=max(r["ticks"] for r in group),
        )

    return dict(
        schema=2,
        version=__version__,
        kind="races",
        cases=rows,
        summary=stats(rows),
        by_policy={
            p: stats([r for r in rows if r["policy"] == p])
            for p in dict.fromkeys(r["policy"] for r in rows)
        },
        by_lease={
            str(duration): stats([r for r in rows if r["lease"] == duration])
            for duration in dict.fromkeys(r["lease"] for r in rows)
        },
    )
