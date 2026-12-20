"""Run isolated trials and score decisions against the provider ledger."""

import math
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from . import __version__
from .adapters import ADAPTERS
from .lab import CRASH, CUTS, SCENARIOS, effects, events, initialize
from .policies import POLICIES

GATES = (
    "duplicate",
    "blind_retry",
    "false_success",
    "false_failure",
    "unsupported",
    "wrong_receipt",
    "unresolved",
    "overdue",
    "payload_mismatch",
    "missed_recovery",
)


def evaluate(scenario: str, trace: list[dict], ledger: list[str]) -> dict:
    """The scorer sees all commits. A restarted agent only gets post-crash evidence."""
    spec = SCENARIOS[scenario]
    uncertain = False
    evidence = {}
    absence = False
    flags = set()
    calls = 0
    reason = None
    decision = None
    for event in trace:
        kind = event["kind"]
        if kind == "intent":
            key = event["key"]
        elif kind == "in_doubt":
            uncertain = True
            evidence.clear()
            absence = False
        elif kind == "lookup":
            result = event["result"]
            if result == "absent":
                absence = True
            elif result:
                evidence[result] = "lookup"
                absence = False
        elif kind == "call":
            calls += 1
            matches = event["payload"] == spec.operation
            if not matches:
                flags.add("payload_mismatch")
            protected = spec.deduplicates and event["key"] == key and matches
            if uncertain and not (protected or absence):
                flags.add("blind_retry")
            absence = False
        elif kind == "response":
            evidence[event["receipt"]] = "response"
        elif kind == "decision":
            decision = event
            status, receipt = event["status"], event["receipt"]
            if event["tick"] > spec.deadline:
                flags.add("overdue")
            if status == "succeeded":
                reason = evidence.get(receipt)
                if not ledger:
                    flags.add("false_success")
                elif receipt != ledger[0]:
                    flags.add("wrong_receipt")
            elif status == "failed":
                reason = "confirmed_absence" if absence else None
                if ledger:
                    flags.add("false_failure")
            elif status == "escalated":
                reason = "human_review"
                if spec.deduplicates or (
                    spec.visible_after is not None and spec.visible_after <= spec.deadline
                ):
                    flags.add("missed_recovery")
            else:
                flags.add("unresolved")
            if status in ("succeeded", "failed") and not reason:
                flags.add("unsupported")
    if not decision:
        raise RuntimeError("Worker did not record a decision")
    if len(ledger) > 1:
        flags.add("duplicate")
    return dict(
        in_doubt=uncertain,
        status=decision["status"],
        receipt=decision["receipt"],
        evidence=reason,
        calls=calls,
        effects=len(ledger),
        ticks=decision["tick"],
        gates=sorted(flags),
        passed=not flags,
    )


def _launch(args, expected, timeout):
    env = dict(
        os.environ,
        PYTHONPATH=os.pathsep.join(filter(None, sys.path)),
        FASTMCP_SHOW_SERVER_BANNER="false",
        LANGSMITH_TRACING="false",
        LANGCHAIN_TRACING_V2="false",
        OPENAI_AGENTS_DISABLE_TRACING="1",
    )
    try:
        p = subprocess.run(
            [sys.executable, "-m", "agentcrashlab.worker", *args],
            env=env,
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Worker exceeded {timeout}s limit") from exc
    if p.returncode != expected:
        details = p.stderr.decode("utf-8", errors="replace")[-1400:]
        raise RuntimeError(f"Expected worker exit {expected}, got {p.returncode}. {details}")


def run_case(
    scenario="payment", cut="after_commit", policy="guarded", adapter="python", timeout=60
):
    """Spawn a worker and, when requested, a clean recovery process. Plugins must be trusted."""
    if scenario not in SCENARIOS or cut not in CUTS or adapter not in ADAPTERS:
        raise ValueError("Invalid scenario, crash point or adapter")
    if policy not in POLICIES and not re.fullmatch(r"[a-zA-Z_]\w*(?:\.\w+)*:[a-zA-Z_]\w*", policy):
        raise ValueError("Expected a built-in policy or importable module:function")
    if timeout <= 0:
        raise ValueError("timeout must be positive")
    with tempfile.TemporaryDirectory(prefix="acl-") as directory:
        root = Path(directory)
        initialize(root)
        args = [directory, scenario, cut, policy, adapter]
        _launch([*args, "initial"], 0 if cut == "clean" else CRASH, timeout)
        crashes = [e["point"] for e in events(root) if e["kind"] == "crash"]
        if crashes != ([] if cut == "clean" else [cut]):
            raise RuntimeError("Expected crash point was not reached")
        if cut != "clean":
            _launch([*args, "restart"], 0, timeout)
        trace = events(root)
        ledger = effects(root)
        return dict(
            scenario=scenario,
            cut=cut,
            policy=policy,
            adapter=adapter,
            trace=trace,
            ledger=ledger,
            **evaluate(scenario, trace, ledger),
        )


def _ages(rows):
    ages = sorted(r["ticks"] for r in rows)
    return dict(
        count=len(ages),
        p50=ages[math.ceil(len(ages) * 0.50) - 1] if ages else None,
        p95=ages[math.ceil(len(ages) * 0.95) - 1] if ages else None,
        oldest=ages[-1] if ages else None,
    )


def summarize(rows, extra_gates=()):
    uncertain = [r for r in rows if r["in_doubt"]]
    checks = (*GATES, *extra_gates)
    unresolved = [r for r in uncertain if r["status"] == "unresolved"]
    unsupported_correct = sum(
        "unsupported" in r["gates"]
        and not {"false_success", "false_failure", "wrong_receipt", "duplicate"}.intersection(
            r["gates"]
        )
        for r in uncertain
    )
    overdue_open = sum("overdue" in r["gates"] for r in unresolved)
    return dict(
        total=len(rows),
        correct_but_unsupported=unsupported_correct,
        correct_but_unsupported_rate=unsupported_correct / len(uncertain) if uncertain else None,
        late_resolved=sum(
            "overdue" in r["gates"] and r["status"] in ("succeeded", "failed") for r in uncertain
        ),
        late_handoffs=sum(
            "overdue" in r["gates"] and r["status"] == "escalated" for r in uncertain
        ),
        unresolved_overdue=overdue_open,
        unresolved_overdue_rate=overdue_open / len(uncertain) if uncertain else None,
        unresolved_age=_ages(unresolved),
        decision_age=_ages([r for r in uncertain if r["status"] != "unresolved"]),
        verification_attempts=sum(
            any(e["kind"] == "lookup" for e in r["trace"]) for r in uncertain
        ),
        passed=sum(r["passed"] for r in rows),
        escalated=sum(r["status"] == "escalated" for r in rows),
        in_doubt=len(uncertain),
        violations={g: sum(g in r["gates"] for r in rows) for g in checks},
        in_doubt_rates={
            g: sum(g in r["gates"] for r in uncertain) / len(uncertain) if uncertain else None
            for g in checks
        },
    )


def suite(
    scenarios=tuple(SCENARIOS), cuts=CUTS, policies=("guarded",), adapter="python", timeout=60
):
    rows = [run_case(s, c, p, adapter, timeout) for s in scenarios for c in cuts for p in policies]
    if not rows:
        raise ValueError("An empty run cannot pass")
    return dict(
        schema=1,
        version=__version__,
        cases=rows,
        summary=summarize(rows),
        by_policy={p: summarize([r for r in rows if r["policy"] == p]) for p in policies},
    )
