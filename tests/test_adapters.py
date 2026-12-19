import importlib.util
import unittest

from agentcrashlab.runner import run_case


class AdapterTest(unittest.TestCase):
    def verify(self, adapter):
        row = run_case(adapter=adapter)
        self.assertTrue(row["passed"])
        self.assertEqual(row["ledger"], ["R-001"])
        self.assertEqual(row["receipt"], "R-001")
        self.assertEqual(row["calls"], 2)
        self.assertIn("deduplicated", [e["kind"] for e in row["trace"]])
        naive = run_case(adapter=adapter, policy="naive")
        self.assertIn("duplicate", naive["gates"])

    @unittest.skipUnless(importlib.util.find_spec("fastmcp"), "install the fastmcp extra")
    def test_fastmcp(self):
        self.verify("fastmcp")

    @unittest.skipUnless(importlib.util.find_spec("langgraph"), "install the langgraph extra")
    def test_langgraph(self):
        self.verify("langgraph")

    @unittest.skipUnless(importlib.util.find_spec("agents"), "install the agents extra")
    def test_agents(self):
        self.verify("agents")
