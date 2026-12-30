import type { CompiledContent } from "@neolab/content-schema";

import type { SimulationTransaction } from "../engine/transaction.ts";
import { modelIsShelved } from "../models/shelved.ts";
import { retiredAs } from "../models/surviving.ts";
import {
  cancelOwnProject,
  quoteProjectCancellation,
} from "../projects/project-control.ts";

/**
 * The standing order on warnings spends nothing on a model that nobody uses any more.
 * An investigation it sent for, which was still waiting for its turn when the lab moved
 * on, is taken off the list, and the lab gets its money back. What the player ordered
 * by hand stays, unless the model has been shut down. Then there is nothing left to look
 * into or to repair, and an answer would only stop the clock.
 */
export function callOffWarningsNobodyNeeds(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const state = tx.read();
  for (const project of Object.values(state.projects)) {
    if (
      project.payload.kind !== "anomaly-investigation" ||
      (project.status !== "queued" &&
        project.status !== "active" &&
        project.status !== "paused") ||
      project.ownerLabId !== state.run.playerLabId
    ) {
      continue;
    }
    const anomaly = state.anomalies[project.payload.anomalyId];
    if (anomaly === undefined || !modelIsShelved(state, anomaly.modelId)) continue;
    const model = state.models[anomaly.modelId];
    const isGone = model !== undefined && retiredAs(model) !== undefined;
    const waitsByOrder = project.status === "queued" && anomaly.standingOrder === "sent";
    if (!isGone && !waitsByOrder) continue;
    const { blockers } = quoteProjectCancellation(
      tx.read(),
      project.ownerLabId,
      project.id,
    );
    if (blockers.length > 0) continue;
    cancelOwnProject(tx, content, project.ownerLabId, project.id);
    tx.update((draft) => {
      // It was not the player who stopped it, so the order may look again one day.
      const mutable = draft.anomalies[anomaly.id];
      if (mutable !== undefined) delete mutable.standingOrder;
    });
  }
}
