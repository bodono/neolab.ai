import type { LabId } from "../model/ids.ts";
import type { GameState, ModelState } from "../model/state.ts";
import { modelWeightsExist } from "../models/surviving.ts";
import { compareCodePoints } from "../random/oracle.ts";

/** The rival's latest model whose weights still exist: what it trains, sells and runs. */
export function newestRivalModel(
  state: Readonly<GameState>,
  labId: LabId,
): Readonly<ModelState> | undefined {
  return state.labs[labId]?.models.modelIds
    .map((modelId) => state.models[modelId])
    .filter(modelWeightsExist)
    .sort(
      (left, right) =>
        right.generationIndex - left.generationIndex ||
        compareCodePoints(left.id, right.id),
    )[0];
}
