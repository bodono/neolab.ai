import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { modelStanding } from "./models-workspace.tsx";

type Card = GameView["models"]["cards"][number];

function standing(over: Partial<Card>, weightsPublic = false): string {
  return modelStanding({
    isCurrentModel: false,
    isCommercialModel: false,
    promotionStatus: "promoted",
    deployment: { irreversible: weightsPublic } as Card["deployment"],
    ...over,
  });
}

describe("where a model stands in the list", () => {
  it("never calls a model archived while customers use it", () => {
    expect(standing({ isCommercialModel: true })).toBe("older model · on sale");
    expect(standing({ isCurrentModel: true, isCommercialModel: true })).toBe(
      "current · on sale",
    );
    expect(standing({})).toBe("older model");
    expect(standing({ promotionStatus: "underperformed" })).toBe("underperformed");
  });

  it("says how a model left", () => {
    expect(standing({ retiredAs: "sealed" })).toBe("sealed");
    expect(standing({ retiredAs: "destroyed" })).toBe("destroyed");
    expect(standing({ retiredAs: "destroyed" }, true)).toBe("lab copies destroyed");
  });
});
