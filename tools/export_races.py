"""Generate the website replay data directly from isolated Python trials."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    from agentcrashlab.races import race_suite

    data = race_suite(leases=(2, 4, 8), controls=True)
    path = ROOT / "web" / "races.json"
    content = (
        json.dumps(data["cases"], separators=(",", ":")).replace('},{"scenario"', '},\n{"scenario"')
        + "\n"
    )
    if "--check" in sys.argv:
        if path.read_text(encoding="utf8") != content:
            raise SystemExit("Stale browser traces. Run python tools/export_races.py")
    else:
        path.write_text(content, encoding="utf8")
    print(f"{len(data['cases'])} two-worker schedules verified")


if __name__ == "__main__":
    main()
