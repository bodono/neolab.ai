import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { effectiveEvaluationQuality } from "../../safety/effective-safety.ts";
import { advanceAmbientChatter } from "../ambient.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

/** A calm lab with a full record: its quality on screen, and whether it ever sounds worried. */
function chatter(practiceXp: number): { quality: number; nervous: boolean } {
  const state = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("player lab missing");
  lab.safety.safetyCulture = rating(80);
  lab.safety.evalQuality = rating(30);
  lab.safety.practiceXp = rating(practiceXp);
  const random = new RandomOracleV1(state.run.seed);
  const nervous = Array.from({ length: 200 }, (_, index) => 3 * index + 2).some(
    (week) => {
      state.run.tick = tick(week);
      state.run.calendar = calendarFromTick(tick(week));
      const tx = createTransaction(state);
      advanceAmbientChatter(tx, content, random);
      const line = tx.commit({ description: "chatter" }).state.decisionLog.at(-1);
      return line?.source?.id === "ambient:nerves";
    },
  );
  return { quality: effectiveEvaluationQuality(state), nervous };
}

describe("nervous chatter", () => {
  it("follows the evaluation quality on screen, not the lab's own record", () => {
    const unpractised = chatter(0);
    expect(unpractised.quality).toBeLessThan(35);
    expect(unpractised.nervous).toBe(true);

    const practised = chatter(20);
    expect(practised.quality).toBeGreaterThan(35);
    expect(practised.nervous).toBe(false);
  });
});
