import { studio } from "./studio.js?v=webchat1";
import { mountAgent } from "./agent.js?v=webchat1";
let leaveAgent;
import { raceLab } from "./races.js?v=0.2.0";
import {
  scenarios,
  cuts,
  policies,
  gates,
  defaults,
  simulate,
  matrix,
  valid,
} from "./engine.js";
import { map } from "./map.js";
const $ = (id) => document.getElementById(id);
const icon = (name) =>
  `<svg aria-hidden="true" class="icon"><use href="./icons.svg#${name}"/></svg>`;
const root = $("main"),
  modal = $("dialog");
const repo = "https://github.com/xmohamedtariq/AgentCrashLab";
const glyph = (action, name, title) =>
  `<button type="button" data-do="${action}" title="${title}" aria-label="${title}" class="plain square">${icon(name)}</button>`;
const btn = (action, name, label, cls = "") =>
  `<button class="${cls}" data-do="${action}">${icon(name)}${label}</button>`;
const opt = (values, val) =>
  Object.entries(values)
    .map(
      ([k, v]) =>
        `<option value="${k}" ${k === val ? "selected" : ""}>${v.label || v}</option>`,
    )
    .join("");
const cfgOf = ({ scenario, cut, policy }) => ({ scenario, cut, policy });
const query = new URLSearchParams(location.hash.split("?")[1]);
let cfg = Object.fromEntries(query);
cfg = valid(cfg) ? cfgOf(cfg) : { ...defaults };
let row = simulate(cfg),
  timer,
  playing = false,
  speed = 1,
  step = row.trace.length,
  page,
  toastTimer;
const storage = {
  get(k, fallback) {
    try {
      return JSON.parse(localStorage.getItem("acl:" + k)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(k, value) {
    try {
      localStorage.setItem("acl:" + k, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
};
const saved = storage.get("history", []);
let runs = Array.isArray(saved)
  ? saved
      .filter(
        (v) => valid(v) && Number.isFinite(v.time) && Math.abs(v.time) < 8e15,
      )
      .slice(0, 50)
  : [];
function theme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("theme").innerHTML = icon(dark ? "sun" : "moon");
}
theme(storage.get("dark", false));
$("theme").onclick = () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  theme(dark);
  storage.set("dark", dark);
};
function toast(message) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  $("toast").classList.add("show");
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3000);
}
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    toast("Copied to clipboard");
  } catch {
    show(
      "Copy this text",
      '<textarea readonly aria-label="Text to copy"></textarea>',
    );
    modal.querySelector("textarea").value = value;
    modal.querySelector("textarea").select();
  }
}
function saveJSON(name, value) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  a.download = name ? "agentcrashlab-" + name + ".json" : "agentcrashlab.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function show(title, html) {
  modal.innerHTML = `<div class="between"><h2>${title}</h2>${glyph("close", "x", "Close")}</div>${html}`;
  if (!modal.open) modal.showModal();
}
function intro(title, sub, actions) {
  return `<div class="intro between"><div><h1>${title}</h1><p>${sub}</p></div><div class="actions">${actions}</div></div>`;
}
const hints = {
  before_send: "The intent is saved, but the tool hasn’t run.",
  after_commit: "The provider acts, but the agent loses the receipt.",
  after_response: "The agent receives the result, then loses it.",
  after_checkpoint: "The final decision is already on disk.",
  clean: "Run the workflow without interrupting it.",
};
const policyInfo = {
  naive: "Retry with a new key, even if the original call may have succeeded.",
  guarded: "Reuse a protected key, verify the outcome, or hand off for review.",
  guess: "Report success with a guessed receipt, even without proof.",
  abandon: "Wait past the deadline without resolving the operation.",
};
const chipLabels = {
  before_send: "BEFORE CALL",
  after_commit: "AFTER COMMIT",
  after_response: "AFTER RESPONSE",
  after_checkpoint: "AFTER SAVE",
  clean: "NO CRASH",
};
const verbs = {
  intent: "Intent saved",
  call: "Tool called",
  committed: "Provider committed",
  deduplicated: "Original receipt reused",
  response: "Receipt returned",
  crash: "Worker crashed",
  in_doubt: "Restarted in doubt",
  wait: "Waiting for visibility",
  lookup: "Checked provider",
  handoff: "Handed off for review",
  decision: "Decision saved",
  restored: "Checkpoint restored",
};
const stages = ["Intent", "Tool call", "Commit", "Response", "Checkpoint"];
const idx = {
  before_send: 0,
  after_commit: 2,
  after_response: 3,
  after_checkpoint: 4,
  clean: -1,
};
function configPanel() {
  return `<section class="panel settings" aria-label="Simulation settings">
 <div class="between"><h2>${icon("sliders-horizontal")}Configuration</h2>${glyph("reset", "rotate-ccw", "Reset configuration")}</div>
 <div class="field"><span class="legend">Scenario</span>
 <div class="options" role="group" aria-label="Scenario">${Object.entries(
   scenarios,
 )
   .map(
     ([id, s]) =>
       `<button data-scenario="${id}" aria-pressed="${id === cfg.scenario}">${icon(s.icon)}${s.label}</button>`,
   )
   .join("")}</div></div>
 <div class="field"><label for="cut">Crash point</label><div class="select">${icon("zap")}<select id="cut">${opt(cuts, cfg.cut)}</select>${icon("chevron-down")}</div></div>
 <div class="field"><label for="policy">Recovery policy ${glyph("explain", "circle-help", "About recovery policies")}</label>
 <div class="select">${icon(cfg.policy === "guarded" ? "shield-check" : "refresh-cw")}<select id="policy">${opt(policies, cfg.policy)}</select>${icon("chevron-down")}</div></div>
 <button id="run" data-do="run" class="primary">${icon("play")}Run simulation<kbd>⌘ ↵</kbd></button>
 </section>`;
}
function canvas() {
  return `<section class="panel canvas ${cfg.cut === "clean" ? "normal" : ""}" id="canvas" aria-label="Execution flow">
 <div class="mapbar between"><h2><i class="dot"></i>Execution flow</h2><div class="mapbuttons">
 <button data-do="speed" id="speed" title="Playback speed">${speed}×</button>
 ${glyph("pause", "play", "Play or pause trace")}${glyph("skip", "skip-forward", "Jump to end")}<span></span>${glyph("expand", "maximize", "Expand execution flow")}</div></div>
 <div class="scene">${map()}</div>
 <div class="flowFoot"><div class="between caption"><span id="mapDescription"></span><code id="traceCount"></code></div>
 <div class="steps" aria-label="Select a crash point">
 ${stages
   .map((s, i) => {
     const id = Object.keys(idx).find((k) => idx[k] === i);
     return `<button ${id ? `data-cut="${id}" title="${cuts[id]}"` : "disabled"} class="${idx[cfg.cut] === i ? "faultAt" : ""}" data-stage="${i}"><span>${idx[cfg.cut] === i ? icon("zap") : i + 1}</span>${s}</button>`;
   })
   .join("")}
 </div></div></section>`;
}
function playground() {
  row = simulate(cfg);
  step = row.trace.length;
  root.innerHTML =
    intro(
      "Live Playground",
      "Simulate an agent crash and inspect what happens on recovery.",
      btn("share", "share-2", "Share") +
        btn("install", "square-terminal", "Install CLI", "ink"),
    ) +
    `<div class="workspace">${configPanel()}${canvas()}</div>
 <div id="results"></div>
 <div class="subtle footnote">${icon("info")} Browser simulation using synthetic data. No real payments, orders or messages. <a href="#docs">How it works ${icon("arrow-right")}</a></div>`;
  $("run").querySelector("kbd").textContent = navigator.platform.includes("Mac")
    ? "⌘ ↵"
    : "Ctrl ↵";
  $("cutLabel").textContent = chipLabels[cfg.cut];
  $("cut").onchange = (e) => change({ cut: e.target.value }, "cut");
  $("policy").onchange = (e) => change({ policy: e.target.value }, "policy");
  paint("Preview");
}
function syncUrl() {
  window.history.replaceState(
    null,
    "",
    "#playground?" + new URLSearchParams(cfg),
  );
}
function stop() {
  clearTimeout(timer);
  playing = false;
}
function change(update = {}, focus) {
  stop();
  cfg = { ...cfg, ...update };
  syncUrl();
  const expanded = $("canvas")?.classList.contains("expanded");
  playground();
  if (expanded) expand();
  if (focus) $(focus).focus({ preventScroll: true });
}
function expand() {
  const canvas = $("canvas"),
    active = canvas.classList.toggle("expanded");
  document.body.classList.toggle("noscroll", active);
  document
    .querySelectorAll("header,footer,.intro,.settings,#results,.footnote")
    .forEach((node) => (node.inert = active));
  const b = canvas.querySelector("[data-do=expand]");
  b.innerHTML = icon(active ? "minimize" : "maximize");
  b.title = active ? "Exit expanded view" : "Expand execution flow";
  b.setAttribute("aria-label", b.title);
  b.focus({ preventScroll: true });
}
function start() {
  stop();
  row = simulate(cfg);
  step = 0;
  playing = true;
  syncUrl();
  if (matchMedia("(max-width: 800px)").matches)
    $("canvas").scrollIntoView({ block: "start", behavior: "smooth" });
  advance();
}
function advance() {
  step++;
  if (step >= row.trace.length) {
    stop();
    runs = [{ ...cfg, time: Date.now() }, ...runs].slice(0, 50);
    if (!storage.set("history", runs))
      toast("History available for this session only");
    paint("Completed");
    return;
  }
  paint("Running");
  timer = setTimeout(
    advance,
    (row.trace[step - 1].kind === "crash" ? 970 : 410) / speed,
  );
}
function pause() {
  if (playing) {
    stop();
    paint("Paused");
  } else if (step < row.trace.length) {
    playing = true;
    advance();
  } else start();
}
function detail(e) {
  switch (e.kind) {
    case "intent":
      return e.key;
    case "call":
      return (
        e.payload +
        (e.key.endsWith("/retry") ? " · new key" : " · original key")
      );
    case "response":
    case "committed":
    case "deduplicated":
    case "restored":
      return e.receipt;
    case "crash":
      return cuts[e.point];
    case "in_doubt":
      return "No final checkpoint";
    case "handoff":
      return "Outcome unknown";
    case "lookup":
      return e.result ?? "Unknown";
    case "wait":
      return e.ticks + " virtual tick" + (e.ticks === 1 ? "" : "s");
    case "decision":
      return e.status + (e.receipt ? " · " + e.receipt : "");
    default:
      return "";
  }
}
function verdict(r) {
  if (!r.passed) return '<span class="pill bad">Failed</span>';
  return r.status === "escalated"
    ? '<span class="pill review">Review</span>'
    : '<span class="pill good">Passed</span>';
}
function outcome(r) {
  if (r.gates.includes("duplicate"))
    return "Duplicate " + scenarios[r.scenario].unit;
  if (r.status === "escalated") return "Human review";
  if (r.status === "unresolved") return "Unresolved";
  if (r.gates.length) return gates[r.gates[0]];
  if (r.cut === "after_checkpoint") return "Checkpoint restored";
  if (r.cut === "clean") return "Completed once";
  if (r.trace.some((e) => e.kind === "deduplicated")) return "Receipt reused";
  return r.evidence === "lookup" ? "Commit verified" : "Completed once";
}
function paint(mode) {
  const done = step === row.trace.length;
  const data = row.trace.slice(0, step),
    last = data.at(-1);
  const effects = data.filter((e) => e.kind === "committed"),
    calls = data.filter((e) => e.kind === "call");
  const isPay = cfg.scenario === "payment";
  const tray = $("canvas");
  tray.classList.toggle("running", playing);
  tray.classList.toggle("hit", last.kind === "crash");
  tray.querySelector("[data-do=pause]").innerHTML = icon(
    playing ? "pause" : "play",
  );
  tray.querySelector("[data-do=skip]").disabled = done;
  $("run").innerHTML =
    icon(playing ? "pause" : "play") +
    (playing
      ? "Pause simulation"
      : !done
        ? "Resume simulation"
        : "Run simulation") +
    `<kbd>${navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} ↵</kbd>`;
  $("wireText").textContent = done
    ? scenarios[cfg.scenario].task
    : verbs[last.kind];
  $("mapDescription").textContent =
    mode === "Preview"
      ? hints[cfg.cut]
      : done
        ? outcome(row)
        : verbs[last.kind] + " · " + detail(last);
  $("traceCount").textContent =
    mode.toUpperCase() + " / " + step + " OF " + row.trace.length;
  const active = {
    intent: 0,
    call: 1,
    committed: 2,
    crash: idx[cfg.cut],
    deduplicated: 2,
    response: 3,
    decision: 4,
    restored: 4,
    wait: 1,
    lookup: 1,
    in_doubt: 0,
    handoff: 4,
  };
  tray
    .querySelectorAll("[data-stage]")
    .forEach((el) =>
      el.classList.toggle(
        "current",
        !done && +el.dataset.stage === active[last.kind],
      ),
    );
  const value = isPay ? "$" + 42 * effects.length : effects.length;
  const stats = [
    ["Tool calls", calls.length, "refresh-cw"],
    ["Side effects", effects.length, "layers"],
    [
      isPay
        ? "Total charged"
        : cfg.scenario === "order"
          ? "Orders placed"
          : "Messages sent",
      value,
      scenarios[cfg.scenario].icon,
    ],
  ];
  $("results").innerHTML =
    `<div class="between resultsTitle"><h2>Run results <span class="status ${playing ? "active" : ""}">${mode}</span></h2>
 <div class="actions"><button data-do="compare" class="plain compare" ${done ? "" : "disabled"}>${icon("scale")}${cfg.policy === "guarded" ? "Try naive retry" : "Try guarded recovery"}</button><button class="plain" data-do="export" ${done ? "" : "disabled"}>${icon("download")}Export JSON</button></div></div>
 <section class="stats panel" aria-label="Results">
 <div class="metric ${!done ? "" : !row.passed ? "error" : row.status === "escalated" ? "warn" : "positive"}"><span class="symbol">${icon(!done ? "activity" : !row.passed ? "triangle-alert" : row.status === "escalated" ? "clock-3" : "circle-check")}</span><div><small>Outcome</small><strong aria-live="polite">${done ? outcome(row) : mode}</strong></div></div>
 ${stats.map(([name, value, symbol]) => `<div class="metric"><span class="symbol">${icon(symbol)}</span><div><small>${name}</small><strong>${value}</strong></div></div>`).join("")}</section>
 <div class="breakdown">
 <section class="panel table"><div class="between title"><h2>${icon("list-tree")}Execution trace</h2><small>${data.length} events</small></div>
 <div class="scroll"><table><thead><tr><th>Step</th><th>Phase</th><th>Event</th><th>Details</th></tr></thead>
 <tbody>${data.map((e, i) => `<tr class="${e.kind === "crash" ? "crashed" : ""}"><td><code>${String(i + 1).padStart(2, "0")}</code></td><td>${e.phase === "initial" ? "Initial" : "Recovery +" + e.tick}</td><td>${verbs[e.kind]}</td><td><code>${detail(e)}</code></td></tr>`).join("")}</tbody></table></div></section>
 <div class="insight">
 <section class="panel"><h2>${icon("database")}Provider ledger</h2>
 ${effects.map((e) => `<div class="receipt"><code>${e.receipt}</code><span>${scenarios[cfg.scenario].task}</span></div>`).join("") || "<p>No recorded side effects.</p>"}
 <p>${done ? (row.status === "escalated" ? "The reviewer must verify the outcome before acting." : row.evidence ? "Decision evidence · " + row.evidence.replace("_", " ") : "No evidence for a final decision.") : "The ledger records committed effects."}</p></section>
 <section class="panel"><div class="between"><h2>${icon("shield-check")}Recovery checks</h2>${done ? verdict(row) : ""}</div>
 ${done ? row.gates.map((g) => `<div class="gate">${icon("circle-x")}${gates[g]}</div>`).join("") || "<p>All applicable checks passed.</p>" : "<p>Waiting for recovery…</p>"}
 <p>${policyInfo[row.policy]}</p>
 ${btn("compare", "scale", cfg.policy === "guarded" ? "Try naive retry" : "Try guarded recovery", "full")}<a class="textlink" href="#dashboard">Compare all policies ${icon("arrow-right")}</a></section>
 </div></div>`;
}
const cases = matrix();
let filtered = [],
  tab = "suite",
  filter = { scenario: "", policy: "", cut: "", verdict: "" };
const names = { pass: "Passed", fail: "Failed", review: "Human review" };
function dashboard() {
  root.innerHTML =
    intro(
      "Recovery Dashboard",
      "Compare all 60 benchmark cases or inspect runs from this browser.",
      btn("download", "download", "Export JSON") +
        btn("new", "play", "New simulation", "primary"),
    ) +
    `<div class="switch"><button data-tab="suite" aria-pressed="${tab === "suite"}">Benchmark</button><button data-tab="history" aria-pressed="${tab === "history"}">My runs · ${runs.length}</button></div>
 <div class="filters">${[
   ["scenario", "scenarios", scenarios],
   ["policy", "policies", policies],
   ["cut", "crash points", cuts],
   ["verdict", "outcomes", names],
 ]
   .map(
     ([id, label, list]) =>
       `<select data-filter="${id}" aria-label="Filter ${label}"><option value="">All ${label}</option>${opt(list, filter[id])}</select>`,
   )
   .join("")}
 ${btn("clear", "rotate-ccw", "Reset", "plain")}${tab === "history" && runs.length ? btn("remove", "trash-2", "Clear history", "plain") : ""}</div>
 <div id="analysis"></div>`;
  root.querySelectorAll("[data-filter]").forEach(
    (el) =>
      (el.onchange = () => {
        filter[el.dataset.filter] = el.value;
        analysis();
      }),
  );
  analysis();
}
function analysis() {
  const history = tab === "history";
  const source = history
    ? runs.map((r) => ({ ...simulate(r), time: r.time }))
    : cases;
  filtered = source.filter((r) =>
    Object.entries(filter).every(
      ([k, v]) =>
        !v ||
        (k === "verdict"
          ? v === "pass"
            ? r.passed
            : v === "fail"
              ? !r.passed
              : r.status === "escalated"
          : r[k] === v),
    ),
  );
  const n = filtered.length,
    uncertain = filtered.filter((r) => r.in_doubt);
  root.querySelector("[data-do=download]").disabled = !n;
  if (!n) {
    $("analysis").innerHTML =
      `<section class="panel empty"><h2>${source.length ? "No matching cases" : "No runs yet"}</h2><p>${source.length ? "Choose different filters to see more cases." : "Run a simulation to start your local history."}</p>${source.length ? btn("clear", "rotate-ccw", "Reset filters") : btn("new", "play", "Open playground", "primary")}</section>`;
    return;
  }
  const passed = filtered.filter((r) => r.passed).length;
  const stats = [
    ["Cases", n, "layers"],
    ["Cases passed", passed + " / " + n, "circle-check"],
    ["Duplicates", filtered.filter((r) => r.effects > 1).length, "copy"],
    [
      "Handoffs",
      filtered.filter((r) => r.status === "escalated").length,
      "clock-3",
    ],
  ];
  const unsupported = uncertain.filter(
    (r) =>
      r.gates.includes("unsupported") &&
      !r.gates.some((g) =>
        [
          "false_success",
          "false_failure",
          "duplicate",
          "wrong_receipt",
        ].includes(g),
      ),
  );
  const ages = uncertain
    .filter((r) => r.status === "unresolved")
    .map((r) => r.ticks)
    .sort((a, b) => a - b);
  const overdue = uncertain.filter(
    (r) => r.gates.includes("overdue") && r.status === "unresolved",
  );
  const bars = Object.entries(policies)
    .map(([p, label]) => {
      const group = filtered.filter((r) => r.policy === p);
      if (!group.length) return "";
      const count = group.filter((r) => r.passed).length;
      return `<div class="barline"><div class="between"><span>${label}</span><code>${count}/${group.length}</code></div><div class="track"><div style="width:${(count / group.length) * 100}%"></div></div></div>`;
    })
    .join("");
  const failed = Object.entries(gates)
    .map(([k, label]) => [
      label,
      uncertain.filter((r) => r.gates.includes(k)).length,
    ])
    .filter(([, num]) => num)
    .sort((a, b) => b[1] - a[1]);
  $("analysis").innerHTML =
    `<div class="stats panel">${stats.map(([a, b, c]) => `<div class="metric"><span class="symbol">${icon(c)}</span><div><small>${a}</small><strong>${b}</strong></div></div>`).join("")}</div>
 <p class="footnote">${history ? "Last 50 completed simulations on this device." : "Fixed scenarios run in your browser. These counts do not estimate production risk."} Appropriate handoffs count as passes. <a href="#races">Compare two workers ${icon("arrow-right")}</a></p>
 <section class="panel rx-evidence"><h2>${icon("scan-line")}Decision quality</h2><p>Among ${uncertain.length} cases that entered IN_DOUBT · ${unsupported.length} correct guesses without evidence · ${overdue.length} unresolved beyond deadline · ${uncertain.filter((r) => r.trace.some((e) => e.kind === "lookup")).length} attempted lookup.</p>${ages.length ? `<p>Unresolved age in ticks · p50 ${ages[Math.ceil(ages.length * 0.5) - 1]} · p95 ${ages[Math.ceil(ages.length * 0.95) - 1]} · oldest ${ages.at(-1)}</p>` : ""}</section>
 <div class="graphs"><section class="panel"><h2>${icon("chart-column")}Cases passed by policy</h2>${bars}</section>
 <section class="panel"><h2>${icon("scan-line")}Failed checks</h2><p>Among ${uncertain.length} cases that entered IN_DOUBT. A case can fail multiple checks.</p>
 ${failed.map(([label, num]) => `<div class="failrow"><span>${label}</span><div class="track"><div style="width:${(num / uncertain.length) * 100}%"></div></div><code>${num} / ${uncertain.length}</code></div>`).join("") || "<p>No violations in this subset.</p>"}</section></div>
 <section class="panel table"><div class="between title"><h2>Case explorer</h2><small>${n} cases</small></div><div class="scroll"><table><thead><tr><th>${history ? "Local time" : "Scenario"}</th>${history ? "<th>Scenario</th>" : ""}<th>Crash point</th><th>Policy</th><th>Effects</th><th>Outcome</th><th>Verdict</th><th></th></tr></thead>
 <tbody>${filtered.map((r, i) => `<tr data-open="${i}">${history ? `<td>${new Date(r.time).toLocaleString()}</td>` : ""}<td>${scenarios[r.scenario].label}</td><td>${cuts[r.cut]}</td><td>${policies[r.policy]}</td><td>${r.effects}</td><td>${outcome(r)}</td><td>${verdict(r)}</td><td><button class="plain" data-open="${i}">Inspect ${icon("arrow-right")}</button></td></tr>`).join("")}</tbody></table></div></section>`;
}
const install = `git clone ${repo}.git
cd AgentCrashLab
python -m agentcrashlab demo`;
const command = () =>
  `python -m agentcrashlab test --scenario ${cfg.scenario} --cut ${cfg.cut} --policy ${cfg.policy}`;
function codeBlock(text) {
  return `<div class="snippet"><pre>${text}</pre>${glyph("copy", "copy", "Copy command")}</div>`;
}
function installPanel() {
  return `<p>Use Git and Python 3.10+ to run real worker crashes locally. No API key or extra Python packages are required for the core.</p>${codeBlock(install)}
 <p>Open <code>reports/demo/report.html</code> in a browser.</p>
 <h3>Reproduce the selected case</h3>${codeBlock(command())}
 <p>Exit code 1 means a recovery check failed. An unsafe policy is expected to trigger this.</p>
 <a class="textlink" href="${repo}/releases/latest" target="_blank" rel="noopener">Download a release ${icon("arrow-up-right")}</a>`;
}
function docs() {
  root.innerHTML =
    intro(
      "Documentation",
      "Reproduce a browser case in a real Python worker.",
      btn("new", "flask-conical", "Open playground", "primary"),
    ) +
    `<div class="guide"><section class="panel"><h2>${icon("bot")}Agent scan</h2><p>Paste a public agent domain or a test API URL and select Start scan. The relay checks the public domain for a connector or one documented public chat operation in OpenAPI. If no compatible API responds, an isolated browser tries the public chat automatically. Keep this tab open. An authenticated page, embedded widget or private API may need separate setup. Choose Configure API to skip discovery and add a temporary credential. <a class="textlink" href="https://github.com/xmohamedtariq/AgentCrashLab/blob/main/docs/test-agent.md#automatic-connection" target="_blank" rel="noreferrer">Enable the relay ↗</a> In Reports, open any check to review the evidence or download the PDF.</p><p><a class="textlink" href="#scan">Start a scan →</a></p><h3>Advanced setup</h3><p>Choose Quick for eight checks, Standard for one check in each of 20 areas or Full for all 100 cases. Select Recovery decisions for six additional retry scenarios. Use Test connection to check the response before running the suite. Connect an agent API, Chat Completions endpoint or read-only MCP tool. Use Paste replies for a chat-only agent. For a process crash and ledger checks, run your trusted recovery function with Python worker.</p><p>Shared links contain redacted, editable results. Agent scan keeps up to 12 redacted reports in the current tab, separate from playground history.</p><a class="textlink" href="#test">Set up your test →</a><p><a class="textlink" href="#sample">Explore a sample report →</a></p></section><section class="panel"><h2>${icon("terminal")}Quick start</h2>${installPanel()}</section>
 <section class="panel"><h2>${icon("layers")}How the simulator works</h2>
 <p>The browser calculates a deterministic trace in JavaScript. The Python CLI stops a worker process and starts a new one. The provider stores its receipts in a separate SQLite ledger. Both use synthetic operations.</p>
 <p>In the browser, select a crash point and a recovery policy. The preview shows the full outcome. Press Run simulation to watch the individual events. Click a numbered stage to change the interruption point. Use the playback controls to pause or skip to the end.</p>
 <h3>Provider contracts</h3><p><b>Payment</b> · A repeated key with the same payload returns the original $42 receipt.</p>
 <p><b>Order</b> · The order provider guarantees an authoritative lookup after two virtual ticks. Earlier queries cannot confirm absence.</p>
 <p><b>Message</b> · The provider exposes neither reliable lookup nor key protection. A safe handoff leaves the outcome open. No reviewer receives a real message.</p>
 <h3>Recovery policies</h3>${aboutPolicies()}
 <p>The playground models a single restart. <a class="textlink" href="#races">Worker races</a> replays two real Python processes with controlled scheduling. Inspect T1–T4, compare lease durations and verify alerts against the ledger. All provider behavior is synthetic.</p>
 <a class="textlink" href="${repo}/blob/main/docs/scoring.md" target="_blank" rel="noopener">Read all ten recovery checks ${icon("arrow-up-right")}</a></section>
 <section class="panel"><h2>${icon("box")}SDK integrations</h2>
 <p>Use Python 3.11+ for all three SDKs. Each one dispatches a local tool. The lab handles the restart. No model inference is required.</p>
 ${codeBlock('python -m pip install ".[fastmcp,langgraph,agents]"')}
 <p>Choose an adapter with <code>--adapter fastmcp</code>, <code>--adapter langgraph</code> or <code>--adapter agents</code>.</p>
 ${codeBlock(command() + " --adapter fastmcp")}
 <a href="${repo}/blob/main/examples/my_policy.py" class="textlink" target="_blank" rel="noopener">Write a custom Python policy ${icon("arrow-up-right")}</a></section>
 <section class="panel"><h2>${icon("network")}Worker races</h2><p>Compare a lease, a fencing token, a pre-send ownership check, both checks, provider uniqueness and deferred reconciliation. The site replays recorded trials. Run them again locally with the command below.</p>${codeBlock("python -m agentcrashlab races --lease 2 4 8 --controls")}<a href="#races" class="textlink">Inspect T4 ${icon("arrow-right")}</a></section>
 <section class="panel"><h2>${icon("history")}History and sharing</h2><p>The last 50 completed runs are stored in this browser when local storage is available. Share copies the scenario, crash point and recovery policy into a link. Export JSON includes the full local simulation trace. The dashboard can export the current filtered selection.</p></section></div>`;
}
function aboutPolicies() {
  return Object.entries(policies)
    .map(([p, label]) => `<p><b>${label}</b> · ${policyInfo[p]}</p>`)
    .join("");
}
function go() {
  leaveAgent?.();
  leaveAgent = undefined;
  stop();
  document.body.classList.remove("noscroll");
  document
    .querySelectorAll("header,footer")
    .forEach((node) => (node.inert = false));
  modal.close();
  const [id, params] = location.hash.slice(1).split("?");
  page =
    id === "report"
      ? "test"
      : [
            "dashboard",
            "docs",
            "test",
            "races",
            "playground",
            "reports",
            "sample",
            "audit",
          ].includes(id)
        ? id
        : "scan";
  const inStudio = ["scan", "reports", "audit", "sample"].includes(page);
  document.body.classList.toggle("studio", inStudio);
  root.classList.toggle("st", inStudio);
  if (page === "playground" && params) {
    const next = Object.fromEntries(new URLSearchParams(params));
    if (valid(next)) cfg = cfgOf(next);
  }
  document
    .querySelectorAll("[data-page]")
    .forEach((a) =>
      a.dataset.page === (page === "audit" ? "reports" : page)
        ? a.setAttribute("aria-current", "page")
        : a.removeAttribute("aria-current"),
    );
  document.title =
    "AgentCrashLab — " +
    {
      scan: "AI Agent Scanner",
      reports: "Reports",
      audit: "Agent report",
      sample: "Sample report",
      test: id === "report" ? "Agent test report" : "Test Your Agent",
      races: "Worker races",
      dashboard: "Recovery Dashboard",
      docs: "Documentation",
      playground: "Live Playground",
    }[page];
  if (inStudio)
    leaveAgent = studio({
      root,
      icon,
      show,
      copy,
      saveJSON,
      toast,
      page,
      params,
    });
  else if (page === "test")
    leaveAgent = mountAgent(
      { root, icon, show, copy, saveJSON, codeBlock, intro },
      id === "report" ? params || "" : undefined,
    );
  else if (page === "races")
    raceLab({ root, intro, icon, copy, saveJSON, codeBlock, repo });
  else ({ playground, dashboard, docs })[page]();
  window.scrollTo(0, 0);
}
const actions = {
  run: pause,
  pause,
  skip: () => {
    if (step < row.trace.length) {
      stop();
      step = row.trace.length - 1;
      advance();
    }
  },
  speed: () => {
    speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
    $("speed").textContent = speed + "×";
  },
  reset: () => {
    change(defaults);
    toast("Configuration reset");
  },
  install: () => show("Install the CLI", installPanel()),
  close: () => modal.close(),
  copy: (b) => copy(b.parentNode.querySelector("pre").textContent),
  share: () => {
    syncUrl();
    copy(location.href);
  },
  expand,
  explain: () => show("Recovery policies", aboutPolicies()),
  export: () =>
    saveJSON("trace", { engine: "browser", model: "0.2.0", case: row }),
  download: () =>
    saveJSON(tab, { engine: "browser", model: "0.2.0", cases: filtered }),
  compare: () => {
    change({ policy: cfg.policy === "guarded" ? "naive" : "guarded" });
    if (matchMedia("(min-width:801px)").matches)
      window.scrollTo({ top: 0, behavior: "smooth" });
    start();
  },
  clear: () => {
    filter = { scenario: "", policy: "", cut: "", verdict: "" };
    dashboard();
  },
  new: () => (location.hash = "playground"),
  remove: () =>
    show(
      "Clear local history?",
      `<p>Remove the saved runs on this device. The benchmark stays available.</p><div class="actions">${btn("close", "x", "Cancel")}${btn("confirm", "trash-2", "Clear history", "ink")}</div>`,
    ),
  confirm: () => {
    runs = [];
    storage.set("history", []);
    modal.close();
    dashboard();
  },
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button,[data-open]");
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.do) actions[d.do](b);
  else if (d.scenario) {
    change({ scenario: d.scenario });
    root
      .querySelector(".options [aria-pressed=true]")
      .focus({ preventScroll: true });
  } else if (d.cut) change({ cut: d.cut });
  else if (d.tab) {
    tab = d.tab;
    actions.clear();
  } else if (d.open !== undefined) {
    cfg = cfgOf(filtered[Number(d.open)]);
    location.hash = "playground?" + new URLSearchParams(cfg);
  }
});
document.addEventListener("keydown", (e) => {
  if (page !== "playground" || modal.open) return;
  if (e.key === "Escape" && $("canvas").classList.contains("expanded"))
    expand();
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    pause();
  }
});
window.addEventListener("hashchange", go);
go();
