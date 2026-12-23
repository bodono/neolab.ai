import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { bonusSections } from "./bonuses-panel.tsx";

type ActiveModifier = GameView["activeModifiers"][number];

function modifier(
  id: string,
  sourceKind: string,
  remainingWeeks?: number,
): ActiveModifier {
  return {
    modifierId: id,
    sourceKind,
    sourceLabel: id,
    targetLabel: "Incident risk",
    effectLabel: "×0.9 (−10%)",
    tone: "helps",
    explanation: "",
    temporary: remainingWeeks !== undefined,
    ...(remainingWeeks === undefined ? {} : { remainingWeeks }),
  };
}

const shape = (modifiers: readonly ActiveModifier[]): readonly (readonly string[])[] =>
  bonusSections(modifiers).map((section) => [
    section.title,
    ...section.groups.map((group) => group.modifier.modifierId),
  ]);

describe("bonusSections", () => {
  it("puts what is wearing off first, soonest first, whatever it came from", () => {
    expect(
      shape([
        modifier("office", "facility"),
        modifier("later", "event", 20),
        modifier("sooner", "facility", 3),
        modifier("leader", "leader"),
      ]),
    ).toEqual([
      ["Wearing off", "sooner", "later"],
      ["Leader and founding mandate", "leader"],
      ["Facilities", "office"],
    ]);
  });

  it("never drops an effect whose source it does not recognise", () => {
    expect(shape([modifier("mystery", "something new")])).toEqual([
      ["Everything else", "mystery"],
    ]);
  });
});
