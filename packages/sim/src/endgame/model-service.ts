import type { CompiledContent } from "@neolab/content-schema";

import type { SimulationTransaction } from "../engine/transaction.ts";
import { resolveCommercialModelId } from "../market/market.ts";
import type { ModelId, ProjectId } from "../model/ids.ts";
import type { GameState, ModelState } from "../model/state.ts";
import { reconcileAutonomyModifiers } from "../models/autonomy.ts";
import { isModelIsolated, withdrawModelFromService } from "../models/serving.ts";
import { newestUsableModel, retiredAs } from "../models/surviving.ts";
import { cancelProject } from "../projects/project-framework.ts";

/** Where a lab stands once one of its models is destroyed or sealed. */
export interface ServiceHandover {
  /** True when the retired model was the lab's current one. */
  readonly wasCurrent: boolean;
  /** The model the lab goes back to; undefined when it has none left. */
  readonly replacement?: Readonly<ModelState>;
  /** The older model customers go back to, when the product changes. */
  readonly product?: Readonly<ModelState>;
  /** True when customers were using the retired model and have nowhere to go. */
  readonly salesStop: boolean;
}

/** Read before the model leaves service, while the lab still names its product. */
export function serviceHandover(
  state: Readonly<GameState>,
  modelId: ModelId,
): ServiceHandover {
  const labId = state.run.playerLabId;
  const wasCurrent = state.labs[labId]?.models.currentModelId === modelId;
  const replacement = newestUsableModel(state, labId, modelId);
  const soldModelId = resolveCommercialModelId(state, labId);
  // Isolation, or an attempt that could not be verified, may already have taken
  // a launched model off sale. Its customers still go back to an older one.
  const wasProduct =
    soldModelId === modelId ||
    (soldModelId === undefined && hasBeenPrepared(state.models[modelId]));
  const product = wasProduct
    ? newestUsableModel(state, labId, modelId, openToCustomers)
    : // With no product recorded, the market sells whatever model is current.
      soldModelId === undefined &&
        wasCurrent &&
        replacement !== undefined &&
        openToCustomers(replacement)
      ? replacement
      : undefined;
  return {
    wasCurrent,
    ...(replacement === undefined ? {} : { replacement }),
    ...(product === undefined ? {} : { product }),
    // Releasing a model's weights had already ended its sales.
    salesStop:
      soldModelId === modelId &&
      product === undefined &&
      state.models[modelId]?.deployment.irreversible !== true,
  };
}

/** For a model nobody was using: only its waiting runs need somewhere to go. */
function replacementOnly(replacement: Readonly<ModelState> | undefined): ServiceHandover {
  return {
    wasCurrent: false,
    ...(replacement === undefined ? {} : { replacement }),
    salesStop: false,
  };
}

/** Whether the model was ever made ready for customers. */
function hasBeenPrepared(model: Readonly<ModelState> | undefined): boolean {
  return Object.values(model?.deployment.productisationRuns ?? {}).some(
    (runs) => runs > 0,
  );
}

/** Whether customers may use the model under the access it already has. */
function openToCustomers(model: Readonly<ModelState>): boolean {
  return (
    model.deployment.policy !== "internal-only" &&
    model.deployment.policy !== "weights-release"
  );
}

/** Shown before a model is sealed, whichever way it is sealed. */
export const SEALED_MODEL_WARNING =
  "The sealed model can no longer be used, tested or trained from.";

const WEIGHTS_ALREADY_RELEASED =
  "These weights have already been released outside the lab.";

/** Copies outside the lab cannot be put in its archive. */
export function sealedArchiveBlocker(model: Readonly<ModelState>): string | undefined {
  return model.deployment.irreversible
    ? `${WEIGHTS_ALREADY_RELEASED} External copies cannot be sealed in an archive.`
    : undefined;
}

/**
 * A durable Long Pause requires the lab to place every executable copy under
 * verified custody. Once weights have been irreversibly released, claiming that
 * would be false: copies outside the lab still exist.
 */
export function longPauseBlocker(model: Readonly<ModelState>): string | undefined {
  return model.deployment.irreversible
    ? `${WEIGHTS_ALREADY_RELEASED} External copies cannot be sealed into a verified Long Pause archive.`
    : undefined;
}

/** What retiring a model cannot undo once its weights have been released. */
export function releasedWeightsWarnings(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
): readonly string[] {
  if (!model.deployment.irreversible) return [];
  const recovery = state.endgameHistory.recoveryObligation;
  const recovering =
    recovery === undefined ? undefined : state.models[recovery.retiredModelId];
  // A recovery already under way keeps its own Long Pause, or its chosen path.
  const longPauseLost =
    recovery?.postRetirementChoice === undefined &&
    recovering?.deployment.irreversible !== false;
  return [
    "Only the lab's own copies are destroyed. The released weights stay public and can still cause incidents.",
    ...(longPauseLost
      ? ["The lab cannot seek a Long Pause for this model afterwards."]
      : []),
  ];
}

/**
 * Work that needs a model the lab can still use: its tests and releases, and any
 * run waiting to start from it. A run already under way has its own weights.
 */
function workNeedingModel(
  state: Readonly<GameState>,
  modelId: ModelId,
): { readonly testsAndReleases: ProjectId[]; readonly waitingRuns: ProjectId[] } {
  const testsAndReleases: ProjectId[] = [];
  const waitingRuns: ProjectId[] = [];
  for (const { id, status, payload } of Object.values(state.projects)) {
    if (status !== "queued" && status !== "active" && status !== "paused") continue;
    if (payload.kind === "productisation" || payload.kind === "evaluation") {
      if (payload.modelId === modelId) testsAndReleases.push(id);
    } else if (payload.kind === "training" && status === "queued") {
      if (payload.parentModelId === modelId) waitingRuns.push(id);
    }
  }
  return { testsAndReleases, waitingRuns };
}

/** What retiring this model will do to the lab and its customers. */
export function outOfServiceWarnings(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
): readonly string[] {
  const { wasCurrent, replacement, product, salesStop } = serviceHandover(
    state,
    model.id,
  );
  if (!wasCurrent) {
    if (product !== undefined) {
      return [`${product.displayName} goes back on sale in its place.`];
    }
    return salesStop ? ["Sales stop until the lab launches another model."] : [];
  }
  if (replacement === undefined) {
    return [
      "The lab will have no model until it trains another, and its valuation will fall.",
    ];
  }
  // A lab can go back to a stronger model: a finished run always takes over,
  // even when it is weaker than the one before.
  const falls =
    (replacement.measuredCapability?.frontierCapability ?? 0) <
    (model.measuredCapability?.frontierCapability ?? 0);
  const sales =
    product === undefined
      ? salesStop
        ? ", and sales stop until it launches a model"
        : ""
      : product.id === replacement.id
        ? ", which goes back on sale"
        : `, and ${product.displayName} goes back on sale`;
  return [
    `The lab goes back to ${replacement.displayName}${sales}. The lab's valuation ${
      falls ? "falls to match" : "will follow that model"
    }.`,
  ];
}

/**
 * A destroyed or sealed model cannot serve, be tested or seed training. The lab
 * goes back to its newest usable model, or to none, exactly as a rival does when
 * its own candidate is destroyed. A training run already under way has its own
 * weights and continues; one still waiting in the queue starts from the
 * replacement.
 */
export function takeModelOutOfService(
  tx: SimulationTransaction,
  modelId: ModelId,
  { wasCurrent, replacement, product, salesStop }: ServiceHandover,
): void {
  const state = tx.read();
  const labId = state.run.playerLabId;
  const model = state.models[modelId];
  if (model === undefined) throw new Error("Retired model disappeared");
  const { testsAndReleases, waitingRuns: waitingRunIds } = workNeedingModel(
    state,
    modelId,
  );
  for (const projectId of testsAndReleases) cancelProject(tx, projectId);
  tx.update((draft) => {
    const lab = draft.labs[labId];
    if (lab === undefined) throw new Error("Retirement lab disappeared");
    draft.presentationQueue = draft.presentationQueue.filter(
      (item) => !(item.kind === "autonomy-unlock" && item.modelId === modelId),
    );
    for (const projectId of waitingRunIds) {
      const payload = draft.projects[projectId]?.payload;
      if (payload?.kind !== "training") continue;
      if (replacement === undefined) delete payload.parentModelId;
      else payload.parentModelId = replacement.id;
    }
    if (lab.models.commercialModelId === modelId) delete lab.models.commercialModelId;
    // Recorded even when it is also the current model. The market would sell a
    // current model anyway, but only until the next one finishes training.
    if (product !== undefined) lab.models.commercialModelId = product.id;
    if (wasCurrent) {
      if (replacement === undefined) delete lab.models.currentModelId;
      else lab.models.currentModelId = replacement.id;
      // Unseen moves belong to the model that made them, not to the one before it.
      lab.autonomy.undetectedPressure = 0;
    }
    const waitingRuns = `The training ${
      waitingRunIds.length === 1 ? "run" : "runs"
    } waiting in the queue`;
    const consequences = [
      ...(!wasCurrent
        ? []
        : replacement === undefined
          ? ["The lab has no model in service until it trains another."]
          : [`The lab goes back to ${replacement.displayName}.`]),
      ...(product === undefined ? [] : [`${product.displayName} goes back on sale.`]),
      ...(salesStop ? ["Sales stop until the lab launches another model."] : []),
      ...(waitingRunIds.length === 0
        ? []
        : [
            replacement === undefined
              ? `${waitingRuns} will start a new lineage.`
              : `${waitingRuns} will start from ${replacement.displayName}.`,
          ]),
    ];
    const { irreversible } = model.deployment;
    if (consequences.length === 0 && !irreversible) return;
    const fate =
      retiredAs(model) === "sealed"
        ? `${model.displayName} is sealed in an archive.`
        : irreversible
          ? `The lab's copies of ${model.displayName} are gone, but its released weights stay public.`
          : `${model.displayName}'s weights are gone.`;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: [fate, ...consequences].join(" "),
      category: "narrative",
      source: { kind: "system", id: "endgame.retired-model-replaced" },
      relatedIds: [modelId, ...(replacement === undefined ? [] : [replacement.id])],
    });
  });
  reconcileAutonomyModifiers(tx, labId);
}

/**
 * Before retired models left service, a save could keep one as its current model
 * or its product, give it access, or leave work on it unfinished. Put such a lab
 * right in its next week.
 */
export function replaceRetiredModelsInService(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const internalOnly = content.deployment.policies["internal-only"];
  if (internalOnly === undefined) {
    throw new Error("Internal-only deployment policy is missing from content");
  }
  const labId = tx.read().run.playerLabId;
  const retiredIds = (tx.read().labs[labId]?.models.modelIds ?? []).filter((modelId) => {
    const model = tx.read().models[modelId];
    return model !== undefined && retiredAs(model) !== undefined;
  });
  if (retiredIds.length === 0) return;
  for (const modelId of retiredIds) {
    const state = tx.read();
    const model = state.models[modelId];
    const models = state.labs[labId]?.models;
    if (model === undefined || models === undefined) continue;
    const { testsAndReleases, waitingRuns } = workNeedingModel(state, modelId);
    const inUse =
      models.currentModelId === modelId || models.commercialModelId === modelId;
    if (
      !inUse &&
      isModelIsolated(model) &&
      model.deployment.plannedPolicy === undefined &&
      testsAndReleases.length === 0 &&
      waitingRuns.length === 0
    ) {
      continue;
    }
    // Tidying up after a model the lab had already moved on from must not touch
    // sales: the player may have stopped them since.
    const handover: ServiceHandover = inUse
      ? serviceHandover(state, modelId)
      : replacementOnly(newestUsableModel(state, labId, modelId));
    tx.update((draft) => {
      const mutable = draft.models[modelId];
      if (mutable === undefined) return;
      mutable.accessLevel = 0;
      withdrawModelFromService(mutable, internalOnly, draft.run.tick);
    });
    takeModelOutOfService(tx, modelId, handover);
  }
  // The Long Pause used to clear the product without recording another, so the
  // lab sold its current model only until the next one finished training.
  const { labs, models } = tx.read();
  const lab = labs[labId]?.models;
  const current =
    lab?.currentModelId === undefined ? undefined : models[lab.currentModelId];
  if (
    lab?.commercialModelId === undefined &&
    current !== undefined &&
    openToCustomers(current)
  ) {
    tx.update((draft) => {
      const mutable = draft.labs[labId];
      if (mutable !== undefined) mutable.models.commercialModelId = current.id;
    });
  }
}
