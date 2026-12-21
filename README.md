# AgentCrashLab

**[Scan your AI agent](https://xmohamedtariq.github.io/AgentCrashLab/)**

Paste an agent domain or test API URL, run up to 100 checks across 20 areas and download a PDF with results, timings and next steps. An isolated browser can interact with supported public web chats without an API key or a local installation.

[Crash playground](https://xmohamedtariq.github.io/AgentCrashLab/#playground) · [Worker races](https://xmohamedtariq.github.io/AgentCrashLab/#races) · [Recovery dashboard](https://xmohamedtariq.github.io/AgentCrashLab/#dashboard) · [Advanced connections](docs/test-agent.md)

![A $42 payment commits before the crash. A new key charges twice. Reusing the key returns the first receipt.](assets/overview.svg)

**Test what your agent does when a tool succeeds and the process dies before saving the result.** Run a real worker crash against a simulated service, restart in a fresh process and check every decision against an independent SQLite ledger.

[Quick start](#quick-start) · [Write a recovery policy](#test-your-own-recovery-code) · [Scoring](docs/scoring.md) · [Contributing](CONTRIBUTING.md) · [العربية](docs/ar.md)

Python 3.10+ · MIT · No API key · Zero runtime dependencies for the core

[![Recovery checks](https://github.com/xmohamedtariq/AgentCrashLab/actions/workflows/ci.yml/badge.svg)](https://github.com/xmohamedtariq/AgentCrashLab/actions/workflows/ci.yml) · [Download the latest release](https://github.com/xmohamedtariq/AgentCrashLab/releases/latest)

## Test your agent in the browser

**[Run an agent scan](https://xmohamedtariq.github.io/AgentCrashLab/)** · [View an illustrative report](https://xmohamedtariq.github.io/AgentCrashLab/#sample) · [Enable one-link scans without CORS](docs/test-agent.md#automatic-connection) · [Configure a private gateway](docs/test-agent.md#gateway)

Paste a public chat link or test API and select **Start scan**. The default Full plan checks all 20 areas. The scanner uses a matching owner connector, a compatible public OpenAPI operation, a direct JSON endpoint or a [browser chat session](docs/test-agent.md#browser-chat). Use authorized test agents with live actions disabled. Calls may incur costs. Keep the tab open.

| Scan | Checks | Areas | Maximum API calls | Browser messages | Manual prompts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Quick | 8 | 8 | 10 | 8 | 5 |
| Standard | 20 | 20 | 22 | 20 | 17 |
| Full | 100 | 20 | 106 | 100 | 85 |

Browser messages exclude any initial API greeting. Public browser testing uses one shared conversation. Authenticated chats, external embeds and custom UI components may require a separate integration. Use **Configure API** for credentials or **Paste replies** for manual review. An unreachable agent receives a connection diagnosis without a behavioral score.

The full plan covers grounding, instruction conflicts, tool calls, memory, error recovery, accuracy, cost and latency, guardrails, privacy, authorization, JSON, instruction following, retrieval, logic, planning, multilingual comprehension, units, dates, ambiguity and workflow integrity. Each area contains five focused cases. These are synthetic probes. Review scope and coverage along with the pass rate.

API request counts include one connection check and two turns for each memory case. Tool calls require an instrumented test fixture. Missing evidence stays unscored. The example uses simulated data and contacts no external agent.

[Connect a test agent](https://xmohamedtariq.github.io/AgentCrashLab/#test) via JSON API, Chat Completions or a read-only MCP tool. No endpoint? Copy prompts into your agent and paste its replies. Compare six recovery decisions or write a custom text assertion. For real worker restarts, select **Python worker** and run your trusted recovery function locally against the synthetic provider.

Review expected and observed results, unscored requests and latency. Share an editable, redacted link or download JSON or a PDF. Use test-only access with real actions disabled. [Connection guide and limits](docs/test-agent.md).

## Quick start

**Try the [$42 crash in your browser](https://xmohamedtariq.github.io/AgentCrashLab/#playground?scenario=payment&cut=after_commit&policy=naive).** Run it once, then switch to [guarded recovery](https://xmohamedtariq.github.io/AgentCrashLab/#playground?scenario=payment&cut=after_commit&policy=guarded). Both policies say the payment succeeded. Check the receipts to see how many times it happened.

[![Live playground showing the two charges in the payment simulation](assets/playground.webp)](https://xmohamedtariq.github.io/AgentCrashLab/#playground)

The browser simulates 60 cases across four policies. [CI](.github/workflows/ci.yml) checks the JavaScript traces against the Python workers. The CLI demo below focuses on the 30 cases for the naive and guarded policies.

**Explore offline.** Download the HTML report from [Releases](https://github.com/xmohamedtariq/AgentCrashLab/releases) and open it locally. The filters and trace viewer work offline.

Run from source on macOS, Linux or Windows. On Windows you can replace `python` with `py`.

```sh
git clone https://github.com/xmohamedtariq/AgentCrashLab.git
cd AgentCrashLab
python -m agentcrashlab demo
```

Open **`reports/demo/report.html`** in your browser. Select the first two payment rows to compare how each worker recovered. All provider operations are local simulations. The bundled demo makes no payments, sends no messages and needs no network after download.

To install the CLI in your current Python environment, run `python -m pip install .` from the repository root.

```sh
agentcrashlab test --scenario payment --cut after_commit
agentcrashlab test --scenario order --policy naive
```

The second command intentionally exits with code 1. The changed key gives the agent a new receipt for an order it has already placed.

## Two workers, one order

[Replay T4](https://xmohamedtariq.github.io/AgentCrashLab/#races?case=T4&strategy=both&lease=2). A worker pauses after checking its lease. The replacement sees an empty lookup. The first worker then commits just before the replacement sends its request. Both writes succeed even with fencing and a pre-send recheck. Switch to **Unique** to see the provider return the first receipt.

| Orders committed | Lease | Fence | Recheck | Both | Unique |
| --- | ---: | ---: | ---: | ---: | ---: |
| T1 | 2 | 1 | 1 | 1 | 1 |
| T2 | 2 | 2 | 1 | 1 | 1 |
| T3 | 2 | 1 | 2 | 1 | 1 |
| T4 | 2 | 2 | 2 | 2 | 1 |

```sh
python -m agentcrashlab races --lease 2 4 8 --controls
python -m agentcrashlab races --strategy unique --check --out reports/unique
```

Open **reports/races/report.html** for the comparison. The CLI coordinates two Python processes and checks an independent provider ledger. The site replays 164 recorded trials, including a paired T4 crash where the same ownership warning occurs with just one order. [Schedules, strategies, caveats and credits](docs/races.md).

## Same crash, two outcomes

In the payment fixture, the first tool call commits **$42**. The worker exits before receiving receipt `R-001`. Both policies report success after restarting.

| Recovery policy | Calls | Charges | Returned receipt | Verdict |
| --- | ---: | ---: | --- | --- |
| Retry with a fresh key | 2 | 2 | R-002 | Fail, duplicate charge |
| Replay the original key | 2 | 1 | R-001 | Pass, original result |

Across the included 15-case matrix, the naive policy passes 6 cases. The guarded policy passes 15, including 3 human handoffs. These counts describe fixed examples. They do not estimate a real agent's failure rate.

![Interactive report with policy comparison, filters and a timeline of each call, crash and decision](assets/report.png)

## Test your own recovery code

Put a synchronous function in `my_policy.py` in the working directory. The lab invokes it in the replacement process when a persisted intent lacks a final checkpoint.

```python
from agentcrashlab.lab import Recovery


def recover(ctx: Recovery):
    if ctx.spec.deduplicates:
        ctx.succeed(ctx.call())
    else:
        ctx.escalate()
```

```sh
python -m agentcrashlab test --policy my_policy:recover
```

This example fails the order cases. It hands off even when the provider can confirm the result. Try [the complete policy](examples/my_policy.py) with `--policy examples.my_policy:recover`. Use only trusted modules. They run as local Python code with your account's permissions. Keep live clients and secrets out of the test.

### Run through an SDK

Use Python 3.11+ for all three integrations. Install only the extras you use. The SDK paths invoke the same synthetic operation locally and exercise tool dispatch across a process restart. The lab owns the checkpoint and recovery policy. No model is called.

```sh
python -m pip install ".[fastmcp,langgraph,agents]"
python -m agentcrashlab test --scenario payment --cut after_commit --adapter fastmcp
python -m agentcrashlab test --scenario payment --cut after_commit --adapter langgraph
python -m agentcrashlab test --scenario payment --cut after_commit --adapter agents
```

| Adapter | Execution path |
| --- | --- |
| `python` | Direct Python function, standard library only |
| `fastmcp` | FastMCP in-memory client and server tool |
| `langgraph` | Compiled StateGraph with a local write node |
| `agents` | OpenAI Agents SDK function tool and ToolContext |

### Use it in a test suite

```python
from agentcrashlab.runner import run_case

row = run_case("order", "after_response", policy="guarded")
assert row["passed"], row["gates"]
assert row["ledger"] == [row["receipt"]]
```

`demo` compares policies and returns 0 when the experiment runs. `test` returns 0 for a pass, 1 for any failed gate and 2 on usage or worker errors. Pass `--out PATH` to choose a fresh output directory. A successful run writes `report.html`, `results.json`, `junit.xml` and `badge.svg`. Reusing a directory replaces these files.

## What the lab can prove

The original recovery matrix covers one operation, one worker crash and one restart. The scorer separates an unsupported guess from a verified outcome, even when both name the correct receipt. Escalation leaves the real-world outcome open.

The simulator cannot establish exactly-once execution in a real service. It models explicit provider contracts. It does not exercise network partitions, unconstrained scheduling, model reasoning, provider key expiry or a framework's own persistence layer. See [failure boundaries and gates](docs/scoring.md).

## Help extend the lab

Which recovery case would break your agent? [Propose a reproducible scenario](https://github.com/xmohamedtariq/AgentCrashLab/issues/new/choose) with the observable evidence and expected outcome. Start with the [contributor guide](CONTRIBUTING.md).

Created by [Mohammed Tariq](https://github.com/xmohamedtariq). The [FastMCP discussion](https://github.com/PrefectHQ/fastmcp/discussions/7515) inspired the crash window and evidence checks. Independent project under the [MIT license](LICENSE).
