import type { EventEffectDefinition } from "@neolab/content-schema";

import type { GameState } from "../model/state.ts";
import {
  alignmentScienceControlEffect,
  evaluationQualityRecordEffect,
} from "../safety/effective-safety.ts";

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
