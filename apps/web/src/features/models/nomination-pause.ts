import { formatGameWeekInText } from "@neolab/sim/public";

export interface NominationPause {
  readonly untilTick: number;
  readonly remainingWeeks: number;
  /** After The Caretaker, a copy of it is known to be real and may return sooner. */
  readonly provenCopyFromTick?: number;
}

/**
 * When a copy of The Caretaker may be nominated, for the places that say when
 * everything else may. Undefined when no copy gets an earlier date.
 */
export function provenCopyText({
  untilTick,
  remainingWeeks,
  provenCopyFromTick,
}: NominationPause): string | undefined {
  if (provenCopyFromTick === undefined || provenCopyFromTick >= untilTick) {
    return undefined;
  }
  const now = untilTick - remainingWeeks;
  return provenCopyFromTick <= now
    ? "A copy of The Caretaker is known to be real, so it may be nominated now."
    : `A copy of The Caretaker is known to be real, so it may be nominated from ${formatGameWeekInText(provenCopyFromTick)}.`;
}
