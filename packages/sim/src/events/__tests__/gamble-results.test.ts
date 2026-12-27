import { describe, expect, it } from "vitest";

import {
  contentId,
  eventOutcomeTextKey,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DomainEvent } from "../../engine/domain-events.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { instantiateEvent, resolveEventOption } from "../event-engine.ts";
import { gambleSettles, isGamble } from "../gamble-results.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

const gambles = Object.values(content.events.definitions).flatMap((definition) =>
  definition.options.flatMap((option) =>
    option.checks.filter(isGamble).map((check) => ({ definition, option, check })),
  ),
);

const line = (labelKey: string, outcomeId: string): string | undefined =>
  content.copy.messages[eventOutcomeTextKey(labelKey, outcomeId)];

function game(): GameState {
  return addBaselineModelsForTest(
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
  );
}

/** The same content with one event that can always come up, every answer open. */
function open(eventId: string): CompiledContent {
  const definition = content.events.definitions[contentId(eventId)];
  if (definition === undefined) throw new Error(`Unknown event ${eventId}`);
  const { exclusions: _exclusions, researcherId: _researcherId, ...rest } = definition;
  return {
    ...content,
    events: {
      ...content.events,
      definitions: {
        ...content.events.definitions,
        [definition.id]: {
          ...rest,
          prerequisites: { type: "always" },
          options: definition.options.map((option) => ({
            ...option,
            requirements: { type: "always" },
            knownCosts: [],
          })),
        },
      },
    },
  };
}

/** Answers an event with the gamble already decided, and reports what the player learns. */
function answer(eventId: string, optionId: string, outcomeId: string) {
  const rules = open(eventId);
  const draft = structuredClone(game()) as DeepMutable<GameState>;
  draft.run.tick = tick(400);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  const opening = createTransaction(draft);
  const instanceId = instantiateEvent(opening, rules, contentId(eventId), {
    source: "opportunity",
  });
  const asked = structuredClone(
    opening.commit({ description: "ask" }).state,
  ) as DeepMutable<GameState>;
  for (const commitment of asked.eventInstances[instanceId]?.randomRoot.outcomes ?? []) {
    if (commitment.optionId === optionId) commitment.outcomeId = outcomeId;
  }
  const tx = createTransaction(asked);
  resolveEventOption(tx, rules, instanceId, optionId);
  const result = tx.commit({ description: "answer" });
  const resolved = result.domainEvents.find(
    (event): event is Extract<DomainEvent, { kind: "decision-event-resolved" }> =>
      event.kind === "decision-event-resolved",
  );
  return {
    results: resolved?.results ?? [],
    record: projectGameView(result.state, rules, {
      viewerLabId: result.state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    }).decisionLog.find((entry) => entry.category === "event-resolved")?.summary,
  };
}

describe("how a gamble went", () => {
  it("has a line for every way an uncertain answer can go", () => {
    expect(gambles.length).toBeGreaterThan(100);
    const missing = gambles.flatMap(({ option, check }) =>
      check.outcomes
        .filter((outcome) => line(option.labelKey, outcome.id) === undefined)
        .map((outcome) => eventOutcomeTextKey(option.labelKey, outcome.id)),
    );
    expect(missing).toEqual([]);
  });

  it("tells results apart, except where saying so would give away what is still to come", () => {
    for (const { definition, option, check } of gambles) {
      const lines = new Set(
        check.outcomes.map((outcome) => line(option.labelKey, outcome.id)),
      );
      expect(lines.size, `${definition.id}/${option.id}`).toBe(
        gambleSettles(check) ? check.outcomes.length : 1,
      );
    }
  });

  it("keeps the lines short and guesses nobody's gender", () => {
    const lines = gambles.flatMap(({ option, check }) =>
      check.outcomes.map((outcome) => line(option.labelKey, outcome.id) ?? ""),
    );
    expect(lines.filter((text) => text.length > 180)).toEqual([]);
    expect(
      lines.filter((text) =>
        /\b(?:he|she|him|his|her|hers|himself|herself)\b/i.test(text),
      ),
    ).toEqual([]);
  });

  it("reports the result, what it changed, and keeps both in the record", () => {
    const match = "base:event.research.public-match";
    const option = content.events.definitions[contentId(match)]?.options.find(
      (candidate) => candidate.checks.some(isGamble),
    );
    if (option === undefined) throw new Error("The match is missing");
    const lost = answer(match, option.id, "lost");
    expect(lost.results).toHaveLength(1);
    expect(lost.results[0]).toMatchObject({
      textKey: eventOutcomeTextKey(option.labelKey, "lost"),
      settled: true,
    });
    expect(lost.results[0]?.effects).toContainEqual(
      expect.objectContaining({ resource: "aura-spendable", amount: -10 }),
    );
    expect(lost.record).toContain("You chose:");
    expect(lost.record).toContain("It lost.");
    expect(answer(match, option.id, "won").record).toContain("It won");
  });

  it("gives nothing away while the consequences are still to come", () => {
    const later = gambles.find(({ check }) => !gambleSettles(check));
    if (later === undefined) throw new Error("No gamble settles later");
    const told = later.check.outcomes.map(
      (outcome) => answer(later.definition.id, later.option.id, outcome.id).results,
    );
    for (const results of told) {
      expect(results[0]).toMatchObject({ settled: false, effects: [] });
    }
  });

  it("says nothing extra about an answer that was certain", () => {
    const certain = Object.values(content.events.definitions)
      .find((definition) => definition.id === "base:event.research.public-match")
      ?.options.find((option) => option.checks.length === 0);
    if (certain === undefined) throw new Error("No certain option");
    expect(answer("base:event.research.public-match", certain.id, "").results).toEqual(
      [],
    );
  });
});
