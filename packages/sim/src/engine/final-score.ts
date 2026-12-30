import type { ContentId, ScoreRulesDefinition } from "@neolab/content-schema";

import { endingClassForId } from "../endgame/ending-class.ts";
import {
  canonicalEndingConsequenceForId,
  isCanonicalEndingId,
} from "../endgame/ending-consequence.ts";
import type { FinalScoreRecord, ScoreCategoryId } from "../model/state.ts";

/**
 * What an ending does to the score. Victories and the pause go by their class;
 * a loss goes by what became of people, because a lab that runs out of money
 * and a lab that ends the world have not lost equally.
 */
export type EndingScoreGroup =
  keyof ScoreRulesDefinition["victoryClassMultiplier"] | "extinction";

/** From the best ending to the worst. */
export const ENDING_SCORE_GROUPS: readonly EndingScoreGroup[] = [
  "full",
  "qualified",
  "survival",
  "loss",
  "loss-of-control",
  "extinction",
];

export function endingScoreGroup(endingId: ContentId): EndingScoreGroup {
  const consequence = canonicalEndingConsequenceForId(endingId);
  if (consequence === "extinction") return "extinction";
  if (consequence === "catastrophic-control-loss") return "loss-of-control";
  return endingClassForId(endingId);
}

export type ScoreMaths = Pick<
  FinalScoreRecord,
  "rawScore" | "adjustedScore" | "difficultyMultiplier" | "victoryClassMultiplier"
>;

/**
 * The final sum: every point and penalty, times the difficulty, times the ending.
 * A sum below zero is not multiplied, or a worse ending would make it better.
 * Extinction has no multiplier: its price is a penalty that no lab can earn back.
 */
export function finalScoreMaths(
  categoryTotals: Readonly<Record<ScoreCategoryId, number>>,
  difficultyId: ContentId,
  endingId: ContentId,
  rules: ScoreRulesDefinition,
): ScoreMaths {
  const difficultyKey = difficultyId.replace(/^base:difficulty\./, "");
  const difficultyMultiplier = rules.difficultyMultiplier[difficultyKey];
  if (difficultyMultiplier === undefined) {
    throw new Error(`No score multiplier for difficulty ${difficultyId}`);
  }
  const group = endingScoreGroup(endingId);
  const victoryClassMultiplier =
    group === "extinction" ? 1 : rules.victoryClassMultiplier[group];
  const rawScore = Math.floor(
    Object.values(categoryTotals).reduce((sum, value) => sum + value, 0),
  );
  return {
    rawScore,
    adjustedScore:
      rawScore < 0
        ? rawScore
        : Math.floor(rawScore * difficultyMultiplier * victoryClassMultiplier),
    difficultyMultiplier,
    victoryClassMultiplier,
  };
}

/**
 * A game that finished under older rules, scored by today's, so that every score on
 * this computer can be compared. Only the ending is counted again; what the lab
 * earned stands. Undefined for a difficulty or an ending that no longer exists.
 */
export function scoreFinishedGameByTodaysRules(
  categoryTotals: Readonly<Record<ScoreCategoryId, number>>,
  difficultyId: ContentId,
  endingId: ContentId,
  rules: ScoreRulesDefinition,
):
  | (ScoreMaths & { readonly categoryTotals: Readonly<Record<ScoreCategoryId, number>> })
  | undefined {
  const endingPoints = rules.endingBasePoints[endingId];
  const difficultyKey = difficultyId.replace(/^base:difficulty\./, "");
  if (
    endingPoints === undefined ||
    rules.difficultyMultiplier[difficultyKey] === undefined ||
    !isCanonicalEndingId(endingId)
  ) {
    return undefined;
  }
  const totals = { ...categoryTotals, "score.endgame": endingPoints };
  return {
    ...finalScoreMaths(totals, difficultyId, endingId, rules),
    categoryTotals: totals,
  };
}
