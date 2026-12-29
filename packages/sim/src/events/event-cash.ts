import type {
  CompiledContent,
  EventDefinition,
  EventEffectDefinition,
} from "@neolab/content-schema";

import type { GameState, LabState } from "../model/state.ts";

/**
 * Event cash is authored at opening-era prices, when a lab holds tens of
 * millions. It then follows whichever is larger: the price of GPUs, or the size of
 * the lab's own business. GPU prices alone left a $4M choice at $220M for a lab that
 * banked $17B every four weeks, so the answer that cost money was always free.
 * Events authored at their intended scale opt out with `cashScaling: fixed`.
 *
 * `cashScaling: emergency` is for alarms that can ring in any era. The authored
 * price is the most they cost: a lab that holds less pays a share of what it
 * has, so the dearest answer never takes everything and no answer is closed to
 * a lab for being poor. Cheaper answers keep their place below the dearest one.
 *
 * `cashScaling: savings` is for a lab with more than it needs. The authored price is
 * a percentage of its bank balance, so it is felt at any size.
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
  if (definition.cashScaling === "savings") {
    return Math.max(0, state.labs[state.run.playerLabId]?.finance.cash ?? 0) / 100;
  }
  return playerCashMultiplier(state, content);
}

/** An authored $1M is about this share of what a big lab sells in four weeks. */
export const AUTHORED_MILLION_SHARE_OF_REVENUE = 0.05;

/** What cash amounts written for the opening are multiplied by for the player's lab. */
export function playerCashMultiplier(
  state: Readonly<GameState>,
  content: CompiledContent,
): number {
  const market = state.labs[state.run.playerLabId]?.market;
  const revenue = market === undefined ? 0 : lastCycleRevenueMillions(market);
  return Math.max(
    eraCashMultiplier(state, content),
    revenue * AUTHORED_MILLION_SHARE_OF_REVENUE,
  );
}

/** What a lab sold in the last four weeks. */
export function lastCycleRevenueMillions(
  market: Pick<LabState["market"], "segments">,
): number {
  return Object.values(market.segments).reduce(
    (sum, segment) => sum + segment.lastCycleRevenueMillions,
    0,
  );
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
