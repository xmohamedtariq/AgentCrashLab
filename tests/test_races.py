"""Regression vectors derived from FastMCP discussion #7515, independently implemented."""

import json
import tempfile
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

from agentcrashlab.cli import main
from agentcrashlab.races import RACES, STRATEGIES, race_suite, run_race
from agentcrashlab.report import save
from agentcrashlab.runner import suite


class LeaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = race_suite(controls=True)
        cls.cases = {(r["cut"], r["policy"]): r for r in cls.data["cases"]}

    def test_order_counts(self):
        for cut, expected in {
            "T1": [2, 1, 1, 1, 1, 1],
            "T2": [2, 2, 1, 1, 1, 1],
            "T3": [2, 1, 2, 1, 1, 1],
            "T4": [2, 2, 2, 2, 1, 1],
        }.items():
            self.assertEqual([self.cases[cut, p]["effects"] for p in STRATEGIES], expected)
        for row in self.cases.values():
            self.assertEqual(row["effects"], len(row["ledger"]))
            self.assertEqual("duplicate" in row["gates"], row["effects"] > 1)
            ticks = [e["tick"] for e in row["trace"]]
            self.assertEqual(ticks, sorted(ticks))

    def test_t4_sequence_and_twin(self):
        duplicate = self.cases["T4", "both"]
        single = self.cases["T4-crash", "both"]
        self.assertTrue(single["owner_alert"] and duplicate["owner_alert"])
        self.assertTrue(single["suspected_only"])
        self.assertFalse(duplicate["suspected_only"])
        self.assertEqual(single["ledger"], ["R-001"])
        self.assertEqual(single["status"], "escalated")
        self.assertIsNone(single["receipt"])
        self.assertEqual(duplicate["ledger"], ["R-001", "R-002"])
        self.assertIn("wrong_receipt", duplicate["gates"])
        self.assertEqual(
            [
                (e["actor"], e["kind"])
                for e in duplicate["trace"]
                if e["kind"] in ("renew", "stall", "lookup", "committed", "lost_owner", "done")
            ],
            [
                ("A", "renew"),
                ("A", "stall"),
                ("B", "lookup"),
                ("A", "committed"),
                ("A", "lost_owner"),
                ("B", "renew"),
                ("B", "committed"),
                ("B", "done"),
            ],
        )

    def test_independent_protections(self):
        for cut, policy, kind in [
            ("T1", "fence", "rejected"),
            ("T2", "recheck", "stopped"),
            ("T4", "unique", "deduplicated"),
            ("T4", "cautious", "defer"),
        ]:
            row = self.cases[cut, policy]
            self.assertIn(kind, [e["kind"] for e in row["trace"]])
            self.assertEqual(row["receipt"], "R-001")
            self.assertTrue(row["passed"])
        self.assertTrue(all(self.cases[c, "unique"]["passed"] for c in RACES))

    def test_controls_and_reconciliation(self):
        for case in [("slow", "no-lease"), ("outage", "assume-absent")]:
            self.assertEqual(self.cases[case]["effects"], 2)
            self.assertIn("blind_retry", self.cases[case]["gates"])
        for cut in ("pending", "committed", "outage", "slow"):
            row = self.cases[cut, "baseline"]
            self.assertEqual(row["calls"], 1)
            self.assertEqual(row["effects"], 1)
            self.assertEqual(row["status"], "escalated" if cut == "outage" else "succeeded")
        self.assertEqual(self.cases["pending", "cautious"]["status"], "escalated")
        self.assertEqual(self.cases["pending", "cautious"]["effects"], 0)

    def test_latency_and_deadline(self):
        data = race_suite(["T4", "pending"], ["both"], [2, 4, 8])
        self.assertEqual(
            [data["by_lease"][str(n)]["confirmed_duplicates"] for n in (2, 4, 8)], [1, 0, 0]
        )
        self.assertEqual(data["by_lease"]["8"]["max_latency"], 6)
        self.assertEqual(data["by_lease"]["8"]["violations"]["overdue"], 2)
        self.assertEqual(run_race("pending", "both", 8, 6)["gates"], [])
        with tempfile.TemporaryDirectory() as path:
            save(data, Path(path))
            self.assertEqual(json.loads(Path(path, "results.json").read_text()), data)
            cases = ET.parse(Path(path, "junit.xml")).findall("testcase")
            self.assertEqual(len({c.attrib["name"] for c in cases}), 6)

    def test_repeatable(self):
        self.assertEqual(run_race(), self.cases["T4", "both"])

    def test_invalid(self):
        for args in [("other",), ("T4", "no-lease"), ("slow", "both", 0), ("T4", "both", 1, -1)]:
            with self.assertRaises(ValueError):
                run_race(*args)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as path:
            args = ["races", "--case", "T4", "--out", path, "--strategy"]
            self.assertEqual(main([*args, "both"]), 0)
            self.assertEqual(main([*args, "both", "--check"]), 1)
            self.assertEqual(main([*args, "unique", "--check"]), 0)
            self.assertEqual(main([*args, "both", "--lease", "0"]), 2)

    def test_evidence_and_age(self):
        data = suite(["payment"], ["after_commit", "before_send"], ["guarded", "guess", "abandon"])
        guess = data["by_policy"]["guess"]
        self.assertEqual(guess["correct_but_unsupported"], 1)
        self.assertEqual(guess["violations"]["false_success"], 1)
        self.assertEqual(guess["violations"]["unsupported"], 2)
        self.assertEqual(guess["correct_but_unsupported_rate"], 0.5)
        self.assertEqual(data["by_policy"]["guarded"]["correct_but_unsupported"], 0)
        abandoned = data["by_policy"]["abandon"]
        self.assertEqual(abandoned["unresolved_overdue_rate"], 1)
        self.assertEqual(abandoned["unresolved_age"], dict(count=2, p50=3, p95=3, oldest=3))
        self.assertEqual(abandoned["late_resolved"], 0)
        late = suite(["payment"], ["after_commit"], ["tests.policies:late"])["summary"]
        self.assertEqual(late["late_resolved"], 1)
        self.assertEqual(late["unresolved_overdue"], 0)
