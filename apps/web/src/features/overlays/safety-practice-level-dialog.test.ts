import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { SafetyPracticeLevelPresentationQueueItemView } from "@neolab/sim/public";

import { SafetyPracticeLevelDialog } from "./safety-practice-level-dialog.tsx";

const item: SafetyPracticeLevelPresentationQueueItemView = {
  key: "safety-practice-level:evaluation:test:6",
  kind: "safety-practice-level",
  attention: "modal",
  evaluationId: "evaluation:test",
  modelId: "model:test",
  modelDisplayName: "DeepSearch-12",
  evaluationDisplayName: "Interpretability audit",
  createdAtTick: 300,
  fromLevel: 5,
  toLevel: 6,
  fromLabel: "Integrated safety testing",
  toLabel: "Independent assurance office",
  previousPracticeXp: 39,
  newPracticeXp: 42,
  practiceXpGained: 3,
  previousBenefits: {
    auditTimeReductionPercent: 16,
    evaluationCashReductionPercent: 11,
    estimateUncertaintyReduction: 7,
    anomalyDetectionBonusPercent: 15.6,
    automaticSafetyTraits: 4,
    readingAccuracyPercent: 70,
  },
  currentBenefits: {
    auditTimeReductionPercent: 20,
    evaluationCashReductionPercent: 14,
    estimateUncertaintyReduction: 8,
    anomalyDetectionBonusPercent: 16.8,
    automaticSafetyTraits: 4,
    readingAccuracyPercent: 72,
  },
  secondLooks: [
    {
      modelId: "model:candidate",
      modelDisplayName: "DeepSearch-11",
      saysGenuine: false,
      outcome: "changed-mind",
      chanceLabel: "12–31%",
      unlikelyAllTheSame: false,
    },
  ],
  nextLevel: 7,
  nextThreshold: 52,
  pointsToNextLevel: 10,
};

describe("SafetyPracticeLevelDialog", () => {
  it("celebrates the source, permanent benefits, gains, and next milestone", () => {
    const html = renderToStaticMarkup(
      createElement(SafetyPracticeLevelDialog, {
        item,
        onContinue: vi.fn(),
        onReview: vi.fn(),
      }),
    );

    expect(html).toContain("Safety Practice reaches Level 6.");
    expect(html).toContain("Independent assurance office");
    expect(html).toContain("Interpretability audit");
    expect(html).toContain("DeepSearch-12");
    expect(html).toContain("+3 permanent practice XP");
    expect(html).toContain("−20%");
    expect(html).toContain("evaluation FLOPs / audit time");
    expect(html).toContain("−14%");
    expect(html).toContain("+16.8%");
    expect(html).toContain("4 of 4");
    expect(html).toContain("your team is right about whether a candidate is real");
    expect(html).toContain("YOUR TEAM LOOKED AGAIN");
    expect(html).toContain("12–31%");
    expect(html).toContain(
      "The team has changed its mind: it now thinks it isn&#x27;t real.",
    );
    expect(html).toContain("WHAT IMPROVED THIS TIME");
    expect(html).toContain("Better judgement of candidates, from 70%");
    // Already reading every trait, so there is no gain to announce.
    expect(html).not.toContain("Safety traits read on every new model");
    expect(html).toContain("10 more permanent practice XP required");
    expect(html).toContain("Review Safety Practice");
    expect(html).toContain("Celebrate, then continue");
  });

  it("says once what holds for every candidate it looked at again", () => {
    const look = (name: string, saysGenuine: boolean) => ({
      modelId: `model:${name}`,
      modelDisplayName: name,
      saysGenuine,
      outcome: "same-view" as const,
      chanceLabel: "24–41%",
      unlikelyAllTheSame: saysGenuine,
    });
    const html = renderToStaticMarkup(
      createElement(SafetyPracticeLevelDialog, {
        item: {
          ...item,
          secondLooks: [look("One", true), look("Two", true), look("Three", false)],
        },
        onContinue: vi.fn(),
        onReview: vi.fn(),
      }),
    );
    expect(html).toContain("chance that One is real. The team still thinks so.");
    expect(html).toContain("chance that Three is real. The team still thinks not.");
    expect(html.split("right a little more often")).toHaveLength(2);
    expect(html.split("under half even when the team says yes")).toHaveLength(2);
  });
});
