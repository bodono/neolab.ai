import { isDisputedClaim } from "../features/endgame/disputed-claim.ts";
import type { GameView } from "../runtime/index.ts";

/**
 * Identifies a crisis decision that should interrupt the ordinary dashboard.
 *
 * Confirmation attempts deliberately include their history length: a disputed
 * attempt returns to the same stage, but is a new decision and must not inherit
 * a previous "decide later" dismissal. Once a proof has been committed, its
 * progress belongs in the crisis command room rather than a blocking overlay.
 *
 * A contained breach sends the candidate back to the choice of a route, and the next
 * route asks the same questions with the same answers. They are new decisions too.
 */
export function crisisDecisionKey(view: GameView): string | undefined {
  if (!view.endgame.active) return undefined;
  const actions = view.endgame.stageActions;
  const crisis = `${view.endgame.candidate?.modelId ?? "candidate-activation"}:${String(view.endgame.crisisStartedAtTick)}`;
  const breaches = view.endgame.containedBreaches;
  const prefix = breaches === 0 ? crisis : `${crisis}:breach-${String(breaches)}`;
  if (actions.kind === "confirmation") {
    if (actions.committed) return undefined;
    return `${prefix}:confirmation:${String(actions.history.length)}`;
  }
  if (actions.kind === "evidence-sprint") {
    if (actions.pendingRemediation !== undefined) {
      return `${prefix}:remediation:${actions.pendingRemediation.result.modelId}`;
    }
    if (actions.committed) return undefined;
    // One key per finished test and response, so each result asks for the next step.
    const finished = actions.responses.filter((response) => response.completed).length;
    const tests = view.endgame.proofHistory.length;
    return `${prefix}:next-step:${String(tests)}:${String(finished)}`;
  }
  if (actions.kind === "pressure-collision") {
    if (!actions.resolved) return `${prefix}:pressure-collision`;
    return actions.canEnterFinalReview ? `${prefix}:compile-final-review` : undefined;
  }
  if (actions.kind === "final-review") {
    return `${prefix}:final-review`;
  }
  if (
    actions.kind === "rollout" &&
    actions.awaitingDecision &&
    actions.currentBeat !== "settlement"
  ) {
    const optionKey = actions.options.map((option) => option.id).join(",");
    return `${prefix}:rollout:${actions.currentBeat}:${optionKey}`;
  }
  // Time stays stopped until the shutdown is proven, so a failed order asks again.
  if (actions.kind === "retirement-attempt") {
    return `${prefix}:retirement:${String(actions.attemptNumber)}`;
  }
  // The recovery ends at a fork in the road, and time stops there too.
  if (actions.kind === "recovery" && actions.phase === "awaiting-path") {
    return `${prefix}:recovery-path`;
  }
  return undefined;
}

/** Is the open question asked in a window of its own, whatever page is showing? */
export function crisisDecisionHasOwnWindow(view: GameView): boolean {
  if (!view.endgame.active) return false;
  const actions = view.endgame.stageActions;
  return (
    (actions.kind === "pressure-collision" && !actions.resolved) ||
    (actions.kind === "rollout" &&
      actions.awaitingDecision &&
      actions.currentBeat !== "settlement" &&
      actions.options.length > 0)
  );
}

export interface CrisisDecisionWait {
  readonly headline: string;
  readonly actionLabel: string;
}

/**
 * Names the crisis decision the player still owes, for the banner that stays up
 * while it is open. Most of them may wait while the clock runs, so the reminder has
 * to outlast the window that first asked.
 */
export function crisisDecisionWait(view: GameView): CrisisDecisionWait | undefined {
  if (!view.endgame.active || crisisDecisionKey(view) === undefined) return undefined;
  const actions = view.endgame.stageActions;
  switch (actions.kind) {
    case "confirmation":
      return isDisputedClaim(actions)
        ? {
            headline: "The claim is disputed. Test it again, launch it, or withdraw it?",
            actionLabel: "Decide the next step",
          }
        : {
            headline: "Choose how to prove the capability claim",
            actionLabel: "Choose your proof",
          };
    case "evidence-sprint":
      return actions.pendingRemediation === undefined
        ? {
            headline: "Fix the model, launch it, or withdraw it?",
            actionLabel: "Decide the next step",
          }
        : {
            headline: "Choose which version stays your candidate",
            actionLabel: "Choose the weights",
          };
    case "pressure-collision":
      return actions.resolved
        ? {
            headline: "The final review is ready to compile",
            actionLabel: "Compile the final review",
          }
        : {
            headline: `${actions.title}: no answer yet`,
            actionLabel: "Choose an answer",
          };
    case "final-review":
      return {
        headline: "Choose a deployment route",
        actionLabel: "Choose a route",
      };
    case "rollout":
      return {
        headline: "Time is stopped until you answer the trial's question",
        actionLabel: "Answer the rollout question",
      };
    case "retirement-attempt":
      return {
        headline: "The shutdown is not proven. Time is stopped until you order it again",
        actionLabel: "Order the shutdown again",
      };
    case "recovery":
      return {
        headline:
          "The recovery is over. Time is stopped until you choose what comes next",
        actionLabel: "Choose what comes next",
      };
    default:
      return undefined;
  }
}
