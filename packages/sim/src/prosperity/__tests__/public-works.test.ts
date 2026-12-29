import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import { validateCommand } from "../../commands/validate.ts";
import type { StartPublicWorksCommand } from "../../commands/types.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { awardProsperityReadinessMilestones } from "../../engine/score.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { CommandId } from "../../model/ids.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { cashMillions, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectProsperityView } from "../../selectors/prosperity-view.ts";
import { calculateScoreView } from "../../selectors/score-view.ts";
import { deriveProsperityProgrammes, PROSPERITY_PROGRAMME_IDS } from "../prosperity.ts";
import {
  PUBLIC_WORKS_WEEKS,
  publicWorksProgress,
  publicWorksSteps,
  quotePublicWorks,
  readinessThatFits,
} from "../public-works.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const MEDICINE = "medicine-biological-discovery";

function richLab(cash = 1_000_000): DeepMutable<GameState> {
  const state = structuredClone(
    createNewGame(
      {
        seed: seed128("cafebabecafebabecafebabecafebabe"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.thomas-hassabi"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      content,
    ),
  ) as DeepMutable<GameState>;
  state.run.phase = "frontier";
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("player lab missing");
  lab.finance.cash = cashMillions(cash);
  return state;
}

function pay(state: Readonly<GameState>): StartPublicWorksCommand {
  return {
    kind: "start-public-works",
    meta: {
      commandId: `test:pay:${String(state.run.tick)}` as CommandId,
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
    labId: state.run.playerLabId,
    programmeId: MEDICINE,
  };
}

function later(state: Readonly<GameState>, weeks: number): DeepMutable<GameState> {
  const copy = structuredClone(state) as DeepMutable<GameState>;
  copy.run.tick = tick(state.run.tick + weeks);
  copy.run.calendar = calendarFromTick(copy.run.tick);
  return copy;
}

const readiness = (state: Readonly<GameState>) =>
  deriveProsperityProgrammes(state, content).find((entry) => entry.id === MEDICINE)
    ?.readiness ?? 0;

describe("public programmes", () => {
  it("takes the money now and adds the readiness half a year later", () => {
    const state = richLab();
    const before = readiness(state);
    const paid = applyCommand(state, content, pay(state)).state;
    const lab = paid.labs[paid.run.playerLabId];
    expect(lab?.finance.cash).toBe(975_000);
    expect(readiness(paid)).toBe(before);
    expect(readiness(later(paid, PUBLIC_WORKS_WEEKS - 1))).toBe(before);
    expect(readiness(later(paid, PUBLIC_WORKS_WEEKS))).toBeCloseTo(before + 4);
  });

  it("runs one step at a time and stops after three", () => {
    let state: Readonly<GameState> = richLab();
    const prices: number[] = [];
    for (let step = 0; step < 3; step += 1) {
      prices.push(quotePublicWorks(state, MEDICINE).step?.costMillions ?? 0);
      const paid = applyCommand(state, content, pay(state)).state;
      expect(validateCommand(paid, content, pay(paid)).ok).toBe(false);
      state = later(paid, PUBLIC_WORKS_WEEKS);
    }
    expect(prices).toEqual([25_000, 100_000, 400_000]);
    expect(publicWorksProgress(state, MEDICINE).map((step) => step.status)).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect(quotePublicWorks(state, MEDICINE).blocker).toMatch(/All three/);
  });

  it("refuses what the lab can't pay for, and an AGI that is already going out", () => {
    const poor = richLab(24_999);
    expect(validateCommand(poor, content, pay(poor)).ok).toBe(false);
    expect(projectProsperityView(poor, content).publicWorksOpen).toBe(false);
    const early = richLab();
    early.run.phase = "foundation";
    expect(validateCommand(early, content, pay(early)).ok).toBe(false);
    expect(projectProsperityView(early, content).publicWorksOpen).toBe(false);
    const deploying = richLab();
    deploying.endgame = {
      stage: "rollout",
    } as unknown as DeepMutable<GameState>["endgame"];
    expect(quotePublicWorks(deploying, MEDICINE).blocker).toMatch(
      /already being deployed/,
    );
  });

  it("does not take money for readiness that a programme has no room for", () => {
    const state = richLab();
    expect(quotePublicWorks(state, MEDICINE, 99).blocker).toBeUndefined();
    expect(quotePublicWorks(state, MEDICINE, 100).blocker).toMatch(/as ready as it can/);
  });

  it("counts room in the whole numbers that the player sees", () => {
    const [first] = publicWorksSteps(MEDICINE);
    if (first === undefined) throw new Error("steps missing");
    expect(readinessThatFits(first, 60)).toBe(4);
    expect(readinessThatFits(first, 98.2)).toBe(2);
    expect(readinessThatFits(first, 99.6)).toBe(0);
    expect(quotePublicWorks(richLab(), MEDICINE, 98.2).blocker).toBeUndefined();
    expect(quotePublicWorks(richLab(), MEDICINE, 99.6).blocker).toBe(
      "This programme is as ready as it can be",
    );
  });

  it("scores each finished step once, under its own name", () => {
    const state = richLab();
    const paid = later(
      applyCommand(state, content, pay(state)).state,
      PUBLIC_WORKS_WEEKS,
    );
    const tx = createTransaction(paid);
    awardProsperityReadinessMilestones(tx, content);
    awardProsperityReadinessMilestones(tx, content);
    const entries = calculateScoreView(
      tx.commit({ description: "points" }).state,
      content,
    ).entries.filter((entry) => entry.key.startsWith("prosperity/public-works/"));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      amount: 250,
      explanation: "Finished a public programme: Pilot clinics",
    });
  });

  it("has a name and a line for every step", () => {
    for (const programmeId of PROSPERITY_PROGRAMME_IDS) {
      expect(publicWorksSteps(programmeId)).toHaveLength(3);
    }
  });
});
