import { contentId, type CompiledContent } from "@neolab/content-schema";
import { fraction, type GameState } from "@neolab/sim";
import { createEndgamePlaytestState } from "@neolab/sim/debug";

/** The week a rival's verification offer lands on the lab, and nobody has answered. */
export function stateUnderPressure(content: CompiledContent): GameState {
  const state = createEndgamePlaytestState(content, "endgame-disputed-proof");
  if (state.endgame.stage !== "confirmation") {
    throw new Error(`Expected a nominated candidate, not ${state.endgame.stage}`);
  }
  return {
    ...state,
    // The news that led here has been read.
    presentationQueue: [],
    endgame: {
      ...state.endgame,
      enteredAt: state.run.tick,
      stage: "pressure-collision",
      pressureEventId: contentId("base:endgame-collision.rival-verification-offer"),
      pressureCategory: "rival",
      resolved: false,
      pressureScores: { rival: 1, political: 0, financial: 0, institutional: 0 },
      selectionDraw: fraction(0),
    },
  };
}

/**
 * The week two of the player's own models have qualified and neither is nominated.
 * Page tests may not import the developer scenarios themselves.
 */
export function stateWithTwoCandidates(content: CompiledContent): GameState {
  return createEndgamePlaytestState(content, "endgame-multi-latent");
}
