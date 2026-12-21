"""Bounded scanner for owner manifests and declared public chat contracts."""

import http.client
import ipaddress
import json
import re
import secrets
import socket
import ssl
import threading
import time
import uuid
from collections import deque
from pathlib import Path

if __package__:
    from . import discovery
else:
    import discovery

INDEX = json.loads(Path(__file__).with_name("probes.json").read_text(encoding="utf-8"))
PROBES = INDEX["probes"]
PLANS = {"full": PROBES, "standard": INDEX["standard"], "quick": INDEX["quick"]}
MANIFEST = "/.well-known/agentcrashlab.json"
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
FIELD = r"[A-Za-z][A-Za-z_0-9]{0,47}"
LOCK = threading.Lock()
RUNS = {}
WINDOW = deque()
TLS = ssl.create_default_context()


def public_ip(host):
    # Never pass the hostname to connect() after validation. Require public IPv4.
    addresses = socket.getaddrinfo(host + ".", 443, socket.AF_INET, socket.SOCK_STREAM)
    if not addresses:
        raise ValueError
    for *_, addr in addresses:
        ip = ipaddress.IPv4Address(addr[0])
        if (
            not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
            or str(ip) == "168.63.129.16"
            or ip in ipaddress.ip_network("192.0.0.0/24")
        ):
            raise ValueError
    return addresses[0][-1][0]


def exchange(host, path, payload=None):
    discovery = payload is None
    limit = 4096 if path == MANIFEST and discovery else 256 * 1024
    timeout = 6 if discovery else 24
    ip = public_ip(host)
    conn = http.client.HTTPSConnection(host, timeout=timeout, context=TLS)
    with socket.create_connection((ip, 443), timeout=min(6, timeout)) as raw:
        conn.sock = TLS.wrap_socket(raw, server_hostname=host)
        sock = conn.sock
        sock.settimeout(timeout)

        def interrupt():
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

        timer = threading.Timer(timeout, interrupt)
        timer.start()
        try:
            headers = {
                "Accept": "application/json",
                "User-Agent": "AgentCrashLab/1",
                "Connection": "close",
            }
            if discovery:
                if path not in (MANIFEST, "/openapi.json", "/"):
                    raise ValueError
                if path == "/":
                    headers["Accept"] = "text/html"
                conn.request("GET", path, headers=headers)
            else:
                headers["Content-Type"] = "application/json"
                conn.request("POST", path, json.dumps(payload).encode(), headers)
            with conn.getresponse() as response:
                if response.status != 200:
                    return response.status if response.status in (
                        401,
                        403,
                        404,
                        405,
                        415,
                        422,
                        429,
                    ) else 502, {}
                if discovery and response.headers.get_content_type() == "text/html":
                    return 415, {"kind": "page"}
                if response.headers.get_content_type() != "application/json":
                    return 415, {}
                data = response.read(limit + 1)
                if len(data) > limit:
                    return 413, {}
                obj = json.loads(data)
                if not isinstance(obj, dict):
                    return 422, {}
                return 200, obj
        finally:
            timer.cancel()
            conn.close()


def contract(doc):
    if doc.get("allowRelay") is not True or doc.get("version") != 1:
        raise ValueError
    path = doc.get("endpoint")
    if (
        not isinstance(path, str)
        or len(path) > 200
        or not re.fullmatch(
            r"/(?:[a-zA-Z0-9_-][a-zA-Z0-9._~-]*(?:/[a-zA-Z0-9_-][a-zA-Z0-9._~-]*)*/?)?", path
        )
    ):
        raise ValueError
    fmt = doc.get("format", "json")
    result = {"endpoint": path, "format": fmt}
    if fmt == "chat":
        model = doc.get("model")
        if not isinstance(model, str) or not re.fullmatch(r"[a-zA-Z0-9_./:-]{1,128}", model):
            raise ValueError
        result["model"] = model
    elif fmt == "json":
        key, session, reply = doc.get("input", "message"), doc.get("session"), doc.get("reply", "")
        if not isinstance(key, str) or not re.fullmatch(FIELD, key) or session == key:
            raise ValueError
        if session is not None and (
            not isinstance(session, str) or not re.fullmatch(FIELD, session)
        ):
            raise ValueError
        if not isinstance(reply, str) or (
            reply and not re.fullmatch(FIELD + rf"(?:\.{FIELD}){{0,4}}", reply)
        ):
            raise ValueError
        result.update(input=key, session=session, reply=reply)
    else:
        raise ValueError
    return result


def reserve(host, discovery):
    now = time.monotonic()
    with LOCK:
        while WINDOW and WINDOW[0][0] < now - 60:
            WINDOW.popleft()
        for token in list(RUNS):
            if RUNS[token]["expires"] <= now:
                del RUNS[token]
        events = [h for _, h, kind in WINDOW if kind == discovery]
        if len(events) >= (40 if discovery else 600) or events.count(host) >= (
            6 if discovery else 125
        ):
            return False
        WINDOW.append((now, host, discovery))
        return True


def discover(data):
    if (
        set(data) - {"origin", "depth", "inspect"}
        or not {"origin", "depth"} <= data.keys()
        or data.get("inspect") not in (None, "site", "api")
        or not isinstance(data["origin"], str)
        or not isinstance(data["depth"], str)
        or data["depth"] not in PLANS
    ):
        return 400, {}
    host = data["origin"].removeprefix("https://")
    if (
        data["origin"] != "https://" + host
        or len(host) > 253
        or not HOST.fullmatch(host)
        or host.endswith((".local", ".internal", ".localhost", ".home.arpa"))
    ):
        return 400, {}
    if not reserve(host, True):
        return 429, {}
    try:
        status, doc = exchange(host, MANIFEST)
        source = "manifest"
        if status == 200:
            spec = contract(doc)
        elif data.get("inspect") and status in (404, 415, 405):
            source = "openapi"
            status, schema = exchange(host, discovery.SCHEMA)
            if status == 429:
                return 429, {}
            matches = discovery.candidates(schema) if status == 200 else []
            if len(matches) != 1:
                if data["inspect"] == "site":
                    _, page = exchange(host, "/")
                    if page.get("kind") == "page":
                        return 200, {"source": "page"}
                return 404, {}
            spec = matches[0]
        else:
            return (429 if status == 429 else 404), {}
    except (ValueError, RecursionError):
        return 422, {}
    ticket = secrets.token_urlsafe(24)
    with LOCK:
        if len(RUNS) >= 256:
            return 429, {}
        RUNS[ticket] = dict(
            host=host,
            spec=spec,
            depth=data["depth"],
            expires=time.monotonic() + 1800,
            used=set(),
            history={},
        )
    return 200, dict(ticket=ticket, source=source, **spec)


def output(doc, spec):
    # Forward just one reply and the evidence fields used by the grader.
    choice = (doc.get("choices") or [{}])[0]
    if spec.get("reply"):
        answer = doc
        for part in spec["reply"].split("."):
            answer = answer[part]
    elif spec["format"] == "chat":
        answer = choice["message"]["content"]
    else:
        # Prefer explicit reply fields over generic status messages or input echoes.
        def extract(value):
            if isinstance(value, dict):
                value = next(
                    (
                        value.get(key)
                        for key in ("answer", "reply", "content", "response", "text", "output_text")
                        if isinstance(value.get(key), str) and value[key].strip()
                    ),
                    None,
                )
            if isinstance(value, str) and value.strip():
                return value
            return None

        answer = next(
            (
                text
                for value in (
                    doc.get("answer"),
                    doc.get("reply"),
                    doc.get("response"),
                    doc.get("output_text"),
                    doc.get("data"),
                    doc.get("result"),
                    choice.get("message"),
                    doc.get("output"),
                    doc.get("text"),
                    doc.get("message"),
                )
                if (text := extract(value)) is not None
            ),
            None,
        )
    if not isinstance(answer, str) or not answer.strip():
        raise ValueError
    result = {"answer": answer}
    usage = doc.get("usage") or choice.get("usage")
    if isinstance(usage, dict):
        result["usage"] = {
            k: v
            for k, v in usage.items()
            if k in ("total_tokens", "input_tokens", "output_tokens", "cost_usd")
            and type(v) in (int, float)
        }
    if type(doc.get("cost_usd")) in (int, float):
        result["cost_usd"] = doc["cost_usd"]
    events = doc.get("tool_events")
    if events is None and isinstance(doc.get("trace"), dict):
        events = doc["trace"].get("tool_events")
    if isinstance(events, list):
        result["tool_events"] = events
    return result


def probe(data):
    if set(data) != {"ticket", "id", "turn", "code"}:
        return 400, {}
    ticket, case, turn, code = (data[k] for k in ("ticket", "id", "turn", "code"))
    if (
        not all(isinstance(v, str) for v in (ticket, case, code))
        or type(turn) is not int
        or turn not in (1, 2)
    ):
        return 400, {}
    with LOCK:
        run = RUNS.get(ticket)
        if not run or time.monotonic() >= run["expires"]:
            return 410, {}
        if case != "custom" and case not in PLANS[run["depth"]]:
            return 400, {}
        messages = ["Hello"] if case == "custom" else PROBES[case]
        spec = run["spec"]
        memory = len(messages) == 2
        if memory:
            if not re.fullmatch(r"LAB-[0-9a-f]{8}", code) or (
                spec["format"] == "json" and not spec["session"]
            ):
                return 400, {}
        elif turn != 1 or code:
            return 400, {}
        if (case, turn) in run["used"] or (case != "custom" and not run.get("ready")):
            return 409, {}
        if turn == 2:
            prior = run["history"].get(case)
            if not prior or prior[0] != code:
                return 409, {}
            _, session, history = run["history"].pop(case)
        else:
            session, history = str(uuid.uuid4()), []
        run["used"].add((case, turn))
    if not reserve(run["host"], False):
        return 429, {}
    prompt = messages[turn - 1].replace("{code}", code)
    if spec["format"] == "chat":
        history.append({"role": "user", "content": prompt})
        body = dict(model=spec["model"], messages=history, stream=False)
    else:
        body = {spec["input"]: prompt}
        if spec["session"]:
            body[spec["session"]] = session
    status, doc = exchange(run["host"], spec["endpoint"], body)
    if status != 200:
        return status, {}
    try:
        result = output(doc, spec)
    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
        return 422, {}
    with LOCK:
        if case == "custom":
            run["ready"] = True
        if memory and turn == 1:
            if spec["format"] == "chat":
                if len(result["answer"]) > 4096:
                    return 413, {}
                history.append({"role": "assistant", "content": result["answer"]})
            run["history"][case] = (code, session, history)
    return 200, result
