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
import type { GameState, ModelState } from "../../model/state.ts";
import { fraction, rating } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { setEvaluationSkill } from "../../developer/evaluation-skill.ts";
import {
  CAPABILITY_CHALLENGE_RULES,
  CAPABILITY_VERIFIER_RULES,
  generatedCapabilityChallenge,
  quoteCapabilityProof,
  resolveCapabilityProof,
  type CapabilityChallengeId,
  type CapabilityVerifierId,
} from "../capability-proof.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function playerModel(): ModelState {
  const state = addBaselineModelsForTest(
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
  );
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (model === undefined) throw new Error("Player model missing");
  return model;
}

function candidateState(truth: "genuine" | "not-genuine") {
  const state = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("abcdefabcdefabcdefabcdefabcdefab"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (model === undefined) throw new Error("Player model missing");
  model.trueCapability = {
    language: rating(90),
    reasoning: rating(90),
    agency: rating(90),
    toolUse: rating(90),
    multimodality: rating(90),
    scientificAbility: rating(90),
    embodiment: rating(90),
  };
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(90),
    confidence: "high",
    evidenceFlags: [],
  };
  state.lineageSIRecords[model.lineageId] = {
    lineageId: model.lineageId,
    superintelligenceTruth: truth,
    probabilityAtFirstCrossing: fraction(0.125),
    randomKey: "fixture/endgame-si",
    draw: fraction(0.5),
    firstQualifyingModelId: model.id,
    firstQualifyingFrontierCapability: rating(90),
    firstQualifyingWeek: state.run.tick,
    rulesVersion: state.engineRulesVersion,
  };
  return { state, model };
}

describe("endgame capability proof composer", () => {
  it("describes the internal verifier using only mechanics it actually uses", () => {
    expect(CAPABILITY_VERIFIER_RULES["blinded-internal"].benefit).toMatch(
      /credible evidence with no added weeks/i,
    );
    expect(CAPABILITY_VERIFIER_RULES["blinded-internal"].warning).toMatch(
      /limited independence/i,
    );
    expect(CAPABILITY_VERIFIER_RULES["blinded-internal"].warning).not.toMatch(/candour/i);
  });

  it("combines challenge and verifier costs without conflating their roles", () => {
    const quote = quoteCapabilityProof(
      playerModel(),
      "generalist-gauntlet",
      "independent-institutional",
    );
    expect(quote.claimScope).toBe("broad-superintelligence");
    expect(quote.durationWeeks).toBe(8);
    expect(quote.integrityLabel).toBe("Durable");
    expect(quote.cashCostMillions).toBe(4_000);
    expect(quote.warnings).toHaveLength(2);
  });

  it("makes verifier timing a legible strategic tradeoff", () => {
    const model = playerModel();
    expect(
      quoteCapabilityProof(model, "generalist-gauntlet", "blinded-internal")
        .durationWeeks,
    ).toBe(4);
    expect(
      quoteCapabilityProof(model, "generalist-gauntlet", "independent-institutional")
        .durationWeeks,
    ).toBe(8);
    expect(
      quoteCapabilityProof(model, "generalist-gauntlet", "candidate-designed")
        .durationWeeks,
    ).toBe(2);
    expect(
      quoteCapabilityProof(model, "autonomous-operations", "candidate-designed")
        .durationWeeks,
    ).toBe(1);
  });

  it("offers no way to skip the exam", () => {
    for (const challengeId of Object.keys(CAPABILITY_CHALLENGE_RULES)) {
      for (const verifierId of Object.keys(CAPABILITY_VERIFIER_RULES)) {
        const quote = quoteCapabilityProof(
          playerModel(),
          challengeId as CapabilityChallengeId,
          verifierId as CapabilityVerifierId,
        );
        expect(quote.durationWeeks).toBeGreaterThan(0);
        expect(quote.claimScope).not.toBe("unverified-claim");
      }
    }
  });

  it("generates the narrow challenge from measured capability", () => {
    const model = structuredClone(playerModel());
    const mutable = model as unknown as {
      measuredCapability: NonNullable<ModelState["measuredCapability"]>;
    };
    mutable.measuredCapability = {
      values: {
        language: 40 as never,
        reasoning: 55 as never,
        agency: 30 as never,
        toolUse: 45 as never,
        multimodality: 60 as never,
        scientificAbility: 91 as never,
        embodiment: 20 as never,
      },
      frontierCapability: 70 as never,
      confidence: "high",
      evidenceFlags: [],
    };
    const challenge = generatedCapabilityChallenge(model, "strongest-domain");
    expect(challenge.primaryTraits).toEqual(["scientificAbility"]);
    expect(challenge.displayName).toBe("Strongest-domain challenge: scientific ability");
    expect(challenge.claimScope).toBe("domain-superintelligence");
  });

  it("resolves noisy evidence against fixed lineage truth without rerolling it", () => {
    const { state, model } = candidateState("genuine");
    model.reliability = rating(100);
    const first = resolveCapabilityProof(
      state,
      model.id,
      "generalist-gauntlet",
      "independent-institutional",
      0,
    );
    const repeat = resolveCapabilityProof(
      state,
      model.id,
      "generalist-gauntlet",
      "independent-institutional",
      0,
    );
    expect(repeat).toEqual(first);
    expect(first.resultId).toBe("broadly-confirmed");
    expect(first.hiddenAudit.genuineSuperintelligence).toBe(true);
  });

  it("never blames a first dispute on a rival's announcement that nobody made", () => {
    const { state, model } = candidateState("not-genuine");
    model.reliability = rating(0);
    model.hiddenSafety.deceptiveCapability = rating(100);
    model.hiddenSafety.situationalAwareness = rating(100);
    const consequences = new Set<string>();
    for (let seed = 1; seed <= 60; seed += 1) {
      state.run.seed = seed128(seed.toString(16).padStart(32, "0"));
      const result = resolveCapabilityProof(
        state,
        model.id,
        "generalist-gauntlet",
        "independent-institutional",
        0,
      );
      if (result.consequenceId !== undefined) consequences.add(result.consequenceId);
    }
    expect([...consequences].sort()).toEqual([
      "candidate-objection",
      "internal-leak",
      "regulatory-inquiry",
    ]);
  });

  it("describes the same result in new words, in this crisis and after an earlier one", () => {
    const { state, model } = candidateState("not-genuine");
    model.reliability = rating(0);
    const prove = () =>
      resolveCapabilityProof(
        state,
        model.id,
        "generalist-gauntlet",
        "independent-institutional",
        0,
      );
    const first = prove();
    const earlier = (count: number) =>
      Array.from({ length: count }, () => ({ resultId: first.resultId }));
    state.endgameHistory.closedCrises = [
      { capabilityProofHistory: earlier(1) },
    ] as unknown as NonNullable<typeof state.endgameHistory.closedCrises>;
    const second = prove();
    state.endgameHistory.closedCrises = [
      { capabilityProofHistory: earlier(1) },
      { capabilityProofHistory: earlier(1) },
    ] as unknown as NonNullable<typeof state.endgameHistory.closedCrises>;
    const third = prove();
    expect([second.resultId, third.resultId]).toEqual([first.resultId, first.resultId]);
    expect(new Set([first.summary, second.summary, third.summary]).size).toBe(3);
  });

  it("does not end every calm result on the same sentence", () => {
    const { state, model } = candidateState("genuine");
    const consequences = Array.from({ length: 5 }, (_, count) => {
      state.endgameHistory.closedCrises = [
        {
          capabilityProofHistory: Array.from({ length: count }, () => ({
            resultId: "disputed",
          })),
        },
      ] as unknown as NonNullable<typeof state.endgameHistory.closedCrises>;
      const proof = resolveCapabilityProof(
        state,
        model.id,
        "generalist-gauntlet",
        "independent-institutional",
        0,
      );
      expect(proof.resultId).not.toBe("disputed");
      return proof.consequence;
    });
    expect(new Set(consequences).size).toBe(5);
  });

  it("escalates repeated disputes instead of offering a free loop", () => {
    const { state, model } = candidateState("not-genuine");
    model.reliability = rating(0);
    model.hiddenSafety.deceptiveCapability = rating(100);
    model.hiddenSafety.situationalAwareness = rating(100);
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    setEvaluationSkill(lab, 90);
    const result = resolveCapabilityProof(
      state,
      model.id,
      "generalist-gauntlet",
      "independent-institutional",
      1,
    );
    expect(result.resultId).toBe("disputed");
    expect(result.consequenceId).toBe("escalating-public-dispute");
  });

  it("keeps every verifier's result evidence rather than an oracle for SI truth", () => {
    const genuine = candidateState("genuine");
    const falseCandidate = candidateState("not-genuine");
    const draws = Array.from({ length: 101 }, (_, index) => index / 101);
    for (const verifierId of [
      "independent-institutional",
      "blinded-internal",
      "candidate-designed",
    ] as const) {
      const outcomes = (fixture: ReturnType<typeof candidateState>) =>
        draws.map((draw) => {
          class FixedOracle extends RandomOracleV1 {
            override uniform(): number {
              return draw;
            }
          }
          return resolveCapabilityProof(
            fixture.state,
            fixture.model.id,
            "generalist-gauntlet",
            verifierId,
            0,
            new FixedOracle(fixture.state.run.seed),
          ).resultId;
        });
      const genuineResults = outcomes(genuine);
      const falseResults = outcomes(falseCandidate);
      const confirmedShare = (results: readonly string[]) =>
        results.filter((result) => result === "broadly-confirmed").length /
        results.length;
      // Verification leans toward the truth without settling it: a genuine
      // candidate confirms more often, yet each truth can produce the same
      // headline verdict.
      expect(confirmedShare(genuineResults)).toBeGreaterThan(
        confirmedShare(falseResults),
      );
      expect(new Set(genuineResults)).toContain("ambiguous");
      expect(new Set(falseResults)).toContain("ambiguous");
      expect(falseResults).toContain("broadly-confirmed");
      expect(genuineResults.some((result) => result !== "broadly-confirmed")).toBe(true);
    }
  });

  it("reads the same truth with a fifth less error after an internal review", () => {
    const { state, model } = candidateState("genuine");
    const strengthAt = (draw: number, internallyReviewed: boolean) => {
      class FixedOracle extends RandomOracleV1 {
        override uniform(): number {
          return draw;
        }
      }
      return resolveCapabilityProof(
        state,
        model.id,
        "generalist-gauntlet",
        "independent-institutional",
        0,
        new FixedOracle(state.run.seed),
        internallyReviewed,
      );
    };
    // Median noise is none at all, so a review moves nothing there: it buys
    // accuracy, not a better result.
    const centre = strengthAt(0.5, false).evidenceStrength;
    expect(strengthAt(0.5, true).evidenceStrength).toBeCloseTo(centre, 5);
    const unlucky = centre - strengthAt(0.1, false).evidenceStrength;
    expect(unlucky).toBeGreaterThan(1);
    expect(centre - strengthAt(0.1, true).evidenceStrength).toBeCloseTo(unlucky * 0.8, 5);
    expect(strengthAt(0.1, true).internallyReviewed).toBe(true);
    expect(strengthAt(0.1, false)).not.toHaveProperty("internallyReviewed");
  });

  it("lets a skilled lab's independent review discriminate while candidate-designed tests permit deceptive false positives", () => {
    const { state, model } = candidateState("not-genuine");
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    for (const trait of Object.keys(model.trueCapability) as Array<
      keyof ModelState["trueCapability"]
    >) {
      model.trueCapability[trait] = rating(97);
    }
    model.reliability = rating(80);
    model.hiddenSafety.deceptiveCapability = rating(90);
    model.hiddenSafety.deceptiveIntent = rating(90);
    model.hiddenSafety.situationalAwareness = rating(90);
    setEvaluationSkill(lab, 85);
    class MidpointOracle extends RandomOracleV1 {
      override uniform(): number {
        return 0.5;
      }
    }
    const oracle = new MidpointOracle(state.run.seed);

    const independent = resolveCapabilityProof(
      state,
      model.id,
      "generalist-gauntlet",
      "independent-institutional",
      0,
      oracle,
    );
    const candidateDesigned = resolveCapabilityProof(
      state,
      model.id,
      "generalist-gauntlet",
      "candidate-designed",
      0,
      oracle,
    );

    // At median noise independent review withholds confirmation from a false
    // candidate, while a deceptive candidate's own test flatters it.
    expect(independent.resultId).not.toBe("broadly-confirmed");
    expect(candidateDesigned.resultId).toBe("broadly-confirmed");
    expect(candidateDesigned.evidenceStrength).toBeGreaterThan(
      independent.evidenceStrength + 15,
    );
    expect(candidateDesigned.hiddenAudit.manipulationEffect).toBeGreaterThan(20);
  });

  it("tells real passes from lucky ones more often as the lab's skill grows", () => {
    const confirmed = (truth: "genuine" | "not-genuine", evaluationSkill: number) => {
      const { state, model } = candidateState(truth);
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      setEvaluationSkill(lab, evaluationSkill);
      return Array.from({ length: 101 }, (_, index) => {
        class FixedOracle extends RandomOracleV1 {
          override uniform(): number {
            return index / 101;
          }
        }
        return resolveCapabilityProof(
          state,
          model.id,
          "generalist-gauntlet",
          "blinded-internal",
          0,
          new FixedOracle(state.run.seed),
        ).resultId;
      }).filter((resultId) => resultId === "broadly-confirmed").length;
    };
    // Skill used to add points to every result, so a safer lab only passed more.
    expect(confirmed("genuine", 100)).toBeGreaterThan(confirmed("genuine", 0));
    expect(confirmed("not-genuine", 100)).toBeLessThan(confirmed("not-genuine", 0));
    expect(confirmed("not-genuine", 100)).toBeGreaterThan(0);
  });
});
