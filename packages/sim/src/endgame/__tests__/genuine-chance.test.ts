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
import type {
  CrisisCapabilityProofHistoryEntryState,
  GameState,
} from "../../model/state.ts";
import { fraction, rating } from "../../model/units.ts";
import { setEvaluationSkill } from "../../developer/evaluation-skill.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  proofChanceShift,
  resolveCapabilityProof,
  type CapabilityProofResultId,
  type CapabilityVerifierId,
} from "../capability-proof.ts";
import {
  genuineChanceAroundProof,
  genuineChanceEstimate,
  lineageProofs,
} from "../genuine-chance.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function candidateState(
  options: {
    readonly truth?: "genuine" | "not-genuine";
    readonly evaluationSkill?: number;
    readonly crossedAt?: number;
  } = {},
) {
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
  const lab = state.labs[state.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("Player model missing");
  setEvaluationSkill(lab, options.evaluationSkill ?? 50);
  for (const trait of Object.keys(model.trueCapability) as Array<
    keyof typeof model.trueCapability
  >) {
    model.trueCapability[trait] = rating(92);
  }
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(92),
    confidence: "high",
    evidenceFlags: [],
  };
  const crossedAt = rating(options.crossedAt ?? 94);
  state.lineageSIRecords[model.lineageId] = {
    lineageId: model.lineageId,
    superintelligenceTruth: options.truth ?? "genuine",
    probabilityAtFirstCrossing: fraction(0.3),
    randomKey: "fixture/genuine-chance",
    draw: fraction(0.5),
    firstQualifyingModelId: model.id,
    firstQualifyingFrontierCapability: crossedAt,
    firstQualifyingMeasuredFrontierCapability: crossedAt,
    firstQualifyingWeek: state.run.tick,
    rulesVersion: state.engineRulesVersion,
  };
  return { state, model, lineageId: model.lineageId };
}

type Fixture = ReturnType<typeof candidateState>;

/** The record a finished proof leaves behind, with the result the test asks for. */
function proof(
  { state, model }: Fixture,
  resultId: CapabilityProofResultId,
  attemptIndex = 0,
  verifierId: CapabilityVerifierId = "independent-institutional",
): CrisisCapabilityProofHistoryEntryState {
  const result = {
    challengeId: "generalist-gauntlet",
    verifierId,
    attemptIndex,
    resultId,
  } as const;
  return {
    ...result,
    historyId: `proof:${String(attemptIndex)}`,
    modelId: model.id,
    chanceShift: proofChanceShift(state, model, result),
  } as unknown as CrisisCapabilityProofHistoryEntryState;
}

function middle(estimate: ReturnType<typeof genuineChanceEstimate>): number {
  if (estimate === undefined) throw new Error("Estimate missing");
  return (estimate.minimumPercent + estimate.maximumPercent) / 2;
}

function width(estimate: ReturnType<typeof genuineChanceEstimate>): number {
  if (estimate === undefined) throw new Error("Estimate missing");
  return estimate.maximumPercent - estimate.minimumPercent;
}

describe("is it real?", () => {
  it("has no answer for a lineage that never qualified", () => {
    const { state, lineageId } = candidateState();
    delete state.lineageSIRecords[lineageId];
    expect(genuineChanceEstimate(state, lineageId)).toBeUndefined();
  });

  it("moves up after a confirmed proof and down after a disputed one", () => {
    for (const verifierId of [
      "independent-institutional",
      "blinded-internal",
      "candidate-designed",
    ] as const) {
      const fixture = candidateState();
      const at = (...proofs: CrisisCapabilityProofHistoryEntryState[]) =>
        middle(genuineChanceEstimate(fixture.state, fixture.lineageId, proofs));
      const before = at();
      expect(at(proof(fixture, "broadly-confirmed", 0, verifierId))).toBeGreaterThan(
        before,
      );
      expect(at(proof(fixture, "disputed", 0, verifierId))).toBeLessThan(before);
    }
  });

  it("learns nothing from a proof without an examiner, which only old saves hold", () => {
    const { state, model } = candidateState();
    expect(
      proofChanceShift(state, model, {
        challengeId: "generalist-gauntlet",
        attemptIndex: 0,
        resultId: "fabricated-or-unverifiable",
      }),
    ).toBe(0);
  });

  it("learns more from a first proof that followed an internal review", () => {
    const { state, model } = candidateState();
    for (const verifierId of ["independent-institutional", "blinded-internal"] as const) {
      const shift = (
        resultId: CapabilityProofResultId,
        internallyReviewed: boolean | undefined,
      ) =>
        proofChanceShift(state, model, {
          challengeId: "generalist-gauntlet",
          verifierId,
          attemptIndex: 0,
          resultId,
          internallyReviewed,
        });
      expect(shift("broadly-confirmed", true)).toBeGreaterThan(
        shift("broadly-confirmed", false),
      );
      expect(shift("disputed", true)).toBeLessThan(shift("disputed", false));
      // Saves from before the review counted carry no mark, and read as they did.
      expect(shift("disputed", undefined)).toBe(shift("disputed", false));
    }
  });

  it("counts the same test once, and keeps the reviewed reading of it", () => {
    const fixture = candidateState();
    const plain = proof(fixture, "ambiguous");
    const reviewed = { ...plain, internallyReviewed: true as const };
    const kept = (...runs: CrisisCapabilityProofHistoryEntryState[]) => {
      fixture.state.endgameHistory.closedCrises = runs.map((run) => ({
        capabilityProofHistory: [run],
      })) as never;
      return lineageProofs(fixture.state, fixture.lineageId);
    };
    expect(kept(plain, reviewed)).toEqual([reviewed]);
    expect(kept(reviewed, plain)).toEqual([reviewed]);
  });

  it("never reaches 0 or 100%, and always stays a range", () => {
    for (const crossedAt of [88, 94, 100]) {
      for (const resultId of ["broadly-confirmed", "disputed"] as const) {
        const fixture = candidateState({ crossedAt, evaluationSkill: 100 });
        const proofs = Array.from({ length: 12 }, (_, index) =>
          proof(fixture, resultId, index),
        );
        const estimate = genuineChanceEstimate(fixture.state, fixture.lineageId, proofs);
        expect(estimate?.minimumPercent).toBeGreaterThanOrEqual(3);
        expect(estimate?.maximumPercent).toBeLessThanOrEqual(97);
        expect(width(estimate)).toBeGreaterThanOrEqual(9);
      }
    }
  });

  it("is narrower, and moves further, for a lab with better evaluators", () => {
    const novice = candidateState({ evaluationSkill: 10 });
    const expert = candidateState({ evaluationSkill: 90 });
    const estimate = ({ state, lineageId }: Fixture) =>
      genuineChanceEstimate(state, lineageId);
    expect(width(estimate(expert))).toBeLessThan(width(estimate(novice)));
    expect(proof(expert, "broadly-confirmed").chanceShift).toBeGreaterThan(
      proof(novice, "broadly-confirmed").chanceShift ?? 0,
    );
    expect(proof(expert, "disputed").chanceShift).toBeLessThan(
      proof(novice, "disputed").chanceShift ?? 0,
    );
  });

  it("is the same whatever the truth and the hidden traits are", () => {
    const answers = (["genuine", "not-genuine"] as const).flatMap((truth) =>
      [0, 100].map((hidden) => {
        const fixture = candidateState({ truth });
        fixture.model.hiddenSafety.deceptiveCapability = rating(hidden);
        fixture.model.hiddenSafety.deceptiveIntent = rating(hidden);
        fixture.model.hiddenSafety.situationalAwareness = rating(hidden);
        // True ability can differ from the measured kind the player sees.
        fixture.model.trueCapability.reasoning = rating(80 + hidden / 5);
        return JSON.stringify(
          genuineChanceEstimate(fixture.state, fixture.lineageId, [
            proof(fixture, "ambiguous"),
            proof(fixture, "broadly-confirmed", 1),
          ]),
        );
      }),
    );
    expect(new Set(answers).size).toBe(1);
  });

  it("moves with the team's own view, by as much as such a team is worth hearing", () => {
    const chance = (saysGenuine: boolean, accuracy: number) => {
      const fixture = candidateState();
      const lineage = fixture.state.lineageSIRecords[fixture.lineageId];
      if (lineage === undefined) throw new Error("Lineage missing");
      lineage.teamReading = { saysGenuine, accuracy: fraction(accuracy) };
      return genuineChanceEstimate(fixture.state, fixture.lineageId);
    };
    const { state, lineageId } = candidateState();
    const without = middle(genuineChanceEstimate(state, lineageId));
    expect(middle(chance(true, 0.55))).toBeGreaterThan(without);
    expect(middle(chance(true, 0.8))).toBeGreaterThan(middle(chance(true, 0.55)));
    expect(middle(chance(false, 0.8))).toBeLessThan(middle(chance(false, 0.55)));
    expect(chance(true, 0.7)?.teamReading).toBe(
      "Your team thinks it is real. A team with your testing record is right 70% of the time.",
    );
    expect(chance(false, 0.7)?.teamReading).toContain("thinks it isn't real");
  });

  it("says why a team that says yes can still leave the chance under half", () => {
    const { state, lineageId } = candidateState();
    const lineage = state.lineageSIRecords[lineageId];
    if (lineage === undefined) throw new Error("Lineage missing");
    lineage.teamReading = { saysGenuine: true, accuracy: fraction(0.51) };
    lineage.probabilityAtFirstCrossing = fraction(0.2);
    const why = "Most models this strong aren't real, so the chance stays under half.";
    const hopeful = genuineChanceEstimate(state, lineageId);
    expect(middle(hopeful)).toBeLessThan(50);
    expect(hopeful?.teamReading).toContain(why);
    lineage.teamReading = { saysGenuine: false, accuracy: fraction(0.51) };
    expect(genuineChanceEstimate(state, lineageId)?.teamReading).not.toContain(why);
  });

  it("puts the team's view in the past once a proof has spoken", () => {
    const fixture = candidateState();
    const lineage = fixture.state.lineageSIRecords[fixture.lineageId];
    if (lineage === undefined) throw new Error("Lineage missing");
    lineage.teamReading = { saysGenuine: true, accuracy: fraction(0.7) };
    expect(
      genuineChanceEstimate(fixture.state, fixture.lineageId, [
        proof(fixture, "ambiguous"),
      ])?.teamReading,
    ).toBe(
      "Before any proof, your team thought it was real. A team with your testing record is right 70% of the time.",
    );
  });

  it("tells a lab that never tested its models why it has no view, and no one else", () => {
    const { state, lineageId } = candidateState();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.safety.practiceXp = rating(0);
    expect(genuineChanceEstimate(state, lineageId)?.teamReading).toBe(
      "Your team has tested too few models to have a view of its own.",
    );
    // An older save, or a line that qualified before the lab learnt how to judge one.
    lab.safety.practiceXp = rating(30);
    expect(genuineChanceEstimate(state, lineageId)?.teamReading).toBeUndefined();
  });

  it("is honest: claims that end on a higher range are real more often", () => {
    const shifts = { genuine: [] as number[], "not-genuine": [] as number[] };
    for (const truth of ["genuine", "not-genuine"] as const) {
      const fixture = candidateState({ truth, evaluationSkill: 80 });
      for (let draw = 0; draw < 200; draw += 1) {
        const result = resolveCapabilityProof(
          fixture.state,
          fixture.model.id,
          "generalist-gauntlet",
          "independent-institutional",
          0,
          new RandomOracleV1(seed128(draw.toString(16).padStart(32, "0"))),
        );
        shifts[truth].push(proofChanceShift(fixture.state, fixture.model, result));
      }
    }
    const mean = (values: readonly number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    expect(mean(shifts.genuine)).toBeGreaterThan(0.1);
    expect(mean(shifts["not-genuine"])).toBeLessThan(-0.1);
    // Both answers can still produce every kind of news.
    expect(Math.min(...shifts.genuine)).toBeLessThan(0);
    expect(Math.max(...shifts["not-genuine"])).toBeGreaterThan(0);
  });

  it("counts a proof repeated in a later crisis once", () => {
    const fixture = candidateState();
    const { state, lineageId } = fixture;
    const only = proof(fixture, "broadly-confirmed");
    state.endgameHistory.closedCrises = [{ capabilityProofHistory: [only] }] as never;
    const once = genuineChanceEstimate(state, lineageId);
    state.endgameHistory.closedCrises = [
      { capabilityProofHistory: [only] },
      { capabilityProofHistory: [only] },
    ] as never;
    expect(genuineChanceEstimate(state, lineageId)).toEqual(once);
    expect(once?.proofCount).toBe(1);
  });

  it("works out what a proof said in a save from before it was recorded", () => {
    const fixture = candidateState();
    const { chanceShift, ...old } = proof(fixture, "broadly-confirmed");
    expect(chanceShift).toBeGreaterThan(0);
    expect(genuineChanceEstimate(fixture.state, fixture.lineageId, [old])).toEqual(
      genuineChanceEstimate(fixture.state, fixture.lineageId, [
        proof(fixture, "broadly-confirmed"),
      ]),
    );
  });

  it("shows the range just before and just after one recorded proof", () => {
    const fixture = candidateState();
    const first = proof(fixture, "ambiguous");
    const second = proof(fixture, "broadly-confirmed", 1);
    fixture.state.endgameHistory.closedCrises = [
      { capabilityProofHistory: [first, second] },
    ] as never;
    const { state, lineageId } = fixture;
    const around = genuineChanceAroundProof(state, second.historyId, lineageId);
    expect(around?.before).toEqual(genuineChanceEstimate(state, lineageId, [first]));
    expect(around?.after).toEqual(genuineChanceEstimate(state, lineageId));
    expect(around?.after.proofCount).toBe(2);
    expect(genuineChanceAroundProof(state, "proof:unknown", lineageId)).toBeUndefined();
  });
});
