import { describe, expect, it } from "vitest";

import { cannotPay } from "../affordability.ts";

describe("cannotPay", () => {
  it.each([
    [10, 4, false],
    [4, 4, false],
    [3, 4, true],
    [-20, 4, true],
    [-20, 0, false],
    [0, 0, false],
  ])("with %d in the bank and a price of %d is %s", (cash, cost, expected) => {
    expect(cannotPay(cash, cost)).toBe(expected);
  });
});
