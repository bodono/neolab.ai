import { describe, expect, it } from "vitest";

import type { GameView } from "../runtime/index.ts";
import { isDisputedClaim } from "../features/endgame/disputed-claim.ts";
import {
  crisisDecisionHasOwnWindow,
  crisisDecisionKey,
  crisisDecisionWait,
} from "./crisis-decision-key.ts";

type ActiveEndgameView = Extract<GameView["endgame"], { readonly active: true }>;
type StageActions = ActiveEndgameView["stageActions"];

function crisisView(actions: StageActions, containedBreaches = 0): GameView {
  return {
    meta: { tick: 100 },
    endgame: {
      active: true,
      candidate: { modelId: "model:player:7" },
      crisisStartedAtTick: 88,
      containedBreaches,
      proofHistory: [{}],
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
      currentArtifact: true,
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

    const headline = (historyLength: number) =>
      crisisDecisionWait(
        crisisView(confirmationActions({ committed: false, historyLength })),
      )?.headline;
    expect(headline(0)).toBe("Choose how to prove the capability claim");
    expect(headline(1)).toBe(
      "The claim is disputed. Test it again, launch it, or withdraw it?",
    );
  });

  it("stops asking about a disputed claim once another test is under way", () => {
    const disputed = (committed: boolean) =>
      isDisputedClaim(confirmationActions({ committed, historyLength: 1 }));
    expect(disputed(false)).toBe(true);
    expect(disputed(true)).toBe(false);
  });

  it("retains stable keys for other blocking crisis stages", () => {
    const key = crisisDecisionKey(
      crisisView({ kind: "pressure-collision" } as unknown as StageActions),
    );

    expect(key).toBe("model:player:7:88:pressure-collision");
  });

  it("asks a second route's questions, although the first route asked the same ones", () => {
    const rollout = {
      kind: "rollout",
      awaitingDecision: true,
      currentBeat: "limited-release",
      options: [{ id: "pause-and-harden" }, { id: "push-through" }],
    } as unknown as StageActions;
    const review = { kind: "final-review" } as unknown as StageActions;
    for (const actions of [rollout, review]) {
      const keys = [0, 1, 2].map((breaches) =>
        crisisDecisionKey(crisisView(actions, breaches)),
      );
      expect(new Set(keys).size).toBe(3);
      expect(keys).not.toContain(undefined);
    }
    expect(crisisDecisionHasOwnWindow(crisisView(rollout, 1))).toBe(true);
  });

  it("asks for the next step again after each finished test or response", () => {
    const sprint = (finished: number, committed: boolean): GameView =>
      crisisView({
        kind: "evidence-sprint",
        committed,
        responses: [
          { id: "a", completed: finished > 0 },
          { id: "b", completed: false },
        ],
      } as unknown as StageActions);

    expect(crisisDecisionKey(sprint(0, false))).toBe("model:player:7:88:next-step:1:0");
    expect(crisisDecisionKey(sprint(1, false))).toBe("model:player:7:88:next-step:1:1");
    expect(crisisDecisionKey(sprint(0, true))).toBeUndefined();
    expect(crisisDecisionWait(sprint(0, true))).toBeUndefined();
    expect(crisisDecisionWait(sprint(0, false))?.headline).toBe(
      "Fix the model, launch it, or withdraw it?",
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

  it("asks what comes next once the recovery has stopped the clock", () => {
    const recovery = (phase: string): GameView =>
      crisisView({ kind: "recovery", phase } as unknown as StageActions);
    expect(crisisDecisionKey(recovery("supervised-rebuild"))).toBeUndefined();
    expect(crisisDecisionKey(recovery("awaiting-path"))).toBe(
      "model:player:7:88:recovery-path",
    );
    expect(crisisDecisionWait(recovery("awaiting-path"))?.actionLabel).toBe(
      "Choose what comes next",
    );
  });

  it("names the outside pressure, and opens a window for it until it is answered", () => {
    const pressure = (resolved: boolean): GameView =>
      crisisView({
        kind: "pressure-collision",
        title: "A rival claims AGI",
        resolved,
        canEnterFinalReview: resolved,
      } as unknown as StageActions);

    expect(crisisDecisionHasOwnWindow(pressure(false))).toBe(true);
    expect(crisisDecisionHasOwnWindow(pressure(true))).toBe(false);
    expect(crisisDecisionWait(pressure(false))).toEqual({
      headline: "A rival claims AGI: no answer yet",
      actionLabel: "Choose an answer",
    });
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
});
