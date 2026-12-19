"""Command line entry point."""

import argparse
import sys
from pathlib import Path

from . import __version__
from .adapters import ADAPTERS
from .lab import CUTS, SCENARIOS
from .report import save
from .runner import suite


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="agentcrashlab", description="Test recovery after a tool commits."
    )
    parser.add_argument("--version", action="version", version=__version__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name, description in (
        ("demo", "Compare unsafe and guarded recovery (illustrative)"),
        ("test", "Run one policy and fail CI on violations"),
    ):
        p = commands.add_parser(name, help=description)
        p.add_argument("--scenario", choices=[*SCENARIOS, "all"], default="all")
        p.add_argument("--cut", choices=[*CUTS, "all"], default="all")
        p.add_argument("--adapter", choices=ADAPTERS, default="python")
        p.add_argument("--timeout", type=int, default=60, help="Seconds per worker")
        p.add_argument("--out", type=Path, default=Path("reports") / name)
        if name == "test":
            p.add_argument(
                "--policy",
                default="guarded",
                help="guarded, naive, guess, abandon or a trusted module:function",
            )
    args = parser.parse_args(argv)
    demo = args.command == "demo"
    policies = ("naive", "guarded") if demo else (args.policy,)
    print(f"AgentCrashLab {__version__}   /   {args.adapter}   /   synthetic data", flush=True)
    try:
        run = suite(
            tuple(SCENARIOS) if args.scenario == "all" else (args.scenario,),
            CUTS if args.cut == "all" else (args.cut,),
            policies,
            args.adapter,
            args.timeout,
        )
        save(run, args.out)
    except (ValueError, OSError, RuntimeError) as exc:
        print(f"Run error: {exc}", file=sys.stderr)
        return 2
    for row in run["cases"]:
        why = ", ".join(row["gates"]) or row["status"]
        outcome = "PASS" if row["passed"] else "FAIL"
        print(
            f"{outcome}  {row['scenario']:13} {row['cut']:17} {row['policy']:9} "
            f"{row['calls']} calls / {row['effects']} effects   {why}"
        )
    for name, s in run["by_policy"].items():
        print(
            f"{name}: {s['passed']}/{s['total']} passed | {s['escalated']} escalated | "
            f"{s['in_doubt']} entered IN_DOUBT"
        )
    print(f"Report: {(args.out / 'report.html').resolve()}")
    if demo:
        print("Comparison only. Use 'test' to enforce the gates.")
        return 0
    return int(run["summary"]["passed"] != run["summary"]["total"])
