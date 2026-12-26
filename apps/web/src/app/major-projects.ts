import type { GameView } from "@neolab/sim/public";

export function majorProjectWillQueue(view: GameView, requiredSlots = 1): boolean {
  // A free slot can already be promised to the project at the front of the queue.
  return view.facilities.capacity.slotsForNewWork < requiredSlots;
}

export function majorProjectActionLabel(
  view: GameView,
  immediateLabel: string,
  queuedLabel: string,
  requiredSlots = 1,
): string {
  return majorProjectWillQueue(view, requiredSlots) ? queuedLabel : immediateLabel;
}
