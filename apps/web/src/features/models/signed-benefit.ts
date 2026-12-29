/** "−8", or a plain "0" when the lab has not earned any of it yet. */
export function lessBy(amount: number): string {
  return amount === 0 ? "0" : `−${String(amount)}`;
}

/** "+8", or a plain "0" when the lab has not earned any of it yet. */
export function moreBy(amount: number, decimals = 0): string {
  if (amount === 0) return "0";
  return `+${decimals === 0 ? String(amount) : amount.toFixed(decimals)}`;
}
