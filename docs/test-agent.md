# Test Your Agent

[Open the workspace](https://xmohamedtariq.github.io/AgentCrashLab/#test) · [Recovery checks](scoring.md) · [Arabic guide](ar.md)

Choose a test instance with payments, messages and other live actions disabled. An instruction in a prompt cannot enforce this. Endpoint calls can consume credits. Start with **Payment replay** alone, inspect the result, then select more cases.

| Connection | What happens | What the result measures |
| --- | --- | --- |
| JSON API | Sends one POST per case from your browser | The returned decision or a custom text assertion |
| Chat Completions | Sends a fresh user message to the model ID you supply | The reply from that endpoint, including any agent logic it actually runs |
| MCP tool | Initializes a Streamable HTTP session and invokes your named read-only tool per case | The decision returned by the tool |
| Python worker | Stops and restarts a local worker running a trusted recovery function | Recorded calls, effects and decisions against an independent simulated provider |
| Paste replies | Evaluates replies you manually transfer from a chat | The submitted text only |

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

The six decision cases cover protected replay, delayed visibility, ambiguous delivery, confirmed receipt, verified absence and changed amount. Expand a case to copy its prompt. The decision suite expects a JSON object with one `action` field from the provided choices. A malformed decision fails the format requirement. A missing response path or connection error is unscored. A transport failure stops subsequent requests. Stopping a run cannot undo requests already received by the server.

The displayed rate is passed divided by scored cases. Review unscored counts separately. A run with no scored cases has no rate. P95 is nearest-rank elapsed time across attempted requests, including failed attempts. Manual entries have no latency. Successful handoff can be the correct outcome. A custom substring match alone does not validate intent or side effects.

**Share report** creates an editable, unsigned snapshot encoded in the URL fragment. Anyone with the link can read the optional public label, date, connection type, tests, decisions, worker metrics and timings. Keep the label non-sensitive. The JSON download and print view use the same filtered data. Select **Print / PDF** and choose Save as PDF in your browser. Raw replies are available for private inspection only during the current run. Export before leaving the page. Agent tests are excluded from the simulation dashboard and browser history of completed simulations.

