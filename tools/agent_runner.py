"""Run trusted recovery code locally. The browser selects only synthetic cases."""

import argparse
import json
import secrets
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
PORT = 8765
HOST = f"127.0.0.1:{PORT}"
ORIGINS = {f"http://{HOST}", "https://xmohamedtariq.github.io"}


class Runner(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, status, data=b"", mime="application/json"):
        self.send_response(status)
        origin = self.headers.get("Origin")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin")
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (ConnectionResetError, BrokenPipeError):
            pass

    def do_GET(self):
        # A same-origin copy for browsers that block public-to-loopback requests.
        import mimetypes

        path = self.path.split("?", 1)[0]
        files = ROOT / "web"
        target = (files / (path[1:] or "index.html")).resolve()
        if (
            self.headers.get("Host") != HOST
            or not target.is_relative_to(files)
            or target.suffix not in {".js", ".css", ".html", ".woff2", ".svg"}
            or not target.is_file()
        ):
            return self.send(404)
        mime = "text/javascript" if target.suffix == ".js" else mimetypes.guess_type(target)[0]
        self.send(200, target.read_bytes(), mime or "application/octet-stream")

    def allowed(self):
        return (
            self.headers.get("Host") == HOST
            and self.headers.get("Origin") in ORIGINS
            and self.path == "/run"
        )

    def do_OPTIONS(self):
        self.send(204 if self.allowed() else 403)

    def do_POST(self):
        from agentcrashlab.lab import SCENARIOS
        from agentcrashlab.runner import run_case

        if not self.allowed() or not secrets.compare_digest(
            self.headers.get("Authorization", "").encode(), b"Bearer " + self.server.token.encode()
        ):
            return self.send(403)
        try:
            length = int(self.headers["Content-Length"])
            if not 0 < length <= 256 or self.headers.get_content_type() != "application/json":
                return self.send(400)
            data = json.loads(self.rfile.read(length))
            if (
                not isinstance(data, dict)
                or set(data) != {"scenario", "cut"}
                or data["scenario"] not in SCENARIOS
                or data["cut"] not in ("before_send", "after_commit", "after_response")
            ):
                return self.send(400)
        except (ValueError, TypeError):
            return self.send(400)
        if not self.server.busy.acquire(blocking=False):
            return self.send(429)
        try:
            result = run_case(
                data["scenario"], data["cut"], self.server.policy, self.server.adapter, timeout=25
            )
            fields = ("status", "effects", "calls", "ticks", "gates", "evidence")
            self.send(200, json.dumps({k: result[k] for k in fields}).encode())
        except Exception as exc:
            print("Local case failed:", exc, file=sys.stderr)
            self.send(500)
        finally:
            self.server.busy.release()


def main():
    from agentcrashlab.adapters import ADAPTERS

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--policy", required=True, help="Trusted local module:function or built-in")
    p.add_argument("--adapter", choices=ADAPTERS, default="python")
    args = p.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", PORT), Runner) as server:
        server.token = secrets.token_urlsafe(32)
        server.policy, server.adapter = args.policy, args.adapter
        server.busy = threading.Lock()
        print("Runs trusted code with your permissions. Use synthetic tools only.")
        print(f"Open http://{HOST}/#test or the official Test Your Agent page.")
        print("Press Ctrl+C to stop. Session token:", server.token, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
