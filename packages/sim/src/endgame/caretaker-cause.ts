import type { ModelId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";
import { PROSPERITY_PROGRAMMES } from "../prosperity/prosperity.ts";

/** Which of the launch page's hopes a safe, genuine model did not meet. */
export type CaretakerCause =
  | { readonly kind: "would-not-work-with-us" }
  | { readonly kind: "did-no-good"; readonly programmeName: string }
  | { readonly kind: "stayed-inside" };

/** Read from the closed crisis, so games saved before this was told can tell it too. */
export function caretakerCause(
  state: Readonly<GameState>,
  modelId: ModelId,
): CaretakerCause | undefined {
  const audit = state.endgameHistory.closedCrises?.findLast(
    (crisis) => crisis.candidateModelId === modelId && crisis.outcome === "the-caretaker",
  )?.rolloutAudit;
  if (audit === undefined) return undefined;
  const result = (gate: string): string | undefined =>
    audit.gateResolutions.findLast((resolution) => resolution.gate === gate)?.resultId;
  if (result("stewardship") === "stewardship-failed") {
    return { kind: "would-not-work-with-us" };
  }
  if (result("benefit") === "benefit-missed") {
    const { displayName } = PROSPERITY_PROGRAMMES[audit.prosperityProgrammeId];
    return { kind: "did-no-good", programmeName: displayName };
  }
  return result("benefit") === "benefit-demonstrated"
    ? { kind: "stayed-inside" }
    : undefined;
}
