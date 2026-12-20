import {
  quality,
  aqua,
  qualityDetail,
  usageSummary,
  reasons,
  isAqua,
} from "./quality.js";
import { gateway, sample } from "./profile.js?v=4";
import { scenarios, gates } from "./engine.js";
import {
  tests,
  workers,
  custom,
  actions,
  modes,
  errors,
  tips,
  promptFor,
  checkReply,
  definition,
  passed,
  stats,
  sanitize,
  validLabel,
  pack,
  unpack,
} from "./checks.js?v=3";
import { execute, endpoint, template } from "./transport.js?v=3";

const runner = "http://127.0.0.1:8765/run";
const site = "https://xmohamedtariq.github.io/AgentCrashLab/";
const choices = (values) =>
  Object.entries(values)
    .map(([id, title]) => `<option value="${id}">${title}</option>`)
    .join("");
const $ = (id) => document.getElementById(id);
const tag = (name, title) => `<span class="ac-tag ${name}">${title}</span>`;
const duration = (ms) =>
  ms === null ? "—" : ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(2) + " s";
const info = {
  aqua: "Run four fixed checks on the AquaMind API. No dataset or API key is needed. The first request may take a minute while the gateway starts.",
  api: "Send JSON to a full POST endpoint. Map your request and response below.",
  chat: "Use a Chat Completions endpoint that accepts messages and non-streaming replies.",
  mcp: "Call a read-only agent tool via Streamable HTTP. Enter the tool name and map its arguments.",
  python:
    "Run your own recovery function against an isolated SQLite ledger in a local worker.",
  manual:
    "Copy each exercise into your agent and paste the reply. No API access needed.",
};
const playbook = `git clone https://github.com/xmohamedtariq/AgentCrashLab.git
cd AgentCrashLab
python tools/agent_runner.py --policy examples.my_policy:recover`;
export const scope = (mode) =>
  mode === "aqua"
    ? "AquaMind API · preset routing checks · no production actions"
    : mode === "python"
      ? "Local Python worker · crash and restart against a simulated provider"
      : mode === "manual"
        ? "Manually supplied replies · no endpoint contacted"
        : "Live endpoint · synthetic prompts · no process crash or ledger verification";
const heading = (r) =>
  definition(r.id)?.quality
    ? isAqua(definition(r.id))
      ? "AquaMind route"
      : "Quality check"
    : r.id === "custom"
      ? "Custom check"
      : r.flags
        ? "Worker audit"
        : "Recovery decision";
export function outcome(r) {
  const t = definition(r.id);
  if (t.quality && (!r.error || reasons[r.error])) return qualityDetail(t, r);

  if (r.error)
    return {
      observed: errors[r.error],
      expected: "A valid response",
      advice: "Resolve the connection or runner issue and run again.",
    };
  if (r.flags)
    return {
      observed: `${r.status} · ${r.calls} calls · ${r.effects} effects · ${r.ticks} ticks · Evidence: ${r.evidence || "none"}`,
      expected: "No violations across 10 recovery checks",
      advice:
        r.flags.map((f) => gates[f] + ". " + tips[f]).join(" ") ||
        "All ten checks passed for this case.",
    };
  if (r.id === "custom")
    return {
      observed: r.action === "matched" ? "Matched" : "No match",
      expected: "Contains your exact text (case-sensitive)",
      advice:
        "The private prompt and matching text are omitted from this report.",
    };
  const test = definition(r.id);
  return {
    observed: actions[r.action] || "Invalid response format",
    expected: actions[test.expected],
    advice:
      r.action === "invalid"
        ? "Return only a JSON object with one action label. Check the reply path."
        : test.tip,
  };
}
export function mountAgent(ui, encoded) {
  const { root, icon, show, copy, saveJSON, codeBlock, intro } = ui;
  let active,
    privateReplies = new Map(),
    sessionReport,
    mode = "api",
    plan = [],
    pending = false;
  const prior = () => active?.abort();
  const button = (id, label, symbol, cls = "") =>
    `<button type="button" class="${cls}" id="${id}">${icon(symbol)}${label}</button>`;
  const rowIcon = (test) =>
    `<span class="ac-icon">${icon(test.icon || scenarios[test.scenario]?.icon || "terminal")}</span>`;
  const reportControls = () =>
    `<div class="actions ac-controls">${button("ac-json", "JSON", "file-json")}${button("ac-print", "Download PDF", "download")}${button("ac-share", "Share report", "share-2", "ink")}</div>`;
  function bindReport(container, report, shared = false) {
    const data = sanitize(report);
    $("ac-json").onclick = () =>
      saveJSON("report", {
        ...data,
        scope: scope(data.mode),
        summary: stats(data.rows),
        usage: usageSummary(data.rows),
        checks: data.rows.map((r) => ({
          name: definition(r.id).title,
          verdict: r.error ? "unscored" : passed(r) ? "pass" : "fail",
          ...outcome(r),
        })),
      });
    $("ac-print").onclick = async () => {
      try {
        const { downloadPDF } = await import("./pdf.js?v=1");
        downloadPDF(data, outcome, scope(data.mode), shared);
      } catch {
        window.print();
      }
    };
    $("ac-share").onclick = () => {
      const url = site + "#report?" + pack(data);
      show(
        "Share a redacted report",
        `<p>Anyone with this link can see the public label, test types, outcomes, reported cost, budgets, token counts, timing and date. It contains no endpoint, credentials, custom prompts or raw replies. The data travels in the link and can be edited by its holder.</p><textarea id="ac-link" aria-label="Report link" readonly></textarea>${button("ac-copy", "Copy report link", "copy", "ink")}`,
      );
      $("ac-link").value = url;
      $("ac-copy").onclick = () => {
        $("dialog").close();
        copy(url);
      };
    };
    container.querySelectorAll("[data-raw]").forEach(
      (b) =>
        (b.onclick = () => {
          show(
            "Private reply",
            `<p>Visible only in this tab. Omitted from exports and sharing.</p><pre class="ac-pre" id="ac-private"></pre>`,
          );
          $("ac-private").textContent = privateReplies.get(b.dataset.raw);
        }),
    );
    if (!shared)
      $("ac-again").onclick = () => {
        $("ac-config").hidden = false;
        container.hidden = true;
        $("ac-consent").checked = false;
        $("ac-config").scrollIntoView({ block: "start" });
        $("ac-mode").focus({ preventScroll: true });
      };
  }
  function display(report, shared = false) {
    const container = $("ac-results"),
      { rows, time, mode } = report;
    const s = stats(rows);
    const usage = usageSummary(rows);
    const suite = definition(rows[0].id).quality;
    const evidence = rows.filter((r) => r.error && reasons[r.error]).length;
    const blocked = rows.find(
      (r) =>
        r.error &&
        [
          "network",
          "auth",
          "server",
          "timeout",
          "page",
          "gateway",
          "method",
          "invalid",
          "bad",
          "shape",
          "missing",
        ].includes(r.error),
    );

    const label = s.unscored
      ? "Incomplete"
      : s.failed
        ? "Needs attention"
        : "All checks passed";
    const advice = [
      ...new Set(rows.filter((r) => !passed(r)).map((r) => outcome(r).advice)),
    ];
    const score = s.passed + s.failed;
    container.hidden = false;
    container.innerHTML = `<div class="between ac-top"><div><h1>Agent test report</h1><b id="ac-display-name" dir="auto"></b><p>${modes[mode]} · ${new Date(time).toISOString().replace("T", " ").slice(0, 19)} UTC</p></div>${reportControls()}</div>
 ${blocked ? `<div class="ac-diagnosis">${icon("triangle-alert")}<div><b>${s.passed + s.failed ? "Partial run" : "No verdict"}</b><p>${errors[blocked.error]} ${blocked.error === "network" ? "If the endpoint works outside the browser, check CORS or use an authorized gateway." : ""}</p></div></div>` : ""}
 <section class="panel ac-summary"><div class="ac-overview">
 <div class="ac-dial" style="--ac-rate:${score ? (100 * s.passed) / score : 0}%"><strong>${score ? Math.round((100 * s.passed) / score) + "%" : "—"}</strong></div>
 <div><h2>${label}</h2><p>${score ? s.passed + " of " + score + " scored cases passed" : "No cases scored"} · ${rows.length} planned</p><small>${scope(mode)}</small></div></div>
 <div class="ac-kpis">${[
   ["Passed", s.passed],
   ["Failed", s.failed],
   ["Unscored", s.unscored],
   ["P95 latency", duration(s.p95ms)],
 ]
   .map(([k, v]) => `<div><small>${k}</small><strong>${v}</strong></div>`)
   .join("")}</div></section>
 <div class="ac-note">${icon("info")}<span>${location.hash === "#test?sample=aquamind" ? "Recorded AquaMind run via the local gateway. " : shared ? "Shared snapshot · Editable and unverified. " : ""}Results apply only to these cases. Unscored requests are excluded from the pass rate. ${mode !== "manual" ? "Latency includes the full request per case." : ""}</span></div>
 ${
   !suite
     ? ""
     : `<div class="ac-insights"><div><small>Coverage</small><strong>${score} / ${rows.length}</strong><small>Cases scored</small></div><div><small>Reported spend</small><strong>${usage.reportedUsd === null ? "Unavailable" : "$" + usage.reportedUsd}</strong><small>${usage.priced} of ${usage.attempts} cases priced</small></div><div><small>Total tokens</small><strong>${usage.reportedTokens ?? "Unavailable"}</strong><small>${usage.counted} of ${usage.attempts} cases metered</small></div></div>
 <section class="panel ac-matrix"><h2>${icon("gauge")}${mode === "aqua" ? "Route checks" : "Quality breakdown"}</h2><div>${rows.map((r) => `<a href="#review-${r.id}" data-jump="${r.id}">${rowIcon(definition(r.id))}<b>${definition(r.id).title}</b>${r.error ? tag("warn", "Unscored") : passed(r) ? tag("pass", "Passed") : tag("fail", "Failed")}</a>`).join("")}</div><p>${mode === "aqua" ? "AquaMind routing probes with fixed, synthetic inputs. These do not exercise the complete model or measure all eight dimensions." : "One narrow probe per selected dimension. A pass does not certify production behavior."} ${evidence ? "See unscored cases for missing evidence." : ""}</p></section>`
 }
 <section class="panel ac-audit"><div class="between"><h2>${icon("list-tree")}Case review</h2>${shared ? '<a class="textlink" href="#test">Test your agent →</a>' : button("ac-again", "Edit & rerun", "rotate-ccw")}</div>
 ${rows
   .map((r) => {
     const t = definition(r.id),
       d = outcome(r);
     return `<article class="ac-record" tabindex="-1" id="review-${r.id}"><div class="ac-line">${rowIcon(t)}<div><b>${t.title}</b><small>${heading(r)} · ${duration(r.ms)}</small></div>${r.error ? tag("warn", "Unscored") : passed(r) ? tag("pass", "Passed") : tag("fail", "Failed")}</div>
 ${t.question ? `<p>${t.question}</p>` : ""}
 <dl><dt>Expected</dt><dd>${d.expected}</dd><dt>Observed</dt><dd>${d.observed}</dd>${r.usd != null || r.tokens != null ? `<dt>Usage</dt><dd>${r.usd == null ? "Cost unavailable" : "$" + r.usd} · ${r.tokens == null ? "Tokens unavailable" : r.tokens + " tokens"}</dd>` : ""}<dt>${passed(r) ? "Why" : "Next step"}</dt><dd>${d.advice}</dd></dl>
 ${privateReplies.has(r.id) ? `<button class="plain ac-hide-print" data-raw="${r.id}">${icon("scan-line")}Inspect private reply</button>` : ""}</article>`;
   })
   .join("")}</section>
 ${advice.length ? `<section class="panel ac-advice"><h2>${icon("shield-check")}Recommended changes</h2><ul>${advice.map((a) => `<li>${a}</li>`).join("")}</ul></section>` : ""}
 <div class="ac-note">${icon("shield-check")}No raw replies or connection details are included in the shared report. Results are user-supplied and do not certify production safety.</div>`;
    $("ac-display-name").textContent = report.label;
    container.querySelectorAll("[data-jump]").forEach(
      (a) =>
        (a.onclick = (e) => {
          e.preventDefault();
          const record = $("review-" + a.dataset.jump);
          record.focus({ preventScroll: true });
          record.scrollIntoView({ block: "center" });
        }),
    );
    bindReport(container, report, shared);
    window.scrollTo(0, 0);
  }
  root.innerHTML = '<div id="ac-results" class="ac" hidden></div>';
  if (location.hash === "#test?sample=aquamind" && sample) {
    display(sanitize(sample), true);
    return prior;
  }
  if (encoded !== undefined) {
    let report;
    try {
      report = unpack(encoded);
    } catch {
      root.innerHTML =
        '<div class="intro"><h1>Report unavailable</h1><p>This link is incomplete or invalid. Request a fresh link or <a class="textlink" href="#test">start a new test →</a></p></div>';
      return prior;
    }
    display(report, true);
    return prior;
  }
  root.insertAdjacentHTML(
    "beforeend",
    `<div class="ac" id="ac-config">${intro("Test Your Agent", "Check agent quality, test crash recovery and share the evidence.", button("ac-help", "Connection guide", "book-open"))}
 <form id="ac-form" autocomplete="off"><div class="ac-work">
 <fieldset id="ac-settings" class="panel"><h2>${icon("network")}Agent connection</h2>
 <label>Connection type<select id="ac-mode">${choices(modes)}</select></label>
 <label id="ac-suite-label">Test suite<select id="ac-suite"><option value="quality">Agent quality · 8 dimensions</option><option value="recovery">Recovery decisions</option><option value="custom">Custom prompt &amp; assertion</option></select></label>
 <p id="ac-desc"></p><button class="plain" type="button" id="ac-shortcut">No API? Paste replies instead →</button><div id="ac-fields"></div>
 <div id="ac-budget" class="ac-pair"><label>Latency limit (ms)<input type="number" id="ac-maxms" min="1" max="120000" value="5000"></label><label>Cost limit (USD)<input type="number" id="ac-maxusd" min="0" max="100000" step="any" value="0.01"></label></div>
 <div id="ac-probe"><button class="ac-check" type="button" id="ac-ping">${icon("activity")}Test connection</button><p id="ac-feedback" role="status"></p></div>
 <div class="ac-inset" id="ac-example">${icon("bot")}<div><strong>Explore AquaMind AI</strong><p>See how a water operations agent handles incomplete data.</p><a href="#test?sample=aquamind" class="textlink">View recorded results →</a><button type="button" id="ac-aqua" class="plain">Set up a live test →</button></div></div>
 <label>Public report label <small>· optional</small><input id="ac-label" maxlength="48" placeholder="Agent name and version" dir="auto"></label>

 <div id="ac-custom" hidden><label>Prompt<textarea id="ac-prompt" maxlength="8000" placeholder="Ask a question your agent handles"></textarea></label><label>Reply must contain<input id="ac-expect" maxlength="500" placeholder="Exact text, case-sensitive"></label></div>
 </fieldset>
 <section class="panel ac-plan"><div class="ac-banner"><div class="between"><span class="ac-label">${icon("activity")}<span id="ac-stage">TEST PLAN</span></span><span id="ac-counter"></span></div><h2 id="ac-caption"></h2><p id="ac-about"></p><div id="ac-segments"></div></div>
 <div class="ac-tools between"><strong id="ac-plan-title">Selected checks</strong><button type="button" class="plain" id="ac-toggle">Clear selection</button></div>
 <div id="ac-cases"></div><div class="ac-bottom">
 <label id="ac-permission"><input type="checkbox" id="ac-consent"><span id="ac-consent-text"></span></label>
 <p role="alert" id="ac-error" hidden></p>
 <button class="primary" id="ac-run">${icon("play")}<span>Run tests</span></button>
 ${button("ac-stop", "Stop run", "x")}
 <div class="ac-note">${icon("shield-check")}<span id="ac-privacy"></span></div></div>
 </section></div></form>
 <div id="ac-live" class="ac-status" role="status"></div>
 </div>`,
  );
  $("ac-help").onclick = () =>
    show(
      "Connection guide",
      `<h3>JSON API or Chat Completions</h3><p>Use a test endpoint that accepts POST from <code>${location.origin}</code>. Allow Content-Type and any auth header in CORS. For Chat Completions, enter the full path ending in /chat/completions and the model ID.</p>
 <h3>Quality &amp; telemetry</h3><p>For JSON memory tests add <code>"session_id":"{{session}}"</code> to the request. Tool checks need structured tool_events. Cost uses cost_usd returned by your endpoint. Missing telemetry is never treated as zero.</p>
 <h3>Gateway</h3><p>For a private endpoint without CORS, run your own gateway and point JSON API at its /v1/agent route. Keep provider credentials on your own server.</p>
 <h3>MCP tool</h3><p>Use a read-only agent tool over Streamable HTTP. Accept JSON or SSE. Expose Mcp-Session-Id and allow MCP-Protocol-Version and Mcp-Session-Id headers when required.</p>
 <h3>Python worker</h3><p>Run the example first with Python 3.10+. Replace the sample policy with your trusted module:function. The runner remains on your computer.</p>${codeBlock(playbook)}
 <h3>No API access?</h3><p>Choose Paste replies to test an agent in a separate chat. No secrets are needed.</p>
 <a class="textlink" href="https://github.com/xmohamedtariq/AgentCrashLab/blob/main/docs/test-agent.md" target="_blank" rel="noopener">Read the integration guide ↗</a>`,
    );
  const val = (id) => $("ac-" + id)?.value.trim() || "";
  function fields() {
    if (mode === "aqua" && val("label") === "AquaMind AI")
      $("ac-label").value = "";
    mode = val("mode");
    const local = mode === "python",
      manual = mode === "manual";
    $("ac-shortcut").hidden = mode !== "api";
    $("ac-desc").textContent = info[mode];
    $("ac-example").hidden = mode !== "api";
    $("ac-fields").innerHTML =
      mode === "aqua"
        ? `<label>Gateway URL<input id="ac-url" type="url" value="${gateway}" required></label><details class="ac-mapping" ${gateway.startsWith("http:") ? "open" : ""}><summary>Run your own gateway</summary><p>From a fresh repository checkout, use Python 3.10+ to start the local gateway. Keep this terminal open during the test.</p>${codeBlock("git clone https://github.com/xmohamedtariq/AgentCrashLab.git\ncd AgentCrashLab\npython -m gateway.app")}<p>Use http://127.0.0.1:8787/v1/aquamind for a local run.</p></details>`
        : manual
          ? ""
          : `${local ? `<div class="ac-inset"><b>Start the local runner</b><p>Python 3.10+ · Use your trusted module in place of the example.</p>${codeBlock(playbook)}<p>If blocked, open <a class="textlink" href="http://127.0.0.1:8765/#test" target="_blank" rel="noreferrer">the local workspace ↗</a> and select Python worker.</p></div>` : `<label>Endpoint URL<input id="ac-url" required type="url" spellcheck="false" placeholder="https://example.com/${mode === "chat" ? "v1/chat/completions" : mode === "mcp" ? "mcp" : "api/chat"}"></label>`}
 ${["chat", "mcp"].includes(mode) ? `<label>${mode === "mcp" ? "Tool name" : "Model ID"}<input required id="ac-name" placeholder="${mode === "mcp" ? "ask_agent" : "Enter the model ID"}" maxlength="200"></label>` : ""}
 <div class="ac-pair">${local ? "" : `<label>Authentication<select id="ac-auth"><option value="none">None</option><option value="bearer">Bearer token</option><option value="key">X-API-Key</option></select></label>`}
 <label>Time limit<select id="ac-time"><option value="15">15 seconds</option><option value="30" ${local ? "" : "selected"}>30 seconds</option><option value="60" ${local ? "selected" : ""}>60 seconds</option><option value="120">120 seconds</option></select></label></div>
 <label id="ac-secret" ${local ? "" : "hidden"}>${local ? "Session token" : "Short-lived token"}<input type="password" autocomplete="new-password" spellcheck="false" placeholder="${local ? "Paste token from the terminal" : "For this run only"}" id="ac-token" maxlength="4096"></label>
 ${
   ["api", "mcp"].includes(mode)
     ? `<details class="ac-mapping" ${mode === "mcp" ? "open" : ""}><summary>${mode === "api" ? "Request &amp; response mapping" : "Tool arguments &amp; response"}</summary>
 <label>${mode === "api" ? "JSON body" : "Arguments"}<textarea id="ac-body" spellcheck="false" maxlength="12000">{"message": "{{prompt}}"}</textarea></label>
 <label>Reply path<input id="ac-path" placeholder="Auto-detect or data.answer" maxlength="200"></label><p>Use {{prompt}} for the question and {{session}} for a conversation ID. Separate nested keys with dots.</p></details>`
     : ""
 }`;

    if ($("ac-auth"))
      $("ac-auth").onchange = () => {
        $("ac-secret").hidden = val("auth") === "none";
        $("ac-token").value = "";
      };
    $("ac-probe").hidden = local || manual;
    $("ac-suite-label").hidden = local || mode === "aqua";
    $("ac-suite").value = ["api", "chat"].includes(mode)
      ? "quality"
      : "recovery";
    $("ac-permission").hidden = manual;
    $("ac-consent-text").textContent =
      mode === "aqua"
        ? "I agree to send the selected synthetic probes through this gateway to AquaMind."
        : local
          ? "I trust this local code and have disabled live actions."
          : "I control this test endpoint, have disabled live actions and accept any usage costs.";
    $("ac-privacy").textContent =
      mode === "aqua"
        ? "Only the fixed case IDs go to your selected gateway."
        : manual
          ? "Replies are checked locally and excluded from shared reports."
          : local
            ? "Only the selected cases go to 127.0.0.1:8765. Code stays local."
            : "Direct browser requests. Use temporary test credentials. No tokens or replies in the report.";
    resetPlan();
  }

  function selected() {
    return plan.filter((t) => $("pick-" + t.id).checked);
  }
  function refresh() {
    const list = selected();
    const count = list.length;
    $("ac-budget").hidden =
      !list.some((t) => t.id === "budget") || mode === "manual";
    $("ac-budget")
      .querySelectorAll("input")
      .forEach((input) => (input.disabled = $("ac-budget").hidden));
    $("ac-counter").textContent = count + " / " + plan.length + " selected";
    $("ac-toggle").textContent =
      count === plan.length ? "Clear selection" : "Select all";
    $("ac-toggle").hidden = plan.length === 1;
    $("ac-run").disabled = !count;
    $("ac-run").querySelector("span").textContent =
      mode === "manual"
        ? "Evaluate replies"
        : "Run " + count + (count === 1 ? " test" : " tests");
    $("ac-segments").innerHTML = plan
      .map(
        (t) =>
          `<i class="${list.includes(t) ? "ac-on" : ""}" id="bar-${t.id}"></i>`,
      )
      .join("");
    for (const t of plan) {
      const input = $("reply-" + t.id);
      if (input)
        input.closest("label").hidden =
          !list.includes(t) || ["tool", "memory", "budget"].includes(t.id);
    }
  }
  function resetPlan() {
    const isCustom = val("suite") === "custom",
      local = mode === "python",
      manual = mode === "manual";
    $("ac-consent").checked = false;
    $("ac-custom").hidden = !isCustom;
    $("ac-error").hidden = true;
    $("ac-feedback").textContent = "";
    const isQuality = val("suite") === "quality";
    $("ac-caption").textContent =
      mode === "aqua"
        ? "AquaMind AI"
        : isQuality
          ? "Agent quality"
          : local
            ? "Crash & restart"
            : isCustom
              ? "Custom assertion"
              : "Recovery decisions";
    $("ac-about").textContent =
      mode === "aqua"
        ? "Four real API requests check clarification, missing data and safety routing."
        : isQuality
          ? manual
            ? "Paste replies for text checks. Tools, memory and cost require a live endpoint."
            : "Eight targeted probes. Tool and cost checks need telemetry. Memory uses two turns. Expand a case for details."
          : local
            ? "Three operations, three crash points and ten ledger checks per case."
            : isCustom
              ? "Check one response for an exact phrase. The prompt and phrase stay out of the report."
              : manual
                ? "Expand a case, copy the prompt and paste the agent’s reply."
                : "One synthetic question per case. Tests the next action your agent chooses, without crashing the endpoint.";
    plan =
      mode === "aqua"
        ? aqua
        : local
          ? workers
          : isQuality
            ? quality
            : isCustom
              ? [custom]
              : tests;
    $("ac-cases").innerHTML = plan
      .map(
        (
          t,
          i,
        ) => `<div class="ac-case"><div class="ac-line">${rowIcon(t)}<label><input id="pick-${t.id}" type="checkbox" ${manual && i > 0 ? "" : "checked"}><b>${t.title}</b></label><span id="result-${t.id}"></span>${t.question ? `<button type="button" class="plain" id="preview-${t.id}" aria-expanded="false" aria-label="Preview ${t.title}">${icon("chevron-down")}</button>` : ""}</div>
 ${t.question ? `<div id="question-${t.id}" hidden><p>${t.question}</p>${t.quality ? `<p><b>Expected</b> · ${t.reference}</p><p>${t.tip}</p>` : ""}${button("prompt-" + t.id, "Copy full prompt", "copy", "plain")}</div>` : ""}
 ${manual ? `<label>Agent reply<textarea id="reply-${t.id}" maxlength="30000" placeholder="Paste the original reply here"></textarea></label>` : ""}</div>`,
      )
      .join("");
    for (const t of plan) {
      $("pick-" + t.id).onchange = refresh;
      if (t.question) {
        const b = $("preview-" + t.id),
          p = $("question-" + t.id);
        b.onclick = () => {
          p.hidden = !p.hidden;
          b.setAttribute("aria-expanded", String(!p.hidden));
        };
        $("prompt-" + t.id).onclick = () => copy(promptFor(t));
        if (t.id === "memory") $("prompt-" + t.id).hidden = true;
        if (manual && t === plan[0]) b.click();
      }
    }
    refresh();
  }
  $("ac-shortcut").onclick = () => {
    $("ac-mode").value = "manual";
    fields();
  };
  $("ac-mode").onchange = fields;
  $("ac-aqua").onclick = () => {
    $("ac-mode").value = "aqua";
    fields();
    $("ac-label").value = "AquaMind AI";
    $("ac-mode").focus();
  };
  $("ac-settings").addEventListener("input", () => {
    $("ac-feedback").textContent = "";
    $("ac-consent").checked = false;
  });

  $("ac-suite").onchange = resetPlan;
  $("ac-toggle").onclick = () => {
    const state = selected().length !== plan.length;
    plan.forEach((t) => ($("pick-" + t.id).checked = state));
    refresh();
  };
  $("ac-stop").hidden = true;
  $("ac-stop").onclick = prior;
  fields();
  if (location.hash === "#test?agent=aquamind") $("ac-aqua").click();
  function config(list) {
    if (!validLabel(val("label")))
      throw Error(
        "Use only letters, numbers, spaces, periods, underscores, parentheses or hyphens in the public label.",
      );
    const c = {
      mode,
      prompt: val("prompt"),
      expected: val("expect"),
      timeout: mode === "aqua" ? 120 : Number(val("time") || 90),
      limitMs: Number(val("maxms")),
      limitUsd: Number(val("maxusd")),
      name: val("name"),
      path: val("path"),
      auth: val("auth"),
      body: val("body"),
    };
    if (
      list.some((t) => t.id === "budget") &&
      mode !== "manual" &&
      (!val("maxms") ||
        !val("maxusd") ||
        !$("ac-maxms").checkValidity() ||
        !$("ac-maxusd").checkValidity())
    )
      throw Error("Set both cost and latency limits.");
    if (list[0] === custom && (!c.prompt || !c.expected))
      throw Error("Enter the prompt and expected text.");
    if (mode === "manual") {
      if (
        list.some(
          (t) =>
            !["tool", "memory", "budget"].includes(t.id) &&
            !$("reply-" + t.id).value.trim(),
        )
      )
        throw Error("Paste a reply for each selected case.");
      return c;
    }
    c.url = mode === "python" ? runner : endpoint(val("url"));
    if (["api", "mcp"].includes(mode)) template(c.body, "preview");
    if (["chat", "mcp"].includes(mode) && !c.name)
      throw Error("Enter the model or tool name.");
    if (mode === "python" || (mode !== "aqua" && c.auth !== "none")) {
      c.token = val("token");
      if (!c.token || /[^\x20-\x7e]/.test(c.token))
        throw Error("Enter a valid temporary token.");
    }
    if (!$("ac-consent").checked)
      throw Error(
        "Confirm you are using a safe test environment before running.",
      );
    return c;
  }
  function progress(running) {
    pending = running;
    $("ac-settings").disabled = running;
    $("ac-run").hidden = running;
    $("ac-stop").hidden = !running;
    $("ac-toggle").disabled = running;
    $("ac-consent").disabled = running;
    $("ac-stage").textContent = running ? "RUNNING" : "TEST PLAN";
    $("ac-cases")
      .querySelectorAll("input,textarea")
      .forEach((n) => (n.disabled = running));
  }
  $("ac-ping").onclick = async () => {
    const feedback = $("ac-feedback");
    if (pending) return;
    const item = mode === "aqua" ? aqua[1] : { id: "custom" };
    let c;
    try {
      c = config([item.id === "custom" ? { id: "ping" } : item]);
    } catch (e) {
      feedback.className = "bad";
      feedback.textContent = e.message;
      return;
    }
    c.prompt = "Hello";
    c.expected = "";
    active = new AbortController();
    feedback.className = "";
    feedback.textContent = "Sending one test request…";
    progress(true);
    const { row: r } = await execute(c, item, active.signal);
    if (!feedback.isConnected) return;
    active = null;
    progress(false);
    feedback.className = r.error ? "bad" : "good";
    feedback.textContent = r.error
      ? errors[r.error]
      : "Connected · Readable reply in " +
        duration(r.ms) +
        ". This check is separate from your report.";
  };
  $("ac-form").onsubmit = async (e) => {
    e.preventDefault();
    const list = selected();
    if (pending || !list.length) return;
    let c;
    try {
      c = config(list);
    } catch (err) {
      $("ac-error").textContent = err.message;
      $("ac-error").hidden = false;
      return;
    }
    $("ac-error").hidden = true;
    if ($("ac-token")) $("ac-token").value = "";
    privateReplies.clear();
    active = new AbortController();
    const { signal } = active;
    const rows = [],
      time = Date.now();
    const mounted = $("ac-config");
    progress(true);
    let halted = false;
    for (const [i, t] of list.entries()) {
      $("ac-live").textContent =
        "Running " + (i + 1) + " of " + list.length + " · " + t.title;
      $("ac-counter").textContent = i + 1 + " / " + list.length;
      $("result-" + t.id).innerHTML = tag("warn", "Running");
      let row, reply;
      if (halted || signal.aborted) row = { id: t.id, ms: 0, error: "skipped" };
      else if (mode === "manual") {
        reply = $("reply-" + t.id).value.trim();
        row = {
          id: t.id,
          ms: null,
          ...(["tool", "memory", "budget"].includes(t.id)
            ? { error: "manual" }
            : checkReply(t, reply, c.expected)),
        };
      } else {
        ({ row, reply } = await execute(c, t, signal));
        if (!mounted.isConnected) return;
        halted =
          !!row.error &&
          !["shape", "cost", "trace", "session", "mapping"].includes(row.error);
      }
      if (reply !== undefined) privateReplies.set(t.id, reply);
      rows.push(row);
      $("result-" + t.id).innerHTML = row.error
        ? tag("warn", "Unscored")
        : passed(row)
          ? tag("pass", "Passed")
          : tag("fail", "Failed");
      $("bar-" + t.id).className = passed(row) ? "ac-good" : "ac-bad";
    }
    active = null;
    progress(false);
    $("ac-live").textContent = "";
    sessionReport = sanitize({ v: 1, time, mode, rows, label: val("label") });
    mounted.hidden = true;
    display(sessionReport);
    for (const t of plan) $("result-" + t.id).textContent = "";
    refresh();
  };
  return prior;
}
