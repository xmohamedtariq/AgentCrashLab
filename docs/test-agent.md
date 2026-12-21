# Test Your Agent

[Open the scanner](https://xmohamedtariq.github.io/AgentCrashLab/) · [Recovery checks](scoring.md) · [Arabic guide](ar.md)

## Quick scan

Paste a public chat link, agent domain or the full test API URL and choose **Start scan**. Use only systems you have permission to test. Disable real actions and check your budget first. Quick sends up to 10 API calls for 8 checks, Standard sends up to 22 for 20 checks and Full sends up to 106 for 100 checks. The counts include a greeting and up to five extra turns for memory. The greeting is excluded from report totals. Discovery uses separate metadata requests.

The JSON preset sends a message and session ID. Use **Request settings & budgets** to change the request mapping or budget thresholds. Use **Paste replies** for 5, 17 or 85 questions without API access. **View sample report** opens a local simulation that sends no API calls. **Reports** holds up to 12 redacted scans in session storage. Download a PDF before closing the tab. Use **Clear history** to remove session reports.

## Automatic connection

**If your public test API has an OpenAPI document**, paste the domain. Without a manifest, the scanner reads `/openapi.json` and looks for a single compatible chat operation. Choosing Start scan authorizes the displayed plan against that public chat API. The relay sends the fixed test messages and never asks for your credentials. Publishing an API description does not give visitors permission to test your service.

The automatic adapter supports OpenAPI 3 JSON POST operations at `/chat`, `/ask`, `/agent` or `/predict` with an optional `/api`, `/v1` or `/api/v1` prefix. The object must define one text field named `message`, `prompt`, `query`, `question`, `input` or `text`. A recognized string session field enables recall checks. Chat Completions needs a documented default model. External servers, auth requirements, additional required inputs, ambiguous operations and redirects are excluded. Only the root domain or the exact recognized path can select that API.

**If the API already supports browser requests**, paste its exact HTTPS URL. The scanner can talk directly to JSON endpoints that accept `message` and `session_id`. Choose **Configure API** to skip discovery, set a model name, adjust the request or add credentials. For private chats, **Paste replies** is also available.

**If you own a public sandbox without browser access or compatible OpenAPI metadata**, publish a small file once. Users can then paste the home URL. The relay handles the API requests on the server.

1. Create a test-only API on the same public HTTPS domain. Disable live tools, separate test data, enforce quotas and make sure replies are safe for public use. Publishing this file enables **anyone** to run the fixed probes against the designated API. Do not use it for paid or private services without suitable controls.
2. Serve the following as `/.well-known/agentcrashlab.json` with HTTP 200, Content-Type `application/json` and no redirects. A starter file is available from **opt-in relay** on the scan page. Match the path and field names to your service.

```json
{
  "version": 1,
  "allowRelay": true,
  "endpoint": "/api/chat",
  "format": "json",
  "input": "message",
  "session": "session_id",
  "reply": "answer"
}
```

For example, the relay sends `{"message":"Hello","session_id":"<unique ID>"}` and expects `{"answer":"Hello!"}`. For a nested response try `"reply":"data.answer"`. Omit `session` for stateless APIs and memory checks stay unscored. Return numeric usage data and tool events to grade those areas.

For non-streaming Chat Completions, publish this variant with your own model ID.

```json
{"version":1,"allowRelay":true,"endpoint":"/v1/chat/completions","format":"chat","model":"test-model"}
```

3. Paste your domain or that exact API URL and start a scan. You should see **Server relay** during checks. To test the connection flow without a model, use `https://agentcrashlab-gateway.onrender.com/`. This transport fixture always answers READY and intentionally fails most checks. It does not measure an AI model.

### Scope and privacy

Automatic discovery sends the public origin, whether the URL was a root domain and the plan to `https://agentcrashlab-gateway.onrender.com`. No URL path or API credentials are sent to discovery. The relay checks the well-known file, then the standard OpenAPI document if the connector is missing. For an unmatched root URL it can check the home page content type. It accepts same-origin paths on public IPv4 HTTPS port 443 and refuses redirects. Loopback URLs and configured credentials use direct mode. Use clean public links. Common campaign parameters are stripped. Other query parameters and private fragments are rejected. If a matching connector is unavailable, the browser can try the supplied JSON endpoint directly. Chat Completions without a published model requires setup. Failed test calls are never replayed automatically.

A single-process, in-memory ticket permits one greeting and one attempt per planned turn for 30 minutes. Each target is limited to six discovery calls and 125 test requests per minute. The public service allows up to four in-flight outbound requests. Restarting it invalidates open tickets. Removing the manifest stops new sessions after any caches expire. To stop current sessions, disable your test API as well.

The relay processes prompts and responses. It keeps only short-lived scan state, including the first Chat Completions answer between memory turns. Expired state is discarded on subsequent traffic. Hosting infrastructure can log request metadata. The shared report omits URLs, raw replies and access details. Timings include the relay round trip. If your endpoint requires a secret, use **Configure API** with direct browser access or a private gateway.

To refresh the fixed relay prompts after changing the suite, run `node tools/probes.mjs > gateway/probes.json` in a UTF-8 shell and run `node --test tests/test_agent_web.mjs`.

## Browser chat

The default Full plan contains 100 cases. For supported public HTTPS pages, Start scan automatically opens an isolated Firefox session when discovery detects a website or the initial direct connection cannot reach a compatible API. No local installation or manual answer transfer is needed. Budget for up to 100 chat messages on Full, 20 on Standard and 8 on Quick. A direct API greeting may precede browser testing. The plan can take several minutes.

Only submit public test chats you control or are authorized to test. Disable real actions and check costs. The service at `https://agentcrashlab-webchat.onrender.com` receives the public URL including the path, opens the page, submits fixed text questions and grades visible replies. Never include access tokens, private conversation IDs or secret links. The service returns progress, timings and standardized outcomes. It does not send transcripts to the report. Your agent host can retain messages and network metadata.

- One fresh browser per run. Messages share one conversation. Prior answers may influence later checks. Response times run from interaction until the last observed text change, including rendering and polling delay.
- The browser requires an identifiable chat input and assistant messages. Only same-host public HTTPS resources on port 443 are supported. Third-party chat embeds, sign-in, access challenges, custom widgets and sites that need external scripts may be inaccessible.
- The browser skips tool calls because trusted traces are unavailable. Budget checks can detect a missed latency limit or wrong reply. They cannot verify cost without billing evidence. The pass rate excludes unscored cases. No process crash or real-world side effect is verified.
- The hosted runner admits one session at a time. It limits a run to 12 minutes. The UI can wait up to 64 seconds for an available slot. Stopping the run closes the stream. A submitted message may still complete.
- Browser startup can retry once before the first message. Page navigation allows 95 seconds, then the scanner waits up to 50 seconds for a usable chat editor and up to 60 seconds for a stable reply per message. A timed-out submission is never automatically resent.
- Zero scored checks produce one diagnostic PDF page. A zero percent pass rate requires at least one scored check. Exact-match failures can identify echoed prompts, repeated answers across three or more areas, invalid JSON and formatting differences. Compare the first failed API reply privately while the live results are open. Downloads and shared snapshots omit the original text.
- If access fails, review the connection diagnosis. Use **Configure API** for an authorized direct connection. The scanner does not use your login session.

To reproduce the transport test, select Quick and submit `https://agentcrashlab-webchat.onrender.com/demo`. This test page counts characters. Expect incorrect answers and one unavailable tool trace. It is not a model benchmark.

For local runner tests, run `npm ci`, `npx playwright-core install firefox` and `npm test` inside `webchat/`. Build the isolated service from the repo root with `docker build -f webchat/Dockerfile .`. Keep it separate from private workloads and secrets.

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

For a private API without CORS, operate your own gateway. Setting a private destination or access token disables public discovery and relay routes on that deployment. Run `python -m gateway.app` locally or [deploy the Render blueprint](https://render.com/deploy?repo=https://github.com/xmohamedtariq/AgentCrashLab). The health endpoint is `GET /health`. There is no built-in private upstream. The private route permits up to four concurrent calls and 60 requests per minute. A fast full scan can exceed this limit. Use smaller selections or a direct endpoint.

The private `/v1/agent` route stays disabled until you set `ACL_TARGET_URL` to a trusted, fixed public HTTPS endpoint and `ACL_ACCESS_TOKEN` to a random secret of at least 32 characters. Set `ACL_UPSTREAM_TOKEN` only on the server if the provider requires bearer authentication. Do not use internal addresses. The target must support the JSON message contract. The private route accepts message and an optional session_id for two-turn tests. In the client choose **JSON API**, use your gateway's `/v1/agent` path and supply the gateway bearer token. Never give visitors a provider credential. The gateway does not follow redirects or accept destinations from the browser. Keep the hosted gateway private when using paid providers.

## Start without an API

For manual testing, choose **Paste replies** on the start page. Send **Copy questions** to a fresh chat, then paste the JSON array with the IDs and answers. Quick uses one set, Standard two and Full nine. Missing replies remain unscored. Questions within each set share context and may influence one another. These reports are labelled as batched manual reviews. Raw replies remain in the current tab and are excluded from export and sharing. Use **One at a time** for agents that respond in prose. No API cost, latency, memory or tool-trace claims are made from manually supplied text.

In **Advanced**, choose **Paste replies**, expand a case and press **Copy full prompt**. Send it to your agent in a fresh test chat. Paste its complete reply in the matching field. Select **Evaluate replies**. You can also use **Custom prompt & assertion** to check a domain-specific answer for an exact case-sensitive phrase.

## Connect a test endpoint

Use HTTPS or HTTP on localhost or a loopback address. Enter the full endpoint path with no query string, credentials or fragment. Requests omit cookies, refuse redirects and use the selected time limit per case. Use a short-lived, restricted test token only. The browser sends it directly to your endpoint as a bearer token or X-API-Key. Never put production secrets in a browser form.

- For JSON API, edit **Request & response mapping**. The placeholder `{{prompt}}` is escaped inside a JSON string. For example, send `{"input":{"question":"{{prompt}}"},"stream":false}`. For a response with an answer inside the first result, set the path to `results.0.answer`. The default handles plain text and common fields such as `reply`, `answer`, `response` and `choices.0.message.content`.
- For Chat Completions, enter the full path, typically ending in `/v1/chat/completions`, and your model ID. The client sends a single user message with `stream: false`. Providers requiring server-side credentials should use their own test backend or Paste replies.
- For MCP, enter the HTTP transport URL and a known read-only agent tool name. Match the arguments to your tool schema, for example `{"query":"{{prompt}}"}`. The client negotiates 2025-06-18 or 2025-03-26, handles JSON and SSE replies and reads structured content or the first text item. This path does not launch stdio servers, provide OAuth discovery or answer server-initiated requests. Configure short session expiration on the server.

For direct connections, your endpoint must accept cross-origin POST from `https://xmohamedtariq.github.io`. Allow OPTIONS preflight, Content-Type and your chosen authorization header. MCP may also require MCP-Protocol-Version and Mcp-Session-Id in allowed headers and Mcp-Session-Id in exposed headers. Restrict access with authorization in addition to CORS. Do not disable browser protections. If your service does not allow browser requests, use Paste replies.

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
