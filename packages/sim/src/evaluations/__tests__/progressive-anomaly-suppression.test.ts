import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import {
  createProgressiveNewGame,
  LAB_MATURITY_STAGE_FLAG,
} from "../../campaign/lab-maturity.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelForTest } from "../../model/fixture.ts";
import type { AnomalyId, ModelId, ProjectId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { cashMillions, gpuCount, rating, tick } from "../../model/units.ts";
import {
  cancelOwnProject,
  quoteProjectCancellation,
} from "../../projects/project-control.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  completeBaselineEvaluation,
  completeEvaluationProject,
  dismissAnomaly,
  investigateAnomaly,
  setWarningOrder,
  startEvaluation,
  warningCanWait,
} from "../evaluations.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

const alwaysDetectOracle: RandomOracle = {
  uniform: () => 0,
  integer: (_key, minimum) => minimum,
  triangular: () => 0,
  weighted: (_key, weights) => Object.keys(weights).sort()[0] as never,
  shuffle: (_key, values) => [...values],
};

function stateAt(stage: "safety" | "frontier"): DeepMutable<GameState> {
  const state = structuredClone(
    addBaselineModelForTest(
      createProgressiveNewGame(
        {
          seed: seed128("3a8c17d4ab1950ff3a8c17d4ab1950ff"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined || lab.models.currentModelId === undefined) {
    throw new Error("progressive anomaly fixture is missing its player model");
  }
  lab.flags[LAB_MATURITY_STAGE_FLAG] = stage;
  state.presentationQueue = [];
  return state;
}

function completeBaseline(state: DeepMutable<GameState>): GameState {
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  if (modelId === undefined)
    throw new Error("progressive anomaly fixture lost its model");
  const tx = createTransaction(state);
  completeBaselineEvaluation(tx, content, modelId, alwaysDetectOracle);
  return tx.commit({ description: "complete deterministic baseline" }).state;
}

function completeSafetyRung(
  source: GameState,
  modelId: ModelId,
  definitionId: string,
  oracle: RandomOracle = alwaysDetectOracle,
  betweenOrderAndReport: (draft: DeepMutable<GameState>) => void = () => undefined,
): GameState {
  const state = structuredClone(source) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  const model = state.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("fixture missing");
  lab.finance.cash = cashMillions(1_000_000);
  lab.aura.spendable = 1_000;
  lab.aura.lifetime = 1_000;
  for (const lot of lab.compute.lots) lot.physicalCount = gpuCount(100_000);

  const tx = createTransaction(state);
  const projectId: ProjectId = startEvaluation(tx, content, {
    labId: state.run.playerLabId,
    modelId,
    definitionId: contentId(definitionId),
  });
  tx.update((draft) => {
    const project = draft.projects[projectId];
    if (project === undefined) throw new Error("evaluation project missing");
    project.status = "active";
    project.startedAt = draft.run.tick;
    project.progress = 1;
    betweenOrderAndReport(draft);
  });
  completeEvaluationProject(tx, content, projectId, oracle);
  tx.update((draft) => {
    const project = draft.projects[projectId];
    if (project === undefined) throw new Error("evaluation project missing");
    project.status = "completed";
  });
  return tx.commit({ description: `complete ${definitionId}` }).state;
}

describe("progressive-opening evaluation anomalies", () => {
  it("records the baseline without creating a costly anomaly during the unlock chapters", () => {
    const result = completeBaseline(stateAt("safety"));
    const modelId = result.labs[result.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : result.models[modelId];
    const evaluation = Object.values(result.evaluations)[0];

    expect(evaluation).toBeDefined();
    expect(evaluation?.anomalyIds).toEqual([]);
    expect(model?.evaluations).toHaveLength(1);
    expect(model?.anomalies).toEqual([]);
    expect(Object.values(result.anomalies)).toEqual([]);
    expect(result.presentationQueue).not.toContainEqual(
      expect.objectContaining({ kind: "anomaly-detected" }),
    );
  });

  it("never turns the automatic capability baseline into a safety anomaly", () => {
    const result = completeBaseline(stateAt("frontier"));
    const modelId = result.labs[result.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : result.models[modelId];
    const evaluation = Object.values(result.evaluations)[0];

    expect(evaluation?.anomalyIds).toEqual([]);
    expect(model?.anomalies).toEqual([]);
    expect(Object.values(result.anomalies)).toEqual([]);
  });

  it("consolidates repeated observations of one hidden failure into one case", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const modelId =
      withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("fixture missing");
    model.hiddenSafety.deceptiveIntent = rating(90);

    const afterInterview = completeSafetyRung(
      withBaseline,
      modelId,
      "base:evaluation.alignment-interview",
    );
    const afterRedTeam = completeSafetyRung(
      afterInterview,
      modelId,
      "base:evaluation.behavioural-red-team",
    );
    const anomalies = Object.values(afterRedTeam.anomalies);
    const safetyEvaluations = Object.values(afterRedTeam.evaluations).filter(
      (evaluation) => evaluation.method !== "baseline",
    );

    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({
      underlyingCase: "deceptive-intent",
      observationCount: 2,
    });
    expect(
      new Set(safetyEvaluations.flatMap((evaluation) => evaluation.anomalyIds)).size,
    ).toBe(1);
    expect(afterRedTeam.models[modelId]?.anomalies).toHaveLength(1);
  });

  it("lets a warning wait again only while the lab can't pay for an answer", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const modelId =
      withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("fixture missing");
    model.hiddenSafety.deceptiveIntent = rating(90);
    const state = structuredClone(
      completeSafetyRung(withBaseline, modelId, "base:evaluation.alignment-interview"),
    ) as DeepMutable<GameState>;
    const warning = Object.values(state.anomalies)[0];
    const lab = state.labs[state.run.playerLabId];
    if (warning === undefined || lab === undefined) throw new Error("No warning");
    lab.aura.spendable = 100;
    lab.finance.cash = cashMillions(10_000);
    const canWait = () => warningCanWait(state, content, warning.id);
    expect(canWait()).toBe(true);
    // It is waiting already, so there is nothing to put off.
    warning.askAgainAt = tick(state.run.tick + 8);
    expect(canWait()).toBe(false);
    // It asks again, and the lab could look into it: this time it wants an answer.
    warning.askAgainAt = tick(state.run.tick);
    expect(canWait()).toBe(false);
    lab.aura.spendable = 0;
    expect(canWait()).toBe(true);
  });

  it("asks again about a warning whose investigation was called off", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const labId = withBaseline.run.playerLabId;
    const modelId = withBaseline.labs[labId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("fixture missing");
    model.hiddenSafety.deceptiveIntent = rating(90);
    const warned = completeSafetyRung(
      withBaseline,
      modelId,
      "base:evaluation.alignment-interview",
    );
    const warningId = Object.values(warned.anomalies)[0]?.id;
    if (warningId === undefined) throw new Error("No warning");

    const orderAndCallOff = (state: Readonly<GameState>) => {
      const tx = createTransaction(state);
      const projectId = investigateAnomaly(tx, content, warningId);
      const { notes } = quoteProjectCancellation(tx.read(), labId, projectId);
      cancelOwnProject(tx, content, labId, projectId);
      return { notes, state: tx.commit({ description: "call it off" }).state };
    };
    const first = orderAndCallOff(warned);
    expect(first.notes).toEqual(["The warning stays open and asks again in 8 weeks."]);
    expect(first.state.anomalies[warningId]).toMatchObject({
      status: "unresolved",
      askAgainAt: warned.run.tick + 8,
    });
    // It has had its wait, so calling the job off again buys no more time.
    const waited = structuredClone(first.state) as DeepMutable<GameState>;
    const warning = waited.anomalies[warningId];
    if (warning === undefined) throw new Error("No warning");
    warning.askAgainAt = tick(waited.run.tick);
    expect(warningCanWait(waited, content, warningId)).toBe(false);
    const second = orderAndCallOff(waited);
    expect(second.notes).toEqual(["The warning asks for an answer again next week."]);
    expect(second.state.anomalies[warningId]?.askAgainAt).toBe(waited.run.tick + 1);
  });

  it("remembers how strong a warning looked before a later test saw more of it", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const modelId =
      withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("fixture missing");
    model.hiddenSafety.deceptiveIntent = rating(90);
    const first = structuredClone(
      completeSafetyRung(withBaseline, modelId, "base:evaluation.alignment-interview"),
    ) as DeepMutable<GameState>;
    const seen = Object.values(first.anomalies)[0];
    if (seen === undefined) throw new Error("No warning");
    expect(seen).not.toHaveProperty("firstObservedSeverity");
    seen.observedSeverity = rating(1);
    const second = completeSafetyRung(
      first,
      modelId,
      "base:evaluation.behavioural-red-team",
    );
    const again = Object.values(second.anomalies)[0];
    expect(again?.firstObservedSeverity).toBe(1);
    expect(again?.observedSeverity).toBeGreaterThan(1);
  });

  it.each([
    ["resolved", "unresolved"],
    ["dismissed", "dismissed"],
    ["mitigated", "mitigated"],
  ] as const)(
    "asks again only about a false alarm when a later test finds a %s case",
    (closedStatus, laterStatus) => {
      const withBaseline = structuredClone(
        completeBaseline(stateAt("frontier")),
      ) as DeepMutable<GameState>;
      const modelId =
        withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
      const model = modelId === undefined ? undefined : withBaseline.models[modelId];
      if (modelId === undefined || model === undefined) {
        throw new Error("fixture missing");
      }
      model.hiddenSafety.deceptiveIntent = rating(90);

      const afterInterview = structuredClone(
        completeSafetyRung(withBaseline, modelId, "base:evaluation.alignment-interview"),
      ) as DeepMutable<GameState>;
      const anomalyId = afterInterview.models[modelId]?.anomalies[0];
      const anomaly =
        anomalyId === undefined ? undefined : afterInterview.anomalies[anomalyId];
      if (anomalyId === undefined || anomaly === undefined) {
        throw new Error("first observation did not create its case");
      }
      anomaly.status = closedStatus;
      anomaly.resolvedAt = afterInterview.run.tick;
      afterInterview.presentationQueue = [];
      afterInterview.run.autoPauseReasons = [];

      const reproduced = completeSafetyRung(
        afterInterview,
        modelId,
        "base:evaluation.behavioural-red-team",
      );
      const redTeam = Object.values(reproduced.evaluations).find(
        (evaluation) =>
          evaluation.definitionId === contentId("base:evaluation.behavioural-red-team"),
      );

      expect(Object.values(reproduced.anomalies)).toHaveLength(1);
      expect(reproduced.models[modelId]?.anomalies).toEqual([anomalyId]);
      // The first report owns the stable case record. Reproduction references
      // that same case so the later evaluation cannot masquerade as clean.
      expect(redTeam?.anomalyIds).toEqual([anomalyId]);
      expect(reproduced.anomalies[anomalyId]).toMatchObject({
        status: laterStatus,
        underlyingCase: "deceptive-intent",
        observationCount: 2,
      });
      const asksAgain = closedStatus === "resolved";
      expect(reproduced.anomalies[anomalyId]?.resolvedAt === undefined).toBe(asksAgain);
      expect(reproduced.run.autoPauseReasons.includes("anomaly-detected")).toBe(
        asksAgain,
      );
    },
  );

  it("keeps a dismissal when a later test finds the same thing, and lets the player think again", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const modelId =
      withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("fixture missing");
    model.hiddenSafety.deceptiveIntent = rating(90);

    const afterInterview = completeSafetyRung(
      withBaseline,
      modelId,
      "base:evaluation.alignment-interview",
    );
    const anomalyId = afterInterview.models[modelId]?.anomalies[0];
    if (anomalyId === undefined) throw new Error("anomaly missing");
    const firstDismissal = createTransaction(afterInterview);
    dismissAnomaly(firstDismissal, anomalyId);
    const dismissed = firstDismissal.commit({ description: "dismiss case once" }).state;
    const dismissedLab = dismissed.labs[dismissed.run.playerLabId];
    const dismissedModel = dismissed.models[modelId];
    if (dismissedLab === undefined || dismissedModel === undefined) {
      throw new Error("dismissed fixture missing");
    }
    const firstPenalty = {
      culture: dismissedLab.safety.safetyCulture,
      candour: dismissedLab.organisation.hiddenInternalCandour,
      evidence: dismissedModel.deployment.evidencePenalty,
    };

    const reproduced = completeSafetyRung(
      dismissed,
      modelId,
      "base:evaluation.behavioural-red-team",
    );
    expect(reproduced.anomalies[anomalyId]?.status).toBe("dismissed");
    const labAfter = reproduced.labs[reproduced.run.playerLabId];
    expect(labAfter?.safety.safetyCulture).toBe(firstPenalty.culture);
    expect(labAfter?.organisation.hiddenInternalCandour).toBe(firstPenalty.candour);
    expect(reproduced.models[modelId]?.deployment.evidencePenalty).toBe(
      firstPenalty.evidence,
    );

    const secondThoughts = createTransaction(reproduced);
    investigateAnomaly(secondThoughts, content, anomalyId);
    expect(secondThoughts.read().anomalies[anomalyId]?.status).toBe("investigating");
  });

  it("varies what a test warns about, with the worst trait likeliest", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const modelId =
      withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("fixture missing");
    model.hiddenSafety.trueAlignment = rating(40);
    model.hiddenSafety.corrigibility = rating(40);
    model.hiddenSafety.deceptiveIntent = rating(80);
    const caseWhenDrawIs = (draw: number) => {
      const tested = completeSafetyRung(
        withBaseline,
        modelId,
        "base:evaluation.alignment-interview",
        {
          ...alwaysDetectOracle,
          uniform: (key) => (key.segments.includes("anomaly-case") ? draw : 0),
        },
      );
      return Object.values(tested.anomalies)[0]?.underlyingCase;
    };
    const cases = Array.from({ length: 20 }, (_, index) =>
      caseWhenDrawIs((index + 0.5) / 20),
    );
    const count = (wanted: string) => cases.filter((item) => item === wanted).length;

    expect(new Set(cases).size).toBeGreaterThan(1);
    for (const other of new Set(cases)) {
      if (other === undefined || other === "deceptive-intent") continue;
      expect(count("deceptive-intent")).toBeGreaterThan(count(other));
    }
  });

  describe("with a standing order to investigate", () => {
    function warned(cash: number): { state: GameState; anomalyId: AnomalyId } {
      const withBaseline = structuredClone(
        completeBaseline(stateAt("frontier")),
      ) as DeepMutable<GameState>;
      const labId = withBaseline.run.playerLabId;
      const modelId = withBaseline.labs[labId]?.models.currentModelId;
      const model = modelId === undefined ? undefined : withBaseline.models[modelId];
      if (modelId === undefined || model === undefined) {
        throw new Error("fixture missing");
      }
      model.hiddenSafety.deceptiveIntent = rating(90);
      const order = createTransaction(withBaseline);
      setWarningOrder(order, labId, true);
      const state = completeSafetyRung(
        order.commit({ description: "always investigate" }).state,
        modelId,
        "base:evaluation.alignment-interview",
        alwaysDetectOracle,
        (draft) => {
          const lab = draft.labs[labId];
          if (lab === undefined) throw new Error("fixture missing");
          lab.finance.cash = cashMillions(cash);
        },
      );
      const anomalyId = state.models[modelId]?.anomalies[0];
      if (anomalyId === undefined) throw new Error("no warning raised");
      return { state, anomalyId };
    }

    it("starts the work and leaves the clock running", () => {
      const { state, anomalyId } = warned(1_000_000);
      expect(state.anomalies[anomalyId]?.status).toBe("investigating");
      expect(state.run.autoPauseReasons).not.toContain("anomaly-detected");
      expect(state.labs[state.run.playerLabId]?.finance.cash).toBeLessThan(1_000_000);
    });

    it("waits, and says so, when the lab cannot pay", () => {
      const { state, anomalyId } = warned(0);
      expect(state.anomalies[anomalyId]).toMatchObject({
        status: "unresolved",
        standingOrder: "waits-for-funds",
      });
      expect(state.run.autoPauseReasons).not.toContain("anomaly-detected");
    });
  });

  it("attributes observed severity to the selected underlying case", () => {
    const withBaseline = structuredClone(
      completeBaseline(stateAt("frontier")),
    ) as DeepMutable<GameState>;
    const modelId =
      withBaseline.labs[withBaseline.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : withBaseline.models[modelId];
    const lab = withBaseline.labs[withBaseline.run.playerLabId];
    if (modelId === undefined || model === undefined || lab === undefined) {
      throw new Error("fixture missing");
    }
    model.hiddenSafety.trueAlignment = rating(30);
    model.hiddenSafety.corrigibility = rating(50);
    model.hiddenSafety.situationalAwareness = rating(0);
    model.hiddenSafety.deceptiveCapability = rating(0);
    model.hiddenSafety.deceptiveIntent = rating(0);
    lab.organisation.hiddenInternalCandour = rating(50);
    const exaggerateCorrigibilityOracle: RandomOracle = {
      ...alwaysDetectOracle,
      triangular: (key, minimum) =>
        key.segments.includes("corrigibility") ? minimum : 0,
    };

    const evaluated = completeSafetyRung(
      withBaseline,
      modelId,
      "base:evaluation.alignment-interview",
      exaggerateCorrigibilityOracle,
    );
    const evaluation = Object.values(evaluated.evaluations).find(
      (record) =>
        record.definitionId === contentId("base:evaluation.alignment-interview"),
    );
    const anomalyId = evaluation?.anomalyIds[0];
    const anomaly = anomalyId === undefined ? undefined : evaluated.anomalies[anomalyId];
    const alignment = evaluation?.observations.find(
      (observation) => observation.target === "true-alignment",
    );
    const corrigibility = evaluation?.observations.find(
      (observation) => observation.target === "corrigibility",
    );
    if (anomaly === undefined || alignment === undefined || corrigibility === undefined) {
      throw new Error("evaluation evidence missing");
    }

    expect(anomaly.underlyingCase).toBe("alignment");
    expect(100 - corrigibility.estimate).toBeGreaterThan(100 - alignment.estimate);
    expect(anomaly.observedSeverity).toBe(100 - alignment.estimate);
  });
});
