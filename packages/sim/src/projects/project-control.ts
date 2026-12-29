import type { CompiledContent } from "@neolab/content-schema";

import { labFeatureUnlocked } from "../campaign/lab-maturity.ts";
import { AGI_COMPONENT_RULES } from "../endgame/candidate-programme.ts";
import { applyEffect } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { weeksUntilWarningAsksAgain } from "../evaluations/evaluations.ts";
import { formatValuation } from "../finance/valuation.ts";
import { EMERGENCY_BRIDGE_INTERVAL_WEEKS } from "../fundraising/fundraising.ts";
import type { LabId, ProjectId } from "../model/ids.ts";
import type { AuraCategory, GameState, ProjectState } from "../model/state.ts";
import { lobbyingObjectiveName } from "../politics/politics.ts";
import { cancelProject, queuedProjectsInOrder } from "./project-framework.ts";
import { isBuiltRoundTheClock } from "./round-the-clock.ts";

/**
 * What the player may do to their own project list: change the order of the
 * queue, take work off it, and stop work that is already running.
 */
export type ProjectQueueDirection = "first" | "earlier" | "later";

export interface ProjectCancellationQuote {
  /** `refund` while no week of work has been done; `stop` once some has. */
  readonly mode: "refund" | "stop";
  readonly refundCashMillions: number;
  readonly refundAura: number;
  /** What the player should know beyond the money, in plain words. */
  readonly notes: readonly string[];
  readonly blockers: readonly string[];
}

export interface ProjectMoveQuote {
  /** The project whose place it takes. */
  readonly takesPlaceOf?: ProjectId;
  readonly blockers: readonly string[];
}

const AURA_REFUND_CATEGORY: Partial<Record<ProjectState["kind"], AuraCategory>> = {
  evaluation: "evaluation",
  "anomaly-investigation": "evaluation",
  fundraising: "fundraising",
  lobbying: "politics",
};

function findOwnProject(
  state: Readonly<GameState>,
  labId: LabId,
  projectId: ProjectId,
): ProjectState | undefined {
  return state.labs[labId]?.projects.projectIds.includes(projectId) === true
    ? state.projects[projectId]
    : undefined;
}

export function ownProjectTitle(
  content: CompiledContent,
  project: Readonly<ProjectState>,
): string {
  const payload = project.payload;
  switch (payload.kind) {
    case "construction":
      return content.facilities[payload.facilityDefinitionId]?.displayName ?? "The build";
    case "training":
      return `${content.training.scales[payload.scale].displayName} training`;
    case "evaluation":
      return (
        content.evaluations.definitions[payload.evaluationDefinitionId]?.displayName ??
        "The test"
      );
    case "anomaly-investigation":
      return payload.mode === "mitigation"
        ? "Anomaly control remediation"
        : "Anomaly investigation";
    case "productisation":
      return content.deployment.productisation[payload.mode].displayName;
    case "fundraising":
      return content.fundraising.campaigns[payload.campaign].displayName;
    case "agi-component":
      return AGI_COMPONENT_RULES[payload.componentType].displayName;
    case "lobbying":
      return lobbyingObjectiveName(payload.objective);
    case "coalition":
      return "Coalition work";
    case "crisis":
      return "Crisis work";
  }
}

function amountPaid(project: Readonly<ProjectState>): {
  readonly cash: number;
  readonly aura: number;
} {
  const payload = project.payload;
  return {
    cash:
      payload.kind === "construction"
        ? payload.upfrontCostMillions
        : payload.kind === "fundraising"
          ? 0
          : payload.cashCostMillions,
    aura: "auraCost" in payload ? payload.auraCost : 0,
  };
}

/** No week of work has been done on it, so nothing has been used up yet. */
function isUntouched(state: Readonly<GameState>, project: ProjectState): boolean {
  return (
    project.status === "queued" ||
    (project.startedAt === state.run.tick && project.progress === 0)
  );
}

/** "$4B and 12 Aura", or undefined when nothing comes back. */
export function projectRefundLabel(
  quote: Pick<ProjectCancellationQuote, "refundCashMillions" | "refundAura">,
): string | undefined {
  const parts = [
    ...(quote.refundCashMillions > 0 ? [formatValuation(quote.refundCashMillions)] : []),
    ...(quote.refundAura > 0 ? [`${quote.refundAura.toFixed(0)} Aura`] : []),
  ];
  return parts.length === 0 ? undefined : parts.join(" and ");
}

export function quoteProjectCancellation(
  state: Readonly<GameState>,
  labId: LabId,
  projectId: ProjectId,
): ProjectCancellationQuote {
  const project = findOwnProject(state, labId, projectId);
  const none = { mode: "stop", refundCashMillions: 0, refundAura: 0, notes: [] } as const;
  if (
    project === undefined ||
    (project.status !== "queued" &&
      project.status !== "active" &&
      project.status !== "paused")
  ) {
    return { ...none, blockers: ["This project is no longer queued or running"] };
  }
  if (project.kind === "crisis") {
    return { ...none, blockers: ["Crisis work can't be stopped once it is ordered"] };
  }
  if (project.kind === "coalition") {
    return { ...none, blockers: ["Coalition work is promised to the other members"] };
  }
  // The opening chapters each ask for one job and draw on a credit line for
  // it. Dropping that job half-paid could leave the lab unable to go on.
  if (!labFeatureUnlocked(state, "people")) {
    return {
      ...none,
      blockers: ["Work can be stopped once the lab has closed its first funding round"],
    };
  }
  const untouched = isUntouched(state, project);
  const paid = amountPaid(project);
  const payload = project.payload;
  const notes: string[] = [];
  if (payload.kind === "training" && payload.successorEfficiencyApplied === true) {
    notes.push(
      untouched
        ? "The one-off successor training saving is kept for the next run."
        : "The one-off successor training saving was used by this run and is lost.",
    );
  }
  if (payload.kind === "training" && !untouched) {
    notes.push("The model is abandoned. Its GPUs are free again at once.");
  }
  if (payload.kind === "anomaly-investigation" && payload.mode !== "mitigation") {
    const warning = state.anomalies[payload.anomalyId];
    if (warning !== undefined && (warning.investigationAttempts ?? 0) === 0) {
      const weeks = weeksUntilWarningAsksAgain(warning);
      notes.push(
        weeks === 1
          ? "The warning asks for an answer again next week."
          : `The warning stays open and asks again in ${String(weeks)} weeks.`,
      );
    }
  }
  if (payload.kind === "lobbying" && payload.approach === "aggressive-access") {
    notes.push("The rise in Capture Concern stays: people saw the lab ask.");
  }
  if (untouched && isBuiltRoundTheClock(state, project)) {
    notes.push("The money for building day and night is not returned.");
  }
  return {
    mode: untouched ? "refund" : "stop",
    refundCashMillions: untouched ? paid.cash : 0,
    refundAura: untouched ? paid.aura : 0,
    notes,
    blockers: [],
  };
}

export function cancelOwnProject(
  tx: SimulationTransaction,
  content: CompiledContent,
  labId: LabId,
  projectId: ProjectId,
): void {
  const quote = quoteProjectCancellation(tx.read(), labId, projectId);
  if (quote.blockers.length > 0) throw new Error(quote.blockers.join("; "));
  const project = tx.read().projects[projectId];
  if (project === undefined) throw new Error(`Unknown project ${projectId}`);
  cancelProject(tx, projectId);
  const source = { kind: "system", id: projectId } as const;
  if (quote.refundCashMillions > 0) {
    applyEffect(
      tx,
      {
        kind: "add-resource",
        subject: { type: "lab", labId },
        resource: "cash",
        amount: quote.refundCashMillions,
        financeCategory: "project-cost",
      },
      source,
    );
  }
  if (quote.refundAura > 0) {
    applyEffect(
      tx,
      {
        kind: "add-resource",
        subject: { type: "lab", labId },
        resource: "aura-spendable",
        amount: quote.refundAura,
        auraChangeKind: "refund",
        auraCategory: AURA_REFUND_CATEGORY[project.kind] ?? "other",
      },
      source,
    );
  }
  const payload = project.payload;
  const returned = projectRefundLabel(quote);
  const title = ownProjectTitle(content, project);
  tx.update((draft) => {
    const lab = draft.labs[labId];
    if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
    if (quote.mode === "refund") {
      if (payload.kind === "training" && payload.successorEfficiencyApplied === true) {
        draft.endgameHistory.successorEfficiencyGrantConsumed = false;
        // Runs queued before the rate was recorded derive it from the saving.
        lab.flags["endgame:successor-efficiency-rate"] =
          payload.successorEfficiencyRate ??
          1 - 1 / (payload.successorComputeEfficiencyMultiplier ?? 1);
      }
      if (payload.kind === "fundraising") {
        draft.fundraising.cooldownUntil[payload.campaign] = draft.run.tick;
        if (
          payload.campaign === "quiet-bridge" &&
          draft.fundraising.emergencyBridgeAvailableAt ===
            project.createdAt + EMERGENCY_BRIDGE_INTERVAL_WEEKS
        ) {
          draft.fundraising.emergencyBridgeAvailableAt = draft.run.tick;
        }
      }
    }
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        quote.mode === "refund"
          ? `${title} called off before it began${returned === undefined ? "" : `; ${returned} returned`}.`
          : `${title} stopped before it was finished. The money already spent is gone.`,
    });
  });
}

export function quoteProjectMove(
  state: Readonly<GameState>,
  labId: LabId,
  projectId: ProjectId,
  direction: ProjectQueueDirection,
): ProjectMoveQuote {
  const project = findOwnProject(state, labId, projectId);
  if (project?.status !== "queued") {
    return { blockers: ["Only work that is still waiting can be moved"] };
  }
  if (project.kind === "crisis") {
    return { blockers: ["Crisis work is always first in the queue"] };
  }
  const order = queuedProjectsInOrder(state, labId).filter(
    (candidate) => candidate.kind !== "crisis",
  );
  const index = order.findIndex((candidate) => candidate.id === projectId);
  const target = order[{ first: 0, earlier: index - 1, later: index + 1 }[direction]];
  return target === undefined || target.id === projectId
    ? {
        blockers: [direction === "later" ? "Already last" : "Already first in the queue"],
      }
    : { takesPlaceOf: target.id, blockers: [] };
}

export function moveQueuedProject(
  tx: SimulationTransaction,
  labId: LabId,
  projectId: ProjectId,
  direction: ProjectQueueDirection,
): void {
  const { blockers, takesPlaceOf } = quoteProjectMove(
    tx.read(),
    labId,
    projectId,
    direction,
  );
  if (takesPlaceOf === undefined) throw new Error(blockers.join("; "));
  tx.update((draft) => {
    const lab = draft.labs[labId];
    if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
    const ids = lab.projects.projectIds;
    const to = ids.indexOf(takesPlaceOf);
    // Everything between the two places keeps its order.
    ids.splice(ids.indexOf(projectId), 1);
    ids.splice(to, 0, projectId);
  });
}
