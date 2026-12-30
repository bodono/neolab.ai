import { describe, expect, it } from "vitest";

import type { AutoPauseReason, GameView } from "@neolab/sim/public";

import { clockStillNeeded } from "./clock-restart.ts";

function needed(
  reasons: readonly AutoPauseReason[],
  options: {
    readonly stage?: string;
    readonly crisisDecisionOpen?: boolean;
    readonly criticalEvent?: boolean;
    readonly ultimatum?: boolean;
    readonly racing?: boolean;
  } = {},
): boolean {
  return clockStillNeeded({
    autoPauseReasons: reasons,
    crisisDecisionOpen: options.crisisDecisionOpen ?? false,
    racing: options.racing ?? true,
    view: {
      endgame:
        options.stage === undefined
          ? { active: false }
          : { active: true, stageActions: { kind: options.stage } },
      eventQueue: { items: options.criticalEvent ? [{ severity: "critical" }] : [] },
      people: {
        roster: [{ warnings: options.ultimatum ? ["Ultimatum pending"] : [] }],
      },
    } as unknown as Pick<GameView, "endgame" | "eventQueue" | "people">,
  });
}

describe("does the clock still wait for the player?", () => {
  it("does not, once a window has been read and closed", () => {
    expect(needed([])).toBe(false);
    for (const reason of [
      "anomaly-detected",
      "anomaly-investigation-complete",
      "rival-crisis-stage",
      "race-emergency",
      "candidate-hazard",
      "urgent-event",
    ] as const) {
      expect(needed([reason]), reason).toBe(false);
    }
  });

  it("does, for a stop that never opened a window", () => {
    for (const reason of [
      "training-complete",
      "training-failed",
      "bankruptcy-warning",
      "government-intervention",
    ] as const) {
      expect(needed([reason]), reason).toBe(true);
      expect(needed(["anomaly-detected", reason]), reason).toBe(true);
    }
  });

  it("does not outside the race, once a new model's own window is closed", () => {
    expect(needed(["training-complete"], { racing: false })).toBe(false);
    expect(needed(["training-failed"], { racing: false })).toBe(true);
    expect(needed(["bankruptcy-warning"], { racing: false })).toBe(true);
  });

  it("does, while a crisis decision is neither made nor put off", () => {
    expect(needed(["crisis-stage"], { stage: "rollout", crisisDecisionOpen: true })).toBe(
      true,
    );
    expect(needed(["crisis-stage"], { stage: "rollout" })).toBe(false);
  });

  it("does, while the player chooses a candidate or recovers from a shutdown", () => {
    expect(needed(["agi-candidate"], { stage: "candidate-activation" })).toBe(true);
    expect(needed(["crisis-stage"], { stage: "recovery" })).toBe(true);
  });

  it("does, while a critical event or an ultimatum is unanswered", () => {
    expect(needed(["critical-event"], { criticalEvent: true })).toBe(true);
    expect(needed(["critical-event"])).toBe(false);
    expect(needed(["resignation-ultimatum"], { ultimatum: true })).toBe(true);
    expect(needed(["resignation-ultimatum"])).toBe(false);
  });
});
