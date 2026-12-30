import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { bestLeadMove, fieldIsFinished } from "./field-leads.ts";

const star = (name: string, targetId: string | undefined, bonus: number) => ({
  displayName: name,
  status: "employed",
  ...(targetId === undefined ? {} : { assignment: { targetId } }),
  researchSkills: [{ programmeId: "security", leadOutputBonusPercent: bonus }],
});

/** Robotics is finished. How far Security has come, and who works here, varies. */
function lab(security: number, ...roster: readonly object[]): GameView {
  return {
    people: { roster },
    research: {
      capabilityDomains: [{ programId: "robotics", name: "Robotics", level: 100 }],
      safetyPrograms: [{ programId: "security", name: "Security", level: security }],
    },
  } as unknown as GameView;
}

describe("research fields that are finished", () => {
  it("names the star who would add the most somewhere else", () => {
    expect(fieldIsFinished(lab(40), "robotics")).toBe(true);
    expect(fieldIsFinished(lab(40), "security")).toBe(false);
    expect(fieldIsFinished(lab(40), undefined)).toBe(false);

    const alone = bestLeadMove(
      lab(40, star("Bo", "robotics", 9), star("Ada", "robotics", 15)),
    );
    expect(alone).toMatchObject({ from: "Robotics", to: "Security", bonusPercent: 15 });
    expect(alone?.star.displayName).toBe("Ada");
    expect(alone?.present).toBeUndefined();

    const taken = lab(40, star("Ada", "robotics", 15), star("Bo", "security", 6));
    expect(bestLeadMove(taken)?.present).toEqual({ name: "Bo", bonusPercent: 6 });
  });

  it("is quiet when a move would bring little or nothing", () => {
    const asGood = lab(40, star("Ada", "robotics", 15), star("Bo", "security", 12));
    expect(bestLeadMove(asGood)).toBeUndefined();
    expect(bestLeadMove(lab(100, star("Ada", "robotics", 15)))).toBeUndefined();
    expect(bestLeadMove(lab(40, star("Ada", undefined, 15)))).toBeUndefined();
  });
});
