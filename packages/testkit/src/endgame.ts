import type { CompiledContent } from "@neolab/content-schema";
import type { GameState } from "@neolab/sim";
import { createEndgamePlaytestState } from "@neolab/sim/debug";

/**
 * The week two of the player's own models have qualified and neither is nominated.
 * Page tests may not import the developer scenarios themselves.
 */
export function stateWithTwoCandidates(content: CompiledContent): GameState {
  return createEndgamePlaytestState(content, "endgame-multi-latent");
}
