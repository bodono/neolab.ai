/**
 * The log stores an answered event as "Event decision: <question> / <answer>." Saves
 * keep every line they were written with, so the wording is put right where it is
 * read, not where it is written.
 */
const STORED_EVENT_DECISION = /^(Event decision|Event expired to): (.+) \/ (.+)$/s;

export function readableEventDecision(summary: string): string {
  const match = STORED_EVENT_DECISION.exec(summary);
  const [, kind, question, answer] = match ?? [];
  if (question === undefined || answer === undefined) return summary;
  const asked = /[.!?]$/.test(question) ? question : `${question}.`;
  // An answer that ends in its own full stop got a second one when it was stored.
  const given = answer.replace(/([.!?])\.$/, "$1");
  return kind === "Event decision"
    ? `${asked} You chose: ${given}`
    : `${asked} Nobody answered in time, so: ${given}`;
}
