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
      status: index % 2 === 0 ? ("confirmed" as const) : ("mitigated" as const),
    }));
    const view = { models: { cards: [{ anomalies }] } };
    const confirmed = anomalies.map((anomaly) => warningStory(view, anomaly).confirmed);
    expect(new Set(confirmed).size).toBe(12);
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
