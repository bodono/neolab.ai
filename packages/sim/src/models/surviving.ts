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

/** The two ways a model leaves use for good. */
export type ModelRetirement = "destroyed" | "sealed";

/**
 * How a model left use for good; undefined while the lab can still run it. The
 * seal is read from the archive order, not the lifecycle: an open incident
 * changes the lifecycle, but an archive with an alarm ringing is still sealed.
 */
export function retiredAs(model: Readonly<ModelState>): ModelRetirement | undefined {
  if (!modelWeightsExist(model)) return "destroyed";
  const artifact = model.candidateArtifact;
  return artifact?.retirementVerification === "verified" &&
    artifact.archiveDisposition === "full-archive"
    ? "sealed"
    : undefined;
}

/** The lab destroyed its own copies, but had already released the weights. */
export function onlyPublicCopiesRemain(model: Readonly<ModelState>): boolean {
  return model.deployment.irreversible && !modelWeightsExist(model);
}

/** Whether a model can still serve, be tested, be given access or seed training. */
export function canBeUsed(
  model: Readonly<ModelState> | undefined,
): model is Readonly<ModelState> {
  return model !== undefined && retiredAs(model) === undefined;
}

/** Why a retired model cannot do something; undefined while it can be used. */
export function retiredModelRefusal(
  model: Readonly<ModelState> | undefined,
  consequence: string,
  subject = "The model",
): string | undefined {
  const how = model === undefined ? undefined : retiredAs(model);
  if (model === undefined || how === undefined) return undefined;
  if (how === "sealed") return `${subject} is in a sealed archive, so it ${consequence}`;
  return onlyPublicCopiesRemain(model)
    ? `${subject} was retired and the lab's copies were destroyed, so it ${consequence}`
    : `${subject}'s weights were destroyed, so it ${consequence}`;
}

/** Where a model stands in custody, even while an incident on it is open. */
function custodyLifecycle(
  model: Readonly<ModelState>,
): CandidateArtifactLifecycle | undefined {
  const artifact = model.candidateArtifact;
  return artifact?.lifecycle === "active-hazard"
    ? (artifact.activeIncident?.priorLifecycle ?? artifact.lifecycle)
    : artifact?.lifecycle;
}

const HELD_LIFECYCLES: readonly CandidateArtifactLifecycle[] = [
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
        canBeUsed(model) &&
        (custody === undefined || !HELD_LIFECYCLES.includes(custody)) &&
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
