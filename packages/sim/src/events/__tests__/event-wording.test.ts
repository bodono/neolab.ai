import { describe, expect, it } from "vitest";

import {
  contentId,
  eventOutcomeTextKey,
  eventRetellingKeys,
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import {
  calendarFromTick,
  type EventInstanceState,
  type GameState,
} from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { advanceEventGeneration } from "../event-engine.ts";
import {
  eventHasRunOutOfWords,
  eventOptionWording,
  eventWording,
} from "../event-wording.ts";
import { gambleSettles, isGamble } from "../gamble-results.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const events = Object.values(content.events.definitions);

function event(id: string): EventDefinition {
  const definition = content.events.definitions[contentId(id)];
  if (definition === undefined) throw new Error(`${id} is missing`);
  return definition;
}

type Visit = Pick<EventInstanceState, "id" | "definitionId" | "createdAt">;

/** One visit of this event for each of these weeks, in the order they opened. */
function visitsIn(definition: EventDefinition, weeks: readonly number[]): Visit[] {
  return weeks.map((week, index) => ({
    id: `event:${String(index).padStart(4, "0")}` as EventInstanceState["id"],
    definitionId: definition.id,
    createdAt: tick(week),
  }));
}

function withVisits(visits: readonly Visit[]): GameState {
  return {
    eventInstances: Object.fromEntries(visits.map((visit) => [visit.id, visit])),
  } as unknown as GameState;
}

/** Every text key of one event that a player can read, a list for each visit. */
function visitKeys(definition: EventDefinition): readonly (readonly string[])[] {
  const visits = [
    { titleKey: definition.titleKey, bodyKey: definition.bodyKey, option: undefined },
    ...(definition.retellings?.words ?? []).map(eventRetellingKeys),
  ];
  return visits.map((visit) => [
    visit.titleKey,
    visit.bodyKey,
    ...definition.options.flatMap((option) => {
      const { labelKey, previewKey } = visit.option?.(option.id) ?? option;
      return [
        labelKey,
        previewKey,
        ...option.checks.filter(isGamble).flatMap((check) => {
          const results = check.outcomes.map(({ id }) =>
            eventOutcomeTextKey(labelKey, id),
          );
          // While the consequences are still to come, every result reads the same.
          return gambleSettles(check) ? results : results.slice(0, 1);
        }),
      ];
    }),
  ]);
}

const text = (key: string): string => {
  const message = content.copy.messages[key];
  if (message === undefined) throw new Error(`No words for ${key}`);
  return message;
};

describe("what an event says when it comes back", () => {
  const nightShift = event("base:event.autonomy.experiments");
  const visits = visitsIn(nightShift, [10, 120, 230, 340, 450]);
  const state = withVisits(visits);

  it("has a new scene and new choices each time", () => {
    const scenes = visits.map((visit) => eventWording(state, nightShift, visit).bodyKey);
    expect(scenes[0]).toBe(nightShift.bodyKey);
    expect(new Set(scenes.slice(0, 4).map(text)).size).toBe(4);
    for (const option of nightShift.options) {
      const words = visits.map((visit) =>
        eventOptionWording(state, nightShift, visit, option),
      );
      expect(words[0]).toEqual({
        labelKey: option.labelKey,
        previewKey: option.previewKey,
      });
      expect(new Set(words.slice(0, 4).map(({ labelKey }) => text(labelKey))).size).toBe(
        4,
      );
      expect(
        new Set(words.slice(0, 4).map(({ previewKey }) => text(previewKey))).size,
      ).toBe(4);
    }
  });

  it("starts again at the second visit when the rules can't do without an answer", () => {
    expect(nightShift.retellings?.afterwards).toBe("start-again");
    const scenes = visits.map((visit) => eventWording(state, nightShift, visit).bodyKey);
    expect(scenes[4]).toBe(scenes[1]);
    expect(eventHasRunOutOfWords(state, nightShift)).toBe(false);
  });

  it("stops once everything has been said, if nothing waits for it", () => {
    const homecoming = event("base:event.people.coming-home");
    const told = 1 + (homecoming.retellings?.words.length ?? 0);
    const after = (count: number): GameState =>
      withVisits(
        visitsIn(
          homecoming,
          Array.from({ length: count }, (_, index) => 10 * (index + 1)),
        ),
      );
    expect(told).toBeGreaterThan(3);
    expect(eventHasRunOutOfWords(after(told - 1), homecoming)).toBe(false);
    expect(eventHasRunOutOfWords(after(told), homecoming)).toBe(true);
  });

  it("counts two in one week as two visits", () => {
    const twins = visitsIn(nightShift, [10, 10]);
    const scenes = twins.map(
      (visit) => eventWording(withVisits(twins), nightShift, visit).bodyKey,
    );
    expect(scenes[0]).toBe(nightShift.bodyKey);
    expect(scenes[1]).not.toBe(scenes[0]);
  });

  it("opens only what is left when two causes ask in one week", () => {
    const file = event("base:event.government.reporting-incident-file");
    const rules: CompiledContent = {
      ...content,
      events: {
        ...content.events,
        definitions: {
          ...content.events.definitions,
          [file.id]: { ...file, prerequisites: { type: "always" } },
        },
      },
    };
    const draft = structuredClone(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
    ) as DeepMutable<GameState>;
    draft.run.tick = tick(400);
    draft.run.calendar = calendarFromTick(draft.run.tick);
    const earlier = visitsIn(file, [100, 200]).map((visit) => ({
      ...visit,
      status: "expired",
      tokens: {},
    }));
    for (const visit of earlier) {
      draft.eventInstances[visit.id] =
        visit as unknown as DeepMutable<EventInstanceState>;
    }
    const politics = draft.labs[draft.run.playerLabId]?.politics;
    if (politics === undefined) throw new Error("The player has no politics");
    politics.interventions = ["one", "two"].map((id) => ({
      id,
      kind: "reporting-request",
      trigger: "incident",
      createdAt: tick(400),
      quarterIndex: 1,
      pressureAtTrigger: rating(50),
      status: "pending-event",
    })) as unknown as typeof politics.interventions;

    const tx = createTransaction(draft);
    const openedNow = (): string[] =>
      Object.values(tx.read().eventInstances)
        .filter(({ triggerKey }) => triggerKey?.includes("intervention") === true)
        .map(({ definitionId }) => definitionId);
    advanceEventGeneration(tx, rules);
    expect(openedNow()).toEqual([file.id]);
    // The other one is asked the week after, by the ordinary request.
    advanceEventGeneration(tx, rules);
    expect(openedNow()).toEqual([file.id, "base:event.government.reporting-request"]);
  });

  it("tells the real-world story only once", () => {
    const [first, ...later] = visits.map((visit) =>
      eventWording(state, nightShift, visit),
    );
    expect(first?.educationKey).toBe(nightShift.educationKey);
    expect(later.every(({ educationKey }) => educationKey === undefined)).toBe(true);
  });
});

describe("the words of every event", () => {
  const seen = new Map<string, string>();

  it("are never the words of another event, or of another visit", () => {
    const shared: string[] = [];
    for (const key of events.flatMap((definition) => visitKeys(definition).flat())) {
      const said = text(key);
      const before = seen.get(said);
      if (before !== undefined && before !== key) shared.push(`${key} repeats ${before}`);
      seen.set(said, key);
    }
    expect(shared).toEqual([]);
  });

  it("don't even share a long sentence", () => {
    const sentences = new Map<string, string>();
    const shared: string[] = [];
    for (const definition of events) {
      visitKeys(definition).forEach((keys, visit) => {
        const place = `${definition.id}, visit ${String(visit + 1)}`;
        const said = keys.flatMap((key) =>
          text(key)
            .split(/(?<=[.!?]) /)
            .filter((sentence) => sentence.length > 34),
        );
        for (const sentence of new Set(said)) {
          const before = sentences.get(sentence);
          if (before !== undefined)
            shared.push(`${place} repeats ${before}: ${sentence}`);
          sentences.set(sentence, place);
        }
      });
    }
    expect(shared).toEqual([]);
  });
});
