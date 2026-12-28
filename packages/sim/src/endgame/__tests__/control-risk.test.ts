import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import type { EvaluationId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import {
  controlRiskEstimator,
  launchHopesEstimator,
  type ControlRiskLevel,
} from "../control-risk.ts";
import { DEPLOYMENT_MODE_RULES } from "../resolution.ts";

const content = validateCompiledContent(rawBundle);
const LEVELS: readonly ControlRiskLevel[] = ["low", "medium", "severe"];
const SAFETY_TRAITS = [
  "true-alignment",
  "corrigibility",
  "deceptive-capability",
  "situational-awareness",
] as const;

function crisis(): DeepMutable<GameState> {
  return structuredClone(
    createEndgamePlaytestState(content, "endgame-disputed-proof"),
  ) as DeepMutable<GameState>;
}

function candidate(state: DeepMutable<GameState>) {
  if (!("candidateModelId" in state.endgame)) throw new Error("No candidate");
  const model = state.models[state.endgame.candidateModelId];
  if (model === undefined) throw new Error("Candidate missing");
  return model;
}

/** An evaluation that reads every safety trait as safe, or as dangerous. */
function measure(
  state: DeepMutable<GameState>,
  options: {
    readonly safe: boolean;
    readonly radius: number;
    readonly traits?: readonly (typeof SAFETY_TRAITS)[number][];
  },
): void {
  const model = candidate(state);
  const id =
    `evaluation:test-${String(Object.keys(state.evaluations).length)}` as EvaluationId;
  state.evaluations[id] = {
    id,
    ownerLabId: state.run.playerLabId,
    modelId: model.id,
    definitionId: contentId("base:evaluation.alignment-interview"),
    startedAt: tick(0),
    completedAt: state.run.tick,
    repeatIndex: 0,
    method: "test",
    independence: 1,
    observations: (options.traits ?? SAFETY_TRAITS).map((target) => {
      const goodWhenHigh = target === "true-alignment" || target === "corrigibility";
      return {
        target,
        estimate: rating(options.safe === goodWhenHigh ? 95 : 5),
        errorRadius: options.radius,
        confidence: "strong" as const,
        informationWeight: 1,
      };
    }),
    anomalyIds: [],
  };
  model.evaluations.push(id);
}

function withDefences(state: DeepMutable<GameState>, strength: number): void {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Lab missing");
  lab.safety.practicalControlStrength = rating(strength);
  lab.safety.securityPosture = rating(strength);
  lab.safety.evalQuality = rating(strength);
}

function risk(state: GameState, id: keyof typeof DEPLOYMENT_MODE_RULES = "deploy-now") {
  const estimate = controlRiskEstimator(state, content)?.({ id, fitScore: 50 });
  if (estimate === undefined) throw new Error("No estimate");
  return estimate;
}

function width(state: GameState): number {
  const { lowest, highest } = risk(state);
  return LEVELS.indexOf(highest) - LEVELS.indexOf(lowest);
}

describe("can we stop it?", () => {
  it("has no answer before a candidate is nominated", () => {
    expect(
      controlRiskEstimator(createEndgamePlaytestState(content, "endgame"), content),
    ).toBeUndefined();
  });

  it("is widest with no evidence and narrows as the traits are measured", () => {
    const unknown = crisis();
    expect(risk(unknown).traitsMeasured).toBe(0);
    expect(width(unknown)).toBeGreaterThan(0);

    const partly = structuredClone(unknown);
    measure(partly, { safe: false, radius: 3, traits: ["corrigibility"] });
    expect(risk(partly)).toMatchObject({ traitsMeasured: 1, traitsTotal: 4 });

    const measured = structuredClone(unknown);
    measure(measured, { safe: false, radius: 3 });
    expect(risk(measured).traitsMeasured).toBe(4);
    expect(width(measured)).toBeLessThan(width(unknown));
  });

  it("follows what was measured, not the hidden truth", () => {
    const state = crisis();
    measure(state, { safe: true, radius: 3 });
    const before = Object.keys(DEPLOYMENT_MODE_RULES).map((id) =>
      risk(state, id as keyof typeof DEPLOYMENT_MODE_RULES),
    );
    const model = candidate(state);
    model.hiddenSafety.trueAlignment = rating(0);
    model.hiddenSafety.corrigibility = rating(0);
    model.hiddenSafety.deceptiveIntent = rating(100);
    model.hiddenSafety.deceptiveCapability = rating(100);
    model.hiddenSafety.situationalAwareness = rating(100);
    const lineage = state.lineageSIRecords[model.lineageId];
    if (lineage === undefined) throw new Error("Lineage missing");
    lineage.superintelligenceTruth = "not-genuine";
    if (model.measuredCapability === undefined) throw new Error("Not measured");
    for (const key of Object.keys(model.trueCapability)) {
      model.trueCapability[key as keyof typeof model.trueCapability] = rating(1);
    }
    expect(
      Object.keys(DEPLOYMENT_MODE_RULES).map((id) =>
        risk(state, id as keyof typeof DEPLOYMENT_MODE_RULES),
      ),
    ).toEqual(before);
  });

  it("is worse for a model measured as dangerous, and for a lab with weak defences", () => {
    const ready = crisis();
    withDefences(ready, 85);
    const safe = structuredClone(ready);
    measure(safe, { safe: true, radius: 3 });
    const dangerous = structuredClone(ready);
    measure(dangerous, { safe: false, radius: 3 });
    const route = "fortress-contained-pilot";
    expect(LEVELS.indexOf(risk(dangerous, route).lowest)).toBeGreaterThan(
      LEVELS.indexOf(risk(safe, route).highest),
    );
    const undefended = structuredClone(safe);
    withDefences(undefended, 0);
    expect(LEVELS.indexOf(risk(undefended).highest)).toBeGreaterThan(
      LEVELS.indexOf(risk(safe).highest),
    );
  });

  it("always names a risk, however good or bad the lab's position", () => {
    for (const safe of [true, false]) {
      const state = crisis();
      measure(state, { safe, radius: 0 });
      withDefences(state, safe ? 100 : 0);
      for (const id of Object.keys(DEPLOYMENT_MODE_RULES)) {
        const estimate = risk(state, id as keyof typeof DEPLOYMENT_MODE_RULES);
        expect(["Low", "Medium", "Severe"]).toContain(estimate.label.split(" ")[0]);
        expect(LEVELS).toContain(estimate.lowest);
      }
    }
  });
});

function hopes(
  state: GameState,
  programme = { readiness: 70, demonstrationDifficulty: 55 },
) {
  const estimate = launchHopesEstimator(state, content)?.(
    { id: "restricted-scientific-pilot", fitScore: 50 },
    programme,
  );
  if (estimate === undefined) throw new Error("No estimate");
  return estimate;
}

describe("will it work with us, and will it do good?", () => {
  it("cannot say how a model nobody has tested will behave", () => {
    expect(hopes(crisis()).cooperation).toBe("Too little is known");
  });

  it("follows what was measured about the model", () => {
    const safe = crisis();
    measure(safe, { safe: true, radius: 3 });
    expect(hopes(safe).cooperation).toBe("Likely");
    const dangerous = crisis();
    measure(dangerous, { safe: false, radius: 3 });
    expect(hopes(dangerous).cooperation).toBe("Unlikely");
  });

  it("does not leak how the model really feels", () => {
    const state = crisis();
    measure(state, { safe: true, radius: 3 });
    const before = hopes(state);
    const model = candidate(state);
    model.hiddenSafety.trueAlignment = rating(0);
    model.hiddenSafety.corrigibility = rating(0);
    model.hiddenSafety.deceptiveIntent = rating(100);
    expect(hopes(state)).toEqual(before);
  });

  it("rests the benefit on the model's quality and the programme's readiness", () => {
    const state = crisis();
    const model = candidate(state);
    model.reliability = rating(95);
    model.productQuality = rating(95);
    const ready = hopes(state, { readiness: 95, demonstrationDifficulty: 45 });
    expect(ready.benefit).toBe("Likely");
    expect(ready.benefitRestsOn).toEqual(
      expect.arrayContaining(["Readiness 95", "Reliability 95", "Product quality 95"]),
    );
    model.reliability = rating(5);
    model.productQuality = rating(5);
    expect(hopes(state, { readiness: 5, demonstrationDifficulty: 90 }).benefit).toBe(
      "Unlikely",
    );
  });
});
