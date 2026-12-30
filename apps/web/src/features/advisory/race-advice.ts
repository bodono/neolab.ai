import { formatValuation, type GameView } from "@neolab/sim/public";

import { summarizeFleetCapacity } from "../compute/fleet-capacity.ts";

export interface RaceAdvice {
  readonly title: string;
  readonly reason: string;
  /** A rival is getting away, or may launch first. */
  readonly pressing: boolean;
}

/** Fewer empty places than this are the slack of an ordinary lab. */
const EMPTY_SHARE = 0.2;
/** Filling them should take no more of the cash than this. */
const CASH_SHARE = 0.25;
/** A rival this far ahead, by the lowest estimate, is worth naming. */
const POINTS_AHEAD = 3;

function rivalAhead(
  view: GameView,
): { readonly name: string; readonly points: number } | undefined {
  const own = Math.max(
    0,
    ...view.models.cards.map(
      ({ frontierCapabilityEstimate }) => frontierCapabilityEstimate,
    ),
  );
  const [first] = view.world.rivals
    .flatMap(({ labName, latestCapabilitySignal }) =>
      latestCapabilitySignal === undefined
        ? []
        : [{ name: labName, points: latestCapabilitySignal.estimateRange[0] - own }],
    )
    .sort((left, right) => right.points - left.points);
  return own > 0 && first !== undefined && first.points >= POINTS_AHEAD
    ? first
    : undefined;
}

/** Room for many more GPUs, and the money for them hardly missed. */
export function emptyPlacesAdvice(view: GameView): RaceAdvice | undefined {
  const { compute, facilities, finance } = view;
  const { freePhysicalGpus: free, supportedPhysicalGpus: places } =
    summarizeFleetCapacity({
      ownedPhysicalGpus: compute.totalOwnedPhysicalGpus,
      incomingPhysicalGpus: compute.pendingDeliveries.reduce(
        (sum, delivery) => sum + delivery.physicalGpus,
        0,
      ),
      supportedPhysicalGpus: facilities.capacity.supportedOwnedGpuCount,
    });
  const terms = compute.purchaseTerms[compute.currentGenerationId];
  if (terms === undefined || free < 1_000 || free < places * EMPTY_SHARE)
    return undefined;
  const thousands = free / 1_000;
  const cost = thousands * terms.bulkCostMillionsPerThousand;
  const upkeep = thousands * terms.recurringCostMillionsPerThousandPerCycle;
  if (
    !finance.runway.isInfinite ||
    cost > finance.balanceMillions * CASH_SHARE ||
    upkeep > finance.netMillionsPerCycle
  ) {
    return undefined;
  }
  const empty = `${Math.round(free).toLocaleString("en-US")} GPU places are empty`;
  const ahead = rivalAhead(view);
  const share = Math.max(1, Math.round((cost / finance.balanceMillions) * 100));
  const price = `Filling them all would cost about ${formatValuation(cost)}, ${String(share)}% of the cash. More GPUs mean faster research and larger models.`;
  return ahead === undefined
    ? { title: empty, reason: price, pressing: false }
    : {
        title: `${ahead.name} is pulling ahead, and ${empty}`,
        reason: `Its best model looks at least ${String(Math.floor(ahead.points))} points stronger than yours. ${price}`,
        pressing: true,
      };
}

/** What the weeks are good for while the world won't hear of another nomination. */
export function betweenLaunchesAdvice(
  view: Pick<GameView, "race">,
): RaceAdvice | undefined {
  const wait = view.race?.launch.opensInWeeks;
  const [rival] = view.race?.rivals ?? [];
  if (wait === undefined || rival === undefined) return undefined;
  const again = wait === 1 ? "1 week" : `${String(wait)} weeks`;
  const dates = `${rival.labName} could launch ${rival.timing}, and you may nominate again in ${again}.`;
  return rival.estimateRangeWeeks[1] <= wait
    ? {
        title: `${rival.labName} could launch before you may try again`,
        reason: `${dates} Its launch can fall short as well, so have a better model trained and tested by then.`,
        pressing: true,
      }
    : {
        title: "The next launch begins with the next model",
        reason: `${dates} A launch takes weeks of its own, so have a better model trained and tested by then.`,
        pressing: true,
      };
}
