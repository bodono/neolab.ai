import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { heldSlotNote, majorProjectActionLabel } from "../major-projects.ts";

type Capacity = GameView["facilities"]["capacity"];

function lab(capacity: Partial<Capacity>): GameView {
  return {
    facilities: {
      capacity: {
        availableMajorProjectSlots: 1,
        slotsForNewWork: 0,
        newWorkStartsInWeeks: { 1: 32, 2: 40 },
        spareSlots: [],
        ...capacity,
      },
    },
  } as unknown as GameView;
}

const label = (view: GameView, weeks?: number, slots?: number): string =>
  majorProjectActionLabel(view, "Start", "Queue", {
    weeks,
    ...(slots === undefined ? {} : { slots }),
  });

describe("what a start button promises", () => {
  const held = lab({
    slotsHeldFor: { displayName: "Fusion Reactor Array", slotsNeeded: 2 },
    spareSlots: [
      { startsInWeeks: 0, forWeeks: 6 },
      { startsInWeeks: 9, forWeeks: 14 },
    ],
  });

  it("starts short work in a slot that a building can't use yet", () => {
    expect(label(held, 6)).toBe("Start");
    expect(label(held, 12)).toBe("Queue · waits about 9 weeks");
    expect(label(held, 20)).toBe("Queue · waits about 32 weeks");
    // Nobody said how long it runs, or it needs both slots itself.
    expect(label(held)).toBe("Queue · waits about 32 weeks");
    expect(label(held, 6, 2)).toBe("Queue · waits about 40 weeks");
  });

  it("says why long work waits beside a free slot, and what to do about it", () => {
    expect(heldSlotNote(held, { weeks: 20 })).toContain(
      "it is kept for Fusion Reactor Array",
    );
    expect(heldSlotNote(held, { weeks: 6 })).toBeUndefined();
    expect(
      heldSlotNote(lab({ availableMajorProjectSlots: 0 }), { weeks: 20 }),
    ).toBeUndefined();
  });

  it("promises no week when nobody can say", () => {
    expect(label(lab({ newWorkStartsInWeeks: {} }), 20)).toBe("Queue");
  });
});
