import type {
  CompiledContent,
  EventDefinition,
  EventEffectDefinition,
} from "@neolab/content-schema";

import type { GameState } from "../model/state.ts";

/**
 * Event cash is authored at opening-era prices, when a lab holds tens of
 * millions. The multiplier is the current GPU generation's price over the first
 * generation's, so a $4M choice in the Kepler era costs about $51M in the
 * Ampere era and about $1.9B in the Kolmogorov era: still a real choice once a
 * lab holds billions. Events authored at their intended scale opt out with
 * `cashScaling: fixed`.
 *
 * `cashScaling: emergency` is for alarms that can ring in any era. The authored
 * price is the most they cost: a lab that holds less pays a share of what it
 * has, so the dearest answer never takes everything and no answer is closed to
 * a lab for being poor. Cheaper answers keep their place below the dearest one.
 */
export function eventCashMultiplier(
  state: Readonly<GameState>,
  content: CompiledContent,
  definition: Pick<EventDefinition, "cashScaling" | "options">,
): number {
  if (definition.cashScaling === "fixed") return 1;
  if (definition.cashScaling === "emergency") {
    return emergencyCashMultiplier(state, definition);
  }
  return eraCashMultiplier(state, content);
}

/** The most of its cash a lab can be asked for in an emergency. */
export const EMERGENCY_CASH_SHARE = 0.75;

function emergencyCashMultiplier(
  state: Readonly<GameState>,
  definition: Pick<EventDefinition, "options">,
): number {
  const dearest = Math.max(
    0,
    ...definition.options.map((option) =>
      option.knownCosts.reduce(
        (sum, effect) =>
          effect.kind === "add-resource" && effect.resource === "cash"
            ? sum - effect.amount
            : sum,
        0,
      ),
    ),
  );
  const cash = Math.max(0, state.labs[state.run.playerLabId]?.finance.cash ?? 0);
  return dearest === 0 ? 1 : Math.min(1, (EMERGENCY_CASH_SHARE * cash) / dearest);
}

/** Current GPU generation's price over the first generation's, at least 1. */
export function eraCashMultiplier(
  state: Readonly<GameState>,
  content: CompiledContent,
): number {
  const generations = Object.values(content.gpuGenerations);
  const current = content.gpuGenerations[state.world.currentGpuGenerationId];
  const first = generations.reduce<(typeof generations)[number] | undefined>(
    (earliest, generation) =>
      earliest === undefined ||
      generation.unlockAtWorldFrontierCapability <
        earliest.unlockAtWorldFrontierCapability
        ? generation
        : earliest,
    undefined,
  );
  if (current === undefined || first === undefined) {
    throw new Error(`Unknown GPU generation ${state.world.currentGpuGenerationId}`);
  }
  return Math.max(
    1,
    current.gameCostMillionsPerThousand / first.gameCostMillionsPerThousand,
  );
}

/** Rounds to two significant figures so every scaled figure reads round. */
export function roundCash(amount: number): number {
  return Number(amount.toPrecision(2));
}

/**
 * Scales cash amounts, rounded to two significant figures so every figure reads
 * round. A price that comes to nothing is left out.
 */
export function scaleEventCash(
  effects: readonly EventEffectDefinition[],
  multiplier: number,
): EventEffectDefinition[] {
  return effects.flatMap((effect) => {
    if (
      multiplier === 1 ||
      effect.kind !== "add-resource" ||
      effect.resource !== "cash"
    ) {
      return [structuredClone(effect)];
    }
    if (multiplier === 0) return [];
    return [
      { ...structuredClone(effect), amount: roundCash(effect.amount * multiplier) },
    ];
  });
}
