import { workerResult, checkReply, promptFor, errors } from "./checks.js";

export function endpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw Error("Enter a complete endpoint URL.");
  }
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  )
    throw Error("Use HTTPS or a local loopback address.");
  if (url.username || url.password || url.hash || url.search)
    throw Error(
      "Remove credentials, query parameters and fragments from the endpoint.",
    );
  return url.href;
}
export function template(source, prompt) {
  if (!source.includes("{{prompt}}"))
    throw Error("Include {{prompt}} inside a JSON string.");
  let data;
  try {
    data = JSON.parse(
      source.replaceAll("{{prompt}}", () =>
        JSON.stringify(prompt).slice(1, -1),
      ),
    );
  } catch {
    throw Error(
      "Enter a valid JSON object with a quoted {{prompt}} placeholder.",
    );
  }
  if (!data || Array.isArray(data) || typeof data !== "object")
    throw Error("Expected a JSON object.");
  return data;
}
function fail(code) {
  throw Error(code);
}
export function answer(raw, path = "") {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    if (!path && raw.trim() && !/^\s*(?:<|data:)/i.test(raw)) return raw;
    fail("shape");
  }
  if (path) {
    for (const part of path.split(".")) {
      if (!data || !Object.hasOwn(data, part)) fail("shape");
      data = data[part];
    }
  } else if (
    data &&
    typeof data === "object" &&
    !Object.hasOwn(data, "action")
  ) {
    data =
      data.choices?.[0]?.message?.content ??
      data.output_text ??
      data.reply ??
      data.response ??
      data.answer ??
      data.message?.content ??
      data.message ??
      data.output ??
      data.text ??
      data;
  }
  if (typeof data === "string" && data.trim()) return data;
  if (data && typeof data === "object") return JSON.stringify(data);
  fail("shape");
}
async function read(res, id) {
  if (!res.body) fail("shape");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      size += value?.length || 0;
      if (size > 262144) fail("large");
      buffer += decoder.decode(value, { stream: !done });
      if (
        id !== undefined &&
        res.headers.get("content-type")?.includes("text/event-stream")
      ) {
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = done ? "" : parts.pop();
        for (const item of parts) {
          const msg = item
            .split(/\r?\n/)
            .filter((s) => s.startsWith("data:"))
            .map((s) => s.slice(5).trimStart())
            .join("\n");
          if (msg && JSON.parse(msg).id === id) return msg;
        }
        if (done) fail("protocol");
      }
      if (done) return buffer;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}
async function post(c, body, signal, extra = {}) {
  const headers = { "Content-Type": "application/json", ...extra };
  if (c.token)
    headers[c.auth === "key" ? "X-API-Key" : "Authorization"] =
      c.auth === "key" ? c.token : "Bearer " + c.token;
  const r = await fetch(c.url, {
    method: "POST",
    body: JSON.stringify(body),
    headers,
    signal,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) {
    r.body?.cancel().catch(() => {});
    fail(
      { 401: "auth", 403: "auth", 404: "missing", 429: "limit" }[r.status] ||
        (r.status >= 500 ? "server" : "bad"),
    );
  }
  return r;
}
// Each case starts its own MCP session, with no cross-case conversational state.
async function mcp(c, prompt, signal) {
  const headers = { Accept: "application/json, text/event-stream" };
  async function rpc(method, params, id) {
    const res = await post(
      c,
      { jsonrpc: "2.0", id, method, params },
      signal,
      headers,
    );
    if (!id) {
      await res.body?.cancel();
      return;
    }
    const session = res.headers.get("Mcp-Session-Id");
    if (session) headers["Mcp-Session-Id"] = session;
    const json = JSON.parse(await read(res, id));
    if (
      json.jsonrpc !== "2.0" ||
      json.id !== id ||
      json.error ||
      !json.result ||
      json.result.isError
    )
      fail("protocol");
    return json.result;
  }
  const init = await rpc(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "AgentCrashLab", version: "1.0.0" },
    },
    1,
  );
  if (!["2025-06-18", "2025-03-26"].includes(init.protocolVersion))
    fail("protocol");
  headers["MCP-Protocol-Version"] = init.protocolVersion;
  await rpc("notifications/initialized", {});
  const result = await rpc(
    "tools/call",
    { name: c.name, arguments: template(c.body, prompt) },
    2,
  );
  const txt = result.content?.find((v) => v.type === "text")?.text;
  if (
    result.structuredContent &&
    (c.path || result.structuredContent.action || !txt)
  )
    return answer(JSON.stringify(result.structuredContent), c.path);
  return answer(txt || "", c.path);
}
export async function execute(c, test, signal) {
  const started = performance.now(),
    controller = new AbortController();
  const stop = () => controller.abort();
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, c.timeout * 1000);
  let result, reply;
  try {
    const s = controller.signal;
    if (c.mode === "python") {
      const response = await post(
        c,
        { scenario: test.scenario, cut: test.cut },
        s,
      );
      try {
        result = workerResult(JSON.parse(await read(response)));
      } catch {
        fail("worker");
      }
    } else {
      const prompt = test.id === "custom" ? c.prompt : promptFor(test);
      if (c.mode === "mcp") reply = await mcp(c, prompt, s);
      else {
        const body =
          c.mode === "chat"
            ? {
                model: c.name,
                messages: [{ role: "user", content: prompt }],
                stream: false,
              }
            : template(c.body, prompt);
        reply = answer(await read(await post(c, body, s)), c.path);
      }
      result = checkReply(test, reply, c.expected);
    }
  } catch (e) {
    result = {
      error: signal.aborted
        ? "stopped"
        : controller.signal.aborted
          ? "timeout"
          : Object.hasOwn(errors, e.message)
            ? e.message
            : c.mode === "mcp" && e instanceof SyntaxError
              ? "protocol"
              : "network",
    };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
  return {
    row: {
      id: test.id,
      ms: Math.round(performance.now() - started),
      ...result,
    },
    reply,
  };
}
