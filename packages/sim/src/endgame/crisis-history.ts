import type { ModelId } from "../model/ids.ts";
import type { ClosedCrisisState, GameState } from "../model/state.ts";

export interface NominatedCrisis {
  readonly candidateModelId: ModelId;
  readonly startedAt: number;
  /** Absent while the crisis is still the live one. */
  readonly closedAt?: number;
  readonly outcome?: ClosedCrisisState["outcome"];
}

/**
 * Every Deployment Crisis the player's lab has entered by nominating a candidate,
 * oldest first. A False Dawn, a Caretaker and a retirement each close the crisis and
 * return the run to ordinary play, so the live stage alone cannot say whether a run
 * ever reached one. The Long Pause reopens the crisis it came from: that is one
 * crisis, not two.
 */
export function nominatedCrises(
  state: Readonly<Pick<GameState, "endgame" | "endgameHistory">>,
): readonly NominatedCrisis[] {
  const closed = (state.endgameHistory.closedCrises ?? []).map(
    (crisis): NominatedCrisis => ({
      candidateModelId: crisis.candidateModelId,
      startedAt: crisis.crisisStartedAt,
      closedAt: crisis.closedAt,
      outcome: crisis.outcome,
    }),
  );
  const live = state.endgame;
  if (live.stage === "inactive" || live.stage === "candidate-activation") return closed;
  return [
    ...closed.filter(
      (crisis) =>
        crisis.candidateModelId !== live.candidateModelId ||
        crisis.startedAt !== live.crisisStartedAt,
    ),
    { candidateModelId: live.candidateModelId, startedAt: live.crisisStartedAt },
  ];
}
