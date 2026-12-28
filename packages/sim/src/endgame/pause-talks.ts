import type { EventOptionDefinition } from "@neolab/content-schema";

import { resolveModifierValue } from "../engine/modifier-resolver.ts";
import type { GameState } from "../model/state.ts";

/**
 * The eight weeks in which governments and rivals decide whether to join a Long
 * Pause. Three questions reach the player's desk (content/events/pause-talks.yaml).
 * Giving something away makes the pause more likely, and is missed if it fails;
 * holding back does the opposite.
 */
export const PAUSE_TALKS_TARGET = "world.longPause.support";

export const PAUSE_TALKS_WEEKS = {
  "pause-talks-inspectors": 2,
  "pause-talks-exception": 4,
  "pause-talks-first-to-stop": 6,
} as const;

export type PauseTalksDetector = keyof typeof PAUSE_TALKS_WEEKS;

/** The talks now under way, whichever road led to them. */
function openTalks(
  state: Readonly<GameState>,
): { readonly startedAt: number } | undefined {
  const { endgame } = state;
  return endgame.stage === "recovery" && endgame.moratoriumResolution === undefined
    ? endgame.moratoriumNegotiation
    : undefined;
}

/** One question at a time: each has two weeks of its own before the next is due. */
export function pauseTalksKey(
  state: Readonly<GameState>,
  detector: PauseTalksDetector,
): string | undefined {
  const talks = openTalks(state);
  if (talks === undefined) return undefined;
  const week = state.run.tick - talks.startedAt;
  const due = PAUSE_TALKS_WEEKS[detector];
  return week >= due && week < due + 2
    ? `${detector}:${String(talks.startedAt)}`
    : undefined;
}

/** What the player's answers have added to the support for a pause, or taken from it. */
export function pauseTalksSupport(state: Readonly<GameState>): number {
  return openTalks(state) === undefined
    ? 0
    : resolveModifierValue(state, PAUSE_TALKS_TARGET, 0).final;
}

/** What this answer would add, for the odds shown beside it. */
export function pauseTalksOptionSupport(
  option: EventOptionDefinition,
): number | undefined {
  const values = option.immediateEffects.flatMap((effect) =>
    effect.kind === "add-modifier" && effect.target === PAUSE_TALKS_TARGET
      ? [effect.value]
      : [],
  );
  return values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0);
}
