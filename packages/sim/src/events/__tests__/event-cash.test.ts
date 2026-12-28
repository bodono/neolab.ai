import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import type { DeepMutable } from "../../engine/draft.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { GameState } from "../../model/state.ts";
import { cashMillions } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  AUTHORED_MILLION_SHARE_OF_REVENUE,
  eraCashMultiplier,
  eventCashMultiplier,
  scaleEventCash,
} from "../event-cash.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function labSelling(revenueMillions: number): GameState {
  const state = structuredClone(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.sam-altmann"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      content,
    ),
  ) as DeepMutable<GameState>;
  const segments = Object.values(
    state.labs[state.run.playerLabId]?.market.segments ?? {},
  );
  for (const segment of segments) {
    segment.lastCycleRevenueMillions = cashMillions(revenueMillions / segments.length);
  }
  return state;
}

describe("what an event costs", () => {
  it("follows GPU prices for a small lab and sales for a big one", () => {
    const small = labSelling(5);
    expect(eventCashMultiplier(small, content, { options: [] })).toBe(
      eraCashMultiplier(small, content),
    );
    const big = labSelling(17_000);
    expect(eventCashMultiplier(big, content, { options: [] })).toBeCloseTo(
      17_000 * AUTHORED_MILLION_SHARE_OF_REVENUE,
      6,
    );
  });

  it("asks a lab with too much money for a share of what it has", () => {
    const state = labSelling(5) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    const price = (cash: number): number => {
      lab.finance.cash = cashMillions(cash);
      const [effect] = scaleEventCash(
        [
          {
            kind: "add-resource",
            subject: { type: "player-lab" },
            resource: "cash",
            amount: -15,
          },
        ],
        eventCashMultiplier(state, content, { cashScaling: "savings", options: [] }),
      );
      return effect?.kind === "add-resource" ? effect.amount : 0;
    };
    expect(price(1_000)).toBe(-150);
    expect(price(1_000_000)).toBe(-150_000);
    expect(price(-20)).toBe(0);
  });

  it("leaves amounts alone that were written at their real size", () => {
    expect(
      eventCashMultiplier(labSelling(17_000), content, {
        cashScaling: "fixed",
        options: [],
      }),
    ).toBe(1);
  });
});
