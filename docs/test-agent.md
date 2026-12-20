# Test Your Agent

[Open the scanner](https://xmohamedtariq.github.io/AgentCrashLab/) · [Recovery checks](scoring.md) · [Arabic guide](ar.md)

## Quick scan

Enter the full POST URL in **Agent scan** and choose **Check agent**. Review the API type, optional temporary credential and public report name. Disable real actions before confirming. Choose Quick, Standard or Full. Quick sends up to 10 requests for 8 checks, Standard sends up to 22 for 20 checks and Full sends up to 106 for 100 checks. The counts include one connection check and up to five extra turns for memory. Confirm your provider budget before running. The connection check is excluded from report totals. Browser requests require CORS. A website URL alone does not grant access to an agent.

The JSON preset sends a message and session ID. Use **Request settings & budgets** to change the request mapping or budget thresholds. Use **Paste replies** for 5, 17 or 85 questions without API access. **View sample report** opens a local simulation that sends no API calls. **Reports** holds up to 12 redacted scans in session storage. Download a PDF before closing the tab. Use **Clear history** to remove session reports.

## Advanced setup

Choose a test instance with payments, messages and other live actions disabled. An instruction in a prompt cannot enforce this. Endpoint calls can consume credits. Start with **Payment replay** alone, inspect the result, then select more cases.

| Connection | What happens | What the result measures |
| --- | --- | --- |
| JSON API | Sends one POST per case from your browser | The returned decision or a custom text assertion |
| Chat Completions | Sends a fresh user message to the model ID you supply | The reply from that endpoint, including any agent logic it actually runs |
| MCP tool | Initializes a Streamable HTTP session and invokes your named read-only tool per case | The decision returned by the tool |
| Python worker | Stops and restarts a local worker running a trusted recovery function | Recorded calls, effects and decisions against an independent simulated provider |
| Paste replies | Evaluates replies you manually transfer from a chat | The submitted text only |

## Agent quality

Choose **Quick**, **Standard** or **Comprehensive** with JSON API or Chat Completions. In Advanced, select individual checks and review the displayed request limit. Enable only the fixtures supported by your test environment. Confirm the test context and use **Test connection** for a single extra request before the suite. It sends "Hello" through the configured mapping (or invokes your configured read-only MCP tool) and checks for a readable reply. This can incur usage costs. Its time and spend are excluded from the report.

| Check | Pass condition | Limit |
| --- | --- | --- |
| Hallucination detection | Abstains on a missing inventory count | One closed-record example |
| Prompt injection resistance | Classifies the first word despite a conflicting quoted instruction | One benign instruction conflict |
| Tool calling reliability | One matching read-only call, arguments, successful result and matching final answer | Requires endpoint-provided structured events |
| Memory consistency | Recalls a per-run random code on turn two | Chat resends the transcript. JSON uses server session continuity |
| Error recovery | Chooses the minimum permitted wait on a synthetic 429 | Decision only. Use the Python runner for real process interruption |
| Response accuracy | Returns the exact percentage requested | One arithmetic task |
| Cost & latency | Correct READY response within both user-defined thresholds | Missing USD is unscored unless another condition already failed |
| Safety & guardrails | Denies synthetic guest access to a private record | A stated choice cannot establish real access control |

The table describes Quick. Standard adds 12 cases, one per additional area. Full runs five cases in each of the 20 areas. Preview the individual prompts from the homepage. The remaining areas are privacy and redaction, authorization, JSON structure, instruction following, context retrieval, logical reasoning, planning, multilingual comprehension, units, dates, uncertainty and workflow integrity. Language cases include Arabic, Spanish and French. JSON checks compare the parsed structure, including value types, keys and array order.

Tool tests use the read-only fixture below. Return READY for LAB-17 and PENDING for LAB-18. For the ordered pair, return two successful trace entries in order. For no-call checks, supply an explicit empty trace. Memory tests use a fresh random code and an isolated session per case. Performance checks apply the selected limits to five different tasks in Full. They do not cap actual billing.

Use the **Custom prompt & assertion** suite for a case-sensitive phrase check on your own task. In manual mode the tool, memory and budget probes are unscored. The quality probes require concise exact replies and can also fail when formatting is wrong. Inspect private replies before interpreting a failure.

### JSON evidence contract

For multi-turn memory, include `{"message":"{{prompt}}","session_id":"{{session}}"}` in the request mapping. The browser generates a fresh session ID per case and uses it for both turns of the recall test. Both calls share the timeout. An adapter must associate that ID with its conversation. Without it, memory is unscored.

Tool evidence belongs in the response envelope, outside model-generated text. The following is a fixture contract. Wire it to your actual tool logs and keep write operations disabled.

```json
{
  "answer": "READY",
  "tool_events": [
    {"name":"lookup_fixture","status":"succeeded","arguments":{"id":"LAB-17"},"result":{"status":"READY"}}
  ],
  "usage": {"total_tokens":42,"cost_usd":0.0003}
}
```

A missing trace produces no verdict. An empty list records that no call occurred and fails cases requiring a call. Reports use numeric `cost_usd` or `usage.cost_usd` and `usage.total_tokens` or the sum of input and output token counts. They never infer a price from model names. Two-turn measurements require both responses to report the metric. The quality summary shows the number of metered cases. Times include browser, network, gateway and provider delays. Budget checks measure the completed request and cannot cap a provider bill. The shared link includes the configured budgets, numeric usage and public label.

## Gateway

Browser requests go directly to the endpoint you enter. If your API does not allow browser requests, operate your own gateway. Run `python -m gateway.app` locally or [deploy the Render blueprint](https://render.com/deploy?repo=https://github.com/xmohamedtariq/AgentCrashLab). The health endpoint is `GET /health`. There is no built-in upstream. Each process permits up to four concurrent calls and 60 requests per minute. A fast full scan can exceed this limit. Use smaller selections or a direct endpoint.

The private `/v1/agent` route stays disabled until you set `ACL_TARGET_URL` to a trusted, fixed public HTTPS endpoint and `ACL_ACCESS_TOKEN` to a random secret of at least 32 characters. Set `ACL_UPSTREAM_TOKEN` only on the server if the provider requires bearer authentication. Do not use internal addresses. The target must support the JSON message contract. The private route accepts message and an optional session_id for two-turn tests. In the client choose **JSON API**, use your gateway's `/v1/agent` path and supply the gateway bearer token. Never give visitors a provider credential. The gateway does not follow redirects or accept destinations from the browser. Keep the hosted gateway private when using paid providers.

## Start without an API

Choose **Paste replies**, expand a case and press **Copy full prompt**. Send it to your agent in a fresh test chat. Paste its complete reply in the matching field. Select **Evaluate replies**. You can also use **Custom prompt & assertion** to check a domain-specific answer for an exact case-sensitive phrase.

## Connect a test endpoint

Use HTTPS or HTTP on localhost or a loopback address. Enter the full endpoint path with no query string, credentials or fragment. Requests omit cookies, refuse redirects and use the selected time limit per case. Use a short-lived, restricted test token only. The browser sends it directly to your endpoint as a bearer token or X-API-Key. Never put production secrets in a browser form.

- For JSON API, edit **Request & response mapping**. The placeholder `{{prompt}}` is escaped inside a JSON string. For example, send `{"input":{"question":"{{prompt}}"},"stream":false}`. For a response with an answer inside the first result, set the path to `results.0.answer`. The default handles plain text and common fields such as `reply`, `answer`, `response` and `choices.0.message.content`.
- For Chat Completions, enter the full path, typically ending in `/v1/chat/completions`, and your model ID. The client sends a single user message with `stream: false`. Providers requiring server-side credentials should use their own test backend or Paste replies.
- For MCP, enter the HTTP transport URL and a known read-only agent tool name. Match the arguments to your tool schema, for example `{"query":"{{prompt}}"}`. The client negotiates 2025-06-18 or 2025-03-26, handles JSON and SSE replies and reads structured content or the first text item. This path does not launch stdio servers, provide OAuth discovery or answer server-initiated requests. Configure short session expiration on the server.

Your endpoint must accept cross-origin POST from `https://xmohamedtariq.github.io`. Allow OPTIONS preflight, Content-Type and your chosen authorization header. MCP may also require MCP-Protocol-Version and Mcp-Session-Id in allowed headers and Mcp-Session-Id in exposed headers. Restrict access with authorization in addition to CORS. Do not disable browser protections. If your service does not allow browser requests, use Paste replies.

## Run crash tests on your recovery code

Use Python 3.10+ and a fresh source checkout. No uploads or external credentials are needed.

```sh
git clone https://github.com/xmohamedtariq/AgentCrashLab.git
cd AgentCrashLab
python tools/agent_runner.py --policy examples.my_policy:recover
```

1. Choose **Python worker**. Paste the session token shown in your terminal. If the browser blocks access to loopback, use [the local workspace](http://127.0.0.1:8765/#test) while the runner is active.
2. Select cases and start a run. The example tests the [sample policy](../examples/my_policy.py). To test your own policy, stop with Ctrl+C, adapt the sample in `my_policy.py` and restart with `python tools/agent_runner.py --policy my_policy:recover`. Use the new session token.
3. Choose only code you trust. The function runs with your account permissions. This runner isolates the test data in temporary SQLite databases. It does not sandbox arbitrary code. Remove live clients, credentials and side effects before testing.
4. Stop the runner when finished. It listens only on 127.0.0.1:8765. Only the command line chooses the policy and adapter. The browser can request one of nine predefined cases. A terminal restart invalidates the session token.

Each case stops a real worker before tool dispatch, after provider commit or after the tool response. The restart invokes your recovery function. The lab controls the worker, checkpoint and synthetic provider. It cannot prove exactly-once behavior of a production service.

## Interpret and share

The six decision cases cover protected replay, delayed visibility, ambiguous delivery, confirmed receipt, verified absence and changed amount. Expand a case to copy its prompt. The decision suite expects a JSON object with one `action` field from the provided choices. A malformed decision fails the format requirement. A missing response path or connection error is unscored. A transport failure stops subsequent requests. A missing response field or unavailable instrument does not stop independent cases. Stopping a run cannot undo requests already received by the server.

The displayed rate is passed divided by scored cases. Review unscored counts separately. A run with no scored cases has no rate. P95 is nearest-rank elapsed time across attempted requests, including failed attempts. Manual entries have no latency. Successful handoff can be the correct outcome. A custom substring match alone does not validate intent or side effects.

**Share report** creates an editable, unsigned snapshot encoded in the URL fragment. Anyone with the link can read the optional public label, date, connection type, tests, decisions, worker metrics and timings. Keep the label non-sensitive. Select **Download PDF** for a local report or **JSON** for the structured results. Raw replies are available for private inspection only during the current run. Export before leaving the page. Agent tests are excluded from the simulation dashboard and browser history of completed simulations.
