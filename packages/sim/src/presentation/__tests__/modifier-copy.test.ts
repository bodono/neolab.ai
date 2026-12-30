import { describe, expect, it } from "vitest";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { describePaperUnlockEffect } from "../../research/papers.ts";
import {
  modifierEffectPreview,
  modifierTargetDisplayLabel,
  modifierTone,
} from "../modifier-copy.ts";

describe("modifier copy", () => {
  it("preserves AI capitalization in research-domain labels", () => {
    const target = "lab.research.domain.scientific-ai.output";

    expect(modifierTargetDisplayLabel(target)).toBe("Scientific AI research output");
    expect(modifierEffectPreview(target, "multiply", 1.2)).toBe(
      "Scientific AI research output increases by 20%",
    );
  });

  it("uses the same player-facing labels for facility mechanics", () => {
    expect(
      modifierEffectPreview("lab.compute.ownedDeliveryDuration", "multiply", 0.85),
    ).toBe("Owned GPU delivery time decreases by 15%");
    expect(
      modifierEffectPreview("lab.training.technicalFailureHazard", "multiply", 0.8),
    ).toBe("Training technical-failure risk decreases by 20%");
    expect(modifierEffectPreview("lab.research.diffusionRate", "add", 0.25)).toBe(
      "Knowledge diffusion rate +0.25",
    );
  });

  it("names what an event effect changes in plain words", () => {
    expect(
      [
        "lab.research.program.base:domain.reasoning-tools.output",
        "lab.costs.fixed",
        "lab.fundraising.offerCash",
        "lab.compute.acquisitionCost",
        "lab.training.frontier.cashCost",
        "researcher.burnoutTarget",
      ].map(modifierTargetDisplayLabel),
    ).toEqual([
      "Reasoning & Tool Use research output",
      "Fixed costs",
      "Investor offers",
      "Cost of new compute",
      "Frontier training cost",
      "Researcher burnout",
    ]);
  });

  it("gives plural labels a plural verb", () => {
    expect(modifierEffectPreview("lab.fundraising.offerCash", "multiply", 1.05)).toBe(
      "Investor offers increase by 5%",
    );
    expect(modifierEffectPreview("lab.costs.fixed", "multiply", 0.95)).toBe(
      "Fixed costs decrease by 5%",
    );
  });

  it("describes recurring launch delays without exposing modifier paths", () => {
    expect(modifierEffectPreview("lab.product.durationWeeks", "add", 1)).toBe(
      "New models reach customers 1 week later",
    );
    expect(modifierEffectPreview("lab.product.durationWeeks", "add", 2)).toBe(
      "New models reach customers 2 weeks later",
    );
    expect(modifierEffectPreview("lab.product.durationWeeks", "add", -1)).toBe(
      "New models reach customers 1 week sooner",
    );
  });
});

describe("modifierTone", () => {
  it("knows which numbers the player wants to see fall", () => {
    expect(modifierTone("lab.incident.hazard", "multiply", 0.9)).toBe("helps");
    expect(modifierTone("lab.costs.fixed", "multiply", 1.05)).toBe("hurts");
    expect(modifierTone("world.rival.progress", "multiply", 0.9)).toBe("helps");
    expect(modifierTone("lab.market.demandCeiling", "multiply", 0.85)).toBe("hurts");
    expect(modifierTone("researcher.moraleTarget", "add", -3)).toBe("hurts");
    expect(modifierTone("lab.research.all.output", "multiply", 1.05)).toBe("helps");
  });
});

describe("effects of papers", () => {
  it("calls a research programme what the rest of the game calls it", () => {
    const label = (target: string): string =>
      describePaperUnlockEffect({ target, operation: "multiply", value: 1.1 });
    expect(label("lab.research.domain.reinforcement-agency.output")).toBe(
      "Reinforcement Learning & Agency research output +10%",
    );
    expect(label("lab.research.domain.reasoning-tools.output")).toBe(
      "Reasoning & Tool Use research output +10%",
    );
    expect(label("lab.compute.ownedPowerCost")).toBe("Owned-GPU operating cost +10%");
  });
});

describe("modifierTargetDisplayLabel", () => {
  /** Applied once at the start, or gates rather than numbers: never listed on screen. */
  const HIDDEN =
    /\.starting(?:Level)?$|^research\.family\.|^prosperity\.|fullGameGrant$/u;

  it("has words, not code, for every effect in the game's content", () => {
    const targets = [
      ...new Set(
        [...JSON.stringify(rawBundle).matchAll(/"target":"([^"]+)"/gu)].map(
          (match) => match[1] ?? "",
        ),
      ),
    ].filter((target) => !HIDDEN.test(target));
    expect(targets.length).toBeGreaterThan(40);
    // The fallback label is the identifier in title case: "Aura First Public Launch Gain".
    const fallback = targets.filter((target) =>
      /^(?:[A-Z][a-z]+ ){2,}[A-Z][a-z]+$/u.test(modifierTargetDisplayLabel(target)),
    );
    expect(fallback).toEqual([]);
  });
});
