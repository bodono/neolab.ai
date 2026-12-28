import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { validateGameState } from "../../model/schema.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import {
  advanceResearch,
  chooseGenericAdvance,
  RESEARCH_REVIEW_WEEKS,
  researchPointsForNextLevel,
  researchReviewIsDue,
} from "../research.ts";

const content = validateCompiledContent(rawBundle);
const architectures = contentId("base:domain.architectures");
const robotics = contentId("base:domain.robotics-embodiment");
const multimodality = contentId("base:domain.multimodality");

const start = (): GameState =>
  createNewGame(
    {
      seed: seed128("0123456789abcdef0123456789abcdef"),
      difficultyId: contentId("base:difficulty.standard"),
      leaderId: contentId("base:leader.sam-altmann"),
      mandateId: contentId("base:mandate.build-the-science"),
    },
    content,
  );

/** One week in which the named programme reaches level 20, and the time after it. */
function reach20(state: GameState, programId: typeof architectures) {
  const tx = newWeek(state);
  tx.update((draft) => {
    const programme = draft.labs[draft.run.playerLabId]?.research.domains[programId];
    if (programme === undefined) throw new Error(`${programId} missing`);
    programme.level = rating(19);
    programme.levelProgressRp =
      researchPointsForNextLevel(content, programId, 19) * 0.999_999_999;
  });
  advanceResearch(tx, content, state.run.playerLabId);
  return week(tx);
}

function newWeek(state: GameState) {
  const tx = createTransaction(state);
  tx.update((draft) => {
    draft.run.autoPauseReasons = [];
  });
  return tx;
}

function week(tx: ReturnType<typeof createTransaction>) {
  tx.update((draft) => {
    draft.run.tick = tick(draft.run.tick + 1);
    draft.run.calendar = calendarFromTick(draft.run.tick);
  });
  return tx.commit({ description: "a week" });
}

function chooseFirst(state: GameState, programId: typeof architectures): GameState {
  const pending = state.labs[state.run.playerLabId]?.research.pendingGenericAdvances.find(
    (candidate) => candidate.programId === programId,
  );
  const [option] = pending?.optionIds ?? [];
  if (pending === undefined || option === undefined) throw new Error("Nothing to choose");
  const tx = createTransaction(state);
  chooseGenericAdvance(
    tx,
    content,
    state.run.playerLabId,
    programId,
    pending.threshold,
    option,
  );
  return tx.commit({ description: "chosen" }).state;
}

const research = (state: GameState) =>
  projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: {},
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  }).research;
const review = (state: GameState) => research(state).directionReview;

describe("the research review", () => {
  it("asks at once about the lab's first branch, and gathers the later ones", () => {
    const first = reach20(start(), architectures);
    expect(first.autoPauseReasons).toContain("research-direction");
    expect(review(first.state)).toEqual({ due: true, weeksAway: 0, first: true });

    const second = reach20(chooseFirst(first.state, architectures), robotics);
    expect(second.autoPauseReasons).not.toContain("research-direction");
    expect(researchReviewIsDue(second.state)).toBe(false);
    expect(review(second.state)).toEqual({
      due: false,
      weeksAway: RESEARCH_REVIEW_WEEKS - 1,
      first: false,
    });
    expect(validateGameState(second.state)).toEqual(second.state);
  });

  it("stops the clock once, half a year after the oldest waiting branch", () => {
    const first = reach20(start(), architectures);
    let state = reach20(chooseFirst(first.state, architectures), robotics).state;
    state = reach20(state, multimodality).state;
    const asked: number[] = [];
    for (let weeks = 2; weeks < RESEARCH_REVIEW_WEEKS + 4; weeks += 1) {
      const tx = newWeek(state);
      advanceResearch(tx, content, state.run.playerLabId);
      const result = week(tx);
      state = result.state;
      const stopped = result.autoPauseReasons.includes("research-direction");
      expect(stopped).toBe(researchReviewIsDue(state));
      if (stopped) {
        asked.push(weeks + 1);
        expect(research(state).pendingGenericAdvances).toHaveLength(2);
        state = chooseFirst(state, robotics);
        // The younger branch belongs to the same review, so it is still due.
        expect(researchReviewIsDue(state)).toBe(true);
        state = chooseFirst(state, multimodality);
      }
    }
    expect(asked).toEqual([RESEARCH_REVIEW_WEEKS]);
    expect(review(state)).toBeUndefined();
  });
});
