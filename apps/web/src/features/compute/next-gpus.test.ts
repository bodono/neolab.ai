import { describe, expect, it } from "vitest";

import { nextGpusLine } from "./next-gpus.ts";

const volta = { displayName: "Volta", unlockAtWorldFrontierCapability: 28 };
const NEXT = "Next: Volta, once the best model in the world reaches FC 28.";

function rival(low: number, high: number) {
  return {
    latestCapabilitySignal: {
      kind: "benchmark",
      summary: "A benchmark",
      estimateRange: [low, high] as const,
      confidence: "high" as const,
      occurredAtTick: 10,
    },
  };
}

describe("what the shop says about the next GPUs", () => {
  it("gives the lab's own score when that is the best", () => {
    expect(nextGpusLine({ ...volta, ownBestCapability: 23.6 }, [rival(14, 20)])).toBe(
      `${NEXT} Yours is the best, at 24.`,
    );
  });

  it("gives a rival's score as the World page does, as an estimate", () => {
    expect(
      nextGpusLine({ ...volta, ownBestCapability: 12 }, [
        rival(9, 11),
        rival(20.4, 25.6),
      ]),
    ).toBe(`${NEXT} The best so far is thought to be at 20–26.`);
  });

  it("never says that a score has passed the mark while the GPUs aren't on sale", () => {
    for (const [own, range] of [
      [30, [10, 12]],
      [12, [28, 34]],
    ] as const) {
      expect(
        nextGpusLine({ ...volta, ownBestCapability: own }, [rival(range[0], range[1])]),
      ).toBe(`${NEXT} That could be any week now.`);
    }
  });

  it("says nothing about scores before there are any", () => {
    expect(nextGpusLine(volta, [{}])).toBe(NEXT);
  });
});
