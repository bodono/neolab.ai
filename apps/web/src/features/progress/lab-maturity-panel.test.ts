import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { LabMaturityPanel, NextObjectiveStrip } from "./lab-maturity-panel.tsx";

describe("LabMaturityPanel", () => {
  it("holds a completed chapter until the next weekly boundary", () => {
    const view = {
      meta: {
        labMaturity: {
          stage: "model",
          chapter: "CHAPTER 03 // YOU ARE NOT ALONE",
          title: "The race is on.",
          directive: "Open World and meet the competition.",
          ordinal: 3,
          total: 12,
          checklist: [{ label: "Open World and inspect the rival race", complete: true }],
          showOverviewPanel: true,
        },
      },
    } as unknown as GameView;

    const markup = renderToStaticMarkup(createElement(LabMaturityPanel, { view }));

    expect(markup).toContain(
      "Objective complete. Advance one week to begin the next chapter.",
    );
    expect(markup).not.toContain("Open World and meet the competition.");
  });
});

describe("NextObjectiveStrip", () => {
  const strip = (section: string, stage = "foundation", guidedTutorial = false) =>
    renderToStaticMarkup(
      createElement(NextObjectiveStrip, {
        view: {
          meta: {
            guidedTutorial,
            labMaturity: {
              stage,
              checklist: [
                { label: "Fund research", complete: true, where: "research" },
                { label: "Raise a level", complete: false, where: "research" },
                { label: "Train a successor", complete: false, where: "models" },
              ],
            },
          },
        } as unknown as GameView,
        section,
        onGo: () => undefined,
      }),
    );

  it("names the next thing to do on every other page, and where", () => {
    const markup = strip("models");
    expect(markup).toContain("Raise a level");
    expect(markup).toContain("Then 1 more to finish the chapter.");
    expect(markup).toContain("Go to Research");
  });

  it("sends the player to the fundraising window, not to a page without a button", () => {
    const markup = renderToStaticMarkup(
      createElement(NextObjectiveStrip, {
        view: {
          meta: {
            labMaturity: {
              stage: "funding",
              checklist: [
                { label: "Raise money", complete: false, where: "fundraising" },
              ],
            },
          },
        } as unknown as GameView,
        section: "finances",
        onGo: () => undefined,
      }),
    );
    expect(markup).toContain("Go to Fundraising");
  });

  it("offers no way to the page that is already open", () => {
    expect(strip("research")).toContain("Raise a level");
    expect(strip("research")).not.toContain("<button");
  });

  it("stays away where something else says it, and once the chapters are over", () => {
    expect(strip("overview")).toBe("");
    expect(strip("models", "frontier")).toBe("");
    expect(strip("models", "foundation", true)).toBe("");
  });
});
