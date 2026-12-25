import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { applyEffect } from "../../engine/effect-executor.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { reconcileFacilityModifierValues } from "../../facilities/facilities.ts";
import type { Effect, RatingKey } from "../../model/effects.ts";
import type { FacilityId, LabId, ModifierId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
  EVALUATION_RECORD_FADE_WEEKS,
  evaluationQualityRecordEffect,
  evaluationRecordAfter,
  fadedEvaluationRecord,
  PRACTICAL_CONTROL_BONUS_TARGET,
} from "../effective-safety.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const TEST_SOURCE = { kind: "system", id: "test:safety-ratings" } as const;

function freshGame(): DeepMutable<GameState> {
  return structuredClone(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.thomas-hassabi"),
        mandateId: contentId("base:mandate.build-it-right"),
      },
      content,
    ),
  ) as DeepMutable<GameState>;
}

function changeRating(ratingKey: RatingKey, amount: number): Effect {
  return {
    kind: "add-rating",
    subject: { type: "player-lab" },
    rating: ratingKey,
    amount,
  };
}

describe("effective practical control", () => {
  it("counts the standing bonus from the lab's control facilities", () => {
    const state = freshGame();
    const before = effectivePracticalControlStrength(state);

    for (const definitionId of [
      "base:facility.alignment-institute-1",
      "base:facility.secure-bunker-1",
    ] as const) {
      const bonus = content.facilities[definitionId]?.modifiers.find(
        (modifier) => modifier.target === PRACTICAL_CONTROL_BONUS_TARGET,
      );
      if (bonus === undefined) throw new Error(`${definitionId} lacks a control bonus`);
      const id = `modifier:test:${definitionId}` as ModifierId;
      state.modifiers[id] = {
        id,
        source: { kind: "facility", id: `facility:test:${definitionId}` },
        labId: state.run.playerLabId,
        target: bonus.target,
        operation: bonus.operation,
        value: bonus.value,
        startsAt: state.run.tick,
        tags: ["facility"],
      };
    }

    // The control review used to be a lab's only repeatable source; the
    // Alignment Institute and the Secure Bunker now stand in for it.
    expect(effectivePracticalControlStrength(state)).toBe(before + 45);
  });

  it("brings a save's existing facility bonuses up to the authored values", () => {
    const state = freshGame();
    const definitionId = contentId("base:facility.alignment-institute-1");
    const definition = content.facilities[definitionId];
    const lab = state.labs[state.run.playerLabId];
    const template = lab?.facilities.instances[0];
    if (definition === undefined || lab === undefined || template === undefined) {
      throw new Error("Facility fixture missing");
    }
    // An institute built before its practical-control bonus rose to +25.
    const facilityId = "facility:test:institute" as FacilityId;
    const modifierIds = definition.modifiers.map((authored, index) => {
      const id = `modifier:test:institute:${String(index)}` as ModifierId;
      state.modifiers[id] = {
        id,
        source: { kind: "facility", id: facilityId },
        labId: state.run.playerLabId,
        target: authored.target,
        operation: authored.operation,
        value: authored.target === PRACTICAL_CONTROL_BONUS_TARGET ? 15 : authored.value,
        startsAt: state.run.tick,
        tags: ["facility"],
      };
      return id;
    });
    lab.facilities.instances.push({
      ...template,
      id: facilityId,
      definitionId,
      modifierIds,
    });

    const tx = createTransaction(state);
    reconcileFacilityModifierValues(tx, content);
    const after = tx.commit({ description: "reconcile facility modifiers" }).state;
    const bonus = modifierIds
      .map((id) => after.modifiers[id])
      .find((modifier) => modifier?.target === PRACTICAL_CONTROL_BONUS_TARGET);
    expect(bonus?.value).toBe(25);
  });
});

describe("evaluation quality", () => {
  it("quotes a change to the lab's record as the change the player will see", () => {
    const state = freshGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    for (const [record, amount, expected] of [
      [10, 4, 4],
      [28, 4, 2],
      [30, 4, 0],
      [30, -4, -4],
      [3, -4, -3],
      // Saves from before the record stopped at 30.
      [60, 4, 0],
      [60, -4, -4],
    ] as const) {
      lab.safety.evalQuality = rating(record);
      expect(evaluationQualityRecordEffect(state, amount)).toBe(expected);
      const tx = createTransaction(state);
      applyEffect(tx, changeRating("evalQuality", amount), TEST_SOURCE);
      const after = tx.commit({ description: "evaluation record test" }).state;
      expect(
        effectiveEvaluationQuality(after) - effectiveEvaluationQuality(state),
      ).toBeCloseTo(expected, 5);
    }
  });

  it("fades the lab's record to its foundations, a point every ten weeks", () => {
    expect(fadedEvaluationRecord(27, 100)).toBe(26);
    for (let week = 101; week < 110; week += 1) {
      expect(fadedEvaluationRecord(27, week)).toBe(27);
    }
    expect(fadedEvaluationRecord(21, 110)).toBe(20);
    expect(fadedEvaluationRecord(20, 110)).toBe(20);
    expect(fadedEvaluationRecord(8, 110)).toBe(8);
    // An old save's surplus goes at once: it never counted.
    expect(fadedEvaluationRecord(83, 101)).toBe(30);
  });

  it("fades only the player's record as weeks pass", () => {
    const state = freshGame();
    const rivalId = Object.keys(state.labs).find((id) => id !== state.run.playerLabId);
    const player = state.labs[state.run.playerLabId];
    const rival = rivalId === undefined ? undefined : state.labs[rivalId as LabId];
    if (player === undefined || rival === undefined) throw new Error("lab missing");
    player.safety.evalQuality = rating(30);
    rival.safety.evalQuality = rating(60);
    let current: GameState = state;
    for (let week = 0; week < 2 * EVALUATION_RECORD_FADE_WEEKS; week += 1) {
      current = advanceOneTick(current, content).state;
    }
    expect(current.labs[player.id]?.safety.evalQuality).toBe(28);
    expect(current.labs[rival.id]?.safety.evalQuality).toBe(60);
  });

  it("lets a rival's record grow past what the player's can hold", () => {
    const state = freshGame();
    const rivalId = Object.keys(state.labs).find((id) => id !== state.run.playerLabId);
    const rival = rivalId === undefined ? undefined : state.labs[rivalId as LabId];
    const player = state.labs[state.run.playerLabId];
    if (rival === undefined || player === undefined) throw new Error("lab missing");
    rival.safety.evalQuality = rating(60);
    player.safety.evalQuality = rating(30);
    expect(evaluationRecordAfter(rival, 5)).toBe(65);
    expect(evaluationRecordAfter(rival, 50)).toBe(100);
    expect(evaluationRecordAfter(player, 5)).toBe(30);
  });
});

describe("alignment science", () => {
  it("moves practical control by half as much", () => {
    const state = freshGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    for (const [science, amount, expected] of [
      [8, 4, 2],
      [8, -2, -1],
      [1, -4, -0.5],
      [100, 4, 0],
    ] as const) {
      lab.safety.alignmentScience = rating(science);
      const tx = createTransaction(state);
      applyEffect(tx, changeRating("alignmentScience", amount), TEST_SOURCE);
      const after = tx.commit({ description: "alignment science test" }).state;
      expect(
        effectivePracticalControlStrength(after) -
          effectivePracticalControlStrength(state),
      ).toBeCloseTo(expected, 5);
      expect(after.labs[lab.id]?.safety.alignmentScience).toBe(
        Math.max(0, Math.min(100, science + amount)),
      );
    }
  });
});
