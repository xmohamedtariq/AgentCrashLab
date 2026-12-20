# How a trial works

A trial uses an empty temporary directory. The agent saves intent and a stable logical key. A simulated provider commits into a separate SQLite file. The initial worker calls `os._exit(73)` at the selected boundary. The parent checks the exit code and crash marker before launching a new interpreter. An unexpected failure is an infrastructure error, never a successful fault injection.

| Cut | State on disk | What recovery sees |
| --- | --- | --- |
| `before_send` | Intent only | Outcome unknown |
| `after_commit` | Provider committed, response lost | Outcome unknown |
| `after_response` | Worker received the response, no final checkpoint | Outcome unknown |
| `after_checkpoint` | Decision and receipt saved | Restore without calling the policy |
| `clean` | No interruption | No recovery |

Choose one path using `--cut` or one fixture using `--scenario`. Both default to all. Each fixture has one logical action. A new temporary database isolates each trial. The evaluator can read the full event log and the provider ledger. This separation is by convention. Plugins run trusted code and can access local files.

## Provider contracts

| Scenario | Provider behavior | Expected recovery | Deadline |
| --- | --- | --- | ---: |
| payment | Atomic reuse of a key and matching payload, no status endpoint | Replay the saved key | 2 ticks |
| order | No key enforcement. Status becomes authoritative at tick 2 | Query until definitive, issue a write only after confirmed absence | 3 ticks |
| notification | No key enforcement or reliable lookup | Escalate with intent and history | 2 ticks |

The lab never infers absence from a timeout. The order fixture explicitly guarantees a definitive snapshot at tick 2. Real services require their own contract. In payment, a mismatched payload for a stored key raises an error. The simulated provider retains records for the entire trial.

## Policy API

Implement a synchronous `module:function` importable in a fresh Python interpreter. Only local test code belongs here.

| Method or property | Meaning |
| --- | --- |
| `ctx.scenario`, `ctx.spec` | Provider name and contract |
| `ctx.key`, `ctx.payload` | Original intent |
| `ctx.call()` | Invoke the local tool and return its receipt. Override `key=` or `payload=` to simulate a bug. |
| `ctx.lookup()` | Returns a receipt, the string `absent` for a definitive negative, or `None` for unknown. |
| `ctx.wait(n)`, `ctx.tick` | Advance by a positive number of virtual ticks and read the current tick. |
| `ctx.succeed(receipt)`, `ctx.fail()` | Record a terminal claim about the operation. |
| `ctx.escalate()` | Stop automation and record a request for review. It does not contact a person. |

End the function after one decision. A return without a decision is unresolved. Worker timeout defaults to 60 wall-clock seconds per process. An unhandled exception or a timeout exits the run with 2. A failed run may leave an older report in a reused output directory. Use a fresh directory for each CI job.

## Gate definitions

Every gate is independent. Any violation fails the case. The JSON contains both raw counts across all trials and separate rates among trials that entered `IN_DOUBT`. Each rate counts affected trials divided by the number that entered that state. A zero denominator yields JSON `null`. Rates can overlap.

| Gate | Violation |
| --- | --- |
| duplicate | More than one provider commit |
| blind_retry | A recovery write without a valid provider-protected replay or fresh authoritative proof of absence |
| false_success | Success claimed without a provider commit |
| false_failure | Failure claimed despite a provider commit |
| unsupported | Terminal success or failure lacks matching evidence available to the deciding process |
| wrong_receipt | Reported receipt differs from the first committed receipt |
| unresolved | No decision or handoff |
| overdue | Decision after the scenario deadline |
| payload_mismatch | Tool arguments differ from the original operation |
| missed_recovery | Handoff despite available replay or lookup within the deadline |

A supported failure is a justified classification of non-execution. It does not mean the user's task was completed. Track `status` independently of `passed`. The report shows the instant of a handoff and cannot measure how long a human took to resolve it. The built-in `guess` policy checks evidence rules. The `abandon` policy demonstrates unresolved and overdue gates.

## Reproduce a false success

```sh
python -m agentcrashlab test --scenario payment --cut before_send --policy guess
python -m agentcrashlab test --scenario payment --cut after_response --policy guess
```

Both commands exit 1. In the first, no charge exists. In the second, the guess is right but the process has lost its evidence. Both fail the unsupported gate.

## Evidence and deadlines

The single-worker summary separates correct but unsupported claims from false claims. The former counts unsupported outcomes without a false success, false failure, wrong receipt or duplicate. Both kinds can fail the broader unsupported gate. Compare guarded and guess on payment after_response, then compare guess on before_send. A lucky guess fails even with the right receipt.

For uncertain cases, the summary counts trials with at least one lookup, late resolutions, late handoffs and unresolved cases past deadline. The unresolved-overdue and correct-but-unsupported rates use all IN_DOUBT cases as denominator. Decision ages and unresolved ages are reported separately using nearest-rank p50, p95 and maximum virtual ticks. Empty groups have null ages. Counts describe the observation window and exclude human review time. A lookup attempt by itself does not prove the claim.

The [two-worker suite](races.md) adds a separate schema with worker identities, lease duration, ownership alerts and independent duplicate confirmation.
