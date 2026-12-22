import type { DeploymentPolicyDefinition } from "@neolab/content-schema";

import type { DeepMutable } from "../engine/draft.ts";
import type { ModelState } from "../model/state.ts";
import type { Tick } from "../model/units.ts";

/**
 * Take a model out of service at `now`. Hosted access can be switched off, but
 * weights that were already released stay public: their policy, exposure and
 * irreversible mark all stand, so the lab cannot relaunch them as exclusive.
 */
export function withdrawModelFromService(
  model: DeepMutable<ModelState>,
  internalOnly: DeploymentPolicyDefinition,
  now: Tick,
): void {
  delete model.deployment.plannedPolicy;
  if (model.deployment.irreversible) return;
  model.deployment.policy = "internal-only";
  model.deployment.exposure = internalOnly.exposure;
  model.deployment.irreversible = internalOnly.irreversible;
  model.deployment.changedAt = now;
}

/** At Access 0 with nothing served from the lab, released copies aside. */
export function isModelIsolated(model: Readonly<ModelState>): boolean {
  return (
    model.accessLevel === 0 &&
    (model.deployment.policy === "internal-only" || model.deployment.irreversible)
  );
}
