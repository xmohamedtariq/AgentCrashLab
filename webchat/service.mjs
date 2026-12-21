import http from "node:http";
import { readFileSync } from "node:fs";
import { target } from "./guard.mjs";
import { browse, plans, reason } from "./chat.mjs";
const ORIGIN = "https://xmohamedtariq.github.io";
const recent = [];
let active = false;
const demo = readFileSync(new URL("./demo.html", import.meta.url));
const service = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.url === "/health" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end('{"status":"ok"}');
  }
  if (req.url === "/demo" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(demo);
  }
  if (req.url !== "/v1/chat" || req.headers.origin !== ORIGIN) {
    res.writeHead(403);
    return res.end();
  }
  res.setHeader("Access-Control-Allow-Origin", ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  if (
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json" ||
    !(+req.headers["content-length"] <= 1800)
  ) {
    res.writeHead(400);
    return res.end();
  }
  let url, plan;
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 1800) throw Error();
    }
    const data = JSON.parse(raw);
    if (Object.keys(data).sort().join() !== "depth,url") throw Error();
    url = target(data.url);
    plan = plans.get(data.depth);
    if (!plan) throw Error();
  } catch {
    res.writeHead(400);
    return res.end();
  }
  const time = Date.now();
  while (recent.length && time - recent[0].time > 60000) recent.shift();
  if (
    active ||
    recent.length >= 12 ||
    recent.filter((x) => x.host === url.hostname).length >= 4
  ) {
    res.writeHead(429, { "Retry-After": "15" });
    return res.end();
  }
  active = true;
  recent.push({ host: url.hostname, time });
  const controller = new AbortController();
  const disconnect = () => controller.abort();
  res.on("close", disconnect);
  let stage = "opening",
    completed = 0;
  const emit = (event) => {
    if (event.state && event.state !== "working") stage = event.state;
    if (event.checking) stage = "checking";
    if (event.row) completed++;
    if (!res.destroyed && !res.writableEnded)
      res.write(JSON.stringify(event) + "\n");
  };
  res.writeHead(200, {
    "Content-Type": "application/x-ndjson",
    "X-Accel-Buffering": "no",
    "Cache-Control": "no-cache, no-store, no-transform",
  });
  emit({ state: "opening" });
  const heartbeat = setInterval(() => emit({ state: "working" }), 5000);
  const deadline = setTimeout(disconnect, 12 * 60 * 1000);
  try {
    await browse(url, plan, emit, controller.signal);
    emit({ done: true });
  } catch (e) {
    const error = controller.signal.aborted ? "webtime" : reason(e);
    console.log(
      "Chat scan stopped",
      error,
      stage,
      completed,
      Date.now() - time,
    );
    emit({ error });
  } finally {
    clearInterval(heartbeat);
    clearTimeout(deadline);
    active = false;
    res.end();
  }
});
service.requestTimeout = 12000;
service.headersTimeout = 9000;
service.listen(Number(process.env.PORT || 8090), "0.0.0.0");
