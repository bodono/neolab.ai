import type { GameView } from "@neolab/sim/public";

type NextGeneration = NonNullable<GameView["compute"]["nextGeneration"]>;
type RivalReport = Pick<GameView["world"]["rivals"][number], "latestCapabilitySignal">;

/** When the next GPUs go on sale, and how far off that looks from here. */
export function nextGpusLine(
  {
    displayName,
    unlockAtWorldFrontierCapability: needed,
    ownBestCapability,
  }: NextGeneration,
  rivals: readonly RivalReport[],
): string {
  const next = `Next: ${displayName}, once the best model in the world reaches FC ${String(needed)}.`;
  const own = ownBestCapability ?? 0;
  const [leader] = rivals
    .flatMap(({ latestCapabilitySignal }) => {
      if (latestCapabilitySignal === undefined) return [];
      const [low, high] = latestCapabilitySignal.estimateRange;
      return [{ low, high, middle: (low + high) / 2 }];
    })
    .sort((left, right) => right.middle - left.middle);
  const best = Math.max(own, leader?.middle ?? 0);
  if (best <= 0) return next;
  // It isn't on sale, so the score is a little out or the news is a week away.
  if (Math.round(best) >= needed) return `${next} That could be any week now.`;
  if (leader === undefined || own >= leader.middle) {
    return `${next} Yours is the best, at ${String(Math.round(own))}.`;
  }
  // The same estimate as on the World page.
  return `${next} The best so far is thought to be at ${String(Math.round(leader.low))}–${String(Math.round(leader.high))}.`;
}
