import type { StarLossView } from "@neolab/sim/public";

function yearsText(weeks: number): string {
  if (weeks === 104) return "two years";
  return weeks >= 96 ? "nearly two years" : `${String(weeks)} weeks`;
}

function handoverText({
  programmeName,
  slowerPercent,
  weeks,
}: {
  readonly programmeName: string;
  readonly slowerPercent: number;
  readonly weeks: number;
}): string {
  return `${programmeName} runs ${String(slowerPercent)}% slower for ${String(weeks)} weeks while the team works out what they used to do`;
}

function rivalText({
  labName,
  fasterPercent,
  weeks,
}: {
  readonly labName: string;
  readonly fasterPercent: number;
  readonly weeks: number;
}): string {
  return `${labName} works ${String(fasterPercent)}% faster for ${yearsText(weeks)}`;
}

/** "If they leave, ..." or, once they have gone, what is slower and faster now. */
export function starLossText(
  { handover, rival }: StarLossView,
  when: "if" | "now",
): string | undefined {
  const parts = [
    ...(handover === undefined ? [] : [handoverText(handover)]),
    ...(rival === undefined ? [] : [rivalText(rival)]),
  ];
  if (parts.length === 0) return undefined;
  return when === "if"
    ? `If they leave, ${parts.join(", and ")}.`
    : `${parts.join(". ")}.`;
}
