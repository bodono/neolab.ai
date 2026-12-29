import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { applyCommand } from "../../commands/apply.ts";
import type { SetPaperOrderCommand } from "../../commands/types.ts";
import { validateCommand } from "../../commands/validate.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { CommandId } from "../../model/ids.ts";
import { validateGameState } from "../../model/schema.ts";
import type { GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { advancePaperRace } from "../papers.ts";

const content = validateCompiledContent(rawBundle);
const PAPER = contentId("base:paper.backpropagation");

/** Only this paper breaks through. */
const lucky: RandomOracle = {
  uniform: (key) => (key.segments.includes(PAPER) ? 0 : 0.999_999),
  integer: (_key, minimum) => minimum,
  triangular: (_key, minimum) => minimum,
  weighted: (_key, weights) => Object.keys(weights).sort()[0] as never,
  shuffle: (_key, values) => [...values],
};

/** A lab about to discover a paper, with every rival far behind. */
function ready(): GameState {
  const tx = createTransaction(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.sam-altmann"),
        mandateId: contentId("base:mandate.build-it-right"),
      },
      content,
    ),
  );
  tx.update((draft) => {
    const research = draft.labs[draft.run.playerLabId]?.research;
    if (research === undefined) throw new Error("Player lab missing");
    research.discoveredPaperIds.push(contentId("base:paper.perceptron"));
    for (const programme of Object.values(research.domains)) programme.level = rating(20);
    for (const rival of Object.values(draft.world.rivals)) {
      for (const level of Object.values(rival.paperLevels ?? {})) level.level = rating(0);
    }
  });
  return tx.commit({ description: "ready" }).state;
}

function ordered(state: GameState, order: SetPaperOrderCommand["order"]): GameState {
  const command: SetPaperOrderCommand = {
    kind: "set-paper-order",
    labId: state.run.playerLabId,
    order,
    meta: {
      commandId: `paper-order:${order}` as CommandId,
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
  };
  expect(validateCommand(state, content, command).ok).toBe(true);
  return validateGameState(applyCommand(state, content, command).state);
}

function discover(state: GameState) {
  const tx = createTransaction(state);
  advancePaperRace(tx, content, lucky);
  const result = tx.commit({ description: "a week of papers" });
  return {
    policy: result.state.world.paperRace.discoveries[PAPER]?.publicationPolicy,
    stopped: result.autoPauseReasons.includes("paper-discovered"),
    aura: result.state.labs[state.run.playerLabId]?.aura.spendable ?? 0,
  };
}

const orderShown = (state: GameState) =>
  projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: {},
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  }).research.paperOrder;

describe("one answer for every new paper", () => {
  it("asks about each paper until the player gives an order", () => {
    expect(discover(ready())).toMatchObject({ policy: undefined, stopped: true });
    expect(orderShown(ready())).toBeUndefined();
  });

  it("publishes or keeps every new paper without stopping the clock", () => {
    const start = ready();
    const published = discover(ordered(start, "publish-openly"));
    expect(published).toMatchObject({ policy: "publish-openly", stopped: false });
    // The applause is the same as when the player presses the button.
    expect(published.aura).toBeGreaterThan(discover(start).aura);
    const kept = ordered(start, "keep-secret");
    expect(orderShown(kept)).toBe("keep-secret");
    expect(discover(kept)).toMatchObject({ policy: "keep-secret", stopped: false });
  });

  it("goes back to asking when told to", () => {
    const state = ordered(ordered(ready(), "publish-openly"), "ask");
    expect(orderShown(state)).toBeUndefined();
    expect(discover(state)).toMatchObject({ policy: undefined, stopped: true });
  });

  it("asks after all when keeping a paper would break a promise", () => {
    const tx = createTransaction(ordered(ready(), "keep-secret"));
    tx.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      lab.politics.office = {
        ...lab.politics.office,
        promise: { kind: "open-papers", madeAt: tick(0), dueAt: tick(52), weeksBelow: 0 },
      } as unknown as NonNullable<typeof lab.politics.office>;
    });
    const promised = tx.commit({ description: "a promise" }).state;
    expect(discover(promised)).toMatchObject({ policy: undefined, stopped: true });
  });
});
