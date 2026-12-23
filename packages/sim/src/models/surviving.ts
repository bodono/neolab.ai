import type {
  CandidateArtifactLifecycle,
  GameState,
  ModelState,
} from "../model/state.ts";
import type { LabId, ModelId } from "../model/ids.ts";

/** False once a model's weights are verifiably gone; its record stays for history. */
export function modelWeightsExist(
  model: Readonly<ModelState> | undefined,
): model is Readonly<ModelState> {
  return (
    model !== undefined && model.candidateArtifact?.lifecycle !== "verified-destroyed"
  );
}

/** Whether a model can be the parent of a new training run. */
export function canSeedTraining(model: Readonly<ModelState> | undefined): boolean {
  return (
    modelWeightsExist(model) &&
    model.flags["endgame:false-dawn-long-pause-archive"] !== true
  );
}

/**
 * Where a model stands in custody. An open incident hides that behind
 * "active-hazard", so a sealed archive with an alarm ringing is still sealed.
 */
function custodyLifecycle(
  model: Readonly<ModelState>,
): CandidateArtifactLifecycle | undefined {
  const artifact = model.candidateArtifact;
  return artifact?.lifecycle === "active-hazard"
    ? (artifact.activeIncident?.priorLifecycle ?? artifact.lifecycle)
    : artifact?.lifecycle;
}

const OUT_OF_SERVICE_LIFECYCLES: readonly CandidateArtifactLifecycle[] = [
  "verified-isolated-archive",
  "retirement-attempt",
  "escaped",
];

/** The model a lab goes back to when its current one is destroyed or sealed. */
export function newestUsableModel(
  state: Readonly<GameState>,
  labId: LabId,
  exceptModelId: ModelId,
  accept: (model: Readonly<ModelState>) => boolean = () => true,
): Readonly<ModelState> | undefined {
  return (state.labs[labId]?.models.modelIds ?? [])
    .map((modelId) => state.models[modelId])
    .filter((model): model is Readonly<ModelState> => {
      if (model === undefined || model.id === exceptModelId) return false;
      const custody = custodyLifecycle(model);
      return (
        canSeedTraining(model) &&
        (custody === undefined || !OUT_OF_SERVICE_LIFECYCLES.includes(custody)) &&
        accept(model)
      );
    })
    .sort(
      (left, right) =>
        right.trainedAt - left.trainedAt ||
        right.generationIndex - left.generationIndex ||
        (left.id < right.id ? 1 : -1),
    )[0];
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
