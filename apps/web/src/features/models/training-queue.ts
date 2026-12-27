import type { GameView } from "@neolab/sim/public";

import { moveQueuedProjectCommand } from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";

type ProjectView = GameView["facilities"]["projects"][number];

/** What a run is doing, with the reason when it has not begun. */
export function trainingRunDetail(run: ProjectView): string {
  if (run.status !== "queued") return `${run.displayName} is ${run.status}.`;
  const reason = run.progressLabel.replace("Queued · ", "queued, ");
  return `${run.displayName} is ${reason.slice(0, 1).toLowerCase()}${reason.slice(1)}.`;
}

/**
 * True when a run waits behind bigger work while a slot it could use stands empty.
 * A building that needs two slots keeps the first one free for months, and a lab
 * that never opens the queue loses a whole model to it.
 */
export function trainingCouldStartNow(view: GameView, run: ProjectView): boolean {
  return (
    run.status === "queued" &&
    run.queue?.canMoveEarlier === true &&
    view.facilities.capacity.slotsHeldFor !== undefined &&
    view.facilities.capacity.availableMajorProjectSlots >= run.majorProjectSlotsReserved
  );
}

/** Moves a run up the queue, one place at a time, until it starts or leads. */
export function letTrainingGoFirst(runtime: BrowserGameRuntime, projectId: string): void {
  for (;;) {
    const view = runtime.getSnapshot().gameView;
    const run = view.facilities.projects.find(
      (project) => project.projectId === projectId,
    );
    if (run === undefined || !trainingCouldStartNow(view, run)) return;
    const move = moveQueuedProjectCommand(view, projectId, "earlier");
    if (!runtime.validate(move).ok) return;
    runtime.dispatch(move);
  }
}
