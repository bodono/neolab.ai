import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import type { GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { eventWording } from "../event-wording.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const NIGHT_SHIFT = contentId("base:event.autonomy.experiments");

/** A game in which this letter has arrived in each of these weeks. */
function arrivedIn(weeks: readonly number[]): GameState {
  return {
    eventInstances: Object.fromEntries(
      weeks.map((week) => [
        `event:${String(week)}`,
        { definitionId: NIGHT_SHIFT, createdAt: tick(week) },
      ]),
    ),
  } as unknown as GameState;
}

describe("what a letter says when it comes back", () => {
  const definition = content.events.definitions[NIGHT_SHIFT];
  if (definition === undefined) throw new Error("The night shift is missing");
  const weeks = [10, 120, 230, 340, 450, 560];
  const state = arrivedIn(weeks);
  const said = weeks.map((week) =>
    eventWording(state, definition, {
      definitionId: NIGHT_SHIFT,
      createdAt: tick(week),
    }),
  );

  it("has new words each time, and starts again at the second once it runs out", () => {
    expect(said[0]?.titleKey).toBe(definition.titleKey);
    expect(new Set(said.slice(0, 4).map(({ bodyKey }) => bodyKey)).size).toBe(4);
    expect(said[4]?.bodyKey).toBe(said[1]?.bodyKey);
    expect(said[1]?.bodyKey).not.toBe(definition.bodyKey);
  });

  it("tells the real-world story only once", () => {
    expect(said[0]?.educationKey).toBe(definition.educationKey);
    expect(said.slice(1).every(({ educationKey }) => educationKey === undefined)).toBe(
      true,
    );
  });

  it("has different words for every version of every letter", () => {
    const { messages } = content.copy;
    for (const event of Object.values(content.events.definitions)) {
      if (event.retellings === undefined) continue;
      expect(event.unique, event.id).toBe(false);
      const bodies = [event, ...event.retellings].map(({ bodyKey }) => messages[bodyKey]);
      expect(
        bodies.every((body) => body !== undefined),
        event.id,
      ).toBe(true);
      expect(new Set(bodies).size, event.id).toBe(bodies.length);
    }
  });
});
