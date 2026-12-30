import { describe, expect, it } from "vitest";

import { contentId } from "@neolab/content-schema";
import {
  applyCommand,
  projectGameView,
  quoteEvaluation,
  type CommandId,
  type DeepMutable,
  type GameState,
  type ModelId,
} from "@neolab/sim";

import { stateWithTwoCandidates } from "../endgame.ts";
import { scenarioContent } from "../scenario.ts";

const content = scenarioContent();
const INTERVIEW = contentId("base:evaluation.alignment-interview");

function interview(state: Readonly<GameState>, modelId: ModelId) {
  return quoteEvaluation(state, content, {
    labId: state.run.playerLabId,
    modelId,
    definitionId: INTERVIEW,
  });
}

/** Two candidates, neither tested, with room for one more project in the queue. */
function twoUntested(): {
  state: DeepMutable<GameState>;
  older: ModelId;
  newer: ModelId;
} {
  const state = structuredClone(
    stateWithTwoCandidates(content),
  ) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  const [older, newer] = (lab?.models.modelIds ?? [])
    .filter((id) => state.models[id]?.candidateArtifact !== undefined)
    .slice(-2);
  if (lab === undefined || older === undefined || newer === undefined) {
    throw new Error("two candidates expected");
  }
  for (const id of [older, newer]) {
    const model = state.models[id];
    if (model === undefined) throw new Error("candidate missing");
    model.evaluations = [];
  }
  return { state, older, newer };
}

describe("testing a model that might be the one", () => {
  it("suggests a pace that keeps up with the race", () => {
    const { state, newer } = twoUntested();
    const quote = interview(state, newer);
    const suggested = quote.pacingOptions.find(
      ({ durationWeeks }) => durationWeeks === quote.suggestedDurationWeeks,
    );
    if (suggested === undefined) throw new Error("no pace suggested");
    expect(quote.urgent).toBe(true);
    const share = (weeks: number) => {
      const option = quote.pacingOptions.find(
        ({ durationWeeks }) => durationWeeks === weeks,
      );
      return (option?.requiredTeraflops ?? 0) / (option?.availableTeraflops ?? 1);
    };
    expect(share(suggested.durationWeeks)).toBeLessThanOrEqual(0.75 + 1e-6);
    for (const { durationWeeks } of quote.pacingOptions) {
      if (durationWeeks < suggested.durationWeeks) {
        expect(share(durationWeeks)).toBeGreaterThan(0.75);
      }
    }
  });

  it("names the waiting test that keeps every GPU, and helps once it is called off", () => {
    const { state, older, newer } = twoUntested();
    const lab = state.labs[state.run.playerLabId];
    const olderModel = state.models[older];
    if (lab === undefined || olderModel === undefined) throw new Error("fixture missing");
    // A test of the older one so big that it needs almost the whole fleet for one week.
    const sized = interview(state, older).pacingOptions[0];
    if (sized === undefined) throw new Error("no pace offered");
    olderModel.investedTotalFlop =
      ((olderModel.investedTotalFlop ?? 0) * sized.availableTeraflops * 0.999) /
      sized.requiredTeraflops;
    const queued = structuredClone(
      applyCommand(state, content, {
        kind: "start-evaluation",
        meta: {
          commandId: "command:older-interview" as CommandId,
          expectedTick: state.run.tick,
          issuedBy: "player",
        },
        labId: state.run.playerLabId,
        modelId: older,
        definitionId: INTERVIEW,
        durationWeeks: 1,
      }).state,
    ) as DeepMutable<GameState>;
    const project = Object.values(queued.projects).find(
      ({ payload }) => payload.kind === "evaluation" && payload.modelId === older,
    );
    if (project === undefined) throw new Error("test not ordered");
    project.status = "queued";
    delete project.startedAt;

    const refused = interview(queued, newer);
    expect(refused.blockers.join(" ")).toMatch(
      new RegExp(
        `Alignment Interview for ${olderModel.displayName} is waiting in the queue and keeps [\\d,]+ GPUs for its turn\\. Call it off to use them now`,
      ),
    );
    // The later steps wait for this one, so they don't repeat it.
    const later = quoteEvaluation(queued, content, {
      labId: queued.run.playerLabId,
      modelId: newer,
      definitionId: contentId("base:evaluation.behavioural-red-team"),
    });
    expect(later.blockers).toHaveLength(1);
    expect(later.blockers[0]).toMatch(/^The ladder is planned in order/);

    project.status = "cancelled";
    expect(interview(queued, newer).blockers).toEqual([]);
  });

  it("tells the page which model a test is about", () => {
    const { state, older } = twoUntested();
    const ordered = applyCommand(state, content, {
      kind: "start-evaluation",
      meta: {
        commandId: "command:older-interview" as CommandId,
        expectedTick: state.run.tick,
        issuedBy: "player",
      },
      labId: state.run.playerLabId,
      modelId: older,
      definitionId: INTERVIEW,
    }).state;
    const view = projectGameView(ordered, content, {
      viewerLabId: ordered.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    expect(
      view.facilities.projects.filter(({ kind }) => kind === "evaluation"),
    ).toMatchObject([
      { subjectModelId: older, subjectLabel: state.models[older]?.displayName },
    ]);
  });
});
