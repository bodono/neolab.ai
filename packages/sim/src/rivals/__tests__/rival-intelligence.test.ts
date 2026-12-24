import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { LabId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectRivalCandidateCountdowns } from "../candidate-countdown.ts";
import { rivalIntelligenceRatings } from "../intelligence.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function fixture() {
  const state = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const rivalLabId = Object.keys(state.world.rivals).sort()[0] as LabId | undefined;
  const lab = state.labs[state.run.playerLabId];
  const rival = rivalLabId === undefined ? undefined : state.world.rivals[rivalLabId];
  const modelId =
    rivalLabId === undefined ? undefined : state.labs[rivalLabId]?.models.currentModelId;
  if (
    rivalLabId === undefined ||
    lab === undefined ||
    rival === undefined ||
    modelId === undefined
  ) {
    throw new Error("Rival fixture missing");
  }
  /** The range shown for a launch this many weeks away, with this much luck. */
  const range = (weeks: number, noise: number, intelligence: number) => {
    rival.candidateCountdown = {
      modelId,
      startedAt: state.run.tick,
      completesAt: tick(state.run.tick + weeks),
      status: "active",
      estimateNoiseUnit: noise,
      finalYearWarningIssued: false,
    } as never;
    const view = projectRivalCandidateCountdowns(state, {
      [rivalLabId]: intelligence,
    })[0];
    if (view === undefined) throw new Error("Countdown missing");
    return view.estimateRangeWeeks;
  };
  return { state, lab, rivalLabId, range };
}

const NOISES = Array.from({ length: 41 }, (_, index) => index / 20 - 1);

describe("how close are the rivals?", () => {
  it("is sharper for a lab with better security and more government trust", () => {
    const { state, lab, rivalLabId } = fixture();
    const read = (security: number, trust: number) => {
      lab.safety.securityPosture = rating(security);
      lab.politics.governmentTrust = rating(trust);
      return rivalIntelligenceRatings(state)[rivalLabId] ?? Number.NaN;
    };
    const weak = read(10, 20);
    expect(read(60, 20)).toBeGreaterThan(weak);
    expect(read(10, 70)).toBeGreaterThan(weak);
    expect(read(100, 100)).toBeLessThanOrEqual(100);
    expect(Object.keys(rivalIntelligenceRatings(state)).sort()).toEqual(
      Object.keys(state.world.rivals).sort(),
    );
  });

  it("is right about nine times in ten, and never exact", () => {
    const { range } = fixture();
    for (const intelligence of [0, 25, 60]) {
      let outside = 0;
      let total = 0;
      for (const weeks of [3, 6, 10, 14, 20, 40]) {
        for (const noise of NOISES) {
          const [minimum, maximum] = range(weeks, noise, intelligence);
          total += 1;
          if (weeks < minimum || weeks > maximum) outside += 1;
          expect(maximum - minimum).toBeGreaterThanOrEqual(2);
        }
      }
      expect(outside / total).toBeGreaterThan(0.03);
      expect(outside / total).toBeLessThan(0.16);
    }
  });

  it("narrows with a better rating and as the launch gets close", () => {
    const { range } = fixture();
    const width = (weeks: number, intelligence: number) => {
      const [minimum, maximum] = range(weeks, 0, intelligence);
      return maximum - minimum;
    };
    expect(width(30, 80)).toBeLessThan(width(30, 40));
    expect(width(30, 40)).toBeLessThan(width(30, 0));
    expect(width(30, 25)).toBeGreaterThanOrEqual(13);
    expect(width(5, 25)).toBeLessThanOrEqual(8);
  });

  it("gives two launches with the same estimate the same range", () => {
    const { range } = fixture();
    // At a rating of 25 the largest error is 8 weeks, so these both read as 24.
    expect(range(20, 0.5, 25)).toEqual(range(28, -0.5, 25));
  });
});
