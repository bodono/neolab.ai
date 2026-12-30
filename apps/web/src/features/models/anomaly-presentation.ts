import type { GameView } from "@neolab/sim/public";

export type PresentableAnomaly = GameView["models"]["cards"][number]["anomalies"][number];

/**
 * Whether a warning waits for the player. One that is being worked on does not, nor
 * one that the standing order will look into, nor one about a model on the shelf.
 */
export function warningNeedsDecision(
  anomaly: Pick<PresentableAnomaly, "shelved" | "status" | "waitsForFunds">,
): boolean {
  return (
    !anomaly.shelved &&
    anomaly.waitsForFunds !== true &&
    (anomaly.status === "unresolved" ||
      anomaly.status === "inconclusive" ||
      anomaly.status === "confirmed")
  );
}

export function anomalyPresentationKey(anomaly: PresentableAnomaly): string {
  // observationCount changes when a later evaluation reproduces an existing
  // underlying case. Including it makes reopened evidence present again even
  // when the case returns to a status the player acknowledged previously.
  return `${anomaly.anomalyId}:${anomaly.status}:${String(anomaly.investigationAttempts)}:${String(anomaly.observationCount)}`;
}

export function selectAnomalyForPresentation<
  TModel extends { readonly anomalies: readonly PresentableAnomaly[] },
>({
  acknowledgedKeys,
  activeAnomalyId,
  anomalyDetectionPending,
  models,
}: {
  readonly acknowledgedKeys: ReadonlySet<string>;
  readonly activeAnomalyId: string | undefined;
  readonly anomalyDetectionPending: boolean;
  readonly models: readonly TModel[];
}): { readonly anomaly: PresentableAnomaly; readonly model: TModel } | undefined {
  const records = models
    .flatMap((model) => model.anomalies.map((anomaly) => ({ anomaly, model })))
    .sort(
      (left, right) =>
        right.anomaly.createdAtTick - left.anomaly.createdAtTick ||
        left.anomaly.anomalyId.localeCompare(right.anomaly.anomalyId),
    );
  const requested =
    activeAnomalyId === undefined
      ? undefined
      : records.find(({ anomaly }) => anomaly.anomalyId === activeAnomalyId);
  if (requested !== undefined) return requested;

  return records.find(({ anomaly }) => {
    if (acknowledgedKeys.has(anomalyPresentationKey(anomaly))) return false;
    if (anomaly.heldByCrisis) return false;
    // The player said "decide later", and later has not come.
    if (anomaly.asksAgainInWeeks !== undefined) return false;
    if (anomaly.waitsForFunds === true) return false;
    if (!anomaly.shelved) {
      if (anomaly.status === "unresolved") return true;
      if (anomalyDetectionPending && anomaly.status === "confirmed") return true;
    }
    // The player paid for this answer, so it is shown whatever became of the model.
    return (
      anomaly.followUpJustFinished &&
      (anomaly.status === "confirmed" ||
        anomaly.status === "inconclusive" ||
        anomaly.status === "resolved")
    );
  });
}
