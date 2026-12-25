import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { listEligibleEventDefinitions } from "../event-engine.ts";

const content = validateCompiledContent(rawBundle);
const REQUEST = contentId("base:event.market.homework-machine");
const MISTAKE = contentId("base:event.safety.essay-detector");

/** A trusted lab with an AI on sale, and whatever it told the schools before. */
function lab(flag?: string): GameState {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const player = draft.labs[draft.run.playerLabId];
  const modelId = player?.models.modelIds[0];
  const model = modelId === undefined ? undefined : draft.models[modelId];
  if (player === undefined || model === undefined) throw new Error("Fixture missing");
  player.models.commercialModelId = model.id;
  player.politics.governmentTrust = rating(50);
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(40),
    confidence: "high",
    evidenceFlags: [],
  };
  if (flag !== undefined) player.flags[flag] = true;
  return draft;
}

function open(state: GameState): readonly string[] {
  return listEligibleEventDefinitions(state, content)
    .map((candidate) => candidate.definitionId)
    .filter((id) => id === REQUEST || id === MISTAKE)
    .sort();
}

const flagsSetBy = (id: typeof REQUEST, optionId: string): readonly unknown[] =>
  (
    content.events.definitions[id]?.options.find((option) => option.id === optionId)
      ?.immediateEffects ?? []
  ).flatMap((effect) =>
    typeof effect === "object" && effect !== null && "flag" in effect
      ? [effect.flag]
      : [],
  );

describe("the two essay detector events", () => {
  it("may each come first", () => {
    expect(open(lab())).toEqual([REQUEST, MISTAKE].sort());
  });

  it("never blames a detector on a lab that refused to make one", () => {
    expect(open(lab("schools:detector-refused"))).not.toContain(MISTAKE);
    for (const option of ["decline-and-explain", "teacher-tools"]) {
      expect(flagsSetBy(REQUEST, option)).toEqual(["schools:detector-refused"]);
    }
    expect(flagsSetBy(REQUEST, "ship-detector")).toEqual([]);
  });

  it("never asks for a detector from a lab that has already made one", () => {
    expect(open(lab("schools:detector-made"))).not.toContain(REQUEST);
    for (const option of content.events.definitions[MISTAKE]?.options ?? []) {
      expect(flagsSetBy(MISTAKE, option.id)).toEqual(["schools:detector-made"]);
    }
  });
});
