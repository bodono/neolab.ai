import { describe, expect, it } from "vitest";

import { warningStory } from "./warning-story.ts";

type Warning = Parameters<typeof warningStory>[1];
const CASES = [
  "alignment",
  "corrigibility",
  "situational-awareness",
  "deceptive-intent",
] as const;

function warning(
  index: number,
  underlyingCase: Warning["underlyingCase"],
  severityLabel: Warning["severityLabel"] = "Moderate",
): Warning {
  return {
    anomalyId: `anomaly:${String(index).padStart(3, "0")}`,
    createdAtTick: index,
    underlyingCase,
    severityLabel,
  };
}

describe("what a warning says the model did", () => {
  it("tells a dozen stories or more about a trait before one comes round again", () => {
    for (const underlyingCase of CASES) {
      for (const severityLabel of ["Weak", "Critical"] as const) {
        const anomalies = Array.from({ length: 40 }, (_, index) =>
          warning(index, underlyingCase, severityLabel),
        );
        const view = { models: { cards: [{ anomalies }] } };
        const stories = anomalies.map((anomaly) => warningStory(view, anomaly));
        const seen = stories.map((story) => story.seen);
        const round = new Set(seen).size;
        expect(round).toBeGreaterThanOrEqual(12);
        expect(new Set(seen.slice(0, round)).size).toBe(round);
        expect(seen[round]).toBe(seen[0]);
        // An innocent explanation explains this story, not another one.
        const innocent = stories.map((story) => story.falseAlarm);
        expect(new Set(innocent.slice(0, round)).size).toBe(round);
        expect(innocent[round]).toBe(innocent[0]);
      }
    }
  });

  it("says in new words each time that a warning turned out to be real", () => {
    const anomalies = Array.from({ length: 12 }, (_, index) => ({
      ...warning(index, CASES[index % CASES.length] ?? "alignment"),
      status:
        (["confirmed", "mitigating", "mitigated"] as const)[index % 3] ?? "confirmed",
    }));
    const view = { models: { cards: [{ anomalies }] } };
    const confirmed = anomalies.map((anomaly) => warningStory(view, anomaly).confirmed);
    expect(new Set(confirmed).size).toBe(12);
  });

  it("has new words each time that the second look settles nothing", () => {
    const anomalies: (Warning & { investigationAttempts: number })[] = [];
    const heard: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const latest = {
        ...warning(index, CASES[index % CASES.length] ?? "alignment"),
        investigationAttempts: 1,
      };
      anomalies.push(latest);
      heard.push(
        warningStory({ models: { cards: [{ anomalies }] } }, latest).inconclusive,
      );
    }
    expect(new Set(heard).size).toBe(10);

    // A third look at one of them is one more look, not an old one told again.
    const [first] = anomalies;
    if (first === undefined) throw new Error("Warning missing");
    const once = [first];
    const twice = [{ ...first, investigationAttempts: 2 }] as const;
    expect(
      warningStory({ models: { cards: [{ anomalies: twice }] } }, twice[0]).inconclusive,
    ).not.toBe(
      warningStory({ models: { cards: [{ anomalies: once }] } }, first).inconclusive,
    );
  });

  it("does not tell the same innocent story twice about one warning", () => {
    const first = warning(1, "corrigibility");
    const cleared = [1, 2, 3, 4].map(
      (investigationAttempts) =>
        warningStory({}, { ...first, investigationAttempts }).falseAlarm,
    );
    expect(cleared[0]).toBe(warningStory({}, first).falseAlarm);
    expect(new Set(cleared).size).toBe(4);
  });

  it("keeps a warning's story when later warnings arrive on other models", () => {
    const first = warning(3, "corrigibility");
    const alone = warningStory({ models: { cards: [{ anomalies: [first] }] } }, first);
    const later = warningStory(
      {
        models: {
          cards: [
            { anomalies: [warning(9, "corrigibility"), warning(1, "alignment")] },
            { anomalies: [first] },
          ],
        },
      },
      first,
    );
    expect(later).toEqual(alone);
  });

  it("keeps a warning's story when a later test sees more of the same thing", () => {
    const first = warning(1, "deceptive-intent", "Moderate");
    const stronger = {
      ...first,
      severityLabel: "Serious" as const,
      firstSeen: { severity: 48, label: "Moderate" as const },
    };
    expect(warningStory({}, stronger).seen).toBe(warningStory({}, first).seen);
  });

  it("has a meaning and an innocent explanation for every trait", () => {
    for (const underlyingCase of CASES) {
      const story = warningStory({}, warning(1, underlyingCase));
      expect(story.meaning.length).toBeGreaterThan(20);
      expect(story.falseAlarm.length).toBeGreaterThan(20);
      expect(story.trait).not.toContain("-");
    }
  });
});
