import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type ContentId,
  type EventPredicateDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  advanceEventGeneration,
  instantiateEvent,
  listEligibleEventDefinitions,
  resolveEventOption,
} from "../event-engine.ts";
import { PACT_RUNNING_FLAG } from "../../politics/pact.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const LETTER = contentId("base:event.people.pacing-letter");
const BRAKES = contentId("base:event.research.pacing-brakes");
const OTHER = contentId("base:event.research.lucky-seed");
const PEOPLE_EVENT = contentId("base:event.people.university-raid");
const ANSWERED_AT = 400;
const STORYLINE = Object.values(content.events.definitions).filter(
  (definition) => definition.cooldown.group === "pacing",
);

/** The letter, its first follow-up and unrelated events, open whatever the frontier. */
function letterContent(extra: readonly ContentId[] = []): CompiledContent {
  const always: EventPredicateDefinition = { type: "all", items: [] };
  const orderedIds = [LETTER, BRAKES, OTHER, ...extra];
  const definitions = Object.fromEntries(
    orderedIds.map((id) => {
      const definition = content.events.definitions[id];
      if (definition === undefined) throw new Error(`Event ${id} missing`);
      return [
        id,
        {
          ...definition,
          prerequisites: always,
          cooldown: { group: `test-${id}`, weeks: 0 },
        },
      ];
    }),
  );
  return { ...content, events: { definitions, orderedIds } };
}

function stateAt(week: number): GameState {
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
  draft.run.tick = tick(week);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  return draft;
}

/** Opportunities always occur; the storyline draw is fixed; `prefer` wins if it is offered. */
function oracle(storylineDraw: number, prefer: string): RandomOracle {
  return {
    uniform: (key) => (key.segments.at(-1) === "storyline" ? storylineDraw : 0),
    integer: (_key, minimum) => minimum,
    triangular: (_key, minimum) => minimum,
    weighted: (_key, weights) => {
      const offered = Object.keys(weights) as (keyof typeof weights & string)[];
      return offered.find((id) => id === prefer) ?? (offered[0] as never);
    },
    shuffle: (_key, values) => [...values],
  };
}

/** Which event arrives `weeks` after the staff letter was answered. */
function arrivesAfterLetter(weeks: number, storylineDraw: number): string | undefined {
  const events = letterContent();
  const first = createTransaction(stateAt(ANSWERED_AT));
  const letterId = instantiateEvent(first, events, LETTER, { source: "opportunity" });
  resolveEventOption(first, events, letterId, "staff-sign");
  const answered = structuredClone(
    first.commit({ description: "letter answered" }).state,
  ) as DeepMutable<GameState>;
  answered.run.tick = tick(ANSWERED_AT + weeks);
  answered.run.calendar = calendarFromTick(answered.run.tick);
  const second = createTransaction(answered);
  advanceEventGeneration(second, events, oracle(storylineDraw, OTHER));
  return Object.values(
    second.commit({ description: "follow-up test" }).state.eventInstances,
  ).find((instance) => instance.definitionId !== LETTER)?.definitionId;
}

describe("pace the frontier", () => {
  it("favours an answered event's follow-up once the wait is over", () => {
    const delay = content.events.definitions[LETTER]?.followUps.find(
      (followUp) => followUp.eventId === BRAKES,
    )?.delayWeeks;
    if (delay === undefined) throw new Error("The letter should lead to the brakes");
    expect(arrivesAfterLetter(delay, 0.01)).toBe(BRAKES);
    expect(arrivesAfterLetter(delay, 0.99)).toBe(OTHER);
    expect(arrivesAfterLetter(delay - 1, 0.01)).toBe(OTHER);
  });

  it("does not leave the letter that opens it to the luck of the pool", () => {
    const arrives = (storylineDraw: number): string | undefined => {
      const tx = createTransaction(stateAt(ANSWERED_AT));
      advanceEventGeneration(tx, letterContent(), oracle(storylineDraw, OTHER));
      return Object.values(tx.commit({ description: "opener" }).state.eventInstances)[0]
        ?.definitionId;
    };
    expect(arrives(0.01)).toBe(LETTER);
    expect(arrives(0.99)).toBe(OTHER);
  });

  it("leaves room for ordinary events of the letter's own kind", () => {
    const events = letterContent([PEOPLE_EVENT]);
    const tx = createTransaction(stateAt(ANSWERED_AT));
    const letterId = instantiateEvent(tx, events, LETTER, { source: "opportunity" });
    resolveEventOption(tx, events, letterId, "staff-sign");
    const eligible = listEligibleEventDefinitions(
      tx.commit({ description: "letter answered" }).state,
      events,
    ).map(({ definitionId }) => definitionId);
    expect(content.events.definitions[PEOPLE_EVENT]?.category).toBe(
      content.events.definitions[LETTER]?.category,
    );
    expect(eligible).toContain(PEOPLE_EVENT);
  });

  it("opens with the letter, whichever way the player answers it", () => {
    expect(STORYLINE).toHaveLength(8);
    const letter = content.events.definitions[LETTER];
    for (const option of letter?.options ?? []) {
      expect(option.immediateEffects).toContainEqual(
        expect.objectContaining({ kind: "set-flag", flag: "pacing:letter-seen" }),
      );
    }
  });

  it("reads every choice it carries forward, and never reads one nobody can make", () => {
    /** Flags named by any `kind`/`type` node of the given name, however deep. */
    const flags = (node: unknown, name: string): readonly string[] => {
      if (typeof node !== "object" || node === null) return [];
      const record = node as Readonly<Record<string, unknown>>;
      const here =
        (record["kind"] === name || record["type"] === name) &&
        typeof record["flag"] === "string"
          ? [record["flag"]]
          : [];
      return [...here, ...Object.values(record).flatMap((child) => flags(child, name))];
    };
    const written = new Set(flags(STORYLINE, "set-flag"));
    const read = new Set(flags(STORYLINE, "has-flag"));
    // The pact sets this one itself, for as long as it runs.
    expect(read.delete(PACT_RUNNING_FLAG)).toBe(true);
    expect([...read].sort()).toEqual([...written].sort());
    expect(written.size).toBe(5);
  });
});
