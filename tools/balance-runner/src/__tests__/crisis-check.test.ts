import { describe, expect, it } from "vitest";

import { loadCompiledContent } from "@neolab/content";
import { contentId } from "@neolab/content-schema";
import { seed128, type GameState } from "@neolab/sim";
import { createEndgamePlaytestState } from "@neolab/sim/debug";

import {
  crisisRollSeed,
  crisisTable,
  playCrisis,
  playOn,
  playToFirstCandidate,
  summariseCrises,
  summariseStart,
  type CrisisPlay,
  type CrisisSetup,
  type CrisisStart,
  type CrisisStartSummary,
} from "../crisis-check.ts";
import { EXPERT_POLICY } from "../policies.ts";
import { endgameMetrics } from "../runner.ts";

const content = loadCompiledContent();
const setup: CrisisSetup = {
  seed: seed128("00000000000000000000000000000001"),
  difficultyId: contentId("base:difficulty.standard"),
  leaderId: contentId("base:leader.thomas-hassabi"),
  mandateId: contentId("base:mandate.build-it-right"),
  opening: "classic",
};

const awaitingNomination = (state: Readonly<GameState>) =>
  state.endgame.stage === "candidate-activation";

/** A ready-made late game, played to the week its candidate waits for nomination. */
function fixtureStart(scenario: "endgame" | "endgame-false-dawn"): CrisisStart {
  const { state } = playOn(
    createEndgamePlaytestState(content, scenario),
    content,
    EXPERT_POLICY,
    Number.MAX_SAFE_INTEGER,
    awaitingNomination,
  );
  return {
    setup: { ...setup, seed: state.run.seed },
    state,
    reachedCandidate: true,
  };
}

describe("endgame check", () => {
  it("plays the same endgame twice alike, and another roll on other dice", () => {
    const start = fixtureStart("endgame");
    const before = structuredClone(start.state);
    const summary = summariseStart(start, content);
    expect(summary).toMatchObject({ reachedCandidate: true, tick: start.state.run.tick });
    expect(summary.statedChancePercent).toBeGreaterThan(0);

    const once = playCrisis(start, 0, content, EXPERT_POLICY, 60);
    expect(once.attempts.length).toBeGreaterThan(0);
    expect(once.refusedCommands).toBe(0);
    expect(once.stalled).toBe(false);
    expect(once.weeks).toBeLessThanOrEqual(60);
    expect(playCrisis(start, 0, content, EXPERT_POLICY, 60)).toEqual(once);
    expect(start.state).toEqual(before);

    const seeds = [0, 1, 2].map((roll) => crisisRollSeed(start.setup.seed, roll));
    expect(seeds[0]).toBe(start.setup.seed);
    expect(new Set(seeds).size).toBe(3);
  }, 300_000);

  it("counts a crisis that a False Dawn has already closed", () => {
    const start = fixtureStart("endgame-false-dawn");
    const { state } = playOn(
      start.state,
      content,
      EXPERT_POLICY,
      start.state.run.tick + 120,
      (current) => (current.endgameHistory.closedCrises ?? []).length > 0,
    );
    const closed = state.endgameHistory.closedCrises?.[0];
    expect(state.endgame.stage).toBe("inactive");
    expect(closed?.outcome).toBe("false-dawn");
    const metrics = endgameMetrics(state, "world-waiting", {}, content);
    expect(metrics.crisisStartedAt).toBe(closed?.crisisStartedAt);
    expect(metrics.crisisOutcomes).toEqual(["false-dawn"]);
  }, 300_000);

  it("says when a game ends before it ever has a candidate", () => {
    const start = playToFirstCandidate(setup, content, EXPERT_POLICY, 8);
    expect(start.reachedCandidate).toBe(false);
    expect(summariseStart(start, content)).toEqual({
      difficultyId: setup.difficultyId,
      seed: setup.seed,
      reachedCandidate: false,
      tick: 8,
      endingId: "max-ticks",
    });
    expect(() => playCrisis(start, 0, content, EXPERT_POLICY, 10)).toThrow(
      "never reached a candidate",
    );
  });

  it("adds each difficulty up on its own, games without a candidate included", () => {
    const start = (
      difficulty: string,
      seed: string,
      more: Partial<CrisisStartSummary>,
    ): CrisisStartSummary => ({
      difficultyId: `base:difficulty.${difficulty}`,
      seed,
      reachedCandidate: true,
      tick: 900,
      endingId: "candidate",
      ...more,
    });
    const play = (
      difficulty: string,
      result: CrisisPlay["result"],
      attempts: CrisisPlay["attempts"],
    ): CrisisPlay => ({
      difficultyId: `base:difficulty.${difficulty}`,
      seed: "1",
      roll: 0,
      result,
      endingId: "base:ending.any",
      weeks: 50,
      attempts,
      stalled: false,
      refusedCommands: 0,
    });
    const summary = summariseCrises(
      [
        start("standard", "1", {
          tick: 900,
          statedChancePercent: 40,
          rivalWeeksLeft: 20,
        }),
        start("standard", "2", { tick: 940, statedChancePercent: 60 }),
        start("unhinged-scaling", "1", {
          reachedCandidate: false,
          tick: 700,
          endingId: "base:ending.rival-ascendance",
        }),
      ],
      [
        play("standard", "won", ["open"]),
        play("standard", "won", ["false-dawn", "open"]),
        play("standard", "rival-first", ["the-caretaker", "open"]),
        play("standard", "lost-control", ["open"]),
      ],
    );
    expect(summary["standard"]).toEqual({
      games: 2,
      reachedCandidate: 2,
      medianCandidateWeek: 920,
      medianStatedChancePercent: 50,
      medianRivalWeeksLeft: 20,
      plays: 4,
      results: {
        won: 2,
        "rival-first": 1,
        "lost-control": 1,
        "other-loss": 0,
        "still-playing": 0,
      },
      wonAfterSetback: 1,
      triedAgain: 2,
      stalled: 0,
    });
    expect(summary["unhinged-scaling"]).toMatchObject({
      games: 1,
      reachedCandidate: 0,
      medianCandidateWeek: null,
      plays: 0,
    });
    expect(crisisTable(summary).split("\n")).toHaveLength(4);
    expect(crisisTable(summary)).toContain("| unhinged-scaling | 0 of 1 | - |");
  });
});
