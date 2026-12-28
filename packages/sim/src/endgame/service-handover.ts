import { resolveCommercialModelId } from "../market/market.ts";
import type { ModelId } from "../model/ids.ts";
import type { GameState, ModelState } from "../model/state.ts";
import { newestUsableModel } from "../models/surviving.ts";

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

/**
 * Who serves customers once a model on sale is isolated: the newest older model they
 * may use, as when a model is retired. Undefined for a model nobody is buying.
 */
export function isolationHandover(
  state: Readonly<GameState>,
  modelId: ModelId,
): { readonly product?: Readonly<ModelState>; readonly text: string } | undefined {
  const model = state.models[modelId];
  if (
    model === undefined ||
    model.deployment.irreversible ||
    resolveCommercialModelId(state, model.ownerLabId) !== modelId
  ) {
    return undefined;
  }
  const { product } = serviceHandover(state, modelId);
  return product === undefined
    ? { text: "Sales stop until the lab launches another model." }
    : { product, text: `${product.displayName} goes back on sale in its place.` };
}

/** Whether the model was ever made ready for customers. */
function hasBeenPrepared(model: Readonly<ModelState> | undefined): boolean {
  return Object.values(model?.deployment.productisationRuns ?? {}).some(
    (runs) => runs > 0,
  );
}

/** Whether customers may use the model under the access it already has. */
export function openToCustomers(model: Readonly<ModelState>): boolean {
  return (
    model.deployment.policy !== "internal-only" &&
    model.deployment.policy !== "weights-release"
  );
}
