import { describe, expect, it } from "vitest";

import { planReplacement, type OldGpus } from "./replace-old-gpus.ts";

const gpus = (
  displayName: string,
  teraflopsPerGpu: number,
  sellablePhysicalGpus: number,
): OldGpus => ({
  generationId: displayName,
  displayName,
  teraflopsPerGpu,
  sellablePhysicalGpus,
});

describe("replacing old GPUs", () => {
  it("offers nothing to a lab without old GPUs it can sell", () => {
    expect(planReplacement([], 1_000_000)).toBeUndefined();
    expect(planReplacement([gpus("Volta", 28, 900)], 1_000_000)).toBeUndefined();
  });

  it("takes every old generation when most of the power is in new ones", () => {
    const plan = planReplacement(
      [gpus("Ampere", 80, 32_000), gpus("Volta", 28, 5_500)],
      25_000_000,
    );
    expect(plan).toEqual({
      parts: [
        { generationId: "Volta", displayName: "Volta", thousandUnits: 5 },
        { generationId: "Ampere", displayName: "Ampere", thousandUnits: 32 },
      ],
      thousandUnits: 37,
      teraflopsRemoved: 5_000 * 28 + 32_000 * 80,
      leavesSome: false,
    });
  });

  it("keeps at least half of the power running", () => {
    const plan = planReplacement([gpus("Ampere", 80, 100_000)], 8_000_000);
    expect(plan?.thousandUnits).toBe(50);
    expect(plan?.teraflopsRemoved).toBe(4_000_000);
    expect(plan?.leavesSome).toBe(true);
  });
});
