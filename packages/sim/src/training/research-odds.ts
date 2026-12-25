import type { CompiledContent } from "@neolab/content-schema";

import { fleetTeraflops, totalFlopInvested } from "../compute/flops.ts";
import type { LabId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";
import {
  AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
  calculateFrontierCapability,
  genuineCandidateFloor,
  satisfiesAgiCandidateCapabilityGate,
  superintelligenceProbability,
} from "../models/capability.ts";
import {
  expectedTrainingCapability,
  forecastTrainingFrontierCapability,
} from "./training.ts";

/**
 * The run the research odds assume: half a year on half the fleet, the size of
 * the runs that first candidates really come from. The whole fleet promised far
 * better odds than labs went on to get, because the other half is serving
 * customers or training something else. The planner's default run is a prototype,
 * and a lab's best run so far is usually many times smaller than the one it
 * crosses with, so either would make the odds look far too poor.
 */
export const RESEARCH_ODDS_RUN_WEEKS = 26;
export const RESEARCH_ODDS_FLEET_SHARE = 0.5;

const TOP_RESEARCH_LEVEL = 100;

export interface ResearchCandidateOdds {
  readonly runWeeks: number;
  /**
   * Chance, in percent, that a model trained at today's research is a genuine
   * superintelligence. Absent while such a model is expected to fall short.
   */
  readonly todayPercent?: number;
  /** The same run with every capability programme at level 100. */
  readonly topResearchPercent?: number;
}

/**
 * What more capability research would do for the odds of a genuine
 * superintelligence. Undefined until a lucky run at today's research could
 * qualify, the same point at which the training planner starts to show odds.
 */
export function projectResearchCandidateOdds(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): ResearchCandidateOdds | undefined {
  const flop = totalFlopInvested(
    fleetTeraflops(state, content, labId) * RESEARCH_ODDS_FLEET_SHARE,
    RESEARCH_ODDS_RUN_WEEKS,
  );
  const luckiest = forecastTrainingFrontierCapability(
    state,
    content,
    labId,
    "normal",
    flop,
  ).high;
  if (luckiest < AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY) return undefined;
  const floor = genuineCandidateFloor(state, labId);
  const percentAt = (researchLevel?: number): number | undefined => {
    const capability = expectedTrainingCapability(
      state,
      content,
      labId,
      "normal",
      flop,
      researchLevel,
    );
    return satisfiesAgiCandidateCapabilityGate(capability)
      ? Math.round(
          superintelligenceProbability(calculateFrontierCapability(capability), floor) *
            100,
        )
      : undefined;
  };
  const todayPercent = percentAt();
  const topResearchPercent = percentAt(TOP_RESEARCH_LEVEL);
  return {
    runWeeks: RESEARCH_ODDS_RUN_WEEKS,
    ...(todayPercent === undefined ? {} : { todayPercent }),
    ...(topResearchPercent === undefined ? {} : { topResearchPercent }),
  };
}
