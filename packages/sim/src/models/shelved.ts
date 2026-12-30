import type { ModelId } from "../model/ids.ts";
import type { GameState, ProjectState } from "../model/state.ts";
import { retiredAs } from "./surviving.ts";

function isLive(project: Readonly<ProjectState>): boolean {
  return (
    project.status === "queued" ||
    project.status === "active" ||
    project.status === "paused"
  );
}

/**
 * One of the player's models that has been replaced, in the lab and on sale, never came
 * close to being an AGI candidate, and has nothing being trained or launched from it.
 * Nobody outside uses it any more unless its weights are public, so it can't cause an
 * accident, and a warning about it asks for no answer. This is worked out afresh every
 * time, so the warning asks again once the model is used again.
 */
export function modelIsShelved(state: Readonly<GameState>, modelId: ModelId): boolean {
  const model = state.models[modelId];
  if (model === undefined || model.ownerLabId !== state.run.playerLabId) return false;
  // A model the lab shut down can do nothing any more, unless the public has a copy.
  if (retiredAs(model) !== undefined && !model.deployment.irreversible) return true;
  const models = state.labs[model.ownerLabId]?.models;
  if (
    models === undefined ||
    models.currentModelId === modelId ||
    models.commercialModelId === modelId ||
    // A finished run is tested before it becomes the current model.
    models.modelIds.at(-1) === modelId ||
    model.candidateArtifact !== undefined ||
    model.deployment.irreversible ||
    model.deployment.policy === "weights-release" ||
    model.deployment.plannedPolicy !== undefined
  ) {
    return false;
  }
  return !Object.values(state.projects).some(
    (project) =>
      isLive(project) &&
      ((project.payload.kind === "training" &&
        project.payload.parentModelId === modelId) ||
        (project.payload.kind === "productisation" &&
          project.payload.modelId === modelId)),
  );
}
