/**
 * The week the player's own model qualifies as a candidate. It is the biggest moment
 * of a run, so it gets a screen of its own instead of the ordinary evaluation pop-up.
 */
import type { DeepMutable } from "../engine/draft.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { ModelId } from "../model/ids.ts";
import type { Tick } from "../model/units.ts";
import type { GameState } from "../model/state.ts";

/** A model that left the list, or a crisis that has begun, makes the news stale. */
export function arrivalIsCurrent(
  { endgame }: Pick<GameState, "endgame">,
  modelId: ModelId,
): boolean {
  return (
    endgame.stage === "candidate-activation" && endgame.eligibleModelIds.includes(modelId)
  );
}

/** Announces the newest of the models that qualified this week. */
export function announceArrival(
  draft: DeepMutable<GameState>,
  modelIds: readonly ModelId[],
  week: Tick,
): void {
  const newest = [...modelIds].sort(
    (left, right) =>
      (draft.models[right]?.trainedAt ?? 0) - (draft.models[left]?.trainedAt ?? 0),
  )[0];
  if (newest === undefined) return;
  // The same week's evaluation pop-up would tell the same news in smaller words.
  draft.presentationQueue = draft.presentationQueue.filter(
    (item) =>
      item.kind !== "candidate-arrival" &&
      !(item.kind === "capability-tier" && modelIds.includes(item.modelId)),
  );
  draft.presentationQueue.push({
    key: `candidate-arrival:${newest}:${String(week)}`,
    kind: "candidate-arrival",
    attention: "modal",
    modelId: newest,
    createdAt: week,
  });
}

export function clearStaleArrivals(tx: SimulationTransaction): void {
  const state = tx.read();
  const stale = state.presentationQueue.filter(
    (item) => item.kind === "candidate-arrival" && !arrivalIsCurrent(state, item.modelId),
  );
  if (stale.length === 0) return;
  tx.update((draft) => {
    draft.presentationQueue = draft.presentationQueue.filter(
      (item) => !stale.some(({ key }) => key === item.key),
    );
  });
}
