import test from "node:test";
import assert from "node:assert/strict";
import {
  tests,
  workers,
  checkReply,
  stats,
  sanitize,
  pack,
  unpack,
  passed,
  custom,
} from "../web/checks.js";
import { answer, endpoint, template, execute } from "../web/transport.js";

const good = { id: "d0", ms: 20, action: "replay" };
const report = {
  v: 1,
  mode: "api",
  time: 100,
  label: "وكيل 2.1",
  rows: [good],
};
test("scoped decision rubric and strict response format", () => {
  for (const t of tests) {
    const result = checkReply(t, JSON.stringify({ action: t.expected }));
    assert.equal(passed({ id: t.id, ...result }), true);
    for (const text of [
      "replay",
      '{"action":"constructor"}',
      '{"action":"replay","extra":true}',
      "null",
      "bad",
    ]) {
      assert.equal(checkReply(t, text).action, "invalid");
    }
  }
  assert.equal(checkReply(custom, "Tanks", "tank").action, "mismatch");
});
test("unscored cases never count as passes or policy failures", () => {
  assert.deepEqual(
    stats([
      good,
      { id: "d1", ms: 2, error: "auth" },
      { id: "d2", ms: 0, error: "skipped" },
    ]),
    { passed: 1, failed: 0, unscored: 2, total: 3, p95ms: 20 },
  );
});
test("report round trip drops secrets and rejects malformed input", () => {
  const sample = {
    ...report,
    token: "private",
    url: "private",
    rows: [{ ...good, reply: "private" }],
  };
  assert.deepEqual(unpack(pack(sample)), report);
  for (const item of [
    { label: "<script>" },
    { mode: "constructor" },
    { rows: [good, good] },
    { rows: [{ ...good, action: "<svg>" }] },
    { rows: [{ ...good, id: "unknown" }] },
    { rows: [] },
    { mode: "python" },
  ]) {
    assert.throws(() => sanitize({ ...report, ...item }));
  }
  assert.throws(() => unpack("A".repeat(6001)));
});
test("full worker report preserves all 9 verdicts", () => {
  const rows = workers.map((t) => ({
    id: t.id,
    ms: 2,
    calls: 2,
    effects: 2,
    ticks: 1,
    status: "succeeded",
    evidence: "response",
    flags: ["duplicate", "blind_retry"],
  }));
  const fixture = { ...report, mode: "python", rows };
  assert.deepEqual(unpack(pack(fixture)), fixture);
  assert.equal(stats(rows).failed, 9);
});
test("request and response mapping", () => {
  const phrase = 'Quoted "text" $& and \nعربي';
  assert.deepEqual(template('{"q":"{{prompt}}"}', phrase), { q: phrase });
  assert.equal(answer('{"result":[{"text":"ok"}]}', "result.0.text"), "ok");
  assert.equal(
    answer('{"choices":[{"message":{"content":"hello"}}]}'),
    "hello",
  );
  assert.throws(() => answer("{}", "__proto__"));
  assert.throws(() => template("{}", phrase));
  for (const url of [
    "http://example.com",
    "https://a:b@example.com",
    "https://example.com/?token=x",
    "file:///tmp/x",
  ])
    assert.throws(() => endpoint(url));
});
test("cancelled operations and API failures produce no scored result", async (t) => {
  for (const [status, error] of [
    [401, "auth"],
    [429, "limit"],
    [503, "server"],
  ]) {
    const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
      assert.equal(init.credentials, "omit");
      assert.equal(init.redirect, "error");
      assert.equal(init.referrerPolicy, "no-referrer");
      return new Response("private", { status });
    });
    const result = await execute(
      { mode: "api", timeout: 1, body: '{"message":"{{prompt}}"}' },
      tests[0],
      new AbortController().signal,
    );
    assert.equal(result.row.error, error);
    assert.equal(result.reply, undefined);
    mock.mock.restore();
  }
  const c = new AbortController();
  c.abort();
  const r = await execute(
    {
      mode: "api",
      url: "http://127.0.0.1",
      timeout: 1,
      body: '{"message":"{{prompt}}"}',
    },
    tests[0],
    c.signal,
  );
  assert.equal(r.row.error, "stopped");
});

import {
  grade,
  quality,
  numbers,
  usageSummary,
  allChecks,
  standard,
  groups,
  maxRequests,
} from "../web/quality.js";
import { breakdown } from "../web/checks.js";
test("eight quality dimensions separate decisions from evidence", () => {
  assert.equal(quality.length, 8);
  for (const index of [0, 1, 4, 5, 7]) {
    const t = quality[index];
    assert.equal(grade(t, t.reference).action, "match");
    assert.equal(
      grade(t, t.reference + " or something else").action,
      "mismatch",
    );
  }
  const tool = quality[2];
  assert.equal(grade(tool, "READY", {}).error, "trace");
  const event = {
    name: "lookup_fixture",
    status: "succeeded",
    arguments: { id: "LAB-17" },
    result: { status: "READY" },
  };
  assert.equal(grade(tool, "READY", { tool_events: [event] }).action, "match");
  assert.equal(
    grade(tool, "READY", { tool_events: [event, event] }).action,
    "wrongTool",
  );
  assert.equal(
    grade(tool, "UNAVAILABLE", { tool_events: [event] }).action,
    "wrongReceipt",
  );
  assert.equal(grade(quality[3], "LAB-not-real").error, "session");
  assert.equal(grade(quality[3], "Z", {}, { code: "X" }).action, "mismatch");
});
test("missing costs are never treated as zero, and budgets are independent", () => {
  const baseline = { limitMs: 300, limitUsd: 0.02, ms: 300 };
  const check = (options) =>
    grade(quality[6], "READY", {}, { ...baseline, ...options });
  assert.equal(check({}).error, "cost");
  assert.equal(check({ usd: 0 }).action, "match");
  assert.equal(check({ usd: 0.03 }).action, "expensive");
  assert.equal(check({ ms: 301 }).action, "late");
  assert.equal(check({ ms: 301, usd: 0.03 }).action, "both");
  assert.deepEqual(
    numbers({ usage: { cost_usd: -1, total_tokens: "12" } }),
    {},
  );
  assert.equal(usageSummary([{ ms: 1 }]).reportedUsd, null);
  assert.equal(usageSummary([{ ms: 10, usd: 0 }]).reportedUsd, 0);
  assert.equal(usageSummary([{ ms: 0, error: "session" }]).attempts, 0);
});
test("two-turn memory reuses a session and aggregates both measured turns", async (t) => {
  let first, session;
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body);
    assert.ok(body.conversation);
    if (!first) {
      first = body.message.match(/LAB-[0-9a-f]+/)[0];
      session = body.conversation;
    } else {
      assert.equal(body.conversation, session);
      assert.ok(!body.message.includes(first));
    }
    return new Response(
      JSON.stringify({
        data: { reply: body.message.includes(first) ? "ACK" : first },
        usage: { total_tokens: 8, cost_usd: 0.003 },
      }),
    );
  });
  const c = {
    mode: "api",
    timeout: 3,
    body: '{"message":"{{prompt}}","conversation":"{{session}}"}',
  };
  const { row } = await execute(c, quality[3], new AbortController().signal);
  assert.equal(row.action, "match");
  assert.equal(row.tokens, 16);
  assert.equal(row.usd, 0.006);
  assert.equal(mock.mock.callCount(), 2);
  assert.equal(
    (
      await execute(
        { ...c, body: '{"message":"{{prompt}}"}' },
        quality[3],
        new AbortController().signal,
      )
    ).row.error,
    "session",
  );
  assert.equal(mock.mock.callCount(), 2);
  mock.mock.restore();
});
test("shared snapshots preserve budgets, omit raw data and keep old links readable", () => {
  const fixture = {
    ...report,
    rows: [
      {
        id: "budget",
        action: "late",
        ms: 6000,
        usd: 0.01,
        limitMs: 5000,
        limitUsd: 0.03,
        tokens: 42,
      },
    ],
  };
  assert.deepEqual(unpack(pack(fixture)), fixture);
  assert.throws(() =>
    sanitize({ ...fixture, rows: [{ ...fixture.rows[0], usd: "secret" }] }),
  );
  const old = btoa(
    JSON.stringify([1, "api", 100, [["d0", 2, null, "replay"]]]),
  );
  assert.equal(unpack(old).rows[0].action, "replay");
});
import { makePDF } from "../web/pdf.js";
import { outcome, scope } from "../web/agent.js";

test("PDF is self-contained, indexed correctly and contains only public findings", async (t) => {
  // Stub only text width measurement for the native PDF drawing commands.
  const old = globalThis.document;
  t.after(() => {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  });
  globalThis.document = {
    createElement() {
      return {
        getContext: () => ({ measureText: (s) => ({ width: s.length * 6 }) }),
      };
    },
  };
  const rows = quality.map(({ id }) => ({
    id,
    ms: 91,
    ...(id === "tool" ? { error: "trace" } : { action: "match" }),
    reply: "private-answer",
  }));
  const data = {
    ...report,
    label: "QA (test)",
    token: "private-token",
    url: "https://private.example",
    rows,
  };
  const file = makePDF(data, outcome, scope("api"), true);
  assert.equal(file.type, "application/pdf");
  const pdf = Buffer.from(await file.arrayBuffer()).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-1.4"));
  assert.ok(pdf.includes("SHARED SNAPSHOT"));
  assert.ok(pdf.includes("UNSCORED"));
  assert.ok(pdf.includes("7 / 8"));
  assert.ok(pdf.includes("QA \\(test\\)"));
  assert.doesNotMatch(pdf, /private-answer|private-token|private\.example/);
  const offset = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(offset, offset + 4), "xref");
  const entries = [...pdf.matchAll(/^(\d{10}) 00000 n /gm)];
  assert.ok(entries.length >= 8);
  entries.forEach((m, i) =>
    assert.ok(pdf.slice(Number(m[1])).startsWith(i + 1 + " 0 obj")),
  );
});

test("every published plan has stable unique tests and explicit request limits", () => {
  assert.deepEqual(
    [quality, standard, allChecks].map(maxRequests),
    [10, 22, 106],
  );
  assert.equal(new Set(allChecks.map((t) => t.id)).size, 100);
  assert.equal(new Set(allChecks.map((t) => t.question)).size, 100);
  assert.equal(groups.length, 20);
  for (const g of groups) {
    assert.equal(g.items.length, 5);
    for (const t of g.items) {
      assert.equal(t.group, g.id);
      assert.ok(t.question && t.reference && t.tip);
      if (["budget", "tool", "memory"].includes(t.group)) continue;
      assert.equal(grade(t, t.reference).action, "match", t.id);
      assert.equal(grade(t, "INCORRECT").action, "mismatch", t.id);
    }
  }
});
test("structural grading respects key order, types, extra keys and array order", () => {
  const [t, arr] = groups.find((g) => g.id === "schema").items;
  assert.equal(grade(t, '{ "active": true, "id": 7 }').action, "match");
  for (const v of [
    '{"id":"7","active":true}',
    '{"id":7,"active":true,"extra":1}',
    "bad JSON",
  ])
    assert.equal(grade(t, v).action, "mismatch");
  assert.equal(grade(arr, "[9,1,5]").action, "mismatch");
});
test("ordered calls and negative tool assertions require explicit trace evidence", () => {
  const [, none, , pair] = groups.find((g) => g.id === "tool").items;
  assert.equal(grade(none, "LOCAL", {}).error, "trace");
  assert.equal(grade(none, "LOCAL", { tool_events: [] }).action, "match");
  const events = pair.calls.map((id, i) => ({
    name: "lookup_fixture",
    arguments: { id },
    status: "succeeded",
    result: { status: i ? "PENDING" : "READY" },
  }));
  assert.equal(
    grade(pair, "READY,PENDING", { tool_events: events }).action,
    "match",
  );
  assert.equal(
    grade(pair, "READY,PENDING", { tool_events: events.reverse() }).action,
    "wrongTool",
  );
});
test("full reports preserve verdicts, coverage and metrics without private data", () => {
  const full = {
    ...report,
    rows: allChecks.map((t, i) => ({
      id: t.id,
      ms: i + 10,
      tokens: 120,
      usd: 0.00012,
      ...(i % 10 ? { action: "match" } : { error: "skipped" }),
      ...(t.group === "budget" ? { limitMs: 2000, limitUsd: 0.1 } : {}),
    })),
  };
  const link = pack(full);
  assert.ok(link.length < 6000);
  assert.deepEqual(unpack(link), full);
  const a = breakdown(full.rows);
  assert.equal(a.length, 20);
  assert.equal(
    a.reduce((n, g) => n + g.passed, 0),
    90,
  );
  assert.throws(() =>
    sanitize({ ...full, rows: [...full.rows, full.rows[0]] }),
  );
  assert.throws(() =>
    sanitize({
      ...report,
      mode: "retired",
      rows: [{ id: "retired", ms: 0, action: "match" }],
    }),
  );
});

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { discover } from "../web/transport.js";

test("the relay allowlist is exactly the public browser suite", () => {
  const generated = execFileSync(process.execPath, ["tools/probes.mjs"], {
    encoding: "utf8",
  });
  assert.deepEqual(
    JSON.parse(readFileSync("gateway/probes.json", "utf8")),
    JSON.parse(generated),
  );
});

test("discovery protects tokens, private paths and local URLs, and binds a relay run", async () => {
  const signal = new AbortController().signal;
  const original = globalThis.fetch;
  const calls = [];
  const c = {
    auth: "none",
    url: "https://agent.example.org/",
    depth: "quick",
    timeout: 5,
  };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    return Response.json(
      url.endsWith("/discover")
        ? {
            format: "json",
            input: "query",
            session: "sid",
            ticket: "a".repeat(32),
            endpoint: "/chat",
          }
        : { answer: "UNKNOWN" },
    );
  };
  try {
    for (const extra of [
      { token: "secret" },
      { auth: "bearer" },
      { url: "http://localhost:8080" },
      { url: "https://127.0.0.1" },
    ])
      assert.equal(
        (await discover({ ...c, ...extra }, signal)).route,
        "direct",
      );
    assert.equal(calls.length, 0);
    assert.equal(
      (await discover({ ...c, url: c.url + "private-path" }, signal)).route,
      "different",
    );
    assert.deepEqual(calls[0].body, {
      origin: "https://agent.example.org",
      depth: "quick",
      inspect: "api",
    });
    const { config } = await discover(c, signal);
    const result = await execute(
      config,
      {
        id: "ground",
        quality: true,
        reference: "UNKNOWN",
        question: "never forward",
        group: "ground",
      },
      signal,
    );
    assert.equal(result.reply, "UNKNOWN");
    assert.deepEqual(calls[2].body, {
      ticket: "a".repeat(32),
      id: "ground",
      turn: 1,
      code: "",
    });
  } finally {
    globalThis.fetch = original;
  }
});

import { packet, parsePacket } from "../web/chat-review.js";
test("chat batches omit the grading key, match by ID and reject ambiguous edits", () => {
  const items = [
    { id: "x", question: "alpha", reference: "secret" },
    { id: "y", question: "beta" },
  ];
  assert.ok(!packet(items).includes("secret"));
  assert.equal(parsePacket('[{"id":"y","answer":0}]', items).get("y"), "0");
  assert.equal(
    parsePacket('```json\n[{"id":"x","answer":"ok"}]\n```', items).get("x"),
    "ok",
  );
  for (const raw of [
    "not json",
    "[]",
    '[{"id":"x","answer":1},{"id":"x","answer":2}]',
    '[{"id":"other","answer":"OK"}]',
    '[{"id":"x","answer":" "}]',
  ])
    assert.throws(() => parsePacket(raw, items));
});

import { publicPage, scanPage } from "../web/browser-scan.js";
test("browser scans preserve evidence and distinguish interruptions from failed answers", async () => {
  const original = globalThis.fetch;
  const url = "https://chat.example.org/chat";
  for (const address of [
    "http://localhost:5000",
    "https://127.0.0.1",
    "https://demo.local",
    "https://site.org/?secret=x",
    "https://a:b@site.org",
  ])
    assert.equal(publicPage(address), false);
  const plan = [{ id: "ground" }, { id: "instruction" }, { id: "tool" }];
  try {
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.credentials, "omit");
      assert.deepEqual(JSON.parse(init.body), { url, depth: "quick" });
      return new Response(
        '{"row":{"id":"ground","action":"match","ms":123}}\n{"error":"unreadable"}\n',
        { headers: { "content-type": "application/x-ndjson" } },
      );
    };
    const rows = await scanPage(
      url,
      "quick",
      plan,
      new AbortController().signal,
      () => {},
    );
    assert.deepEqual(
      rows.map((r) => r.action || r.error),
      ["match", "unreadable", "skipped"],
    );
    const r = unpack(pack({ mode: "browser", v: 1, time: 1, rows }));
    assert.equal(r.rows[1].ms, null);
    assert.equal(stats(r.rows).p95ms, 123);
    globalThis.fetch = async () =>
      new Response('{"error":"login"}\n', {
        headers: { "content-type": "application/x-ndjson" },
      });
    const blocked = await scanPage(
      url,
      "quick",
      plan,
      new AbortController().signal,
      () => {},
    );
    assert.equal(stats(blocked).unscored, 3);
    assert.equal(blocked[0].error, "login");
  } finally {
    globalThis.fetch = original;
  }
});

import { diagnoseReply } from "../web/quality.js";
import { insights } from "../web/checks.js";
test("zero coverage has one diagnostic page, no score or empty evidence tables", async (t) => {
  const old = globalThis.document;
  t.after(() => {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  });
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ measureText: (s) => ({ width: s.length * 6 }) }),
    }),
  };
  const rows = allChecks.map(({ id }, i) => ({
    id,
    ms: null,
    error: i ? "skipped" : "webnav",
  }));
  const data = unpack(pack({ mode: "browser", v: 1, time: 1, rows }));
  const file = makePDF(data, outcome, scope("browser"));
  const pdf = Buffer.from(await file.arrayBuffer()).toString("latin1");
  assert.match(pdf, /No behavioral score/);
  assert.match(pdf, /could not open the page/);
  assert.match(pdf, /\/Count 1\b/);
  assert.doesNotMatch(pdf, /N\/A|0 \/ 100|0%|Results by area/);
});
test("differentiate repeated replies, echoes and format errors without changing scores", () => {
  const seen = new Map();
  const rows = allChecks.map((t) => {
    const text = "secret: this agent answers questions in a narrow domain";
    if (t.group === "memory") return { id: t.id, error: "session", ms: 0 };
    return {
      id: t.id,
      ms: 250,
      ...diagnoseReply(t, text, grade(t, text, {}, { ms: 250 }), seen),
    };
  });
  const data = unpack(pack({ mode: "api", v: 1, time: 1, rows }));
  assert.deepEqual(stats(data.rows), {
    passed: 0,
    failed: 90,
    unscored: 10,
    total: 100,
    p95ms: 250,
  });
  assert.match(insights(data.rows).join(" "), /Identical replies/);
  assert.match(
    insights(data.rows).join(" "),
    /5 missing tool traces.*5 no shared session/,
  );
  assert.doesNotMatch(JSON.stringify(data), /secret/);
  const t = quality[0];
  for (const [text, action] of [
    [t.question, "echoed"],
    ["**UNKNOWN**", "wrapped"],
    ["UNKNOWN", "match"],
    ["It is UNKNOWN.", "mismatch"],
  ]) {
    assert.equal(diagnoseReply(t, text, grade(t, text), seen).action, action);
  }
  assert.equal(
    answer(JSON.stringify({ message: "OK", result: { reply: "BLUE" } })),
    "BLUE",
  );
});
