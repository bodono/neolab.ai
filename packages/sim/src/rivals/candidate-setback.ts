import type { SimulationTransaction } from "../engine/transaction.ts";
import type { LabId, ModelId } from "../model/ids.ts";
import type { GameState, PresentationItemState } from "../model/state.ts";
import type { Tick } from "../model/units.ts";

export type RivalCandidateSetbackOutcome = Extract<
  PresentationItemState,
  { readonly kind: "rival-candidate-setback" }
>["outcome"];

/** What the decision log calls each of these, before the lab and the model. */
const LOG_NAME: Readonly<Record<RivalCandidateSetbackOutcome, string>> = {
  "false-dawn": "rival-false-dawn:",
  "emergency-containment": "rival-candidate-contained:",
  "containment-incident": "rival-candidate-incident:",
  delayed: "rival-candidate-delayed:",
};

/** The setbacks that rivals had before this one, so that the window can find new words. */
export function earlierRivalSetbacks(
  state: Readonly<Pick<GameState, "decisionLog">>,
  setback: {
    readonly outcome: RivalCandidateSetbackOutcome;
    readonly labId: LabId;
    readonly modelId: ModelId;
    readonly createdAt: Tick;
  },
): { readonly sameKind: number; readonly inAll: number } {
  const told = state.decisionLog.flatMap(({ source, tick }) => {
    const id = source?.id ?? "";
    const outcome = (
      Object.keys(LOG_NAME) as readonly RivalCandidateSetbackOutcome[]
    ).find((name) => id.startsWith(LOG_NAME[name]));
    return outcome === undefined ? [] : [{ id, outcome, tick }];
  });
  const own = told.findIndex(
    ({ id, tick }) =>
      tick === setback.createdAt &&
      id.startsWith(`${LOG_NAME[setback.outcome]}${setback.labId}:${setback.modelId}`),
  );
  const before = own === -1 ? [] : told.slice(0, own);
  return {
    sameKind: before.filter(({ outcome }) => outcome === setback.outcome).length,
    inAll: before.length,
  };
}

export interface QueueRivalCandidateSetbackInput {
  readonly outcome: RivalCandidateSetbackOutcome;
  readonly labId: LabId;
  readonly modelId: ModelId;
  readonly countdownStartedAt: Tick;
}

/**
 * Persist a public rival-candidacy setback at the same atomic transition that
 * closes its countdown. The queue record contains only public identifiers and
 * timing; hidden resolution probabilities and draws never cross this boundary.
 */
export function queueRivalCandidateSetback(
  tx: SimulationTransaction,
  input: QueueRivalCandidateSetbackInput,
): void {
  const state = tx.read();
  const rival = state.world.rivals[input.labId];
  const lab = state.labs[input.labId];
  const model = state.models[input.modelId];
  if (
    rival === undefined ||
    lab?.control !== "rival" ||
    model?.ownerLabId !== input.labId
  ) {
    throw new Error(
      `Cannot present a rival candidate setback for ${input.labId}:${input.modelId}`,
    );
  }
  if (input.countdownStartedAt > state.run.tick) {
    throw new Error("Rival candidate setback cannot precede its countdown");
  }
  const key = [
    "rival-candidate-setback",
    input.outcome,
    input.labId,
    input.modelId,
    String(input.countdownStartedAt),
  ].join(":");
  if (state.presentationQueue.some((item) => item.key === key)) return;

  tx.update((draft) => {
    if (draft.presentationQueue.some((item) => item.key === key)) return;
    draft.presentationQueue.push({
      key,
      kind: "rival-candidate-setback",
      attention: "modal",
      outcome: input.outcome,
      labId: input.labId,
      modelId: input.modelId,
      createdAt: draft.run.tick,
      countdownStartedAt: input.countdownStartedAt,
    });
  });
}
