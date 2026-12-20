import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from tools.agent_runner import HOST, Runner


class TestRunner(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Runner)
        cls.server.token = "test-token"
        cls.server.policy = "examples.my_policy:recover"
        cls.server.adapter = "python"
        cls.server.busy = threading.Lock()
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def request(self, overrides=None, **changes):
        client = http.client.HTTPConnection(*self.server.server_address, timeout=30)
        headers = {
            "Host": HOST,
            "Content-Type": "application/json",
            "Authorization": "Bearer test-token",
            "Origin": "https://xmohamedtariq.github.io",
            **(overrides or {}),
        }
        body = json.dumps(dict(scenario="payment", cut="after_commit") | changes)
        try:
            client.request("POST", "/run", body, headers)
            response = client.getresponse()
            return response.status, response.read()
        finally:
            client.close()

    def test_fixed_policy_and_disposable_ledger(self):
        status, data = self.request()
        self.assertEqual(status, 200)
        case = json.loads(data)
        self.assertEqual(set(case), {"calls", "effects", "ticks", "status", "gates", "evidence"})
        self.assertEqual((case["gates"], case["effects"], case["calls"]), ([], 1, 2))

    def test_rejects_unauthorized_requests(self):
        for key in ("Host", "Origin", "Authorization"):
            self.assertEqual(self.request({key: "invalid"})[0], 403)
        self.assertEqual(self.request(policy="naive")[0], 400)
        self.assertEqual(self.request(scenario="custom")[0], 400)
        self.assertEqual(self.request(cut="clean")[0], 400)
