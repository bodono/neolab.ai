import { describe, expect, it } from "vitest";

import { contentId, validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { validateCommand } from "../../commands/validate.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { CommandId } from "../../model/ids.ts";
import { validateGameState } from "../../model/schema.ts";
import type { GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { advanceResearch, researchPointsForNextLevel } from "../research.ts";

const content = validateCompiledContent(rawBundle);
const programId = contentId("base:domain.architectures");
const at = (level: number, path: string) =>
  contentId(`base:advance.architectures.${String(level)}.${path}`);

/** A lab whose architectures programme is a hair short of the next branch. */
function nearly(state: GameState, level: number): GameState {
  const tx = createTransaction(state);
  tx.update((draft) => {
    const programme = draft.labs[draft.run.playerLabId]?.research.domains[programId];
    if (programme === undefined) throw new Error("Architectures missing");
    programme.level = rating(level - 1);
    programme.levelProgressRp =
      researchPointsForNextLevel(content, programId, level - 1) * 0.999_999;
  });
  return tx.commit({ description: "nearly there" }).state;
}

function research(state: GameState): GameState {
  let current = state;
  for (let week = 0; week < 200; week += 1) {
    const tx = createTransaction(current);
    advanceResearch(tx, content, current.run.playerLabId);
    current = tx.commit({ description: "a week of research" }).state;
    const lab = current.labs[current.run.playerLabId];
    if ((lab?.research.domains[programId]?.level ?? 0) % 20 === 0) return current;
  }
  throw new Error("The programme never reached its branch");
}

const lab = (state: GameState) => {
  const found = state.labs[state.run.playerLabId];
  if (found === undefined) throw new Error("Player lab missing");
  return found.research;
};

function command(
  state: GameState,
  rest: { kind: string } & Record<string, unknown>,
): GameCommand {
  return {
    ...rest,
    labId: state.run.playerLabId,
    meta: {
      commandId: `standing-path:${rest.kind}` as CommandId,
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
  } as unknown as GameCommand;
}

const start = () =>
  createNewGame(
    {
      seed: seed128("0123456789abcdef0123456789abcdef"),
      difficultyId: contentId("base:difficulty.standard"),
      leaderId: contentId("base:leader.sam-altmann"),
      mandateId: contentId("base:mandate.build-the-science"),
    },
    content,
  );

function chosenAt20(keepToPath: boolean): GameState {
  const offered = research(nearly(start(), 20));
  expect(lab(offered).pendingGenericAdvances).toHaveLength(1);
  return applyCommand(
    offered,
    content,
    command(offered, {
      kind: "choose-generic-advance",
      programId,
      threshold: 20,
      optionId: at(20, "stranger-topologies"),
      ...(keepToPath ? { keepToPath } : {}),
    }),
  ).state;
}

describe("a research programme told to keep to its path", () => {
  it("takes the same path at its next branch, says so, and does not ask", () => {
    const reached = research(nearly(chosenAt20(true), 40));
    expect(lab(reached).pendingGenericAdvances).toHaveLength(0);
    expect(lab(reached).genericAdvances[programId]).toEqual([
      at(20, "stranger-topologies"),
      at(40, "stranger-topologies"),
    ]);
    expect(reached.decisionLog.at(-1)?.summary).toMatch(
      /^Architectures reached level 40 and kept to its path: .+\.$/,
    );
    expect(() => validateGameState(JSON.parse(JSON.stringify(reached)))).not.toThrow();
  });

  it("asks at every branch unless it was told not to", () => {
    const reached = research(nearly(chosenAt20(false), 40));
    expect(lab(reached).pendingGenericAdvances).toHaveLength(1);
  });

  it("can be told to ask again", () => {
    const kept = chosenAt20(true);
    const clear = command(kept, { kind: "clear-standing-path", programId });
    expect(validateCommand(kept, content, clear).ok).toBe(true);
    const cleared = applyCommand(kept, content, clear).state;
    expect(lab(cleared).standingPaths).toBeUndefined();
    expect(
      validateCommand(
        cleared,
        content,
        command(cleared, { kind: "clear-standing-path", programId }),
      ).ok,
    ).toBe(false);
    expect(lab(research(nearly(cleared, 40))).pendingGenericAdvances).toHaveLength(1);
  });

  it("shows what each path pays later, and what a kept path will take", () => {
    const viewOf = (state: GameState) =>
      projectGameView(state, content, {
        viewerLabId: state.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      });
    const offered = viewOf(research(nearly(start(), 20)));
    const options = offered.research.pendingGenericAdvances[0]?.options;
    expect(options?.[0]?.laterLabel).toMatch(
      /^level 40 \+35%, level 60 \+45%, level 80 \+60%, level 100 .+ \+10%$/,
    );
    const programme = viewOf(chosenAt20(true)).research.techTree.programmes.find(
      (candidate) => candidate.programId === programId,
    );
    expect(programme?.standingPathName).toBe(
      content.research.genericAdvances[at(40, "stranger-topologies")]?.name,
    );
  });
});
