import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import {
  createEndgamePlaytestState,
  type EndgamePlaytestScenarioId,
} from "../../developer/scenarios.ts";
import { registerCompletedTrainingArtifact } from "../../endgame/candidate-lifecycle.ts";
import {
  AGI_COMPONENT_TYPES,
  agiComponentFlag,
} from "../../endgame/candidate-programme.ts";
import {
  completeCrisisProject,
  selectPressureCollision,
} from "../../endgame/crisis-stages.ts";
import {
  resolveNonterminalCaretaker,
  resolveNonterminalFalseDawn,
} from "../../endgame/nonterminal-outcome.ts";
import { chooseDeploymentMode, enterFinalReview } from "../../endgame/resolution.ts";
import {
  configureCandidateRetirement,
  transmitCandidateRetirement,
} from "../../endgame/retirement.ts";
import { calendarFromTick } from "../../model/state.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { applyEffect } from "../../engine/effect-executor.ts";
import { collectInvariantViolations } from "../../engine/invariants.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { CommandId, LabId } from "../../model/ids.ts";
import { validateGameState } from "../../model/schema.ts";
import type { GameState, RivalRaceReactionCause } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { CAPABILITY_ATTRIBUTES } from "../../models/capability.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import {
  advanceRivalCandidateCountdowns,
  rivalCandidateResolutionProbabilities,
} from "../candidate-countdown.ts";
import { weeksUntilRivalLaunch } from "../pacing.ts";
import { rivalIntelligenceRatings } from "../intelligence.ts";
import {
  describeExpectedReactions,
  describeRecentReactions,
  reactToPublicNews,
  rivalReaction,
  expectedRivalReactions,
} from "../race-reactions.ts";

import { projectGameView } from "../../selectors/game-view.ts";

const content = validateCompiledContent(rawBundle);

const viewOf = (state: Readonly<GameState>) =>
  projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: rivalIntelligenceRatings(state),
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });

const scenario = (id: EndgamePlaytestScenarioId): DeepMutable<GameState> =>
  structuredClone(createEndgamePlaytestState(content, id)) as DeepMutable<GameState>;

const rivalIds = (state: Readonly<GameState>): readonly LabId[] =>
  Object.keys(state.world.rivals).sort() as LabId[];

/** Puts rivals in the race, in order, with these weeks left. */
function racing(
  state: DeepMutable<GameState>,
  ...weeksLeft: readonly number[]
): DeepMutable<GameState> {
  const racers = rivalIds(state).slice(0, weeksLeft.length);
  for (const labId of racers) {
    const lab = state.labs[labId];
    const modelId = lab?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (lab === undefined || model === undefined) throw new Error("No rival");
    for (const attribute of CAPABILITY_ATTRIBUTES) {
      model.trueCapability[attribute] = rating(100);
    }
    for (const component of AGI_COMPONENT_TYPES) {
      lab.flags[agiComponentFlag(component)] = true;
    }
  }
  const tx = createTransaction(state);
  for (const labId of racers) {
    const modelId = tx.read().labs[labId]?.models.currentModelId;
    if (modelId === undefined) throw new Error("No rival");
    registerCompletedTrainingArtifact(tx, modelId, new RandomOracleV1(state.run.seed));
  }
  advanceRivalCandidateCountdowns(tx, new RandomOracleV1(state.run.seed));
  const raced = structuredClone(
    tx.commit({ description: "start the race" }).state,
  ) as DeepMutable<GameState>;
  for (const [index, labId] of racers.entries()) {
    const strategy = raced.world.rivals[labId];
    const countdown = strategy?.candidateCountdown;
    const weeks = weeksLeft[index];
    if (strategy === undefined || countdown === undefined || weeks === undefined) {
      throw new Error("No countdown");
    }
    strategy.personality.raceUrgency = rating(100);
    strategy.personality.safetyCommitment = rating(80);
    countdown.completesAt = tick(raced.run.tick + weeks);
    countdown.movedWeeks = weeks - countdown.modifiers.finalWeeks;
    countdown.estimateNoiseUnit = 0;
  }
  return raced;
}

function react(state: GameState, cause: RivalRaceReactionCause) {
  const tx = createTransaction(state);
  reactToPublicNews(tx, cause);
  return tx.commit({ description: `react to ${cause}` });
}

/** Every check in the simulation comes out at the same draw. */
function fixedDraw(state: Readonly<GameState>, draw: number): RandomOracleV1 {
  const oracle = new RandomOracleV1(state.run.seed);
  oracle.uniform = () => draw;
  return oracle;
}

const countdownOf = (state: Readonly<GameState>, index: number) => {
  const labId = rivalIds(state)[index];
  const countdown =
    labId === undefined ? undefined : state.world.rivals[labId]?.candidateCountdown;
  if (labId === undefined || countdown === undefined) throw new Error("No countdown");
  return { labId, ...countdown, weeksLeft: countdown.completesAt - state.run.tick };
};

describe("how rivals answer the player", () => {
  it("makes only the nearest rival hurry, and says so", () => {
    for (const cause of ["confirmed-claim", "public-trial"] as const) {
      const before = racing(scenario("endgame"), 60, 40, 80);
      const nearest = rivalIds(before)[1];
      expect(expectedRivalReactions(before, cause)).toEqual([
        { labId: nearest, kind: "hurried", limitWeeks: 8 },
      ]);
      const { state, domainEvents } = react(before, cause);
      // Urgency 100 is worth the most weeks a rival can save.
      expect(countdownOf(state, 0).weeksLeft).toBe(60);
      expect(countdownOf(state, 1)).toMatchObject({
        weeksLeft: 32,
        reactions: [{ kind: "hurried", cause, weeks: 8, at: state.run.tick }],
      });
      expect(countdownOf(state, 2).weeksLeft).toBe(80);
      expect(domainEvents).toContainEqual({
        kind: "rival-race-reaction",
        labId: nearest,
        reaction: "hurried",
        cause,
        weeks: 8,
      });
      expect(state.decisionLog.at(-1)?.summary).toContain(
        "could launch up to 8 weeks sooner",
      );
      expect(() => validateGameState(structuredClone(state))).not.toThrow();
    }
  });

  it("makes every rival with a model slow down after a failure", () => {
    for (const cause of ["withdrawal", "failed-launch"] as const) {
      const before = racing(scenario("endgame"), 60, 40);
      // Closest first, as the race bar lists them.
      expect(expectedRivalReactions(before, cause)).toEqual(
        [1, 0].map((index) => ({
          labId: rivalIds(before)[index],
          kind: "slowed",
          limitWeeks: 10,
        })),
      );
      const { state } = react(before, cause);
      // Safety commitment 80 is worth 10 weeks of extra checks.
      expect(countdownOf(state, 0).weeksLeft).toBe(70);
      expect(countdownOf(state, 1).weeksLeft).toBe(50);
      expect(rivalReaction(countdownOf(state, 1), "slowed")?.weeks).toBe(10);
    }
  });

  it("follows each rival's own character", () => {
    const weeks = (urgency: number, safety: number, cause: RivalRaceReactionCause) => {
      const state = racing(scenario("endgame"), 60);
      const personality = state.world.rivals[countdownOf(state, 0).labId]?.personality;
      if (personality === undefined) throw new Error("No rival");
      personality.raceUrgency = rating(urgency);
      personality.safetyCommitment = rating(safety);
      return Math.abs(countdownOf(react(state, cause).state, 0).weeksLeft - 60);
    };
    expect(weeks(100, 50, "public-trial")).toBeGreaterThan(weeks(70, 50, "public-trial"));
    expect(weeks(0, 50, "public-trial")).toBe(2);
    expect(weeks(50, 95, "withdrawal")).toBeGreaterThan(weeks(50, 40, "withdrawal"));
    expect(weeks(50, 0, "withdrawal")).toBe(3);
  });

  it("answers each way once, saves at most a quarter, and never this late", () => {
    const once = react(racing(scenario("endgame"), 40), "confirmed-claim").state;
    expect(expectedRivalReactions(once, "public-trial")).toEqual([]);
    expect(countdownOf(react(once, "public-trial").state, 0).weeksLeft).toBe(32);
    const both = react(once, "failed-launch").state;
    expect(countdownOf(both, 0).weeksLeft).toBe(42);
    expect(countdownOf(react(both, "withdrawal").state, 0).weeksLeft).toBe(42);

    const near = racing(scenario("endgame"), 13);
    expect(countdownOf(react(near, "public-trial").state, 0).weeksLeft).toBe(10);
    for (const cause of ["public-trial", "failed-launch"] as const) {
      const launching = racing(scenario("endgame"), 4);
      const { state, domainEvents } = react(launching, cause);
      expect(countdownOf(state, 0).weeksLeft).toBe(4);
      expect(domainEvents).toEqual([]);
    }
  });

  it("does nothing when no rival has a model", () => {
    const state = racing(scenario("endgame"));
    const { state: after, domainEvents } = react(state, "public-trial");
    expect(domainEvents).toEqual([]);
    expect(after.decisionLog).toEqual(state.decisionLog);
  });

  it("warns again about a launch that was close and then moved away", () => {
    const state = racing(scenario("endgame"), 12, 5);
    for (const index of [0, 1]) {
      const strategy = state.world.rivals[countdownOf(state, index).labId];
      if (strategy?.candidateCountdown === undefined) throw new Error("No countdown");
      strategy.candidateCountdown.finalYearWarningIssued = true;
      strategy.personality.safetyCommitment = rating(index === 0 ? 80 : 0);
    }
    const { state: after } = react(state, "withdrawal");
    expect(countdownOf(after, 0)).toMatchObject({
      weeksLeft: 22,
      finalYearWarningIssued: false,
    });
    // Still close: the warning the player has read already covers it.
    expect(countdownOf(after, 1)).toMatchObject({
      weeksLeft: 8,
      finalYearWarningIssued: true,
    });
  });

  it("makes a hurried launch fail more often, both ways", () => {
    const state = racing(scenario("endgame"), 40);
    const { labId, modelId } = countdownOf(state, 0);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("No model");
    const calm = rivalCandidateResolutionProbabilities(state, labId, model, 1);
    const hasty = rivalCandidateResolutionProbabilities(state, labId, model, 1, true);
    expect(hasty.contained).toBeGreaterThan(calm.contained);
    expect(hasty.catastrophe).toBeGreaterThan(calm.catastrophe);
    expect(hasty.ascendance).toBeLessThan(calm.ascendance);
    expect(hasty.ascendance).toBeGreaterThanOrEqual(0);
  });
});

describe("what the player reads", () => {
  const nameOf = (labId: LabId) => `Rival ${labId.slice(-1)}`;
  const after = (state: GameState, weeks: number): GameState => {
    const later = structuredClone(state) as DeepMutable<GameState>;
    later.run.tick = tick(later.run.tick + weeks);
    later.run.calendar = calendarFromTick(later.run.tick);
    return later;
  };

  it("warns about the choice, then reports what happened, for a month", () => {
    const before = racing(scenario("endgame"), 60, 40);
    expect(describeExpectedReactions(before, "public-trial", nameOf)).toBe(
      "Rival 1 will hurry: it could launch up to 8 weeks sooner, with fewer safety checks.",
    );
    expect(describeExpectedReactions(before, "confirmed-claim", nameOf)).toMatch(
      /^If they confirm it, Rival 1 will hurry/,
    );
    expect(describeExpectedReactions(before, "withdrawal", nameOf)).toBe(
      "Your rivals would slow down to check their own models: Rival 1 by about 10 weeks, Rival 0 by about 10 weeks.",
    );
    expect(describeRecentReactions(before, nameOf)).toBeUndefined();

    const hurried = react(before, "public-trial").state;
    const news =
      "Rival 1 is hurrying after you showed your model in public: it could launch up to 8 weeks sooner, with fewer safety checks.";
    expect(describeRecentReactions(hurried, nameOf)).toBe(news);
    expect(describeRecentReactions(after(hurried, 4), nameOf)).toBe(news);
    expect(describeRecentReactions(after(hurried, 5), nameOf)).toBeUndefined();
    expect(describeExpectedReactions(hurried, "confirmed-claim", nameOf)).toBeUndefined();

    // The newer news replaces the older, and names everyone it is about.
    const failed = react(after(hurried, 2), "failed-launch").state;
    expect(describeRecentReactions(failed, nameOf)).toBe(
      "Rivals are checking their own models after your launch fell short. Later launches: Rival 0 by about 10 weeks, Rival 1 by about 10 weeks.",
    );
  });

  it("never promises more haste than the weeks a rival has left allow", () => {
    for (const weeksLeft of [8, 12, 20, 30]) {
      const state = racing(scenario("endgame"), 60, weeksLeft);
      const [nearest] = expectedRivalReactions(state, "public-trial");
      const latest = viewOf(state).world.rivals.find(
        ({ labId }) => labId === nearest?.labId,
      )?.candidateCountdown?.estimateRangeWeeks[1];
      if (nearest === undefined || latest === undefined) throw new Error("No race");
      expect(nearest.limitWeeks).toBeLessThanOrEqual(Math.max(1, latest / 4));
      const before = countdownOf(state, 1).weeksLeft;
      const moved = before - countdownOf(react(state, "public-trial").state, 1).weeksLeft;
      expect(moved).toBeGreaterThan(0);
      expect(moved).toBeLessThanOrEqual(nearest.limitWeeks);
    }
  });

  it("puts the warnings and then the news in the race the player sees", () => {
    const before = racing(scenario("endgame"), 60, 40);
    expect(viewOf(before).race?.wouldReact["public-trial"]).toContain("will hurry");
    expect(viewOf(before).race?.news).toBeUndefined();
    const { race } = viewOf(react(before, "public-trial").state);
    expect(race?.news).toContain("is hurrying after you showed your model in public");
    expect(race?.wouldReact["public-trial"]).toBeUndefined();
  });

  it("never gives away a launch date the estimate keeps hidden", () => {
    // Two launches the player's estimate cannot tell apart, one of them already
    // committed and the other close enough to save fewer weeks than it would like.
    const warnings = [
      { weeks: 4, noise: 1 },
      { weeks: 14, noise: -1 },
    ].map(({ weeks, noise }) => {
      const state = racing(scenario("endgame"), weeks);
      const { labId } = countdownOf(state, 0);
      const countdown = state.world.rivals[labId]?.candidateCountdown;
      if (countdown === undefined) throw new Error("No countdown");
      countdown.estimateNoiseUnit = noise;
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("No lab");
      lab.safety.securityPosture = rating(0);
      lab.politics.governmentTrust = rating(0);
      return describeExpectedReactions(state, "public-trial", nameOf);
    });
    expect(warnings[0]).toBeDefined();
    expect(warnings[1]).toBe(warnings[0]);
  });
});

describe("what reaches the rivals", () => {
  let sequence = 0;
  function dispatch(state: Readonly<GameState>, body: object): GameState {
    sequence += 1;
    return applyCommand(state, content, {
      ...body,
      meta: {
        commandId: `command:reactions:${String(sequence)}`,
        expectedTick: state.run.tick,
        issuedBy: "player",
      },
      labId: state.run.playerLabId,
    } as unknown as GameCommand).state;
  }
  const reactions = (state: Readonly<GameState>) =>
    countdownOf(state, 0).reactions?.map(({ kind, cause }) => [kind, cause]) ?? [];

  /** Runs one more test of the claim, passed or failed, and gives back its result. */
  function tested(verifierId: string, draw: number) {
    const state = dispatch(racing(scenario("endgame-disputed-proof"), 60), {
      kind: "commit-capability-proof",
      challengeId: "generalist-gauntlet",
      verifierId,
    });
    const exam = Object.values(state.projects).find(
      ({ payload, status }) => status === "active" && payload.kind === "crisis",
    );
    if (exam === undefined) throw new Error("No test is running");
    const tx = createTransaction(state);
    tx.update((draft) => {
      const project = draft.projects[exam.id];
      if (project !== undefined) project.status = "completed";
    });
    completeCrisisProject(tx, content, exam, fixedDraw(state, draw));
    const after = tx.commit({ description: "finish the test" }).state;
    if (!("capabilityProofHistory" in after.endgame)) throw new Error("No proof");
    return {
      state: after,
      resultId: after.endgame.capabilityProofHistory.at(-1)?.resultId,
    };
  }

  it("hears of a test only when outside examiners confirm the claim", () => {
    for (const verifierId of ["independent-institutional", "blinded-internal"]) {
      const passed = tested(verifierId, 0.999);
      expect(passed.resultId).toBe("broadly-confirmed");
      expect(reactions(passed.state)).toEqual(
        verifierId === "blinded-internal" ? [] : [["hurried", "confirmed-claim"]],
      );
      const failed = tested(verifierId, 0);
      expect(failed.resultId).not.toBe("broadly-confirmed");
      expect(reactions(failed.state)).toEqual([]);
    }
  });

  /** The final review of a model the government trusts, with one rival in the race. */
  function reviewing(): GameState {
    const start = racing(scenario("endgame-route-twist"), 60);
    const lab = start.labs[start.run.playerLabId];
    if (start.endgame.stage !== "rollout" || lab === undefined) {
      throw new Error("No trial");
    }
    lab.politics.governmentTrust = rating(90);
    // Back to the final review of the same model.
    start.endgame = {
      ...start.endgame,
      stage: "pressure-collision",
      resolved: true,
    } as unknown as (typeof start)["endgame"];
    const tx = createTransaction(start);
    enterFinalReview(tx, content);
    return tx.commit({ description: "reopen the review" }).state;
  }

  it.each([
    { modeId: "guarded-public-demonstration", heard: [["hurried", "public-trial"]] },
    { modeId: "narrow-prosperity-mission", heard: [] },
    { modeId: "adaptive-monitored-rollout", heard: [] },
  ])("hears of a trial only when it is in public: $modeId", ({ modeId, heard }) => {
    const state = dispatch(reviewing(), { kind: "choose-deployment-mode", modeId });
    expect(state.endgame.stage).toBe("rollout");
    expect(reactions(state)).toEqual(heard);
  });

  it.each([
    { optionId: "accept-supervised-pilot", heard: [] },
    { optionId: "remediate-and-reapply", heard: [["hurried", "public-trial"]] },
    { optionId: "defy-restriction", heard: [["hurried", "public-trial"]] },
  ])("hears of a refused public trial once it goes ahead: $optionId", (answer) => {
    const review = reviewing();
    const tx = createTransaction(review);
    chooseDeploymentMode(
      tx,
      content,
      "guarded-public-demonstration",
      "refused-trial" as CommandId,
      fixedDraw(review, 0.999),
    );
    const refused = tx.commit({ description: "refuse the trial" }).state;
    expect(refused.endgame).toMatchObject({ authorisationCrisis: { resolved: false } });
    expect(reactions(refused)).toEqual([]);
    const { optionId, heard } = answer;
    const state = dispatch(refused, { kind: "resolve-rollout-decision", optionId });
    expect(reactions(state)).toEqual(heard);
  });

  it.each([
    { name: "False Dawn", resolve: resolveNonterminalFalseDawn },
    { name: "The Caretaker", resolve: resolveNonterminalCaretaker },
  ])("hears of a launch that ends in $name", ({ resolve }) => {
    const start = racing(scenario("endgame-route-twist"), 60, 40);
    if (start.endgame.stage !== "rollout") throw new Error("No trial");
    start.endgame.deploymentTransmittedAtWeek = start.run.tick;
    const tx = createTransaction(start);
    resolve(tx);
    const { state } = tx.commit({ description: "fall short" });
    expect(reactions(state)).toEqual([["slowed", "failed-launch"]]);
    expect(countdownOf(state, 1).reactions).toHaveLength(1);
    expect(collectInvariantViolations(state)).toEqual([]);
  });

  it("hears of a model that is withdrawn", () => {
    const start = racing(scenario("endgame-disputed-proof"), 60);
    if (start.endgame.stage !== "confirmation") throw new Error("No crisis");
    const modelId = start.endgame.candidateModelId;
    const tx = createTransaction(start);
    configureCandidateRetirement(
      tx,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    transmitCandidateRetirement(
      tx,
      content,
      modelId,
      `RETIRE ${start.models[modelId]?.displayName ?? "missing"}`,
      fixedDraw(start, 0),
    );
    const { state } = tx.commit({ description: "withdraw" });
    expect(state.endgame.stage).toBe("recovery");
    expect(reactions(state)).toEqual([["slowed", "withdrawal"]]);
  });
});

describe("a rival's pace during its countdown", () => {
  /** Plays only the rivals' weekly step, with their progress changed by this share. */
  function play(share: number, weeks: number, durationWeeks?: number) {
    const start = racing(scenario("endgame"), 60);
    const tx = createTransaction(start);
    applyEffect(
      tx,
      {
        kind: "add-modifier",
        target: "world.rival.progress",
        operation: "multiply",
        value: 1 + share,
        ...(durationWeeks === undefined ? {} : { durationWeeks }),
      } as unknown as Parameters<typeof applyEffect>[1],
      { kind: "system", id: "test" },
    );
    let state: GameState = tx.commit({ description: "change pace" }).state;
    for (let week = 0; week < weeks; week += 1) {
      const next = structuredClone(state) as DeepMutable<GameState>;
      next.run.tick = tick(next.run.tick + 1);
      next.run.calendar = calendarFromTick(next.run.tick);
      const step = createTransaction(next);
      advanceRivalCandidateCountdowns(step, new RandomOracleV1(next.run.seed));
      state = step.commit({ description: "week" }).state;
    }
    return countdownOf(state, 0).completesAt - start.run.tick;
  }

  it("moves the launch by the weeks a deal or event costs or gives", () => {
    expect(play(0, 21, 26)).toBe(60);
    expect(play(-0.1, 21, 26)).toBe(62);
    expect(play(0.1, 21, 26)).toBe(58);
    // Not enough for a whole week yet, and no more once the deal has ended.
    expect(play(-0.1, 9, 26)).toBe(60);
    expect(play(-0.1, 40, 21)).toBe(62);
    // What is permanent is already part of the plan.
    expect(play(-0.1, 21)).toBe(60);
  });

  it("puts what is known about that pace into the player's estimate", () => {
    /** The weeks the lab would be told if it could see everything, then what happens. */
    function told(share: number, weeksLeft: number, durationWeeks: number) {
      const start = racing(scenario("endgame"), weeksLeft);
      const tx = createTransaction(start);
      applyEffect(
        tx,
        {
          kind: "add-modifier",
          target: "world.rival.progress",
          operation: "multiply",
          value: 1 + share,
          durationWeeks,
        } as unknown as Parameters<typeof applyEffect>[1],
        { kind: "system", id: "test" },
      );
      let state: GameState = tx.commit({ description: "change pace" }).state;
      const expected = weeksUntilRivalLaunch(state, countdownOf(state, 0));
      let weeks = 0;
      // The real weekly order: the rivals' step comes first, and then the date moves.
      for (; weeks < 80; weeks += 1) {
        const step = createTransaction(state);
        advanceRivalCandidateCountdowns(step, new RandomOracleV1(state.run.seed));
        const rival = rivalIds(state)[0];
        if (rival === undefined) throw new Error("No rival");
        if (step.read().world.rivals[rival]?.candidateCountdown?.status !== "active") {
          break;
        }
        const stepped = step.commit({ description: "week" }).state;
        const next = structuredClone(stepped) as DeepMutable<GameState>;
        next.run.tick = tick(next.run.tick + 1);
        next.run.calendar = calendarFromTick(next.run.tick);
        state = next;
      }
      return { expected, weeks };
    }

    for (const [share, weeksLeft, durationWeeks] of [
      [-0.44, 2, 13],
      [-0.44, 20, 13],
      [-0.3, 6, 13],
      [-0.1, 30, 52],
      [0.25, 20, 13],
    ] as const) {
      const { expected, weeks } = told(share, weeksLeft, durationWeeks);
      expect(expected, `${String(share)} for ${String(durationWeeks)}`).toBe(weeks);
    }
    expect(told(-0.44, 4, 13).expected).toBe(6);
    expect(told(0, 20, 13).expected).toBe(20);
  });

  it("announces each stage once when the launch moves back", () => {
    let state: GameState = racing(scenario("endgame"), 14);
    const stages: string[] = [];
    for (let week = 0; week < 14; week += 1) {
      const next = structuredClone(state) as DeepMutable<GameState>;
      next.run.tick = tick(next.run.tick + 1);
      next.run.calendar = calendarFromTick(next.run.tick);
      const step = createTransaction(next);
      if (week === 7) reactToPublicNews(step, "failed-launch");
      advanceRivalCandidateCountdowns(step, new RandomOracleV1(next.run.seed));
      const result = step.commit({ description: "week" });
      state = result.state;
      for (const event of result.domainEvents) {
        if (event.kind === "rival-deployment-crisis-stage") stages.push(event.stage);
      }
    }
    expect(stages.length).toBeGreaterThan(1);
    expect(new Set(stages).size).toBe(stages.length);
  });
});

describe("a rival's launch as the event of the week", () => {
  /** Opens the event with nothing else pressing on the lab. */
  function pressure(...weeksLeft: readonly number[]) {
    const state = racing(scenario("endgame-disputed-proof"), ...weeksLeft);
    if (state.endgame.stage !== "confirmation") throw new Error("Not testing");
    state.endgame = {
      ...state.endgame,
      stage: "evidence-sprint",
      sprintStartedAt: state.run.tick,
      minimumEndsAt: state.run.tick,
      capabilityDisputeCount: 0,
      capabilityProofHistory: [],
    };
    for (const researcher of Object.values(state.researchers)) {
      researcher.burnout = rating(0);
      researcher.departurePressure = rating(0);
    }
    const tx = createTransaction(state);
    selectPressureCollision(tx, content);
    const next = tx.commit({ description: "open the event" }).state;
    if (next.endgame.stage !== "pressure-collision") throw new Error("No event");
    const { stageActions } = viewOf(next).endgame as unknown as {
      readonly stageActions: { readonly kind: string; readonly body: string };
    };
    return { state: next, endgame: next.endgame, body: stageActions.body };
  }

  it("never reports a launch that no rival has begun", () => {
    const { endgame } = pressure();
    expect(endgame.pressureScores.rival).toBe(0);
    expect(endgame.pressureCategory).not.toBe("rival");
  });

  it("names the rival that the race bar puts first", () => {
    const { state, endgame, body } = pressure(60, 6);
    expect(endgame.pressureScores.rival).toBe(82);
    expect(endgame.pressureCategory).toBe("rival");
    const definitionId = state.labs[countdownOf(state, 1).labId]?.definitionId;
    const name =
      definitionId === undefined ? "" : content.labs[definitionId]?.displayName;
    expect(name).toBeTruthy();
    expect(body.startsWith(`${name ?? ""} `)).toBe(true);
    expect(body).not.toMatch(/A rival/);
  });
});
