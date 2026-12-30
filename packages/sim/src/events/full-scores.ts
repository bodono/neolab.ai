import type { EventEffectDefinition } from "@neolab/content-schema";

import type { GameState, LabState } from "../model/state.ts";
import {
  alignmentScienceControlEffect,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";

export type RatingEffect = Extract<
  EventEffectDefinition,
  { readonly kind: "add-rating" }
>;

export const FULL_SCORE = 100;

/** Aura for each point that a full score has no room for. */
const AURA_PER_POINT = 0.5;

/** Whether one of the scores that a careful lab fills for good shows 100. */
function staysFull(
  state: Readonly<GameState>,
  lab: Readonly<LabState>,
  effect: RatingEffect,
): boolean {
  const showsFull = (level: number): boolean => Math.round(level) >= FULL_SCORE;
  switch (effect.rating) {
    case "governmentTrust":
      return showsFull(lab.politics.governmentTrust);
    case "safetyCulture":
      return showsFull(lab.safety.safetyCulture);
    case "securityPosture":
      return showsFull(effectiveSecurityPosture(state, lab.id));
    case "practicalControlStrength":
      return showsFull(effectivePracticalControlStrength(state, lab.id));
    case "alignmentScience":
      return (
        alignmentScienceControlEffect(lab, effect.amount) <= 0 ||
        showsFull(effectivePracticalControlStrength(state, lab.id))
      );
    default:
      // The test record is only full for some weeks. The rest is hidden, or nobody's gain.
      return false;
  }
}

/**
 * A gain in a score that is full already. Nobody can think better of the lab, so word
 * gets round instead, and it earns Aura. Without this, a careful lab was told that every
 * reward "adds nothing", and working with others had become a tax.
 */
export function asAuraWhenFull(
  state: Readonly<GameState>,
  effect: EventEffectDefinition,
): EventEffectDefinition {
  const lab = state.labs[state.run.playerLabId];
  if (
    lab === undefined ||
    effect.kind !== "add-rating" ||
    effect.amount <= 0 ||
    !staysFull(state, lab, effect)
  ) {
    return effect;
  }
  return {
    kind: "add-resource",
    subject: { type: "player-lab" },
    resource: "aura-spendable",
    amount: Math.ceil(effect.amount * AURA_PER_POINT),
  };
}

/** One line for all the Aura that an answer earns, however many scores were full. */
export function withAuraGainsTogether(
  effects: readonly EventEffectDefinition[],
): readonly EventEffectDefinition[] {
  const isGain = (effect: EventEffectDefinition): boolean =>
    effect.kind === "add-resource" &&
    effect.resource === "aura-spendable" &&
    effect.amount > 0;
  const amount = effects.reduce(
    (sum, effect) =>
      isGain(effect) && effect.kind === "add-resource" ? sum + effect.amount : sum,
    0,
  );
  const first = effects.findIndex(isGain);
  return effects.flatMap((effect, index) => {
    if (!isGain(effect) || effect.kind !== "add-resource") return [effect];
    return index === first ? [{ ...effect, amount }] : [];
  });
}
