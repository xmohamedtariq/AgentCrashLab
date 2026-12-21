import { scanPage, publicPage } from "./browser-scan.js?v=scanfix2";
import { packet, parsePacket } from "./chat-review.js?v=scanfix2";
import {
  quality,
  allChecks,
  groups,
  standard,
  grade,
  diagnoseReply,
  usageSummary,
  maxRequests,
  requiresApi,
} from "./quality.js?v=scanfix2";
import {
  execute,
  endpoint,
  template,
  discover,
} from "./transport.js?v=scanfix2";
import {
  definition,
  breakdown,
  insights,
  passed,
  errors,
  sanitize,
  stats,
  pack,
  unpack,
  validLabel,
  modes,
} from "./checks.js?v=scanfix2";
import { scope, outcome } from "./agent.js?v=scanfix2";

import { iris } from "./iris.js?v=1";
import { downloadPDF } from "./pdf.js?v=scanfix2";
const key = "acl:scans-v1";
const $ = (id) => document.getElementById("st-" + id);
const val = (id) => $(id).value.trim();
const when = (time) =>
  new Date(time).toISOString().slice(0, 19).replace("T", " ") + " UTC";
const ms = (n) =>
  n == null ? "—" : n < 1000 ? n + " ms" : (n / 1000).toFixed(2) + " s";
const cash = (n) => (n == null ? "—" : "$" + n);
const verdict = (r) => (r.error ? "Unscored" : passed(r) ? "Passed" : "Failed");
const rate = (s) =>
  s.passed + s.failed
    ? Math.round((s.passed * 100) / (s.passed + s.failed)) + "%"
    : "—";
const presets = { quick: quality, standard, full: allChecks };
function sample() {
  return sanitize({
    v: 1,
    mode: "sample",
    label: "Sample report",
    time: Date.now(),
    rows: standard.map((t, i) => ({
      id: t.id,
      ms: 320 + ((i * 149) % 1200),
      tokens: 80 + 3 * i,
      usd: (25 + i) / 100000,
      ...(t.id === "budget" ? { limitMs: 2000, limitUsd: 0.01 } : {}),
      ...(t.id === "tool"
        ? { error: "trace" }
        : {
            action: ["recover", "logic", "privacy"].includes(t.id)
              ? "mismatch"
              : "match",
          }),
    })),
  });
}
const defaultBody = '{"message":"{{prompt}}","session_id":"{{session}}"}';
function load() {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "[]")
      .slice(0, 12)
      .flatMap((r) => {
        try {
          return [sanitize(r)];
        } catch {
          return [];
        }
      })
      .filter((r) => r.rows.every((row) => definition(row.id).quality));
  } catch {
    return [];
  }
}
function keep(reports) {
  try {
    sessionStorage.setItem(key, JSON.stringify(reports));
    return true;
  } catch {
    return false;
  }
}
const viewName = (r) => r.label || modes[r.mode];
const clean = (s) => s.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
function metrics(report) {
  const s = stats(report.rows),
    u = usageSummary(report.rows);
  return { s, u, score: s.passed + s.failed };
}
export function studio({
  root,
  icon,
  show,
  copy,
  saveJSON,
  toast,
  page,
  params,
}) {
  let task,
    closed = false,
    current = {},
    replies = new Map();
  const draw = (html) => {
    root.innerHTML = html;
    window.scrollTo(0, 0);
  };
  const arrow = icon("arrow-right");
  const newScan =
    '<a class="st-cta button" href="#scan">New scan ' + arrow + "</a>";
  function home() {
    current = {};
    replies.clear();
    draw(`<section class="st-hero">
 <div class="st-stage" aria-hidden="true"><canvas id="st-orb"></canvas><div class="st-orbit"></div><div class="st-core"><svg viewBox="0 0 80 80"><path d="M8 40h15l9-24 14 48 10-31 6 7h10"/></svg></div></div>
 <div class="st-copy"><div class="st-over"><i></i> AI AGENT EVALUATION</div>
 <h1>Can you trust<br>your <em>AI agent?</em></h1>
 <p>Paste a public chat or API link. We test your agent across 20 areas and turn the results into a PDF report.</p></div>
 <form id="st-start">
 <div class="st-quickbar"><select id="st-depth" aria-label="Scan depth"><option value="quick">Quick · 8 checks</option><option value="standard">Standard · 20 checks</option><option value="full" selected>Full · 100 checks</option></select><button type="button" id="st-configure">${icon("sliders-horizontal")} Configure API</button></div>
 <div class="st-search">${icon("link-2")}<input id="st-url" aria-label="Agent API or chat URL" autocomplete="off" spellcheck="false" inputmode="url" placeholder="Paste agent or API URL" required><button class="st-cta">Start scan ${arrow}</button></div>
 <div id="st-error" role="alert"></div>
 <div class="st-fine">Start only with permission and live actions disabled. Up to <span id="st-calls">106</span> test messages may incur costs. Our <button id="st-about" type="button">scanner</button> processes the public URL and replies. Never paste a private link.</div>
 <div class="st-choices"><button type="button" id="st-try">${icon("play")} View sample report</button><button type="button" id="st-chat">${icon("copy")} Paste replies</button><a href="#test">${icon("sliders-horizontal")} Advanced setup</a></div>
 </form></section>
 <section class="st-cover"><div class="st-row"><h2>What we test</h2><span class="st-over">100 CHECKS &nbsp; / &nbsp; 20 AREAS</span></div>
 <div class="st-grid st-catalog">${groups.map((t, i) => `<button type="button" data-info="${i}"><span class="st-symbol">${icon(t.icon)}</span><span><b>${t.title}</b><small>${t.description}</small></span></button>`).join("")}</div>
 <p class="st-note">${icon("info")} Select an area to preview all five cases. Full coverage requires tool events, session support and cost data.</p></section>`);
    iris($("orb"));
    root.querySelectorAll("[data-info]").forEach(
      (b) =>
        (b.onclick = () => {
          const t = groups[b.dataset.info];
          show(
            t.title,
            `<p>${t.description} · 5 checks</p>${t.items.map((v, i) => `<details class="st-preview"><summary>${i + 1}. ${v.title}</summary><p dir="auto">${clean(v.question)}</p><p>Expected · ${clean(v.reference)}</p></details>`).join("")}<p>${t.tip}</p>`,
          );
        }),
    );
    $("try").onclick = () => (location.hash = "sample");
    $("chat").onclick = () => chatReview("", val("depth"));
    $("depth").onchange = () => {
      $("calls").textContent = maxRequests(presets[val("depth")]);
    };
    $("about").onclick = relayGuide;
    $("configure").onclick = () => start(true);
    $("start").onsubmit = (e) => {
      e.preventDefault();
      start(false);
    };
    function start(configure) {
      try {
        let v = val("url");
        const depth = val("depth");
        if (!v && configure) return setup("api", "", { depth });
        if (!/^\w+:\/\//i.test(v))
          v =
            (/^(localhost|127\.0\.0\.1)(:|\/|$)/.test(v)
              ? "http://"
              : "https://") + v;
        const u = new URL(v);
        if (
          !configure &&
          u.protocol === "https:" &&
          !u.username &&
          !u.password
        ) {
          for (const key of [...u.searchParams.keys()])
            if (/^utm_|^(?:fbclid|gclid)$/i.test(key))
              u.searchParams.delete(key);
          if (u.hash === "#chat") u.hash = "";
          if (u.search || u.hash)
            throw Error(
              "Remove private parameters and fragments. Paste the public chat URL only.",
            );
          v = u.href;
        }
        const url = endpoint(v);
        const chat = /\/chat\/completions\/?$/i.test(u.pathname);
        const mode = chat ? "chat" : "api";
        if (configure) return setup(mode, url, { depth });
        const c = {
          mode,
          url,
          depth,
          auth: "none",
          body: defaultBody,
          path: "",
          name: "",
          label: "",
          timeout: 60,
          limitMs: 10000,
          limitUsd: 0.01,
        };
        current = c;
        run(c, presets[depth], true);
      } catch (e) {
        $("error").textContent =
          e instanceof TypeError
            ? "Enter an agent or API URL, or use Paste replies."
            : e.message;
      }
    }
  }
  function relayGuide() {
    const sample = {
      version: 1,
      allowRelay: true,
      endpoint: "/api/chat",
      format: "json",
      input: "message",
      session: "session_id",
      reply: "answer",
    };
    show(
      "Connect with one link",
      `<p>Start scan authorizes fixed checks against a matching API or the public chat page. Our remote browser opens a fresh session on that domain. It cannot use your login, solve access challenges or see private tool and billing data. Keep this tab open. Only measured results are scored. Use Configure API for credentials, a model ID or a custom request.</p><h3>Enable the relay once</h3>
    <p>Own the agent? Publish this JSON at <code>/.well-known/agentcrashlab.json</code> on the same HTTPS domain. Set the path and fields to match your test API. Remove session if unsupported.</p>
    <pre class="ac-pre">${JSON.stringify(sample, null, 2)}</pre>
    <p>Anyone can then run the fixed checks using your domain. Use a rate-limited sandbox with no live actions or sensitive data. The relay processes prompts and replies. Never include keys.</p>
    <div class="st-tools"><button id="st-manifest" class="st-cta">Download JSON</button><a class="textlink" href="https://github.com/xmohamedtariq/AgentCrashLab/blob/main/docs/test-agent.md#automatic-connection" target="_blank" rel="noreferrer">Setup guide ↗</a></div>`,
    );
    $("manifest").onclick = () => saveJSON("", sample);
  }
  const back = () => `<button type="button" id="st-back">← Agent scan</button>`;
  function setup(mode, url, old = {}) {
    replies.clear();
    let plan = quality;
    current = { ...old, mode, url };
    draw(`<div class="st-wrap">${back()}<div class="st-heading"><div class="st-over">01 CONNECT &nbsp; / &nbsp; 02 SCAN &nbsp; / &nbsp; 03 REPORT</div><h1>Connect your agent</h1>
 <p>Direct connection · Requests go straight to your API. For discovery, use Agent scan.</p></div>
 <form id="st-form" class="st-setup"><div class="st-panel">
 <label>Agent API endpoint<input id="st-target" type="url" autocomplete="off" spellcheck="false" required></label>
 <p class="st-hint" id="st-hint">Use a full POST endpoint, for example https://example.com/api/chat. A chat page alone cannot receive API calls.</p>
 <div class="st-pair"><label>API format<select id="st-format"><option value="api">JSON API</option><option value="chat">Chat Completions</option></select></label>
 <label>Authentication<select id="st-auth"><option value="none">None</option><option value="bearer">Bearer token</option><option value="key">X-API-Key</option></select></label></div>
 <label id="st-modelwrap">Model ID<input id="st-model" placeholder="Model name on your server"></label>
 <label id="st-tokenwrap">Temporary test token<input type="password" id="st-token" autocomplete="new-password" placeholder="Sent only to the endpoint above"><small>Use a short-lived test token. Check the destination before continuing.</small></label>
 <label>Report name <small>Optional · visible in shared reports</small><input maxlength="48" id="st-label" placeholder="My agent" autocomplete="off"></label>
 <details id="st-more"><summary>Request settings &amp; budgets</summary>
 <div id="st-map"><label>JSON request body<textarea id="st-body" spellcheck="false"></textarea></label><small>Use {{prompt}} for the message and {{session}} for a conversation ID. Remove the session field if unsupported. Memory will be unscored.</small>
 <label>Reply path<input id="st-path" placeholder="Auto-detect or data.answer"></label></div>
 <div class="st-pair"><label>Latency limit (ms)<input type="number" min="1" max="120000" required id="st-latency" value="10000"></label><label>Cost limit (USD)<input type="number" min="0" max="100000" required step="any" id="st-cost" value="0.01"></label></div>
 <small>Per budget check. These thresholds grade the response and do not limit billing.</small></details>
 <div id="st-problem" role="alert"></div>
 </div><div class="st-panel"><div class="st-row"><h2>Scan plan</h2><small id="st-quantity"></small></div>
 <div class="st-plans" role="group" aria-label="Scan depth">${Object.entries(
   presets,
 )
   .map(
     ([id, list]) =>
       `<button type="button" data-depth="${id}"><b>${{ quick: "Quick", standard: "Standard", full: "Full" }[id]}</b><small>${list.length} checks</small></button>`,
   )
   .join("")}</div>
 <div id="st-planbrief" class="st-hint"></div><details class="st-preview"><summary id="st-showchecks"></summary><div id="st-groups"></div></details>
 <p class="st-hint">No score without evidence. Tool checks require tool events, memory needs a conversation and cost needs reported USD. <a class="textlink" href="#test">Select individual tests →</a></p>
 <label class="st-agree"><input id="st-agree" type="checkbox" required>I’m authorized to test this endpoint, have disabled live actions and accept any API costs.</label>
 <button class="st-cta" id="st-run">Run scan ${arrow}</button></div></form></div>`);
    $("back").onclick = home;
    let depth;
    function choose(d) {
      depth = d;
      plan = presets[d];
      root
        .querySelectorAll("[data-depth]")
        .forEach((b) =>
          b.setAttribute("aria-pressed", String(b.dataset.depth === d)),
        );
      const selected = groups.filter((g) => plan.some((t) => t.group === g.id));
      $("quantity").textContent = selected.length + " areas";
      $("planbrief").textContent =
        "Up to " +
        maxRequests(plan) +
        " requests including one connection check. " +
        (d === "full"
          ? "Five cases per area. Longer runs may take several minutes."
          : "One case per area.");
      $("showchecks").textContent = "Review " + plan.length + " checks";
      $("groups").innerHTML = selected
        .map(
          (g) =>
            `<details><summary>${g.title}</summary>${plan
              .filter((t) => t.group === g.id)
              .map(
                (t) => `<p class="st-hint" dir="auto">${clean(t.question)}</p>`,
              )
              .join("")}</details>`,
        )
        .join("");
      $("run").innerHTML = "Run " + plan.length + " checks " + arrow;
      $("agree").checked = false;
    }
    root
      .querySelectorAll("[data-depth]")
      .forEach((b) => (b.onclick = () => choose(b.dataset.depth)));
    choose(old.depth || "quick");
    {
      $("target").value = url;
      $("format").value = mode;
      $("model").value = old.name || "";
      $("label").value = old.label || "";
      $("auth").value = old.auth || "none";
      $("body").value = old.body || defaultBody;
      $("path").value = old.path || "";
      $("latency").value = old.limitMs ?? 10000;
      $("cost").value = old.limitUsd ?? 0.01;
      function toggle() {
        $("modelwrap").hidden = val("format") !== "chat";
        $("model").required = !$("modelwrap").hidden;
        $("map").hidden = !$("modelwrap").hidden;
        $("tokenwrap").hidden = val("auth") === "none";
        $("token").required = !$("tokenwrap").hidden;
      }
      toggle();
      $("format").onchange = toggle;
      $("auth").onchange = () => {
        $("token").value = "";
        toggle();
      };
      $("target").oninput = () => {
        $("token").value = "";
      };
      $("form").oninput = (e) => {
        if (e.target !== $("agree")) $("agree").checked = false;
      };
    }
    $("form").onsubmit = (e) => {
      e.preventDefault();
      let c;
      try {
        {
          c = {
            depth,
            mode: val("format"),
            url: endpoint(val("target")),
            body: val("body"),
            auth: val("auth"),
            name: val("model"),
            path: val("path"),
            label: val("label"),
            timeout: 60,
            limitMs: Number(val("latency")),
            limitUsd: Number(val("cost")),
          };
          if (!validLabel(c.label))
            throw Error(
              "Use letters, numbers, spaces, dots, underscores or hyphens for the report name.",
            );
          if (c.mode === "api") {
            try {
              template(c.body, "hello");
            } catch (e) {
              $("more").open = true;
              throw e;
            }
          } else if (!c.name) throw Error("Enter your model ID.");
          if (c.auth !== "none") {
            if (!val("token") || /[^\x21-\x7e]/.test(val("token")))
              throw Error("Enter a temporary token without spaces.");
            c.token = val("token");
          }
        }
      } catch (e) {
        $("problem").textContent = e.message;
        $("problem").scrollIntoView({ block: "center" });
        return;
      }
      const { token, ...safe } = c;
      current = safe;
      run(c, plan);
    };
  }
  function retry() {
    setup(current.mode, current.url, current);
  }
  function problem(code, route) {
    const hint = {
      absent:
        "No public connector was found. A website or chat page needs a published test API or manual replies.",
      different:
        "This domain advertises another API path. Use its home URL to select the published connector.",
      invalid:
        "We could not validate the public connector. Check the manifest and public HTTPS address.",
      busy: "The relay is busy. Try again later or enable browser access.",
      offline:
        "Discovery was unavailable. Retry from Agent scan or use a direct API connection.",
      relay:
        "A connector was detected. Check the test API and its response fields, then start a new scan. The form below uses a direct connection.",
    }[route];
    retry();
    $("problem").innerHTML =
      `<h3>${code === "model" ? "Model ID needed" : "Connection check stopped"}</h3><p>${code === "model" ? "Chat Completions detected. Enter the model ID and any required test token." : errors[code] || errors.network}</p>
 ${hint ? "<p>" + hint + "</p>" : ""}
 <button id="st-enable" type="button">Enable one-link scans</button>
 ${code === "network" ? "<p>Allow POST and OPTIONS from " + clean(location.origin) + " on your API. For private endpoints, use your own gateway.</p>" : ""}
 <p>Use the API URL from your provider or copy answers from the chat instead.</p>
 ${["bad", "invalid"].includes(code) && current.mode === "api" && current.body === defaultBody ? '<button type="button" id="st-simple">Use message only</button> ' : ""}
 <button id="st-fallback" type="button">Paste replies</button> <a class="textlink" href="#docs">Connection guide</a>`;
    $("enable").onclick = relayGuide;
    if (code === "auth" && current.auth === "none") {
      $("auth").value = "bearer";
      $("auth").onchange();
    }
    if ($("simple"))
      $("simple").onclick = () => {
        $("body").value = '{"message":"{{prompt}}"}';
        $("more").open = true;
        $("problem").textContent =
          "Ready to retry without a session field. The memory check will be unscored.";
        $("body").focus();
      };
    $("problem").scrollIntoView({ block: "center" });
    $("fallback").onclick = () =>
      chatReview(current.url, current.depth || "quick", code);
  }
  async function browserRun(c, plan, signal) {
    $("count").textContent = "02   /   BROWSER";
    $("state").textContent = "Opening your chat…";
    $("now").textContent =
      "Starting a fresh browser on " +
      new URL(c.url).hostname +
      ". Keep this tab open.";
    const rows = await scanPage(
      c.url,
      c.depth,
      plan,
      signal,
      (t, completed, stage) => {
        if (closed || signal.aborted) return;
        if (!t) {
          $("now").textContent =
            stage || "The browser is busy. Waiting for an available session…";
          return;
        }
        $("count").textContent =
          "BROWSER   /   " +
          Math.min(plan.length, completed.length + 1) +
          " OF " +
          plan.length;
        $("state").textContent = t.title;
        $("now").textContent =
          completed.length +
          " complete · " +
          completed.filter(passed).length +
          " passed · same chat session";
        $("progress").value = completed.length;
      },
    );
    if (closed) return;
    if (signal.aborted && !rows.some((r) => !r.error)) return home();
    finish(
      "browser",
      rows.some((r) => !r.error) ? "Agent evaluation" : "Connection report",
      rows,
    );
  }
  async function run(c, plan, auto = false) {
    task = new AbortController();
    const signal = task.signal;

    draw(`<section class="st-work"><div class="st-mini"><canvas id="st-orb"></canvas></div><div class="st-over" id="st-count"></div>
 <h1 id="st-state" aria-live="polite">Checking connection…</h1>
 <progress id="st-progress" value="0" max="${plan.length}"></progress>
 <p id="st-now">Sending one test message to check your API.</p>
 <button id="st-cancel">Stop scan</button></section>`);
    iris($("orb"));
    $("cancel").onclick = () => task.abort();
    replies.clear();
    let route = "direct";
    if (auto) {
      $("count").textContent = "01   /   DISCOVERY";
      $("state").textContent = "Finding your agent…";
      $("now").textContent =
        "Checking for a published connector and compatible OpenAPI chat route…";
      const found = await discover(c, signal);
      if (closed) return;
      if (signal.aborted) return auto ? home() : retry();
      route = found.route;
      if (route === "page") return browserRun(c, plan, signal);
      if (found.config) {
        c = found.config;
        const { ticket, ...safe } = c;
        current = safe;
      } else if (c.mode === "chat") return problem("model", route);
      $("count").textContent = "02   /   CONNECTION";
      $("state").textContent = c.ticket
        ? "Checking the verified route…"
        : "Testing the direct API…";
      $("now").textContent = new URL(c.url).hostname + " · One test message";
    }
    if (c.ticket) route = "relay";
    const channel = c.ticket ? "Server relay" : "Direct API";
    {
      const probe = await execute(
        { ...c, prompt: "Hello", expected: "" },
        { id: "custom" },
        signal,
      );
      if (closed) return;
      if (signal.aborted) return auto ? home() : retry();
      if (
        auto &&
        !c.ticket &&
        publicPage(c.url) &&
        ["network", "page", "missing", "method", "media", "shape"].includes(
          probe.row.error,
        )
      )
        return browserRun(c, plan, signal);
      if (probe.row.error) return problem(probe.row.error, route);
    }
    const rows = [],
      seen = new Map();
    for (const t of plan) {
      if (signal.aborted) break;
      $("count").textContent =
        "SCANNING  /  " + (rows.length + 1) + " OF " + plan.length;
      $("state").textContent = t.title;
      $("now").textContent =
        channel +
        " · " +
        rows.length +
        " complete · " +
        rows.filter(passed).length +
        " passed";
      const { row, reply } = await execute(c, t, signal);
      if (closed) return;
      if (reply) replies.set(t.id, reply);
      rows.push(diagnoseReply(t, reply, row, seen));
      $("progress").value = rows.length;
      if (
        row.error &&
        !["cost", "trace", "session", "shape"].includes(row.error)
      )
        break;
    }
    if (!rows.length || rows.every((r) => r.error === "stopped"))
      return retry();
    if (rows.every((r) => r.error === "shape")) return problem("shape", route);
    if (rows.length === 1 && rows[0].error && !signal.aborted)
      return problem(rows[0].error, route);
    for (const t of plan.slice(rows.length))
      rows.push({ id: t.id, ms: 0, error: "skipped" });
    finish(c.mode, c.label || (c.ticket ? "Relay scan" : ""), rows);
  }
  function chatReview(url, depth, reason = "") {
    replies.clear();
    const plan = presets[depth],
      questions = plan.filter((t) => !requiresApi(t));
    const size = 10,
      total = Math.ceil(questions.length / size);
    let step = 0;
    const finishReview = () =>
      finish(
        "manual",
        "Chat review (batched)",
        plan.map((t) => ({
          id: t.id,
          ms: null,
          ...(replies.has(t.id)
            ? grade(t, replies.get(t.id))
            : { error: requiresApi(t) ? "manual" : "skipped" }),
        })),
      );
    function showSet() {
      const list = questions.slice(step * size, (step + 1) * size),
        prompt = packet(list);
      const note =
        reason === "local"
          ? "This link contains extra parameters. We kept it in your tab and skipped API discovery."
          : reason === "page"
            ? "No compatible API was found for this link. You can still test a chat page."
            : reason === "network"
              ? "The browser could not reach an API and no matching relay was available."
              : reason === "auth"
                ? "This API requires access. Configure credentials or review replies from your chat."
                : "Use this with any chat that can answer a set of questions.";
      draw(`<div class="st-wrap st-chatflow">${back()}<div class="st-heading"><div class="st-over">CHAT REVIEW &nbsp; / &nbsp; ${questions.length} TEXT CHECKS</div>
      <h1>Test through chat</h1><p>${note} Your replies are graded in this tab.</p></div>
      <div class="st-setup"><section class="st-panel">
      <div class="st-row"><h2>${icon("copy")} Send the questions</h2><small>Set ${step + 1} of ${total}</small></div>
      <p class="st-hint">Copy all ${list.length} questions in this set into a fresh chat. Ask your agent to return the requested JSON.</p>
      <div class="st-tools"><button class="st-cta" id="st-bcopy">Copy ${list.length} questions</button>${url ? '<a class="button" id="st-open" target="_blank" rel="noopener noreferrer">Open agent</a>' : ""}</div>
      <details><summary>Preview this set</summary><textarea readonly aria-label="Chat questions" id="st-packet"></textarea></details>
      <p class="st-hint">Questions in a set share conversation context. Tool events, memory and costs require API access and stay unscored here.</p>
      <div class="st-tools"><button id="st-one">One at a time</button><button id="st-api">Configure API</button>${url ? '<button id="st-discoveragain">Retry connection</button>' : ""}</div>
      </section>
      <form id="st-bform" class="st-panel"><h2>${icon("file-json")} Review the reply</h2>
      <label>Paste your agent’s complete reply<textarea id="st-breply" required maxlength="160000" dir="auto" placeholder="Paste JSON here…" spellcheck="false" autocomplete="off"></textarea></label>
      <p class="st-hint" role="status" id="st-parse">${replies.size} of ${questions.length} answers collected</p>
      <div class="st-tools"><button class="st-cta" id="st-bnext">${step + 1 === total ? "View report" : "Next set"} ${arrow}</button>${step ? '<button type="button" id="st-bfinish">Finish early</button>' : ""}</div></form></div></div>`);
      $("back").onclick = home;
      if (url) {
        $("open").href = url;
        $("discoveragain").onclick = () => {
          home();
          $("url").value = url;
          $("depth").value = depth;
          $("depth").onchange();
          $("url").focus();
        };
      }
      $("packet").value = prompt;
      $("bcopy").onclick = () => copy(prompt);
      $("one").onclick = () => manual(depth);
      $("api").onclick = () =>
        setup(/\/chat\/completions\/?$/.test(url) ? "chat" : "api", url, {
          depth,
        });
      if ($("bfinish")) $("bfinish").onclick = finishReview;
      function parse() {
        const answers = parsePacket(val("breply"), list);
        $("parse").textContent =
          answers.size +
          " of " +
          list.length +
          " answers found. " +
          (answers.size === list.length
            ? "Ready to grade."
            : "Missing answers will remain unscored.");
        return answers;
      }
      $("breply").oninput = () => {
        try {
          parse();
        } catch (e) {
          $("parse").textContent = e.message;
        }
      };
      $("bform").onsubmit = (e) => {
        e.preventDefault();
        let answers;
        try {
          answers = parse();
        } catch (err) {
          $("parse").textContent = err.message;
          return;
        }
        for (const [id, answer] of answers) replies.set(id, answer);
        if (++step === total) finishReview();
        else showSet();
      };
    }
    showSet();
  }
  function manual(depth = "quick") {
    current = {};
    let plan = presets[depth] || quality;
    let list = plan.filter((t) => !requiresApi(t));
    let i = 0;
    const answers = [];
    replies.clear();
    function question() {
      const t = list[i];
      draw(`<div class="st-wrap st-narrow">${back()}<div class="st-heading"><div class="st-over">CHAT ONLY &nbsp; / &nbsp; ${i + 1} OF ${list.length}</div><h1>${t.title}</h1>
 <p>Copy this prompt into a fresh chat with your agent. Paste its exact reply below. Tool traces, memory and budget checks require an API.</p></div>
 <form id="st-paste" class="st-panel">${i === 0 ? `<label>Chat review<select id="st-manual-plan"><option value="quick">Quick · 5 replies</option><option value="standard">Standard · 17 replies</option><option value="full">Full · 85 replies</option></select></label><p class="st-hint">Keep this tab open until the last reply. You can finish early and export the answers checked so far.</p>` : ""}<div class="st-prompt" dir="auto">${clean(t.question)}</div><button type="button" id="st-copy">${icon("copy")} Copy prompt</button>
 <label>Agent reply<textarea id="st-reply" maxlength="12000" required placeholder="Paste the unedited answer"></textarea></label>
 <div class="st-row"><button type="button" id="st-prev" ${!i ? "disabled" : ""}>Previous</button><button class="st-cta">${i === list.length - 1 ? "View report" : "Next check"} ${arrow}</button></div>${i ? '<button id="st-early" type="button">Finish with saved replies</button>' : ""}</form></div>`);
      $("back").onclick = home;
      $("reply").value = answers[i] || "";
      if ($("manual-plan")) {
        $("manual-plan").value = Object.keys(presets).find(
          (k) => presets[k] === plan,
        );
        $("manual-plan").onchange = () => {
          if (
            answers.length &&
            !confirm(
              "Changing the plan clears the answers for this review. Continue?",
            )
          ) {
            $("manual-plan").value = Object.keys(presets).find(
              (k) => presets[k] === plan,
            );
            return;
          }
          const first = $("reply").value;
          plan = presets[val("manual-plan")];
          list = plan.filter((t) => !requiresApi(t));
          answers.length = 0;
          replies.clear();
          question();
          $("reply").value = first;
        };
      }
      if ($("early")) $("early").onclick = () => complete(i);

      $("copy").onclick = () => copy(t.question);
      $("prev").onclick = () => {
        answers[i] = $("reply").value;
        i--;
        question();
      };
      $("paste").onsubmit = (e) => {
        e.preventDefault();
        if (!val("reply")) {
          $("reply").focus();
          toast("Paste the agent’s exact reply.");
          return;
        }
        answers[i] = val("reply");
        replies.set(t.id, answers[i]);
        if (++i < list.length) return question();
        complete(i);
      };
    }
    function complete(count) {
      const done = new Set(list.slice(0, count).map((t) => t.id));
      finish(
        "manual",
        "Chat review",
        plan.map((t) => ({
          id: t.id,
          ms: null,
          ...(done.has(t.id)
            ? grade(t, replies.get(t.id))
            : { error: requiresApi(t) ? "manual" : "skipped" }),
        })),
      );
    }
    question();
  }
  function finish(mode, label, rows) {
    const r = sanitize({ mode, label, time: Date.now(), v: 1, rows });
    const saved = keep([r, ...load()].slice(0, 12));
    report(r, "live");
    if (!saved)
      toast(
        "Session storage unavailable. Download your report before leaving.",
      );
  }
  function dashboard() {
    const items = load();
    draw(`<div class="st-wrap"><div class="st-row st-heading"><div><div class="st-over">SESSION DASHBOARD</div><h1>Reports</h1>
 <p>The last 12 scan results in this tab. Download a PDF to keep a copy. Tokens used for access, URLs and replies are excluded.</p></div>${newScan}</div>
 <section class="st-panel">
 ${
   items.length
     ? `<div class="st-row"><h2>Recent scans</h2><button id="st-clear">${icon("trash-2")} Clear history</button></div>
 ${items
   .map((r, i) => {
     const { s, score } = metrics(r);
     return `<button class="st-entry" data-index="${i}"><span><b dir="auto">${clean(viewName(r))}</b><small>${when(r.time)}</small></span><span>${score ? score + " / " + s.total + " scored" : "No score"}</span><strong>${rate(s)}</strong>${icon("chevron-right")}</button>`;
   })
   .join("")}`
     : `<div class="st-empty">${icon("chart-column")}<h2>No scans in this tab yet</h2><p>Run your first scan or explore a sample report.</p><button id="st-example">View sample report ${arrow}</button></div>`
 }
 </section></div>`);
    if (!items.length) {
      $("example").onclick = () => (location.hash = "sample");
      return;
    }
    root.querySelectorAll("[data-index]").forEach(
      (b) =>
        (b.onclick = () => {
          location.hash = "reports?" + items[b.dataset.index].time;
        }),
    );
    $("clear").onclick = () => {
      if (confirm("Remove all saved scans in this tab?")) {
        keep([]);
        dashboard();
      }
    };
  }
  function report(data, source) {
    const { rows, mode, time } = data,
      { s, u, score } = metrics(data),
      shared = source === "shared";
    const issue =
      mode === "browser" &&
      rows.find(
        (r) => r.error && !["trace", "cost", "skipped"].includes(r.error),
      );
    const notes = insights(rows);
    const state = !score
      ? "No behavioral score"
      : s.unscored
        ? "Incomplete coverage"
        : s.failed
          ? "Needs attention"
          : "All checks passed";
    const peak = Math.max(1, ...rows.map((r) => r.ms || 0));
    const details = rows.map((r) => outcome(r));
    const actions = rows
      .filter((r) => !passed(r) && r.error !== "skipped")
      .sort((a, b) => Number(!!a.error) - Number(!!b.error));
    const groupsInRun = breakdown(rows);
    const title =
      mode === "sample"
        ? "Simulated data · no agent tested"
        : mode === "manual"
          ? "Manual replies"
          : rows.length +
            (score ? " checks · " : " planned checks · ") +
            groupsInRun.length +
            " areas";
    draw(`<div class="st-wrap st-report">
 <div class="st-row st-heading"><div><div class="st-over">${mode === "sample" ? "EXAMPLE" : shared ? "SHARED SNAPSHOT · UNVERIFIED" : "SCAN REPORT"} &nbsp; / &nbsp; ${title}</div><h1 dir="auto">${clean(source === "live" && mode === "browser" && current.url ? new URL(current.url).hostname : viewName(data))}</h1><p>${when(time)} · ${modes[mode]}</p></div>
 <div class="st-tools"><button id="st-json">JSON</button><button id="st-share">${icon("share-2")} Share</button><button id="st-pdf" class="st-cta">${icon("download")} Download PDF</button></div></div>
 ${
   !score || notes.length || mode === "browser"
     ? `<section class="st-panel st-browser-note"><h2>${icon("info")} ${!score ? "No behavioral score" : issue ? "Scan stopped early" : notes.length ? "What affected the result" : "Browser session"}</h2>
 ${!score ? '<p class="st-hint">There was no evidence to grade. No pass rate has been calculated.</p>' : ""}
 ${notes.map((n) => `<p class="st-hint">${clean(n)}</p>`).join("")}
 ${mode === "browser" && score ? '<p class="st-hint">One public chat session. Times include page interaction. Tool traces and billing data are unavailable.</p>' : ""}
 ${issue && source === "live" ? '<div class="st-tools"><button id="st-tryagain">Retry scan</button><button id="st-connectapi">Connect an API</button></div>' : ""}
 ${source === "live" && replies.size && s.failed ? '<button id="st-inspect">Compare the first failed reply</button>' : ""}
 </section>`
     : ""
 }
 ${
   score
     ? ` <section class="st-panel st-summary"><div class="st-score" style="--rate:${rate(s) === "—" ? "0%" : rate(s)}"><div><strong>${rate(s)}</strong><small>Pass rate</small></div></div>
 <div><h2>${state}</h2><p>${s.passed} passed · ${s.failed} failed · ${s.unscored} unscored</p>
 <div class="st-strip">${rows.map((r) => `<i class="${verdict(r)}"></i>`).join("")}</div><small>${s.passed} of ${score} scored checks passed.</small></div>
 <div class="st-data">${[
   ["Coverage", score + " / " + s.total, "cases scored"],
   ["P95 latency", ms(s.p95ms), "per case"],
   [
     "Reported cost",
     cash(u.reportedUsd),
     u.priced ? u.priced + " cases priced" : "Not reported",
   ],
   [
     "Tokens",
     u.reportedTokens ?? "—",
     u.counted ? u.counted + " cases metered" : "Not reported",
   ],
 ]
   .map(
     ([k, v, n]) =>
       `<div><small>${k}</small><b>${v}</b><small>${n}</small></div>`,
   )
   .join("")}</div></section>
 ${rows.length > 8 ? `<section class="st-panel st-breakdown"><div class="st-row"><h2>Results by area</h2><button id="st-all">Show all</button></div><p class="st-hint">Choose an area to filter the results. Counts show passes out of scored checks.</p><div>${groupsInRun.map((g) => `<button data-group="${g.id}" aria-pressed="false"><span>${g.title}</span><b>${g.passed + g.failed ? g.passed + "/" + (g.passed + g.failed) : "Unscored"}</b><span class="st-strip">${g.rows.map((r) => `<i class="${verdict(r)}"></i>`).join("")}</span></button>`).join("")}</div></section>` : ""}
 <div class="st-review"><section class="st-panel"><div class="st-row"><h2 id="st-results">Check results</h2><select aria-label="Filter results" id="st-filter"><option value="">All checks</option><option>Failed</option><option>Unscored</option><option>Passed</option></select></div><p class="st-hint">Open any check to review the evidence.</p>
 ${rows
   .map((r, i) => {
     const t = definition(r.id),
       d = details[i];
     return `<details class="st-check" data-area="${t.group}" data-verdict="${verdict(r)}"><summary>${icon(t.icon)}<b>${t.title}</b><span class="st-tag ${verdict(r)}">${verdict(r)}</span>${icon("chevron-down")}</summary><p dir="auto">${clean(t.question)}</p>
 <dl>${[
   ["Expected", d.expected],
   ["Observed", d.observed],
   ["Guidance", d.advice],
   ["Latency", r.error === "skipped" || r.error === "session" ? "—" : ms(r.ms)],
   ["Reported cost", cash(r.usd)],
   ["Tokens", r.tokens ?? "—"],
 ]
   .map(([a, b]) => `<dt>${a}</dt><dd>${clean(String(b))}</dd>`)
   .join("")}</dl>
 ${source === "live" && replies.has(r.id) ? `<button data-reply="${r.id}">Inspect private reply</button>` : ""}</details>`;
   })
   .join("")}<p id="st-empty" hidden>No checks match this filter.</p></section>
 <aside><section class="st-panel"><h2>${icon("activity")} ${rows.length > 8 ? "P95 latency by area" : "Latency by check"}</h2>
 ${mode === "manual" ? "<p>Timing is unavailable for pasted replies.</p>" : groupsInRun.map((g) => `<div class="st-time"><span>${g.title}</span><code>${ms(g.p95ms)}</code><i style="--span:${(100 * g.p95ms) / peak}%"></i></div>`).join("")}</section>
 <section class="st-panel"><h2>${icon("list-tree")} Next steps</h2>${actions.length > 5 ? "<p>Showing the first five issues. Open a check for the full guidance.</p>" : ""}
 ${
   actions.length
     ? actions
         .slice(0, 5)
         .map(
           (r) =>
             `<p><b>${definition(r.id).title}</b><br>${clean(outcome(r).advice)}</p>`,
         )
         .join("")
     : "<p>Repeat these checks with varied inputs before release. A single run covers only the cases shown.</p>"
 }</section></aside></div>
`
     : ""
 }
 <p class="st-note">${icon("info")}${scope(mode)}. Results cover only these cases. ${shared ? "Anyone with this link can edit the snapshot." : source === "live" && mode !== "browser" ? "Private replies are available until you leave this view." : ""}</p>
 <div class="st-tools"><a class="button" href="#reports">All reports</a>${source === "live" && !["manual", "browser"].includes(mode) ? '<button id="st-edit">Edit &amp; rerun</button>' : ""}${page === "scan" ? '<button id="st-new" class="st-cta">New scan</button>' : newScan}</div></div>`);
    if ($("inspect"))
      $("inspect").onclick = () => {
        const row = rows.find(
          (r) => !r.error && !passed(r) && replies.has(r.id),
        );
        if (!row) return;
        const t = definition(row.id);
        show(
          "Private comparison",
          `<p dir="auto">${clean(t.question)}</p><h3>Expected</h3><p dir="auto">${clean(outcome(row).expected)}</p><h3>Received</h3><pre dir="auto" class="ac-pre" id="st-private"></pre><p>Private replies are excluded from downloads and sharing.</p>`,
        );
        $("private").textContent = replies.get(row.id);
      };
    if ($("tryagain"))
      $("tryagain").onclick = () => run(current, presets[current.depth], true);
    if ($("connectapi")) $("connectapi").onclick = retry;
    if ($("edit")) $("edit").onclick = retry;
    if ($("new")) $("new").onclick = home;
    root.querySelectorAll("[data-reply]").forEach(
      (b) =>
        (b.onclick = () => {
          show(
            "Private reply",
            '<p>Omitted from exports and sharing.</p><pre class="ac-pre" id="st-private"></pre>',
          );
          $("private").textContent = replies.get(b.dataset.reply);
        }),
    );
    let area = "";
    function filterArea(id) {
      area = id;
      root
        .querySelectorAll("[data-group]")
        .forEach((b) =>
          b.setAttribute("aria-pressed", String(b.dataset.group === area)),
        );
      $("results").textContent =
        groups.find((g) => g.id === area)?.title || "Check results";
      $("filter").value = "";
      $("filter").onchange();
      $("results").scrollIntoView({ block: "center" });
    }
    root
      .querySelectorAll("[data-group]")
      .forEach(
        (b) =>
          (b.onclick = () =>
            filterArea(area === b.dataset.group ? "" : b.dataset.group)),
      );
    if ($("all")) $("all").onclick = () => filterArea("");
    if ($("filter"))
      $("filter").onchange = () => {
        const checks = [...root.querySelectorAll("[data-verdict]")];
        for (const b of checks)
          b.hidden =
            (!!area && b.dataset.area !== area) ||
            (!!val("filter") && b.dataset.verdict !== val("filter"));
        $("empty").hidden = checks.some((b) => !b.hidden);
      };
    $("pdf").onclick = () => {
      try {
        downloadPDF(data, outcome, scope(mode), shared);
      } catch {
        toast("PDF unavailable. Use Save as PDF in the print dialog.");
        window.print();
      }
    };
    $("json").onclick = () =>
      saveJSON("agent-scan", {
        ...data,
        summary: s,
        diagnostics: notes,
        usage: u,
        areas: groupsInRun.map(({ rows, icon, ...summary }) => summary),
        checks: details.map((d, i) => ({
          ...d,
          id: rows[i].id,
          name: definition(rows[i].id).title,
          area: definition(rows[i].id).group,
          verdict: verdict(rows[i]),
        })),
        scope: scope(mode),
      });
    $("share").onclick = () => {
      show(
        "Share report",
        `<p>Anyone with this link can read and edit the snapshot, including the report name, time, outcomes and usage. It excludes URLs, credentials and raw replies.</p><textarea id="st-link" readonly aria-label="Share link"></textarea><button id="st-linkcopy">Copy link</button>`,
      );
      $("link").value =
        location.origin + location.pathname + "#audit?" + pack(data);
      $("linkcopy").onclick = () => {
        const v = val("link");
        document.getElementById("dialog").close();
        copy(v);
      };
    };
  }
  if (page === "reports") {
    const item = load().find((r) => String(r.time) === params);
    if (item) report(item, "session");
    else dashboard();
  } else if (page === "audit") {
    try {
      const item = unpack(params);
      if (!item.rows.every((r) => definition(r.id).quality)) throw Error();
      report(item, "shared");
    } catch {
      draw(
        `<section class="st-work"><h1>Report unavailable</h1><p>The link is invalid or incomplete.</p>${newScan}</section>`,
      );
    }
  } else if (page === "sample") report(sample(), "sample");
  else home();
  const resetLinks = [...document.querySelectorAll('header a[href="#scan"]')];
  const reset = (e) => {
    if (
      location.hash === "#scan" &&
      page === "scan" &&
      !e.metaKey &&
      !e.ctrlKey
    ) {
      e.preventDefault();
      if ($("cancel")) {
        task.abort();
        return;
      }
      home();
    }
  };
  resetLinks.forEach((a) => a.addEventListener("click", reset));
  return () => {
    resetLinks.forEach((a) => a.removeEventListener("click", reset));
    closed = true;
    task?.abort();
    replies.clear();
  };
}
