import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { AgiWorkCompletePresentationQueueItemView } from "@neolab/sim/public";

import { AgiWorkCompleteDialog, agiWorkRoadLine } from "./agi-work-complete-dialog.tsx";

const markup = (worksComplete: number): string => {
  const item: AgiWorkCompletePresentationQueueItemView = {
    key: "agi-work-complete:mirror-test",
    kind: "agi-work-complete",
    attention: "modal",
    componentType: "mirror-test",
    displayName: "The Mirror Test",
    benefitLabel: "Evaluations find more",
    worksComplete,
    worksTotal: 4,
    createdAtTick: 120,
  };
  return renderToStaticMarkup(
    createElement(AgiWorkCompleteDialog, {
      item,
      onContinue: vi.fn(),
      onInspect: vi.fn(),
    }),
  );
};

describe("the window for a finished AGI work", () => {
  it("counts the works and names what the lab keeps", () => {
    expect(markup(2)).toContain("The Mirror Test is finished");
    expect(markup(2)).toContain("2 of 4 works finished");
    expect(markup(2)).toContain("Evaluations find more");
    expect(markup(2)).toContain("Back to work");
  });

  it("tells a different story for each of the four", () => {
    expect(new Set([1, 2, 3, 4].map((done) => agiWorkRoadLine(done, 4))).size).toBe(4);
  });

  it("marks the fourth as the day everything changes, without promising anything", () => {
    expect(markup(4)).toContain("All four works stand");
    expect(markup(4)).toContain("a question no building can answer");
    expect(markup(4)).toContain("On to the hard question");
  });
});
