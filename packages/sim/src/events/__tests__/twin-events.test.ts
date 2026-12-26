import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import type { DeepMutable } from "../../engine/draft.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { ResearcherId } from "../../model/ids.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { listEligibleEventDefinitions } from "../event-engine.ts";

const content = validateCompiledContent(rawBundle);
const GEOFFREY = "base:researcher.geoffrey-irwing" as ResearcherId;
const HIS_DEBATE = contentId("base:event.researcher.geoffrey-irwing");
const TEAM_DEBATE = contentId("base:event.research.debate-trial");
const PAUSE_LETTER = contentId("base:event.rival.pause-letter");
const FIRST_PACT = contentId("base:event.rival.pact-first");

/** A careful lab at one level of ability, where Geoffrey has long since settled in. */
function lab(capability: number, flag?: string): GameState {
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
  draft.run.phase = "frontier";
  draft.run.tick = tick(200);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  const player = draft.labs[draft.run.playerLabId];
  const geoffrey = draft.researchers[GEOFFREY];
  const modelId = player?.models.modelIds[0];
  const model = modelId === undefined ? undefined : draft.models[modelId];
  if (player === undefined || geoffrey === undefined || model === undefined)
    throw new Error("Fixture missing");
  geoffrey.status = "employed";
  geoffrey.employerLabId = draft.run.playerLabId;
  geoffrey.employedAt = tick(100);
  geoffrey.housing = "housed";
  player.roster.researcherIds.push(GEOFFREY);
  player.models.commercialModelId = model.id;
  player.safety.safetyCulture = rating(60);
  for (const domain of Object.keys(model.trueCapability))
    model.trueCapability[domain as keyof typeof model.trueCapability] =
      rating(capability);
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(capability),
    confidence: "high",
    evidenceFlags: [],
  };
  if (flag !== undefined) player.flags[flag] = true;
  return draft;
}

const open = (state: GameState): readonly string[] =>
  listEligibleEventDefinitions(state, content).map((candidate) => candidate.definitionId);

describe("events that tell nearly the same story", () => {
  it("holds one debate a game, whoever thinks of it first", () => {
    expect(open(lab(70))).toEqual(expect.arrayContaining([HIS_DEBATE, TEAM_DEBATE]));
    const after = open(lab(70, "research:debate-held"));
    expect(after).not.toContain(HIS_DEBATE);
    expect(after).not.toContain(TEAM_DEBATE);
    for (const id of [HIS_DEBATE, TEAM_DEBATE])
      for (const option of content.events.definitions[id]?.options ?? [])
        expect(option.immediateEffects, `${id} ${option.id}`).toContainEqual(
          expect.objectContaining({ kind: "set-flag", flag: "research:debate-held" }),
        );
  });

  it("asks for a pause from outside only before the labs make their own pact", () => {
    expect(open(lab(40))).not.toContain(PAUSE_LETTER);
    expect(open(lab(52))).toContain(PAUSE_LETTER);
    expect(open(lab(58))).not.toContain(PAUSE_LETTER);
    // The letter closes exactly where the pact opens.
    expect(
      JSON.stringify(content.events.definitions[FIRST_PACT]?.prerequisites),
    ).toContain(
      JSON.stringify({
        type: "compare",
        metric: "world.frontierCapability",
        op: "gte",
        value: 58,
      }),
    );
  });
});
