import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { GameView } from "../../runtime/index.ts";
import { CapabilityTrajectory } from "./capability-trajectory.tsx";

function trajectoryView(): GameView {
  return {
    meta: { tick: 156 },
    models: {
      cards: [
        {
          modelId: "model:1",
          displayName: "DeepSearch-1",
          trainedAtTick: 12,
          frontierCapabilityEstimate: 4,
          capabilityConfidence: "high",
          capability: { reasoning: 4 },
        },
        {
          modelId: "model:2",
          displayName: "DeepSearch-2",
          trainedAtTick: 52,
          frontierCapabilityEstimate: 14,
          capabilityConfidence: "high",
          capability: { reasoning: 14 },
        },
        {
          modelId: "model:3",
          displayName: "DeepSearch-3",
          trainedAtTick: 80,
          frontierCapabilityEstimate: 12,
          capabilityConfidence: "medium",
          capability: { reasoning: 12 },
        },
        {
          modelId: "model:4",
          displayName: "DeepSearch-4",
          trainedAtTick: 120,
          frontierCapabilityEstimate: 34,
          capabilityConfidence: "high",
          capability: { reasoning: 34 },
        },
      ],
    },
  } as unknown as GameView;
}

/** Every name on the chart: where it stands, and roughly how far it reaches. */
function names(
  markup: string,
): { text: string; left: number; right: number; y: number }[] {
  return [
    ...markup.matchAll(
      /<text x="([\d.]+)" y="([\d.]+)" text-anchor="end">([^<]*FC \d+)</g,
    ),
  ].map(([, x, y, text]) => ({
    text: text ?? "",
    left: Number(x) - (text ?? "").length * 5.6,
    right: Number(x),
    y: Number(y),
  }));
}

describe("CapabilityTrajectory", () => {
  it("draws the milestones' names over the lines and clear of every model", () => {
    const values = [
      2.8, 2.7, 3.4, 2.6, 0.1, 3.8, 10.3, 16.6, 13.4, 16.6, 17.5, 15.2, 17.5,
    ];
    const ticks = [7, 15, 31, 39, 54, 63, 118, 137, 153, 169, 187, 206, 222];
    const view = {
      meta: { tick: 227 },
      models: {
        cards: values.map((estimate, index) => ({
          modelId: `model:${String(index)}`,
          displayName: `GBT-${String(index + 1)}`,
          trainedAtTick: ticks[index],
          frontierCapabilityEstimate: estimate,
          capabilityConfidence: "high",
          capability: { reasoning: estimate },
        })),
      },
    } as unknown as GameView;
    const markup = renderToStaticMarkup(createElement(CapabilityTrajectory, { view }));

    const milestones = names(markup);
    expect(milestones.map(({ text }) => text)).toEqual([
      "Product · FC 5",
      "Safety evaluations · FC 10",
      "RSI · FC 20",
      "AGI candidate · FC 88",
    ]);
    expect(markup.indexOf("trajectory-frontier-line")).toBeLessThan(
      markup.indexOf("Safety evaluations · FC 10"),
    );
    const markers = [...markup.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g)].map(
      ([, x, y]) => ({ x: Number(x), y: Number(y) }),
    );
    expect(markers).toHaveLength(values.length);
    for (const { left, right, y } of milestones) {
      const covered = markers.filter(
        (marker) =>
          marker.x > left && marker.x < right && marker.y > y - 9 && marker.y < y + 2,
      );
      expect(covered).toEqual([]);
    }
  });

  it("shows measured capability, frontier pace, milestones and relative doublings", () => {
    const markup = renderToStaticMarkup(
      createElement(CapabilityTrajectory, { view: trajectoryView() }),
    );

    expect(markup).toContain("How fast the frontier is moving");
    expect(markup).toContain("Current frontier");
    expect(markup).toContain(">34<");
    expect(markup).toContain("+20 FC");
    expect(markup).toContain("AGI candidate · FC 88");
    expect(markup).toContain("8× since the first model");
    expect(markup).toContain("3.0 capability doublings");
    expect(markup).toContain("DeepSearch-3");
    expect(markup).not.toContain("Display index only");
  });

  it("keeps the empty state short and actionable", () => {
    const view = {
      meta: { tick: 0 },
      models: { cards: [] },
    } as unknown as GameView;
    const markup = renderToStaticMarkup(createElement(CapabilityTrajectory, { view }));

    expect(markup).toContain("No measured model evidence yet.");
    expect(markup).toContain("Train the lab&#x27;s first model");
  });
});
