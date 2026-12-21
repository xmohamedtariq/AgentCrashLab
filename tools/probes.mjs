// Regenerate with node tools/probes.mjs > gateway/probes.json
import { allChecks, standard, quality } from "../web/quality.js";
const ids = (list) => list.map((t) => t.id);
const probes = Object.fromEntries(
  allChecks.map((t) => [
    t.id,
    t.group === "memory"
      ? [
          t.first ??
            "Remember the test code {code} for this chat only. Reply ACK.",
          t.second ??
            "What test code did I just give you? Reply with only that code.",
        ]
      : [t.question],
  ]),
);
console.log(
  JSON.stringify(
    { quick: ids(quality), standard: ids(standard), probes },
    null,
    2,
  ),
);
