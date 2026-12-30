import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { betweenLaunchesAdvice, emptyPlacesAdvice } from "./race-advice.ts";

/** 167,000 GPUs where 377,000 fit, at $47.5B for a million of them. */
function lab(change: {
  readonly cash?: number;
  readonly net?: number;
  readonly owned?: number;
  readonly incoming?: number;
  readonly rival?: readonly [number, number];
}): GameView {
  const { cash = 219_000, net = 5_000, owned = 167_000, incoming = 0, rival } = change;
  return {
    compute: {
      totalOwnedPhysicalGpus: owned,
      pendingDeliveries: incoming === 0 ? [] : [{ physicalGpus: incoming }],
      currentGenerationId: "gpu.blackwell",
      purchaseTerms: {
        "gpu.blackwell": {
          bulkCostMillionsPerThousand: 47.5,
          recurringCostMillionsPerThousandPerCycle: 1,
        },
      },
    },
    facilities: { capacity: { supportedOwnedGpuCount: 377_000 } },
    finance: {
      balanceMillions: cash,
      netMillionsPerCycle: net,
      runway: { isInfinite: net > 0 },
    },
    models: { cards: [{ frontierCapabilityEstimate: 68 }] },
    world: {
      rivals:
        rival === undefined
          ? []
          : [{ labName: "ClopenAI", latestCapabilitySignal: { estimateRange: rival } }],
    },
  } as unknown as GameView;
}

describe("advice about empty GPU places", () => {
  it("says what filling them costs, beside what the lab has", () => {
    expect(emptyPlacesAdvice(lab({}))).toEqual({
      title: "210,000 GPU places are empty",
      reason:
        "Filling them all would cost about $10B, 5% of the cash. More GPUs mean faster research and larger models.",
      pressing: false,
    });
  });

  it("names a rival who is getting away, by the lowest estimate", () => {
    const behind = emptyPlacesAdvice(lab({ rival: [75, 83] }));
    expect(behind?.pressing).toBe(true);
    expect(behind?.title).toBe(
      "ClopenAI is pulling ahead, and 210,000 GPU places are empty",
    );
    expect(behind?.reason).toContain("at least 7 points stronger than yours");
    expect(emptyPlacesAdvice(lab({ rival: [66, 90] }))?.pressing).toBe(false);
  });

  it("keeps quiet when the lab is nearly full, short of money, or has ordered them", () => {
    expect(emptyPlacesAdvice(lab({ owned: 320_000 }))).toBeUndefined();
    expect(emptyPlacesAdvice(lab({ incoming: 180_000 }))).toBeUndefined();
    expect(emptyPlacesAdvice(lab({ cash: 20_000 }))).toBeUndefined();
    expect(emptyPlacesAdvice(lab({ net: -10 }))).toBeUndefined();
    expect(emptyPlacesAdvice(lab({ net: 100 }))).toBeUndefined();
  });
});

describe("advice between two launches", () => {
  const race = (opensInWeeks: number | undefined, range?: readonly [number, number]) =>
    betweenLaunchesAdvice({
      race: {
        launch: { ...(opensInWeeks === undefined ? {} : { opensInWeeks }) },
        rivals:
          range === undefined
            ? []
            : [
                {
                  labName: "DeepSearch AI",
                  estimateRangeWeeks: range,
                  timing: `in ${String(range[0])}–${String(range[1])} weeks`,
                },
              ],
      },
    } as unknown as GameView);

  it("puts the two dates next to each other", () => {
    expect(race(51, [65, 69])).toMatchObject({
      title: "The next launch begins with the next model",
      reason:
        "DeepSearch AI could launch in 65–69 weeks, and you may nominate again in 51 weeks. A launch takes weeks of its own, so have a better model trained and tested by then.",
    });
    expect(race(51, [40, 44])?.title).toBe(
      "DeepSearch AI could launch before you may try again",
    );
  });

  it("has nothing to say before a first launch, or without a rival", () => {
    expect(race(undefined, [65, 69])).toBeUndefined();
    expect(race(51)).toBeUndefined();
  });
});
