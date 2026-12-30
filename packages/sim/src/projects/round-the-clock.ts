import { applyEffect } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { cannotPay } from "../finance/affordability.ts";
import { formatValuation } from "../finance/valuation.ts";
import type { LabId, ProjectId } from "../model/ids.ts";
import type { GameState, ProjectState } from "../model/state.ts";
import { weeksOfWorkLeft } from "./progress.ts";

/**
 * What money can do for a lab in a hurry: build one of the big works day and night.
 * It saves a quarter of the weeks that are left, once per job. The price is many
 * times the job's own, and some of the checks that make a building easy to shut
 * down never happen, so the lab's own Practical Control drops for good. A lab that
 * has none of its own left has nothing more to skip.
 */
export const ROUND_THE_CLOCK_MINIMUM_COST_MILLIONS = 1_000;
export const ROUND_THE_CLOCK_SHARE_SAVED = 0.25;
/** Hurrying a job from its first week costs this many times the job itself. */
export const ROUND_THE_CLOCK_PRICE_MULTIPLE = 10;
export const ROUND_THE_CLOCK_CONTROL_COST = 3;

export interface RoundTheClockQuote {
  readonly costMillions: number;
  readonly weeksSaved: number;
  /** Weeks until the work is finished if the money is paid now. */
  readonly weeksLeftAfter: number;
  readonly controlCost: number;
  readonly blockers: readonly string[];
}

function roundTheClockFlag(projectId: ProjectId): string {
  return `round-the-clock:${projectId}`;
}

export function isBuiltRoundTheClock(
  state: Readonly<GameState>,
  project: Readonly<ProjectState>,
): boolean {
  return (
    state.labs[project.ownerLabId]?.flags[roundTheClockFlag(project.id)] !== undefined
  );
}

function buildingCostMillions(project: Readonly<ProjectState>): number | undefined {
  switch (project.payload.kind) {
    case "construction":
      return project.payload.upfrontCostMillions;
    case "agi-component":
      return project.payload.cashCostMillions;
    default:
      return undefined;
  }
}

/** Undefined for work that money cannot hurry: small buildings, tests and training. */
export function quoteRoundTheClock(
  state: Readonly<GameState>,
  labId: LabId,
  projectId: ProjectId,
): RoundTheClockQuote | undefined {
  const lab = state.labs[labId];
  const project =
    lab?.projects.projectIds.includes(projectId) === true
      ? state.projects[projectId]
      : undefined;
  if (lab === undefined || project?.status !== "active") return undefined;
  const cost = buildingCostMillions(project);
  if (cost === undefined || cost < ROUND_THE_CLOCK_MINIMUM_COST_MILLIONS) {
    return undefined;
  }
  const weeksLeft = weeksOfWorkLeft(project);
  const weeksSaved = Math.floor(weeksLeft * ROUND_THE_CLOCK_SHARE_SAVED);
  // Too late to hurry it, unless the crews are already on.
  if (weeksSaved < 1) return undefined;
  const quarterOfTheJob = project.expectedDurationWeeks * ROUND_THE_CLOCK_SHARE_SAVED;
  const costMillions = Math.round(
    (cost * ROUND_THE_CLOCK_PRICE_MULTIPLE * weeksSaved) / quarterOfTheJob,
  );
  const blockers: string[] = [];
  if (isBuiltRoundTheClock(state, project)) {
    blockers.push("This is already being built day and night");
  } else if (lab.safety.practicalControlStrength < ROUND_THE_CLOCK_CONTROL_COST) {
    // The control on the Safety page also counts research and buildings, which no
    // night shift can wear down.
    blockers.push(
      "The lab has no careful habits of its own left to skip. The Practical Control it still has comes from research and buildings. Repairing a confirmed warning brings some back",
    );
  } else if (cannotPay(lab.finance.cash, costMillions)) {
    blockers.push("Not enough cash");
  }
  return {
    costMillions,
    weeksSaved,
    weeksLeftAfter: weeksLeft - weeksSaved,
    controlCost: ROUND_THE_CLOCK_CONTROL_COST,
    blockers,
  };
}

export function buildRoundTheClock(
  tx: SimulationTransaction,
  labId: LabId,
  projectId: ProjectId,
  title: string,
): void {
  const quote = quoteRoundTheClock(tx.read(), labId, projectId);
  if (quote === undefined) {
    throw new Error("Money cannot hurry this work");
  }
  if (quote.blockers.length > 0) throw new Error(quote.blockers.join("; "));
  const flag = roundTheClockFlag(projectId);
  const source = { kind: "system", id: flag } as const;
  const subject = { type: "lab", labId } as const;
  applyEffect(
    tx,
    {
      kind: "add-resource",
      subject,
      resource: "cash",
      amount: 0 - quote.costMillions,
      financeCategory: "project-cost",
    },
    source,
  );
  applyEffect(
    tx,
    {
      kind: "add-rating",
      subject,
      rating: "practicalControlStrength",
      amount: 0 - quote.controlCost,
    },
    source,
  );
  tx.update((draft) => {
    const mutable = draft.projects[projectId];
    const lab = draft.labs[labId];
    if (mutable === undefined || lab === undefined) {
      throw new Error(`Unknown project ${projectId}`);
    }
    // The weeks already worked stay worked; only what is left gets shorter.
    const weeksDone = Math.round(mutable.progress * mutable.expectedDurationWeeks);
    mutable.expectedDurationWeeks = weeksDone + quote.weeksLeftAfter;
    mutable.progress = weeksDone / mutable.expectedDurationWeeks;
    lab.flags[flag] = draft.run.tick;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `${title} is being built day and night, for ${formatValuation(quote.costMillions)}. It will be ready ${String(quote.weeksSaved)} ${quote.weeksSaved === 1 ? "week" : "weeks"} sooner. The neighbours have bought thicker curtains.`,
      category: "narrative",
      source,
      relatedIds: [projectId],
    });
  });
}
