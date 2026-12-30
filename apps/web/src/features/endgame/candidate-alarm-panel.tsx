import type { ReactElement } from "react";

import { formatValuation } from "@neolab/sim/public";

import type { GameView } from "../../runtime/index.ts";

type CandidateArtifact = NonNullable<
  GameView["models"]["candidateCustody"]
>["artifacts"][number];

/**
 * An open alarm bars the final order, so the crisis board itself has to offer the
 * way out: clear the alarm in one step, or retire a candidate that never can be. A lab
 * too weak to review the alarm may launch with it open, and has to be told what that
 * costs.
 */
export function CandidateAlarmPanel({
  artifact,
  retirementAvailable,
  onClear,
  onRetire,
}: {
  readonly artifact: CandidateArtifact;
  readonly retirementAvailable: boolean;
  readonly onClear: () => void;
  readonly onRetire: () => void;
}): ReactElement | null {
  const review = artifact.incidentReview;
  if (review === undefined) return null;
  const reviewable = review.closedBy === "review";
  const blockers = reviewable ? review.blockersAfterIsolation : [];
  const launchable = blockers.length > 0;
  const cost = [
    formatValuation(review.cashCostMillions),
    `${String(review.auraCost)} Aura`,
  ].join(" · ");
  return (
    <section
      className={`crisis-alarm-panel${reviewable ? "" : " unreviewable"}`}
      aria-labelledby="crisis-alarm-title"
    >
      <div>
        <p className="eyebrow">
          {launchable
            ? "OPEN ALARM // THE LAB CANNOT REVIEW IT YET"
            : reviewable
              ? "OPEN ALARM // LAUNCH ORDER BLOCKED"
              : "CONTAINMENT BREACH // LAUNCH RULED OUT"}
        </p>
        <h3 id="crisis-alarm-title">
          {launchable
            ? `${artifact.displayName} has an alarm the lab is too weak to review.`
            : reviewable
              ? `${artifact.displayName} cannot launch with an alarm open.`
              : `${artifact.displayName} can never be launched now.`}
        </h3>
        <p>
          {reviewable
            ? `A containment review closes the alarm${review.isolationRequired ? ", and needs the candidate cut to Access 0 first" : ""}.${review.routeAccessAfterReview === undefined ? "" : ` The route then resumes at ${review.routeAccessAfterReview}.`} It does not make the candidate any safer.`
            : "It broke containment, and no review can undo that. The launch order will not open for this candidate. Retiring it is the way out."}
        </p>
        {reviewable && review.foughtShutdown === true ? (
          <p>
            You only need this if you still want to launch it. A review does not make the
            next order to shut it down any easier.
          </p>
        ) : null}
        {launchable ? (
          <p>
            You may strengthen the lab and review it, retire the model, or launch with the
            alarm open. That last choice makes losing control much more likely.
          </p>
        ) : null}
        {blockers.length === 0 ? null : (
          <ul>
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="crisis-alarm-actions">
        {reviewable ? (
          <button
            className="clear-alarm-command"
            type="button"
            disabled={launchable}
            onClick={onClear}
          >
            <strong>
              {review.isolationRequired
                ? "Isolate and review the alarm"
                : "Review the alarm"}
            </strong>
            <small>{cost}</small>
          </button>
        ) : null}
        {!reviewable || launchable ? (
          <button
            className="danger"
            type="button"
            disabled={!retirementAvailable}
            onClick={onRetire}
          >
            Retire the candidate
          </button>
        ) : null}
      </div>
    </section>
  );
}
