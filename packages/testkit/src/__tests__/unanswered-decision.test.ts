import { describe, expect, it } from "vitest";

import { advanceOneTick } from "@neolab/sim";
import { projectGameView } from "@neolab/sim/public";

import { withBaselineModels, withOpenDecision } from "../baseline.ts";
import { scenario, scenarioContent } from "../scenario.ts";

describe("a decision that nobody answers", () => {
  it("is marked in the log, so that the page can say what was decided", () => {
    const content = scenarioContent();
    let state = withOpenDecision(
      withBaselineModels(scenario().build(), content),
      content,
      "base:event.facility.squirrel",
    );
    const marked = (): readonly string[] =>
      projectGameView(state, content, {
        viewerLabId: state.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      })
        .decisionLog.filter(({ unanswered }) => unanswered === true)
        .map(({ summary }) => summary);
    expect(marked()).toEqual([]);
    for (let week = 0; week < 11; week += 1) {
      state = advanceOneTick(state, content).state;
    }
    expect(marked()).toHaveLength(1);
    expect(marked()[0]).toContain("Nobody answered in time, so: ");
  });
});
