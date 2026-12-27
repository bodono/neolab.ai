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
import type { GameState, ModelState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  claimHasIndependentSupport,
  proofDialogueMoment,
  renderAiDialogue,
} from "../dialogue-registry.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const NOTE = "No independent evidence supports this claim yet.";

function playerModel(): {
  readonly state: DeepMutable<GameState>;
  readonly model: DeepMutable<ModelState>;
} {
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
  return { state, model };
}

function notes(evaluation?: { readonly id: string; readonly independence: number }) {
  const { state, model } = playerModel();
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

  it("goes once outside examiners back the claim, and for no other proof", () => {
    const { state, model } = playerModel();
    const supported = (
      verifierId: string,
      resultId: string,
      modelId: string = model.id,
    ) =>
      claimHasIndependentSupport(
        {
          ...state,
          endgame: { capabilityProofHistory: [{ modelId, verifierId, resultId }] },
        } as unknown as GameState,
        model,
      );
    expect(supported("independent-institutional", "domain-confirmed")).toBe(true);
    expect(supported("independent-institutional", "disputed")).toBe(false);
    expect(supported("independent-institutional", "ambiguous")).toBe(false);
    expect(supported("blinded-internal", "broadly-confirmed")).toBe(false);
    expect(supported("independent-institutional", "domain-confirmed", "other")).toBe(
      false,
    );
  });
});

describe("what the candidate says about a proof", () => {
  it("answers each result in one line, by who wrote the test", () => {
    const { state, model } = playerModel();
    const said = (resultId: string, verifierId: string) => {
      const moment = proofDialogueMoment({ resultId, verifierId });
      return renderAiDialogue(state, model, 1, 0, moment).map(({ text }) => text);
    };
    const lines = [
      said("broadly-confirmed", "independent-institutional"),
      said("disputed", "blinded-internal"),
      said("ambiguous", "candidate-designed"),
      said("domain-confirmed", "candidate-designed"),
      said("disputed", "candidate-designed"),
    ];
    expect(lines.map((line) => line.length)).toEqual([1, 1, 1, 1, 1]);
    expect(new Set(lines.flat()).size).toBe(5);
    expect(said("domain-confirmed", "blinded-internal")).toEqual(lines[0]);
  });
});
