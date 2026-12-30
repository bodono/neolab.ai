import type { EventEffectDefinition } from "@neolab/content-schema";

import type { GameState } from "../model/state.ts";

export const INVESTOR_OFFER_TARGET = "lab.fundraising.offerCash";
export const REVENUE_TARGET = "lab.revenue.all";

/** Two years without a round, and nobody asks what the next one will bring. */
const WEEKS_SINCE_A_ROUND = 104;

/** A round is a year's money at once, so sales move by half as much. */
const SHARE_OF_SALES = 0.5;

/**
 * Whether the lab lives on what it sells. It closed no round for two years, isn't
 * looking for one, and its last month brought in more than it cost.
 */
export function livesOnItsSales(state: Readonly<GameState>): boolean {
  const labId = state.run.playerLabId;
  const lab = state.labs[labId];
  const month = lab?.finance.settlements.at(-1);
  if (
    lab === undefined ||
    month === undefined ||
    month.closingCashMillions <= month.openingCashMillions ||
    state.run.tick - (lab.finance.valuation?.lastRoundTick ?? 0) < WEEKS_SINCE_A_ROUND
  ) {
    return false;
  }
  const offered = Object.values(state.fundraising.offers).some(
    (offer) => offer.labId === labId && offer.status === "available",
  );
  const asking = Object.values(state.projects).some(
    (project) =>
      project.kind === "fundraising" &&
      project.ownerLabId === labId &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
  return !offered && !asking;
}

/** For this long the game says that investors no longer count. After that it is known. */
const WEEKS_TO_GET_USED_TO_IT = 52;

/** Whether the lab has only lately stopped needing investors. */
export function hasJustLeftInvestors(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  const weeks = state.run.tick - (lab?.finance.valuation?.lastRoundTick ?? 0);
  return weeks < WEEKS_SINCE_A_ROUND + WEEKS_TO_GET_USED_TO_IT;
}

type ModifierEffect = Extract<EventEffectDefinition, { readonly kind: "add-modifier" }>;

/** The same change of mood, felt by the customers of a lab that has no use for investors. */
export function asCustomersFeelIt(effect: ModifierEffect): ModifierEffect {
  const change = (effect.value - 1) * SHARE_OF_SALES;
  const wholePercent =
    Math.sign(change) * Math.max(1, Math.round(Math.abs(change) * 100));
  return { ...effect, target: REVENUE_TARGET, value: (100 + wholePercent) / 100 };
}
