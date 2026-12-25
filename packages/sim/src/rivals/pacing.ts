import { resolveModifierValue } from "../engine/modifier-resolver.ts";
import type { LabId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";
import { pactResearchPace } from "../politics/pact.ts";

/**
 * Baseline rival research, AGI-works and construction pace. Authored modifiers
 * are relative to this baseline, leaving Standard as the neutral difficulty
 * definition rather than materialising a modifier in every save.
 *
 * Was 1.08, a structural head start. Cut to 1 on 2026-10-01 to slow the race a
 * little: rivals already gain up to 3x from their off-screen organisation by
 * week 520. Over 30 seeds the rival finish moved from week 938 to 970 and the
 * first rival countdown from week 828 to 853.
 */
export const RIVAL_BASELINE_PROGRESS_MULTIPLIER = 1;

export function calculateRivalProgressMultiplier(state: Readonly<GameState>): number {
  return (
    RIVAL_BASELINE_PROGRESS_MULTIPLIER *
    resolveModifierValue(state, "world.rival.progress", 1).final
  );
}

/**
 * How fast one rival researches. The pact slows research and nothing else, for the
 * player as for the rivals: building goes on, and a launch ends the pact.
 */
export function calculateRivalResearchPace(
  state: Readonly<GameState>,
  labId: LabId,
): number {
  return calculateRivalProgressMultiplier(state) * pactResearchPace(state, labId);
}

/**
 * How fast rivals work on a launch. The length of a countdown already allows for what
 * is permanent, so only the deals and events of the moment count.
 */
export function calculateRivalLaunchPace(state: Readonly<GameState>): number {
  return resolveModifierValue(state, "world.rival.progress", 1, { onlyTemporary: true })
    .final;
}

/**
 * Pace of a rival's Candidate Programme: its works and the facilities they
 * need. Difficulty scales this, not research, so every difficulty keeps the
 * same world clock (phases and hardware eras follow the world frontier) and an
 * easier game is a slower rival race rather than a longer campaign.
 */
export function calculateRivalProgrammeMultiplier(state: Readonly<GameState>): number {
  return (
    calculateRivalProgressMultiplier(state) *
    resolveModifierValue(state, "world.rival.programmePace", 1).final
  );
}
