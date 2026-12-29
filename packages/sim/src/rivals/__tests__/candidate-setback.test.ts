import { describe, expect, it } from "vitest";

import type { LabId, ModelId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { earlierRivalSetbacks } from "../candidate-setback.ts";

const lab = (name: string) => `run:lab:rival:${name}` as LabId;
const model = (name: string) => `run:model:${name}` as ModelId;

function log(
  ...entries: readonly (readonly [week: number, id: string])[]
): Pick<GameState, "decisionLog"> {
  return {
    decisionLog: entries.map(([week, id]) => ({
      tick: tick(week),
      summary: id,
      category: "narrative" as const,
      source: { kind: "system" as const, id },
      relatedIds: [],
    })),
  };
}

describe("setbacks that rivals had before", () => {
  const state = log(
    [10, `rival-candidate-delayed:${lab("a")}:${model("a1")}:1`],
    [12, "rival-candidate:not-a-setback"],
    [20, `rival-false-dawn:${lab("a")}:${model("a1")}`],
    [31, `rival-candidate-contained:${lab("b")}:${model("b1")}`],
    // Two labs on one day: the second of them is told second.
    [40, `rival-false-dawn:${lab("b")}:${model("b2")}`],
    [40, `rival-false-dawn:${lab("c")}:${model("c1")}`],
    [52, `rival-candidate-incident:${lab("c")}:${model("c2")}:3`],
  );

  it.each([
    ["delayed", "a", "a1", 10, { sameKind: 0, inAll: 0 }],
    ["false-dawn", "a", "a1", 20, { sameKind: 0, inAll: 1 }],
    ["emergency-containment", "b", "b1", 31, { sameKind: 0, inAll: 2 }],
    ["false-dawn", "b", "b2", 40, { sameKind: 1, inAll: 3 }],
    ["false-dawn", "c", "c1", 40, { sameKind: 2, inAll: 4 }],
    ["containment-incident", "c", "c2", 52, { sameKind: 0, inAll: 5 }],
  ] as const)(
    "counts what came before a %s of lab %s",
    (outcome, who, which, at, told) => {
      expect(
        earlierRivalSetbacks(state, {
          outcome,
          labId: lab(who),
          modelId: model(which),
          createdAt: tick(at),
        }),
      ).toEqual(told);
    },
  );

  it("starts with the first words when the log doesn't know the setback", () => {
    expect(
      earlierRivalSetbacks(state, {
        outcome: "delayed",
        labId: lab("d"),
        modelId: model("d1"),
        createdAt: tick(60),
      }),
    ).toEqual({ sameKind: 0, inAll: 0 });
  });
});
