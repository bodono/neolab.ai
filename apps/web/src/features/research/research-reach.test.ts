import { describe, expect, it } from "vitest";

import { researchReachNote } from "./research-reach.ts";

const programmes = ["a", "b", "c", "d"].map((programId) => ({ programId, level: 3 }));
const even = { a: 2_500, b: 2_500, c: 2_500, d: 2_500 };
const focused = { a: 5_000, b: 1_667, c: 1_667, d: 1_666 };

describe("researchReachNote", () => {
  it("says nothing while every programme advances", () => {
    expect(
      researchReachNote({
        poolTeraflops: 800,
        posture: "balanced",
        programmes,
        weights: even,
      }),
    ).toBeUndefined();
  });

  it("says that an even split is too thin, and that focus would help", () => {
    expect(
      researchReachNote({
        poolTeraflops: 640,
        posture: "balanced",
        programmes,
        weights: even,
      }),
    ).toBe(
      "Each programme gets about 160 TFLOP/s and needs 200 TFLOP/s, so none of them advances. Focused gets one going.",
    );
  });

  it("counts who a focus leaves standing still", () => {
    expect(
      researchReachNote({
        poolTeraflops: 640,
        posture: "focused",
        programmes,
        weights: focused,
      }),
    ).toBe(
      "1 of 4 programmes gets the 200 TFLOP/s it takes to advance. The rest stand still.",
    );
  });

  it("asks for more GPUs when no split would do", () => {
    for (const [posture, weights] of [
      ["balanced", even],
      ["focused", focused],
    ] as const) {
      expect(
        researchReachNote({ poolTeraflops: 300, posture, programmes, weights }),
      ).toContain("Give research more GPUs");
    }
  });

  it("lets finished programmes pass their share on, and leaves an empty pool alone", () => {
    const oneLeft = programmes.map((programme) =>
      programme.programId === "a" ? programme : { ...programme, level: 100 },
    );
    expect(
      researchReachNote({
        poolTeraflops: 640,
        posture: "balanced",
        programmes: oneLeft,
        weights: even,
      }),
    ).toBeUndefined();
    expect(
      researchReachNote({
        poolTeraflops: 0,
        posture: "balanced",
        programmes,
        weights: even,
      }),
    ).toBeUndefined();
  });
});
