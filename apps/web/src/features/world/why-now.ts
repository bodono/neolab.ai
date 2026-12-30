/** What made the regulator act, beside the pressure. */
const REASONS: Readonly<Record<string, (aiName: string) => string>> = {
  "escaped-weights": (aiName) => `A copy of ${aiName} is loose in the world.`,
  "severe-incident": () => "There has been a serious accident at the lab.",
  "unsupervised-autonomy": (aiName) => `${aiName} works with nobody watching.`,
  "lawful-order-defiance": () => "The lab ignored an order in the last year.",
};

/** Says nothing about an ordinary reading, because the pressure explains that one. */
export function whyNow(trigger: string | undefined, aiName: string): string | undefined {
  return trigger === undefined ? undefined : REASONS[trigger]?.(aiName);
}
