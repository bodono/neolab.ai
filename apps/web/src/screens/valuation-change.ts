/** "+0.0%" and "−0.0%" both say that nothing happened, so say that. */
export function valuationChangeLabel(percent: number): string {
  const size = Math.abs(percent).toFixed(1);
  if (Number(size) === 0) return "No change this week";
  return `${percent > 0 ? "+" : "−"}${size}% this week`;
}
