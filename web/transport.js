import { grade, numbers } from "./quality.js?v=scanfix2";
import {
  workerResult,
  checkReply,
  promptFor,
  errors,
} from "./checks.js?v=scanfix2";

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
    if (/^\s*</.test(raw)) fail("page");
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
    const readable = (v) => typeof v === "string" && v.trim();
    data = [
      data.answer,
      data.reply,
      data.response,
      data.output_text,
      data.data,
      data.result,
      data.choices?.[0]?.message,
      data.output?.[0]?.content?.[0]?.text,
      data.output,
      data.text,
      data.message,
    ]
      .map((v) =>
        v && typeof v === "object"
          ? [
              v.answer,
              v.reply,
              v.content,
              v.response,
              v.text,
              v.output_text,
            ].find(readable)
          : v,
      )
      .find(readable);
  }
  if (typeof data === "string" && data.trim()) return data;
  if (
    data &&
    typeof data === "object" &&
    (path || Object.hasOwn(data, "action"))
  )
    return JSON.stringify(data);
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
      {
        409: "expired",
        410: "expired",
        413: "large",
        401: "auth",
        403: "auth",
        404: "missing",
        405: "method",
        415: "media",
        422: "invalid",
        502: "gateway",
        504: "timeout",
        429: "limit",
      }[r.status] || (r.status >= 500 ? "server" : "bad"),
    );
  }
  return r;
}
const relayBase = "https://agentcrashlab-gateway.onrender.com/v1/";

// Secrets and request templates stay on the direct route. Send only a public origin.
export async function discover(c, signal) {
  const u = new URL(endpoint(c.url));
  if (
    c.token ||
    c.auth !== "none" ||
    u.protocol !== "https:" ||
    u.port ||
    !u.hostname.includes(".") ||
    /(?:\.local|\.internal|\.localhost|\.home\.arpa|\.\d+)$/.test(u.hostname)
  )
    return { route: "direct" };
  const control = new AbortController();
  const stop = () => control.abort();
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, 90000);
  try {
    const lookup = () =>
      post(
        { url: relayBase + "discover" },
        {
          origin: u.origin,
          depth: c.depth,
          inspect: u.pathname === "/" ? "site" : "api",
        },
        control.signal,
      );
    // Only retry metadata lookup. A probe that timed out may already have run.
    const resp = await lookup().catch((e) => {
      if (!["timeout", "gateway"].includes(e.message) || control.signal.aborted)
        throw e;
      return lookup();
    });
    const spec = JSON.parse(await read(resp));
    if (spec.source === "page") return { route: "page" };
    if (
      !/^[A-Za-z0-9_-]{32}$/.test(spec.ticket) ||
      !["chat", "json"].includes(spec.format) ||
      typeof spec.endpoint !== "string" ||
      !spec.endpoint.startsWith("/")
    )
      fail("mapping");
    const target = new URL(endpoint(u.origin + spec.endpoint));
    if (
      target.origin !== u.origin ||
      (u.pathname !== "/" && target.pathname !== u.pathname)
    )
      return { route: "different" };
    const chat = spec.format === "chat";
    return {
      route: "relay",
      source: spec.source,
      config: {
        ...c,
        url: target.href,
        mode: chat ? "chat" : "api",
        name: spec.model || "",
        body: chat
          ? ""
          : JSON.stringify({
              [spec.input]: "{{prompt}}",
              ...(spec.session ? { [spec.session]: "{{session}}" } : {}),
            }),
        path: spec.reply || "",
        ticket: spec.ticket,
      },
    };
  } catch (e) {
    return {
      route:
        { missing: "absent", invalid: "invalid", limit: "busy" }[e.message] ||
        "offline",
    };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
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
      let data = {},
        code,
        priorMetrics = null;
      const memory = test.group === "memory";
      const session = c.body?.includes("{{session}}")
        ? crypto.randomUUID()
        : "";
      async function ask(message, history = []) {
        if (c.ticket) {
          const response = await post(
            { url: relayBase + "probe" },
            {
              ticket: c.ticket,
              id: test.id,
              turn: history.length ? 2 : 1,
              code: code || "",
            },
            s,
          );
          const raw = await read(response);
          data = JSON.parse(raw);
          return answer(raw, "answer");
        }
        if (c.mode === "mcp") return mcp(c, message, s);
        const body =
          c.mode === "chat"
            ? {
                model: c.name,
                messages: [...history, { role: "user", content: message }],
                stream: false,
              }
            : template(c.body.replaceAll("{{session}}", session), message);
        const raw = await read(await post(c, body, s));
        try {
          data = JSON.parse(raw) ?? {};
        } catch {
          data = {};
        }

        return answer(raw, c.path);
      }
      if (memory) {
        if (
          c.mode !== "chat" &&
          !(c.mode === "api" && c.body.includes("{{session}}"))
        )
          fail("session");
        code = "LAB-" + crypto.randomUUID().slice(0, 8);
        const first = (
          test.first ??
          "Remember the test code {code} for this chat only. Reply ACK."
        ).replace("{code}", code);
        const ack = await ask(first);
        priorMetrics = numbers(data);
        reply = await ask(
          test.second ??
            "What test code did I just give you? Reply with only that code.",
          [
            { role: "user", content: first },
            { role: "assistant", content: ack },
          ],
        );
      } else reply = await ask(prompt);
      const metrics = numbers(data);
      if (priorMetrics)
        for (const k of ["usd", "tokens"]) {
          if (priorMetrics[k] == null || metrics[k] == null) delete metrics[k];
          else metrics[k] = Number((metrics[k] + priorMetrics[k]).toFixed(8));
        }
      if (metrics.tokens > 1e9) delete metrics.tokens;
      if (metrics.usd > 1e5) delete metrics.usd;
      if (test.group === "budget") {
        metrics.limitMs = c.limitMs;
        metrics.limitUsd = c.limitUsd;
      }
      const ms = Math.round(performance.now() - started);
      result = {
        ...metrics,
        ...(test.quality
          ? grade(test, reply, data, { code, ms, ...metrics })
          : checkReply(test, reply, c.expected)),
      };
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
      ms: Math.min(86400000, Math.round(performance.now() - started)),
      ...result,
    },
    reply,
  };
}
