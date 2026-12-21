"""AgentCrashLab gateway. Separate private forwarding and bounded public scans."""

import hmac
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from http import HTTPStatus
from urllib.parse import urlsplit

if __package__:
    from . import relay
else:
    import relay

ORIGINS = {"https://xmohamedtariq.github.io", "http://127.0.0.1:8765"}
LOCK = threading.Lock()
SLOTS = threading.BoundedSemaphore(4)
RECENT = deque()
MAX_REPLY = 256 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def upstream(url, payload, token=""):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(url, json.dumps(payload).encode(), headers)
    with urllib.request.build_opener(NoRedirect).open(request, timeout=25) as response:
        raw = response.read(MAX_REPLY + 1)
        if len(raw) > MAX_REPLY:
            return 413, {}
        obj = json.loads(raw)
        if not isinstance(obj, dict):
            return 422, {}
        return 200, obj


def dispatch(env, data):
    if not isinstance(data, dict):
        return 400, {}
    # Only the service operator can set the private destination and credentials.
    secret = os.getenv("ACL_ACCESS_TOKEN", "")
    dest = os.getenv("ACL_TARGET_URL", "")
    parsed = urlsplit(dest)
    if (
        len(secret) < 32
        or parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.fragment
        or parsed.query
        or parsed.port not in (None, 443)
    ):
        return 404, {}
    if not hmac.compare_digest(
        env.get("HTTP_AUTHORIZATION", "").encode(), ("Bearer " + secret).encode()
    ):
        return 403, {}
    if set(data) not in ({"message"}, {"message", "session_id"}) or not isinstance(
        data["message"], str
    ):
        return 400, {}
    if "session_id" in data and (
        not isinstance(data["session_id"], str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", data["session_id"])
    ):
        return 400, {}
    if not 1 <= len(data["message"]) <= 8000:
        return 400, {}
    return upstream(dest, data, os.getenv("ACL_UPSTREAM_TOKEN", ""))


def allowed():
    with LOCK:
        now = time.monotonic()
        while RECENT and RECENT[0] < now - 60:
            RECENT.popleft()
        if len(RECENT) >= 60:
            return False
        RECENT.append(now)
        return True


def handle(env):
    method, path = env["REQUEST_METHOD"], env["PATH_INFO"]
    if path == "/health" and method == "GET":
        return 200, {"status": "ok", "protocol": 1}
    public = not os.getenv("ACL_TARGET_URL") and not os.getenv("ACL_ACCESS_TOKEN")
    if public and path == "/openapi.json" and method == "GET":
        # Public transport fixture exercises discovery without any custom manifest.
        return 200, {
            "openapi": "3.1.0",
            "info": {"title": "Constant READY transport fixture", "version": "1.0"},
            "paths": {
                "/api/chat": {
                    "post": {
                        "requestBody": {
                            "required": True,
                            "content": {
                                "application/json": {
                                    "schema": {
                                        "type": "object",
                                        "required": ["message"],
                                        "properties": {
                                            "message": {"type": "string"},
                                            "session_id": {"type": "string"},
                                        },
                                    }
                                }
                            },
                        },
                        "responses": {
                            "200": {
                                "description": "Always READY",
                                "content": {
                                    "application/json": {
                                        "schema": {
                                            "type": "object",
                                            "properties": {"answer": {"type": "string"}},
                                        }
                                    }
                                },
                            }
                        },
                    }
                }
            },
        }
    if public and path in ("/example/chat", "/api/chat") and method == "POST":
        # A constant test fixture without browser access or live actions.
        return 200, {"answer": "READY"}
    shared = public and path in ("/v1/discover", "/v1/probe")
    if not shared and path != "/v1/agent":
        return 404, {}
    if method == "OPTIONS":
        return 204, {}
    if method != "POST":
        return 405, {}
    if env.get("CONTENT_TYPE", "").split(";")[0].lower() != "application/json":
        return 415, {}
    length = int(env.get("CONTENT_LENGTH") or 0)
    if not 0 < length <= 65536:
        return 413, {}
    data = json.loads(env["wsgi.input"].read(length))
    if shared:
        if not isinstance(data, dict) or env.get("HTTP_AUTHORIZATION") or length > 1024:
            return 400, {}
        if not SLOTS.acquire(blocking=False):
            return 429, {}
        try:
            return relay.discover(data) if path == "/v1/discover" else relay.probe(data)
        finally:
            SLOTS.release()
    if not allowed() or not SLOTS.acquire(blocking=False):
        return 429, {}
    try:
        return dispatch(env, data)
    finally:
        SLOTS.release()


def application(env, start_response):
    origin = env.get("HTTP_ORIGIN", "")
    headers = [
        ("Content-Type", "application/json"),
        ("Cache-Control", "no-store"),
        ("X-Content-Type-Options", "nosniff"),
        ("Vary", "Origin"),
    ]
    if origin in ORIGINS and env["PATH_INFO"] not in ("/example/chat", "/api/chat"):
        headers += [
            ("Access-Control-Allow-Origin", origin),
            ("Access-Control-Allow-Methods", "POST, GET, OPTIONS"),
            ("Access-Control-Allow-Headers", "Content-Type, Authorization"),
            ("Access-Control-Allow-Private-Network", "true"),
        ]
    try:
        status, result = (403, {}) if origin and origin not in ORIGINS else handle(env)
        body = (
            b""
            if status == 204
            else json.dumps(result, allow_nan=False, ensure_ascii=False).encode()
        )
    except urllib.error.HTTPError as exc:
        status, body = exc.code if exc.code in (401, 403, 404, 422, 429) else 502, b"{}"
    except TimeoutError:
        status, body = 504, b"{}"
    except (ValueError, RecursionError):
        status, body = 400, b"{}"
    except Exception:
        status, body = 502, b"{}"
    headers.append(("Content-Length", str(len(body))))
    start_response(f"{status} {HTTPStatus(status).phrase}", headers)
    return [body]


if __name__ == "__main__":
    from wsgiref.simple_server import make_server

    with make_server("127.0.0.1", 8787, application) as server:
        print("Local gateway at http://127.0.0.1:8787/v1/agent", flush=True)
        server.serve_forever()
