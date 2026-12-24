import { describe, expect, it } from "vitest";

import type { ModelId } from "../../model/ids.ts";
import type { ClosedCrisisState, GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { nominatedCrises } from "../crisis-history.ts";

const first = "model:first" as ModelId;
const second = "model:second" as ModelId;

const closed = (
  candidateModelId: ModelId,
  crisisStartedAt: number,
  closedAt: number,
  outcome: ClosedCrisisState["outcome"],
): ClosedCrisisState => ({
  candidateModelId,
  crisisStartedAt: tick(crisisStartedAt),
  closedAt: tick(closedAt),
  outcome,
  capabilityProofHistory: [],
  targetedResponseHistory: [],
});

const crisesIn = (
  endgame: Readonly<Record<string, unknown>>,
  closedCrises?: readonly ClosedCrisisState[],
) =>
  nominatedCrises({
    endgame,
    endgameHistory: closedCrises === undefined ? {} : { closedCrises },
  } as unknown as GameState);

describe("nominated crises", () => {
  it("finds none before a nomination, and in saves that never recorded one", () => {
    expect(crisesIn({ stage: "inactive" })).toEqual([]);
    expect(
      crisesIn({ stage: "candidate-activation", eligibleModelIds: [first] }),
    ).toEqual([]);
  });

  it("still counts a crisis after play has returned to normal", () => {
    expect(
      crisesIn({ stage: "inactive" }, [closed(first, 900, 930, "false-dawn")]),
    ).toEqual([
      {
        candidateModelId: first,
        startedAt: 900,
        closedAt: 930,
        outcome: "false-dawn",
      },
    ]);
  });

  it("lists a second attempt after the first, and leaves the live one open", () => {
    expect(
      crisesIn(
        { stage: "rollout", candidateModelId: second, crisisStartedAt: tick(990) },
        [closed(first, 900, 930, "the-caretaker")],
      ),
    ).toEqual([
      {
        candidateModelId: first,
        startedAt: 900,
        closedAt: 930,
        outcome: "the-caretaker",
      },
      { candidateModelId: second, startedAt: 990 },
    ]);
  });

  it("counts the crisis the Long Pause reopened once", () => {
    expect(
      crisesIn(
        { stage: "recovery", candidateModelId: first, crisisStartedAt: tick(900) },
        [closed(first, 900, 930, "false-dawn")],
      ),
    ).toEqual([{ candidateModelId: first, startedAt: 900 }]);
  });
});
