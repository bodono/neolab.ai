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
import type { EvaluationId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { renderAiDialogue } from "../dialogue-registry.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const NOTE = "No independent evidence supports this claim yet.";

function notes(evaluation?: { readonly id: string; readonly independence: number }) {
  const state = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("fedcba9876543210fedcba9876543210"),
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
  model.evaluations = [];
  if (evaluation !== undefined) {
    const id = "evaluation:dialogue" as EvaluationId;
    state.evaluations[id] = {
      id,
      ownerLabId: model.ownerLabId,
      modelId: model.id,
      definitionId: contentId(evaluation.id),
      startedAt: state.run.tick,
      completedAt: state.run.tick,
      repeatIndex: 0,
      method: "fixture",
      independence: evaluation.independence,
      observations: [
        {
          target: "true-alignment",
          estimate: rating(60),
          confidence: "moderate",
          informationWeight: 1,
          errorRadius: 12,
        },
      ],
      anomalyIds: [],
    };
    model.evaluations.push(id);
  }
  return renderAiDialogue(state, model, 1, 0, "crisis-start").flatMap((line) =>
    (line.annotations ?? []).map(({ text }) => text),
  );
}

describe("the note about independent evidence", () => {
  it("stays until somebody outside the lab has tested the model", () => {
    expect(notes()).toContain(NOTE);
    expect(
      notes({ id: "base:evaluation.behavioural-red-team", independence: 0.5 }),
    ).toContain(NOTE);
    expect(
      notes({ id: "base:evaluation.external-audit", independence: 1 }),
    ).not.toContain(NOTE);
  });
});
