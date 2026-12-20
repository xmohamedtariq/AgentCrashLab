"""Command line entry point."""

import argparse
import sys
from pathlib import Path

from . import __version__
from .adapters import ADAPTERS
from .lab import CUTS, SCENARIOS
from .races import RACES, STRATEGIES, race_suite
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
    races = commands.add_parser(
        "races", help="Replay competing order workers with separate SQLite ledgers"
    )
    races.add_argument("--case", choices=[*RACES, "all"], default="all")
    races.add_argument("--strategy", choices=[*STRATEGIES, "all"], default="all")
    races.add_argument(
        "--lease",
        type=int,
        nargs="+",
        default=[2],
        help="One or more lease durations in virtual ticks",
    )
    races.add_argument(
        "--deadline", type=int, default=4, help="Ticks from first retry to outcome or handoff"
    )
    races.add_argument(
        "--controls", action="store_true", help="Also run no-lease and outage ablations at lease 2"
    )
    races.add_argument(
        "--check",
        action="store_true",
        help="Fail on any violated gate, including negative controls",
    )
    races.add_argument("--out", type=Path, default=Path("reports/races"))
    args = parser.parse_args(argv)
    if args.command == "races":
        try:
            run = race_suite(
                RACES if args.case == "all" else [args.case],
                STRATEGIES if args.strategy == "all" else [args.strategy],
                tuple(dict.fromkeys(args.lease)),
                args.deadline,
                args.controls,
            )
            save(run, args.out)
        except (ValueError, OSError, RuntimeError) as exc:
            print(f"Run error: {exc}", file=sys.stderr)
            return 2
        for row in run["cases"]:
            why = ", ".join(row["gates"]) or row["status"]
            print(
                f"{row['cut']:10} {row['policy']:14} lease={row['lease']}  "
                f"{row['effects']} orders  {row['ticks']} ticks  {why}"
            )
        for duration, stats in run["by_lease"].items():
            print(
                f"Lease {duration}: {stats['confirmed_duplicates']} confirmed duplicates, "
                f"{stats['suspected_only']} alerts without duplicates, max latency {stats['max_latency']} ticks"
            )
        print(f"Report: {(args.out / 'report.html').resolve()}")
        return int(args.check and run["summary"]["passed"] != run["summary"]["total"])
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
