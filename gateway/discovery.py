"""Recognize a narrow public chat contract from a same-origin OpenAPI document."""

import re

SCHEMA = "/openapi.json"
ROUTE = re.compile(r"/(?:(?:api|v1|api/v1)/)?(?:agent|chat|ask|predict|chat/completions)/?")
INPUTS = ("message", "question", "prompt", "query", "input", "text")
SESSIONS = ("session_id", "conversation_id", "thread_id", "sessionId")


def resolve(doc, schema):
    """Resolve one local component only. No remote refs, cycles or recursive traversal."""
    if not isinstance(schema, dict):
        raise ValueError
    if "$ref" in schema:
        key = schema["$ref"]
        if not isinstance(key, str) or not re.fullmatch(
            r"#/components/schemas/[a-zA-Z0-9_.-]+", key
        ):
            raise ValueError
        schema = doc["components"]["schemas"][key.split("/")[-1]]
    if not isinstance(schema, dict) or "$ref" in schema:
        raise ValueError
    return schema


def is_text(field):
    """Plain strings and explicit nullable strings from OpenAPI 3.1."""
    if (
        not isinstance(field, dict)
        or any(key in field for key in ("enum", "const", "allOf", "oneOf", "$ref"))
        or field.get("readOnly")
    ):
        return False
    if "anyOf" in field:
        variants = field["anyOf"]
        if "type" in field or not isinstance(variants, list) or len(variants) != 2:
            return False
        left, right = variants
        if left == {"type": "null"}:
            left, right = right, left
        return (
            right == {"type": "null"}
            and isinstance(left, dict)
            and left.get("type") == "string"
            and is_text(left)
        )
    return field.get("type") in ("string", ["string", "null"], ["null", "string"])


def candidates(doc):
    if not isinstance(doc.get("openapi"), str) or not doc["openapi"].startswith("3."):
        return []
    if doc.get("security") or doc.get("servers", [{"url": "/"}]) != [{"url": "/"}]:
        return []
    paths = doc.get("paths")
    if not isinstance(paths, dict):
        return []
    found = []
    for path, item in paths.items():
        if not ROUTE.fullmatch(path) or not isinstance(item, dict):
            continue
        try:
            op = item["post"]
            if any(
                node.get(k)
                for node in (op, item)
                for k in ("parameters", "servers", "security", "deprecated", "$ref")
            ):
                continue
            body = resolve(doc, op["requestBody"]["content"]["application/json"]["schema"])
            if body.get("type") != "object" or any(k in body for k in ("oneOf", "allOf", "anyOf")):
                continue
            fields = body["properties"]
            required = set(body.get("required", []))
            if not isinstance(fields, dict) or any(
                k.lower() in {"api_key", "apikey", "token", "password", "authorization"}
                for k in fields
            ):
                continue
            response = op["responses"]["200"]["content"]["application/json"]
            if not isinstance(response, dict):
                continue
            if path.rstrip("/").endswith("/chat/completions"):
                model = fields["model"].get("default")
                if (
                    fields["messages"]["type"] == "array"
                    and isinstance(model, str)
                    and re.fullmatch(r"[a-zA-Z0-9_./:-]{1,128}", model)
                    and required <= {"model", "messages", "stream"}
                ):
                    found.append(dict(endpoint=path, format="chat", model=model))
                continue
            keys = [k for k in INPUTS if is_text(fields.get(k))]
            if len(keys) != 1:
                continue
            key = keys[0]
            session = next((k for k in SESSIONS if is_text(fields.get(k))), None)
            if required - {key, session}:
                continue
            found.append(dict(endpoint=path, format="json", input=key, session=session, reply=""))
        except (KeyError, AttributeError, ValueError, TypeError, IndexError):
            continue
    return found
