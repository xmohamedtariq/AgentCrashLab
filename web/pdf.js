// Small offline PDF writer. Text and charts are vector objects. Only the
// user-supplied display name may need browser font shaping.
import {
  breakdown,
  insights,
  stats,
  definition,
  passed,
  sanitize,
  modes,
} from "./checks.js?v=scanfix2";
import { usageSummary } from "./quality.js?v=scanfix2";
const ink = "111b32",
  gray = "4c5d75",
  white = "ffffff",
  blue = "345be0",
  pale = "eef3fc";
const unit = (n) => Number(n.toFixed(3));
const rgb = (hex) =>
  hex
    .match(/../g)
    .map((x) => unit(parseInt(x, 16) / 255))
    .join(" ");
const ascii = (v) =>
  String(v)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/≤/g, "<=")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·–—]/g, "-")
    .replace(/[^ -~]/g, " ");
const escape = (v) => ascii(v).replace(/[()\\]/g, (x) => "\\" + x);
const time = (n) =>
  n == null ? "Not timed" : n < 1000 ? n + " ms" : (n / 1000).toFixed(2) + " s";
const money = (n) => (n == null ? "Not reported" : "$" + n);
const width = 595,
  height = 842;
export function makePDF(source, outcome, scope, shared = false) {
  const report = sanitize(source),
    { rows, mode, label } = report,
    s = stats(rows),
    u = usageSummary(rows);
  const dated =
    new Date(report.time).toISOString().slice(0, 19).replace("T", " ") + " UTC";
  const name = label || modes[mode],
    scored = s.passed + s.failed;
  const pages = [];
  let ops = "",
    image = null;
  const measure = document.createElement("canvas").getContext("2d");
  function rect(x, y, w, h, col) {
    ops +=
      rgb(col) +
      " rg " +
      [x, unit(height - y - h), unit(w), unit(h)].join(" ") +
      " re f\n";
  }
  function text(v, x, y, size = 10, col = ink, bold = false, max = 520) {
    measure.font = (bold ? "bold " : "") + size + "px Arial, sans-serif";
    const fit = Math.min(1, max / (measure.measureText(ascii(v)).width || 1));
    ops +=
      "BT /" +
      (bold ? "B" : "R") +
      " " +
      size +
      " Tf " +
      rgb(col) +
      " rg " +
      unit(fit) +
      " 0 0 1 " +
      x +
      " " +
      unit(height - y) +
      " Tm (" +
      escape(v) +
      ") Tj ET\n";
  }
  function title() {
    if (/^[ -~]+$/.test(name)) return text(name, 36, 109, 24, white, true, 505);
    const canvas = document.createElement("canvas");
    canvas.width = 1524;
    canvas.height = 120;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#" + ink;
    ctx.fillRect(0, 0, 1524, 120);
    ctx.fillStyle = "white";
    ctx.font = "600 74px Geist, Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(name, 0, 87, 1500);
    image = atob(canvas.toDataURL("image/jpeg", 0.96).split(",")[1]);
    ops += "q 508 0 0 40 36 722 cm /Name Do Q\n";
  }
  function header(first) {
    ops = "";
    rect(0, 0, width, first ? 158 : 78, ink);
    rect(0, 0, width, 4, blue);
    rect(36, 25, 22, 22, blue);
    ops +=
      "1 1 1 RG 1.6 w 1 J 1 j 39 806 m 43 806 l 46 812 l 49 800 l 52 807 l 55 806 l S\n";
    text("AgentCrashLab", 66, 41, 14, white, true);
    text(
      "AGENT EVALUATION    /    " + (first ? "SUMMARY" : "EVIDENCE"),
      378,
      40,
      9,
      "b5caff",
      true,
      180,
    );
    if (first) {
      text(
        mode === "sample"
          ? "SAMPLE REPORT   /   SIMULATED DATA"
          : shared
            ? "SHARED SNAPSHOT   /   UNVERIFIED"
            : "AGENT REPORT",
        36,
        77,
        9,
        "a9c7ff",
        true,
      );
      title();
      text(dated + "    /    " + modes[mode], 36, 136, 10, "d7e4ff");
    } else text(dated + "    /    " + modes[mode], 36, 62, 9, "d7e4ff");
  }
  function end() {
    rect(36, 796, 523, 1, "dce2ee");
    text(
      "AgentCrashLab     /     " + dated + "     /     Redacted report",
      36,
      817,
      8.5,
      gray,
    );
    text("PAGE   " + (pages.length + 1), 504, 817, 9, gray, true);
    pages.push(ops);
  }
  const status = (r) =>
    r.error
      ? ["UNSCORED", "966000"]
      : passed(r)
        ? ["PASSED", "00765d"]
        : ["FAILED", "b53224"];
  // Each record gets a bounded block and is never split over a page.
  function wrap(v, w) {
    measure.font = "10px Arial, sans-serif";
    const lines = [];
    let line = "";
    for (const word of ascii(v).split(/\s+/)) {
      const next = (line + " " + word).trim();
      if (line && measure.measureText(next).width > w) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }
  header(true);
  const notes = insights(rows);
  if (!scored) {
    text("No behavioral score", 36, 213, 24, ink, true);
    text(
      rows.length +
        " checks planned. No evidence could be graded. No pass rate was calculated.",
      36,
      242,
      11,
      gray,
    );
    rect(36, 275, 523, 375, pale);
    text("What happened", 54, 306, 15, ink, true);
    let top = 340;
    for (const note of notes.length
      ? notes
      : [
          "No gradeable responses were available. Check the connection and run again.",
        ]) {
      for (const line of wrap(note, 420)) {
        text(line, 54, top, 11, ink, false, 476);
        top += 17;
      }
      top += 12;
    }
    text("Next step", 36, 696, 14, ink, true);
    text(
      mode === "browser"
        ? "Retry the public chat or connect its test API. Sign-in is not supported by the browser."
        : "Check the connection and the evidence required for each selected test, then retry.",
      36,
      721,
      10,
      gray,
    );
    text(
      "This diagnostic excludes credentials, URLs and raw replies.",
      36,
      757,
      9,
      gray,
    );
    end();
  } else {
    text(Math.round((s.passed / scored) * 100) + "%", 36, 216, 36, blue, true);
    text("Pass rate", 36, 237, 11, gray, true);
    text(
      s.passed + " of " + scored + " scored checks passed",
      175,
      204,
      18,
      ink,
      true,
      375,
    );
    text(
      s.failed +
        " failed    /    " +
        s.unscored +
        " unscored    /    " +
        s.total +
        " planned",
      175,
      228,
      11,
      gray,
    );
    const vals = [
      ["COVERAGE", scored + " / " + s.total],
      ["P95 LATENCY", time(s.p95ms)],
      ["COST (" + u.priced + " CASES)", money(u.reportedUsd)],
      ["TOKENS (" + u.counted + " CASES)", u.reportedTokens ?? "Not reported"],
    ];
    vals.forEach(([k, v], i) => {
      const x = 36 + i * 132;
      rect(x, 259, 126, 59, pale);
      text(k, x + 9, 278, 8, gray, true, 109);
      text(v, x + 9, 302, 15, ink, true, 108);
    });
    if (rows.length > 9) {
      const areas = breakdown(rows);
      text("Results by area", 36, 348, 14, ink, true);
      ["AREA", "PASS", "FAIL", "UNSCORED", "P95"].forEach((v, i) =>
        text(v, [38, 274, 331, 389, 491][i], 369, 8, gray, true),
      );
      areas.forEach((a, i) => {
        const y = 386 + i * 15.4;
        rect(36, y - 11.5, 523, 0.6, "e0e6f1");
        text(a.title, 38, y, 9, ink, true, 217);
        text(a.passed, 274, y, 9, "00765d", true);
        text(a.failed, 331, y, 9, a.failed ? "b53224" : gray, true);
        text(a.unscored, 389, y, 9, a.unscored ? "966000" : gray, true);
        text(time(a.p95ms), 491, y, 9, gray);
      });
    } else {
      text("Results by check", 36, 354, 16, ink, true);
      const max = Math.max(1, ...rows.map((r) => r.ms || 0));
      rows.forEach((r, i) => {
        const y = 389 + i * 34;
        rect(36, y - 17, 523, 1, "e0e6f1");
        text(definition(r.id).title, 38, y, 10, ink, true, 211);
        if (r.ms != null && !["session", "skipped"].includes(r.error)) {
          rect(265, y - 6, 103, 4, pale);
          rect(265, y - 6, (103 * r.ms) / max, 4, blue);
          text(time(r.ms), 378, y, 9, gray);
        }
        const [v, color] = status(r);
        text(v, 490, y, 9, color, true);
      });
    }
    rect(36, 696, 523, 82, pale);
    text(
      notes.length ? "What affected the result" : "Scope and limitations",
      48,
      715,
      10,
      ink,
      true,
    );
    text(scope, 48, 731, 9, gray, false, 493);
    text(
      notes[0] ||
        "Only scored cases count toward the pass rate. Missing usage data is excluded from totals.",
      48,
      747,
      9,
      gray,
      false,
      493,
    );
    text(
      notes.length > 1
        ? notes.at(-1)
        : "Results apply to these cases only. No API URLs, access keys or private replies are included.",
      48,
      762,
      9,
      gray,
      false,
      493,
    );
    end();
    header(false);
    let y = 104;
    rows.forEach((r, i) => {
      if (r.error === "skipped") return;
      const t = definition(r.id),
        d = outcome(r);
      const lines = [
        ["Test", t.summary ?? t.question],
        ["Expected", d.expected],
        ["Observed", d.observed],
        ["Guidance", d.advice],
      ]
        .filter((v) => v[1])
        .map(([k, v]) => [k, wrap(v, 415)]);
      const h = 70 + lines.reduce((sum, [k, v]) => sum + v.length * 13 + 6, 0);
      if (y + h > 787) {
        end();
        header(false);
        y = 104;
      }
      const [v, color] = status(r);
      rect(36, y, 3, 17, color);
      text(
        String(i + 1).padStart(2, "0") + "   " + t.title,
        47,
        y + 13,
        13,
        ink,
        true,
        417,
      );
      text(v, 490, y + 12, 9, color, true);
      text(
        "Latency   " +
          time(["session", "skipped"].includes(r.error) ? null : r.ms) +
          "       /       Cost   " +
          money(r.usd) +
          "       /       Tokens   " +
          (r.tokens ?? "Not reported"),
        47,
        y + 31,
        9,
        gray,
      );
      let top = y + 52;
      for (const [k, parts] of lines) {
        text(k, 47, top, 9, blue, true);
        for (const str of parts) {
          text(str, 126, top, 10, ink, false, 425);
          top += 13;
        }
        top += 6;
      }
      rect(36, y + h - 12, 523, 1, "e0e6f1");
      y += h;
    });
    end();
  }
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  const stream = (data, attr = "") =>
    "<< " +
    attr +
    " /Length " +
    data.length +
    " >>\nstream\n" +
    data +
    "\nendstream";
  if (image)
    objs.push(
      stream(
        image,
        "/Type /XObject /Subtype /Image /Width 1524 /Height 120 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
      ),
    );
  const kids = pages.map((page) => {
    const id = objs.push(stream(page));
    objs.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /R 3 0 R /B 4 0 R >> " +
        (image ? "/XObject << /Name 5 0 R >>" : "") +
        " >> /Contents " +
        id +
        " 0 R >>",
    );
    return id + 1 + " 0 R";
  });
  objs[1] =
    "<< /Type /Pages /Count " +
    kids.length +
    " /Kids [" +
    kids.join(" ") +
    "] >>";
  let file = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n",
    xref = "0000000000 65535 f \n";
  objs.forEach((obj, i) => {
    xref += String(file.length).padStart(10, "0") + " 00000 n \n";
    file += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  });
  const start = file.length;
  file +=
    "xref\n0 " +
    (objs.length + 1) +
    "\n" +
    xref +
    "trailer\n<< /Size " +
    (objs.length + 1) +
    " /Root 1 0 R >>\nstartxref\n" +
    start +
    "\n%%EOF\n";
  return new Blob([Uint8Array.from(file, (ch) => ch.charCodeAt(0))], {
    type: "application/pdf",
  });
}
export function downloadPDF(report, outcome, scope, shared) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(makePDF(report, outcome, scope, shared));
  a.download =
    "AgentCrashLab-" +
    new Date(report.time).toISOString().slice(0, 10) +
    ".pdf";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
