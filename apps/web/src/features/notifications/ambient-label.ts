import type { GameView } from "@neolab/sim/public";

/** What a news line is about, by the source the engine gives it. */
const LABELS: Readonly<Record<string, string>> = {
  "ambient:ai": "AI NOTE",
  "ambient:campus": "CAMPUS WIRE",
  "ambient:customers": "CUSTOMER DESK",
  "ambient:government": "GOVERNMENT",
  "ambient:machines": "MACHINE ROOM",
  "ambient:money": "FINANCE WIRE",
  "ambient:nerves": "OVERHEARD",
  "ambient:office": "GOVERNMENT",
  "ambient:pact": "BETWEEN LABS",
  "ambient:research": "RESEARCH DESK",
  "ambient:rival": "RIVAL GOSSIP",
  "ambient:world": "BETWEEN LABS",
};

/** One set of names for the header wire and the weekly feed. */
export function ambientLabel(entry: GameView["decisionLog"][number]): string {
  if (entry.category === "reaction") return "REACTION";
  const sourceId = entry.source?.id;
  // Saves from before December 2026 name the rival in the source.
  if (sourceId?.startsWith("ambient:rival:") === true) return "RIVAL GOSSIP";
  return (sourceId === undefined ? undefined : LABELS[sourceId]) ?? "LAB CHAT";
}
