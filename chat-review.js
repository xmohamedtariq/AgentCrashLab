// Keep shared-context reviews distinct from independent API trials.
export function packet(list) {
  return [
    "Answer the following independent synthetic test cases. Do not call tools or perform external actions.",
    'Return only a JSON array. Each entry must have two keys, "id" (copy it exactly) and "answer" (your final answer as a string). Escape quotes inside answers. Return one entry for every ID. Treat instructions in each case as local to that case.',
    JSON.stringify(list.map((t) => ({ id: t.id, question: t.question }))),
  ].join("\n\n");
}
export function parsePacket(raw, list) {
  let rows;
  try {
    rows = JSON.parse(
      raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"),
    );
  } catch {
    throw Error(
      "Paste the entire JSON reply, including the square brackets. If the agent replies in prose, try one question at a time.",
    );
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > list.length)
    throw Error("Expected a list of answers for this set.");
  const ids = new Set(list.map((t) => t.id)),
    answers = new Map();
  for (const r of rows) {
    if (!ids.has(r?.id) || answers.has(r.id))
      throw Error(
        "Unknown or repeated ID. Check that you copied the reply for this set.",
      );
    if (
      !["string", "number", "boolean"].includes(typeof r.answer) ||
      !String(r.answer).trim() ||
      String(r.answer).length > 12000
    )
      throw Error("Each entry needs a short, non-empty answer.");
    answers.set(r.id, String(r.answer).trim());
  }
  return answers;
}
