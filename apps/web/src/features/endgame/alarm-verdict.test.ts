import { describe, expect, it } from "vitest";

import type { GameView } from "../../runtime/index.ts";
import { alarmVerdict } from "./alarm-verdict.ts";

type Outcome = "benign-operational-cause" | "confirmed-safety-signal";

function verdict(earlierAlarmsLikeIt: number, outcome?: Outcome): string {
  const artifact = {
    modelId: "model:1",
    displayName: "Aquarius-7",
    earlierAlarmsLikeIt,
    ...(outcome === undefined
      ? {}
      : {
          lastReviewedSignal: {
            incidentClass: "suspicious-signal",
            outcome,
            triggeredAtTick: 90,
            resolvedAtTick: 100,
          },
        }),
  };
  return alarmVerdict(
    {
      meta: { tick: 100 },
      models: { candidateCustody: { artifacts: [artifact] } },
    } as unknown as GameView,
    "model:1",
  );
}

describe("what an alarm turned out to be", () => {
  it.each([
    ["a false alarm", "benign-operational-cause", 3],
    ["a real alarm", "confirmed-safety-signal", 3],
    ["an alarm that nobody reviewed", undefined, 4],
  ] as const)("has new words for %s that comes again", (_name, outcome, wordings) => {
    const told = Array.from({ length: wordings }, (_, before) =>
      verdict(before, outcome),
    );
    expect(new Set(told).size).toBe(wordings);
    for (const line of told) expect(line).toContain("Aquarius-7");
    // After the last one the list begins again, and never runs out.
    expect(verdict(wordings, outcome)).toBe(told[0]);
  });

  it("never calls a model safe because an alarm was false", () => {
    expect(verdict(0, "benign-operational-cause")).toContain("does not prove");
    expect(verdict(1, "benign-operational-cause")).toContain("no safer");
    expect(verdict(2, "benign-operational-cause")).toContain("may be right");
  });
});
