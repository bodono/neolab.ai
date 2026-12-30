import { describe, expect, it } from "vitest";

import { valuationChangeLabel } from "./valuation-change.ts";

describe("the valuation's change this week", () => {
  it("never says plus or minus nothing", () => {
    expect(valuationChangeLabel(2.34)).toBe("+2.3% this week");
    expect(valuationChangeLabel(-0.06)).toBe("−0.1% this week");
    expect(valuationChangeLabel(-0.04)).toBe("No change this week");
    expect(valuationChangeLabel(0.04)).toBe("No change this week");
    expect(valuationChangeLabel(0)).toBe("No change this week");
  });
});
