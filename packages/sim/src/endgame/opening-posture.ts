import type { EventOptionDefinition } from "@neolab/content-schema";

import type { EventInstanceState, GameState } from "../model/state.ts";

/** Exact-artifact flag consumed when the first capability proof is committed. */
export const CANDIDATE_PROOF_OPENING_DURATION_FLAG =
  "endgame:candidate-proof-opening-duration-adjustment-weeks";

export const CANDIDATE_DECLARATION_OPTION_IDS = {
  notifyRegulators: "notify-regulators",
  quietReview: "quiet-review",
  rapidPush: "rapid-push",
} as const;

/** Weeks an outside panel adds to the first capability proof, on top of any other opening. */
export const CANDIDATE_PANEL_REVIEW_FLAG = "endgame:candidate-panel-review-weeks";

export const PANEL_REVIEW_WEEKS = 2;

/** The lab asked for an inspector at every launch, starting with its own. */
export const LAUNCH_INSPECTOR_FLAG = "endgame:launch-inspector-first";

/** The investor's clause, answered on the day the lab declares a candidate. */
export const AGI_CLAUSE_EVENT_ID = "base:event.endgame.agi-clause-panel";
export const AGI_CLAUSE_CONVENE_OPTION_ID = "convene-panel";

/** Whether the candidate that an event names still has its first proof ahead of it. */
export function firstProofStillToCome(
  state: Readonly<GameState>,
  instance: Pick<EventInstanceState, "tokens">,
): boolean {
  const { endgame } = state;
  const modelId = instance.tokens["MODEL_ID"];
  if (
    endgame.stage !== "confirmation" ||
    endgame.candidateModelId !== modelId ||
    endgame.capabilityProofHistory.some((proof) => proof.modelId === modelId)
  ) {
    return false;
  }
  return !endgame.crisisProjectIds.some((projectId) => {
    const payload = state.projects[projectId]?.payload;
    return payload?.kind === "crisis" && payload.projectType === "confirmation";
  });
}

/** What asking to be inspected first costs, which the option's listed effects can't say. */
export function launchInspectorOptionNotes(
  option: Readonly<EventOptionDefinition>,
): readonly string[] {
  return option.immediateEffects.some(
    (effect) => effect.kind === "set-flag" && effect.flag === LAUNCH_INSPECTOR_FLAG,
  )
    ? [
        `When you next nominate a model, its first proof takes ${String(PANEL_REVIEW_WEEKS)} weeks longer and has a fifth less measurement error`,
      ]
    : [];
}

/** What choosing the panel does to the first proof, which its listed effects can't say. */
export function agiClauseOptionNotes(
  state: Readonly<GameState>,
  instance: Pick<EventInstanceState, "definitionId" | "tokens">,
  optionId: string,
): readonly string[] {
  return instance.definitionId === AGI_CLAUSE_EVENT_ID &&
    optionId === AGI_CLAUSE_CONVENE_OPTION_ID &&
    firstProofStillToCome(state, instance)
    ? [
        `The first proof takes ${String(PANEL_REVIEW_WEEKS)} weeks longer and has a fifth less measurement error`,
      ]
    : [];
}
