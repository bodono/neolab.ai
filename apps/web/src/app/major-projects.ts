import type { GameView } from "@neolab/sim/public";

export function majorProjectWillQueue(view: GameView, requiredSlots = 1): boolean {
  // A free slot can already be promised to the project at the front of the queue.
  return view.facilities.capacity.slotsForNewWork < requiredSlots;
}

/** How long work sent to the back of the queue would wait, when anybody can say. */
export function majorProjectWait(view: GameView, requiredSlots = 1): string | undefined {
  const weeks =
    view.facilities.capacity.newWorkStartsInWeeks[requiredSlots === 1 ? 1 : 2];
  return weeks === undefined
    ? undefined
    : `waits about ${String(weeks)} week${weeks === 1 ? "" : "s"}`;
}

export function majorProjectActionLabel(
  view: GameView,
  immediateLabel: string,
  queuedLabel: string,
  requiredSlots = 1,
): string {
  if (!majorProjectWillQueue(view, requiredSlots)) return immediateLabel;
  const wait = majorProjectWait(view, requiredSlots);
  return wait === undefined ? queuedLabel : `${queuedLabel} · ${wait}`;
}
