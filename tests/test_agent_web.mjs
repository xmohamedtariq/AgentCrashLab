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
