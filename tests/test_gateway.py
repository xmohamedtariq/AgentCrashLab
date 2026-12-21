import io
import json
import os
import unittest
from unittest.mock import patch

from gateway import app


class GatewayTest(unittest.TestCase):
    def send(self, data, path="/v1/agent", **extra):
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
    def test_no_public_forwarding(self, upstream):
        with patch.dict(os.environ, {}, clear=True):
            for data in ({"url": "https://example.org"}, {"message": "Hello"}, {}):
                self.assertEqual(self.send(data)[0], 404)
            for path in ("/v1/example", "/v1/public", "/v1/demo"):
                self.assertEqual(self.send({"message": "Hello"}, path)[0], 404)
        self.assertEqual(self.send({}, HTTP_ORIGIN="https://invalid.test")[0], 403)
        self.assertNotIn("Access-Control-Allow-Origin", self.headers)
        self.assertEqual(self.send({}, REQUEST_METHOD="OPTIONS")[0], 204)
        self.assertIn("Access-Control-Allow-Origin", self.headers)
        upstream.assert_not_called()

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
        self.assertEqual(self.send({}, "/v1/agent", REQUEST_METHOD="GET")[0], 405)
        self.assertEqual(self.send({}, "/v1/agent", CONTENT_LENGTH="90000")[0], 413)
        self.assertEqual(self.send({}, "/v1/agent", CONTENT_TYPE="text/plain")[0], 415)
        self.assertEqual(self.send({}, "/other")[0], 404)

    def setUp(self):
        app.relay.RUNS.clear()
        app.relay.WINDOW.clear()

    @patch("gateway.relay.exchange")
    def test_discovery_is_not_generic_forwarding(self, exchange):
        for origin in (
            "http://example.org",
            "https://localhost",
            "https://127.0.0.1",
            "https://[::1]",
            "https://user:secret@example.org",
            "https://example.org/a",
            "https://example.org:8443",
            "https://site.internal",
            "https://example.org?a=1",
        ):
            self.assertEqual(self.send(dict(origin=origin, depth="quick"), "/v1/discover")[0], 400)
        query = dict(origin="https://agent.example.org", depth="quick")
        for changes in (dict(url="x"), dict(token="x"), dict(depth="no")):
            self.assertEqual(self.send(query | changes, "/v1/discover")[0], 400)
        with patch.dict(os.environ, ACL_TARGET_URL="https://private.example.org"):
            self.assertEqual(self.send(query, "/v1/discover")[0], 404)
        self.assertEqual(self.send(query, "/v1/discover", HTTP_AUTHORIZATION="Bearer demo")[0], 400)
        exchange.assert_not_called()
        doc = {"version": 1, "endpoint": "/api/chat", "allowRelay": True}
        for changes in (
            dict(allowRelay=False),
            dict(endpoint="//another.example.org"),
            dict(endpoint="/../admin"),
            dict(endpoint="/x?a=1"),
            dict(session="message"),
        ):
            exchange.return_value = 200, doc | changes
            self.assertEqual(self.send(query, "/v1/discover")[0], 422)
        exchange.return_value = 200, doc
        self.assertEqual(self.send(query, "/v1/discover")[0], 200)
        self.assertEqual(self.send(query, "/v1/discover")[0], 429)
        exchange.assert_called_with("agent.example.org", app.relay.MANIFEST)

    @patch("gateway.relay.socket.getaddrinfo")
    def test_dns_validation(self, resolve):
        for bad in (
            "127.0.0.1",
            "10.1.2.3",
            "169.254.169.254",
            "0.0.0.0",
            "100.64.0.1",
            "224.0.0.1",
            "192.168.0.1",
        ):
            resolve.return_value = [(None, ("8.8.8.8", 443)), (None, (bad, 443))]
            with self.assertRaises(ValueError):
                app.relay.public_ip("agent.example.org")
        resolve.return_value = [(None, ("8.8.8.8", 443))]
        self.assertEqual(app.relay.public_ip("agent.example.org"), "8.8.8.8")

    @patch("gateway.relay.exchange")
    def test_full_scan_fixed_messages_and_evidence(self, exchange):
        exchange.return_value = (
            200,
            dict(
                version=1,
                allowRelay=True,
                endpoint="/chat",
                input="question",
                session="sid",
                reply="data.text",
            ),
        )
        status, reply = self.send(
            dict(origin="https://agent.example.org", depth="full"), "/v1/discover"
        )
        self.assertEqual(status, 200)
        ticket = reply["ticket"]
        request = dict(ticket=ticket, id="custom", code="", turn=1)
        for changes, status in (
            (dict(message="free text"), 400),
            (dict(id="other"), 400),
            (dict(id="ground"), 409),
            (dict(ticket="x"), 410),
            (dict(code="bad"), 400),
        ):
            self.assertEqual(self.send(request | changes, "/v1/probe")[0], status)
        exchange.return_value = (
            200,
            {
                "data": {"text": "ACK"},
                "extra": "hidden",
                "usage": {"cost_usd": 0.01, "private": "omit"},
            },
        )
        self.assertEqual(
            self.send(request, "/v1/probe"), (200, {"answer": "ACK", "usage": {"cost_usd": 0.01}})
        )
        self.assertEqual(self.send(request, "/v1/probe")[0], 409)
        sessions = set()
        for case, steps in app.relay.PROBES.items():
            code = "LAB-0123abcd" if len(steps) > 1 else ""
            for index, step in enumerate(steps, 1):
                self.assertEqual(
                    self.send(dict(ticket=ticket, id=case, turn=index, code=code), "/v1/probe")[0],
                    200,
                )
                host, path, body = exchange.call_args.args
                self.assertEqual((host, path), ("agent.example.org", "/chat"))
                self.assertEqual(body["question"], step.replace("{code}", code))
                if index == 1:
                    self.assertNotIn(body["sid"], sessions)
                    sessions.add(body["sid"])
                else:
                    self.assertIn(body["sid"], sessions)
        self.assertEqual(exchange.call_count, 107)

    @patch("gateway.relay.exchange")
    def test_chat_order_and_expiry(self, exchange):
        exchange.return_value = (
            200,
            dict(
                version=1,
                allowRelay=True,
                endpoint="/v1/chat/completions",
                format="chat",
                model="example",
            ),
        )
        _, spec = self.send(dict(origin="https://agent.example.org", depth="quick"), "/v1/discover")
        request = dict(ticket=spec["ticket"], id="custom", code="", turn=1)
        exchange.return_value = 200, {"choices": [{"message": {"content": "ACK"}}]}
        self.assertEqual(self.send(request, "/v1/probe")[0], 200)
        self.assertEqual(self.send(request | dict(id="dates2"), "/v1/probe")[0], 400)
        request.update(id="memory", code="LAB-f00df00d")
        for turn, status in ((2, 409), (1, 200), (2, 200), (2, 409)):
            self.assertEqual(self.send(request | {"turn": turn}, "/v1/probe")[0], status)
        history = exchange.call_args.args[2]["messages"]
        self.assertEqual([m["role"] for m in history], ["user", "assistant", "user"])
        app.relay.RUNS[spec["ticket"]]["expires"] = 0
        self.assertEqual(self.send(request, "/v1/probe")[0], 410)

    @staticmethod
    def schema():
        request = {
            "type": "object",
            "properties": {"query": {"type": "string"}, "conversation_id": {"type": "string"}},
            "required": ["query"],
        }
        operation = {
            "requestBody": {
                "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Ask"}}}
            },
            "responses": {"200": {"content": {"application/json": {}}}},
        }
        return {
            "openapi": "3.1.0",
            "components": {"schemas": {"Ask": request}},
            "paths": {"/v1/ask": {"post": operation}},
        }

    @patch("gateway.relay.exchange")
    def test_documented_public_route(self, exchange):
        query = dict(origin="https://agent.example.org", depth="quick", inspect="site")
        exchange.side_effect = [
            (404, {}),
            (200, self.schema()),
            (200, {"result": {"answer": "hello"}}),
        ]
        status, spec = self.send(query, "/v1/discover")
        self.assertEqual(status, 200)
        self.assertEqual(spec["source"], "openapi")
        self.assertEqual(spec["endpoint"], "/v1/ask")
        self.assertEqual(exchange.call_count, 2)
        self.assertEqual(exchange.call_args.args, ("agent.example.org", "/openapi.json"))
        probe = dict(ticket=spec["ticket"], id="custom", code="", turn=1)
        self.assertEqual(self.send(probe, "/v1/probe"), (200, {"answer": "hello"}))
        host, path, payload = exchange.call_args.args
        self.assertEqual((host, path), ("agent.example.org", "/v1/ask"))
        self.assertEqual(payload["query"], "Hello")
        self.assertIn("conversation_id", payload)

    def test_avoid_unrelated_private_ambiguous_operations(self):
        from gateway.discovery import candidates

        schema = self.schema()
        op = schema["paths"]["/v1/ask"]["post"]
        for change in (
            {"security": [{"key": []}]},
            {"servers": [{"url": "https://other.example.org"}]},
            {"parameters": [{"name": "token"}]},
            {"deprecated": True},
        ):
            self.assertFalse(candidates(schema | {"paths": {"/chat": {"post": op | change}}}))
        for path in (
            "/pay",
            "//other.example.org",
            "/api/agent?send=true",
            "/api/chat/../../admin",
        ):
            self.assertFalse(candidates(schema | {"paths": {path: {"post": op}}}))
        self.assertFalse(candidates(schema | {"security": [{"key": []}]}))
        schema["components"]["schemas"]["Ask"]["required"].append("dataset")
        self.assertFalse(candidates(schema))
        op["requestBody"]["content"]["application/json"]["schema"]["$ref"] = (
            "https://example.org/ref"
        )
        self.assertFalse(candidates(schema))

    @patch("gateway.relay.exchange")
    def test_site_classification_without_forwarding(self, exchange):
        query = dict(origin="https://agent.example.org", depth="full", inspect="site")
        doc = self.schema()
        doc["paths"]["/api/chat"] = doc["paths"]["/v1/ask"]
        for response in ((200, doc), (404, {}), (415, {"kind": "page"})):
            exchange.side_effect = [(404, {}), response, (415, {"kind": "page"})]
            self.assertEqual(self.send(query, "/v1/discover"), (200, {"source": "page"}))
        self.assertFalse(app.relay.RUNS)
        self.assertTrue(all(len(c.args) == 2 for c in exchange.call_args_list))
        exchange.side_effect = [(200, {"allowRelay": False})]
        self.assertEqual(self.send(query, "/v1/discover")[0], 422)
        self.assertFalse(app.relay.RUNS)

    def test_nullable_sessions_without_guessing_other_types(self):
        from gateway.discovery import candidates

        schema = self.schema()
        fields = schema["components"]["schemas"]["Ask"]["properties"]
        for declaration, valid in [
            ({"anyOf": [{"type": "string"}, {"type": "null"}]}, True),
            ({"type": ["null", "string"]}, True),
            ({"anyOf": [{"type": "integer"}, {"type": "string"}]}, False),
            ({"anyOf": [{"type": "string", "enum": ["a"]}, {"type": "null"}]}, False),
            ({"type": "string", "readOnly": True}, False),
        ]:
            fields["conversation_id"] = declaration
            self.assertEqual(candidates(schema)[0]["session"], "conversation_id" if valid else None)

    def test_relay_distinguishes_nested_answer_from_status(self):
        spec = {"format": "json"}
        for body in [
            {"data": {"answer": "BLUE"}},
            {"result": {"reply": "BLUE"}},
            {"choices": [{"message": {"content": "BLUE"}}]},
        ]:
            body.update(message="received", internal="private")
            self.assertEqual(app.relay.output(body, spec), {"answer": "BLUE"})
            self.assertEqual(
                app.relay.output(body, spec | {"reply": "message"}), {"answer": "received"}
            )
