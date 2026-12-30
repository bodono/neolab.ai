import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import {
  closingDecision,
  unansweredDecision,
  waitingSummary,
} from "./waiting-decisions.ts";

const queue = (...weeks: readonly (number | undefined)[]): Pick<GameView, "eventQueue"> =>
  ({
    eventQueue: {
      autoPauseReasons: [],
      items: weeks.map((expiresInWeeks, index) => ({
        instanceId: `event:${String(index)}`,
        ...(expiresInWeeks === undefined ? {} : { expiresInWeeks }),
      })),
    },
  }) as unknown as Pick<GameView, "eventQueue">;

describe("decisions that wait", () => {
  it("counts them, and leads to the one that closes first", () => {
    expect(waitingSummary(queue())).toBeUndefined();
    expect(waitingSummary(queue(5))).toEqual({
      count: 1,
      firstId: "event:0",
      deadline: "Closes in 5 weeks",
    });
    expect(waitingSummary(queue(undefined, 6, 1))).toEqual({
      count: 3,
      firstId: "event:2",
      deadline: "The first closes in 1 week",
    });
    expect(waitingSummary(queue(0))?.deadline).toBe("Closes this week");
    expect(waitingSummary(queue(undefined))?.deadline).toBe("No deadline");
  });

  it("asks once more in the last two weeks", () => {
    expect(closingDecision(queue(undefined, 3))).toBeUndefined();
    expect(closingDecision(queue(4, 2))?.instanceId).toBe("event:1");
  });

  it("tells an answer that nobody gave while it is news", () => {
    const at = (tick: number, unanswered: boolean) =>
      unansweredDecision({
        meta: { tick: 100 },
        decisionLog: [
          {
            tick,
            summary: "A letter.",
            category: "event-resolved",
            relatedIds: [],
            ...(unanswered ? { unanswered: true } : {}),
          },
        ],
      } as unknown as GameView);
    expect(at(99, true)?.summary).toBe("A letter.");
    expect(at(99, false)).toBeUndefined();
    expect(at(96, true)).toBeUndefined();
  });
});
