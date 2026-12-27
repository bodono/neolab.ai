import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createTransaction } from "../../engine/transaction.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { completeBaselineEvaluation } from "../../evaluations/evaluations.ts";
import { SAFETY_TARGETS, modelSafetyReadout } from "../../evaluations/safety-readout.ts";
import { createCapabilityEstimate } from "../../models/capability.ts";
import { createBareState } from "../../model/fixture.ts";
import type { GameState, ModelState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  lookAgainAtCandidates,
  registerCompletedTrainingArtifact,
  secondTeamReading,
} from "../candidate-lifecycle.ts";
import { proofChanceShift, resolveCapabilityProof } from "../capability-proof.ts";
import { genuineChanceEstimate, genuineChanceMiddle } from "../genuine-chance.ts";

const content = validateCompiledContent(rawBundle);
const seeds = Array.from({ length: 300 }, (_, index) =>
  seed128((index + 5_000).toString(16).padStart(32, "0")),
);

/** Practice from no testing at all, from testing most models, and the most there is. */
const PRACTICE = { reckless: 0, careful: 23, best: 100 } as const;
type Lab = keyof typeof PRACTICE;

/**
 * The same qualifying model in the same lab, which differs only in how much it tested
 * its earlier models. Everything else a lab learns with is what real games end with.
 */
function newCandidate(lab: Lab, seed = seeds[0]) {
  const state = structuredClone(createBareState()) as DeepMutable<GameState>;
  if (seed !== undefined) state.run.seed = seed;
  const player = state.labs[state.run.playerLabId];
  const modelId = player?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (player === undefined || model === undefined)
    throw new Error("Player model missing");
  player.safety.evalQuality = rating(30);
  player.safety.practiceXp = rating(PRACTICE[lab]);
  const evals = player.research.safetyPrograms["base:safety.interpretability-evals"];
  if (evals === undefined) throw new Error("Evaluation programme missing");
  evals.level = rating(70);
  for (const attribute of Object.keys(model.trueCapability) as Array<
    keyof ModelState["trueCapability"]
  >) {
    model.trueCapability[attribute] = rating(94);
  }
  model.measuredCapability = structuredClone(
    createCapabilityEstimate(model.trueCapability, {
      confidence: "high",
      evidenceFlags: [],
    }),
  ) as DeepMutable<NonNullable<ModelState["measuredCapability"]>>;
  model.evaluations = [];
  const tx = createTransaction(state);
  completeBaselineEvaluation(tx, content, model.id);
  registerCompletedTrainingArtifact(tx, model.id, new RandomOracleV1(state.run.seed));
  const next = structuredClone(
    tx.commit({ description: "a candidate arrives" }).state,
  ) as DeepMutable<GameState>;
  const lineage = next.lineageSIRecords[model.lineageId];
  const candidate = next.models[model.id];
  if (lineage === undefined || candidate === undefined) throw new Error("No candidate");
  return { state: next, model: candidate, lineage };
}

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

describe("what safety work tells a lab about its own model", () => {
  it("gives a practised team a view that is right as often as it says", () => {
    const right = (lab: Lab) => {
      const readings = seeds.map((seed) => newCandidate(lab, seed).lineage);
      const accuracy = readings[0]?.teamReading?.accuracy;
      const share = mean(
        readings.map((lineage) =>
          lineage.teamReading?.saysGenuine ===
          (lineage.superintelligenceTruth === "genuine")
            ? 1
            : 0,
        ),
      );
      return { accuracy, share };
    };
    expect(newCandidate("reckless").lineage.teamReading).toBeUndefined();
    for (const lab of ["careful", "best"] as const) {
      const { accuracy, share } = right(lab);
      // Three standard deviations of 300 draws is about eight points.
      expect(Math.abs(share - (accuracy ?? 0))).toBeLessThan(0.08);
    }
  });

  it("looks again when the testing record improves, and never gives the answer away", () => {
    const levels = [0.55, 0.6, 0.65, 0.7, 0.72, 0.74, 0.76, 0.78, 0.8];
    const { state, lineage } = newCandidate("careful");
    let right = 0;
    let changes = 0;
    let changesRight = 0;
    const draws = 4_000;
    for (let draw = 0; draw < draws; draw += 1) {
      const seed = seed128((draw + 9_000).toString(16).padStart(32, "0"));
      state.run.seed = seed;
      const oracle = new RandomOracleV1(seed);
      const genuine = draw % 2 === 0;
      let record = {
        ...lineage,
        superintelligenceTruth: genuine ? ("genuine" as const) : ("not-genuine" as const),
      };
      delete record.teamReading;
      for (const accuracy of levels) {
        const teamReading = secondTeamReading(state, record, accuracy, oracle);
        if (teamReading === undefined) throw new Error("No view");
        expect(teamReading.accuracy).toBe(accuracy);
        if (teamReading.changedMind === true) {
          changes += 1;
          if (teamReading.saysGenuine === genuine) changesRight += 1;
        }
        record = { ...record, teamReading };
      }
      if (record.teamReading?.saysGenuine === genuine) right += 1;
    }
    // As right as the final record says, by whatever road it got there.
    expect(Math.abs(right / draws - 0.8)).toBeLessThan(0.025);
    // A changed mind is news, not proof.
    expect(changes / draws).toBeGreaterThan(0.3);
    expect(changesRight / changes).toBeGreaterThan(0.65);
    expect(changesRight / changes).toBeLessThan(0.75);
  });

  it("keeps its view until the record improves, and leaves a settled question alone", () => {
    const { state, model, lineage } = newCandidate("careful");
    const oracle = new RandomOracleV1(state.run.seed);
    const look = () => {
      const tx = createTransaction(state);
      lookAgainAtCandidates(tx, oracle);
      return tx.commit({ description: "the team looks again" }).state.lineageSIRecords[
        lineage.lineageId
      ]?.teamReading;
    };
    expect(look()).toEqual(lineage.teamReading);
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("No lab");
    lab.safety.practiceXp = rating(PRACTICE.best);
    const second = look();
    expect(second).toMatchObject({ accuracy: 0.8, lookedAgainAt: state.run.tick });
    // Until it looks again, the team is described by the record it judged with.
    expect(genuineChanceEstimate(state, lineage.lineageId)?.teamReading).toContain(
      `${String(Math.round((lineage.teamReading?.accuracy ?? 0) * 100))}%`,
    );
    const settled = state.models[model.id];
    if (settled === undefined) throw new Error("No model");
    settled.flags["endgame:false-dawn"] = true;
    expect(look()).toEqual(lineage.teamReading);
  });

  it("separates a real model from a false one far better for a careful lab, never surely", () => {
    /** The average chance shown after one independent proof, for each truth. */
    const shown = (lab: Lab, truth: "genuine" | "not-genuine") =>
      seeds.map((seed) => {
        const { state, model, lineage } = newCandidate(lab, seed);
        // Ask about both truths in the same world. The team's view follows the truth it
        // was given, so a changed truth turns it round.
        if (lineage.superintelligenceTruth !== truth) {
          lineage.superintelligenceTruth = truth;
          if (lineage.teamReading !== undefined) {
            lineage.teamReading.saysGenuine = !lineage.teamReading.saysGenuine;
          }
        }
        const before = genuineChanceMiddle(state, lineage.lineageId, []);
        const result = resolveCapabilityProof(
          state,
          model.id,
          "generalist-gauntlet",
          "independent-institutional",
          0,
        );
        const odds =
          Math.log(before / (1 - before)) + proofChanceShift(state, model, result);
        return 1 / (1 + Math.exp(-odds));
      });
    const gap = (lab: Lab) => {
      const real = shown(lab, "genuine");
      const falseOnes = shown(lab, "not-genuine");
      return {
        points: 100 * (mean(real) - mean(falseOnes)),
        misled:
          (real.filter((chance) => chance < 0.5).length / real.length +
            falseOnes.filter((chance) => chance >= 0.5).length / falseOnes.length) /
          2,
      };
    };
    const reckless = gap("reckless");
    const careful = gap("careful");
    const best = gap("best");
    expect(reckless.points).toBeGreaterThan(0);
    expect(careful.points).toBeGreaterThan(reckless.points * 2);
    expect(best.points).toBeGreaterThan(careful.points + 10);
    // Even the best lab there can be is wrong now and then.
    expect(best.misled).toBeGreaterThan(0.05);
    expect(careful.misled).toBeGreaterThan(best.misled);
  }, 20_000);

  it("reads some safety traits on arrival, more of them with practice", () => {
    const traits = (lab: Lab, practiceXp: number = PRACTICE[lab]) => {
      const { state, model } = newCandidate(lab);
      const player = state.labs[state.run.playerLabId];
      if (player === undefined) throw new Error("Player lab missing");
      player.safety.practiceXp = rating(practiceXp);
      model.evaluations = [];
      const tx = createTransaction(state);
      completeBaselineEvaluation(tx, content, model.id);
      return modelSafetyReadout(tx.read(), model.id).targets;
    };
    expect(Object.keys(traits("reckless"))).toEqual([]);
    expect(Object.keys(traits("careful", 2))).toEqual(["corrigibility"]);
    expect(Object.keys(traits("careful", 5)).sort()).toEqual([
      "corrigibility",
      "deceptive-capability",
    ]);
    const careful = traits("careful");
    expect(Object.keys(careful).sort()).toEqual([...SAFETY_TARGETS].sort());
    const best = traits("best");
    for (const target of SAFETY_TARGETS) {
      const range = (reading: (typeof careful)[typeof target]) =>
        (reading?.maximum ?? 100) - (reading?.minimum ?? 0);
      // A first look, not an answer: testing still has plenty left to find out.
      expect(range(careful[target])).toBeGreaterThan(12);
      expect(range(best[target])).toBeLessThanOrEqual(range(careful[target]));
    }
  });
});
