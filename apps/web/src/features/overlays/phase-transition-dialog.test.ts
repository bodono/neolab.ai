import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import type { GameView } from "@neolab/sim/public";

import {
  facilitiesUnlockedByPhase,
  modelThatOpenedEra,
  PhaseTransitionDialog,
} from "./phase-transition-dialog.tsx";

const content = loadBrowserCompiledContent();

function renderPhase(phase: "scaling" | "frontier", ownModelName?: string): string {
  return renderToStaticMarkup(
    createElement(PhaseTransitionDialog, {
      phase,
      content,
      ownModelName,
      onContinue: vi.fn(),
      onReviewFacilities: vi.fn(),
      onReviewResearch: vi.fn(),
    }),
  );
}

describe("PhaseTransitionDialog", () => {
  it("lists every facility plan unlocked by the Scaling era", () => {
    expect(facilitiesUnlockedByPhase(content, "scaling")).toEqual([
      "Data Centre II",
      "Headquarters II",
      "Inference Centre II",
      "Power and Cooling II",
      "Visitor Centre",
    ]);

    const markup = renderPhase("scaling");
    expect(markup).toContain("5 new facility plans unlocked");
    expect(markup).toContain("Data Centre II");
    expect(markup).toContain("Visitor Centre");
    expect(markup).toContain("landmark research results are now discoverable");
    expect(markup).toContain("Open facilities");
    expect(markup).toContain("Open research tree");
  });

  it("lists the facility plans that the Frontier era itself unlocks", () => {
    expect(facilitiesUnlockedByPhase(content, "frontier")).toEqual([
      "Data Centre III — Hyperscale Campus",
      "Inference Centre III",
    ]);

    const markup = renderPhase("frontier");
    expect(markup).toContain("2 new facility plans unlocked");
    expect(markup).toContain("Data Centre III — Hyperscale Campus");
    // It came with a hardware generation, years before.
    expect(markup).not.toContain("The Embedding Space");
    expect(markup).toContain("AGI candidacy is ahead");
  });

  it("credits the player's model when it was the one that got there", () => {
    const viewWith = (frontierCapabilityEstimate: number, trainedAtTick: number) =>
      ({
        meta: { phaseChangedAtTick: 100 },
        models: {
          cards: [
            { displayName: "Aquarius-7", frontierCapabilityEstimate, trainedAtTick },
          ],
        },
      }) as unknown as GameView;
    expect(modelThatOpenedEra(viewWith(30.8, 100), "scaling")).toBe("Aquarius-7");
    expect(modelThatOpenedEra(viewWith(29.9, 100), "scaling")).toBeUndefined();
    expect(modelThatOpenedEra(viewWith(30.8, 101), "scaling")).toBeUndefined();
    expect(modelThatOpenedEra(viewWith(30.8, 60), "scaling")).toBeUndefined();

    expect(renderPhase("scaling", "Aquarius-7")).toContain(
      "Aquarius-7 has reached 30 before anybody else",
    );
    // The World page can't name the lab either, so the window says that nobody will.
    expect(renderPhase("scaling")).toContain(
      "World capability has reached 30. Another lab",
    );
    expect(renderPhase("frontier")).toContain("no lab will say whose");
  });
});
