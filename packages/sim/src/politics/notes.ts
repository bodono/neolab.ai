import type { SimulationTransaction } from "../engine/transaction.ts";

/** A line in the lab feed that nobody has to answer. */
export function writeNote(
  tx: SimulationTransaction,
  about: "ai" | "office" | "pact" | "whistleblowing",
  summary: string,
): void {
  tx.update((draft) => {
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary,
      category: "ambient",
      source: { kind: "system", id: `ambient:${about}` },
    });
  });
}
