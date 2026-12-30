import { useEffect, useRef } from "react";
import type { AutoPauseReason, GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime, ClockView } from "../../runtime/index.ts";
import { isModalOpen, useModalOpen } from "../overlays/modal-focus-boundary.tsx";

/** Stops that open a window of their own, so with no window open they are answered. */
const ANSWERED_BY_THEIR_WINDOW: ReadonlySet<AutoPauseReason> = new Set([
  "anomaly-detected",
  "anomaly-investigation-complete",
  "candidate-hazard",
  "funding-offers",
  "gpu-generation",
  "paper-discovered",
  "race-emergency",
  "research-direction",
  "rival-crisis-stage",
  "rival-final-year",
  "urgent-event",
  "world-first-paper",
  "world-phase",
]);

/**
 * Is something still waiting for the player when no window is open? Only then does
 * the clock stay stopped. A stop without a window of its own (a finished training
 * run, a bankruptcy warning) is still unread, so it keeps the clock.
 */
export function clockStillNeeded({
  autoPauseReasons,
  crisisDecisionOpen,
  racing,
  view,
}: {
  readonly autoPauseReasons: readonly AutoPauseReason[];
  /** A crisis decision the player has neither made nor put off. */
  readonly crisisDecisionOpen: boolean;
  /** Outside the race a new model has a window of its own, which has been read. */
  readonly racing: boolean;
  readonly view: Pick<GameView, "endgame" | "eventQueue" | "people">;
}): boolean {
  const choosingFreely =
    view.endgame.active &&
    (view.endgame.stageActions.kind === "candidate-activation" ||
      view.endgame.stageActions.kind === "recovery");
  return autoPauseReasons.some((reason) => {
    if (reason === "crisis-stage" || reason === "agi-candidate") {
      return crisisDecisionOpen || choosingFreely;
    }
    if (reason === "critical-event") {
      return view.eventQueue.items.some((item) => item.severity === "critical");
    }
    if (reason === "resignation-ultimatum") {
      // Approaches and departures open a window. An ultimatum waits on the banner.
      return view.people.roster.some((researcher) =>
        researcher.warnings.includes("Ultimatum pending"),
      );
    }
    if (reason === "training-complete" && !racing) return false;
    return !ANSWERED_BY_THEIR_WINDOW.has(reason);
  });
}

/**
 * While the race is on, and always for a player who asked for it, the clock starts
 * again by itself once nothing is waiting for them: a window has closed, a decision has
 * been answered on the page, or a stage passed without a question. It never overrules
 * the player, so a pause by hand stands, and so does a window that sent them to another
 * page.
 *
 * Returns the function to call when the player is being taken to another page.
 */
export function useClockRestart({
  clock,
  restarts,
  runtime,
  stillNeeded,
}: {
  readonly clock: ClockView | undefined;
  /** The race is on, or the player wants the clock to go on after every window. */
  readonly restarts: boolean;
  readonly runtime: BrowserGameRuntime;
  readonly stillNeeded: boolean;
}): () => void {
  const modalOpen = useModalOpen();
  const sentElsewhere = useRef(false);
  const running = clock?.paused === false;
  const stoppedByGame =
    restarts && clock !== undefined && clock.paused && !clock.pausedByHand && !modalOpen;

  useEffect(() => {
    if (running) sentElsewhere.current = false;
  }, [running]);

  useEffect(() => {
    if (!stoppedByGame) return;
    // Wait a moment: another window may be about to open in the last one's place.
    const timer = window.setTimeout(() => {
      if (isModalOpen()) return;
      if (sentElsewhere.current) {
        // The player went to look at something, so the clock is theirs to start.
        sentElsewhere.current = false;
        runtime.pause();
      } else if (!stillNeeded) {
        runtime.resume();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [runtime, stillNeeded, stoppedByGame]);

  return () => {
    if (isModalOpen()) sentElsewhere.current = true;
  };
}
