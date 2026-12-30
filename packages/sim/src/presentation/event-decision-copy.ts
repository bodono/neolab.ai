/**
 * The log stores an answered event as "Event decision: <question> / <answer>." Saves
 * keep every line they were written with, so the wording is put right where it is
 * read, not where it is written.
 */
const STORED_EVENT_DECISION = /^(Event decision|Event expired to): (.+) \/ (.+)$/s;
const STORED_EVENT_OPENING = "Event opened: ";

/** What ended in a full stop of its own got a second one when it was stored. */
function withoutSecondStop(text: string): string {
  return text.replace(/([.!?])\.$/, "$1");
}

export function readableEventDecision(summary: string): string {
  if (summary.startsWith(STORED_EVENT_OPENING)) return withoutSecondStop(summary);
  const match = STORED_EVENT_DECISION.exec(summary);
  const [, kind, question, answer] = match ?? [];
  if (question === undefined || answer === undefined) return summary;
  const asked = /[.!?]$/.test(question) ? question : `${question}.`;
  const given = withoutSecondStop(answer);
  return kind === "Event decision"
    ? `${asked} You chose: ${given}`
    : `${asked} Nobody answered in time, so: ${given}`;
}
