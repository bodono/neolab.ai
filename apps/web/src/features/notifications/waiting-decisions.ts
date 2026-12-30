import type { GameView } from "@neolab/sim/public";

type WaitingDecision = GameView["eventQueue"]["items"][number];
type UnansweredDecision = GameView["decisionLog"][number];

const weeksLeft = ({ expiresInWeeks }: WaitingDecision): number =>
  expiresInWeeks ?? Number.POSITIVE_INFINITY;

/** The decisions that the player has put off, the one that closes first in front. */
export function waitingDecisions(
  view: Pick<GameView, "eventQueue">,
): readonly WaitingDecision[] {
  return view.eventQueue.items.toSorted(
    (left, right) => weeksLeft(left) - weeksLeft(right),
  );
}

/** What the bar beside the clock says about them. */
export interface WaitingDecisions {
  readonly count: number;
  readonly firstId: string;
  readonly deadline: string;
}

export function waitingSummary(
  view: Pick<GameView, "eventQueue">,
): WaitingDecisions | undefined {
  const waiting = waitingDecisions(view);
  const [first] = waiting;
  if (first === undefined) return undefined;
  const { expiresInWeeks: weeks, instanceId } = first;
  const which = waiting.length === 1 ? "Closes" : "The first closes";
  return {
    count: waiting.length,
    firstId: instanceId,
    deadline:
      weeks === undefined
        ? "No deadline"
        : weeks === 0
          ? `${which} this week`
          : `${which} in ${String(weeks)} ${weeks === 1 ? "week" : "weeks"}`,
  };
}

/** Early enough to be read at the fastest speed, and late enough not to nag. */
const LAST_WEEKS = 2;

export function closingDecision(
  view: Pick<GameView, "eventQueue">,
): WaitingDecision | undefined {
  const [first] = waitingDecisions(view);
  return first !== undefined && weeksLeft(first) <= LAST_WEEKS ? first : undefined;
}

/** Long enough for another notice to have its turn first. */
const NEWS_WEEKS = 3;

/** The latest decision that was answered for the player, while it is still news. */
export function unansweredDecision(
  view: Pick<GameView, "decisionLog" | "meta">,
): UnansweredDecision | undefined {
  return view.decisionLog.findLast(
    ({ tick, unanswered }) => unanswered === true && view.meta.tick - tick <= NEWS_WEEKS,
  );
}
