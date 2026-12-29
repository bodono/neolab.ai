import { formatValuation, type GameView } from "@neolab/sim/public";

/** The opening chapters bring research in only once the lab has a use for it. */
export function progressiveResearchAvailable(view: GameView): boolean {
  return (
    view.meta.labMaturity === undefined ||
    view.meta.labMaturity.features.includes("research")
  );
}

/** Projects take their GPUs first and customers second. Research gets what is left. */
function shares(view: GameView): {
  readonly customers: number;
  readonly research: number;
} {
  const { allocation } = view.compute;
  return {
    customers: Math.max(0, allocation.serving.physicalGpusPerWeek),
    research: Math.max(0, allocation.research.physicalGpusPerWeek),
  };
}

const percent = (part: number, whole: number): number =>
  whole <= 0 ? 0 : Math.round((part / whole) * 100);

/** Is every research programme standing still, with something left to find? */
export function researchHasNoGpus(view: GameView): boolean {
  const programmes = [
    ...view.research.capabilityDomains,
    ...view.research.safetyPrograms,
  ];
  return (
    progressiveResearchAvailable(view) &&
    view.compute.totalPhysicalGpus > 0 &&
    shares(view).research === 0 &&
    programmes.some(({ level }) => level < 100)
  );
}

/** Where the GPUs went, for the player who wonders why research has stopped. */
export function whoHasTheGpus(view: GameView): string {
  const fleet = view.compute.totalPhysicalGpus;
  const holders = [
    { who: "projects", part: percent(view.compute.reservedPhysicalGpus, fleet) },
    { who: "customers", part: percent(shares(view).customers, fleet) },
  ]
    .filter(({ part }) => part > 0)
    .toSorted((left, right) => right.part - left.part)
    .map(({ who, part }, index) =>
      index === 0
        ? `${who} have ${String(part)}% of the GPUs`
        : `${who} have ${String(part)}%`,
    );
  if (holders.length === 0) return "Research gets the GPUs that nobody else is using.";
  const said = holders.join(" and ");
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}. Research only gets what is left.`;
}

/** With no GPUs left for customers, everything that they pay stops too. */
function lostSales(view: GameView): string {
  const sales = view.market.projectedRevenueMillionsPerCycle;
  return sales < 1
    ? ""
    : ` Sales of about ${formatValuation(sales)} every 4 weeks stop too.`;
}

interface WhatARunLeaves {
  readonly text: string;
  /** Research stops, or customers lose out. The player should hear it first. */
  readonly stopsSomething: boolean;
}

/** What is left for customers and research while a run, or a swap of GPUs, lasts. */
export function whatARunLeaves(
  view: GameView,
  reservedPhysicalGpus: number,
  untilThen = "it ends",
): WhatARunLeaves | undefined {
  const now = shares(view);
  const left = Math.max(0, view.compute.allocatablePhysicalGpus - reservedPhysicalGpus);
  const customers = Math.min(now.customers, left);
  const research = left - customers;
  const customersLose = percent(now.customers - customers, now.customers);
  if (left === 0) {
    return {
      text:
        now.customers === 0
          ? `This takes every GPU. Research gets none until ${untilThen}.`
          : `This takes every GPU. Customers and research get none until ${untilThen}.${lostSales(view)}`,
      stopsSomething: now.customers > 0 || now.research > 0,
    };
  }
  if (research === 0) {
    return {
      text:
        customersLose > 0
          ? `Until ${untilThen}, research gets no GPUs and customers get ${String(customersLose)}% fewer.`
          : `Customers keep their GPUs, but research gets none until ${untilThen}.`,
      stopsSomething: true,
    };
  }
  const kept = percent(research, now.research);
  return kept >= 100
    ? undefined
    : {
        text: `Until ${untilThen}, research has ${String(kept)}% of the GPUs that it has now.`,
        stopsSomething: false,
      };
}
