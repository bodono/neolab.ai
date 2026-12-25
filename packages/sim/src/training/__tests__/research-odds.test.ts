import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import {
  effectiveTeraflopsPerGpu,
  fleetTeraflops,
  totalFlopInvested,
} from "../../compute/flops.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import type { GameState } from "../../model/state.ts";
import { fraction, gpuCount, rating } from "../../model/units.ts";
import {
  genuineCandidateFloor,
  superintelligenceProbability,
} from "../../models/capability.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import {
  RESEARCH_ODDS_FLEET_SHARE,
  RESEARCH_ODDS_RUN_WEEKS,
  projectResearchCandidateOdds,
} from "../research-odds.ts";
import {
  CAPABILITY_FLOP_FLOOR,
  CAPABILITY_POINTS_PER_DECADE,
  forecastTrainingFrontierCapability,
} from "../training.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

/** A lab at one research level whose 26-week, whole-fleet run has this scale score. */
function lab(
  researchLevel: number,
  scaleScore: number,
  difficulty = "standard",
): DeepMutable<GameState> {
  const state = structuredClone(
    createNewGame(
      {
        seed: seed128("fedcba9876543210fedcba9876543210"),
        difficultyId: contentId(`base:difficulty.${difficulty}`),
        leaderId: contentId("base:leader.thomas-hassabi"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      content,
    ),
  ) as DeepMutable<GameState>;
  const player = state.labs[state.run.playerLabId];
  const generation = content.gpuGenerations[state.world.currentGpuGenerationId];
  const [lot] = player?.compute.lots ?? [];
  if (player === undefined || generation === undefined || lot === undefined) {
    throw new Error("Research odds fixture has no lab or fleet");
  }
  for (const domain of Object.values(player.research.domains)) {
    domain.level = rating(researchLevel);
  }
  const wantedFlop =
    CAPABILITY_FLOP_FLOOR * 10 ** (scaleScore / CAPABILITY_POINTS_PER_DECADE);
  const perGpu = totalFlopInvested(
    effectiveTeraflopsPerGpu(state, player.id, generation) * RESEARCH_ODDS_FLEET_SHARE,
    RESEARCH_ODDS_RUN_WEEKS,
  );
  player.compute.lots = [
    {
      ...lot,
      generationId: state.world.currentGpuGenerationId,
      physicalCount: gpuCount(Math.round(wantedFlop / perGpu)),
      availableFraction: fraction(1),
    },
  ];
  return state;
}

function odds(state: Readonly<GameState>) {
  return projectResearchCandidateOdds(state, content, state.run.playerLabId);
}

describe("research odds of a genuine superintelligence", () => {
  it("stays hidden until a lucky run at today's research could qualify", () => {
    expect(odds(lab(2, 40))).toBeUndefined();
    expect(odds(lab(60, 90))).toBeUndefined();
    expect(odds(lab(72, 90))).toBeDefined();
  });

  it("makes level 85 possible but unlikely, and every level above it count", () => {
    const at = (level: number): number => odds(lab(level, 90))?.todayPercent ?? 0;

    expect(at(85)).toBeGreaterThanOrEqual(15);
    expect(at(85)).toBeLessThanOrEqual(30);
    expect(at(90)).toBeGreaterThan(at(85));
    expect(at(95)).toBeGreaterThan(at(90));
    expect(at(100)).toBeGreaterThan(at(95));
    expect(at(100)).toBeGreaterThanOrEqual(50);
  });

  it("compares today with the same run at research 100", () => {
    const today = odds(lab(85, 90));
    const top = odds(lab(100, 90));

    expect(today?.topResearchPercent).toBe(top?.todayPercent);
    expect(top?.topResearchPercent).toBe(top?.todayPercent);
  });

  it("agrees with the training forecast for the same run", () => {
    const state = lab(88, 91);
    const labId = state.run.playerLabId;
    const expected = forecastTrainingFrontierCapability(
      state,
      content,
      labId,
      "normal",
      totalFlopInvested(
        fleetTeraflops(state, content, labId) * RESEARCH_ODDS_FLEET_SHARE,
        RESEARCH_ODDS_RUN_WEEKS,
      ),
    ).expected;

    const forecastPercent =
      superintelligenceProbability(expected, genuineCandidateFloor(state, labId)) * 100;

    // The forecast is rounded to a tenth of a point before it is turned into odds.
    expect(Math.abs((odds(state)?.todayPercent ?? 0) - forecastPercent)).toBeLessThan(2);
  });

  it("assumes half the fleet, so a lab with twice the chips sees better odds", () => {
    const half = lab(90, 90);
    const whole = lab(90, 90);
    const [lot] = whole.labs[whole.run.playerLabId]?.compute.lots ?? [];
    if (lot === undefined) throw new Error("Research odds fixture has no fleet");
    lot.physicalCount = gpuCount(lot.physicalCount * 2);

    expect(RESEARCH_ODDS_FLEET_SHARE).toBe(0.5);
    expect(odds(whole)?.todayPercent).toBeGreaterThan(odds(half)?.todayPercent ?? 100);
  });

  it("uses the difficulty's own odds", () => {
    const at = (difficulty: string): number =>
      odds(lab(85, 90, difficulty))?.todayPercent ?? 0;

    expect(at("fellowship")).toBeGreaterThan(at("standard"));
    expect(at("standard")).toBeGreaterThan(at("frontier"));
  });

  it("gives no chance today while one skill would keep the model from qualifying", () => {
    const state = lab(95, 90);
    const robotics =
      state.labs[state.run.playerLabId]?.research.domains[
        contentId("base:domain.robotics-embodiment")
      ];
    if (robotics === undefined) throw new Error("Robotics programme missing");
    robotics.level = rating(20);

    expect(odds(state)?.todayPercent).toBeUndefined();
    expect(odds(state)?.topResearchPercent).toBeGreaterThan(0);
  });

  it("says when even research 100 would not be enough", () => {
    expect(odds(lab(100, 60))).toEqual({ runWeeks: RESEARCH_ODDS_RUN_WEEKS });
  });

  it("reaches the research screen", () => {
    const view = (state: Readonly<GameState>) =>
      projectGameView(state, content, {
        viewerLabId: state.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      }).research.candidateOdds;

    expect(view(lab(2, 40))).toBeUndefined();
    expect(view(lab(85, 90))).toEqual(odds(lab(85, 90)));
  });
});
