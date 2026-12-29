import { formatTeraflops, MINIMUM_FUNDED_PROGRAM_TERAFLOPS } from "@neolab/sim/public";

interface Programme {
  readonly programId: string;
  readonly level: number;
}

/**
 * What a split of the pool leaves standing still, in one line. Undefined when every
 * unfinished programme gets enough to advance, or when the pool is empty on purpose.
 */
export function researchReachNote({
  poolTeraflops,
  posture,
  programmes,
  weights,
}: {
  readonly poolTeraflops: number;
  readonly posture: "balanced" | "focused";
  readonly programmes: readonly Programme[];
  readonly weights: Readonly<Record<string, number>>;
}): string | undefined {
  const unfinished = programmes.filter((programme) => programme.level < 100);
  // Finished programmes pass their share on to the others.
  const spent = unfinished.reduce(
    (total, programme) => total + (weights[programme.programId] ?? 0),
    0,
  );
  if (poolTeraflops <= 0 || spent <= 0) return undefined;
  const advancing = unfinished.filter(
    (programme) =>
      (poolTeraflops * (weights[programme.programId] ?? 0)) / spent >=
      MINIMUM_FUNDED_PROGRAM_TERAFLOPS,
  ).length;
  if (advancing === unfinished.length) return undefined;
  const floor = `${String(MINIMUM_FUNDED_PROGRAM_TERAFLOPS)} TFLOP/s`;
  if (advancing > 0) {
    return `${String(advancing)} of ${String(unfinished.length)} programmes ${advancing === 1 ? "gets" : "get"} the ${floor} it takes to advance. The rest stand still.`;
  }
  // Focus gives half the pool to one programme.
  if (posture === "balanced" && poolTeraflops / 2 >= MINIMUM_FUNDED_PROGRAM_TERAFLOPS) {
    return `Each programme gets about ${formatTeraflops(poolTeraflops / unfinished.length)} and needs ${floor}, so none of them advances. Focused gets one going.`;
  }
  return `A programme needs ${floor} to advance, and none gets that much. Give research more GPUs on the Compute page.`;
}
