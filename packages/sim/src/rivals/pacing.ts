import { resolveModifierValue } from "../engine/modifier-resolver.ts";
import type { LabId, ModifierId } from "../model/ids.ts";
import type { GameState, RivalCandidateCountdownState } from "../model/state.ts";
import { tick } from "../model/units.ts";
import { pactResearchPace } from "../politics/pact.ts";
import { poachedStarPace } from "../researchers/leaving.ts";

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
 * How fast one rival researches. Stars hired away from the player help. The pact slows
 * research and nothing else, for the player as for the rivals: building goes on, and a
 * launch ends the pact.
 */
export function calculateRivalResearchPace(
  state: Readonly<GameState>,
  labId: LabId,
): number {
  return (
    calculateRivalProgressMultiplier(state) *
    pactResearchPace(state, labId) *
    poachedStarPace(state, labId)
  );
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
 * Weeks until a rival's launch if nothing else happens: its own plan, and the deals and
 * events already slowing or hurrying every rival, for as long as each still lasts. The
 * player was told about those, so an estimate that left them out would stand still for
 * weeks and look broken.
 */
export function weeksUntilRivalLaunch(
  state: Readonly<GameState>,
  countdown: Readonly<
    Pick<RivalCandidateCountdownState, "completesAt" | "paceDriftWeeks" | "startedAt">
  >,
): number {
  const now = state.run.tick;
  const planned = Math.max(0, countdown.completesAt - now);
  const lastsUntil = resolveModifierValue(state, "world.rival.progress", 1, {
    onlyTemporary: true,
  }).contributions.reduce<number>(
    (latest, { modifierId }) =>
      Math.max(latest, state.modifiers[modifierId as ModifierId]?.endsAt ?? 0),
    now,
  );
  let drift = countdown.paceDriftWeeks ?? 0;
  for (let week: number = now; week < lastsUntil; week += 1) {
    // The week a countdown starts is not counted against it.
    if (week === countdown.startedAt) continue;
    drift +=
      1 - calculateRivalLaunchPace({ ...state, run: { ...state.run, tick: tick(week) } });
    if (week - now >= planned + wholeDriftWeeks(drift)) return week - now;
  }
  return Math.max(lastsUntil - now, planned + wholeDriftWeeks(drift));
}

/** Rounded first, so that ten weeks at 90% pace cost one whole week and not 0.999... */
function wholeDriftWeeks(drift: number): number {
  return Math.trunc(Math.round(drift * 1e6) / 1e6);
}

/**
 * Pace of a rival's Candidate Programme: its works and the facilities they
 * need. Difficulty scales this, not research, so every difficulty keeps the
 * same world clock (phases and hardware eras follow the world frontier) and an
 * easier game is a slower rival race rather than a longer campaign.
 */
export function calculateRivalProgrammeMultiplier(
  state: Readonly<GameState>,
  labId: LabId,
): number {
  return (
    calculateRivalProgressMultiplier(state) *
    poachedStarPace(state, labId) *
    resolveModifierValue(state, "world.rival.programmePace", 1).final
  );
}
