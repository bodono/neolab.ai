import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { finaliseEndedRun } from "../../engine/score.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { checkMandatorySafetyReview } from "../../evaluations/evaluations.ts";
import type { AnomalyId, EvaluationId, ModelId, ProjectId } from "../../model/ids.ts";
import type { GameState, ModelState, ProjectState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { modelIsShelved } from "../shelved.ts";

const content = validateCompiledContent(rawBundle);
const OLD = "run:model:test-old" as ModelId;

/** A lab with a model that it trained, replaced and never sold. */
function lab(inCrisis = false): DeepMutable<GameState> {
  const state = structuredClone(
    createEndgamePlaytestState(content, "endgame-disputed-proof"),
  ) as DeepMutable<GameState>;
  if (!inCrisis) state.endgame = { stage: "inactive" };
  const { models } = playerLab(state);
  const current =
    models.currentModelId === undefined ? undefined : state.models[models.currentModelId];
  if (current === undefined) throw new Error("No current model");
  const old: DeepMutable<ModelState> = {
    ...structuredClone(current),
    id: OLD,
    displayName: "Maude-22",
    accessLevel: 0,
    anomalies: [],
    evaluations: [],
    flags: {},
  };
  delete old.candidateArtifact;
  delete old.deployment.plannedPolicy;
  old.deployment.policy = "internal-only";
  old.deployment.irreversible = false;
  old.deployment.productisationRuns = { normal: 0, hardened: 0, rush: 0 };
  state.models[OLD] = old;
  models.modelIds.unshift(OLD);
  return state;
}

function playerLab(state: DeepMutable<GameState>) {
  const found = state.labs[state.run.playerLabId];
  if (found === undefined) throw new Error("Lab missing");
  return found;
}

function oldModel(state: DeepMutable<GameState>): DeepMutable<ModelState> {
  const model = state.models[OLD];
  if (model === undefined) throw new Error("Model missing");
  return model;
}

function addWarnings(state: DeepMutable<GameState>, count: number): void {
  for (let index = 0; index < count; index += 1) {
    const id = `run:anomaly:test-${String(index)}` as AnomalyId;
    state.anomalies[id] = {
      id,
      ownerLabId: state.run.playerLabId,
      modelId: OLD,
      sourceEvaluationId: "run:evaluation:test" as EvaluationId,
      underlyingCase: "alignment",
      observationCount: 1,
      createdAt: state.run.tick,
      trueSeverity: rating(95),
      observedSeverity: rating(95),
      status: "unresolved",
    };
    oldModel(state).anomalies.push(id);
  }
}

function addWork(
  state: DeepMutable<GameState>,
  payload: Partial<ProjectState["payload"]>,
  status: ProjectState["status"],
): void {
  const id = "run:project:test" as ProjectId;
  state.projects[id] = {
    id,
    ownerLabId: state.run.playerLabId,
    status,
    payload,
  } as unknown as DeepMutable<ProjectState>;
}

describe("a model on the shelf", () => {
  it("is one the lab replaced, whether it was ever on sale or not", () => {
    expect(modelIsShelved(lab(), OLD)).toBe(true);
    // A newer model serves the customers now, so nobody uses this one.
    const sold = lab();
    oldModel(sold).deployment.productisationRuns.normal = 1;
    oldModel(sold).deployment.policy = "guarded-api";
    expect(modelIsShelved(sold, OLD)).toBe(true);
  });

  it.each<[string, (state: DeepMutable<GameState>) => void]>([
    [
      "it is the current model",
      (state) => (playerLab(state).models.currentModelId = OLD),
    ],
    ["it is on sale", (state) => (playerLab(state).models.commercialModelId = OLD)],
    [
      "nothing newer exists, because its own first test is running",
      (state) => {
        const { models } = playerLab(state);
        models.modelIds = [...models.modelIds.filter((id) => id !== OLD), OLD];
      },
    ],
    [
      "its weights are public",
      (state) => (oldModel(state).deployment.policy = "weights-release"),
    ],
    [
      "a launch is planned",
      (state) => (oldModel(state).deployment.plannedPolicy = "guarded-api"),
    ],
    [
      "it might be the one",
      (state) => {
        const candidate = Object.values(state.models).find(
          (model) => model?.candidateArtifact !== undefined,
        );
        if (candidate?.candidateArtifact === undefined) throw new Error("No candidate");
        oldModel(state).candidateArtifact = structuredClone(candidate.candidateArtifact);
      },
    ],
    [
      "a new model is being trained from it",
      (state) => addWork(state, { kind: "training", parentModelId: OLD }, "queued"),
    ],
    [
      "it is being made ready to sell",
      (state) => addWork(state, { kind: "productisation", modelId: OLD }, "active"),
    ],
    [
      "it belongs to a rival",
      (state) => {
        const rival = Object.keys(state.labs).find((id) => id !== state.run.playerLabId);
        oldModel(state).ownerLabId = rival as ModelState["ownerLabId"];
      },
    ],
  ])("is not on the shelf when %s", (_reason, change) => {
    const state = lab();
    change(state);
    expect(modelIsShelved(state, OLD)).toBe(false);
  });

  it("asks nothing about a model that was shut down, however close it came", () => {
    const state = lab();
    const candidate = Object.values(state.models).find(
      (model) => model?.candidateArtifact !== undefined,
    );
    if (candidate?.candidateArtifact === undefined) throw new Error("No candidate");
    const old = oldModel(state);
    old.candidateArtifact = {
      ...structuredClone(candidate.candidateArtifact),
      lifecycle: "verified-destroyed",
    };
    expect(modelIsShelved(state, OLD)).toBe(true);
    // The public still has a copy of this one.
    old.deployment.irreversible = true;
    old.deployment.policy = "weights-release";
    expect(modelIsShelved(state, OLD)).toBe(false);
  });

  it("goes back on the shelf when the work on it ends", () => {
    const state = lab();
    addWork(state, { kind: "training", parentModelId: OLD }, "completed");
    expect(modelIsShelved(state, OLD)).toBe(true);
  });

  it.each([
    ["on the shelf", true],
    ["in use", false],
  ])("forces no safety review while %s: %s", (_label, shelved) => {
    const state = lab();
    addWarnings(state, content.evaluations.investigation.forcedEventCount);
    if (!shelved) playerLab(state).models.currentModelId = OLD;
    const tx = createTransaction(state);
    checkMandatorySafetyReview(tx, content, OLD);
    const forced =
      tx.read().models[OLD]?.flags["mandatory-event:three-severe-anomalies"] === true;
    expect(forced).toBe(!shelved);
  });

  it("costs no points at the end, because the game said it needed no answer", () => {
    const penalties = (inUse: boolean): number => {
      const state = lab(true);
      addWarnings(state, 1);
      if (inUse) playerLab(state).models.currentModelId = OLD;
      state.run.status = "lost";
      state.run.endingId = contentId("base:ending.rival-ascendance");
      const tx = createTransaction(state);
      finaliseEndedRun(tx, content);
      return tx
        .read()
        .score.entries.filter(
          (entry) =>
            entry.explanationKey === "score.safety.penalty.unresolved-severe-anomaly",
        ).length;
    };
    expect(penalties(true)).toBe(1);
    expect(penalties(false)).toBe(0);
  });

  it("tells the page which warnings need no answer", () => {
    const state = lab();
    addWarnings(state, 1);
    const shelved = () =>
      projectGameView(state, content, {
        viewerLabId: state.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: {
          evaluationIds: [],
          anomalyIds: Object.keys(state.anomalies),
        },
      }).models.cards.find(({ modelId }) => modelId === OLD)?.anomalies[0]?.shelved;
    expect(shelved()).toBe(true);
    playerLab(state).models.currentModelId = OLD;
    expect(shelved()).toBe(false);
  });
});
