import type { CompiledContent, EventDefinition } from "@neolab/content-schema";

import type { SimulationTransaction } from "../engine/transaction.ts";
import type { ResearcherId } from "../model/ids.ts";
import type { GameState } from "../model/state.ts";

/**
 * Every star researcher has one personal event. It waits until they have
 * settled in, happens at most once a game, and only while they work here.
 */
export const RESEARCHER_EVENT_MINIMUM_TENURE_WEEKS = 13;

/** The researcher a personal event belongs to, or undefined for any other event. */
export function eventResearcherId(
  definition: Pick<EventDefinition, "researcherId">,
): ResearcherId | undefined {
  // A researcher's runtime id is their content id.
  return definition.researcherId as unknown as ResearcherId | undefined;
}

export function isResearcherAtPlayerLab(
  state: Readonly<GameState>,
  researcherId: ResearcherId,
): boolean {
  const researcher = state.researchers[researcherId];
  return (
    researcher?.status === "employed" &&
    researcher.employerLabId === state.run.playerLabId
  );
}

/** Whether a personal event may open now. Always true for any other event. */
export function researcherEventEligible(
  state: Readonly<GameState>,
  definition: Pick<EventDefinition, "researcherId">,
): boolean {
  const researcherId = eventResearcherId(definition);
  if (researcherId === undefined) return true;
  const employedAt = state.researchers[researcherId]?.employedAt;
  return (
    isResearcherAtPlayerLab(state, researcherId) &&
    employedAt !== undefined &&
    state.run.tick - employedAt >= RESEARCHER_EVENT_MINIMUM_TENURE_WEEKS
  );
}

/** Close a personal event that is still open when its researcher leaves. */
export function invalidateResearcherEvents(
  tx: SimulationTransaction,
  content: CompiledContent,
  researcherId: ResearcherId,
): void {
  const reason = "The researcher left before you answered";
  for (const instance of Object.values(tx.read().eventInstances)) {
    if (instance.status !== "unresolved") continue;
    const definition = content.events.definitions[instance.definitionId];
    if (definition === undefined || eventResearcherId(definition) !== researcherId) {
      continue;
    }
    tx.update((draft) => {
      const mutable = draft.eventInstances[instance.id];
      if (mutable === undefined) return;
      mutable.status = "invalidated";
      mutable.invalidationReason = reason;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: `Event invalidated: ${instance.definitionId} (${reason}).`,
        category: "event-invalidated",
        source: { kind: "event", id: instance.id },
        relatedIds: [instance.id, instance.definitionId, researcherId],
      });
    });
    tx.emit({ kind: "decision-event-invalidated", instanceId: instance.id, reason });
  }
}
