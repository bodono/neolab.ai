/**
 * Whether a price is out of reach. Something free, or something that pays the
 * lab, never is: a lab in debt has less than nothing, and comparing its cash
 * with a price of nothing would close the very choices that could save it.
 */
export function cannotPay(cash: number, cost: number): boolean {
  return cost > 0 && cash < cost;
}
