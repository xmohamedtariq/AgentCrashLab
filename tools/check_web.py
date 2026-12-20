"""Verify the static simulation against all 60 real Python trials (requires Node 20+)."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    from agentcrashlab.runner import run_case

    result = subprocess.check_output(
        [
            "node",
            "--input-type=module",
            "-e",
            "import {matrix} from './web/engine.js';console.log(JSON.stringify(matrix()))",
        ],
        cwd=ROOT,
    )
    subprocess.run(["node", "--test", "tests/test_agent_web.mjs"], cwd=ROOT, check=True)
    rows = json.loads(result)
    assert len({(r["scenario"], r["cut"], r["policy"]) for r in rows}) == len(rows) == 60
    for row in rows:
        case = (row["scenario"], row["cut"], row["policy"])
        expected = run_case(*case)
        if row != expected:
            raise AssertionError(
                (case, {k: (v, row.get(k)) for k, v in expected.items() if row.get(k) != v})
            )
    print(f"{len(rows)} browser simulations matched Python traces and verdicts")


if __name__ == "__main__":
    main()
