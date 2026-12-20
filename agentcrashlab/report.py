"""Offline review artifacts generated from the same run as the CI result."""

import json
from pathlib import Path
from xml.etree import ElementTree as ET


def junit(run):
    summary = run["summary"]
    root = ET.Element(
        "testsuite",
        name="AgentCrashLab",
        tests=str(summary["total"]),
        failures=str(summary["total"] - summary["passed"]),
    )
    for row in run["cases"]:
        case = ET.SubElement(
            root,
            "testcase",
            classname=row["adapter"] + "." + row["policy"],
            name=row["scenario"]
            + "."
            + row["cut"]
            + (f".lease-{row['lease']}" if "lease" in row else ""),
        )
        if row["gates"]:
            ET.SubElement(case, "failure", message=", ".join(row["gates"])).text = json.dumps(row)
    return ET.tostring(root, encoding="unicode")


def badge(run):
    s = run["summary"]
    color = "#12664d" if s["total"] == s["passed"] else "#b33930"
    label = f"{s['passed']}/{s['total']} passed"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="204" height="24" role="img"
    aria-label="AgentCrashLab: {label}"><rect width="204" height="24" rx="4" fill="#20272c"/>
    <path fill="{color}" d="M113 0h87q4 0 4 4v16q0 4-4 4h-87z"/>
    <g text-anchor="middle" fill="white" font-size="12" font-family="Verdana,sans-serif">
    <text x="56" y="16">AgentCrashLab</text><text x="158" y="16">{label}</text></g></svg>"""


def save(run: dict, dest: Path):
    dest.mkdir(exist_ok=True, parents=True)
    data = json.dumps(run, indent=2, allow_nan=False)
    template = Path(__file__).with_name("report.html").read_text(encoding="utf-8")
    page = template.replace("__RUN_DATA__", data.replace("<", r"\u003c"))
    for name, content in {
        "report.html": page,
        "results.json": data,
        "junit.xml": junit(run),
        "badge.svg": badge(run),
    }.items():
        (dest / name).write_text(content + "\n", encoding="utf-8")
