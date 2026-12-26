import { resolveModifierValue } from "../engine/modifier-resolver.ts";
import type { LabId } from "../model/ids.ts";
import type { GameState, LabState } from "../model/state.ts";

export const SAFETY_PROGRAM_OPERATIONAL_CONVERSION = 0.2;
/**
 * Effective evaluation quality deliberately needs three different kinds of
 * investment. Research supplies methods, repeated evaluations supply practice,
 * and authored lab rewards supply institutional foundations. No one pillar can
 * reach 100 alone.
 */
export const EVALUATION_QUALITY_RESEARCH_CONVERSION = 0.3;
export const EVALUATION_QUALITY_PRACTICE_MAX = 40;
export const EVALUATION_QUALITY_LAB_RECORD_MAX = 30;
/**
 * What a lab has learnt about testing goes stale. The first part of its record
 * is foundations and lasts; above that it loses a point every few weeks, so
 * there is always something to gain and, after a bad choice, something to lose.
 */
export const EVALUATION_RECORD_FOUNDATION = 20;
export const EVALUATION_RECORD_FADE_WEEKS = 10;
/**
 * What a lab learns about alignment it can put to work: practical control moves
 * by this much of any change in alignment science.
 */
export const ALIGNMENT_SCIENCE_CONTROL_CONVERSION = 0.5;
export const OPERATIONAL_DEFENCE_PRACTICAL_CONTROL_WEIGHT = 0.7;
export const OPERATIONAL_DEFENCE_SECURITY_WEIGHT = 0.3;

export interface EvaluationQualityBreakdown {
  /** Effective contribution from permanent model-evaluation practice. */
  readonly practice: number;
  /** Effective contribution from starting quality, papers, and decisions. */
  readonly labRecord: number;
  /** Effective contribution from Interpretability & Evals research. */
  readonly research: number;
  readonly uncapped: number;
  readonly effective: number;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function resolveLabId(state: Readonly<GameState>, labId?: LabId): LabId {
  return labId ?? state.run.playerLabId;
}

/**
 * What practice adds to evaluation quality. The first models a lab tests teach it the
 * most, so the gain is steep at first. In a straight line, a lab that had tested every
 * model it made measured little better than one that had never tested any.
 */
function practiceQuality(practiceXp: number): number {
  return EVALUATION_QUALITY_PRACTICE_MAX * Math.sqrt(clamp(practiceXp) / 100);
}

/** The practice that adds this much, for setting up a test position. */
export function practiceXpForQuality(quality: number): number {
  return 100 * (clamp(quality) / EVALUATION_QUALITY_PRACTICE_MAX) ** 2;
}

function safetyProgrammeLevel(
  state: Readonly<GameState>,
  labId: LabId,
  programmeId: string,
): number {
  return state.labs[labId]?.research.safetyPrograms[programmeId]?.level ?? 0;
}

/**
 * Mature safety programmes turn published methods into operational capacity.
 * These selectors are shared by ordinary incidents, autonomy and the endgame
 * so a programme level has one mechanical meaning everywhere.
 */
/**
 * Standing practical control from the lab's own facilities. Its only other
 * repeatable source was the external control review, which fired about 24
 * times a run while it was the only random event and now fires at most once,
 * so the Alignment Institute and the Secure Bunker carry what it supplied.
 */
export const PRACTICAL_CONTROL_BONUS_TARGET = "lab.safety.practicalControlBonus";

export function effectivePracticalControlStrength(
  state: Readonly<GameState>,
  labId: LabId = resolveLabId(state),
): number {
  const lab = state.labs[labId];
  const facilities = resolveModifierValue(state, PRACTICAL_CONTROL_BONUS_TARGET, 0, {
    labId,
    includeUnscoped: labId === state.run.playerLabId,
    clampMin: 0,
  }).final;
  return clamp(
    (lab?.safety.practicalControlStrength ?? 0) +
      facilities +
      safetyProgrammeLevel(state, labId, "base:safety.alignment-control") *
        SAFETY_PROGRAM_OPERATIONAL_CONVERSION,
  );
}

/**
 * Standing security posture from the lab's own facilities. Without it the
 * posture had no repeatable source -- 12 at the start plus at most 20 from
 * research -- and the security-weighted incident reviews (credential access,
 * copying, containment breach) asked for more than any lab could reach, so a
 * candidate struck by one could never be cleared for deployment.
 */
export const SECURITY_POSTURE_BONUS_TARGET = "lab.safety.securityPostureBonus";

export function effectiveSecurityPosture(
  state: Readonly<GameState>,
  labId: LabId = resolveLabId(state),
): number {
  const lab = state.labs[labId];
  const facilities = resolveModifierValue(state, SECURITY_POSTURE_BONUS_TARGET, 0, {
    labId,
    includeUnscoped: labId === state.run.playerLabId,
    clampMin: 0,
  }).final;
  return clamp(
    (lab?.safety.securityPosture ?? 0) +
      facilities +
      safetyProgrammeLevel(state, labId, "base:safety.security-containment") *
        SAFETY_PROGRAM_OPERATIONAL_CONVERSION,
  );
}

export function effectiveEvaluationQuality(
  state: Readonly<GameState>,
  labId: LabId = resolveLabId(state),
): number {
  return evaluationQualityBreakdown(state, labId).effective;
}

export function evaluationQualityBreakdown(
  state: Readonly<GameState>,
  labId: LabId = resolveLabId(state),
): EvaluationQualityBreakdown {
  const lab = state.labs[labId];
  const practice = practiceQuality(lab?.safety.practiceXp ?? 0);
  const labRecord = Math.min(
    EVALUATION_QUALITY_LAB_RECORD_MAX,
    lab?.safety.evalQuality ?? 0,
  );
  const research =
    safetyProgrammeLevel(state, labId, "base:safety.interpretability-evals") *
    EVALUATION_QUALITY_RESEARCH_CONVERSION;
  const uncapped = practice + labRecord + research;
  return {
    practice,
    labRecord,
    research,
    uncapped,
    effective: clamp(uncapped),
  };
}

/** The most of a lab's record that is kept: for the player, only what counts. */
function evaluationRecordMax(lab: Readonly<Pick<LabState, "control">>): number {
  return lab.control === "player" ? EVALUATION_QUALITY_LAB_RECORD_MAX : 100;
}

/**
 * A lab's evaluation record after a change to it. The player's never holds more
 * than counts, so a loss always costs something, even from the very top.
 */
export function evaluationRecordAfter(
  lab: Readonly<Pick<LabState, "control" | "safety">>,
  amount: number,
): number {
  const max = evaluationRecordMax(lab);
  return Math.max(0, Math.min(max, Math.min(max, lab.safety.evalQuality) + amount));
}

/** The player's record a week later: whole points, and never below the foundations. */
export function fadedEvaluationRecord(record: number, week: number): number {
  const kept = Math.min(EVALUATION_QUALITY_LAB_RECORD_MAX, record);
  return kept > EVALUATION_RECORD_FOUNDATION && week % EVALUATION_RECORD_FADE_WEEKS === 0
    ? Math.max(EVALUATION_RECORD_FOUNDATION, kept - 1)
    : kept;
}

/** How far a change to the player lab's own record moves effective evaluation quality. */
export function evaluationQualityRecordEffect(
  state: Readonly<GameState>,
  amount: number,
): number {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return 0;
  const change = evaluationRecordAfter(lab, amount) - evaluationRecordAfter(lab, 0);
  return Math.round(change * 10) / 10;
}

/** How far a change to a lab's alignment science moves its practical control. */
export function alignmentScienceControlEffect(
  lab: Readonly<Pick<LabState, "safety">>,
  amount: number,
): number {
  const science = lab.safety.alignmentScience;
  return (clamp(science + amount) - science) * ALIGNMENT_SCIENCE_CONTROL_CONVERSION;
}

/**
 * Perfect defence divides risk by this factor -- a 75% cut -- and never
 * erases it: a misaligned model at root always keeps a residual rate.
 * Shared by the incident engine and autonomy escalation so the two risk
 * systems always agree on what a point of defence is worth.
 */
export const OPERATIONAL_DEFENCE_MAX_DIVISOR = 4;

export function operationalDefenceDivisor(defence: number): number {
  return 1 + ((OPERATIONAL_DEFENCE_MAX_DIVISOR - 1) * clamp(defence)) / 100;
}

/**
 * The same 75% endpoint as the divisor, but linear in the multiplier: risk
 * x1 at zero defence falling to x0.25 at perfect defence. The incident
 * engine uses this shape because division front-loads its relief -- under a
 * divisor, a startup's first ten points of hygiene bought a quarter of the
 * total cut, which is exactly backwards for a stat that must be earned.
 */
export function operationalDefenceMultiplier(defence: number): number {
  return 1 - ((1 - 1 / OPERATIONAL_DEFENCE_MAX_DIVISOR) * clamp(defence)) / 100;
}

/**
 * Ordinary failures can be prevented by sound controls and by containment.
 * Practical controls remain the larger contribution; security is deliberately
 * secondary rather than irrelevant.
 */
export function effectiveOperationalDefence(
  state: Readonly<GameState>,
  labId: LabId = resolveLabId(state),
): number {
  return clamp(
    OPERATIONAL_DEFENCE_PRACTICAL_CONTROL_WEIGHT *
      effectivePracticalControlStrength(state, labId) +
      OPERATIONAL_DEFENCE_SECURITY_WEIGHT * effectiveSecurityPosture(state, labId),
  );
}
