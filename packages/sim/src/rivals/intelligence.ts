import type { LabId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";
import { effectiveSecurityPosture } from "../safety/effective-safety.ts";

/** What the player's own security and government contacts add to each other. */
const SECURITY_WEIGHT = 0.6;
const GOVERNMENT_TRUST_WEIGHT = 0.4;

/**
 * "How close are the rivals?": how well the player's lab reads each rival, 0 to 100.
 * Security staff recognise what they are looking at, and a government that trusts
 * the lab shares what it hears. It never reaches certainty: even at 100 a launch
 * estimate is still a range.
 */
export function rivalIntelligenceRatings(
  state: Readonly<GameState>,
): Readonly<Record<string, number>> {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return {};
  const rating =
    SECURITY_WEIGHT * effectiveSecurityPosture(state, lab.id) +
    GOVERNMENT_TRUST_WEIGHT * lab.politics.governmentTrust;
  return Object.fromEntries(
    (Object.keys(state.world.rivals) as LabId[]).map((labId) => [labId, rating]),
  );
}
