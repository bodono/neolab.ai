import type { GameState } from "../model/state.ts";
import { candidateDeclarationPauseCause } from "./candidate-programme.ts";

/**
 * The weeks in which the lab may not nominate a candidate while its rivals carry
 * on: the pause after a False Dawn or The Caretaker, and the recovery after a
 * withdrawal. Little else happens then, so a few decisions about the race are
 * certain to arrive (content/events/waiting.yaml).
 */
export interface NominationWait {
  readonly cause: "false-dawn" | "the-caretaker" | "withdrawal";
  readonly startedAt: number;
  readonly endsAt: number;
}

/** The week of the wait in which the first decision may arrive. */
export const FIRST_WAIT_DECISION_WEEK = 3;
/** A decision needs this long to count for anything before the wait is over. */
export const LAST_WAIT_DECISION_WEEKS_LEFT = 4;
/** These decisions say that a rival is about to launch, so one has to be. */
export const RIVAL_NEARLY_READY_WEEKS = 26;

export function nominationWait(state: Readonly<GameState>): NominationWait | undefined {
  const { endgame, endgameHistory } = state;
  const now = state.run.tick;
  const recovery = endgameHistory.recoveryObligation;
  if (recovery !== undefined) {
    // The lab decides what to do next when the recovery ends, so that choice is
    // still open for all of it. A Long Pause under negotiation would end the race.
    const underWay =
      endgame.stage === "recovery" &&
      (endgame.moratoriumNegotiation === undefined ||
        endgame.moratoriumResolution !== undefined);
    return underWay && now < recovery.recoveryEndsAt
      ? {
          cause: "withdrawal",
          startedAt: recovery.recoveryStartedAt,
          endsAt: recovery.recoveryEndsAt,
        }
      : undefined;
  }
  const until = endgameHistory.candidateDeclarationCooldownUntil;
  if (
    until === undefined ||
    until <= now ||
    endgame.stage !== "inactive" ||
    endgameHistory.pendingFalseDawnChoice !== undefined
  ) {
    return undefined;
  }
  const launch = endgameHistory.closedCrises?.findLast(
    (crisis) => crisis.outcome !== "retired",
  );
  return {
    cause: candidateDeclarationPauseCause(state),
    // Saves from before closed crises were recorded do not say when it began.
    startedAt: launch?.closedAt ?? now - FIRST_WAIT_DECISION_WEEK,
    endsAt: until,
  };
}

export type WaitDecisionDetector =
  | "nomination-wait"
  | "nomination-wait-false-dawn"
  | "nomination-wait-withdrawal"
  | "nomination-wait-rival-launching";

/**
 * Whether a decision of this kind may arrive this week. They share a key in any one
 * week, so when several could, only the one with the highest priority does.
 */
export function waitDecisionKey(
  state: Readonly<GameState>,
  detector: WaitDecisionDetector,
): string | undefined {
  const wait = nominationWait(state);
  const now = state.run.tick;
  if (
    wait === undefined ||
    now - wait.startedAt < FIRST_WAIT_DECISION_WEEK ||
    wait.endsAt - now < LAST_WAIT_DECISION_WEEKS_LEFT
  ) {
    return undefined;
  }
  const fits =
    detector === "nomination-wait-false-dawn"
      ? wait.cause === "false-dawn"
      : detector === "nomination-wait-withdrawal"
        ? wait.cause === "withdrawal"
        : detector === "nomination-wait-rival-launching"
          ? Object.values(state.world.rivals).some(
              ({ candidateCountdown: countdown }) =>
                countdown?.status === "active" &&
                countdown.completesAt - now <= RIVAL_NEARLY_READY_WEEKS,
            )
          : true;
  return fits ? `nomination-wait:${String(now)}` : undefined;
}
