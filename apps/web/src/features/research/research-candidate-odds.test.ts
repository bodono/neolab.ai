import { describe, expect, it } from "vitest";

import { researchCandidateOddsHeadline } from "./research-workspace.tsx";

const headline = (todayPercent?: number, topResearchPercent?: number): string =>
  researchCandidateOddsHeadline({
    runWeeks: 26,
    ...(todayPercent === undefined ? {} : { todayPercent }),
    ...(topResearchPercent === undefined ? {} : { topResearchPercent }),
  });

describe("superintelligence odds on the research screen", () => {
  it("sets today's odds beside the odds at the top of the ladder", () => {
    expect(headline(22, 61)).toBe("About 22% today, about 61% at level 100");
  });

  it("says when a model trained today would fall short", () => {
    expect(headline(undefined, 61)).toBe(
      "Too weak to qualify today, about 61% at level 100",
    );
    expect(headline()).toBe(
      "Too weak to qualify, even at level 100. You need more compute.",
    );
  });

  it("says when the ladder has nothing left to give", () => {
    expect(headline(61, 61)).toBe(
      "About 61% today. More research would barely change it.",
    );
  });

  it("never promises a certainty or rules a model out", () => {
    expect(headline(0, 16)).toBe("Under 1% today, about 16% at level 100");
    expect(headline(85, 100)).toBe("About 85% today, over 90% at level 100");
    expect(headline(96, 100)).toBe(
      "Over 90% today. More research would barely change it.",
    );
  });
});
