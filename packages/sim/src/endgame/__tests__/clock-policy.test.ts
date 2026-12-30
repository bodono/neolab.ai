import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type ContentId,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import {
  createEndgamePlaytestState,
  ENDGAME_SUPPRESS_RESEARCH_DIRECTIONS_FLAG,
} from "../../developer/scenarios.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import {
  completeEvaluationProject,
  startEvaluation,
} from "../../evaluations/evaluations.ts";
import type { ModelId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { cashMillions, gpuCount, rating } from "../../model/units.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { advancePaperRace } from "../../research/papers.ts";
import { advanceResearch, researchPointsForNextLevel } from "../../research/research.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { crisisHoldsLabBusiness, crisisHoldsModelWarning } from "../clock-policy.ts";

const content = validateCompiledContent(rawBundle);
const PAPER = contentId("base:paper.backpropagation");

type Stage = "crisis" | "ordinary";

/** The same lab twice: with a live candidate, and with no crisis at all. */
function lab(stage: Stage): DeepMutable<GameState> {
  const state = structuredClone(
    createEndgamePlaytestState(content, "endgame-disputed-proof"),
  ) as DeepMutable<GameState>;
  if (stage === "ordinary") state.endgame = { stage: "inactive" };
  return state;
}

function playerLab(state: DeepMutable<GameState>) {
  const found = state.labs[state.run.playerLabId];
  if (found === undefined) throw new Error("Lab missing");
  return found;
}

/** Only this paper breaks through, and every detection succeeds. */
const oracle: RandomOracle = {
  uniform: (key) => (key.segments.includes(PAPER) ? 0 : 0.999_999),
  integer: (_key, minimum) => minimum,
  triangular: (_key, _minimum, mode) => mode,
  weighted: (_key, weights) => Object.keys(weights).sort()[0] as never,
  shuffle: (_key, values) => [...values],
};
const alwaysDetect: RandomOracle = { ...oracle, uniform: () => 0 };

/** The lab's newest model, which it neither serves nor builds on yet. */
function otherModel(state: DeepMutable<GameState>): ModelId {
  const { commercialModelId } = playerLab(state).models;
  const source =
    commercialModelId === undefined ? undefined : state.models[commercialModelId];
  if (source === undefined) throw new Error("No model to copy");
  const id = "run:model:test-unused" as ModelId;
  const copy = { ...structuredClone(source), id, displayName: "Unused" };
  delete copy.candidateArtifact;
  for (const attribute of Object.keys(copy.trueCapability)) {
    copy.trueCapability[attribute as keyof typeof copy.trueCapability] = rating(60);
  }
  state.models[id] = copy;
  playerLab(state).models.modelIds.push(id);
  return id;
}

describe("what a live candidate holds back", () => {
  it("covers the crisis from nomination to outcome and nothing else", () => {
    const stages = {
      "endgame-disputed-proof": true,
      "endgame-route-twist": true,
      "endgame-recovery": false,
      "endgame-multi-latent": false,
      endgame: false,
    } as const;
    for (const [id, held] of Object.entries(stages)) {
      const state = createEndgamePlaytestState(content, id as keyof typeof stages);
      expect(crisisHoldsLabBusiness(state), id).toBe(held);
      expect(
        projectGameView(state, content, {
          viewerLabId: state.run.playerLabId,
          intelligenceRatings: {},
          evidenceAccess: { evaluationIds: [], anomalyIds: [] },
        }).meta.labBusinessHeld,
        id,
      ).toBe(held);
    }
  });

  it.each<[Stage, boolean]>([
    ["ordinary", true],
    ["crisis", false],
  ])("%s weeks: a world-first paper stops the clock: %s", (stage, stops) => {
    const state = lab(stage);
    delete state.world.paperRace.discoveries[PAPER];
    for (const anyLab of Object.values(state.labs)) {
      anyLab.research.discoveredPaperIds = anyLab.research.discoveredPaperIds.filter(
        (id: ContentId) => id !== PAPER,
      );
    }
    for (const rival of Object.values(state.world.rivals)) {
      for (const level of Object.values(rival.paperLevels ?? {})) {
        level.level = rating(0);
      }
    }
    const tx = createTransaction(state);
    advancePaperRace(tx, content, oracle);
    const result = tx.commit({ description: "publish" });
    // The discovery itself happens either way. Only the interruption waits.
    expect(result.domainEvents).toContainEqual(
      expect.objectContaining({
        kind: "paper-discovered",
        paperId: PAPER,
        labId: state.run.playerLabId,
        worldFirst: true,
      }),
    );
    expect(result.autoPauseReasons.includes("paper-discovered")).toBe(stops);
  });

  it.each<[Stage, boolean]>([
    ["ordinary", true],
    ["crisis", false],
  ])("%s weeks: a research direction stops the clock: %s", (stage, stops) => {
    const state = lab(stage);
    const research = playerLab(state).research;
    delete playerLab(state).flags[ENDGAME_SUPPRESS_RESEARCH_DIRECTIONS_FLAG];
    research.pendingGenericAdvances = [];
    const threshold = Math.max(...content.research.rules.genericAdvanceThresholds);
    for (const [id, programme] of Object.entries(research.domains)) {
      research.genericAdvances[id as ContentId] = [];
      programme.level = rating(threshold - 1);
      programme.levelProgressRp =
        researchPointsForNextLevel(content, id as ContentId, threshold - 1) - 0.001;
    }
    const tx = createTransaction(state);
    advanceResearch(tx, content, state.run.playerLabId, oracle);
    const result = tx.commit({ description: "research" });
    expect(
      result.state.labs[state.run.playerLabId]?.research.pendingGenericAdvances.length,
    ).toBeGreaterThan(0);
    expect(result.autoPauseReasons.includes("research-direction")).toBe(stops);
  });

  it("holds warnings about models nobody uses, never about the candidate", () => {
    const state = lab("crisis");
    const unused = otherModel(state);
    if (!("candidateModelId" in state.endgame)) throw new Error("No candidate");
    expect(crisisHoldsModelWarning(state, unused)).toBe(true);
    expect(crisisHoldsModelWarning(state, state.endgame.candidateModelId)).toBe(false);
    const serving = playerLab(state).models.commercialModelId;
    if (serving === undefined) throw new Error("No commercial model");
    expect(crisisHoldsModelWarning(state, serving)).toBe(false);
    expect(crisisHoldsModelWarning(lab("ordinary"), unused)).toBe(false);
  });

  it.each<[Stage, "unused" | "candidate", boolean]>([
    ["ordinary", "unused", true],
    ["crisis", "unused", false],
    ["crisis", "candidate", true],
  ])(
    "%s weeks: a warning about the %s model stops the clock: %s",
    (stage, which, stops) => {
      const state = lab(stage);
      const own = playerLab(state);
      own.finance.cash = cashMillions(1_000_000);
      own.aura.spendable = 1_000;
      own.aura.lifetime = 1_000;
      for (const lot of own.compute.lots) lot.physicalCount = gpuCount(1_000_000);
      const modelId = which === "unused" ? otherModel(state) : own.models.currentModelId;
      const model = modelId === undefined ? undefined : state.models[modelId];
      if (model === undefined) throw new Error("Model missing");
      model.hiddenSafety.deceptiveIntent = rating(95);
      model.hiddenSafety.trueAlignment = rating(5);

      const tx = createTransaction(state);
      const projectId = startEvaluation(tx, content, {
        labId: state.run.playerLabId,
        modelId: model.id,
        definitionId: contentId("base:evaluation.alignment-interview"),
      });
      const setProject = (status: "active" | "completed") => {
        tx.update((draft) => {
          const project = draft.projects[projectId];
          if (project === undefined) throw new Error("Project missing");
          project.status = status;
          project.startedAt = draft.run.tick;
          project.progress = 1;
        });
      };
      setProject("active");
      completeEvaluationProject(tx, content, projectId, alwaysDetect);
      setProject("completed");
      const result = tx.commit({ description: "evaluate" });
      expect(
        Object.values(result.state.anomalies).some((item) => item.modelId === model.id),
      ).toBe(true);
      expect(result.autoPauseReasons.includes("anomaly-detected")).toBe(stops);
    },
  );
});
