const service = "https://agentcrashlab-webchat.onrender.com/v1/chat";
const terminal = new Set([
  "address",
  "login",
  "nochat",
  "unreadable",
  "webtime",
  "webbusy",
  "webconnection",
  "webload",
  "webstart",
  "webnav",
  "webinput",
  "websend",
  "webread",
  "stopped",
]);
const stages = new Map([
  ["launching", "Starting an isolated browser…"],
  ["retrying", "Restarting the browser before sending the first message…"],
  ["loading", "Opening the page. A sleeping host may take up to 95 seconds…"],
  ["finding", "Waiting for the page to show a usable chat input…"],
]);
export function publicPage(value) {
  const u = new URL(value);
  return (
    u.protocol === "https:" &&
    !u.port &&
    !u.username &&
    !u.password &&
    !u.search &&
    !u.hash &&
    u.hostname.includes(".") &&
    !/(?:\.(?:local|internal|localhost|home\.arpa)|\.\d+)$/.test(u.hostname)
  );
}
// The remote runner sends only progress, numeric timings and enumerated findings.
export async function scanPage(url, depth, plan, signal, update) {
  const rows = [];
  const controller = new AbortController(),
    abort = () => controller.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 14 * 60 * 1000);
  let error = "webconnection";
  try {
    if (!publicPage(url)) throw Error("address");
    let res;
    for (let attempt = 0; attempt < 5; attempt++) {
      res = await fetch(service, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, depth }),
        signal: controller.signal,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (res.status !== 429 || attempt === 4) break;
      update(null, rows);
      await new Promise((resolve, reject) => {
        const stop = () => {
          clearTimeout(handle);
          reject(Error("stopped"));
        };
        const handle = setTimeout(() => {
          controller.signal.removeEventListener("abort", stop);
          resolve();
        }, 16000);
        if (controller.signal.aborted) stop();
        else controller.signal.addEventListener("abort", stop, { once: true });
      });
    }
    if (!res.ok)
      throw Error(
        res.status === 429
          ? "webbusy"
          : res.status === 400
            ? "address"
            : "webconnection",
      );
    if (!res.headers.get("content-type")?.includes("application/x-ndjson"))
      throw Error("webconnection");
    let buffer = "";
    for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
      buffer += part;
      if (buffer.length > 64000) throw Error("webload");
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (stages.has(event.state))
          update(null, rows, stages.get(event.state));
        if (event.error) throw Error(event.error);
        if (event.done && rows.length === plan.length) return rows;
        const t = plan[rows.length];
        if (event.row) {
          if (!t || t.id !== event.row.id) throw Error("webload");
          rows.push(event.row);
        }
        if (event.checking || event.row) update(t, rows);
      }
    }
  } catch (e) {
    error = signal.aborted
      ? "stopped"
      : controller.signal.aborted
        ? "webtime"
        : terminal.has(e.message)
          ? e.message
          : "webconnection";
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    controller.abort();
  }
  for (const [index, t] of plan.slice(rows.length).entries())
    rows.push({ id: t.id, ms: null, error: index === 0 ? error : "skipped" });
  return rows;
}
