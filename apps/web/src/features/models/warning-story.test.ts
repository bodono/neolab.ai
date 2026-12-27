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
  it("tells four different stories about a trait before one comes round again", () => {
    for (const underlyingCase of CASES) {
      for (const severityLabel of ["Weak", "Critical"] as const) {
        const anomalies = Array.from({ length: 5 }, (_, index) =>
          warning(index, underlyingCase, severityLabel),
        );
        const view = { models: { cards: [{ anomalies }] } };
        const stories = anomalies.map((anomaly) => warningStory(view, anomaly));
        const seen = stories.map((story) => story.seen);
        expect(new Set(seen.slice(0, 4)).size).toBe(4);
        expect(seen[4]).toBe(seen[0]);
        // An innocent explanation explains this story, not another one.
        const innocent = stories.map((story) => story.falseAlarm);
        expect(new Set(innocent.slice(0, 4)).size).toBe(4);
        expect(innocent[4]).toBe(innocent[0]);
      }
    }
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

  it("has a meaning and an innocent explanation for every trait", () => {
    for (const underlyingCase of CASES) {
      const story = warningStory({}, warning(1, underlyingCase));
      expect(story.meaning.length).toBeGreaterThan(20);
      expect(story.falseAlarm.length).toBeGreaterThan(20);
      expect(story.trait).not.toContain("-");
    }
  });
});
