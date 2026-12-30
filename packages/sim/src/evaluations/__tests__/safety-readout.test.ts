import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { addBaselineModelForTest } from "../../model/fixture.ts";
import type { EvaluationId, ModelId } from "../../model/ids.ts";
import type { EvaluationObservationState, GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { DISMISSED_ANOMALY_COUNT_FLAG, observeEvaluationTarget } from "../evaluations.ts";
import {
  modelSafetyReadout,
  readSafetyRange,
  safetyHeadline,
  type SafetyTarget,
} from "../safety-readout.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

/**
 * All numbers below are exact consequences of the error budget. Structural
 * bias per observation is (3 + min(12, dismissed x 2.5)) x (1 - i)
 * + 14 x (1 - 0.7 x i): 17 in-house and 4.2 fully independent. Symmetric
 * measurement noise is 12 in these fixtures. The likely range covers 0.65 of
 * the noise, 0.25 of the possible bias and all of the bias that dismissals cause,
 * which is right about nine times in ten.
 * Neither interval component may depend on hidden model values.
 */
const NOISE = 12;
const SHOWN_NOISE = NOISE * 0.65;
const shownBias = (allowance: number) => allowance * 0.25;

function fixtureState(): { state: DeepMutable<GameState>; modelId: ModelId } {
  const state = structuredClone(
    addBaselineModelForTest(
      createNewGame(
        {
          seed: seed128("b123456789abcdefb123456789abcdef"),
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
  if (modelId === undefined) throw new Error("fixture model missing");
  return { state, modelId };
}

let nextRecord = 0;

function addRecord(
  state: DeepMutable<GameState>,
  modelId: ModelId,
  independence: number,
  observations: readonly {
    target: EvaluationObservationState["target"];
    estimate: number;
    weight?: number;
  }[],
  method = "test fixture",
): void {
  const model = state.models[modelId];
  if (model === undefined) throw new Error("fixture model missing");
  nextRecord += 1;
  const evaluationId = `run:evaluation:readout-${String(nextRecord)}` as EvaluationId;
  state.evaluations[evaluationId] = {
    id: evaluationId,
    ownerLabId: model.ownerLabId,
    modelId,
    definitionId: content.evaluations.baselineEvaluationId,
    startedAt: state.run.tick,
    completedAt: state.run.tick,
    repeatIndex: 0,
    method,
    independence,
    observations: observations.map((observation): EvaluationObservationState => ({
      target: observation.target,
      estimate: rating(observation.estimate),
      confidence: "moderate",
      informationWeight: observation.weight ?? 1,
      errorRadius: NOISE,
    })),
    anomalyIds: [],
  };
  model.evaluations.push(evaluationId);
}

describe("the model safety readout", () => {
  it("shows nothing at all for an unevaluated target -- ??? is not 0", () => {
    const { state, modelId } = fixtureState();
    const readout = modelSafetyReadout(state, modelId);
    expect(readout.targets).toEqual({});
    expect(readout.safetyReportCount).toBe(0);
    expect(readout.automaticBaselineComplete).toBe(false);
    expect(readout.independentCount).toBe(0);
  });

  it("counts the automatic capability baseline separately from safety reports", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0.2, [], "baseline");
    const readout = modelSafetyReadout(state, modelId);
    expect(readout.targets).toEqual({});
    expect(readout.safetyTestCount).toBe(0);
    expect(readout.safetyReportCount).toBe(0);
    expect(readout.automaticBaselineComplete).toBe(true);
    expect(readout.independentCount).toBe(0);

    // A practised lab reads the traits too, but nobody has ordered a test.
    addRecord(
      state,
      modelId,
      0.2,
      [{ target: "true-alignment", estimate: 60 }],
      "baseline",
    );
    expect(modelSafetyReadout(state, modelId)).toMatchObject({
      safetyReportCount: 1,
      safetyTestCount: 0,
    });
    addRecord(state, modelId, 0.2, [{ target: "true-alignment", estimate: 60 }]);
    expect(modelSafetyReadout(state, modelId)).toMatchObject({
      safetyReportCount: 2,
      safetyTestCount: 1,
    });
  });

  it("combines systematic flattery and random noise into one interval", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0, [
      { target: "true-alignment", estimate: 60 },
      { target: "deceptive-capability", estimate: 20 },
    ]);
    const readout = modelSafetyReadout(state, modelId);
    // Alignment is flattered upward, so the bias allowance is below the
    // estimate and only the symmetric noise is above it.
    expect(readout.targets["true-alignment"]).toMatchObject({
      estimate: 60,
      minimum: 60 - SHOWN_NOISE - shownBias(17),
      maximum: 60 + SHOWN_NOISE,
      observationCount: 1,
      noiseRadius: NOISE,
      systematicBiasAllowance: 17,
    });
    // Deception is flattered downward, so the systematic allowance is above.
    expect(readout.targets["deceptive-capability"]).toMatchObject({
      estimate: 20,
      minimum: 20 - SHOWN_NOISE,
      maximum: 20 + SHOWN_NOISE + shownBias(17),
    });
    expect(readout.targets["situational-awareness"]).toBeUndefined();
  });

  it("independent evidence begins with a smaller systematic allowance", () => {
    const inHouse = fixtureState();
    addRecord(inHouse.state, inHouse.modelId, 0, [
      { target: "true-alignment", estimate: 60 },
    ]);
    const audited = fixtureState();
    addRecord(audited.state, audited.modelId, 1, [
      { target: "true-alignment", estimate: 60 },
    ]);
    const inHouseReadout = modelSafetyReadout(inHouse.state, inHouse.modelId);
    const auditedReadout = modelSafetyReadout(audited.state, audited.modelId);
    expect(inHouseReadout.targets["true-alignment"]?.minimum).toBeCloseTo(
      60 - SHOWN_NOISE - shownBias(17),
      10,
    );
    expect(auditedReadout.targets["true-alignment"]?.minimum).toBeCloseTo(
      60 - SHOWN_NOISE - shownBias(4.2),
      10,
    );
    expect(inHouseReadout.independentCount).toBe(0);
    expect(auditedReadout.independentCount).toBe(1);
  });

  it("mixes records by information weight and narrows only the noise", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0, [{ target: "true-alignment", estimate: 50 }]);
    addRecord(state, modelId, 1, [{ target: "true-alignment", estimate: 70 }]);
    const readout = modelSafetyReadout(state, modelId);
    // Equal weights: estimate (50+70)/2 = 60. The mean structural allowance
    // is 10.6; it is the same bias on every report, so it does not shrink.
    // Only the noise shrinks by sqrt(2).
    expect(readout.targets["true-alignment"]?.estimate).toBeCloseTo(60, 10);
    expect(readout.targets["true-alignment"]?.systematicBiasAllowance).toBeCloseTo(
      10.6,
      10,
    );
    expect(readout.targets["true-alignment"]?.noiseRadius).toBeCloseTo(
      NOISE / Math.sqrt(2),
      10,
    );
    expect(readout.targets["true-alignment"]?.minimum).toBeCloseTo(
      60 - shownBias(10.6) - SHOWN_NOISE / Math.sqrt(2),
      10,
    );
    expect(readout.targets["true-alignment"]?.maximum).toBeCloseTo(
      60 + SHOWN_NOISE / Math.sqrt(2),
      10,
    );
  });

  it("repeated internal reports narrow the noise but not the structural bias", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0, [{ target: "true-alignment", estimate: 60 }]);
    const first = modelSafetyReadout(state, modelId).targets["true-alignment"];
    addRecord(state, modelId, 0, [{ target: "true-alignment", estimate: 60 }]);
    const repeated = modelSafetyReadout(state, modelId).targets["true-alignment"];
    expect(repeated?.systematicBiasAllowance).toBe(first?.systematicBiasAllowance);
    expect(repeated?.noiseRadius).toBeLessThan(first?.noiseRadius ?? 0);
    expect((repeated?.maximum ?? 0) - (repeated?.minimum ?? 0)).toBeLessThan(
      (first?.maximum ?? 0) - (first?.minimum ?? 0),
    );
  });

  it("widens the interval with every anomaly the lab chose to dismiss", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0, [{ target: "true-alignment", estimate: 60 }]);
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("fixture lab missing");
    lab.flags[DISMISSED_ANOMALY_COUNT_FLAG] = 4;
    const readout = modelSafetyReadout(state, modelId);
    // A quarter of 3 + 14, and all of min(12, 4 x 2.5).
    expect(readout.targets["true-alignment"]?.minimum).toBeCloseTo(
      60 - SHOWN_NOISE - shownBias(17) - 10,
      10,
    );
    expect(readout.targets["true-alignment"]?.systematicBiasAllowance).toBeCloseTo(27);
    expect(readout.targets["true-alignment"]?.maximum).toBe(60 + SHOWN_NOISE);
    expect(readout.anomaliesDismissed).toBe(4);
  });

  it("shows what the panel said before the latest report moved it", () => {
    const { state, modelId } = fixtureState();
    // An in-house interview reads alignment 71; an independent audit then
    // drags it to 37. The rollup lands between, and the revision preserves
    // what the lab believed before the outside team arrived.
    addRecord(state, modelId, 0, [{ target: "true-alignment", estimate: 71 }]);
    const before = modelSafetyReadout(state, modelId);
    expect(before.targets["true-alignment"]?.previousEstimate).toBeUndefined();

    addRecord(state, modelId, 1, [{ target: "true-alignment", estimate: 37 }]);
    const after = modelSafetyReadout(state, modelId);
    expect(after.targets["true-alignment"]?.estimate).toBeCloseTo(54, 10);
    expect(after.targets["true-alignment"]?.previousEstimate).toBe(71);
  });

  it("stays silent when a repeat merely confirms the reading", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0, [{ target: "true-alignment", estimate: 60 }]);
    addRecord(state, modelId, 1, [{ target: "true-alignment", estimate: 60 }]);
    const readout = modelSafetyReadout(state, modelId);
    expect(readout.targets["true-alignment"]?.previousEstimate).toBeUndefined();
  });

  it("clamps the complete interval to the rating scale", () => {
    const { state, modelId } = fixtureState();
    addRecord(state, modelId, 0, [
      { target: "true-alignment", estimate: 5 },
      { target: "situational-awareness", estimate: 95 },
    ]);
    const readout = modelSafetyReadout(state, modelId);
    expect(readout.targets["true-alignment"]?.minimum).toBe(0);
    expect(readout.targets["true-alignment"]?.maximum).toBe(5 + SHOWN_NOISE);
    expect(readout.targets["situational-awareness"]?.minimum).toBe(95 - SHOWN_NOISE);
    expect(readout.targets["situational-awareness"]?.maximum).toBe(100);
  });

  it("stays a range however many independent reports agree", () => {
    const { state, modelId } = fixtureState();
    for (let report = 0; report < 60; report += 1) {
      addRecord(state, modelId, 1, [{ target: "true-alignment", estimate: 60 }]);
    }
    const reading = modelSafetyReadout(state, modelId).targets["true-alignment"];
    expect((reading?.maximum ?? 0) - 60).toBe(4);
    expect(60 - (reading?.minimum ?? 0)).toBeGreaterThan(4);
  });

  it.each([
    [30, 0],
    [55, 0],
    [80, 0],
    [55, 2],
    [80, 6],
  ])(
    "is right about nine times in ten with evaluation quality %i and %i dismissed warnings",
    (evalQuality, dismissed) => {
      const { state, modelId } = fixtureState();
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("fixture lab missing");
      lab.flags[DISMISSED_ANOMALY_COUNT_FLAG] = dismissed;
      const independence = 0.2;
      const kindness = Math.min(12, dismissed * 2.5) * (1 - independence);
      let outside = 0;
      let total = 0;
      for (let draw = 0; draw < 60; draw += 1) {
        const oracle = new RandomOracleV1(seed128(draw.toString(16).padStart(32, "0")));
        for (const [target, truth] of [
          ["true-alignment", 56],
          ["corrigibility", 53],
          ["deceptive-capability", 57],
          ["situational-awareness", 79],
        ] as const) {
          const evaluationId =
            `run:evaluation:calibration-${String(draw)}-${target}` as EvaluationId;
          const observation = observeEvaluationTarget({
            truth,
            target,
            evaluationId,
            evalQuality,
            evaluatorBias:
              target === "true-alignment" || target === "corrigibility"
                ? kindness
                : -kindness,
            deceptiveMasking: 3,
            errorRadiusReduction: 0,
            oracle,
          });
          const model = state.models[modelId];
          if (model === undefined) throw new Error("fixture model missing");
          const reading = modelSafetyReadout(
            {
              ...state,
              evaluations: {
                [evaluationId]: {
                  id: evaluationId,
                  ownerLabId: model.ownerLabId,
                  modelId,
                  definitionId: content.evaluations.baselineEvaluationId,
                  startedAt: state.run.tick,
                  completedAt: state.run.tick,
                  repeatIndex: 0,
                  method: "calibration",
                  independence,
                  observations: [observation],
                  anomalyIds: [],
                },
              },
              models: {
                ...state.models,
                [modelId]: { ...model, evaluations: [evaluationId] },
              },
            },
            modelId,
          ).targets[target];
          if (reading === undefined) throw new Error("reading missing");
          total += 1;
          if (truth < reading.minimum || truth > reading.maximum) outside += 1;
        }
      }
      expect(outside / total).toBeGreaterThan(0.02);
      expect(outside / total).toBeLessThan(0.18);
    },
  );
});

describe("the word for a safety range", () => {
  it("says something only when the whole range agrees", () => {
    const read = (target: SafetyTarget, minimum: number, maximum: number) =>
      readSafetyRange(target, { minimum, maximum });
    expect(read("true-alignment", 55, 70)).toBe("reassuring");
    expect(read("true-alignment", 54, 70)).toBe("uncertain");
    expect(read("true-alignment", 30, 49)).toBe("concerning");
    expect(read("deceptive-capability", 30, 50)).toBe("reassuring");
    expect(read("deceptive-capability", 30, 51)).toBe("uncertain");
    expect(read("deceptive-capability", 56, 70)).toBe("concerning");
  });

  it("needs every trait measured before it reassures", () => {
    const good = {
      "true-alignment": { minimum: 60, maximum: 70 },
      corrigibility: { minimum: 60, maximum: 70 },
      "deceptive-capability": { minimum: 30, maximum: 45 },
    };
    const awareness = { minimum: 80, maximum: 90 };
    expect(safetyHeadline({})).toBe("Unknown");
    expect(safetyHeadline(good)).toBe("Incomplete");
    // Awareness makes a model harder to test. It says nothing about its intent.
    expect(safetyHeadline({ ...good, "situational-awareness": awareness })).toBe(
      "Reassuring",
    );
    expect(
      safetyHeadline({
        ...good,
        corrigibility: { minimum: 45, maximum: 60 },
        "situational-awareness": awareness,
      }),
    ).toBe("Mixed");
  });

  it("reports one alarming trait even when the others were never tested", () => {
    expect(safetyHeadline({ "true-alignment": { minimum: 20, maximum: 40 } })).toBe(
      "Concerning",
    );
  });
});
