import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { lastLaunchChoice, lastTrainingChoice } from "./last-choices.ts";

function view(projects: readonly object[], policies: Record<string, string>): GameView {
  return {
    facilities: { projects },
    models: {
      cards: Object.entries(policies).map(([modelId, policy]) => ({
        modelId,
        deployment: { policy },
      })),
    },
  } as unknown as GameView;
}

const run = (createdAtTick: number, posture: string, status = "completed") => ({
  createdAtTick,
  status,
  training: { choice: { posture, durationWeeks: 12, shareOfFreeCompute: 0.3 } },
});
const launch = (createdAtTick: number, modelId: string, mode: string) => ({
  createdAtTick,
  status: "completed",
  productisation: { modelId, mode },
});

describe("what the lab chose last time", () => {
  it("is nothing before the first run and the first launch", () => {
    expect(lastTrainingChoice(view([], {}))).toBeUndefined();
    expect(lastLaunchChoice(view([], {}))).toEqual({});
  });

  it("is the newest run the player did not call off", () => {
    const projects = [run(8, "yolo"), run(30, "normal", "cancelled"), run(2, "normal")];
    expect(lastTrainingChoice(view(projects, {}))?.posture).toBe("yolo");
  });

  it("repeats the last launch's audience and preparation", () => {
    const projects = [launch(4, "a", "normal"), launch(20, "b", "hardened")];
    expect(lastLaunchChoice(view(projects, { a: "guarded-api", b: "open-api" }))).toEqual(
      { mode: "hardened", policy: "open-api" },
    );
  });

  it.each(["weights-release", "internal-only"])("never suggests %s", (policy) => {
    expect(lastLaunchChoice(view([launch(4, "a", "normal")], { a: policy }))).toEqual({
      mode: "normal",
    });
  });
});
