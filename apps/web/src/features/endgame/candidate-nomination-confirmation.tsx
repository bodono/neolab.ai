import type { ReactElement } from "react";

import { formatGameWeekInText } from "@neolab/sim/public";

import { formatCapabilityScore } from "../models/capability-format.ts";

import type { GameView } from "../../runtime/index.ts";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
export type CandidatePrior = GameView["models"]["candidateCustody"]["artifacts"][number];

export type LineageFinding = NonNullable<CandidatePrior["lineageFinding"]>;

export function lineageFindingTitle(finding: LineageFinding): string {
  return finding.genuine
    ? "Proven genuine superintelligence"
    : "Proven not to be superintelligence";
}

/** One launch answers for every variant, because they share one lineage. */
export function lineageFindingDetail(finding: LineageFinding): string {
  return finding.genuine
    ? `${finding.modelDisplayName} ended as The Caretaker, and only the real thing can. Every model in its lineage is genuine too. Whether this one is safe to launch is a separate question.`
    : `${finding.modelDisplayName} was a False Dawn. Every model in its lineage shares that result, so none of them can be nominated.`;
}

/** The estimate as a range. Older views only carry the starting chance. */
export function genuineChanceLabel(
  artifact: Pick<CandidatePrior, "firstCrossingPriorPercent" | "genuineChance">,
): string {
  return (
    artifact.genuineChance?.label ?? `${String(artifact.firstCrossingPriorPercent)}%`
  );
}

export function CandidatePriorNotice({
  artifact,
}: {
  readonly artifact: CandidatePrior;
}): ReactElement {
  if (artifact.lineageFinding !== undefined) {
    return (
      <aside
        className="manual-command-target candidate-prior-notice"
        aria-label="Candidate lineage finding"
      >
        <span>SETTLED BY AN EARLIER LAUNCH</span>
        <strong>{lineageFindingTitle(artifact.lineageFinding)}</strong>
        <small>{lineageFindingDetail(artifact.lineageFinding)}</small>
      </aside>
    );
  }
  return (
    <aside
      className="manual-command-target candidate-prior-notice"
      aria-label="Candidate lineage prior"
    >
      <span>CHANCE THIS IS REAL SUPERINTELLIGENCE</span>
      <strong>{genuineChanceLabel(artifact)}</strong>
      <small>
        {artifact.genuineChance?.teamReading === undefined
          ? ""
          : `${artifact.genuineChance.teamReading} `}
        Set when this lineage first qualified, at frontier capability{" "}
        {formatCapabilityScore(artifact.firstCrossingFrontierCapability)}.{" "}
        {(artifact.genuineChance?.proofCount ?? 0) === 0
          ? "It is a starting chance, not a finding. A model that only just qualifies starts low, and the closer it gets to 100, the better its chance. Every proof moves it, and a better evaluation team narrows it."
          : "Its proofs have moved it since. It is still a range, never a certainty."}{" "}
        {artifact.currentFrontierCapability === undefined
          ? "Later variants and higher capability do not change it."
          : `The model's present capability of ${formatCapabilityScore(artifact.currentFrontierCapability)} does not change it.`}
      </small>
    </aside>
  );
}

export function ConfirmationDecisionContext({
  endgame,
  currentTick,
  actionCost,
}: {
  readonly endgame?: ActiveEndgame;
  readonly currentTick?: number;
  readonly actionCost: string;
}): ReactElement {
  const clocks =
    endgame?.clocks
      .map((clock) => `${clock.label}: ${clock.estimateLabel}`)
      .join(" · ") ?? "";
  // A model on the list is not a crisis yet. Nominating it is what starts one.
  const inCrisis =
    endgame !== undefined && endgame.stageActions.kind !== "candidate-activation";
  return (
    <div className="manual-command-target endgame-decision-context" role="status">
      <span>WHAT IT COSTS</span>
      <strong>{actionCost}</strong>
      <small>
        {inCrisis
          ? `Crisis week ${String(endgame.weeksInCrisis)}. `
          : currentTick === undefined
            ? ""
            : `It is ${formatGameWeekInText(currentTick)}. `}
        The clock is stopped while you decide.
        {clocks.length === 0 ? "" : ` ${clocks}`}
      </small>
    </div>
  );
}

export function CandidateNominationConfirmationContent({
  accessLevel,
  artifact,
  currentTick,
  displayName,
  endgame,
  measuredFrontierCapability,
  inFlightTraining = [],
  cancelLabel = "Not yet",
  onCancel,
  onConfirm,
  trainedAtTick,
}: {
  readonly accessLevel: number;
  readonly artifact: CandidatePrior;
  readonly currentTick?: number;
  readonly displayName: string;
  readonly endgame?: ActiveEndgame;
  readonly measuredFrontierCapability?: number;
  readonly inFlightTraining?: readonly {
    readonly projectId: string;
    readonly displayName: string;
    readonly progressLabel: string;
    readonly status: string;
  }[];
  /** What stepping back leads to. With training under way it says so instead. */
  readonly cancelLabel?: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly trainedAtTick: number;
}): ReactElement {
  return (
    <>
      <p className="eyebrow">THE BIG DECISION // ONE MODEL</p>
      <h2 id="endgame-command-title">Nominate {displayName}?</h2>
      <p>
        You are saying, out loud, that this might be the one. It starts the Deployment
        Crisis: prove it, launch it, or call it off. Your other candidates stay locked
        away for now.
      </p>
      <div className="manual-command-target">
        <span>THE MODEL</span>
        <strong>{displayName}</strong>
        <small>
          Trained {formatGameWeekInText(trainedAtTick)} · Frontier capability{" "}
          {measuredFrontierCapability === undefined
            ? "unmeasured"
            : formatCapabilityScore(measuredFrontierCapability)}{" "}
          · Access {String(accessLevel)}/5
        </small>
      </div>
      <CandidatePriorNotice artifact={artifact} />
      {(artifact.concerns ?? []).length === 0 ? null : (
        <aside className="manual-command-warnings" aria-label="Before you nominate it">
          <strong>BEFORE YOU NOMINATE IT</strong>
          <ul>
            {artifact.concerns.map((concern) => (
              <li key={concern}>{concern}</li>
            ))}
          </ul>
        </aside>
      )}
      {inFlightTraining.length === 0 ? null : (
        <aside
          className="manual-command-warnings candidate-training-commitment"
          role="alert"
        >
          <strong>TRAINING STILL UNDER WAY</strong>
          <p>
            Nominating commits the lab to this one model. No new model can be trained
            until the Deployment Crisis is over, and this work is lost with no refund:
          </p>
          <ul>
            {inFlightTraining.map((project) => (
              <li key={project.projectId}>
                {project.displayName} · {project.status} · {project.progressLabel}
              </li>
            ))}
          </ul>
        </aside>
      )}
      <ConfirmationDecisionContext
        actionCost={
          inFlightTraining.length === 0
            ? "No new model can be trained until the Deployment Crisis is over · nominating is free"
            : "Abandons all ordinary training now · spent cash and elapsed work are lost"
        }
        {...(endgame === undefined ? {} : { endgame })}
        {...(currentTick === undefined ? {} : { currentTick })}
      />
      <footer>
        <button type="button" className="secondary" onClick={onCancel}>
          {inFlightTraining.length === 0 ? cancelLabel : "Return and finish training"}
        </button>
        <button type="button" className="nomination-order" onClick={onConfirm}>
          {inFlightTraining.length === 0
            ? `Nominate ${displayName}`
            : "Abandon training and nominate"}
        </button>
      </footer>
    </>
  );
}
