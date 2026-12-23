import type { GameState, ModelState } from "../model/state.ts";
import type { LabId } from "../model/ids.ts";

/** False once a model's weights are verifiably gone; its record stays for history. */
export function modelWeightsExist(
  model: Readonly<ModelState> | undefined,
): model is Readonly<ModelState> {
  return (
    model !== undefined && model.candidateArtifact?.lifecycle !== "verified-destroyed"
  );
}

/** A lab's best measured model that still exists; undefined before the first. */
export function bestMeasuredCapability(
  state: Readonly<GameState>,
  labId: LabId,
): number | undefined {
  const measured = (state.labs[labId]?.models.modelIds ?? []).flatMap((modelId) => {
    const model = state.models[modelId];
    const capability = model?.measuredCapability?.frontierCapability;
    return capability === undefined || !modelWeightsExist(model) ? [] : [capability];
  });
  return measured.length === 0 ? undefined : Math.max(...measured);
}
