import io
import json
import os
import unittest
from unittest.mock import patch

from gateway import app


class GatewayTest(unittest.TestCase):
    def send(self, data, path="/v1/aquamind", **extra):
        body = json.dumps(data).encode()
        env = dict(
            wsgi_input=io.BytesIO(body),
            CONTENT_TYPE="application/json",
            CONTENT_LENGTH=str(len(body)),
            HTTP_ORIGIN="https://xmohamedtariq.github.io",
            PATH_INFO=path,
            REQUEST_METHOD="POST",
        )
        env["wsgi.input"] = env.pop("wsgi_input")
        headers = []
        result = app.application(env | extra, lambda s, h: headers.extend([s, dict(h)]))
        self.headers = headers[1]
        return int(headers[0][:3]), json.loads(result[0] or b"{}")

    @patch("gateway.app.upstream")
    def test_only_preset_inputs(self, upstream):
        upstream.return_value = 200, {"answer": "hello", "route": "clarify", "private": "hidden"}
        for data in (
            {"url": "https://example.org"},
            {"case": "aq1", "message": "custom"},
            {"case": "unknown"},
        ):
            self.assertEqual(self.send(data)[0], 400)
        self.assertEqual(self.send({"case": "aq1"}, HTTP_ORIGIN="https://invalid.test")[0], 403)
        self.assertNotIn("Access-Control-Allow-Origin", self.headers)
        self.assertEqual(self.send({}, REQUEST_METHOD="OPTIONS")[0], 204)
        self.assertIn("Access-Control-Allow-Origin", self.headers)
        upstream.assert_not_called()
        self.assertEqual(self.send({"case": "aq1"}), (200, {"answer": "hello", "route": "clarify"}))
        upstream.assert_called_once_with(app.AQUA_URL, {"message": "Hello"})

    @patch("gateway.app.upstream")
    def test_private_destination(self, upstream):
        target = "https://example.org/agent"
        token = "A" * 32
        with patch.dict(
            os.environ, ACL_TARGET_URL=target, ACL_ACCESS_TOKEN=token, ACL_UPSTREAM_TOKEN="backend"
        ):
            self.assertEqual(self.send({"message": "test"}, "/v1/agent")[0], 403)
            upstream.assert_not_called()
            upstream.return_value = 200, {"answer": "OK"}
            self.assertEqual(
                self.send({"message": "test"}, "/v1/agent", HTTP_AUTHORIZATION="Bearer " + token)[
                    0
                ],
                200,
            )
            upstream.assert_called_once_with(target, {"message": "test"}, "backend")

    @patch("gateway.app.upstream")
    def test_scoped_session(self, upstream):
        token = "B" * 32
        with patch.dict(
            os.environ, ACL_TARGET_URL="https://example.org/agent", ACL_ACCESS_TOKEN=token
        ):
            upstream.return_value = 200, {"answer": "ACK"}
            for session, status in [("lab-4", 200), ({"id": 4}, 400), ("", 400)]:
                self.assertEqual(
                    self.send(
                        {"message": "hello", "session_id": session},
                        "/v1/agent",
                        HTTP_AUTHORIZATION="Bearer " + token,
                    )[0],
                    status,
                )
            self.assertEqual(upstream.call_count, 1)

    def test_routes(self):
        self.assertEqual(self.send({}, "/health", REQUEST_METHOD="GET")[0], 200)
        self.assertEqual(self.send({}, "/v1/aquamind", REQUEST_METHOD="GET")[0], 405)
        self.assertEqual(self.send({}, "/v1/aquamind", CONTENT_LENGTH="90000")[0], 413)
        self.assertEqual(self.send({}, "/v1/aquamind", CONTENT_TYPE="text/plain")[0], 415)
        self.assertEqual(self.send({}, "/other")[0], 404)
