import type { GameView } from "../runtime/index.ts";

/**
 * Identifies a crisis decision that should interrupt the ordinary dashboard.
 *
 * Confirmation attempts deliberately include their history length: a disputed
 * attempt returns to the same stage, but is a new decision and must not inherit
 * a previous "decide later" dismissal. Once a proof has been committed, its
 * progress belongs in the crisis command room rather than a blocking overlay.
 */
export function crisisDecisionKey(view: GameView): string | undefined {
  if (!view.endgame.active) return undefined;
  const actions = view.endgame.stageActions;
  const prefix = `${view.endgame.candidate?.modelId ?? "candidate-activation"}:${String(view.endgame.crisisStartedAtTick)}`;
  if (actions.kind === "confirmation") {
    if (actions.committed) return undefined;
    return `${prefix}:confirmation:${String(actions.history.length)}`;
  }
  if (actions.kind === "evidence-sprint") {
    if (actions.pendingRemediation !== undefined) {
      return `${prefix}:remediation:${actions.pendingRemediation.result.modelId}`;
    }
    if (actions.committed) return undefined;
    // One key per finished response, so each result asks for the next step.
    const finished = actions.responses.filter((response) => response.completed).length;
    return `${prefix}:safety-response:${String(finished)}`;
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
  return undefined;
}

export interface CrisisDecisionWait {
  readonly headline: string;
  readonly actionLabel: string;
}

/**
 * Names the crisis decision the player still owes, for the banner that stays up
 * while it is open. Waiting is legal and the clock keeps running, so the reminder
 * has to outlast the window that first asked.
 */
export function crisisDecisionWait(view: GameView): CrisisDecisionWait | undefined {
  if (!view.endgame.active || crisisDecisionKey(view) === undefined) return undefined;
  const actions = view.endgame.stageActions;
  switch (actions.kind) {
    case "confirmation":
      return {
        headline: "Choose how to prove the capability claim",
        actionLabel: "Choose your proof",
      };
    case "evidence-sprint":
      return actions.pendingRemediation === undefined
        ? {
            headline: "Choose a safety response",
            actionLabel: "Choose a safety response",
          }
        : {
            headline: "Choose which weights stay the candidate",
            actionLabel: "Choose the weights",
          };
    case "pressure-collision":
      return actions.resolved
        ? {
            headline: "The final review is ready to compile",
            actionLabel: "Compile the final review",
          }
        : { headline: "Answer the pressure on the lab", actionLabel: "Choose an answer" };
    case "final-review":
      return {
        headline: "Choose a deployment route",
        actionLabel: "Choose a route",
      };
    case "rollout":
      return {
        headline: "The rollout is held until you answer",
        actionLabel: "Answer the rollout question",
      };
    case "retirement-attempt":
      return {
        headline: "The shutdown is not proven. Time is stopped until you order it again",
        actionLabel: "Order the shutdown again",
      };
    default:
      return undefined;
  }
}

/** How long a deferred rollout question stays closed while it holds the route. */
const ROLLOUT_QUESTION_RETURNS_AFTER_WEEKS = 2;

/**
 * A deferred decision stays closed, except a rollout question: that one is holding
 * the player's own launch, so it comes back.
 */
export function crisisDecisionDeferred(
  view: GameView,
  key: string,
  deferredAtTick: ReadonlyMap<string, number>,
): boolean {
  const deferredAt = deferredAtTick.get(key);
  if (deferredAt === undefined) return false;
  if (!view.endgame.active || view.endgame.stageActions.kind !== "rollout") return true;
  return view.meta.tick - deferredAt < ROLLOUT_QUESTION_RETURNS_AFTER_WEEKS;
}
