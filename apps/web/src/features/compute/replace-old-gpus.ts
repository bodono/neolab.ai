/** How much computing power stays online while the new GPUs are on their way. */
export const SHARE_KEPT_RUNNING = 0.5;
/** A swap that is meant to spare the customers takes this much of research's share. */
export const SHARE_TAKEN_FROM_RESEARCH = 0.75;

export interface OldGpus {
  readonly generationId: string;
  readonly displayName: string;
  readonly teraflopsPerGpu: number;
  readonly sellablePhysicalGpus: number;
}

export interface ReplacementPlan {
  /** What to sell, oldest generation first. */
  readonly parts: readonly {
    readonly generationId: string;
    readonly displayName: string;
    readonly thousandUnits: number;
  }[];
  readonly thousandUnits: number;
  readonly teraflopsRemoved: number;
  /** Some old GPUs stay for now, so that the lab does not go dark. */
  readonly leavesSome: boolean;
}

/**
 * Which old GPUs to swap for the newest ones: the oldest first, in the blocks
 * of a thousand that they trade in, and never so many at once that the lab
 * loses more than half of its computing power until the new ones arrive, or more
 * than `mostTeraflops`.
 */
export function planReplacement(
  older: readonly OldGpus[],
  totalTeraflops: number,
  mostTeraflops = Infinity,
): ReplacementPlan | undefined {
  let allowance = Math.min(mostTeraflops, totalTeraflops * (1 - SHARE_KEPT_RUNNING));
  let leavesSome = false;
  let teraflopsRemoved = 0;
  const parts = [...older]
    .sort((left, right) => left.teraflopsPerGpu - right.teraflopsPerGpu)
    .flatMap((old) => {
      const available = Math.floor(old.sellablePhysicalGpus / 1_000);
      const affordable = Math.floor(allowance / (old.teraflopsPerGpu * 1_000));
      const thousandUnits = Math.min(available, affordable);
      if (thousandUnits < available) leavesSome = true;
      if (thousandUnits < 1) return [];
      const removed = thousandUnits * 1_000 * old.teraflopsPerGpu;
      allowance -= removed;
      teraflopsRemoved += removed;
      return [
        { generationId: old.generationId, displayName: old.displayName, thousandUnits },
      ];
    });
  if (parts.length === 0) return undefined;
  return {
    parts,
    thousandUnits: parts.reduce((sum, part) => sum + part.thousandUnits, 0),
    teraflopsRemoved,
    leavesSome,
  };
}
