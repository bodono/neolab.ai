import { describe, expect, it } from "vitest";

import { loadCompiledContent } from "@neolab/content";
import { contentId } from "@neolab/content-schema";
import {
  advanceOneTick,
  applyCommand,
  LAB_MATURITY_STAGES,
  projectGameView,
  seed128,
  validateCommand,
} from "@neolab/sim";
import { createEndgamePlaytestState } from "@neolab/sim/debug";

import { listAvailableCommands } from "../available-commands.ts";
import { playOn } from "../crisis-check.ts";
import { expertCapabilityWeights, resolveExpertFocus } from "../expert-policy.ts";
import { EXPERT_POLICY } from "../policies.ts";
import { playerContext, runBalanceBatch } from "../runner.ts";

const content = loadCompiledContent();

describe("expert policy", () => {
  it(
    "plays the opening through the real runner with only legal commands",
    { timeout: 180_000 },
    async () => {
      const report = await runBalanceBatch({
        seeds: [seed128("00000000000000000000000000000001")],
        difficultyIds: [contentId("base:difficulty.standard")],
        leaderIds: [contentId("base:leader.thomas-hassabi")],
        mandateIds: [contentId("base:mandate.build-it-right")],
        policies: [EXPERT_POLICY],
        maxTicks: 156,
        traceSampleRate: 1,
        matrixMode: "independent",
        content,
      });
      const run = report.runs[0];
      if (run === undefined) throw new Error("expert run missing");
      // Three years in, the lab is solvent and still playing, every command it
      // built from previews was legal when applied, and it has grown: trained
      // several models and housed compute beyond the garage.
      expect(run.status).toBe("incomplete");
      expect(run.rejectedPolicyCommands).toBe(0);
      expect(run.facilities.length).toBeGreaterThanOrEqual(3);
      expect(run.phaseEntryTicks.foundation).toBe(0);
    },
  );

  it(
    "plays the guided chapters through to the frontier with only legal commands",
    { timeout: 600_000 },
    async () => {
      const report = await runBalanceBatch({
        seeds: [seed128("00000000000000000000000000000001")],
        difficultyIds: [contentId("base:difficulty.standard")],
        leaderIds: [contentId("base:leader.thomas-hassabi")],
        mandateIds: [contentId("base:mandate.build-it-right")],
        policies: [EXPERT_POLICY],
        maxTicks: 280,
        traceSampleRate: 0,
        matrixMode: "independent",
        opening: "guided",
        content,
      });
      const run = report.runs[0];
      if (run === undefined) throw new Error("guided expert run missing");
      // Every chapter's checklist completed, in order, from the garage to the
      // full game, without a single command the validator refused.
      const chapters = run.chapterEntryTicks ?? {};
      const weeks = LAB_MATURITY_STAGES.map((stage) => chapters[stage]);
      expect(weeks.every((week) => week !== undefined)).toBe(true);
      expect(weeks).toEqual([...weeks].sort((left, right) => left! - right!));
      expect(chapters.frontier).toBeLessThan(280);
      expect(run.rejectedPolicyCommands).toBe(0);
      expect(run.status).toBe("incomplete");
    },
  );

  describe("after a setback", () => {
    const state = createEndgamePlaytestState(content, "endgame");
    const projected = projectGameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    type Artifact = (typeof projected.models.candidateCustody.artifacts)[number];
    const candidate = projected.models.candidateCustody.artifacts[0];

    /**
     * The training runs the expert orders in a late lab whose strongest model
     * measures `strongest`, with every Candidate Programme work under way and
     * nothing training. Every run on offer is expected to reach FC 97.4.
     */
    const trainingRuns = (strongest: number, custody: Partial<Artifact> | undefined) => {
      expect(projected.endgame.active).toBe(false);
      if (candidate === undefined) throw new Error("Fixture has no candidate");
      const game = {
        ...projected,
        models: {
          ...projected.models,
          cards: projected.models.cards.map((card) => ({
            ...card,
            frontierCapabilityEstimate:
              card.modelId === candidate.modelId ? strongest : 70,
          })),
          candidateCustody: {
            ...projected.models.candidateCustody,
            artifacts: custody === undefined ? [] : [{ ...candidate, ...custody }],
          },
        },
      };
      return EXPERT_POLICY.decide(
        { game, seed: state.run.seed, policyId: EXPERT_POLICY.id },
        [],
        (command) => {
          const validation = validateCommand(state, content, command);
          if (!validation.ok || validation.preview.trainingQuote === undefined) {
            return validation;
          }
          return {
            ...validation,
            preview: {
              ...validation.preview,
              trainingQuote: {
                ...validation.preview.trainingQuote,
                cashCostMillions: 0,
                estimatedFrontierCapability: 97.4,
                estimatedFrontierCapabilityRange: [83.9, 100] as const,
              },
            },
          };
        },
      ).filter((command) => command.kind === "start-training-run").length;
    };

    it("judges a run by its estimate, not the middle of a range that stops at 100", () => {
      // The middle of the range (92) is below the model the lab has (93.1).
      expect(trainingRuns(93.1, undefined)).toBe(1);
      expect(trainingRuns(97, undefined)).toBe(0);
    });

    it("does not ask a successor to beat a stronger model that can never launch again", () => {
      const weak = { firstCrossingPriorPercent: 20 };
      expect(trainingRuns(98.4, { ...weak, lifecycle: "terminal" })).toBe(1);
      expect(trainingRuns(98.4, { ...weak, lifecycle: "verified-destroyed" })).toBe(1);
      // An alarm on a launched Caretaker does not bring it back; its twin is unspent.
      const caretaker = (modelDisplayName: string) => ({
        ...weak,
        lifecycle: "active-hazard",
        lineageFinding: { genuine: true, modelDisplayName },
      });
      expect(trainingRuns(98.4, caretaker(candidate?.displayName ?? ""))).toBe(1);
      expect(trainingRuns(98.4, caretaker("Its twin"))).toBe(0);
      // One still waiting for its turn is worth beating, and a good one worth keeping.
      const waiting = "capability-qualified-latent-candidate";
      expect(trainingRuns(98.4, { ...weak, lifecycle: waiting })).toBe(0);
      expect(
        trainingRuns(93.1, { firstCrossingPriorPercent: 60, lifecycle: waiting }),
      ).toBe(0);
    });
  });

  it("retires a candidate that has failed two proofs instead of repeating them", () => {
    let state = createEndgamePlaytestState(content, "endgame");
    while (state.endgame.stage === "inactive") {
      state = advanceOneTick(state, content).state;
    }
    const crisisCommand = (failedProofs: number, weeksInCrisis = 28) => {
      const game = projectGameView(state, content, playerContext(state));
      if (!game.endgame.active) throw new Error("The crisis never opened");
      const proof = { currentArtifact: true, resultId: "disputed" };
      const proofHistory = Array.from({ length: failedProofs }, () => proof);
      return EXPERT_POLICY.decide(
        {
          game: {
            ...game,
            endgame: {
              ...game.endgame,
              weeksInCrisis,
              proofHistory: proofHistory as unknown as typeof game.endgame.proofHistory,
            },
          },
          seed: state.run.seed,
          policyId: EXPERT_POLICY.id,
        },
        listAvailableCommands(state, content, EXPERT_POLICY.id),
        (command) => validateCommand(state, content, command),
      ).find((command) => /candidate|proof/.test(command.kind));
    };
    const play = (command: ReturnType<typeof crisisCommand>) => {
      if (command === undefined) throw new Error("The expert did nothing");
      state = applyCommand(state, content, command).state;
    };
    // The model is doubtful and no rival is near, so a better one is worth the wait,
    // but not for ever.
    expect(crisisCommand(0, 0)?.kind).not.toBe("nominate-candidate");
    expect(crisisCommand(0)?.kind).toBe("nominate-candidate");
    play(crisisCommand(0));
    expect(crisisCommand(1)?.kind).toBe("commit-capability-proof");
    expect(crisisCommand(2)).toMatchObject({
      kind: "configure-candidate-retirement",
      procedureId: "staged-isolated-shutdown",
      archiveDisposition: "destroy-all-weights",
    });
    play(crisisCommand(2));
    expect(crisisCommand(2)?.kind).toBe("transmit-candidate-retirement");
  });

  it("lets the race decide how to test a model and how to launch it", () => {
    type Race = NonNullable<ReturnType<typeof projectGameView>["race"]>;
    const choose = (
      state: ReturnType<typeof createEndgamePlaytestState>,
      position: NonNullable<Race["position"]>,
      rivalWeeks: number,
    ) => {
      const game = projectGameView(state, content, playerContext(state));
      const [rival, ...others] = game.world.rivals;
      if (game.race === undefined || rival === undefined) throw new Error("No race");
      const candidateCountdown = {
        estimateRangeWeeks: [rivalWeeks, rivalWeeks + 8],
      } as unknown as NonNullable<typeof rival.candidateCountdown>;
      return EXPERT_POLICY.decide(
        {
          game: {
            ...game,
            race: { ...game.race, position },
            world: {
              ...game.world,
              rivals: [{ ...rival, candidateCountdown }, ...others],
            },
          },
          seed: state.run.seed,
          policyId: EXPERT_POLICY.id,
        },
        listAvailableCommands(state, content, EXPERT_POLICY.id),
        (command) => validateCommand(state, content, command),
      );
    };
    const reach = (stage: string) => {
      const { state } = playOn(
        createEndgamePlaytestState(content, "endgame"),
        content,
        EXPERT_POLICY,
        120,
        (played) => played.endgame.stage === stage,
      );
      expect(state.endgame.stage).toBe(stage);
      return state;
    };

    const testing = reach("confirmation");
    const verifier = (position: NonNullable<Race["position"]>) =>
      choose(testing, position, 40).flatMap((command) =>
        command.kind === "commit-capability-proof" ? [command.verifierId] : [],
      );
    expect(verifier("ahead")).toEqual(["independent-institutional"]);
    expect(verifier("close")).toEqual(["blinded-internal"]);
    expect(verifier("behind")).toEqual(["blinded-internal"]);

    const reviewing = reach("final-review");
    const route = (position: NonNullable<Race["position"]>, rivalWeeks: number) =>
      choose(reviewing, position, rivalWeeks).flatMap((command) =>
        command.kind === "choose-deployment-mode" ? [command.modeId] : [],
      );
    expect(route("close", 40)).toEqual(["government-licensed-deployment"]);
    expect(route("close", 7)).toEqual(["narrow-prosperity-mission"]);
    expect(route("behind", 40)).toEqual(["guarded-public-demonstration"]);
  });

  it("refuses to decide without command previews", () => {
    expect(() =>
      EXPERT_POLICY.decide(
        {
          game: {} as never,
          seed: seed128("00000000000000000000000000000001"),
          policyId: "expert",
        },
        [],
      ),
    ).toThrow("needs command previews");
  });

  describe("research focus", () => {
    const levels = new Map<string, number>([
      ["base:domain.architectures", 30],
      ["base:domain.multimodality", 10],
      ["base:domain.reasoning-tools", 50],
    ]);

    it("resolves a programme from a slug, a domain id or a full id", () => {
      for (const requested of [
        "multimodality",
        "domain.multimodality",
        "base:domain.multimodality",
      ]) {
        expect(resolveExpertFocus(requested)).toBe("base:domain.multimodality");
      }
      expect(() => resolveExpertFocus("alignment-control")).toThrow(
        "not a capability programme",
      );
    });

    it("gives the focus half of capability research and splits the rest as usual", () => {
      const unfocused = expertCapabilityWeights(levels);
      const focused = expertCapabilityWeights(levels, "base:domain.reasoning-tools");
      for (const weights of [unfocused, focused]) {
        expect(Object.values(weights).reduce((sum, weight) => sum + weight, 0)).toBe(
          10_000,
        );
        expect(Object.values(weights).every((weight) => weight > 0)).toBe(true);
      }
      expect(focused["base:domain.reasoning-tools"]).toBe(5_000);
      // The others keep their unfocused proportions within the remaining half.
      expect(
        focused["base:domain.multimodality"]! / focused["base:domain.architectures"]!,
      ).toBeCloseTo(
        unfocused["base:domain.multimodality"]! / unfocused["base:domain.architectures"]!,
        2,
      );
      // At the expert's usual 70% capability share that is a paper focus.
      expect(0.7 * 0.5).toBeGreaterThanOrEqual(
        content.papers.rules.playerFocus.researchComputeShare,
      );
    });

    it("keeps the focus a paper focus when capability's share of compute shrinks", () => {
      const threshold = content.papers.rules.playerFocus.researchComputeShare;
      for (const capabilityShare of [7_000, 5_000, 3_000]) {
        const weights = expertCapabilityWeights(
          levels,
          "base:domain.reasoning-tools",
          capabilityShare,
        );
        expect(Object.values(weights).reduce((sum, weight) => sum + weight, 0)).toBe(
          10_000,
        );
        const share =
          (capabilityShare / 10_000) * (weights["base:domain.reasoning-tools"]! / 10_000);
        expect(share).toBeGreaterThanOrEqual(threshold);
      }
    });
  });
});
