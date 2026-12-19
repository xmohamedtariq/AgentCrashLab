# Contributing a recovery case

Start with one observable failure. Describe what committed, which evidence the restarted worker could see, and what a safe policy should do. A minimal reproducer with synthetic data is especially helpful.

## Local checks

From a fresh virtual environment at the project root, run the following commands.

```sh
python -m pip install -e ".[dev,fastmcp,langgraph,agents]"
ruff check .
ruff format --check .
python -m unittest discover -v
python -m agentcrashlab test --policy examples.my_policy:recover
```

For a core-only change, `python -m unittest discover -v` works with the standard library. Missing optional SDKs skip their respective smoke tests.

## Change checklist

1. Add a deterministic failing example that uses no credentials or live calls.
2. Include the provider's final ledger, expected recovery evidence and expected verdict in the test.
3. Update [the contracts](docs/scoring.md) when a gate changes. Keep a control case and a failing case.
4. Keep generated output out of commits. For UI changes, regenerate the README screenshot with the built-in demo and check narrow screens.
5. Use a small pull request that describes the observed behavior and the verification commands.

For a security concern use GitHub private vulnerability reporting if available or the contact link on the maintainer's profile. Do not post credentials or private traces in an issue.

## Browser playground

Serve the static site with `python -m http.server 8000 --directory web` and open <http://localhost:8000/>. No npm install is necessary. With Node 20+ on your PATH, run `python tools/check_web.py` from the project root. This checks every browser event, receipt and verdict against the Python CLI model. If you change a provider contract, update both implementations and the dashboard copy together.

The public site serves the contents of `web/` at the root of the `gh-pages` branch. Publish only that directory after checks pass. Keep the included Geist and Lucide license files with their assets.
