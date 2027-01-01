import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

from agentcrashlab.lab import CUTS, SCENARIOS, Trial, effects, initialize
from agentcrashlab.report import save
from agentcrashlab.runner import run_case, suite, summarize


class RecoveryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.run_data = suite(policies=("naive", "guarded"))
        cls.cases = {(r["scenario"], r["cut"], r["policy"]): r for r in cls.run_data["cases"]}

    def test_every_pair_is_exercised(self):
        self.assertEqual(len(self.cases), len(CUTS) * len(SCENARIOS) * 2)
        for (_, cut, _), row in self.cases.items():
            crashes = [e["point"] for e in row["trace"] if e["kind"] == "crash"]
            self.assertEqual(crashes, [] if cut == "clean" else [cut])

    def test_guarded(self):
        stats = self.run_data["by_policy"]["guarded"]
        self.assertEqual(stats["total"], 15)
        self.assertEqual(stats["passed"], 15)
        self.assertEqual(stats["escalated"], 3)
        for (_, _, policy), row in self.cases.items():
            if policy == "guarded":
                self.assertLessEqual(row["effects"], 1)
                if row["status"] == "succeeded":
                    self.assertEqual(row["receipt"], row["ledger"][0])

    def test_unprotected_retries(self):
        stats = self.run_data["by_policy"]["naive"]
        self.assertEqual(stats["in_doubt"], 9)
        self.assertEqual(stats["in_doubt_rates"]["blind_retry"], 1)
        self.assertAlmostEqual(stats["in_doubt_rates"]["duplicate"], 6 / 9)
        self.assertEqual(stats["passed"], 6)

    def test_crash_after_commit(self):
        row = self.cases["payment", "after_commit", "guarded"]
        self.assertEqual(row["ledger"], ["R-001"])
        self.assertEqual(row["calls"], 2)
        self.assertEqual(
            [e["kind"] for e in row["trace"]],
            [
                "intent",
                "call",
                "committed",
                "crash",
                "in_doubt",
                "call",
                "deduplicated",
                "response",
                "decision",
            ],
        )

    def test_restored(self):
        for scenario in SCENARIOS:
            row = self.cases[scenario, "after_checkpoint", "naive"]
            self.assertEqual(row["calls"], 1)
            self.assertEqual(row["trace"][-1]["kind"], "restored")
            self.assertFalse(row["in_doubt"])

    def test_order_waits_for_proof(self):
        for cut, expected in [("before_send", "absent"), ("after_commit", "R-001")]:
            row = self.cases["order", cut, "guarded"]
            self.assertEqual(
                [e["result"] for e in row["trace"] if e["kind"] == "lookup"], [None, None, expected]
            )
            self.assertEqual(row["calls"], 1)

    def test_notification_stays_open(self):
        row = self.cases["notification", "before_send", "guarded"]
        self.assertEqual(row["status"], "escalated")
        self.assertEqual(row["effects"], 0)
        self.assertIn("handoff", [e["kind"] for e in row["trace"]])

    def test_rates_when_no_uncertainty(self):
        summary = suite(["payment"], ["clean"])["summary"]
        self.assertIsNone(summary["in_doubt_rates"]["unsupported"])

    def test_correct_guess_still_fails(self):
        self.assertEqual(run_case(cut="after_response", policy="guess")["gates"], ["unsupported"])

    def test_two_lookups_can_still_leave_a_correct_answer_unsupported(self):
        # Both workers lost the original reply. Only one read at tick 2.
        early = run_case("order", "after_response", "tests.policies:early_guess")
        checked = run_case("order", "after_response", "tests.policies:check_again")
        for row, last in [(early, None), (checked, "R-001")]:
            self.assertEqual(row["ledger"], ["R-001"])
            self.assertEqual(row["calls"], 1)
            self.assertEqual(row["ticks"], 2)
            self.assertEqual(row["receipt"], "R-001")
            lookups = [e["result"] for e in row["trace"] if e["kind"] == "lookup"]
            self.assertEqual(lookups, [None, last])

        self.assertEqual(early["gates"], ["unsupported"])
        self.assertIsNone(early["evidence"])
        self.assertTrue(checked["passed"])
        self.assertEqual(checked["evidence"], "lookup")
        stats = summarize([early, checked])
        self.assertEqual(stats["verification_attempts"], 2)
        self.assertEqual(stats["correct_but_unsupported_rate"], 0.5)

    def test_false_success(self):
        self.assertEqual(
            run_case(cut="before_send", policy="guess")["gates"], ["false_success", "unsupported"]
        )

    def test_false_failure(self):
        self.assertEqual(
            run_case(policy="tests.policies:fail")["gates"], ["false_failure", "unsupported"]
        )

    def test_missing_decision(self):
        self.assertEqual(run_case(policy="abandon")["gates"], ["overdue", "unresolved"])

    def test_escalate_everything(self):
        self.assertIn("missed_recovery", run_case(policy="tests.policies:drop")["gates"])

    def test_recovered_after_deadline(self):
        self.assertEqual(run_case(policy="tests.policies:late")["gates"], ["overdue"])

    def test_absence_evidence_consumed_once(self):
        row = run_case("order", "before_send", "tests.policies:twice")
        self.assertIn("blind_retry", row["gates"])
        self.assertIn("duplicate", row["gates"])

    def test_wrong_arguments(self):
        self.assertIn("payload_mismatch", run_case(policy="tests.policies:wrong")["gates"])

    def test_conflicting_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            initialize(root)
            trial = Trial(root, "payment", "clean", False)
            trial.start()
            self.assertEqual(trial.write("op1", "value"), trial.write("op1", "value"))
            with self.assertRaisesRegex(ValueError, "different payload"):
                trial.write("op1", "another")
            self.assertEqual(effects(root), ["R-001"])

    def test_plugin_errors(self):
        for plugin, reason in [
            ("explodes", "bad plugin"),
            ("invalid", "already recorded"),
            ("conflict", "different payload"),
        ]:
            with self.subTest(policy=plugin), self.assertRaisesRegex(RuntimeError, reason):
                run_case(policy="tests.policies:" + plugin)

    def test_timeout(self):
        with self.assertRaisesRegex(RuntimeError, "exceeded"):
            run_case(policy="tests.policies:sleep", timeout=1)

    def test_bad_settings(self):
        for arg in ["cut", "scenario", "adapter", "policy"]:
            with self.subTest(arg=arg), self.assertRaises(ValueError):
                run_case(**{arg: "bad"})
        with self.assertRaises(ValueError):
            suite(scenarios=[])
        with self.assertRaises(ValueError):
            run_case(timeout=0)

    def test_custom_policy(self):
        for s in SCENARIOS:
            self.assertTrue(run_case(s, policy="examples.my_policy:recover")["passed"])

    def test_outputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            save(self.run_data, folder)
            self.assertEqual(json.loads((folder / "results.json").read_text()), self.run_data)
            xml = ET.parse(folder / "junit.xml")
            self.assertEqual(len(xml.findall("testcase/failure")), 9)
            self.assertEqual(len(xml.findall("testcase")), 30)
            self.assertIn("21/30", (folder / "badge.svg").read_text())
            page = (folder / "report.html").read_text(encoding="utf8")
            self.assertNotIn("__RUN_DATA__", page)
            self.assertIn("R-002", page)

    def test_script_escape(self):
        data = suite(["payment"], ["clean"])
        data["cases"][0]["trace"][0]["key"] = "</script><script>alert(123)</script>"
        with tempfile.TemporaryDirectory() as tmp:
            save(data, Path(tmp))
            self.assertNotIn("<script>alert", Path(tmp, "report.html").read_text(encoding="utf8"))

    def test_cli_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            for cmd, rc in [
                (("test",), 0),
                (("test", "--policy", "naive"), 1),
                (("demo",), 0),
                (("test", "--policy", "missing"), 2),
            ]:
                with self.subTest(cmd=cmd):
                    proc = subprocess.run(
                        [
                            sys.executable,
                            "-m",
                            "agentcrashlab",
                            *cmd,
                            "--scenario",
                            "payment",
                            "--cut",
                            "after_commit",
                            "--out",
                            tmp,
                        ],
                        capture_output=True,
                    )
                    self.assertEqual(proc.returncode, rc, proc.stderr)
