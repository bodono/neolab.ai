import type { ReactElement } from "react";

import { formatGameWeekInText } from "@neolab/sim/public";

import { formatCapabilityScore } from "../models/capability-format.ts";

import type { GameView } from "../../runtime/index.ts";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
export type CandidatePrior = GameView["models"]["candidateCustody"]["artifacts"][number];

function capabilityLabel(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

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
        {capabilityLabel(artifact.firstCrossingFrontierCapability)}.{" "}
        {(artifact.genuineChance?.proofCount ?? 0) === 0
          ? "It is a starting chance, not a finding. Every proof moves it, and a better evaluation team narrows it."
          : "Its proofs have moved it since. It is still a range, never a certainty."}{" "}
        {artifact.currentFrontierCapability === undefined
          ? "Later variants and higher capability do not change it."
          : `The model's present capability of ${capabilityLabel(artifact.currentFrontierCapability)} does not change it.`}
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
  return (
    <div className="manual-command-target endgame-decision-context" role="status">
      <span>DECISION CONTEXT // CLOCKS AND COST</span>
      <strong>{actionCost}</strong>
      <small>
        {endgame === undefined
          ? `It is ${formatGameWeekInText(currentTick ?? 0)} · ordinary clocks are held while this order awaits you`
          : `Crisis week ${String(endgame.weeksInCrisis)} · clocks held while this order awaits you; they resume if you return${clocks.length === 0 ? " · no external clock estimate" : ` · ${clocks}`}`}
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
  cancelLabel = "Return to custody",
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
      <p className="eyebrow">FORMAL CANDIDACY // EXACT ARTIFACT</p>
      <h2 id="endgame-command-title">Nominate {displayName}?</h2>
      <p>
        This designates one specific weight artifact. Other qualifying models remain
        hazardous objects, but cannot be deployed for victory unless nominated later.
      </p>
      <div className="manual-command-target">
        <span>NOMINATION TARGET</span>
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
      {inFlightTraining.length === 0 ? null : (
        <aside
          className="manual-command-warnings candidate-training-commitment"
          role="alert"
        >
          <strong>TRAINING PROGRAMME STILL IN FLIGHT</strong>
          <p>
            Nominating commits the lab to these exact weights. No new model can be trained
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
            ? "Nominate exact artifact"
            : "Abandon training and nominate"}
        </button>
      </footer>
    </>
  );
}
