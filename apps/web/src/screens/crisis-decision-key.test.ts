import { describe, expect, it } from "vitest";

import type { GameView } from "../runtime/index.ts";
import {
  crisisDecisionDeferred,
  crisisDecisionKey,
  crisisDecisionWait,
} from "./crisis-decision-key.ts";

type ActiveEndgameView = Extract<GameView["endgame"], { readonly active: true }>;
type StageActions = ActiveEndgameView["stageActions"];

function crisisView(actions: StageActions, tick = 100): GameView {
  return {
    meta: { tick },
    endgame: {
      active: true,
      candidate: { modelId: "model:player:7" },
      crisisStartedAtTick: 88,
      stageActions: actions,
    },
  } as unknown as GameView;
}

function confirmationActions(input: {
  readonly committed: boolean;
  readonly historyLength: number;
}): StageActions {
  return {
    kind: "confirmation",
    committed: input.committed,
    history: Array.from({ length: input.historyLength }, (_, index) => ({
      id: `proof:${String(index)}`,
    })),
  } as unknown as StageActions;
}

describe("crisisDecisionKey", () => {
  it("does not block the dashboard while a committed capability proof is underway", () => {
    expect(
      crisisDecisionKey(
        crisisView(confirmationActions({ committed: true, historyLength: 0 })),
      ),
    ).toBeUndefined();
  });

  it("treats a returned confirmation after a dispute as a fresh decision", () => {
    const firstAttempt = crisisDecisionKey(
      crisisView(confirmationActions({ committed: false, historyLength: 0 })),
    );
    const secondAttempt = crisisDecisionKey(
      crisisView(confirmationActions({ committed: false, historyLength: 1 })),
    );

    expect(firstAttempt).toBe("model:player:7:88:confirmation:0");
    expect(secondAttempt).toBe("model:player:7:88:confirmation:1");
    expect(secondAttempt).not.toBe(firstAttempt);
  });

  it("retains stable keys for other blocking crisis stages", () => {
    const key = crisisDecisionKey(
      crisisView({ kind: "pressure-collision" } as unknown as StageActions),
    );

    expect(key).toBe("model:player:7:88:pressure-collision");
  });

  it("asks for a safety response again after each finished one", () => {
    const sprint = (finished: number, committed: boolean): GameView =>
      crisisView({
        kind: "evidence-sprint",
        committed,
        responses: [
          { id: "a", completed: finished > 0 },
          { id: "b", completed: false },
        ],
      } as unknown as StageActions);

    expect(crisisDecisionKey(sprint(0, false))).toBe(
      "model:player:7:88:safety-response:0",
    );
    expect(crisisDecisionKey(sprint(1, false))).toBe(
      "model:player:7:88:safety-response:1",
    );
    expect(crisisDecisionKey(sprint(0, true))).toBeUndefined();
    expect(crisisDecisionWait(sprint(0, true))).toBeUndefined();
    expect(crisisDecisionWait(sprint(0, false))?.headline).toBe(
      "Choose a safety response",
    );
  });

  it("asks which weights stay nominated once a remediation finishes", () => {
    const view = crisisView({
      kind: "evidence-sprint",
      committed: true,
      responses: [],
      pendingRemediation: { result: { modelId: "model:player:7-r1" } },
    } as unknown as StageActions);

    expect(crisisDecisionKey(view)).toBe(
      "model:player:7:88:remediation:model:player:7-r1",
    );
    expect(crisisDecisionWait(view)?.actionLabel).toBe("Choose the weights");
  });

  it("asks for the final review only when it can be compiled", () => {
    const pressure = (canEnterFinalReview: boolean): GameView =>
      crisisView({
        kind: "pressure-collision",
        resolved: true,
        canEnterFinalReview,
      } as unknown as StageActions);

    expect(crisisDecisionKey(pressure(false))).toBeUndefined();
    expect(crisisDecisionKey(pressure(true))).toBe(
      "model:player:7:88:compile-final-review",
    );
    expect(crisisDecisionWait(pressure(true))?.actionLabel).toBe(
      "Compile the final review",
    );
  });

  it("asks again after every shutdown order that could not be proven", () => {
    const attempt = (attemptNumber: number): GameView =>
      crisisView({
        kind: "retirement-attempt",
        attemptNumber,
      } as unknown as StageActions);

    expect(crisisDecisionKey(attempt(1))).toBe("model:player:7:88:retirement:1");
    expect(crisisDecisionKey(attempt(2))).toBe("model:player:7:88:retirement:2");
    expect(crisisDecisionWait(attempt(1))).toEqual({
      headline: "The shutdown is not proven. Time is stopped until you order it again",
      actionLabel: "Order the shutdown again",
    });
  });

  it("brings a deferred rollout question back after two weeks, and nothing else", () => {
    const rollout = {
      kind: "rollout",
      awaitingDecision: true,
      currentBeat: "authorisation",
      options: [{ id: "comply" }],
    } as unknown as StageActions;
    const review = { kind: "final-review" } as unknown as StageActions;
    const deferred = (actions: StageActions, tick: number): boolean => {
      const view = crisisView(actions, tick);
      const key = crisisDecisionKey(view);
      if (key === undefined) throw new Error("Nothing to defer");
      return crisisDecisionDeferred(view, key, new Map([[key, 100]]));
    };

    expect(deferred(rollout, 101)).toBe(true);
    expect(deferred(rollout, 102)).toBe(false);
    expect(deferred(review, 140)).toBe(true);
    expect(crisisDecisionDeferred(crisisView(review), "never-deferred", new Map())).toBe(
      false,
    );
  });
});
