import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { researchHasNoGpus, whatARunLeaves, whoHasTheGpus } from "./research-gpus.ts";

function lab({
  projects = 0,
  customers = 0,
  fleet = 1_000,
  level = 40,
}: {
  readonly projects?: number;
  readonly customers?: number;
  readonly fleet?: number;
  readonly level?: number;
}): GameView {
  const free = fleet - projects;
  return {
    meta: {},
    market: { projectedRevenueMillionsPerCycle: 0 },
    compute: {
      totalPhysicalGpus: fleet,
      reservedPhysicalGpus: projects,
      allocatablePhysicalGpus: free,
      allocation: {
        serving: { physicalGpusPerWeek: customers },
        research: { physicalGpusPerWeek: free - customers },
      },
    },
    research: { capabilityDomains: [{ level }], safetyPrograms: [{ level: 100 }] },
  } as unknown as GameView;
}

describe("GPUs for research", () => {
  it("notices when projects and customers have taken them all", () => {
    expect(researchHasNoGpus(lab({ projects: 350, customers: 640 }))).toBe(false);
    expect(researchHasNoGpus(lab({ projects: 350, customers: 650 }))).toBe(true);
  });

  it("says nothing when there is nothing left to find, or no fleet yet", () => {
    expect(researchHasNoGpus(lab({ customers: 1_000, level: 100 }))).toBe(false);
    expect(researchHasNoGpus(lab({ fleet: 0 }))).toBe(false);
  });

  it("says who has them, the largest first", () => {
    expect(whoHasTheGpus(lab({ projects: 350, customers: 650 }))).toBe(
      "Customers have 65% of the GPUs and projects have 35%. Research only gets what is left.",
    );
    expect(whoHasTheGpus(lab({ projects: 1_000 }))).toBe(
      "Projects have 100% of the GPUs. Research only gets what is left.",
    );
  });

  it("says what a training run takes from research and from customers", () => {
    const busy = lab({ customers: 600 });
    expect(whatARunLeaves(busy, 100)).toEqual({
      text: "Until it ends, research has 75% of the GPUs that it has now.",
      stopsSomething: false,
      lostSalesMillionsPerCycle: 0,
    });
    expect(whatARunLeaves(busy, 400)).toEqual({
      text: "Customers keep their GPUs, but research gets none until it ends.",
      stopsSomething: true,
      lostSalesMillionsPerCycle: 0,
    });
    expect(whatARunLeaves(busy, 700)).toEqual({
      text: "Until it ends, research gets no GPUs and customers get 50% fewer.",
      stopsSomething: true,
      lostSalesMillionsPerCycle: 0,
    });
    expect(whatARunLeaves(busy, 1_000)).toEqual({
      text: "This takes every GPU. Customers and research get none until it ends.",
      stopsSomething: true,
      lostSalesMillionsPerCycle: 0,
    });
    const selling = {
      ...busy,
      market: { projectedRevenueMillionsPerCycle: 30_800 },
    } as unknown as GameView;
    expect(whatARunLeaves(selling, 1_000)?.text).toBe(
      "This takes every GPU. Customers and research get none until it ends. Sales of about $30.8B every 4 weeks stop too.",
    );
    expect(whatARunLeaves(selling, 700)).toEqual({
      text: "Until it ends, research gets no GPUs and customers get 50% fewer. That loses sales of about $15.4B every 4 weeks.",
      stopsSomething: true,
      lostSalesMillionsPerCycle: 15_400,
    });
    expect(whatARunLeaves(lab({}), 1_000)?.text).toBe(
      "This takes every GPU. Research gets none until it ends.",
    );
  });
});
