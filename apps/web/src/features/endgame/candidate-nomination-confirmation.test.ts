import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { GameView } from "../../runtime/index.ts";
import {
  CandidateNominationConfirmationContent,
  CandidatePriorNotice,
  type CandidatePrior,
} from "./candidate-nomination-confirmation.tsx";

const artifact = {
  modelId: "model:aquarius-7",
  displayName: "Aquarius-7",
  firstCrossingFrontierCapability: 100,
  firstCrossingPriorPercent: 100,
  currentFrontierCapability: 100,
} as CandidatePrior;

const endgame = {
  active: true,
  weeksInCrisis: 56,
  stageActions: { kind: "candidate-activation" },
  clocks: [
    { label: "Rival window", estimateLabel: "No credible rival deployment window" },
    { label: "Political window", estimateLabel: "12–25 weeks" },
    { label: "Financial window", estimateLabel: "Cashflow currently self-sustaining" },
  ],
} as unknown as Extract<GameView["endgame"], { readonly active: true }>;

describe("candidate nomination confirmation", () => {
  it("says in plain words what a nomination starts and costs", () => {
    const markup = renderToStaticMarkup(
      createElement(CandidateNominationConfirmationContent, {
        accessLevel: 1,
        artifact,
        displayName: "Aquarius-7",
        endgame,
        measuredFrontierCapability: 100,
        trainedAtTick: 0,
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      }),
    );

    expect(markup).toContain("It starts the Deployment Crisis");
    // Weeks on the list are not weeks in a crisis.
    expect(markup).not.toContain("Crisis week");
    expect(markup).toContain("Nominate Aquarius-7?");
    expect(markup).toContain("Trained week 1 of 2012 · Frontier capability 100");
    expect(markup).toContain("CHANCE THIS IS REAL SUPERINTELLIGENCE");
    expect(markup).toContain("Set when this lineage first qualified, at frontier");
    expect(markup).toContain(
      "No new model can be trained until the Deployment Crisis is over · nominating is free",
    );
    expect(markup).toContain("Rival window: No credible rival deployment window");
    expect(markup).toContain("Not yet");
    expect(markup).toMatch(/nomination-order">Nominate Aquarius-7</);
    expect(markup).not.toMatch(/artifact/i);
  });

  it.each([
    [
      true,
      "Proven genuine superintelligence",
      "Whether this one is safe to launch is a separate question.",
    ],
    [
      false,
      "Proven not to be superintelligence",
      "Every model in its lineage shares that result, so none of them can be nominated.",
    ],
  ])(
    "shows what an earlier launch settled instead of the old chance (genuine: %s)",
    (genuine, title, detail) => {
      const markup = renderToStaticMarkup(
        createElement(CandidatePriorNotice, {
          artifact: {
            ...artifact,
            lineageFinding: { genuine, modelDisplayName: "Aquarius-6" },
          },
        }),
      );

      expect(markup).toContain("SETTLED BY AN EARLIER LAUNCH");
      expect(markup).toContain(title);
      expect(markup).toContain("Aquarius-6");
      expect(markup).toContain(detail);
      expect(markup).not.toContain("100%");
    },
  );

  it("makes abandoning in-flight training explicit", () => {
    const markup = renderToStaticMarkup(
      createElement(CandidateNominationConfirmationContent, {
        accessLevel: 1,
        artifact,
        displayName: "Aquarius-7",
        inFlightTraining: [
          {
            projectId: "project:training:8",
            displayName: "Frontier training",
            status: "active",
            progressLabel: "5 of 12 scheduled weeks elapsed",
          },
        ],
        measuredFrontierCapability: 100,
        trainedAtTick: 0,
        onCancel: vi.fn(),
        onConfirm: vi.fn(),
      }),
    );

    expect(markup).toContain("TRAINING STILL UNDER WAY");
    expect(markup).toContain(
      "Frontier training · active · 5 of 12 scheduled weeks elapsed",
    );
    expect(markup).toContain("Return and finish training");
    expect(markup).toContain("Abandon training and nominate");
    expect(markup).toContain("spent cash and elapsed work are lost");
  });
});
