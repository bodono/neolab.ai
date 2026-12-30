import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type ContentId,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectEventQueueView } from "../../selectors/event-view.ts";
import { instantiateEvent, listEligibleEventDefinitions } from "../event-engine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const ownEvents: readonly EventDefinition[] = Object.values(
  content.events.definitions,
).filter((definition) => definition.labId !== undefined);
const leaders = Object.values(content.leaders);

/** The lab run by this leader, with an AI on sale that measures `capability`. */
function stateFor(leaderId: ContentId, capability: number): GameState {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId,
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const lab = draft.labs[draft.run.playerLabId];
  const modelId = lab?.models.modelIds[0];
  const model = modelId === undefined ? undefined : draft.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("Fixture missing");
  lab.models.commercialModelId = model.id;
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: capability as never,
    confidence: "high",
    evidenceFlags: [],
  };
  return draft;
}

const ownEligible = (state: GameState): readonly EventDefinition[] =>
  listEligibleEventDefinitions(state, content).flatMap((candidate) => {
    const definition = content.events.definitions[candidate.definitionId];
    return definition?.labId === undefined ? [] : [definition];
  });

describe("what a window says the lab can spend", () => {
  it("counts what it has today, not what it had when the letter was written", () => {
    const tx = createTransaction(stateFor(contentId("base:leader.sam-altmann"), 20));
    instantiateEvent(tx, content, contentId("base:event.market.ai-washing"), {
      source: "opportunity",
    });
    const state = structuredClone(
      tx.commit({ description: "a letter" }).state,
    ) as DeepMutable<GameState>;
    const shown = () =>
      projectEventQueueView(state, content).items[0]?.evidence.find(
        ({ metric }) => metric === "player.aura.spendable",
      )?.value;
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    expect(shown()).toBe(lab.aura.spendable);
    lab.aura.spendable += 3;
    expect(shown()).toBe(lab.aura.spendable);
  });
});

describe("events that only one lab has", () => {
  it.each(leaders.map((leader) => [leader.displayName, leader] as const))(
    "gives %s's lab its own events and nobody else's",
    (_name, leader) => {
      const expected = ownEvents
        .filter((definition) => definition.labId === leader.labId)
        .map((definition) => definition.id);
      expect(expected.length).toBeGreaterThanOrEqual(5);
      const seen = ownEligible(stateFor(leader.id, 45)).map(
        (definition) => definition.id,
      );
      expect([...seen].sort()).toEqual([...expected].sort());
    },
  );

  it("starts every lab off with one, and keeps some for later", () => {
    for (const leader of leaders) {
      const early = ownEligible(stateFor(leader.id, 5)).length;
      expect(early, leader.displayName).toBeGreaterThanOrEqual(1);
      expect(early, leader.displayName).toBeLessThanOrEqual(2);
    }
  });

  it("spreads them out, never repeats one, and says whose they are", () => {
    const leader = leaders[0];
    const state = leader === undefined ? undefined : stateFor(leader.id, 45);
    const first = state === undefined ? undefined : ownEligible(state)[0];
    if (leader === undefined || state === undefined || first === undefined) {
      throw new Error("Fixture missing");
    }
    const tx = createTransaction(state);
    instantiateEvent(tx, content, first.id, { source: "opportunity" });
    const after = tx.commit({ description: "own lab event test" }).state;
    const shown = projectEventQueueView(after, content).items.find(
      (item) => item.definitionId === first.id,
    );
    expect(shown?.ownLabName).toBe(content.labs[leader.labId]?.displayName);
    expect(ownEligible(after)).toEqual([]);

    // A year later it still waits for two events of other kinds to come in between.
    const later = structuredClone(after) as DeepMutable<GameState>;
    later.run.tick = tick(after.run.tick + first.cooldown.weeks);
    expect(ownEligible(later)).toEqual([]);
    const between = createTransaction(later);
    for (let index = 0; index < 2; index += 1) {
      const other = listEligibleEventDefinitions(between.read(), content)[0];
      if (other === undefined) throw new Error("No other event to put in between");
      instantiateEvent(between, content, other.definitionId, { source: "opportunity" });
    }
    const ids = ownEligible(between.read()).map((definition) => definition.id);
    expect(ids).toHaveLength(4);
    expect(ids).not.toContain(first.id);
  });

  // The labs are fond parodies of real ones, so a scene keeps to the parody
  // names, and nobody is given a gender. Only the facts name the real labs.
  it("keeps real names out of the scenes and guesses nobody's gender", () => {
    const realName =
      /OpenAI|Anthropic|DeepMind|Google|DeepSeek\b|xAI|Nvidia|ChatGPT|\bGPT|Claude|Gemini|Grok\b|Altman\b|Amodei|Hassabis|Musk|Wenfeng/;
    const gendered = /\b(?:he|she|him|his|her|hers|himself|herself)\b/i;
    const scene = ownEvents.flatMap((definition) => [
      definition.titleKey,
      definition.bodyKey,
      ...definition.options.flatMap((option) => [option.labelKey, option.previewKey]),
    ]);
    const facts = ownEvents.map((definition) => definition.educationKey ?? "no fact");
    const read = (key: string): string => content.copy.messages[key] ?? `missing ${key}`;
    expect(
      [...scene, ...facts].map(read).filter((m) => m.startsWith("missing ")),
    ).toEqual([]);
    expect(scene.map(read).filter((message) => realName.test(message))).toEqual([]);
    expect([...scene, ...facts].map(read).filter((m) => gendered.test(m))).toEqual([]);
  });
});
