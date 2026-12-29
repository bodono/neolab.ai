import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { lastLaunchChoice, lastTrainingChoice, runLikeLastTime } from "./last-choices.ts";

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

describe("a run like the last one", () => {
  /** The last run took 62% of a fleet of 20, and the fleet is now this big. */
  const grown = (fleet: number): GameView =>
    ({
      ...view(
        [
          {
            createdAtTick: 3,
            status: "completed",
            training: {
              choice: { posture: "normal", durationWeeks: 12, shareOfFreeCompute: 0.62 },
              committedTeraflops: 12.4,
            },
          },
        ],
        {},
      ),
      compute: { trainableTeraflops: fleet, eraGpuTeraflops: 0 },
    }) as unknown as GameView;
  const riskyAbove = (size: number) => (teraflops: number) =>
    teraflops > size ? 0.08 : 0.7;

  it("takes the same share of the fleet while that is likely to go well", () => {
    expect(runLikeLastTime(grown(92), () => 0.7)).toEqual({
      teraflops: 0.62 * 92,
      calmer: false,
    });
  });

  it("takes a smaller share when the fleet has outgrown the lab's experience", () => {
    const size = runLikeLastTime(grown(92), riskyAbove(30));
    expect(size?.calmer).toBe(true);
    expect(size?.teraflops).toBeGreaterThan(12.4);
    expect(size?.teraflops).toBeLessThanOrEqual(30);
  });

  it("leaves a gamble alone when the last run was as big a one", () => {
    expect(runLikeLastTime(grown(21), riskyAbove(5))?.calmer).toBe(false);
  });

  it("has nothing to go on before the first run", () => {
    expect(runLikeLastTime(view([], {}), () => 0.7)).toBeUndefined();
  });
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
