import type { GameView } from "@neolab/sim/public";

/** What decides when new work starts: the slots it takes, and how long it runs. */
export interface NewWork {
  readonly slots?: number;
  /** Work this short may use a slot that a bigger project cannot start in yet. */
  readonly weeks?: number | undefined;
}

/** Weeks before the work would start, when anybody can say. */
function startsInWeeks(
  view: GameView,
  { slots = 1, weeks }: NewWork,
): number | undefined {
  const { newWorkStartsInWeeks, slotsForNewWork, spareSlots } = view.facilities.capacity;
  // A free slot can already be promised to the project at the front of the queue.
  if (slotsForNewWork >= slots) return 0;
  const spare =
    slots === 1 && weeks !== undefined
      ? spareSlots.find(({ forWeeks }) => weeks <= forWeeks)?.startsInWeeks
      : undefined;
  const inTurn = newWorkStartsInWeeks[slots === 1 ? 1 : 2];
  return spare === undefined || inTurn === undefined
    ? (spare ?? inTurn)
    : Math.min(spare, inTurn);
}

export function majorProjectWillQueue(view: GameView, work: NewWork = {}): boolean {
  return startsInWeeks(view, work) !== 0;
}

/** How long work sent to the back of the queue would wait, when anybody can say. */
export function majorProjectWait(view: GameView, work: NewWork = {}): string | undefined {
  const weeks = startsInWeeks(view, work);
  return weeks === undefined
    ? undefined
    : `waits about ${String(weeks)} week${weeks === 1 ? "" : "s"}`;
}

export function majorProjectActionLabel(
  view: GameView,
  immediateLabel: string,
  queuedLabel: string,
  work: NewWork = {},
): string {
  if (!majorProjectWillQueue(view, work)) return immediateLabel;
  const wait = majorProjectWait(view, work);
  return wait === undefined ? queuedLabel : `${queuedLabel} · ${wait}`;
}

/**
 * Why long work queues while a slot stands free, and what the player can do. It is a
 * real choice, because the building waits for as long as the work runs.
 */
export function heldSlotNote(view: GameView, work: NewWork = {}): string | undefined {
  const { availableMajorProjectSlots, slotsHeldFor } = view.facilities.capacity;
  if (
    slotsHeldFor === undefined ||
    availableMajorProjectSlots < (work.slots ?? 1) ||
    !majorProjectWillQueue(view, work)
  ) {
    return undefined;
  }
  return `A slot is free, but it is kept for ${slotsHeldFor.displayName}. Move this up under Major projects to start it now and let the building wait.`;
}
