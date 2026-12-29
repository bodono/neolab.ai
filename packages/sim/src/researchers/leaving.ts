import type { ContentId } from "@neolab/content-schema";

import { applyEffects } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { LabId, ResearcherId } from "../model/ids.ts";
import type { GameState, ResearcherState } from "../model/state.ts";
import { programmeModifierTarget } from "./researchers.ts";

/** How long a programme needs to work out what its star used to do. */
export const HANDOVER_WEEKS = 39;
export const HANDOVER_TAG = "handover";
const HANDOVER_BASE = 0.2;
const HANDOVER_PER_YEAR = 0.1;
const HANDOVER_LARGEST = 0.5;

/** How long a star hired away makes the new lab faster, and by how much. */
export const POACHED_STAR_WEEKS = 104;
export const POACHED_STAR_PACE = 0.2;
export const POACHED_STARS_COUNTED = 2;

const LEFT_AT_FLAG = "leftAt";

export interface HandoverGap {
  readonly programmeId: ContentId;
  /** Share of the programme's output that is lost: 0.2 is a fifth. */
  readonly slowdown: number;
  readonly weeks: number;
}

/**
 * What the programme a star leads loses when they go: the longer they were here, the
 * more of it only they knew. Whoever leads it next has to work that out as well, so a
 * quick replacement does not close the gap.
 */
export function handoverGap(
  state: Readonly<GameState>,
  researcher: Readonly<ResearcherState>,
): HandoverGap | undefined {
  const { assignment, employedAt } = researcher;
  if (
    assignment?.targetId === undefined ||
    assignment.role !== "lead" ||
    (assignment.kind !== "capability-program" && assignment.kind !== "safety-program")
  ) {
    return undefined;
  }
  // A finished field has nothing left to slow down.
  const lab =
    researcher.employerLabId === undefined
      ? undefined
      : state.labs[researcher.employerLabId];
  const programme =
    lab?.research.domains[assignment.targetId] ??
    lab?.research.safetyPrograms[assignment.targetId];
  if ((programme?.level ?? 0) >= 100) return undefined;
  const years = Math.floor((state.run.tick - (employedAt ?? state.run.tick)) / 52);
  return {
    programmeId: assignment.targetId as ContentId,
    slowdown: Math.min(HANDOVER_LARGEST, HANDOVER_BASE + years * HANDOVER_PER_YEAR),
    weeks: HANDOVER_WEEKS,
  };
}

/** Call while the star still has their assignment. A second gap replaces a smaller one. */
export function openHandoverGap(
  tx: SimulationTransaction,
  labId: LabId,
  researcherId: ResearcherId,
): void {
  const state = tx.read();
  const researcher = state.researchers[researcherId];
  const gap = researcher === undefined ? undefined : handoverGap(state, researcher);
  if (gap === undefined) return;
  const target = programmeModifierTarget(gap.programmeId);
  const open = Object.values(state.modifiers).filter(
    (modifier) =>
      modifier.target === target &&
      modifier.tags.includes(HANDOVER_TAG) &&
      (modifier.endsAt ?? 0) > state.run.tick,
  );
  const value = Math.min(1 - gap.slowdown, ...open.map((modifier) => modifier.value));
  tx.update((draft) => {
    for (const { id } of open) delete draft.modifiers[id];
  });
  applyEffects(
    tx,
    [
      {
        kind: "add-modifier",
        subject: { type: "lab", labId },
        target,
        operation: "multiply",
        value,
        durationWeeks: gap.weeks,
        tags: [HANDOVER_TAG],
      },
    ],
    { kind: "researcher", id: researcherId },
  );
}

export function markLeftAt(tx: SimulationTransaction, researcherId: ResearcherId): void {
  tx.update((draft) => {
    const researcher = draft.researchers[researcherId];
    if (researcher !== undefined) researcher.flags[LEFT_AT_FLAG] = draft.run.tick;
  });
}

/** The week a star left, if they are still away. Unknown in older saves. */
export function leftAt(researcher: Readonly<ResearcherState>): number | undefined {
  const at = researcher.flags[LEFT_AT_FLAG];
  return researcher.status === "departed" && typeof at === "number" ? at : undefined;
}

/** The rival a star was hired away to, while they still work there. */
export function poachedTo(researcher: Readonly<ResearcherState>): LabId | undefined {
  return researcher.status === "departed" &&
    researcher.flags["departureReason"] === "poached"
    ? (researcher.flags["nextEmployer"] as LabId)
    : undefined;
}

export interface PoachedStar {
  readonly researcherId: ResearcherId;
  readonly definitionId: ContentId;
  readonly weeksLeft: number;
}

/** The player's former stars who still make this rival faster, latest first. */
export function poachedStars(
  state: Readonly<GameState>,
  labId: LabId,
): readonly PoachedStar[] {
  return Object.values(state.researchers)
    .flatMap((researcher) => {
      const at = leftAt(researcher);
      const weeksLeft = at === undefined ? 0 : at + POACHED_STAR_WEEKS - state.run.tick;
      return weeksLeft > 0 && poachedTo(researcher) === labId
        ? [
            {
              researcherId: researcher.id,
              definitionId: researcher.definitionId,
              weeksLeft,
            },
          ]
        : [];
    })
    .sort(
      (left, right) =>
        right.weeksLeft - left.weeksLeft ||
        (left.researcherId < right.researcherId ? -1 : 1),
    )
    .slice(0, POACHED_STARS_COUNTED);
}

/** How much faster a rival researches, and builds its AGI, for the stars it hired away. */
export function poachedStarPace(state: Readonly<GameState>, labId: LabId): number {
  return 1 + POACHED_STAR_PACE * poachedStars(state, labId).length;
}
