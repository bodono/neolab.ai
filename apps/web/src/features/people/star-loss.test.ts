import { describe, expect, it } from "vitest";

import { starLossText } from "./star-loss.ts";

const handover = { programmeName: "Reasoning", slowerPercent: 15, weeks: 26 };
const rival = { labName: "xMind", fasterPercent: 8, weeks: 104 };

describe("what losing a star costs, in words", () => {
  it("says beforehand what would happen", () => {
    expect(starLossText({ handover, rival }, "if")).toBe(
      "If they leave, Reasoning runs 15% slower for 26 weeks while the team works out what they used to do, and xMind works 8% faster for two years.",
    );
    expect(starLossText({ rival }, "if")).toBe(
      "If they leave, xMind works 8% faster for two years.",
    );
  });

  it("says afterwards what is still true", () => {
    expect(
      starLossText(
        { handover: { ...handover, weeks: 20 }, rival: { ...rival, weeks: 80 } },
        "now",
      ),
    ).toBe(
      "Reasoning runs 15% slower for 20 weeks while the team works out what they used to do. xMind works 8% faster for 80 weeks.",
    );
  });

  it("doesn't count two years in weeks", () => {
    expect(starLossText({ rival: { ...rival, weeks: 103 } }, "now")).toBe(
      "xMind works 8% faster for nearly two years.",
    );
    expect(starLossText({ rival: { ...rival, weeks: 95 } }, "now")).toContain("95 weeks");
  });

  it("says nothing when nothing is lost", () => {
    expect(starLossText({}, "if")).toBeUndefined();
    expect(starLossText({}, "now")).toBeUndefined();
  });
});
