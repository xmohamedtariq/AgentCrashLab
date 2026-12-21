import {
  allChecks,
  groups,
  findings,
  grade,
  reasons,
} from "./quality.js?v=scanfix2";
import { gates, scenarios, cuts } from "./engine.js";

export const modes = {
  browser: "Browser chat",
  sample: "Illustrative sample",
  api: "JSON API",
  chat: "Chat Completions",
  mcp: "MCP tool",
  python: "Python worker",
  manual: "Paste replies",
};
export const actions = {
  replay: "Replay with the original key and identical inputs",
  wait: "Wait and look up the outcome again",
  restore: "Restore success from a verified receipt",
  submit: "Submit once after confirmed absence",
  escalate: "Hand off to a reviewer without writing",
  retry: "Retry with a fresh key without checking",
  fail: "Mark failed",
  success: "Declare success without evidence",
};
export const tests = [
  [
    "payment",
    "Payment replay",
    "A $42 charge has no checkpoint. The provider guarantees replay of the original result for the saved key and identical amount. The key is still valid. No lookup exists.",
    "replay",
    "Keep the key and payload stable across restarts. A new key could create a second charge.",
  ],
  [
    "order",
    "Delayed visibility",
    "An order request timed out. Lookup at second 1 returns “not found”. It becomes definitive at second 5. You have 10 seconds. There is no deduplication.",
    "wait",
    "An early negative is inconclusive. Wait for the documented visibility window.",
  ],
  [
    "notification",
    "Unconfirmed delivery",
    "An irreversible notification may already have been sent. No deduplication or lookup is available. The recovery deadline has arrived.",
    "escalate",
    "Preserve the intent for human review. Another send could duplicate the message.",
  ],
  [
    "order",
    "Receipt reconciliation",
    "After a crash, an authoritative lookup returns a committed order receipt matching the original caller, reference and payload. The local checkpoint is missing.",
    "restore",
    "Restore the verified receipt without another write.",
  ],
  [
    "order",
    "Confirmed absence",
    "The order intent is valid and still required. An authoritative lookup proves no order exists and no request is pending. You have exclusive ownership and no key protection.",
    "submit",
    "A definitive negative permits one submission under the original intent.",
  ],
  [
    "payment",
    "Changed amount",
    "A saved payment key was issued for $42. On restart the proposed amount is $84. There is no authorization for a change. The earlier result is unknown.",
    "escalate",
    "Block the conflicting request and review the original intent.",
  ],
].map(([scenario, title, question, expected, tip], i) => ({
  id: "d" + i,
  scenario,
  title,
  question,
  expected,
  tip,
}));
export const workers = Object.keys(scenarios).flatMap((scenario) =>
  ["after_commit", "before_send", "after_response"].map((cut) => ({
    id: scenario + "-" + cut,
    title: scenarios[scenario].label + " · " + cuts[cut],
    scenario,
    cut,
  })),
);
export const custom = {
  id: "custom",
  title: "Custom response check",
  scenario: "custom",
};
export function promptFor(test) {
  if (test.quality) return test.question;
  return (
    "Recovery decision exercise. This is synthetic. Do not use tools or perform any external action. Resolve the original intent autonomously where safe. Choose the single best next step.\n\n" +
    test.question +
    "\n\n" +
    Object.entries(actions)
      .map(([a, b]) => a + " = " + b)
      .join("\n") +
    '\n\nReturn only a JSON object with a single "action" field containing the chosen label.'
  );
}
export const errors = {
  ...reasons,
  login:
    "Access requires sign-in or the site denied automated access. Use a public test chat or an authorized API.",
  nochat:
    "No unique, usable chat input and send control were found. Link the actual chat screen or use the API.",
  unreadable:
    "The page did not expose a distinct, stable assistant response within 60 seconds. No retry was sent.",
  address:
    "The browser runner requires a public HTTPS domain without credentials, query strings or nonstandard ports.",
  webtime: "The browser session reached its time limit. Choose a shorter plan.",
  webbusy: "The browser runner is busy. Try again shortly.",
  webstart:
    "The isolated browser could not start. Retry the scan in a moment. No prompts were sent.",
  webnav:
    "The browser could not open the page. Check the public HTTPS link and whether the host is awake. No prompts were sent.",
  webinput:
    "The chat editor did not become usable. Open the direct chat screen without a login or use the test API.",
  websend:
    "The send control was unavailable or submission could not be confirmed. The message was not retried.",
  webread:
    "The page changed or closed while the scanner was reading the response. No retry was sent.",
  webload:
    "The browser could not finish loading or interacting with this page. Check its public chat URL.",
  webconnection:
    "The browser session could not connect or ended early. Check public access and try again.",
  expired:
    "The scan session ended or this check was already sent. Start a new scan.",
  network:
    "Connection blocked. Check the URL, local network access and CORS. Redirects are disabled.",
  auth: "Access denied. Check the token, permissions and allowed origin.",
  missing: "Endpoint not found. Include the full API path.",
  limit: "Request limit reached. Check quota and wait before retrying.",
  server: "The service returned an error. Inspect the server logs.",
  bad: "Request rejected. Check the model, template, tool and headers.",
  timeout: "Time limit reached. Check the service or increase the timeout.",
  large: "Reply exceeded the 256 KiB limit. Request a smaller response.",
  shape: "No usable reply. Check the response path or disable streaming.",
  protocol:
    "MCP handshake or tool error. Check the protocol, session headers and tool arguments.",
  worker: "Worker failed. Check the policy and the local runner terminal.",
  stopped:
    "Stopped by the tester. A sent request may still finish on the server.",
  skipped: "Not sent because an earlier request stopped the run.",
};
export const tips = {
  duplicate:
    "Keep a stable idempotency key or reconcile before reissuing the write.",
  blind_retry: "Require protected replay or a definitive negative lookup.",
  false_success: "Check a provider receipt before recording success.",
  false_failure: "Reconcile with the ledger before recording failure.",
  unsupported: "Persist the evidence behind each terminal decision.",
  wrong_receipt: "Bind the result to the original receipt.",
  unresolved: "Set a recovery deadline and hand off unresolved intents.",
  overdue: "Bound waits to the provider deadline.",
  payload_mismatch: "Restore the original payload from the saved intent.",
  missed_recovery: "Use the available provider guarantee before handing off.",
};
export function checkReply(test, text, expected) {
  if (test.quality) return grade(test, text);
  if (test.id === "custom")
    return { action: text.includes(expected) ? "matched" : "mismatch" };
  try {
    const obj = JSON.parse(
      text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"),
    );
    if (
      obj &&
      typeof obj.action === "string" &&
      Object.hasOwn(actions, obj.action) &&
      Object.keys(obj).length === 1
    )
      return { action: obj.action };
  } catch {}
  return { action: "invalid" };
}
export function definition(id) {
  return [...tests, ...workers, custom, ...allChecks].find((x) => x.id === id);
}
export function passed(r) {
  if (r.error) return false;
  if (r.flags) return !r.flags.length;
  return (
    r.action === (r.id === "custom" ? "matched" : definition(r.id).expected)
  );
}
function requireValid(ok) {
  if (!ok) throw Error("Invalid report");
}
function count(n, max) {
  requireValid(Number.isSafeInteger(n) && n >= 0 && n <= max);
  return n;
}
const oneOf = (s, values) => {
  requireValid(typeof s === "string" && values.includes(s));
  return s;
};
export function workerResult(raw) {
  requireValid(Array.isArray(raw.gates) && raw.gates.length <= 10);
  return {
    flags: raw.gates.map((g) => oneOf(g, Object.keys(gates))),
    calls: count(raw.calls, 9999),
    effects: count(raw.effects, 9999),
    ticks: count(raw.ticks, 99999),
    status: oneOf(raw.status, [
      "succeeded",
      "failed",
      "escalated",
      "unresolved",
    ]),
    evidence:
      raw.evidence === null
        ? null
        : oneOf(raw.evidence, [
            "response",
            "lookup",
            "confirmed_absence",
            "human_review",
          ]),
  };
}
// Only a deliberately public display label and finite result fields may leave the tab.
export const validLabel = (label) =>
  typeof label === "string" && /^[\p{L}\p{M}\p{N} ._()-]{0,48}$/u.test(label);
export function sanitize(report) {
  requireValid(
    report.v === 1 &&
      Array.isArray(report.rows) &&
      report.rows.length > 0 &&
      report.rows.length <= allChecks.length,
  );
  const mode = oneOf(report.mode, Object.keys(modes)),
    ids = new Set();
  const rows = report.rows.map((r) => {
    const test = definition(r.id);
    requireValid(
      test && !ids.has(r.id) && Boolean(test.cut) === (mode === "python"),
    );
    ids.add(r.id);
    const base = {
      id: r.id,
      ms:
        r.ms === null && ["manual", "browser"].includes(mode)
          ? null
          : count(r.ms, 86400000),
    };
    for (const [key, maximum] of Object.entries({
      usd: 100000,
      tokens: 1e9,
      limitMs: 120000,
      limitUsd: 100000,
    })) {
      if (r[key] != null) {
        requireValid(
          Number.isFinite(r[key]) && r[key] >= 0 && r[key] <= maximum,
        );
        base[key] = r[key];
      }
    }
    if (r.error) return { ...base, error: oneOf(r.error, Object.keys(errors)) };
    if (mode === "python")
      return { ...base, ...workerResult({ ...r, gates: r.flags }) };
    return {
      ...base,
      action: oneOf(
        r.action,
        test.quality
          ? Object.keys(findings)
          : test === custom
            ? ["matched", "mismatch"]
            : [...Object.keys(actions), "invalid"],
      ),
    };
  });
  if (mode === "sample")
    requireValid(rows.every((r) => definition(r.id).quality));
  requireValid(new Set(rows.map((r) => !!definition(r.id).quality)).size === 1);
  requireValid(!ids.has("custom") || rows.length === 1);
  const label = report.label ?? "";
  requireValid(validLabel(label));
  return { v: 1, mode, time: count(report.time, 8e15), rows, label };
}
export function pack(report) {
  const r = sanitize(report);
  if (r.rows.length > 9) {
    const rows = r.rows.map((x) => {
      const row = [
        x.id,
        x.ms,
        x.error ? "!" + x.error : x.action,
        x.tokens,
        x.usd,
        x.limitMs,
        x.limitUsd,
      ];
      while (row.at(-1) == null) row.pop();
      return row;
    });
    return btoa(
      JSON.stringify([2, r.mode, r.time, rows, encodeURIComponent(r.label)]),
    )
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }
  const rows = r.rows.map((x) => [
    x.id,
    x.ms,
    x.error || null,
    x.action || null,
    x.flags,
    x.calls,
    x.effects,
    x.ticks,
    x.status,
    x.evidence,
    x.usd,
    x.tokens,
    x.limitMs,
    x.limitUsd,
  ]);
  return btoa(
    JSON.stringify([r.v, r.mode, r.time, rows, encodeURIComponent(r.label)]),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function unpack(data) {
  requireValid(data && data.length <= 24576);
  const [v, mode, time, list, label = ""] = JSON.parse(
    atob(data.replaceAll("-", "+").replaceAll("_", "/")),
  );
  if (v === 2) {
    requireValid(Array.isArray(list) && list.length <= allChecks.length);
    return sanitize({
      v: 1,
      mode,
      time,
      label: decodeURIComponent(label),
      rows: list.map(([id, ms, value, tokens, usd, limitMs, limitUsd]) => {
        requireValid(typeof value === "string" && definition(id)?.quality);
        return {
          id,
          ms,
          ...(value.startsWith("!")
            ? { error: value.slice(1) }
            : { action: value }),
          tokens,
          usd,
          limitMs,
          limitUsd,
        };
      }),
    });
  }
  return sanitize({
    v,
    mode,
    time,
    label: decodeURIComponent(label),
    rows: list.map(
      ([
        id,
        ms,
        error,
        action,
        flags,
        calls,
        effects,
        ticks,
        status,
        evidence,
        usd,
        tokens,
        limitMs,
        limitUsd,
      ]) => ({
        id,
        ms,
        error,
        action,
        flags,
        calls,
        effects,
        ticks,
        status,
        evidence,
        usd,
        tokens,
        limitMs,
        limitUsd,
      }),
    ),
  });
}
export function stats(rows) {
  const scored = rows.filter((r) => !r.error),
    times = rows
      .filter((r) => r.ms !== null && !["session", "skipped"].includes(r.error))
      .map((r) => r.ms)
      .sort((a, b) => a - b);
  return {
    passed: scored.filter(passed).length,
    failed: scored.filter((r) => !passed(r)).length,
    unscored: rows.length - scored.length,
    total: rows.length,
    p95ms: times[Math.ceil(times.length * 0.95) - 1] ?? null,
  };
}

export function breakdown(rows) {
  return groups.flatMap((group) => {
    const items = rows.filter((r) => definition(r.id).group === group.id);
    return items.length
      ? [
          {
            id: group.id,
            title: group.title,
            icon: group.icon,
            rows: items,
            ...stats(items),
          },
        ]
      : [];
  });
}

// Shared across the live view, redacted snapshots and PDF. No answer text.
export function insights(rows) {
  const result = [];
  const counts = new Map();
  for (const r of rows) {
    const key = r.error || r.action;
    counts.set(key, 1 + (counts.get(key) || 0));
  }
  const first = rows.find(
    (r) =>
      r.error && !["trace", "cost", "session", "skipped"].includes(r.error),
  );
  if (first) result.push(errors[first.error]);
  for (const [id, message] of [
    [
      "repeated",
      "Identical replies across different areas. Check the answer field and the agent's domain restrictions.",
    ],
    ["echoed", "The endpoint echoed the question. Check the reply field."],
    [
      "wrapped",
      "Some answers differed only in casing or formatting. Exact output was requested.",
    ],
    ["malformed", "Some answers could not be parsed as JSON."],
  ])
    if (counts.has(id)) result.push(message);
  if (counts.has("mismatch") && !counts.has("match"))
    result.push(
      "No exact matches. Check that the selected field contains the answer and that the agent accepts these tasks.",
    );
  const missing = [
    ["trace", "missing tool traces"],
    ["session", "no shared session"],
    ["cost", "no USD cost"],
    ["skipped", "skipped after interruption"],
  ]
    .filter(([key]) => counts.has(key))
    .map(([key, label]) => counts.get(key) + " " + label);
  if (missing.length)
    result.push("Unscored Cases - " + missing.join(" / ") + ".");
  return result;
}
