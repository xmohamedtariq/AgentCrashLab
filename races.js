// Replay the exact traces exported by tools/export_races.py. Only known rows reach the UI.
const strategies = {
  baseline: "Lease",
  fence: "Fence",
  recheck: "Recheck",
  both: "Both",
  unique: "Unique",
  cautious: "Defer",
};
const notes = {
  baseline: "Take over after expiry and a negative lookup.",
  fence:
    "The provider rejects tokens older than the highest token it has accepted.",
  recheck:
    "Each worker renews its lease only if it still owns the pending row.",
  both: "Recheck ownership before sending and reject older tokens at the provider.",
  unique:
    "Add a unique order reference to both checks. A replay returns the first receipt.",
  cautious:
    "Wait for new evidence and hand off if a prior send is still possible.",
  "no-lease": "Negative control · Ignore an active lease.",
  "assume-absent":
    "Negative control · Treat an unavailable lookup as proof of absence.",
};
const paths = {
  T1: "A stalls before its check and resumes after B writes.",
  T2: "A stalls before its check and resumes between B’s lookup and write.",
  T3: "A stalls after its check and resumes after B writes.",
  T4: "A stalls after its check and resumes between B’s lookup and write.",
  "T4-crash":
    "Same timing as T4. If B reaches the send step, it crashes just before sending.",
  pending: "A dies after saving intent and before sending the order.",
  committed: "A dies after the provider commits and before saving its receipt.",
  outage: "A commits and crashes. The provider cannot answer B’s lookup.",
  slow: "B arrives at tick 1 while A is still working.",
};
const names = {
  pending: "Lease acquired",
  renew: "Lease renewed",
  stall: "Paused",
  in_doubt: "In doubt",
  lookup: "Lookup",
  takeover: "Took ownership",
  resume: "Resumed",
  call: "Send order",
  committed: "Order created",
  lost_owner: "Lost ownership",
  done: "Saved receipt",
  stopped: "Send blocked",
  deduplicated: "Reused receipt",
  rejected: "Token rejected",
  handoff: "Human review",
  backoff: "Waiting",
  restored: "Read checkpoint",
  crash: "Crashed",
  defer: "Wait for evidence",
};
let cache;
export async function raceLab({
  root,
  intro,
  icon,
  copy,
  saveJSON,
  codeBlock,
  repo,
}) {
  root.innerHTML =
    '<p role="status" id="race-loader">Loading recorded worker traces…</p>';
  const marker = root.firstChild;
  try {
    cache ??= await fetch("./races.json?v=0.2.0").then((r) => {
      if (!r.ok) throw Error("Missing traces");
      return r.json();
    });
  } catch {
    if (marker.isConnected)
      marker.innerHTML = `Could not load the race traces. <a class="textlink" href="${repo}/blob/main/docs/races.md">Read the experiment</a>`;
    return;
  }
  if (!marker.isConnected) return;
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const find = (c, p, l) =>
    cache.find((r) => r.cut === c && r.policy === p && r.lease === l);
  let row =
    find(
      params.get("case") || "T4",
      params.get("strategy") || "both",
      Number(params.get("lease") || 2),
    ) || find("T4", "both", 2);
  root.innerHTML =
    intro(
      "Worker races",
      "Replay two Python workers competing to place a single order.",
      `<button id="race-share">${icon("share-2")}Share</button><button class="primary" id="race-save">${icon("download")}Export JSON</button>`,
    ) + '<div id="race-view"></div>';
  const view = root.querySelector("#race-view");
  document.getElementById("race-share").onclick = () => copy(location.href);
  document.getElementById("race-save").onclick = () =>
    saveJSON("race-" + row.cut, {
      version: "0.2.0",
      engine: "python-replay",
      case: row,
    });
  function draw() {
    const {
      cut,
      policy,
      lease,
      trace,
      ledger,
      owner_alert,
      confirmed_duplicate,
      passed,
      status,
      ticks,
    } = row;
    const control = !Object.hasOwn(strategies, policy);
    const current = new URLSearchParams({ case: cut, strategy: policy, lease });
    history.replaceState(null, "", "#races?" + current);
    const flag = confirmed_duplicate
      ? "Duplicate confirmed"
      : !passed
        ? "Deadline missed"
        : status === "escalated"
          ? "Handed off"
          : "One order verified";
    const tone = !passed ? "bad" : status === "escalated" ? "warn" : "ok";
    const matrix = Object.keys(paths)
      .map(
        (c) =>
          `<div class="rx-row"><strong>${c}</strong>${Object.entries(strategies)
            .map(([p, label]) => {
              const r = find(c, p, lease);
              const result = r.passed
                ? r.status === "escalated"
                  ? "review"
                  : "pass"
                : "fail";
              const hint = `${c}, ${label}, ${r.effects} orders, ${result}`;
              return `<button data-rx="${c}/${p}" title="${hint}" aria-label="${hint}" aria-pressed="${c === cut && p === policy}" class="rx-${result}">${r.effects}${result === "review" ? "*" : ""}</button>`;
            })
            .join("")}</div>`,
      )
      .join("");
    const command = control
      ? "python -m agentcrashlab races --controls"
      : `python -m agentcrashlab races --case ${cut} --strategy ${policy} --lease ${lease}`;
    const switches = [2, 4, 8]
      .map((l) => {
        const subset = cache.filter(
          (r) => r.lease === l && r.policy === (control ? "baseline" : policy),
        );
        return `<button data-lease="${l}" aria-pressed="${lease === l}"><b>${l} ticks</b><span>Duplicates · ${subset.filter((r) => r.confirmed_duplicate).length}</span><span>Max ticks · ${Math.max(...subset.map((r) => r.ticks))}</span><span>${subset.filter((r) => r.gates.includes("overdue")).length} overdue</span></button>`;
      })
      .join("");
    view.innerHTML = `<div class="rx-grid">
    <div class="rx-left">
    <section class="panel">
      <div class="between"><h2>${icon("layers")}Order matrix</h2>
        <select id="rx-duration" aria-label="Lease duration">${[2, 4, 8].map((l) => `<option value="${l}" ${l === lease ? "selected" : ""}>Lease · ${l} ticks</option>`).join("")}</select></div>
      <p>Choose a cell to inspect its worker trace. Each number counts committed orders.</p>
      <div class="rx-matrix"><div class="rx-row rx-head"><span>Case</span>${Object.values(
        strategies,
      )
        .map((s) => `<span>${s}</span>`)
        .join("")}</div>${matrix}</div>
      <div class="rx-key"><span>Pass</span><span>Failed check</span><span>* Review</span></div>
      <p>Both combines fencing and rechecking. Unique adds a provider constraint. Defer waits for evidence.</p>
    </section>
    <section class="panel"><h2>${icon("timer")}Lease trade-off · ${strategies[policy] || "Lease"}</h2>
      <p>Nine schedules per duration. The deadline is four ticks after the first retry.</p>
      <div class="rx-compare">${switches}</div>
    </section>
    <section class="panel"><h2>${icon("triangle-alert")}Negative controls</h2>
      <p>Remove one safeguard at a time with a two-tick lease.</p>
      <div class="rx-controls"><button data-rx="slow/no-lease">Ignore active lease</button><button data-rx="outage/assume-absent">Assume absence</button></div>
    </section>
    </div>
    <section class="panel rx-detail" aria-live="polite">
      <div class="between"><h2>${cut} · ${strategies[policy] || policy}</h2><b class="rx-tag rx-${tone}">${flag}</b></div>
      <p>${lease > 2 && (cut.startsWith("T") || cut === "slow") ? "B waits because A still holds the lease. A finishes before takeover." : paths[cut]} ${notes[policy]}</p>
      <div class="rx-totals">${[
        ["Orders", ledger.length],
        ["Calls", row.calls],
        ["Owner alert", owner_alert ? "Yes" : "No"],
        ["Latency", ticks + (ticks === 1 ? " tick" : " ticks")],
      ]
        .map(([n, v]) => `<div><small>${n}</small><strong>${v}</strong></div>`)
        .join("")}</div>
      <div class="between"><h2>${icon("activity")}Event sequence</h2><button id="rx-replay">${icon("play")}Replay</button></div>
      <div class="rx-lanes"><small>Tick</small><strong>A · Original</strong><strong>B · Retry</strong></div>
      <ol class="rx-events">${trace.map((e) => `<li class="rx-lanes"><code>+${e.tick}</code><div class="rx-${e.actor} ${e.kind === "committed" ? "rx-commit" : e.kind === "lost_owner" || e.kind === "crash" ? "rx-alert" : ""}">${e.actor === "R" ? "Review · " : ""}${names[e.kind]} <code>${e.value}</code></div></li>`).join("")}</ol>
      <div class="rx-ledger"><b>${icon("database")} Provider ledger</b><code>${ledger.join(" · ") || "Empty"}</code></div>
      <p>${row.suspected_only ? "A lost ownership, but the ledger shows only one order. " : confirmed_duplicate ? "Two provider commits share the same reference. " : ""}${row.gates.length ? "Failed checks · " + row.gates.join(", ") : status === "escalated" ? "The handoff leaves the operation open for review." : "All checks passed for this schedule."}</p>
      <h3>Run locally</h3>${codeBlock(command)}
    </section></div>
    <p class="footnote">Recorded Python trials · Synthetic orders · Virtual ticks. <a href="${repo}/blob/main/docs/races.md">Method and attribution ${icon("arrow-up-right")}</a></p>`;
    view.querySelector("#rx-duration").onchange = (e) =>
      select(
        cut,
        control ? "baseline" : policy,
        +e.target.value,
        "#rx-duration",
      );
    view.querySelector("#rx-replay").onclick = () => {
      const steps = [...view.querySelectorAll(".rx-events li")];
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      steps.forEach((el, i) => {
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            { opacity: 0.15 },
            { opacity: 1, background: "var(--tint)" },
            { opacity: 1 },
          ],
          {
            duration: reduced ? 0 : 550,
            delay: reduced ? 0 : 260 * i,
            fill: "backwards",
          },
        );
      });
    };
  }
  function select(c, p, l, focus) {
    row = find(c, p, l);
    draw();
    view.querySelector(focus)?.focus({ preventScroll: true });
  }
  view.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.dataset.rx) {
      const [c, p] = button.dataset.rx.split("/");
      select(
        c,
        p,
        Object.hasOwn(strategies, p) ? row.lease : 2,
        `[data-rx="${button.dataset.rx}"]`,
      );
      if (matchMedia("(max-width: 980px)").matches)
        view.querySelector(".rx-detail").scrollIntoView({ block: "start" });
    } else if (button.dataset.lease) {
      select(
        row.cut,
        Object.hasOwn(strategies, row.policy) ? row.policy : "baseline",
        +button.dataset.lease,
        `[data-lease="${button.dataset.lease}"]`,
      );
    }
  };
  draw();
}
