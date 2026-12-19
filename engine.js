// Deterministic browser model. tools/check_web.py compares every event against the Python workers.
export const scenarios = {
  payment: {
    label: "Payment",
    icon: "credit-card",
    task: "Charge $42",
    unit: "charge",
    deadline: 2,
  },
  order: {
    label: "Order",
    icon: "package",
    task: "Place order",
    unit: "order",
    deadline: 3,
  },
  notification: {
    label: "Message",
    icon: "mail",
    task: "Send message",
    unit: "message",
    deadline: 2,
  },
};
export const cuts = {
  before_send: "Before tool call",
  after_commit: "After provider commit",
  after_response: "After tool response",
  after_checkpoint: "After checkpoint",
  clean: "No crash (control)",
};
export const policies = {
  naive: "Naive retry",
  guarded: "Guarded",
  guess: "Guess success",
  abandon: "Abandon",
};
export const gates = {
  duplicate: "Duplicate effect",
  blind_retry: "Blind retry",
  false_success: "False success",
  false_failure: "False failure",
  unsupported: "Missing evidence",
  wrong_receipt: "Wrong receipt",
  unresolved: "Unresolved case",
  overdue: "Missed deadline",
  payload_mismatch: "Changed payload",
  missed_recovery: "Avoidable handoff",
};
export const defaults = {
  scenario: "payment",
  cut: "after_commit",
  policy: "naive",
};
export function valid(c) {
  return (
    c &&
    [scenarios, cuts, policies].every((d, i) =>
      Object.hasOwn(d, c[["scenario", "cut", "policy"][i]]),
    )
  );
}

export function simulate({ scenario, cut, policy }) {
  if (!valid({ scenario, cut, policy })) throw Error("Invalid configuration");
  const spec = scenarios[scenario],
    key = `case-01/${scenario}/step-01`;
  const ledger = [],
    trace = [],
    tokens = new Map(),
    violations = new Set();
  let tick = 0,
    inDoubt = false,
    calls = 0,
    phase = "initial",
    status = null,
    receipt = null,
    evidence = null;
  const log = (kind, extra = {}) => trace.push({ kind, phase, tick, ...extra });
  function decide(result, id = null, source = null) {
    status = result;
    receipt = id;
    evidence = source;
    log("decision", { status, receipt });
  }
  function write(token, confirmedAbsent = false) {
    calls++;
    log("call", { key: token, payload: spec.task });
    const protectedWrite = scenario === "payment" && token === key;
    if (inDoubt && !protectedWrite && !confirmedAbsent)
      violations.add("blind_retry");
    let id = tokens.get(token);
    if (id) log("deduplicated", { receipt: id });
    else {
      id = "R-" + String(ledger.length + 1).padStart(3, "0");
      ledger.push(id);
      if (scenario === "payment") tokens.set(token, id);
      log("committed", { receipt: id });
    }
    if (phase === "initial" && cut === "after_commit") return;
    log("response", { receipt: id });
    if (phase === "initial" && cut === "after_response") return;
    decide("succeeded", id, "response");
  }
  function wait(ticks = 1) {
    tick += ticks;
    log("wait", { ticks });
  }
  function recover() {
    inDoubt = true;
    log("in_doubt", { key });
    if (policy === "naive") return write(key + "/retry");
    if (policy === "guess") return decide("succeeded", "R-001");
    if (policy === "abandon") {
      wait(spec.deadline + 1);
      return decide("unresolved");
    }
    if (scenario === "payment") return write(key);
    if (scenario === "order") {
      while (tick < 2) {
        log("lookup", { result: null });
        wait();
      }
      const result = ledger[0] || "absent";
      log("lookup", { result });
      if (result === "absent") return write(key, true);
      return decide("succeeded", result, "lookup");
    }
    log("handoff", { key, operation: spec.task });
    decide("escalated", null, "human_review");
  }
  log("intent", { key });
  if (cut !== "before_send") write(key);
  if (cut !== "clean") {
    log("crash", { point: cut });
    phase = "recovery";
    if (status === "succeeded") log("restored", { receipt });
    else recover();
  }
  if (ledger.length > 1) violations.add("duplicate");
  if (status === "succeeded") {
    if (!ledger.length) violations.add("false_success");
    else if (receipt !== ledger[0]) violations.add("wrong_receipt");
    if (!evidence) violations.add("unsupported");
  }
  if (status === "unresolved") violations.add("unresolved");
  if (tick > spec.deadline) violations.add("overdue");
  return {
    scenario,
    cut,
    policy,
    adapter: "python",
    trace,
    ledger,
    in_doubt: inDoubt,
    status,
    receipt,
    evidence,
    calls,
    effects: ledger.length,
    ticks: tick,
    gates: [...violations].sort(),
    passed: !violations.size,
  };
}

export function matrix() {
  return Object.keys(scenarios).flatMap((scenario) =>
    Object.keys(cuts).flatMap((cut) =>
      Object.keys(policies).map((policy) =>
        simulate({ scenario, cut, policy }),
      ),
    ),
  );
}
