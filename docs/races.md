# Two workers, one order

[Replay the experiment](https://xmohamedtariq.github.io/AgentCrashLab/#races) · [Compare a protected retry](https://xmohamedtariq.github.io/AgentCrashLab/#races?case=T4&strategy=unique&lease=2)

A lookup can correctly report that an order is absent while a previous sender is still able to commit. In T4 the original sender creates the first order just after that lookup. The next sender creates another unless the provider enforces uniqueness or the recovery policy defers the write.

## Run it

Use Python 3.10+ with SQLite 3.35+ for UPDATE RETURNING. No network, model, server or external account is involved.

```sh
python -m agentcrashlab races --case T4 --strategy both
python -m agentcrashlab races --case T4-crash --strategy both
python -m agentcrashlab races --strategy unique --check
python -m agentcrashlab races --lease 2 4 8 --controls --out reports/comparison
```

The comparison command exits 0 when the experiment completes, including deliberately failing examples. Add `--check` to exit 1 for any violation. Usage errors and worker failures return 2. The default directory is `reports/races`. Each invocation replaces the HTML, JSON, JUnit and badge in its output folder. Use separate folders to retain earlier runs.

The Python API exposes `run_race(cut="T4", strategy="both", lease=2, deadline=4)` and `race_suite()` in `agentcrashlab.races`. Guard calls from scripts with `if __name__ == "__main__":` because each trial spawns fresh interpreters.

## Ordering and independent checks

Worker A stores a pending row for order-42 at tick 0. B arrives at tick 2 (tick 1 in the slow control). A live lease delays B. On expiry B looks up the reference. A failed lookup leads to handoff. A positive lookup recovers the receipt. For a negative lookup B uses a conditional update of the owner, generation, pending state and expiry. Both workers can only checkpoint a result while they still own that generation.

At the default two-tick lease, B takes generation 2. A resumes at tick 3. Events within the same tick execute in trace order. The parent advances two long-lived Python processes via pipes, waiting for each acknowledgement. Injected crashes use os._exit(73) and the parent checks the exit code. The independent provider serializes commits in a separate SQLite file. Each trial uses an empty temporary directory.

| Schedule | A pauses | A resumes | Lease | Fence | Recheck | Both | Unique | Defer |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| T1 | Before check | After B writes | 2 | 1 | 1 | 1 | 1 | 1 |
| T2 | Before check | After B looks up, before B writes | 2 | 2 | 1 | 1 | 1 | 1 |
| T3 | After check | After B writes | 2 | 1 | 2 | 1 | 1 | 1 |
| T4 | After check | After B looks up, before B writes | 2 | 2 | 2 | 2 | 1 | 1 |

Cells count committed orders. Timing labels refer to the scheduled opportunities for checking and writing. A strategy can skip a check or avoid a write.

- **Lease** (`baseline`) uses the lease, atomic takeover, lookup and owner-checked checkpoint.
- **Fence** (`fence`) adds rejection of tokens below the highest generation already accepted by this provider for this reference. A newer token cannot undo a prior commit.
- **Recheck** (`recheck`) conditionally renews the current generation before sending. A pause after that check remains possible.
- **Both** (`both`) enables the previous two protections.
- **Unique** (`unique`) adds atomic uniqueness on the provider's order reference. A conflict reuses the original receipt. This fixture fixes the payload and tenant.
- **Defer** (`cautious`) avoids a second write, checks again and escalates continued uncertainty. It can leave zero orders when the first worker died before sending. Handoff is an explicit open outcome.

## Additional experiments

- **T4-crash** kills B immediately before its send if reached. With both checks, A's rejected checkpoint produces the same ownership alert as T4. Only T4 has two ledger entries. The reviewer records a handoff after the crash.
- **pending** kills A before sending. **committed** kills A after committing and before saving the receipt. **outage** adds a failed lookup. **slow** starts B while A holds a valid two-tick lease.
- **--controls** adds two deliberately unsafe comparisons at lease 2. Ignoring an active lease during slow and treating an outage as absence each yield two orders. They remain separate policies in the report.

## Read the results

An owner alert records an attempted checkpoint by a worker that lost ownership. The evaluator independently checks the ledger for more than one commit. An alert with at most one commit counts as suspected only. A duplicate can occur without any alert. The outcome field describes what the checkpoint claims. Always inspect the verdict alongside it.

The race suite checks duplicates, a retry with a live lease or missing negative lookup, an unprotected takeover with a surviving unchecked writer, invalid receipt claims, unresolved outcomes and overdue recovery. A rejected stale write can still be counted in retry exposure. A safe handoff can pass without completing the order. This fixture tests built-in strategies only. The separate single-worker suite supports custom Python policies.

Latency runs from the first retry to the last scheduled event, including any backoff. The default deadline is four virtual ticks. A delay equal to the deadline is on time. Longer leases can avoid the scheduled collision and still breach that deadline. A longer lease can also bypass a scheduled takeover crash entirely. Compare like-for-like strategies and exclude the extra negative controls when comparing durations.

The site replays 9 schedules × 6 strategies × 3 lease durations and 2 negative controls. Run `python tools/export_races.py --check` to compare all 164 traces and verdicts against fresh workers. The scheduler fixes event order for reproducibility. Frequencies, virtual ticks and deadline choices do not estimate production failure rates, wall-clock latency or a recommended lease duration.

## Credit

Independently implemented from [salahmakboul's crash controls](https://github.com/PrefectHQ/fastmcp/discussions/7515#discussioncomment-20546031) and [T1–T4 measurements](https://github.com/PrefectHQ/fastmcp/discussions/7515#discussioncomment-20553034), with [danielpanda19960118's questions on fencing and lease duration](https://github.com/PrefectHQ/fastmcp/discussions/7515#discussioncomment-20554846). These experiments use a simulated provider and do not test FastMCP or Call4Agents in production.
