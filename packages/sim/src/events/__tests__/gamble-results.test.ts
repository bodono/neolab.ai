import { describe, expect, it } from "vitest";

import {
  contentId,
  eventOutcomeTextKey,
  eventRetellingKeys,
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
import {
  instantiateEvent,
  previewEventOption,
  resolveEventOption,
} from "../event-engine.ts";
import { gambleSettles, isGamble } from "../gamble-results.ts";
import { eventResearcherId } from "../researcher-event-lifecycle.ts";
import { shownEventEffect } from "../shown-effect.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

/** Every gamble on every visit: an event that comes back tells its results in new words. */
const gambles = Object.values(content.events.definitions).flatMap((definition) =>
  definition.options.flatMap((option) =>
    [
      option.labelKey,
      ...(definition.retellings?.words ?? []).map(
        (words) => eventRetellingKeys(words).option(option.id).labelKey,
      ),
    ].flatMap((labelKey) =>
      option.checks
        .filter(isGamble)
        .map((check) => ({ definition, option, labelKey, check })),
    ),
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
  const { exclusions: _exclusions, ...rest } = definition;
  return {
    ...content,
    events: {
      ...content.events,
      definitions: {
        ...content.events.definitions,
        [definition.id]: {
          ...rest,
          phase: "any",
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
function answer(eventId: string, optionId: string, outcomeId: string, visit = 1) {
  const rules = open(eventId);
  /** The same game with the event asked in this week, and its ID. */
  const askIn = (state: GameState, week: number) => {
    const draft = structuredClone(state) as DeepMutable<GameState>;
    draft.run.tick = tick(week);
    draft.run.calendar = calendarFromTick(draft.run.tick);
    const opening = createTransaction(draft);
    const id = instantiateEvent(opening, rules, contentId(eventId), {
      source: "opportunity",
    });
    return { id, state: opening.commit({ description: "ask" }).state };
  };
  const start = structuredClone(game()) as DeepMutable<GameState>;
  // A personal event only comes to somebody who works here.
  const personId = eventResearcherId(
    content.events.definitions[contentId(eventId)] ?? {},
  );
  const person = personId === undefined ? undefined : start.researchers[personId];
  if (person !== undefined && person.employerLabId !== start.run.playerLabId) {
    person.status = "employed";
    person.employerLabId = start.run.playerLabId;
    person.employedAt = tick(0);
    person.housing = "housed";
    for (const lab of Object.values(start.labs)) {
      lab.roster.researcherIds = lab.roster.researcherIds.filter(
        (id) => id !== person.id,
      );
    }
    start.labs[start.run.playerLabId]?.roster.researcherIds.push(person.id);
    start.talentMarket.visibleResearcherIds =
      start.talentMarket.visibleResearcherIds.filter((id) => id !== person.id);
  }
  let before: GameState = start;
  for (let earlier = 1; earlier < visit; earlier += 1) {
    const past = askIn(before, 100 * earlier);
    const closing = createTransaction(past.state);
    resolveEventOption(closing, rules, past.id, optionId);
    before = closing.commit({ description: "earlier answer" }).state;
  }
  const { id: instanceId, state: askedNow } = askIn(before, 400);
  const asked = structuredClone(askedNow) as DeepMutable<GameState>;
  for (const commitment of asked.eventInstances[instanceId]?.randomRoot.outcomes ?? []) {
    if (commitment.optionId === optionId) commitment.outcomeId = outcomeId;
  }
  const [stakes] = previewEventOption(asked, rules, instanceId, optionId).stakes;
  const tx = createTransaction(asked);
  resolveEventOption(tx, rules, instanceId, optionId);
  const result = tx.commit({ description: "answer" });
  const resolved = result.domainEvents.find(
    (event): event is Extract<DomainEvent, { kind: "decision-event-resolved" }> =>
      event.kind === "decision-event-resolved",
  );
  return {
    /** What the window said it would change, for either way it could go. */
    stakes:
      stakes === undefined
        ? undefined
        : {
            settled: stakes.settled,
            well: stakes.well.map((effect) => shownEventEffect(asked, effect)),
            badly: stakes.badly.map((effect) => shownEventEffect(asked, effect)),
          },
    results: resolved?.results ?? [],
    record: projectGameView(result.state, rules, {
      viewerLabId: result.state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    }).decisionLog.findLast((entry) => entry.category === "event-resolved")?.summary,
  };
}

describe("how a gamble went", () => {
  it("has a line for every way an uncertain answer can go", () => {
    expect(gambles.length).toBeGreaterThan(100);
    const missing = gambles.flatMap(({ labelKey, check }) =>
      check.outcomes
        .filter((outcome) => line(labelKey, outcome.id) === undefined)
        .map((outcome) => eventOutcomeTextKey(labelKey, outcome.id)),
    );
    expect(missing).toEqual([]);
  });

  it("tells results apart, except where saying so would give away what is still to come", () => {
    for (const { definition, option, labelKey, check } of gambles) {
      const lines = new Set(check.outcomes.map((outcome) => line(labelKey, outcome.id)));
      expect(lines.size, `${definition.id}/${option.id}`).toBe(
        gambleSettles(check) ? check.outcomes.length : 1,
      );
    }
  });

  it("keeps the lines short and guesses nobody's gender", () => {
    const lines = gambles.flatMap(({ labelKey, check }) =>
      check.outcomes.map((outcome) => line(labelKey, outcome.id) ?? ""),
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

  it("changes what the window said was at stake, whichever way it goes", () => {
    // A mandatory event needs its own occasion, which this quiet lab can't give it.
    const settled = gambles.filter(
      ({ definition, option, labelKey, check }) =>
        labelKey === option.labelKey &&
        definition.trigger.kind === "opportunity" &&
        gambleSettles(check),
    );
    expect(settled.length).toBeGreaterThan(100);
    const surprises = settled.flatMap(({ definition, option, check }) =>
      check.outcomes.flatMap((outcome) => {
        const { stakes, results } = answer(definition.id, option.id, outcome.id);
        const well =
          check.likelihoodPromise?.successOutcomeIds.includes(outcome.id) === true;
        const promised = well ? stakes?.well : stakes?.badly;
        return JSON.stringify(promised) === JSON.stringify(results[0]?.effects)
          ? []
          : [
              {
                answer: `${definition.id}/${option.id}/${outcome.id}`,
                promised,
                changed: results[0]?.effects,
              },
            ];
      }),
    );
    expect(surprises).toEqual([]);
  });

  it("uses the words of the visit, in the result and in the record", () => {
    const anomalies = "base:event.safety.anomaly-cluster";
    const second = answer(anomalies, "targeted-patch", "clean", 2);
    const third = answer(anomalies, "targeted-patch", "clean", 3);
    expect(second.record).toContain("Fix each one, and tidy the paper away");
    expect(second.record).toContain("They were three small things.");
    expect(third.record).toContain("Fix three things, and wipe the board");
    expect(third.record).toContain("somebody draws a horse on it");
    expect(third.results[0]?.textKey).toContain("again-2");
  });

  it("gives nothing away while the consequences are still to come", () => {
    const later = gambles.find(({ check }) => !gambleSettles(check));
    if (later === undefined) throw new Error("No gamble settles later");
    const told = later.check.outcomes.map((outcome) =>
      answer(later.definition.id, later.option.id, outcome.id),
    );
    for (const { results, stakes } of told) {
      expect(results[0]).toMatchObject({ settled: false, effects: [] });
      expect(stakes).toEqual({ settled: false, well: [], badly: [] });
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
