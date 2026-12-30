/**
 * The week the player's own model qualifies as a candidate. It is the biggest moment
 * of a run, so it gets a screen of its own instead of the ordinary evaluation pop-up.
 */
import type { DeepMutable } from "../engine/draft.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { LabId, ModelId } from "../model/ids.ts";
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

const ANNOUNCED_FLAG = "endgame:arrival-announced";

/**
 * A model that is back on the list because its containment review is over. Its great
 * day was announced already, and "it might be the one" is not the news about a model
 * that has just reached for a password.
 */
export function returnsFromReview(
  state: Pick<GameState, "models">,
  modelId: ModelId,
  week: number,
): boolean {
  const model = state.models[modelId];
  const reviewed = model?.candidateArtifact?.incidentHistory.at(-1)?.resolvedAt;
  return (
    model?.flags[ANNOUNCED_FLAG] === true &&
    reviewed !== undefined &&
    week - reviewed <= 1
  );
}

/** Arrival windows so far. One model can have several, as each shutdown reopens the list. */
const ARRIVALS_SHOWN_FLAG = "endgame:arrivals-shown";

function arrivalsShown(state: Pick<GameState, "models" | "labs">, labId: LabId): number {
  const shown = state.labs[labId]?.flags[ARRIVALS_SHOWN_FLAG];
  return typeof shown === "number"
    ? shown
    : Object.values(state.models).filter(
        ({ ownerLabId, flags }) => ownerLabId === labId && flags[ANNOUNCED_FLAG] === true,
      ).length;
}

/** How many arrival windows the player has read before this one, so that each has new words. */
export function earlierArrivals(
  state: Pick<GameState, "models" | "labs">,
  modelId: ModelId,
): number {
  const model = state.models[modelId];
  if (model === undefined) return 0;
  const shown = state.labs[model.ownerLabId]?.flags[ARRIVALS_SHOWN_FLAG];
  if (typeof shown === "number") return Math.max(0, shown - 1);
  // A save from before they were counted knows only which models had their day.
  return Object.values(state.models).filter(
    (other) =>
      other.ownerLabId === model.ownerLabId &&
      other.flags[ANNOUNCED_FLAG] === true &&
      (other.trainedAt < model.trainedAt ||
        (other.trainedAt === model.trainedAt && other.id < model.id)),
  ).length;
}

/** Announces the newest of the models that qualified this week. */
export function announceArrival(
  draft: DeepMutable<GameState>,
  modelIds: readonly ModelId[],
  week: Tick,
): void {
  const arrivals = modelIds.filter((modelId) => !returnsFromReview(draft, modelId, week));
  const shownBefore = arrivalsShown(draft, draft.run.playerLabId);
  for (const modelId of arrivals) {
    const model = draft.models[modelId];
    if (model !== undefined) model.flags[ANNOUNCED_FLAG] = true;
  }
  const newest = [...arrivals].sort(
    (left, right) =>
      (draft.models[right]?.trainedAt ?? 0) - (draft.models[left]?.trainedAt ?? 0),
  )[0];
  if (newest === undefined) return;
  const lab = draft.labs[draft.run.playerLabId];
  if (lab !== undefined) lab.flags[ARRIVALS_SHOWN_FLAG] = shownBefore + 1;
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
