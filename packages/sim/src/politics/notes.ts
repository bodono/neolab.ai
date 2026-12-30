import type { SimulationTransaction } from "../engine/transaction.ts";
import type { GameState } from "../model/state.ts";

type NoteSubject = "ai" | "office" | "pact" | "warnings" | "whistleblowing";

export function noteSourceId(about: NoteSubject): string {
  return `ambient:${about}`;
}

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

/** The newest line about this, while it is at most `weeks` old. */
export function recentNote(
  state: Readonly<GameState>,
  about: NoteSubject,
  weeks: number,
): { readonly key: string; readonly text: string } | undefined {
  const source = noteSourceId(about);
  for (let index = state.decisionLog.length - 1; index >= 0; index -= 1) {
    const entry = state.decisionLog[index];
    if (entry === undefined || state.run.tick - entry.tick > weeks) return undefined;
    if (entry.source?.id === source) {
      return {
        key: `${source}:${String(entry.tick)}:${entry.summary}`,
        text: entry.summary,
      };
    }
  }
  return undefined;
}
