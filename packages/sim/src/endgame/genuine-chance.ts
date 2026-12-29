import { safetyPracticeProfile } from "../evaluations/safety-practice.ts";
import type { ModelLineageId } from "../model/ids.ts";
import type {
  CrisisCapabilityProofHistoryEntryState,
  GameState,
  LineageSIRecord,
} from "../model/state.ts";
import { effectiveEvaluationQuality } from "../safety/effective-safety.ts";
import { publicLineagePrior } from "./candidate-lifecycle.ts";
import {
  proofChanceShift,
  type CapabilityChallengeId,
  type CapabilityProofResultId,
  type CapabilityVerifierId,
} from "./capability-proof.ts";

/**
 * "Is it real?": the chance that a candidate is genuinely superintelligent, as a
 * range. It starts from the public chance at the first crossing, moves with the
 * team's own reading and with every proof of the same lineage, and is narrower for a
 * lab with better evaluation skill. The reading can be wrong and the player knows how
 * often. Nothing else here depends on the truth.
 */
export interface GenuineChanceEstimate {
  readonly minimumPercent: number;
  readonly maximumPercent: number;
  /** "12–34%" */
  readonly label: string;
  /** Proofs of this lineage that moved the estimate. */
  readonly proofCount: number;
  /**
   * What the lab's own team makes of it, and how often such a team is right. It is
   * already part of the range. A lab that hardly tested its models is told so.
   */
  readonly teamReading?: string;
}

/** The range never reaches 0 or 100%, however many proofs agree. */
const LOWEST_CHANCE = 0.03;
const HIGHEST_CHANCE = 0.97;
/** Half of the narrowest range the player is ever shown. */
const NARROWEST_HALF_RANGE = 0.05;
/** Half-width in log-odds, before and after evaluation skill and proofs. */
const UNSKILLED_HALF_WIDTH = 1.5;
const SKILL_NARROWING = 0.013;
const PROOF_NARROWING = 0.85;
const NARROWEST_HALF_WIDTH = 0.35;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function logOdds(chance: number): number {
  return Math.log(chance / (1 - chance));
}

function chanceFrom(odds: number): number {
  return 1 / (1 + Math.exp(-odds));
}

/** Every proof of this lineage, oldest first, across closed and live crises. */
export function lineageProofs(
  state: Readonly<GameState>,
  lineageId: ModelLineageId,
): readonly CrisisCapabilityProofHistoryEntryState[] {
  const closed = (state.endgameHistory.closedCrises ?? []).flatMap(
    (crisis) => crisis.capabilityProofHistory,
  );
  const live =
    "capabilityProofHistory" in state.endgame ? state.endgame.capabilityProofHistory : [];
  const proofs = new Map<string, CrisisCapabilityProofHistoryEntryState>();
  for (const proof of [...closed, ...live]) {
    if (state.models[proof.modelId]?.lineageId !== lineageId) continue;
    // The same test of the same weights in a later crisis repeats the same draw, so
    // it is one piece of evidence and not two. A reviewed run read that draw better.
    if (proofs.get(proof.historyId)?.internallyReviewed === true) continue;
    proofs.set(proof.historyId, proof);
  }
  return [...proofs.values()];
}

function shiftOf(
  state: Readonly<GameState>,
  proof: Readonly<CrisisCapabilityProofHistoryEntryState>,
): number {
  if (proof.chanceShift !== undefined) return proof.chanceShift;
  const model = state.models[proof.modelId];
  // Saves from before the shift was recorded work it out from today's skill.
  return model === undefined
    ? 0
    : proofChanceShift(state, model, {
        challengeId: proof.challengeId as CapabilityChallengeId,
        verifierId: proof.verifierId as CapabilityVerifierId | undefined,
        attemptIndex: proof.attemptIndex,
        resultId: proof.resultId as CapabilityProofResultId,
        internallyReviewed: proof.internallyReviewed,
      });
}

/** How far the team's own reading moves the chance, by how often such a team is right. */
function readingShift(lineage: Readonly<LineageSIRecord>): number {
  const { teamReading } = lineage;
  if (teamReading === undefined) return 0;
  return (teamReading.saysGenuine ? 1 : -1) * logOdds(teamReading.accuracy);
}

function teamReadingText(
  state: Readonly<GameState>,
  lineage: Readonly<LineageSIRecord>,
  proofCount: number,
): string | undefined {
  const { teamReading } = lineage;
  if (teamReading !== undefined) {
    const view = teamReading.saysGenuine ? "it is real" : "it isn't real";
    if (proofCount > 0) {
      // The proofs weigh more than the team, and may well have said the opposite.
      return `Before any proof, your team thought ${teamReading.saysGenuine ? "it was real" : "it wasn't real"}. A team with your testing record is right ${String(Math.round(teamReading.accuracy * 100))}% of the time.`;
    }
    // A hopeful team beside a chance of a third reads like a contradiction, and isn't.
    const hopeful =
      teamReading.saysGenuine && genuineChanceMiddle(state, lineage.lineageId, []) < 0.5
        ? " Most models this strong aren't real, so the chance stays under half."
        : "";
    return `${
      teamReading.changedMind === true
        ? `Your team looked again and changed its mind: it now thinks ${view}.`
        : `Your team thinks ${view}.`
    } A team with your testing record is right ${String(Math.round(teamReading.accuracy * 100))}% of the time.${hopeful}`;
  }
  const ownerLabId = state.models[lineage.firstQualifyingModelId]?.ownerLabId;
  const practice = safetyPracticeProfile(
    ownerLabId === undefined ? 0 : (state.labs[ownerLabId]?.safety.practiceXp ?? 0),
  );
  // A line that qualified before the lab had this skill, or in an older save, has no
  // reading either, and there the reason would be wrong.
  return practice.readingAccuracy === undefined
    ? "Your team has tested too few models to have a view of its own."
    : undefined;
}

/** The middle of the estimate, for ranking candidates. Never shown on its own. */
export function genuineChanceMiddle(
  state: Readonly<GameState>,
  lineageId: ModelLineageId,
  proofs = lineageProofs(state, lineageId),
): number {
  const lineage = state.lineageSIRecords[lineageId];
  if (lineage === undefined) return 0;
  const prior = clamp(publicLineagePrior(state, lineage).probability, 0.001, 0.999);
  return chanceFrom(
    proofs.reduce(
      (odds, proof) => odds + shiftOf(state, proof),
      logOdds(prior) + readingShift(lineage),
    ),
  );
}

export function genuineChanceEstimate(
  state: Readonly<GameState>,
  lineageId: ModelLineageId,
  proofs = lineageProofs(state, lineageId),
): GenuineChanceEstimate | undefined {
  const lineage = state.lineageSIRecords[lineageId];
  if (lineage === undefined) return undefined;
  const proofCount = proofs.filter((proof) => proof.verifierId !== undefined).length;
  const ownerLabId = state.models[lineage.firstQualifyingModelId]?.ownerLabId;
  const halfWidth = Math.max(
    NARROWEST_HALF_WIDTH,
    (UNSKILLED_HALF_WIDTH -
      SKILL_NARROWING * effectiveEvaluationQuality(state, ownerLabId)) *
      PROOF_NARROWING ** proofCount,
  );
  const middle = logOdds(
    clamp(genuineChanceMiddle(state, lineageId, proofs), 0.05, 0.95),
  );
  let minimum = chanceFrom(middle - halfWidth);
  let maximum = chanceFrom(middle + halfWidth);
  if (maximum - minimum < 2 * NARROWEST_HALF_RANGE) {
    const centre = clamp(
      (minimum + maximum) / 2,
      LOWEST_CHANCE + NARROWEST_HALF_RANGE,
      HIGHEST_CHANCE - NARROWEST_HALF_RANGE,
    );
    minimum = centre - NARROWEST_HALF_RANGE;
    maximum = centre + NARROWEST_HALF_RANGE;
  }
  const teamReading = teamReadingText(state, lineage, proofCount);
  const minimumPercent = Math.round(100 * Math.max(LOWEST_CHANCE, minimum));
  const maximumPercent = Math.round(100 * Math.min(HIGHEST_CHANCE, maximum));
  return {
    minimumPercent,
    maximumPercent,
    label: `${String(minimumPercent)}–${String(maximumPercent)}%`,
    proofCount,
    ...(teamReading === undefined ? {} : { teamReading }),
  };
}

/** The estimate just before and just after one recorded proof. */
export function genuineChanceAroundProof(
  state: Readonly<GameState>,
  historyId: string,
  lineageId: ModelLineageId,
):
  | { readonly before: GenuineChanceEstimate; readonly after: GenuineChanceEstimate }
  | undefined {
  const proofs = lineageProofs(state, lineageId);
  const index = proofs.findIndex((proof) => proof.historyId === historyId);
  if (index < 0) return undefined;
  const before = genuineChanceEstimate(state, lineageId, proofs.slice(0, index));
  const after = genuineChanceEstimate(state, lineageId, proofs.slice(0, index + 1));
  return before === undefined || after === undefined ? undefined : { before, after };
}
