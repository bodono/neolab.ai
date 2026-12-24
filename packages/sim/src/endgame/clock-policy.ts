import type { ModelId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";

export type EndgameClockStopReason =
  | "containment-failure"
  | "false-dawn-future"
  | "final-deployment-decision"
  | "recovery-path-decision"
  | "retirement-unresolved"
  | "rollout-decision"
  | "world-waiting";

/**
 * A stage transition may auto-pause without stopping the crisis clock.
 * This predicate is reserved for decisions and sealed sequences where another
 * simulation tick would bypass the action that must resolve the state.
 */
export function endgameClockStopReason(
  state: Readonly<Pick<GameState, "endgame" | "endgameHistory" | "run">>,
): EndgameClockStopReason | undefined {
  const endgame = state.endgame;
  if (
    state.endgameHistory.pendingFalseDawnChoice !== undefined &&
    state.endgameHistory.pendingFalseDawnChoice.phase !== "moratorium-negotiating"
  ) {
    return "false-dawn-future";
  }
  if (endgame.stage === "world-waiting") return "world-waiting";
  if (endgame.stage === "containment-failure") return "containment-failure";
  if (endgame.stage === "retirement-attempt") return "retirement-unresolved";
  if (
    endgame.stage === "recovery" &&
    endgame.postRetirementChoice === undefined &&
    state.run.tick >= endgame.recoveryEndsAt
  ) {
    return "recovery-path-decision";
  }
  if (endgame.stage === "rollout" && endgame.awaitingDecision) {
    // The trial cannot move on without an answer, so only the rivals would gain.
    return endgame.currentBeat === "settlement"
      ? "final-deployment-decision"
      : "rollout-decision";
  }
  return undefined;
}

/** The candidate is chosen and its story is not over yet. */
const CANDIDATE_LIVE_STAGES: ReadonlySet<GameState["endgame"]["stage"]> = new Set([
  "confirmation",
  "evidence-sprint",
  "pressure-collision",
  "final-review",
  "rollout",
  "world-waiting",
  "containment-failure",
  "retirement-attempt",
]);

/**
 * While a nominated candidate is live, ordinary lab business waits: publication
 * choices, research directions, and warnings about models nobody is using. They
 * neither stop the clock nor open a window until the crisis ends. Choosing the
 * candidate and recovering from a retirement do not hold anything, because the
 * player may stay in either for as long as they like.
 */
export function crisisHoldsLabBusiness(
  state: Readonly<Pick<GameState, "endgame">>,
): boolean {
  return CANDIDATE_LIVE_STAGES.has(state.endgame.stage);
}

/** Is a warning about this model part of the crisis, or can it wait until after? */
export function crisisHoldsModelWarning(
  state: Readonly<GameState>,
  modelId: ModelId,
): boolean {
  if (!crisisHoldsLabBusiness(state)) return false;
  if ("candidateModelId" in state.endgame && state.endgame.candidateModelId === modelId) {
    return false;
  }
  const lab = state.labs[state.run.playerLabId];
  return (
    lab?.models.currentModelId !== modelId && lab?.models.commercialModelId !== modelId
  );
}
