import type { GameView } from "../../runtime/index.ts";

type StageActions = Extract<
  GameView["endgame"],
  { readonly active: true }
>["stageActions"];

/**
 * True when the nominated weights have failed a test and wait for the player. Any
 * other result moves the crisis on, so an earlier test of the same weights is enough.
 */
export function isDisputedClaim(actions: StageActions): boolean {
  return (
    actions.kind === "confirmation" &&
    !actions.committed &&
    actions.history.some((entry) => entry.currentArtifact)
  );
}
