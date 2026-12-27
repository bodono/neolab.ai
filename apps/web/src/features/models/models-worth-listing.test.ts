import { describe, expect, it } from "vitest";

import { modelsWorthListing } from "./models-workspace.tsx";

const cards = Array.from({ length: 40 }, (_, index) => ({
  modelId: `model-${String(index)}`,
  isCurrentModel: index === 20,
}));

describe("the models listed for testing", () => {
  it("keeps the newest, the one in use, the one on screen and the candidates", () => {
    const listed = modelsWorthListing(cards, "model-3", new Set(["model-11"]));
    expect(listed.map(({ modelId }) => modelId)).toEqual([
      "model-39",
      "model-38",
      "model-37",
      "model-36",
      "model-35",
      "model-34",
      "model-20",
      "model-11",
      "model-3",
    ]);
  });

  it("leaves a short history whole", () => {
    expect(modelsWorthListing(cards.slice(0, 5), "model-0", new Set())).toHaveLength(5);
  });
});
