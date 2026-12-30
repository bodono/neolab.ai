import type { CompiledContent } from "@neolab/content-schema";

import type { SimulationTransaction } from "../engine/transaction.ts";
import { modelIsShelved } from "../models/shelved.ts";
import { retiredAs } from "../models/surviving.ts";
import { writeNote } from "../politics/notes.ts";
import {
  cancelOwnProject,
  moveQueuedProject,
  quoteProjectCancellation,
} from "../projects/project-control.ts";
import { queuedProjectsInOrder } from "../projects/project-framework.ts";
import { adviceAboutProject } from "../projects/queue-advice.ts";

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

/**
 * "Always investigate" pays at once, so the answer should not come a year later because
 * two buildings were ordered first. Work that the order has just sent for goes ahead of
 * whatever would keep it waiting for a month or more, and the lab says what that delays.
 * After that its place is the player's to change.
 */
export function putOrderedWarningsFirst(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const { run } = tx.read();
  const labId = run.playerLabId;
  const sent = queuedProjectsInOrder(tx.read(), labId).filter(
    ({ createdAt, payload }) =>
      payload.kind === "anomaly-investigation" &&
      run.tick - createdAt <= 1 &&
      tx.read().anomalies[payload.anomalyId]?.standingOrder === "sent",
  );
  // The last one moved ends up in front, so the oldest warning goes last.
  for (const project of [...sent].reverse()) {
    const advice = adviceAboutProject(tx.read(), content, labId, project.id);
    if (advice === undefined) continue;
    moveQueuedProject(tx, labId, project.id, "first");
    if (
      advice.delayed === undefined ||
      project.payload.kind !== "anomaly-investigation"
    ) {
      continue;
    }
    const modelId = tx.read().anomalies[project.payload.anomalyId]?.modelId;
    const name =
      (modelId === undefined ? undefined : tx.read().models[modelId]?.displayName) ??
      "a model";
    const { displayName, weeks } = advice.delayed;
    writeNote(
      tx,
      "warnings",
      `The warning about ${name} goes to the front of the queue. ${displayName} starts ${String(weeks)} week${weeks === 1 ? "" : "s"} later for it.`,
    );
  }
}
