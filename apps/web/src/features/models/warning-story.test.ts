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

  it("repeats no story while there is a new one, however weak and strong ones mix", () => {
    const labels = ["Weak", "Critical", "Critical", "Moderate", "Serious"] as const;
    const anomalies = Array.from({ length: 20 }, (_, index) =>
      warning(index, "deceptive-intent", labels[index % labels.length] ?? "Weak"),
    );
    const view = { models: { cards: [{ anomalies }] } };
    const seen = anomalies.map((anomaly) => warningStory(view, anomaly).seen);
    expect(new Set(seen).size).toBe(20);
  });

  it("says in new words each time that a warning turned out to be real", () => {
    // The later warning about one model can be answered before the earlier one.
    const order = Array.from({ length: 28 }, (_, index) =>
      index % 2 ? index - 1 : index + 1,
    );
    const anomalies: (Warning & { status: "confirmed" | "mitigated" })[] = [];
    const confirmed = order.map((index) => {
      const latest = {
        ...warning(index, CASES[index % CASES.length] ?? "alignment"),
        status: "confirmed" as const,
      };
      const told = [...anomalies, latest];
      anomalies.push({ ...latest, status: index % 3 === 0 ? "confirmed" : "mitigated" });
      return warningStory({ models: { cards: [{ anomalies: told }] } }, latest).confirmed;
    });
    expect(new Set(confirmed).size).toBe(28);
  });

  it("keeps the words in which a warning was proved real", () => {
    const settled = {
      ...warning(1, "corrigibility"),
      status: "confirmed" as const,
      provedRealAfter: 0,
    };
    const said = warningStory(
      { models: { cards: [{ anomalies: [settled] }] } },
      settled,
    ).confirmed;
    const later = Array.from({ length: 5 }, (_, index) => ({
      ...warning(index + 2, "alignment"),
      status: "mitigated" as const,
      provedRealAfter: index + 1,
    }));
    const view = { models: { cards: [{ anomalies: [settled, ...later] }] } };
    expect(warningStory(view, settled).confirmed).toBe(said);
    const words = [settled, ...later].map((one) => warningStory(view, one).confirmed);
    expect(new Set(words).size).toBe(6);
  });

  it("counts the warnings about a trait that were real before this one", () => {
    const anomalies = [
      { ...warning(1, "alignment"), status: "mitigated" as const },
      { ...warning(2, "deceptive-intent"), status: "confirmed" as const },
      { ...warning(3, "alignment"), status: "resolved" as const },
      { ...warning(4, "alignment"), status: "confirmed" as const },
    ] as const;
    const view = { models: { cards: [{ anomalies }] } };
    expect(anomalies.map((anomaly) => warningStory(view, anomaly).realBefore)).toEqual([
      1, 0, 2, 1,
    ]);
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
    const first = { ...warning(1, "corrigibility"), status: "resolved" as const };
    const cleared = [1, 2, 3, 4].map(
      (times) =>
        warningStory(
          {},
          {
            ...first,
            investigationAttempts: times,
            ...(times === 1 ? {} : { clearedBefore: times - 1 }),
          },
        ).falseAlarm,
    );
    expect(cleared[0]).toBe(warningStory({}, first).falseAlarm);
    expect(new Set(cleared).size).toBe(4);
  });

  it("speaks of an earlier all-clear only if there was one", () => {
    // The first look settled nothing, so the second is the first to clear it.
    const second = {
      ...warning(1, "corrigibility"),
      status: "resolved" as const,
      investigationAttempts: 2,
    };
    expect(warningStory({}, second).falseAlarm).toBe(
      warningStory({}, warning(1, "corrigibility")).falseAlarm,
    );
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
