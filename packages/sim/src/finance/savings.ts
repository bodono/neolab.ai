import type { CompiledContent } from "@neolab/content-schema";

import { MARKET_CYCLE_WEEKS } from "../market/market.ts";
import type { LabId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";
import { forecastFinance } from "./finance.ts";

/** Investors pay in full until the lab has this many years of costs in the bank. */
export const YEARS_OF_COSTS_INVESTORS_COVER = 3;

/**
 * How many times over the bank balance pays for the years that investors look at.
 * Above 1 the lab has more than it can sensibly spend: investors offer less, and
 * the events about spare money begin.
 */
export function savingsCover(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): number {
  const cash = Math.max(0, state.labs[labId]?.finance.cash ?? 0);
  if (cash === 0) return 0;
  const cyclesPerYear = 52 / MARKET_CYCLE_WEEKS;
  const covered =
    forecastFinance(state, content, labId).outgoingsMillionsPerCycle *
    cyclesPerYear *
    YEARS_OF_COSTS_INVESTORS_COVER;
  return cash / covered;
}
