import type { SimulationTransaction } from "../engine/transaction.ts";

type NoteSubject = "ai" | "office" | "pact" | "whistleblowing";

export function noteSourceId(about: NoteSubject): string {
  return `ambient:${about}`;
}

/** A line in the lab feed that nobody has to answer. */
export function writeNote(
  tx: SimulationTransaction,
  about: NoteSubject,
  summary: string,
): void {
  tx.update((draft) => {
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary,
      category: "ambient",
      source: { kind: "system", id: noteSourceId(about) },
    });
  });
}
