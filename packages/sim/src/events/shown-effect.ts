import type { EventEffectDefinition } from "@neolab/content-schema";

import type { GameState } from "../model/state.ts";
import {
  alignmentScienceControlEffect,
  evaluationQualityRecordEffect,
} from "../safety/effective-safety.ts";

/**
 * Most flags are notes the rules keep for themselves. These few change something that
 * the player would notice, so a window that lists what an answer changes says so.
 */
const SHOWN_FLAGS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "pact:answer": {
    "rivals-behave": "Every rival slows down until the pact ends",
    "keep-it-now": "Your lab slows down too, until the pact ends",
    leave: "The pact ends, and every lab goes back to full speed",
  },
};

/** What setting this flag does, in the player's words, if it is anything to them. */
export function shownFlagLine(
  effect: Readonly<EventEffectDefinition>,
): string | undefined {
  return effect.kind === "set-flag"
    ? SHOWN_FLAGS[effect.flag]?.[String(effect.value)]
    : undefined;
}

/** Whether a list of what an answer changes should have a line for this. */
export function isShownEffect(effect: Readonly<EventEffectDefinition>): boolean {
  return effect.kind !== "set-flag" || shownFlagLine(effect) !== undefined;
}

/**
 * Options are authored against the lab's own evaluation record, which can be full,
 * and its alignment science, which no screen shows. The player is shown the change
 * in the number they can see. The state is the one from before the effect lands.
 */
export function shownEventEffect(
  state: Readonly<GameState>,
  effect: Readonly<EventEffectDefinition>,
): EventEffectDefinition {
  const copy = structuredClone(effect);
  const lab = state.labs[state.run.playerLabId];
  if (copy.kind !== "add-rating" || lab === undefined) return copy;
  switch (copy.rating) {
    case "evalQuality":
      return { ...copy, amount: evaluationQualityRecordEffect(state, copy.amount) };
    case "alignmentScience":
      return {
        ...copy,
        rating: "practicalControlStrength",
        amount: alignmentScienceControlEffect(lab, copy.amount),
      };
    default:
      return copy;
  }
}
