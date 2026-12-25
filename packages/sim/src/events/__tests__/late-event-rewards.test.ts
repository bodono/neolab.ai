import { describe, expect, it } from "vitest";

import {
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

const content: CompiledContent = validateCompiledContent(rawBundle);
type Prerequisites = EventDefinition["prerequisites"];

/**
 * By this frontier capability the lab's own evaluation record is full in every
 * game measured, so changing it does nothing.
 */
const RECORD_FULL_FROM = 55;

/** The lowest frontier capability at which the event can come up. */
function capabilityGate(predicate: Prerequisites): number {
  switch (predicate.type) {
    case "all":
      return Math.max(0, ...predicate.items.map(capabilityGate));
    case "any":
      return Math.min(...predicate.items.map(capabilityGate));
    case "compare":
      return predicate.metric.endsWith(".frontierCapability") &&
        (predicate.op === "gte" || predicate.op === "gt")
        ? Number(predicate.value)
        : 0;
    default:
      return 0;
  }
}

/** Every rating an event can change: at once, by chance or later on. */
function ratingsIn(value: unknown): readonly string[] {
  if (Array.isArray(value)) return value.flatMap(ratingsIn);
  if (typeof value !== "object" || value === null) return [];
  const own =
    "kind" in value &&
    value.kind === "add-rating" &&
    "rating" in value &&
    typeof value.rating === "string"
      ? [value.rating]
      : [];
  return [...own, ...Object.values(value).flatMap(ratingsIn)];
}

const late = Object.values(content.events.definitions).filter(
  (definition) => capabilityGate(definition.prerequisites) >= RECORD_FULL_FROM,
);

describe("late event rewards", () => {
  it("finds the late events and the ratings they change", () => {
    expect(late.map((definition) => definition.id)).toEqual(
      expect.arrayContaining([
        "base:event.ai.alignment-faking",
        "base:event.office.revolving-door",
        "base:event.research.pacing-brakes",
      ]),
    );
    expect(
      new Set(late.flatMap((definition) => ratingsIn(definition.options))),
    ).toContain("practicalControlStrength");
  });

  it("never pays in evaluation quality, which no longer counts", () => {
    const wasted = late.flatMap((definition) =>
      definition.options.flatMap((option) =>
        ratingsIn(option)
          .filter((rating) => rating === "evalQuality")
          .map(() => `${definition.id} ${option.id}`),
      ),
    );
    expect(wasted).toEqual([]);
  });
});
