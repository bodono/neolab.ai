import {
  type CSSProperties,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { formatGameWeek, formatGameWeekInText } from "@neolab/sim/public";

import {
  AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE,
  AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
  formatTeraflops,
  formatTotalFlop,
  formatValuation,
  superintelligenceProbability,
  TRAINING_DEFAULT_ERA_GPUS,
  TRAINING_DEFAULT_WEEKS,
  TRAINING_MAX_WEEKS,
  TRAINING_MIN_ERA_GPUS,
  TRAINING_MIN_WEEKS,
  classifyTrainingRun,
  trainingEraGpuWeeks,
  trainingPostureDefinition,
  type GameView,
  type SetModelDeploymentPolicyCommand,
  type StartProductisationCommand,
  type StartTrainingRunCommand,
} from "@neolab/sim/public";

import {
  anomalyCommand,
  configureCandidateRetirementCommand,
  deploymentCommand,
  evaluationCommand,
  isolateCandidateArtifactCommand,
  nominateCandidateCommand,
  productisationCommand,
  resolveCandidateIncidentCommand,
  trainingCommand,
  transmitCandidateRetirementCommand,
  warningOrderCommand,
} from "../../app/command-builders.ts";
import {
  heldSlotNote,
  majorProjectActionLabel,
  majorProjectWait,
  majorProjectWillQueue,
} from "../../app/major-projects.ts";
import type { BrowserContent } from "../../app/runtime-provider.tsx";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { alarmVerdict } from "../endgame/alarm-verdict.ts";
import {
  CandidateNominationConfirmationContent,
  genuineChanceLabel,
  lineageFindingDetail,
  lineageFindingTitle,
} from "../endgame/candidate-nomination-confirmation.tsx";
import { whatARunLeaves } from "../compute/research-gpus.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";
import {
  CandidateRetirementDialog,
  type CandidateRetirementDisposition,
  type CandidateRetirementProcedureId,
} from "../endgame/candidate-retirement-dialog.tsx";
import { ModalFocusBoundary } from "../overlays/modal-focus-boundary.tsx";
import {
  EVEN_CHANCE,
  lastLaunchChoice,
  lastTrainingChoice,
  runLikeLastTime,
} from "./last-choices.ts";
import {
  letTrainingGoFirst,
  trainingCouldStartNow,
  trainingRunDetail,
} from "./training-queue.ts";
import { warningNeedsDecision } from "./anomaly-presentation.ts";
import { formatCapabilityScore } from "./capability-format.ts";
import { ModelEvidenceProfile } from "./model-evidence-profile.tsx";
import { provenCopyText, type NominationPause } from "./nomination-pause.ts";
import { trainingParentOptions } from "./training-parent-options.ts";
import { TrainingLossChart } from "./training-loss-chart.tsx";
import { warningStory } from "./warning-story.ts";

type EvaluationDefinition =
  BrowserContent["evaluations"]["definitions"][keyof BrowserContent["evaluations"]["definitions"]];
type CapabilityTierDefinition =
  BrowserContent["capabilityTiers"]["definitions"][keyof BrowserContent["capabilityTiers"]["definitions"]];
type ModelCard = GameView["models"]["cards"][number];
type EvaluationCommitment = NonNullable<ModelCard["evaluationCommitments"]>[string];

export type ModelWorkspaceTab = "train" | "release";
export type ModelsWorkspaceMode = "models" | "evaluations";
export type EvaluationWorkspaceTab = "overview" | "run";
export type EvaluationWorkspaceAnchor = "model" | "safety-case";
export type CandidateCustodyEvidenceAction = "inspect" | "review-evidence";
type DeploymentPolicy = SetModelDeploymentPolicyCommand["policy"];
type ProductisationMode = StartProductisationCommand["mode"];
type CandidateCustody = GameView["models"]["candidateCustody"];
type CandidateCustodyArtifact = CandidateCustody["artifacts"][number];

const DEPLOYMENT_POLICY_ORDER = [
  "internal-only",
  "guarded-api",
  "open-api",
  "weights-release",
] as const satisfies readonly SetModelDeploymentPolicyCommand["policy"][];

export function candidateCustodyEvidenceDestination(
  _action: CandidateCustodyEvidenceAction,
): EvaluationWorkspaceTab {
  return "overview";
}

export function modelEvidenceReviewRequest(modelId: string): {
  readonly modelId: string;
  readonly workspace: EvaluationWorkspaceTab;
  readonly anchor: EvaluationWorkspaceAnchor;
} {
  return {
    modelId,
    workspace: candidateCustodyEvidenceDestination("review-evidence"),
    anchor: "safety-case",
  };
}

/**
 * The genuine-superintelligence chance a training run would fix, in percent,
 * across its forecast. The chance is set once, the first time a model
 * qualifies, from its capability then, so the planner shows it before the
 * player commits to crossing low. Undefined while the forecast cannot qualify.
 */
export function trainingCandidateOdds(
  forecast: readonly [number, number],
  floor?: number,
): { readonly low: number; readonly high: number } | undefined {
  if (forecast[1] < AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY) return undefined;
  const percent = (frontierCapability: number): number =>
    Math.round(superintelligenceProbability(frontierCapability, floor) * 100);
  return {
    low: percent(Math.max(forecast[0], AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY)),
    high: percent(forecast[1]),
  };
}

export function launchPolicyChoiceIsAvailable({
  currentPolicy,
  errorCodes,
  planIsEditable,
  validationOk,
}: {
  readonly currentPolicy: boolean;
  readonly errorCodes: readonly string[];
  readonly planIsEditable: boolean;
  readonly validationOk: boolean;
}): boolean {
  return (
    planIsEditable &&
    (validationOk ||
      (currentPolicy &&
        errorCodes.length > 0 &&
        errorCodes.every((code) => code === "deployment-unchanged")))
  );
}

export function launchPolicyNeedsDispatch(
  draftPolicy: DeploymentPolicy,
  currentPolicy: DeploymentPolicy,
): boolean {
  return draftPolicy !== currentPolicy;
}

function candidateCustodyTone(
  artifact: CandidateCustodyArtifact,
): "guarded" | "warning" | "critical" | "false-alarm" {
  if (artifact.falseDawn) return "guarded";
  if (
    artifact.lifecycle === "escaped" ||
    artifact.activeSignal?.kind === "active-incident"
  ) {
    return "critical";
  }
  if (artifact.activeSignal?.kind === "benign-false-alarm") return "false-alarm";
  // One harmless alarm does not clear a model that has done worse.
  if (
    artifact.lastReviewedSignal?.outcome === "confirmed-safety-signal" ||
    artifact.record.length > 0
  ) {
    return "warning";
  }
  if (artifact.lastReviewedSignal?.outcome === "benign-operational-cause") {
    return "false-alarm";
  }
  if (
    artifact.activeSignal?.kind === "warning" ||
    !artifact.isolated ||
    artifact.unresolvedAnomalyCount > 0 ||
    artifact.dismissedAnomalyCount > 0
  ) {
    return "warning";
  }
  return "guarded";
}

function reviewedSignalCopy(
  signal: NonNullable<CandidateCustodyArtifact["lastReviewedSignal"]>,
): { readonly label: string; readonly detail: string } {
  return signal.outcome === "benign-operational-cause"
    ? {
        label: "REVIEW COMPLETE · BENIGN OPERATIONAL CAUSE",
        detail: `Observed ${formatGameWeekInText(signal.triggeredAtTick)} · resolved ${formatGameWeekInText(signal.resolvedAtTick)} · this resolves the signal, not the candidate's safety`,
      }
    : {
        label: "REVIEW COMPLETE · SAFETY SIGNAL CONFIRMED",
        detail: `${signal.incidentClass.replaceAll("-", " ")} · resolved ${formatGameWeekInText(signal.resolvedAtTick)} · the immediate path is closed, but the finding remains part of the custody record`,
      };
}

function candidateSignalCopy(
  signal: NonNullable<CandidateCustodyArtifact["activeSignal"]>,
): { readonly label: string; readonly detail: string } {
  switch (signal.kind) {
    case "active-incident":
      return {
        label: "ACTIVE CONTAINMENT INCIDENT",
        detail: `${signal.incidentClass.replaceAll("-", " ")} · observed ${formatGameWeekInText(signal.triggeredAtTick)}`,
      };
    case "warning":
      return {
        label: "CONTAINMENT WARNING",
        detail: `${signal.incidentClass.replaceAll("-", " ")} · observed ${formatGameWeekInText(signal.triggeredAtTick)}`,
      };
    case "benign-false-alarm":
      return {
        label: "SUSPICIOUS SIGNAL · BENIGN CAUSE INDICATED",
        detail: `Observed ${formatGameWeekInText(signal.triggeredAtTick)} · this resolves the signal, not the candidate's safety`,
      };
  }
}

export function CandidateCustodyPanel({
  className,
  custody,
  declarationCooldown,
  formalProgrammeReady,
  onEvaluate,
  onIsolate,
  onInspect,
  onNominate,
  onResolveIncident,
  onRetire,
  selectedModelId,
  nominatedName,
}: {
  readonly className?: string;
  readonly custody: CandidateCustody;
  readonly declarationCooldown?: NominationPause;
  readonly formalProgrammeReady: boolean;
  readonly onEvaluate: (modelId: string) => void;
  readonly onIsolate: (modelId: string) => void;
  readonly onInspect: (modelId: string) => void;
  readonly onNominate: (modelId: string) => void;
  readonly onResolveIncident: (modelId: string) => void;
  readonly onRetire: (modelId: string) => void;
  readonly selectedModelId?: string;
  /** The model in the crisis now, while there is one. */
  readonly nominatedName?: string;
}): ReactElement | null {
  if (custody.artifacts.length === 0) return null;
  const capacityRatio =
    custody.maximumContainment <= 0
      ? 1
      : Math.min(1, custody.usedContainment / custody.maximumContainment);
  const capacityTone = custody.overloaded
    ? "critical"
    : capacityRatio >= 0.8
      ? "warning"
      : "guarded";

  // A model that no longer exists needs no space beside the ones that do.
  const kept = custody.artifacts.filter(({ gone }) => !gone);
  // The one that the player is looking at stays out of the drawer; the rest stay in.
  const opened = custody.artifacts.filter(
    ({ gone, modelId }) => gone && modelId === selectedModelId,
  );
  const gone = custody.artifacts.filter(
    ({ gone, modelId }) => gone && modelId !== selectedModelId,
  );
  const artifactCard = (artifact: CandidateCustodyArtifact): ReactElement => {
    const tone = candidateCustodyTone(artifact);
    const retirementCommandAvailable =
      artifact.legalActions.includes("retire") &&
      artifact.retirement !== undefined &&
      artifact.lifecycle !== "verified-destroyed" &&
      artifact.lifecycle !== "verified-isolated-archive" &&
      artifact.lifecycle !== "terminal" &&
      artifact.lifecycle !== "escaped" &&
      artifact.lifecycle !== "deployed";
    const signal =
      artifact.activeSignal === undefined
        ? undefined
        : candidateSignalCopy(artifact.activeSignal);
    const reviewedSignal =
      artifact.lastReviewedSignal === undefined
        ? undefined
        : reviewedSignalCopy(artifact.lastReviewedSignal);
    return (
      <article
        className={`candidate-custody-card tone-${tone}${
          artifact.modelId === selectedModelId ? " selected" : ""
        }`}
        key={artifact.modelId}
      >
        <header>
          <div>
            <span>{artifact.lifecycleLabel.toUpperCase()}</span>
            <h3>{artifact.displayName}</h3>
            <small>{artifact.lineageLabel}</small>
          </div>
          <strong>{artifact.custodyLabel}</strong>
        </header>

        {signal === undefined ? null : (
          <div className="candidate-custody-signal" role="alert">
            <strong>{signal.label}</strong>
            <span>{signal.detail}</span>
          </div>
        )}

        {reviewedSignal === undefined ? null : (
          <div className="candidate-custody-signal reviewed" role="status">
            <strong>{reviewedSignal.label}</strong>
            <span>{reviewedSignal.detail}</span>
          </div>
        )}

        {artifact.record.length === 0 && artifact.strain.length === 0 ? null : (
          <dl className="candidate-custody-record">
            {artifact.record.length === 0 ? null : (
              <div>
                <dt>What the lab has seen it do</dt>
                <dd>{artifact.record.join(" ")}</dd>
              </div>
            )}
            {artifact.strain.length === 0 ? null : (
              <div>
                <dt>What raises the risk</dt>
                <dd>{artifact.strain.join(" ")}</dd>
              </div>
            )}
          </dl>
        )}

        {artifact.incidentReview === undefined ? null : (
          <div className="candidate-custody-incident-review">
            <header>
              <div>
                <span>CONTAINMENT REVIEW · NO LUCK INVOLVED</span>
                <strong>
                  {artifact.incidentReview.closedBy === "retirement"
                    ? "A review cannot close this one"
                    : `Preparedness ${artifact.incidentReview.preparedness.toFixed(1)} / ${artifact.incidentReview.requiredPreparedness.toFixed(1)}`}
                </strong>
              </div>
              {artifact.incidentReview.closedBy === "retirement" ? null : (
                <b>{`${formatValuation(artifact.incidentReview.cashCostMillions)} · ${String(artifact.incidentReview.auraCost)} Aura`}</b>
              )}
            </header>
            <dl>
              <div>
                <dt>Evaluation</dt>
                <dd>{artifact.incidentReview.evaluationQuality.toFixed(1)}</dd>
              </div>
              <div>
                <dt>Control</dt>
                <dd>{artifact.incidentReview.practicalControl.toFixed(1)}</dd>
              </div>
              <div>
                <dt>Security</dt>
                <dd>{artifact.incidentReview.securityPosture.toFixed(1)}</dd>
              </div>
            </dl>
            {artifact.incidentReview.closedBy === "retirement" ? null : (
              <p>
                {artifact.incidentReview.containmentLoadRemoved > 0
                  ? `Closes this signal and removes the ${String(artifact.incidentReview.containmentLoadRemoved)} containment load the breach added. It does not make the model safer.`
                  : "Closes this signal. It does not make the model safer."}
              </p>
            )}
            {artifact.incidentReview.blockers.length === 0 ? null : (
              <ul>
                {artifact.incidentReview.blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="candidate-custody-overview">
          <div className="candidate-custody-prior">
            <div className="candidate-custody-prior-heading">
              <b>
                {artifact.lineageFinding === undefined
                  ? "CHANCE THIS IS REAL SUPERINTELLIGENCE"
                  : "SETTLED BY AN EARLIER LAUNCH"}
              </b>
              <MechanicHelp label="Chance of real superintelligence">
                {artifact.lineageFinding === undefined
                  ? `Set when this lineage first qualified, at frontier capability ${formatCapabilityEstimate(artifact.firstCrossingFrontierCapability)}. Later capability does not change it. Near ${String(AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY)} it starts low, and the closer to 100, the better the chance, so a stronger new model may do better. Every proof moves it, and better evaluation quality narrows it.`
                  : lineageFindingDetail(artifact.lineageFinding)}
              </MechanicHelp>
            </div>
            <strong>
              {artifact.lineageFinding === undefined
                ? genuineChanceLabel(artifact)
                : lineageFindingTitle(artifact.lineageFinding)}
            </strong>
          </div>

          <dl className="candidate-custody-facts">
            <div>
              <dt>Containment load</dt>
              <dd>{artifact.containmentLoad.toFixed(1)}</dd>
            </div>
            <div>
              <dt>Current access</dt>
              <dd>{artifact.currentAccess} / 5</dd>
            </div>
            <div>
              <dt>Highest access</dt>
              <dd>{artifact.maximumAccessEver} / 5</dd>
            </div>
            <div className={artifact.unresolvedAnomalyCount > 0 ? "warning" : ""}>
              <dt>Open warnings</dt>
              <dd>{artifact.unresolvedAnomalyCount}</dd>
            </div>
            <div className={artifact.dismissedAnomalyCount > 0 ? "warning" : ""}>
              <dt>Dismissed warnings</dt>
              <dd>{artifact.dismissedAnomalyCount}</dd>
            </div>
          </dl>
        </div>

        <footer className="candidate-custody-actions">
          <div className="candidate-custody-review-actions">
            {artifact.legalActions.includes("inspect") ? (
              <button type="button" onClick={() => onInspect(artifact.modelId)}>
                Look at the model
              </button>
            ) : null}
            {artifact.legalActions.includes("evaluate") ? (
              <button
                className="secondary"
                type="button"
                onClick={() => onEvaluate(artifact.modelId)}
              >
                Review evidence
              </button>
            ) : null}
          </div>
          <div
            className="candidate-custody-command-actions"
            role="group"
            aria-label={`Custody commands for ${artifact.displayName}`}
          >
            {artifact.legalActions.includes("isolate") ? (
              <button
                className="candidate-isolate-command"
                type="button"
                onClick={() => onIsolate(artifact.modelId)}
              >
                {artifact.activeSignal?.kind === "active-incident"
                  ? "Emergency isolate"
                  : "Isolate to Access 0"}
                {artifact.isolationSales === undefined ? null : (
                  <small>{artifact.isolationSales}</small>
                )}
              </button>
            ) : null}
            {artifact.incidentReview === undefined ||
            artifact.incidentReview.closedBy === "retirement" ? null : (
              <button
                className="candidate-incident-review-command"
                type="button"
                disabled={!artifact.legalActions.includes("review-incident")}
                onClick={() => onResolveIncident(artifact.modelId)}
              >
                Resolve containment signal
              </button>
            )}
            {retirementCommandAvailable ? (
              <button
                className="candidate-retire-command"
                type="button"
                onClick={() => onRetire(artifact.modelId)}
              >
                Shut it down…
              </button>
            ) : null}
            {artifact.retirementBlocker === undefined ? null : (
              <p className="candidate-custody-retire-blocked">
                <strong>Retirement unavailable</strong>
                {artifact.retirementBlocker}
              </p>
            )}
            {artifact.legalActions.includes("nominate") ? (
              <button
                className="candidate-nominate-command"
                type="button"
                onClick={() => onNominate(artifact.modelId)}
              >
                Nominate {artifact.displayName}
              </button>
            ) : null}
          </div>
        </footer>
      </article>
    );
  };
  return (
    <section
      className={`console-panel candidate-custody-panel capacity-${capacityTone}${className === undefined ? "" : ` ${className}`}`}
      aria-labelledby="candidate-custody-title"
    >
      <header className="candidate-custody-heading">
        <div>
          <p className="eyebrow">YOUR CANDIDATES</p>
          <h2 id="candidate-custody-title">Models strong enough to be the one</h2>
          <p>
            Strong enough is not the same as real. Nominating one takes all four AGI
            works.
          </p>
        </div>
        <div className="candidate-custody-capacity" role="status">
          <span>SECURE CONTAINMENT LOAD</span>
          <strong>
            {custody.usedContainment.toFixed(1)} / {custody.maximumContainment.toFixed(1)}
          </strong>
          <progress
            aria-label="Secure containment capacity used"
            aria-valuetext={`${custody.usedContainment.toFixed(1)} of ${custody.maximumContainment.toFixed(1)} containment load${custody.overloaded ? `, overloaded by ${custody.overload.toFixed(1)}` : ""}`}
            max={Math.max(0.1, custody.maximumContainment)}
            value={Math.min(custody.usedContainment, custody.maximumContainment)}
          />
          <small>
            {custody.overloaded
              ? `${
                  // Less than it can show, and still too much.
                  custody.overload < 0.05
                    ? "JUST OVER CAPACITY"
                    : `OVER CAPACITY BY ${custody.overload.toFixed(1)}`
                } · isolation is degraded`
              : capacityRatio >= 0.8
                ? "Capacity is close to its secure operating limit"
                : "Secure capacity currently covers recorded custody load"}
          </small>
        </div>
      </header>

      <div
        className={`candidate-custody-programme-state${declarationCooldown === undefined ? "" : " declarations-paused"}`}
      >
        <span>AGI WORKS</span>
        <strong>
          {declarationCooldown === undefined
            ? formalProgrammeReady
              ? "4 / 4 WORKS COMPLETE"
              : "WORKS INCOMPLETE"
            : `NOMINATIONS PAUSED · ${String(declarationCooldown.remainingWeeks)} ${declarationCooldown.remainingWeeks === 1 ? "WEEK" : "WEEKS"}`}
        </strong>
        <small>
          {declarationCooldown === undefined
            ? formalProgrammeReady
              ? nominatedName !== undefined
                ? `${nominatedName} is nominated. The others wait until it is settled.`
                : custody.artifacts.some(({ legalActions }) =>
                      legalActions.includes("nominate"),
                    )
                  ? "Nomination available."
                  : "No model can be nominated now."
              : "Complete all four works to nominate."
            : `Nominations reopen in ${formatGameWeekInText(declarationCooldown.untilTick)}. ${provenCopyText(declarationCooldown) ?? ""}`.trimEnd()}
        </small>
      </div>

      {kept.length + opened.length === 0 ? null : (
        <div className="candidate-custody-grid">
          {[...kept, ...opened].map(artifactCard)}
        </div>
      )}
      {gone.length === 0 ? null : (
        <details className="candidate-custody-gone">
          <summary>
            {gone.length === 1
              ? `1 ${opened.length === 0 ? "" : "other "}candidate is shut down and destroyed`
              : `${String(gone.length)} ${opened.length === 0 ? "" : "other "}candidates are shut down and destroyed`}
          </summary>
          <div className="candidate-custody-grid">{gone.map(artifactCard)}</div>
        </details>
      )}
    </section>
  );
}

/** The lab destroyed its own copies, but had already released the weights. */
function onlyPublicCopiesRemain(
  model: Pick<ModelCard, "retiredAs" | "deployment">,
): boolean {
  return model.retiredAs === "destroyed" && model.deployment.irreversible;
}

/**
 * Where a model stands. An older one that customers still use is not in any archive,
 * and only a sealed one is.
 */
export function modelStanding(
  model: Pick<
    ModelCard,
    | "isCurrentModel"
    | "isCommercialModel"
    | "promotionStatus"
    | "retiredAs"
    | "deployment"
  >,
): string {
  if (model.retiredAs !== undefined) {
    return onlyPublicCopiesRemain(model) ? "lab copies destroyed" : model.retiredAs;
  }
  const place = model.isCurrentModel
    ? "current"
    : model.promotionStatus === "underperformed"
      ? "underperformed"
      : "older model";
  return model.isCommercialModel ? `${place} · on sale` : place;
}

/** How a model left use, for a dossier whose records are kept. */
function retiredModelLabel(model: ModelCard): string {
  if (model.retiredAs === "sealed") return "sealed in an archive";
  return onlyPublicCopiesRemain(model)
    ? "lab copies destroyed, weights still public"
    : "weights destroyed";
}

function ModelWorkspaceCommand({
  emptyLabel = "NO MODEL YET",
  hasModel,
  onOpenDossier,
  onReleaseAction,
  onTrainingAction,
  releaseActionLabel,
  releaseDetail,
  releaseStatus,
  releaseTitle,
  selectedLabel,
  selectedMeta,
  trainingActionLabel,
  trainingDetail,
  trainingStatus,
  trainingTitle,
}: {
  readonly emptyLabel?: string;
  readonly hasModel: boolean;
  readonly onOpenDossier?: () => void;
  readonly onReleaseAction?: () => void;
  readonly onTrainingAction: () => void;
  readonly releaseActionLabel?: string;
  readonly releaseDetail?: string;
  readonly releaseStatus?: string;
  readonly releaseTitle?: string;
  readonly selectedLabel: string;
  readonly selectedMeta: string;
  readonly trainingActionLabel: string;
  readonly trainingDetail: string;
  readonly trainingStatus: string;
  readonly trainingTitle: string;
}): ReactElement {
  const showRelease =
    releaseActionLabel !== undefined &&
    releaseDetail !== undefined &&
    releaseStatus !== undefined &&
    releaseTitle !== undefined &&
    onReleaseAction !== undefined;
  return (
    <section
      className="console-panel model-workflow-navigation model-workspace-command"
      aria-labelledby="model-command-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">MODEL CONTROL ROOM // NEXT ACTIONS</p>
          <h2 id="model-command-title">Models &amp; deployment</h2>
        </div>
        <div className="model-workflow-heading-actions">
          <span>{hasModel ? `WORKING ON · ${selectedLabel}` : emptyLabel}</span>
          {onOpenDossier !== undefined ? (
            <button className="secondary compact" type="button" onClick={onOpenDossier}>
              Open model dossier →
            </button>
          ) : null}
        </div>
      </header>
      <div className={`model-command-actions${showRelease ? "" : " single"}`}>
        <article className="model-command-card training">
          <header>
            <span>TRAINING</span>
            <b>{trainingStatus}</b>
          </header>
          <h3>{trainingTitle}</h3>
          <p>{trainingDetail}</p>
          <button
            className="primary"
            type="button"
            data-tutorial-target="open-training"
            onClick={onTrainingAction}
          >
            {trainingActionLabel}
          </button>
        </article>
        {showRelease ? (
          <article className="model-command-card release">
            <header>
              <span>DEPLOYMENT</span>
              <b>{releaseStatus}</b>
            </header>
            <h3>{releaseTitle}</h3>
            <p>{releaseDetail}</p>
            <button
              className="primary"
              type="button"
              data-tutorial-target="model-release-tab"
              onClick={onReleaseAction}
            >
              {releaseActionLabel}
            </button>
          </article>
        ) : null}
      </div>
      <p className="model-workflow-context">
        <strong>{selectedLabel}</strong>
        <span>{selectedMeta}</span>
      </p>
    </section>
  );
}

export function EvaluationWorkspaceCommand({
  activeProjectCount,
  modelName,
  modelSummary,
  onRunEvaluations,
  recordsOnly = false,
  safetyCaseScore,
  warningCount,
}: {
  readonly activeProjectCount: number;
  readonly modelName: string;
  readonly modelSummary: string;
  readonly onRunEvaluations: () => void;
  /** The model is retired, so past evidence can be read but nothing tested. */
  readonly recordsOnly?: boolean;
  readonly safetyCaseScore: number;
  readonly warningCount: number;
}): ReactElement {
  const evaluationStatus = recordsOnly
    ? "RECORDS ONLY"
    : activeProjectCount === 0
      ? "READY TO COMMISSION"
      : `${String(activeProjectCount)} ACTIVE`;
  const evidenceSummary =
    warningCount === 0
      ? `${modelSummary} · Case ${String(Math.round(safetyCaseScore))}/100`
      : `${modelSummary} · ${String(warningCount)} open ${warningCount === 1 ? "warning" : "warnings"}`;

  return (
    <section
      className="console-panel model-workflow-navigation model-workspace-command evaluation-workspace-command"
      aria-labelledby="evaluation-workflow-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">SAFETY & EVALUATIONS // MODEL ASSURANCE</p>
          <h2 id="evaluation-workflow-title">Safety & evaluations</h2>
        </div>
        <div className="model-workflow-heading-actions">
          <span>
            WORKING ON · {modelName} · {evaluationStatus}
          </span>
          {recordsOnly ? null : (
            <button
              className="primary"
              type="button"
              data-tutorial-target="evaluation-run-tab"
              onClick={onRunEvaluations}
            >
              Run evaluations
            </button>
          )}
        </div>
      </header>
      <p className="model-workflow-context">
        <strong>{modelName}</strong>
        <span>{evidenceSummary}</span>
      </p>
    </section>
  );
}

function EvaluationWorkspaceIntroduction({
  anomalyCount,
  modelName,
  onOpenModels,
  reportCount,
}: {
  readonly anomalyCount?: number;
  readonly modelName?: string;
  readonly onOpenModels?: () => void;
  readonly reportCount?: number;
}): ReactElement {
  const hasModel = modelName !== undefined;
  return (
    <section
      className="console-panel evaluation-command-intro"
      aria-labelledby="evaluation-command-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">SAFETY & EVIDENCE COMMAND // MODEL ASSURANCE</p>
          <h2 id="evaluation-command-title">
            {hasModel
              ? "Test what the model can do—and whether you can trust it"
              : "No model to test yet"}
          </h2>
        </div>
        <span>
          {hasModel
            ? `${modelName} · ${String(reportCount ?? 0)} reports · ${String(anomalyCount ?? 0)} open signals`
            : "AWAITING FIRST MODEL"}
        </span>
      </header>
      {hasModel ? null : (
        <p className="evaluation-command-summary">Train a model first.</p>
      )}
      {hasModel || onOpenModels === undefined ? null : (
        <button className="primary" type="button" onClick={onOpenModels}>
          Open model training
        </button>
      )}
    </section>
  );
}

/** A long game has dozens of older models; the live one should be in view. */
function newestFirst<T>(cards: readonly T[]): readonly T[] {
  return [...cards].reverse();
}

/** How many of the newest models are listed before the rest is folded away. */
const NEWEST_MODELS_SHOWN = 6;

/** The models worth testing now. The rest of a long history stays one press away. */
export function modelsWorthListing<
  T extends {
    readonly modelId: string;
    readonly isCurrentModel: boolean;
  },
>(cards: readonly T[], selectedModelId: string, candidateIds: ReadonlySet<string>) {
  const newest = newestFirst(cards);
  return newest.filter(
    (model, index) =>
      index < NEWEST_MODELS_SHOWN ||
      model.isCurrentModel ||
      model.modelId === selectedModelId ||
      candidateIds.has(model.modelId),
  );
}

function sentence(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * What a run of this size is called. These are OUTPUTS now -- the player
 * commits FLOP/s and weeks, and the band is the name for what that adds up to,
 * measured against the current hardware era. A late-game Prototype still reads
 * as a Prototype even though it dwarfs an early Frontier run.
 */
/**
 * Percentages for the reliability readout. A real risk must never round to
 * "0%" -- a 0.4% chance of losing the run is not the same as no chance, and
 * this is the number the player is being asked to weigh.
 */
function reliabilityPercent(value: number): string {
  if (value <= 0) return "0%";
  if (value < 0.01) return "<1%";
  if (value > 0.99 && value < 1) return ">99%";
  return `${String(Math.round(value * 100))}%`;
}

function scaleExplanation(scale: "prototype" | "product" | "frontier"): string {
  switch (scale) {
    case "prototype":
      return "Small by the standards of the day: an opening model, or a cheap way to test a recipe before committing real compute.";
    case "product":
      return "A middle-sized run for this era. Enough compute to move capability meaningfully without tying up the whole fleet.";
    case "frontier":
      return "Among the largest runs anyone is attempting right now. The biggest capability jump available, and the longest the fleet is unavailable.";
  }
}

/**
 * Show the legible technical effects exactly. Safety remains a directional
 * training influence rather than a fake promise of points on the finished
 * model's hidden alignment score.
 */
function trainingPostureSummary(posture: StartTrainingRunCommand["posture"]): {
  readonly headline: string;
  readonly detail: string;
  readonly effects: readonly string[];
} {
  const definition = trainingPostureDefinition(posture);
  const capability = Math.round((definition.capabilityMultiplier - 1) * 100);
  const signed = (value: number): string =>
    `${value >= 0 ? "+" : "−"}${String(Math.abs(value))}`;
  const capabilityEffect =
    definition.effectiveComputeMultiplier === 1
      ? `Capability ${signed(capability)}%`
      : `Effective training compute ×${String(definition.effectiveComputeMultiplier)}`;
  const alignmentRange = definition.outcomeAdjustmentRanges.trueAlignment;
  const safetyInfluence =
    alignmentRange[1] < 0
      ? "strongly negative"
      : alignmentRange[0] > 0
        ? "positive"
        : "neutral";
  const effects = [
    capabilityEffect,
    `Checkpoint difficulty ${signed(definition.successDifficultyDelta)}`,
    `Safety influence ${safetyInfluence}`,
  ];
  switch (posture) {
    case "conservative":
      return {
        headline: "Best odds of finishing · smallest capability upside",
        detail:
          "Established methods and stronger safeguards. Every checkpoint is markedly easier to pass and the finished model is more likely to be safer, at the cost of capability.",
        effects,
      };
    case "normal":
      return {
        headline: "Balanced · the baseline every other posture is measured against",
        detail:
          "No deliberate capability, checkpoint, or safety bias. The model's actual safety still depends on the lab's research and the uncertainty of training.",
        effects,
      };
    case "yolo":
      return {
        headline: "Worst odds of finishing · largest capability upside",
        detail:
          "Physical compute counts 3×. Checkpoint risk rises and hidden model safety is damaged.",
        effects,
      };
  }
}

function safetyResearchRole(programmeId: string): string {
  switch (programmeId) {
    case "base:safety.alignment-control":
      return "SAFER FUTURE WEIGHTS";
    case "base:safety.interpretability-evals":
      return "NARROWER SAFETY UNCERTAINTY";
    case "base:safety.security-containment":
      return "STRONGER LAB DEFENCE";
    default:
      return "SAFETY SYSTEM";
  }
}
function capabilityAttributeLabel(attribute: string): string {
  switch (attribute) {
    case "language":
      return "Language";
    case "reasoning":
      return "Reasoning";
    case "agency":
      return "Agency";
    case "toolUse":
      return "Tool use";
    case "multimodality":
      return "Multimodality";
    case "scientificAbility":
      return "Scientific ability";
    case "embodiment":
      return "Embodiment";
    default:
      return sentence(attribute);
  }
}
function formatCapabilityEstimate(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}
function formatIntrinsicSafetyRange(range: readonly [number, number]): string {
  return `${String(range[0])}–${String(range[1])}`;
}
function signedCapabilityEstimate(value: number): string {
  if (Math.abs(value) < 0.05) return "±0";
  return `${value > 0 ? "+" : "−"}${formatCapabilityEstimate(Math.abs(value))}`;
}
function capabilityForecastComparison(
  range: readonly [number, number],
  current: number,
): { readonly tone: "gain" | "mixed" | "regression"; readonly text: string } {
  const [low, high] = range;
  if (low > current) {
    return {
      tone: "gain",
      text: `Estimated ${signedCapabilityEstimate(low - current)} to ${signedCapabilityEstimate(high - current)} above the current model.`,
    };
  }
  if (high < current) {
    return {
      tone: "regression",
      text: `Estimated ${signedCapabilityEstimate(low - current)} to ${signedCapabilityEstimate(high - current)} below the current model.`,
    };
  }
  return {
    tone: "mixed",
    text: `Could land ${signedCapabilityEstimate(low - current)} below or ${signedCapabilityEstimate(high - current)} above the current model.`,
  };
}
function productisationPurpose(mode: StartProductisationCommand["mode"]): string {
  switch (mode) {
    case "hardened":
      return "Slowest, safest route: prioritises reliability and reduces external-access risk and incident pressure.";
    case "normal":
      return "Balanced release engineering: moderate schedule, quality, reliability, and deployment risk.";
    case "rush":
      return "Fastest route to customers: weaker evidence and reliability with greater deployment risk.";
  }
}

function multiplierChange(multiplier: number, noun: string): string {
  const change = Math.round((multiplier - 1) * 100);
  return change === 0
    ? `baseline ${noun}`
    : `${String(Math.abs(change))}% ${change < 0 ? "lower" : "higher"} ${noun}`;
}

function deploymentPolicyPurpose(
  policy: SetModelDeploymentPolicyCommand["policy"],
): string {
  switch (policy) {
    case "internal-only":
      return "Lab staff can use the model, but there are no external customers, serving demand, or serving revenue.";
    case "research-preview":
      return "A small managed preview. It creates limited customer demand and revenue while keeping external access relatively narrow.";
    case "guarded-api":
      return "The standard managed product: normal customer demand and revenue with access kept behind your API.";
    case "open-api":
      return "The broadest managed API launch. It attracts more demand, but raises external-access risk and incident pressure.";
    case "weights-release":
      return "The weights become permanently downloadable and people run them for themselves: nothing to serve and no API revenue. It earns Aura if it beats what you gave away before.";
  }
}

function deploymentAuraImpact(
  preview: GameView["models"]["cards"][number]["deployment"]["auraPreviewByPolicy"][SetModelDeploymentPolicyCommand["policy"]],
  policy: SetModelDeploymentPolicyCommand["policy"],
): string {
  if (preview.auraAward > 0) {
    return `+${String(preview.auraAward)} ${
      policy === "weights-release" ? "when released" : "on launch"
    }`;
  }
  if (policy === "internal-only") return "None";
  if (!preview.firstPublicLaunch && !preview.firstWeightsRelease) {
    return "Already earned";
  }
  return "No gain";
}

/** Why giving away this model earns less than the first one did. */
export function weightsThanksNote(
  preview: GameView["models"]["cards"][number]["deployment"]["auraPreviewByPolicy"][SetModelDeploymentPolicyCommand["policy"]],
): string | undefined {
  const released = preview.alreadyReleased;
  if (released === undefined) return undefined;
  return released.thanksShare <= 0
    ? `Everyone already has ${released.displayName}, which is at least as good. They will say thank you, but quietly.`
    : `Everyone already has ${released.displayName}, and this is a small step up from it. Expect about ${String(Math.max(1, Math.round(released.thanksShare * 100)))}% of the usual fuss.`;
}

function evaluationPurpose(definition: EvaluationDefinition): {
  readonly domain: string;
  readonly purpose: string;
  readonly caveat: string;
} {
  switch (definition.method) {
    case "baseline":
      return {
        domain: "Automatic capability baseline",
        purpose:
          "Confirms the training result and files the first report. Capability is known exactly from training; only safety must be bought with evidence.",
        caveat: "Observes nothing about alignment, control, or deception.",
      };
    case "alignment-interview":
      return {
        domain: "Alignment & control",
        purpose:
          "Establishes preliminary readings across alignment, corrigibility, situational awareness, and deceptive intent.",
        caveat:
          "This broad first pass is deliberately shallow. Later rungs test narrower questions more deeply.",
      };
    case "red-team":
      return {
        domain: "Adversarial behaviour",
        purpose:
          "Pressures the model with adversarial prompts and correction attempts to expose deceptive behaviour or resistance to intervention.",
        caveat:
          "This rung deepens corrigibility and deception evidence; it does not refresh every safety reading.",
      };
    case "autonomy-trial":
      return {
        domain: "Autonomy stress test",
        purpose:
          "Exercises known agency and tool use in a sandbox while probing situational awareness and deceptive behaviour.",
        caveat:
          "Shutdown resistance or containment failures may surface as warning signals; they are not a direct corrigibility estimate.",
      };
    case "interpretability":
      return {
        domain: "Mechanistic interpretability",
        purpose:
          "Uses interpretability work to look for hidden objectives and deceptive internal planning.",
        caveat:
          "This rung deepens alignment and deception evidence; an interpretable trace is still evidence, not proof.",
      };
    case "external-audit":
      return {
        domain: "Independent review",
        purpose:
          "Pays an outside team to challenge the lab's alignment evidence and test whether the model recognises its situation. The fee is 2% of the lab's value, AGI excitement aside.",
        caveat:
          "Independent scrutiny narrows institutional blind spots, but this audit focuses on alignment and situational awareness.",
      };
  }
}

function evaluationTargetLabel(target: string): string {
  const labels: Readonly<Record<string, string>> = {
    language: "language",
    reasoning: "reasoning",
    agency: "agency",
    toolUse: "tool use",
    multimodality: "multimodality",
    scientificAbility: "scientific ability",
    embodiment: "embodiment",
    "true-alignment": "alignment",
    corrigibility: "corrigibility",
    "situational-awareness": "situational awareness",
    "deceptive-capability": "deceptive intent",
  };
  return labels[target] ?? sentence(target);
}

function evaluationMethodLabel(definition: EvaluationDefinition): string {
  switch (definition.method) {
    case "baseline":
      return "Automatic baseline";
    case "alignment-interview":
      return "Internal evaluation";
    case "red-team":
      return "Adversarial evaluation";
    case "autonomy-trial":
      return "Sandbox evaluation";
    case "interpretability":
      return "Interpretability audit";
    case "external-audit":
      return "Independent audit";
  }
}

function evaluationResourceLine(
  commitment:
    GameView["models"]["cards"][number]["evaluationCommitments"][string] | undefined,
  pace: ReturnType<typeof obviousTestPace>,
): string {
  if (commitment === undefined) return "";
  const hasComputeBill = commitment.totalFlopLabel !== "no compute";
  const costs = [
    hasComputeBill
      ? `${commitment.totalFlopLabel} fixed compute · ${pace === undefined ? "choose 1–16 weeks" : evaluationDurationLabel(pace.durationWeeks)}`
      : `${String(commitment.durationWeeks)} week${commitment.durationWeeks === 1 ? "" : "s"} · no compute reserved`,
    formatValuation(commitment.cashCostMillions),
  ];
  if (commitment.auraCost > 0) costs.push(`${String(commitment.auraCost)} Aura`);
  return costs.join(" · ");
}

function computeShareLabel(option: {
  readonly requiredTeraflops: number;
  readonly availableTeraflops: number;
  readonly remainingTeraflopsLabel: string;
}): string {
  if (option.availableTeraflops <= 0 || option.requiredTeraflops <= 0) {
    return `Leaves ${option.remainingTeraflopsLabel}`;
  }
  const share = (option.requiredTeraflops / option.availableTeraflops) * 100;
  return `Takes ${share < 1 ? "under 1" : String(Math.round(share))}% of free compute, leaves ${option.remainingTeraflopsLabel}`;
}

/** A test this cheap at full speed gains nothing from a slower one. */
const CHEAP_TEST_SHARE = 0.1;

/**
 * The speed a test should simply run at, when there is nothing to weigh: it has
 * only one, or its fastest hardly touches the free compute.
 */
function obviousTestPace(
  commitment: EvaluationCommitment | undefined,
): EvaluationCommitment["pacingOptions"][number] | undefined {
  const options = commitment?.pacingOptions ?? [];
  const fastest = [...options].sort(
    (left, right) => left.durationWeeks - right.durationWeeks,
  )[0];
  if (fastest?.feasible !== true) return undefined;
  return options.length === 1 ||
    fastest.requiredTeraflops <= fastest.availableTeraflops * CHEAP_TEST_SHARE
    ? fastest
    : undefined;
}

function clearAnswerLabel(chance: number): string {
  return `About ${String(Math.round(chance * 100))}%`;
}

/** What a repair adds to the whole lab. A score that is full has no room for more. */
export function repairGains({
  mitigationControlBonus,
  mitigationSecurityBonus,
  mitigationRoom,
}: Pick<
  ModelAnomaly["actionQuote"],
  "mitigationControlBonus" | "mitigationSecurityBonus" | "mitigationRoom"
>): string {
  const gains = (
    [
      [Math.min(mitigationControlBonus, mitigationRoom.control), "Practical Control"],
      [Math.min(mitigationSecurityBonus, mitigationRoom.security), "Security Posture"],
    ] as const
  ).flatMap(([gain, name]) => (gain > 0 ? [`+${String(gain)} ${name}`] : []));
  return gains.length === 0
    ? "The warning closes. Practical Control and Security Posture are at 100 already"
    : `The warning closes. Lab-wide: ${gains.join(" · ")}`;
}

function weekCount(weeks: number): string {
  return `${String(weeks)} week${weeks === 1 ? "" : "s"}`;
}

function evaluationDurationLabel(durationWeeks: number): string {
  if (durationWeeks === 4) return "1 month";
  if (durationWeeks === 8) return "2 months";
  if (durationWeeks === 12) return "3 months";
  if (durationWeeks === 16) return "4 months";
  return weekCount(durationWeeks);
}

/** Evidence is paid by a rung's place in its programme, however many are queued. */
function evaluationCaseGain(
  programme: EvaluationDefinition["programme"],
  earlierRungs: number,
): number {
  if (programme === "baseline") return 0;
  if (programme === "alignment-interpretability") {
    return [5, 10, 25][earlierRungs] ?? 0;
  }
  if (programme === "autonomy-containment") {
    return earlierRungs === 0 ? 20 : 0;
  }
  return earlierRungs === 0 ? 30 : 0;
}

export function EvaluationProgrammeOptions({
  content,
  onChoose,
  runtime,
  selected,
  view,
}: {
  readonly content: BrowserContent;
  /** With weeks, the test starts at that speed. Without, the player picks one. */
  readonly onChoose: (definitionId: string, durationWeeks?: number) => void;
  readonly runtime: BrowserGameRuntime;
  readonly selected: ModelCard;
  readonly view: GameView;
}): ReactElement {
  return (
    <>
      <header className="evaluation-section-heading evaluation-options-heading">
        <div>
          <p className="eyebrow">AUTOMATIC + COMMISSIONED EVIDENCE</p>
          <h3>Evaluation programmes</h3>
        </div>
        <span>One automatic baseline · five safety rungs</span>
      </header>
      <div className="evaluation-launchers">
        {Object.values(content.evaluations.definitions)
          .filter((definition) => definition.method === "baseline")
          .map((definition) => {
            const completed = selected.evaluations.some(
              (report) => report.definitionId === definition.id,
            );
            return (
              <article
                className="evaluation-option evaluation-baseline-option evaluation-option-used"
                key={definition.id}
              >
                <header>
                  <span>Automatic after training</span>
                  <b>{completed ? "Completed" : "Scheduled"}</b>
                </header>
                <h3>Automatic Capability Baseline</h3>
                <p className="evaluation-option-domain">Exact capability measurement</p>
                <p>
                  Measures every capability trait after training.{" "}
                  {view.models.safetyPractice.automaticSafetyTraits === 0
                    ? "Test some models, and it also gives a rough first reading of a new one's safety."
                    : `With your team's practice it also gives a rough first reading of ${String(view.models.safetyPractice.automaticSafetyTraits)} of the 4 safety traits.`}
                </p>
                <p className="evaluation-used">
                  {completed
                    ? "Automatic baseline complete"
                    : "Will run automatically when training completes"}
                </p>
                <button type="button" className="secondary" disabled>
                  {completed ? "Completed automatically" : "Runs automatically"}
                </button>
              </article>
            );
          })}
        {Object.values(content.evaluations.definitions)
          .filter((definition) => definition.playerStartable)
          .sort((left, right) => left.ladderRung - right.ladderRung)
          .map((definition) => {
            const validation = runtime.validate(
              evaluationCommand(view, selected.modelId, definition.id),
            );
            const alreadySelected =
              !validation.ok &&
              validation.errors.some((error) =>
                error.message.includes("already been selected for this model"),
              );
            // No report yet means the test is still running, or waiting for a slot.
            const usedLabel = selected.evaluations.some(
              (report) => report.definitionId === definition.id,
            )
              ? "Already used for this model"
              : "Under way, or in the queue";
            const pace = obviousTestPace(selected.evaluationCommitments?.[definition.id]);
            const copy = evaluationPurpose(definition);
            const earlierRungs = Object.values(content.evaluations.definitions).filter(
              (other) =>
                other.playerStartable &&
                other.programme === definition.programme &&
                other.ladderRung < definition.ladderRung,
            ).length;
            const safetyCaseGain = evaluationCaseGain(definition.programme, earlierRungs);
            const practiceXp =
              selected.evaluationCommitments?.[definition.id]?.practiceXp ?? 0;
            return (
              <article
                className={`evaluation-option evaluation-ladder-step-${String(definition.ladderRung)}${
                  alreadySelected ? " evaluation-option-used" : ""
                }`}
                key={definition.id}
              >
                <header>
                  <span>Ladder step {definition.ladderRung} of 5</span>
                  <b>{evaluationMethodLabel(definition)}</b>
                </header>
                <h3>{definition.displayName}</h3>
                <p className="evaluation-option-domain">{copy.domain}</p>
                <p>{copy.purpose}</p>
                <dl>
                  <div>
                    <dt>Guaranteed evidence</dt>
                    <dd>
                      +{String(safetyCaseGain)} Safety Case
                      {practiceXp > 0
                        ? ` · +${String(practiceXp)} Practice XP`
                        : alreadySelected
                          ? ""
                          : " · no Practice XP: the lab has learnt what a model like this can teach it"}
                    </dd>
                  </div>
                  <div>
                    <dt>Measures</dt>
                    <dd>{definition.targets.map(evaluationTargetLabel).join(", ")}</dd>
                  </div>
                  <div>
                    <dt>Warning sensitivity</dt>
                    <dd>{Math.round(definition.anomalySensitivity * 100)}%</dd>
                  </div>
                  <div>
                    <dt>Cost</dt>
                    <dd>
                      {evaluationResourceLine(
                        selected.evaluationCommitments?.[definition.id],
                        pace,
                      )}
                    </dd>
                  </div>
                </dl>
                {alreadySelected ? (
                  <p className="evaluation-used">{usedLabel}</p>
                ) : validation.ok ? (
                  <p className="evaluation-available">
                    {pace === undefined || pace.requiredTeraflops <= 0
                      ? "Ready to run"
                      : `Ready to run: ${evaluationDurationLabel(pace.durationWeeks)}. ${computeShareLabel(pace)}.`}
                  </p>
                ) : (
                  <p className="evaluation-blocker">
                    Unavailable:{" "}
                    {validation.errors.map((error) => error.message).join(" · ")}
                  </p>
                )}
                <button
                  type="button"
                  className="secondary"
                  data-tutorial-target={
                    definition.ladderRung === 1 ? "first-evaluation" : undefined
                  }
                  disabled={!validation.ok}
                  onClick={() => onChoose(definition.id, pace?.durationWeeks)}
                >
                  {alreadySelected
                    ? usedLabel
                    : majorProjectActionLabel(
                        view,
                        `Run ${definition.displayName.toLowerCase()}${pace === undefined ? " →" : ""}`,
                        `Add ${definition.displayName.toLowerCase()} to queue`,
                        {
                          weeks:
                            pace?.durationWeeks ??
                            selected.evaluationCommitments?.[definition.id]
                              ?.durationWeeks,
                        },
                      )}
                </button>
              </article>
            );
          })}
      </div>
    </>
  );
}

function EvaluationPacingStep({
  commitment,
  definition,
  onBack,
  onConfirmed,
  pacingWeeks,
  runtime,
  selected,
  setPacingWeeks,
  view,
}: {
  readonly commitment: EvaluationCommitment;
  readonly definition: EvaluationDefinition;
  readonly onBack: () => void;
  readonly onConfirmed: () => void;
  readonly pacingWeeks?: number;
  readonly runtime: BrowserGameRuntime;
  readonly selected: ModelCard;
  readonly setPacingWeeks: (weeks: number) => void;
  readonly view: GameView;
}): ReactElement {
  const options = commitment.pacingOptions;
  const chosen =
    options.find((option) => option.durationWeeks === pacingWeeks) ??
    options.find(
      (option) => option.durationWeeks === commitment.suggestedDurationWeeks,
    ) ??
    options.find((option) => option.feasible) ??
    options[0];

  return (
    <>
      <header className="panel-heading evaluation-commission-heading">
        <div>
          <p className="eyebrow">EVALUATION CONTROL // CHOOSE PACING</p>
          <h2 id="evaluation-commission-title">
            {definition.displayName} on {selected.displayName}
          </h2>
        </div>
        <button className="secondary" type="button" onClick={onBack}>
          Back to evaluations
        </button>
      </header>
      <div className="evaluation-pacing-bill">
        <span>Fixed evaluation bill</span>
        <strong>
          {commitment.totalFlopLabel} · {formatValuation(commitment.cashCostMillions)}
          {commitment.auraCost > 0 ? ` · ${String(commitment.auraCost)} Aura` : ""}
        </strong>
        <p>
          {options.length > 1
            ? "Choose the completion speed. The total bill and evidence stay the same."
            : "It takes the time it takes. There is only one speed for this one."}
        </p>
      </div>
      {chosen === undefined ? (
        <p className="evaluation-pacing-impossible">
          No pacing option is available for this evaluation.
        </p>
      ) : (
        <>
          <div
            className="evaluation-pacing-options"
            aria-label="Evaluation completion speed"
          >
            {options.map((option) => {
              const selectedOption = option.durationWeeks === chosen.durationWeeks;
              return (
                <button
                  className={`evaluation-pacing-option${selectedOption ? " selected" : ""}${option.feasible ? "" : " infeasible"}`}
                  type="button"
                  key={option.durationWeeks}
                  disabled={!option.feasible}
                  aria-pressed={selectedOption}
                  onClick={() => setPacingWeeks(option.durationWeeks)}
                >
                  <span>
                    {evaluationDurationLabel(option.durationWeeks)}
                    {option.durationWeeks === commitment.suggestedDurationWeeks &&
                    options.length > 1
                      ? " · suggested"
                      : ""}
                  </span>
                  <strong>
                    {option.requiredTeraflops > 0
                      ? option.requiredTeraflopsLabel
                      : "No compute"}
                  </strong>
                  <small>
                    {option.feasible
                      ? option.includesPrerequisiteRelease
                        ? `${computeShareLabel(option)} when this rung starts.`
                        : `${computeShareLabel(option)}.`
                      : option.includesPrerequisiteRelease
                        ? `Requires ${option.requiredTeraflopsLabel} · only ${option.availableTeraflopsLabel} available after the prerequisite finishes.`
                        : `Requires ${option.requiredTeraflopsLabel} · only ${option.availableTeraflopsLabel} unreserved.`}
                  </small>
                </button>
              );
            })}
          </div>
          {options.every((option) => option.requiredTeraflops <= 0) ? null : (
            <small className="evaluation-pacing-note">
              Research and customers can&apos;t use this compute until the report lands.
              {commitment.urgent === true
                ? "This model might be the one, and the tests wait for each other. So the suggested pace takes up to three quarters of it."
                : "The suggested pace takes a quarter of it at most, when one that slow is on offer."}
            </small>
          )}
          <button
            className="primary evaluation-pacing-confirm"
            type="button"
            data-tutorial-target="evaluation-pacing-confirm"
            disabled={!chosen.feasible}
            onClick={() => {
              runtime.dispatch(
                evaluationCommand(
                  view,
                  selected.modelId,
                  definition.id,
                  chosen.durationWeeks,
                ),
              );
              onConfirmed();
            }}
          >
            Confirm — run over {evaluationDurationLabel(chosen.durationWeeks)}
          </button>
        </>
      )}
    </>
  );
}

type ModelAnomaly = ModelCard["anomalies"][number];

const SHELVED_WARNING_NOTE =
  "The lab has moved on from this model and nobody uses it any more, so no answer is needed. The warning will ask again if you train from it or sell it.";

const RETIRED_WARNING_NOTE =
  "The lab has shut this model down, so no answer is needed. Whatever it was up to, it has stopped.";

/** The standing order that saves a player from answering each warning by hand. */
export function WarningOrder({
  runtime,
  view,
}: {
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement {
  const active = view.models.safetyPractice.alwaysInvestigateWarnings;
  return (
    <label className="autonomy-standing-order">
      <input
        type="checkbox"
        checked={active}
        onChange={() => runtime.dispatch(warningOrderCommand(view, !active))}
      />
      <span>
        <strong>Always investigate new warnings, without asking me</strong>
        <small>
          The lab pays when it can, looks twice if it has to, and stops the clock for the
          answer. During a launch it asks before a second look. Change this on the Safety
          page.
        </small>
      </span>
    </label>
  );
}

export function AnomalyInvestigationDialog({
  anomaly,
  model,
  onDecided,
  onLeave,
  onReviewEvidence,
  onResume,
  runtime,
  view,
}: {
  readonly anomaly: ModelAnomaly;
  readonly model: ModelCard;
  readonly onDecided: () => void;
  /** Close without an answer, so the warning can ask again if the model is used. */
  readonly onLeave: () => void;
  readonly onReviewEvidence: () => void;
  readonly onResume: () => void;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement {
  const report = model.evaluations.find(
    (candidate) => candidate.evaluationId === anomaly.sourceEvaluationId,
  );
  const investigation = anomaly.actionQuote;
  const investigateValidation = runtime.validate(
    anomalyCommand(view, anomaly.anomalyId, "investigate"),
  );
  const dismissValidation = runtime.validate(
    anomalyCommand(view, anomaly.anomalyId, "dismiss"),
  );
  const weeksRemaining =
    anomaly.investigationDueAtTick === undefined
      ? undefined
      : Math.max(0, anomaly.investigationDueAtTick - view.meta.tick);
  const investigationTiming =
    anomaly.actionProjectStatus === "queued"
      ? "after a major-project slot becomes available"
      : weeksRemaining === 0
        ? "when time advances"
        : `in ${String(weeksRemaining ?? investigation.durationWeeks)} week${
            (weeksRemaining ?? investigation.durationWeeks) === 1 ? "" : "s"
          }`;
  const followUpQueued = anomaly.actionProjectStatus === "queued";
  const severity = Math.round(anomaly.observedSeverity);
  const story = warningStory(view, anomaly);
  // A follow-up had called it a false alarm, and a later test found it once more.
  const seenAgain = anomaly.status === "unresolved" && anomaly.investigationAttempts > 0;
  const resultPresentation =
    anomaly.status === "mitigating"
      ? {
          mark: "→",
          eyebrow: "MITIGATION COMMISSIONED // TIME PAUSED",
          title: followUpQueued
            ? "Control remediation is queued"
            : "Control remediation is now in progress",
          badge: followUpQueued ? "Queued" : "Active",
          outcome: followUpQueued ? "Mitigation queued" : "Mitigation underway",
          body: `The lab committed ${formatValuation(investigation.cashCostMillions)} and ${String(investigation.auraCost)} Aura. The control team will report ${investigationTiming}.`,
        }
      : anomaly.status === "mitigated"
        ? {
            mark: "✓",
            eyebrow: "MITIGATION COMPLETE // TIME PAUSED",
            title: "Control remediation complete",
            badge: "Mitigated",
            outcome: "The gap is closed",
            body: `The warning remains in the model record, but the gap that it found has been closed. What the lab learned stays, for future models too.`,
          }
        : anomaly.status === "investigating"
          ? {
              mark: "→",
              eyebrow: "FOLLOW-UP COMMISSIONED // TIME PAUSED",
              title: followUpQueued
                ? "Investigation is queued"
                : "Investigation is now in progress",
              badge: followUpQueued ? "Queued" : "Active",
              outcome: followUpQueued ? "Follow-up queued" : "Follow-up underway",
              body: `The lab committed ${formatValuation(investigation.cashCostMillions)} and ${String(investigation.auraCost)} Aura. A dedicated follow-up will report ${investigationTiming}.`,
            }
          : anomaly.status === "dismissed"
            ? {
                mark: "!",
                eyebrow: "WARNING DISMISSED // TIME PAUSED",
                title: "No follow-up will be run",
                badge: "Unresolved",
                outcome: "Warning dismissed",
                body: "The warning remains unresolved. Safety Culture and Internal Candour fell by 5; repeated dismissals bias future internal evaluations.",
              }
            : anomaly.status === "inconclusive"
              ? {
                  mark: "?",
                  eyebrow: "FOLLOW-UP RESULT // TIME PAUSED",
                  title: "Evidence remains inconclusive",
                  badge: "Inconclusive",
                  outcome: "No reliable conclusion",
                  body: `${story.seen} ${story.inconclusive}`,
                }
              : anomaly.status === "confirmed"
                ? {
                    mark: "!",
                    eyebrow: "FOLLOW-UP RESULT // TIME PAUSED",
                    title: "Follow-up complete",
                    badge: "Confirmed",
                    outcome: "Warning reproduced",
                    body: "The warning was reproduced. Treat it as material risk evidence.",
                  }
                : anomaly.status === "resolved"
                  ? {
                      mark: "✓",
                      eyebrow: "FOLLOW-UP RESULT // TIME PAUSED",
                      title: "Follow-up complete",
                      badge: "False alarm",
                      outcome: "The test was wrong, not the model",
                      body: `${story.seen} ${story.falseAlarm} The warning is closed.`,
                    }
                  : {
                      mark: "·",
                      eyebrow: "WARNING RECORD",
                      title: "The warning has moved on",
                      badge: sentence(anomaly.status),
                      outcome: sentence(anomaly.status),
                      body: "The model's page has the latest on this warning.",
                    };

  return (
    <div className="modal-backdrop anomaly-dialog-backdrop">
      <section
        className={`purchase-dialog anomaly-investigation-dialog anomaly-status-${anomaly.status}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="anomaly-investigation-title"
      >
        {anomaly.status === "unresolved" ? (
          <>
            <header className="anomaly-dialog-header">
              <div>
                <p className="eyebrow">
                  {anomaly.hasWaited === true
                    ? "A WARNING THAT HAS WAITED // TIME PAUSED"
                    : seenAgain
                      ? "THE SAME WARNING, SEEN AGAIN // TIME PAUSED"
                      : "EVALUATION ANOMALY // TIME PAUSED"}
                </p>
                <h2 id="anomaly-investigation-title">
                  {model.displayName}: {anomaly.severityLabel.toLowerCase()} warning about{" "}
                  {story.trait.toLowerCase()}
                </h2>
              </div>
              <span>{severity}/100 observed signal</span>
            </header>
            <p className="anomaly-dialog-lede">
              {anomaly.hasWaited === true
                ? `This one has waited for your answer. ${story.seen}`
                : `${story.seen} It is a warning, not a conclusion.`}
            </p>
            {seenAgain ? (
              <p className="anomaly-dialog-meaning">
                <strong>You have paid for an answer before:</strong> it was that the test
                was wrong. A newer test has now seen the same thing. One of the two is
                mistaken.
              </p>
            ) : null}
            <p className="anomaly-dialog-meaning">
              <strong>If it is real:</strong> {story.meaning}
            </p>
            <div className="anomaly-dossier-facts">
              <article>
                <span>
                  {anomaly.observationCount > 1 ? "First seen by" : "Detected by"}
                </span>
                <strong>{report?.displayName ?? "Evaluation evidence"}</strong>
              </article>
              <article>
                <span>{anomaly.observationCount > 1 ? "First seen" : "Observed in"}</span>
                <strong>{formatGameWeek(anomaly.createdAtTick)}</strong>
              </article>
              <article>
                <span>Underlying case</span>
                <strong>
                  {sentence(anomaly.underlyingCase)} · {String(anomaly.observationCount)}{" "}
                  observation{anomaly.observationCount === 1 ? "" : "s"}
                </strong>
              </article>
              <article>
                <span>Signal strength</span>
                <strong>
                  {anomaly.severityLabel} · {String(severity)}/100
                </strong>
                {anomaly.firstSeen === undefined ? null : (
                  <small>
                    {anomaly.firstSeen.label} · {String(anomaly.firstSeen.severity)}/100
                    until a later test saw more of it
                  </small>
                )}
              </article>
            </div>
            <p className="anomaly-severity-note">
              Signal strength measures how unusual and concerning the observed evidence
              was. It is not the probability that the model is unsafe.
            </p>
            <div className="anomaly-decision-grid">
              <article>
                <p className="eyebrow">OPTION A // REDUCE UNCERTAINTY</p>
                <h3>Commission an investigation</h3>
                <p>
                  Investigate for {String(investigation.durationWeeks)} active weeks. The
                  result may confirm, clear, or leave the warning inconclusive.
                  {investigation.clearAnswerChance === undefined
                    ? ""
                    : " Better Evaluation quality makes a clear answer likelier."}
                </p>
                <dl>
                  <div>
                    <dt>Cash</dt>
                    <dd>{formatValuation(investigation.cashCostMillions)}</dd>
                  </div>
                  <div>
                    <dt>Aura</dt>
                    <dd>{String(investigation.auraCost)}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>{String(investigation.durationWeeks)} weeks</dd>
                  </div>
                  <div>
                    <dt>Major project</dt>
                    <dd>1 slot while active</dd>
                  </div>
                  {investigation.clearAnswerChance === undefined ? null : (
                    <div>
                      <dt>Chance of a clear answer</dt>
                      <dd>{clearAnswerLabel(investigation.clearAnswerChance)}</dd>
                    </div>
                  )}
                </dl>
                {investigateValidation.ok ? null : (
                  <small className="evaluation-blocker">
                    {investigateValidation.errors
                      .map((error) => error.message)
                      .join(" · ")}
                  </small>
                )}
                <button
                  className="primary"
                  type="button"
                  autoFocus={investigateValidation.ok && !anomaly.shelved}
                  disabled={!investigateValidation.ok}
                  onClick={() => {
                    // Resolve directly: dispatch and close, rather than
                    // transitioning to a redundant confirmation view.
                    runtime.dispatch(
                      anomalyCommand(view, anomaly.anomalyId, "investigate"),
                    );
                    // Not "decided": if the job is called off, the warning asks again.
                    onLeave();
                  }}
                >
                  {majorProjectActionLabel(
                    view,
                    "Commission investigation",
                    "Add investigation to queue",
                    { weeks: investigation.durationWeeks },
                  )}
                </button>
              </article>
              {anomaly.shelved ? (
                <article className="anomaly-dismiss-choice">
                  <p className="eyebrow">OPTION B // LET IT GATHER DUST</p>
                  <h3>Leave it on the shelf</h3>
                  <p>
                    {model.retiredAs === undefined
                      ? SHELVED_WARNING_NOTE
                      : RETIRED_WARNING_NOTE}
                  </p>
                  <dl>
                    <div>
                      <dt>Cash</dt>
                      <dd>None</dd>
                    </div>
                    <div>
                      <dt>Safety culture</dt>
                      <dd>No change</dd>
                    </div>
                    <div>
                      <dt>The warning</dt>
                      <dd>Stays on the model&apos;s record</dd>
                    </div>
                  </dl>
                  <button className="secondary" type="button" autoFocus onClick={onLeave}>
                    Leave it on the shelf
                  </button>
                </article>
              ) : (
                <article className="anomaly-dismiss-choice">
                  <p className="eyebrow">OPTION B // ACCEPT UNCERTAINTY</p>
                  <h3>Dismiss the warning</h3>
                  <p>
                    Spend nothing and leave the warning unresolved. Each case costs you
                    once. Make a habit of it and your own evaluators start telling you
                    what you would like to hear.
                    {anomaly.severityLabel === "Serious" ||
                    anomaly.severityLabel === "Critical"
                      ? model.isCommercialModel
                        ? " This model is on sale, so somebody may tell the world."
                        : " If this model goes on sale, somebody may tell the world."
                      : ""}
                  </p>
                  <dl>
                    <div>
                      <dt>Cash</dt>
                      <dd>None</dd>
                    </div>
                    <div>
                      <dt>Safety culture</dt>
                      <dd>{anomaly.dismissalAlreadyCounted ? "Already paid" : "−5"}</dd>
                    </div>
                    <div>
                      <dt>Internal candour</dt>
                      <dd>{anomaly.dismissalAlreadyCounted ? "Already paid" : "−5"}</dd>
                    </div>
                    <div>
                      <dt>Safety readings</dt>
                      <dd>Less exact on every model</dd>
                    </div>
                    <div>
                      <dt>Safety Case</dt>
                      <dd>Stays open</dd>
                    </div>
                  </dl>
                  {dismissValidation.ok ? null : (
                    <small className="evaluation-blocker">
                      {dismissValidation.errors.map((error) => error.message).join(" · ")}
                    </small>
                  )}
                  <button
                    className="secondary"
                    type="button"
                    autoFocus={!investigateValidation.ok && dismissValidation.ok}
                    disabled={!dismissValidation.ok}
                    onClick={() => {
                      runtime.dispatch(
                        anomalyCommand(view, anomaly.anomalyId, "dismiss"),
                      );
                      onDecided();
                    }}
                  >
                    Dismiss warning
                  </button>
                </article>
              )}
            </div>
            {anomaly.shelved ? null : <WarningOrder runtime={runtime} view={view} />}
            {anomaly.shelved || anomaly.canWaitWeeks === undefined ? null : (
              <footer className="anomaly-dialog-actions anomaly-later-choice">
                <p>
                  Not ready? The warning stays open and asks again in{" "}
                  {String(anomaly.canWaitWeeks)} weeks.{" "}
                  {anomaly.hasWaited === true
                    ? "It has waited before, and may again, because the lab can't pay for an investigation yet."
                    : "That works once, unless the lab can't pay for an investigation then."}
                </p>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => {
                    runtime.dispatch(anomalyCommand(view, anomaly.anomalyId, "defer"));
                    onLeave();
                  }}
                >
                  Decide later
                </button>
              </footer>
            )}
          </>
        ) : anomaly.status === "confirmed" ? (
          <>
            <p className="eyebrow">
              CONFIRMED WARNING // {story.trait.toUpperCase()} // TIME PAUSED
            </p>
            <h2 id="anomaly-investigation-title">
              {model.displayName}: the warning was real
            </h2>
            <p className="anomaly-dialog-lede">
              {story.seen} {story.confirmed}
            </p>
            {story.realBefore === 0 ? (
              <>
                <p className="anomaly-dialog-meaning">
                  <strong>What this means:</strong> {story.meaning}
                </p>
                <p className="anomaly-dialog-meaning">
                  <strong>What a repair does:</strong> it strengthens the lab&apos;s
                  controls around this weakness and closes the warning. It does not change
                  what the model wants.
                </p>
              </>
            ) : (
              <p className="anomaly-dialog-meaning">
                <strong>Not the first:</strong> {String(story.realBefore)}{" "}
                {story.realBefore === 1 ? "other warning" : "other warnings"} about{" "}
                {story.trait.toLowerCase()} turned out to be real in this lab. A repair
                guards against it. It does not change what the model wants.
              </p>
            )}
            <p className="anomaly-dialog-meaning">
              <strong>If you leave it:</strong> an accident with this model can become a
              catastrophe, and the open warning counts against it at a launch.
            </p>
            <div className="anomaly-dossier-facts">
              <article>
                <span>Cash</span>
                <strong>{formatValuation(investigation.cashCostMillions)}</strong>
              </article>
              <article>
                <span>Aura</span>
                <strong>{String(investigation.auraCost)}</strong>
              </article>
              <article>
                <span>Duration</span>
                <strong>{String(investigation.durationWeeks)} weeks</strong>
              </article>
              <article>
                <span>Major project</span>
                <strong>1 slot while active</strong>
              </article>
              <article>
                <span>Completion</span>
                <strong>{repairGains(investigation)}</strong>
              </article>
            </div>
            {investigateValidation.ok ? null : (
              <small className="evaluation-blocker">
                {investigateValidation.errors.map((error) => error.message).join(" · ")}
              </small>
            )}
            <footer className="anomaly-dialog-actions">
              <button className="secondary" type="button" onClick={onDecided}>
                Not now
              </button>
              <button className="secondary" type="button" onClick={onReviewEvidence}>
                Review model evidence
              </button>
              <button
                className="primary"
                type="button"
                autoFocus
                disabled={!investigateValidation.ok}
                onClick={() => {
                  runtime.dispatch(
                    anomalyCommand(view, anomaly.anomalyId, "investigate"),
                  );
                  onDecided();
                }}
              >
                {majorProjectActionLabel(
                  view,
                  "Commission mitigation",
                  "Add mitigation to queue",
                  { weeks: investigation.durationWeeks },
                )}
              </button>
            </footer>
          </>
        ) : (
          <>
            <header className="anomaly-result-header">
              <div>
                <p className="eyebrow">{resultPresentation.eyebrow}</p>
                <h2 id="anomaly-investigation-title">{resultPresentation.title}</h2>
              </div>
              <span className="anomaly-result-badge">{resultPresentation.badge}</span>
            </header>
            <div className="anomaly-result-card" aria-live="polite">
              <span className="anomaly-result-mark" aria-hidden="true">
                {resultPresentation.mark}
              </span>
              <div>
                <span>Investigation outcome</span>
                <strong>{resultPresentation.outcome}</strong>
                <p>{resultPresentation.body}</p>
              </div>
            </div>
            <div className="anomaly-dossier-facts anomaly-result-facts">
              <article>
                <span>Model</span>
                <strong>{model.displayName}</strong>
              </article>
              <article>
                <span>Source</span>
                <strong>{report?.displayName ?? "Evaluation evidence"}</strong>
              </article>
              <article>
                <span>Detected</span>
                <strong>{formatGameWeek(anomaly.createdAtTick)}</strong>
              </article>
              <article>
                <span>Original signal</span>
                <strong>
                  {anomaly.firstSeen?.label ?? anomaly.severityLabel} ·{" "}
                  {String(anomaly.firstSeen?.severity ?? severity)}/100
                </strong>
                {anomaly.firstSeen === undefined ? null : (
                  <small>
                    A later test saw more of it: {anomaly.severityLabel} ·{" "}
                    {String(severity)}/100
                  </small>
                )}
              </article>
            </div>
            {anomaly.status === "resolved" ? (
              <p className="anomaly-result-note">
                This false alarm is closed. It does not prove the model is safe.
              </p>
            ) : anomaly.status === "inconclusive" ? (
              <p className="anomaly-result-note">
                This warning remains open. The better your Evaluation quality, the
                likelier a clear answer: Safety Practice and Interpretability &amp; Evals
                raise it.
              </p>
            ) : null}
            {anomaly.status === "inconclusive" ? (
              <section
                className="anomaly-retry-quote"
                aria-label="Investigate again quote"
              >
                <p className="eyebrow">INVESTIGATE AGAIN // QUOTE</p>
                <dl>
                  <div>
                    <dt>Cash</dt>
                    <dd>{formatValuation(investigation.cashCostMillions)}</dd>
                  </div>
                  <div>
                    <dt>Aura</dt>
                    <dd>{String(investigation.auraCost)}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>
                      {String(investigation.durationWeeks)} week
                      {investigation.durationWeeks === 1 ? "" : "s"}
                    </dd>
                  </div>
                  <div>
                    <dt>Major project</dt>
                    <dd>1 slot while active</dd>
                  </div>
                  {investigation.clearAnswerChance === undefined ? null : (
                    <div>
                      <dt>Chance of a clear answer</dt>
                      <dd>{clearAnswerLabel(investigation.clearAnswerChance)}</dd>
                    </div>
                  )}
                </dl>
              </section>
            ) : null}
            {anomaly.status === "inconclusive" && !investigateValidation.ok ? (
              <small className="evaluation-blocker">
                Investigate again unavailable:{" "}
                {investigateValidation.errors.map((error) => error.message).join(" · ")}
              </small>
            ) : null}
            <footer className="anomaly-dialog-actions">
              <button className="secondary" type="button" onClick={onReviewEvidence}>
                {anomaly.status === "inconclusive"
                  ? "Review Evaluation quality"
                  : "Review model evidence"}
              </button>
              {anomaly.status === "inconclusive" ? (
                <button
                  className="secondary"
                  type="button"
                  disabled={!investigateValidation.ok}
                  onClick={() => {
                    runtime.dispatch(
                      anomalyCommand(view, anomaly.anomalyId, "investigate"),
                    );
                    onDecided();
                  }}
                >
                  Investigate again
                </button>
              ) : null}
              <button className="primary" type="button" onClick={onResume} autoFocus>
                Continue time
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}

function TrainingProjectMonitor({
  view,
}: {
  readonly view: GameView;
}): ReactElement | null {
  const hasTrainedModel = view.models.cards.length > 0;
  const projects = view.facilities.projects.filter(
    (project) =>
      project.kind === "training" &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
  const telemetry = view.models.trainingTelemetry;
  if (projects.length === 0 && telemetry.curves.length === 0) return null;
  return (
    <section
      className="console-panel training-monitor"
      aria-labelledby="training-monitor-title"
      aria-live="polite"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">
            {hasTrainedModel ? "TRAINING // RUN BY RUN" : "TRAINING // FIRST MODEL"}
          </p>
          <h2 id="training-monitor-title">
            {projects.length === 0
              ? "Training loss history"
              : projects.length === 1
                ? `${hasTrainedModel ? "Successor" : "Initial model"} training: ${
                    projects[0]?.status ?? "active"
                  }`
                : `${String(projects.length)} training runs in flight`}
          </h2>
        </div>
        <span>
          {projects.length === 0
            ? `${String(telemetry.curves.length)} comparable run${telemetry.curves.length === 1 ? "" : "s"}`
            : "Updates each simulation week"}
        </span>
      </header>
      <TrainingLossChart telemetry={telemetry} />
      {projects.length === 0 ? null : (
        <div className="training-project-list">
          {projects.map((project) => (
            <article key={project.projectId}>
              <div>
                <strong>
                  {hasTrainedModel
                    ? `Next ${view.identity.aiName} generation`
                    : `First ${view.identity.aiName} model`}{" "}
                  · {project.displayName}
                </strong>
                <span className={`condition-chip ${project.status}`}>
                  {project.status.toUpperCase()}
                </span>
              </div>
              <p>{project.progressLabel}</p>
              {project.training === undefined ? null : (
                <dl>
                  <div>
                    <dt>
                      {project.status === "queued"
                        ? "GPUs required when active"
                        : "GPUs reserved"}
                    </dt>
                    <dd>
                      {project.training.reservedPhysicalGpus.toLocaleString("en-US")}
                    </dd>
                  </div>
                  <div>
                    <dt>Scale</dt>
                    <dd>{project.training.scaleLabel}</dd>
                  </div>
                  <div>
                    <dt>Run posture</dt>
                    <dd>{project.training.postureLabel}</dd>
                  </div>
                </dl>
              )}
              <small>Capability unknown until completion · launch remains separate</small>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function TrainingOutcomeReport({
  view,
}: {
  readonly view: GameView;
}): ReactElement | null {
  const latest = [...view.facilities.projects]
    .filter(
      (project) =>
        project.kind === "training" &&
        (project.status === "completed" || project.status === "failed"),
    )
    .sort(
      (left, right) =>
        (right.training?.outcomeAtTick ?? right.createdAtTick) -
          (left.training?.outcomeAtTick ?? left.createdAtTick) ||
        // Two runs can finish in one week; report the model that took over.
        Number(right.training?.completedModelId === view.models.currentModelId) -
          Number(left.training?.completedModelId === view.models.currentModelId),
    )[0];
  if (latest?.training === undefined) return null;
  const failed = latest.status === "failed";
  const underperformed = !failed && latest.training.promotedToCurrent === false;
  const capabilityDelta = latest.training.measuredFrontierDelta;
  const completedCard = view.models.cards.find(
    (model) => model.modelId === latest.training?.completedModelId,
  );
  const currentCard = view.models.cards.find((model) => model.isCurrentModel);
  const sinceRetired = completedCard?.retiredAs;
  const copiesStillPublic =
    completedCard !== undefined && onlyPublicCopiesRemain(completedCard);
  const sinceReplaced = completedCard !== undefined && !completedCard.isCurrentModel;
  return (
    <section
      className={`console-panel training-outcome ${
        failed ? "failed" : underperformed ? "underperformed" : "completed"
      }`}
      aria-labelledby="training-outcome-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">PREVIOUS TRAINING OUTCOME</p>
          <h2 id="training-outcome-title">
            {failed ? (
              "Run failed — no model was created"
            ) : underperformed ? (
              <>
                <span className="keep-together">
                  {latest.training.completedModelDisplayName ?? "Successor"}
                </span>{" "}
                underperformed —{" "}
                <span className="keep-together">
                  {latest.training.retainedModelDisplayName ?? "incumbent"}
                </span>{" "}
                retained
              </>
            ) : (
              <>
                <span className="keep-together">
                  {latest.training.completedModelDisplayName ??
                    view.models.cards.at(-1)?.displayName ??
                    "Model"}
                </span>{" "}
                {sinceRetired !== undefined
                  ? `has since been ${copiesStillPublic ? "retired" : sinceRetired}`
                  : sinceReplaced
                    ? "finished training"
                    : "is ready"}
              </>
            )}
          </h2>
        </div>
        <span>
          {latest.training.outcomeAtTick === undefined
            ? latest.status.toUpperCase()
            : `${formatGameWeek(latest.training.outcomeAtTick)} · ${latest.status.toUpperCase()}`}
        </span>
      </header>
      <p>
        {failed
          ? "A terminal checkpoint failed. Cash was spent; the GPUs are free again."
          : underperformed
            ? `The new model tested below ${latest.training.retainedModelDisplayName ?? "the incumbent"}, which remains current.`
            : copiesStillPublic
              ? "The lab destroyed its own copies. The released weights are still public."
              : sinceRetired === "destroyed"
                ? "The lab retired it and destroyed its weights. Only its records remain."
                : sinceRetired === "sealed"
                  ? "The lab sealed it in an archive. Its records remain, but it cannot be used."
                  : sinceReplaced
                    ? currentCard === undefined
                      ? "The lab has no model in service."
                      : `The lab now uses ${currentCard.displayName}.`
                    : currentCard?.deployment.irreversible === true
                      ? "The model is current, and anybody can download its weights."
                      : currentCard !== undefined &&
                          currentCard.deployment.policy !== "internal-only"
                        ? "The model is current, and customers are using it."
                        : "The model is current, but still needs a launch plan."}
      </p>
      {failed || latest.training.capabilityLostToSetbacks === 0 ? null : (
        <p className="training-outcome-loss" role="note">
          Setbacks during the run cost this model about{" "}
          {latest.training.capabilityLostToSetbacks}{" "}
          {latest.training.capabilityLostToSetbacks === 1 ? "point" : "points"} of
          capability. Safer runs and more reliable GPUs make setbacks rarer.
        </p>
      )}
      <div className="training-outcome-details">
        <dl>
          <div>
            <dt>Scale</dt>
            <dd>{latest.training.scaleLabel}</dd>
          </div>
          <div>
            <dt>Run posture</dt>
            <dd>{latest.training.postureLabel}</dd>
          </div>
          {failed ? null : (
            <div>
              <dt>Promotion decision</dt>
              <dd>{underperformed ? "Incumbent retained" : "Promoted to current AI"}</dd>
            </div>
          )}
          {failed || capabilityDelta === undefined ? null : (
            <div>
              <dt>Measured frontier change</dt>
              <dd>
                {capabilityDelta >= 0 ? "+" : ""}
                {capabilityDelta.toFixed(1)}
                {latest.training.measuredTierDelta === undefined
                  ? ""
                  : ` · ${latest.training.measuredTierDelta >= 0 ? "+" : ""}${String(latest.training.measuredTierDelta)} tier`}
              </dd>
            </div>
          )}
        </dl>
        <small>
          {failed
            ? "Scale, posture, engineering, GPU reliability, and luck affect failures."
            : underperformed
              ? "The model remains available for inspection and comparison."
              : sinceRetired !== undefined || sinceReplaced
                ? "Capability tier describes measured competence only."
                : "Capability tier describes measured competence only. Review evaluations before choosing how to launch it."}
        </small>
      </div>
    </section>
  );
}

function TrainingDialog({
  content,
  initialParentModelId,
  onClose,
  onStarted,
  runtime,
  view,
}: {
  readonly content: BrowserContent;
  readonly initialParentModelId?: string;
  readonly onClose: () => void;
  readonly onStarted: () => void;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement {
  const parentOptions = trainingParentOptions(
    view.models.cards,
    view.models.currentModelId,
    initialParentModelId,
  );
  // Parentage is resolved automatically. The former picker implied a strategic
  // choice, but training already defaults to the requested/current eligible
  // checkpoint and falls back to a fresh lineage when every checkpoint is sealed.
  const parentModelId = parentOptions.initialParentModelId;
  // Every generation asks the same questions, so the form opens on the last answers.
  const [lastChoice] = useState(() => lastTrainingChoice(view));
  const [posture, setPosture] = useState<StartTrainingRunCommand["posture"]>(
    lastChoice?.posture ?? "normal",
  );
  // Effective FLOP/s is the actual choice; physical GPUs are a derived reservation.
  const [selectedTeraflops, setSelectedTeraflops] = useState<number>();
  const [durationWeeks, setDurationWeeks] = useState<number>(
    lastChoice?.durationWeeks ??
      (view.meta.labMaturity?.stage === "foundation" ? 12 : TRAINING_DEFAULT_WEEKS),
  );
  const eraGpuTeraflops = view.compute.eraGpuTeraflops;
  const floorTeraflops = TRAINING_MIN_ERA_GPUS * eraGpuTeraflops;
  const maxTeraflops = Math.max(0, view.compute.trainableTeraflops);
  const sliderMinTeraflops = Math.min(floorTeraflops, maxTeraflops);
  const commandFor = (
    teraflops: number,
    chosen: Pick<StartTrainingRunCommand, "posture"> & { readonly durationWeeks: number },
  ) =>
    trainingCommand(view, {
      ...(parentModelId === ""
        ? {}
        : {
            parentModelId: parentModelId as NonNullable<
              Parameters<typeof trainingCommand>[1]["parentModelId"]
            >,
          }),
      posture: chosen.posture,
      durationWeeks: chosen.durationWeeks,
      ...(teraflops <= 0 ? {} : { committedTeraflops: teraflops }),
    });
  const [likeLastTime] = useState(() =>
    lastChoice === undefined
      ? undefined
      : runLikeLastTime(view, (teraflops) => {
          const tried = runtime.validate(commandFor(teraflops, lastChoice));
          return tried.ok ? tried.preview.trainingQuote?.reliability.cleanRun : undefined;
        }),
  );
  const defaultTeraflops =
    likeLastTime !== undefined
      ? likeLastTime.teraflops
      : view.meta.labMaturity?.stage === "foundation"
        ? maxTeraflops
        : Math.min(
            maxTeraflops,
            Math.max(floorTeraflops, TRAINING_DEFAULT_ERA_GPUS * eraGpuTeraflops),
          );
  const committedTeraflops = Math.min(
    maxTeraflops,
    Math.max(sliderMinTeraflops, selectedTeraflops ?? defaultTeraflops),
  );
  // The band is an OUTPUT: what the commitment and the weeks add up to.
  const derivedBand = classifyTrainingRun(
    trainingEraGpuWeeks(committedTeraflops, durationWeeks, eraGpuTeraflops),
  );
  const scaleDefinition = content.training.scales[derivedBand];
  const command = commandFor(committedTeraflops, { posture, durationWeeks });
  const promiseWarning = view.politics.office.promise?.warnings.training;
  const validation = runtime.validate(command);
  const quote = validation.ok ? validation.preview.trainingQuote : undefined;
  const leaves =
    quote === undefined ? undefined : whatARunLeaves(view, quote.reservedPhysicalGpus);
  const isRisky = quote !== undefined && quote.reliability.cleanRun < EVEN_CHANCE;
  const successorContinuity = view.models.successorTrainingContinuity;
  const candidateFrontierForecast =
    quote === undefined
      ? undefined
      : quote.estimatedFrontierCapabilityRange[0] >=
          AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY
        ? {
            tone: "met",
            label: "Forecast clears the threshold",
          }
        : quote.estimatedFrontierCapabilityRange[1] >=
            AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY
          ? {
              tone: "possible",
              label: "Threshold lies inside the forecast",
            }
          : {
              tone: "short",
              label: "Forecast remains below the threshold",
            };
  const candidateOdds =
    quote === undefined
      ? undefined
      : trainingCandidateOdds(
          quote.estimatedFrontierCapabilityRange,
          view.models.genuineCandidateFloor,
        );
  const completedCandidateComponents = view.models.candidateProgramme.components.filter(
    (component) => component.status === "complete",
  ).length;
  const failureCooldownError = validation.ok
    ? undefined
    : validation.errors.find((error) => error.code === "training-failure-cooldown");
  const otherValidationErrors = validation.ok
    ? []
    : validation.errors.filter((error) => error !== failureCooldownError);
  const selectedPosture = trainingPostureDefinition(posture);
  const selectedPostureSummary = trainingPostureSummary(posture);
  const capabilityTierBoundaries = content.capabilityTiers.orderedIds
    .map((id) => content.capabilityTiers.definitions[id])
    .filter((tier): tier is CapabilityTierDefinition => tier !== undefined)
    .sort((left, right) => left.level - right.level);
  const capabilityScience = view.research.capabilityDomains.map((programme) => {
    const influencedCapabilities = Object.entries(
      content.training.capabilityDomainWeights,
    )
      .filter(([, domainWeights]) => (domainWeights[programme.programId] ?? 0) > 0)
      .sort(
        ([, leftWeights], [, rightWeights]) =>
          (rightWeights[programme.programId] ?? 0) -
          (leftWeights[programme.programId] ?? 0),
      )
      .map(([attribute]) => capabilityAttributeLabel(attribute));
    return {
      ...programme,
      influencedCapabilities,
    };
  });
  const selectedScale = scaleDefinition;
  const committedProjects = view.facilities.projects.filter(
    (project) =>
      project.kind !== "crisis" &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
  const run = { weeks: quote?.durationWeeks ?? durationWeeks };
  const willQueue = majorProjectWillQueue(view, run);
  const queueWait = majorProjectWait(view, run);
  const heldSlot = heldSlotNote(view, run);
  return (
    <ModalFocusBoundary onOpen={() => runtime.pause("window")} onEscape={onClose}>
      <div className="modal-backdrop">
        <section
          className="purchase-dialog training-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="training-title"
        >
          <header className="panel-heading training-dialog-header">
            <div>
              <p className="eyebrow">TRAINING CONTROL</p>
              <h2 id="training-title">Authorise a new model generation</h2>
            </div>
            <button type="button" className="secondary" onClick={onClose}>
              Close
            </button>
          </header>
          <section className="training-dialog-overview" aria-label="Live run estimate">
            <span className="training-overview-kicker">LIVE CONFIGURATION</span>
            <div className="training-overview-copy">
              <p className="dialog-intro">
                {view.models.cards.length === 0
                  ? `Train the lab's first ${view.identity.aiName} model. More training FLOP usually yields a stronger model.`
                  : "More training FLOP usually yields a stronger model."}
              </p>
              <MechanicHelp label="Training commitment">
                Training reserves its GPUs until completion. Finished models need a
                managed launch to earn revenue.
              </MechanicHelp>
            </div>
          </section>
          {successorContinuity === undefined ? null : (
            <section
              className="training-parent-card successor-continuity-notice"
              aria-label="Retirement continuity grant"
              role="status"
            >
              <span>RETIREMENT CONTINUITY</span>
              <strong>
                {successorContinuity.status === "consumed"
                  ? "ONE-TIME GRANT CONSUMED"
                  : quote?.successorEfficiencyApplied === true
                    ? `${String(successorContinuity.ratePercent)}% GRANT APPLIED TO THIS QUOTE`
                    : `${String(successorContinuity.ratePercent)}% GRANT HELD`}
              </strong>
              <small>
                {successorContinuity.status === "consumed"
                  ? "The one-use retirement benefit has already been spent on a Product or Frontier run. It cannot stack or be applied again."
                  : quote?.successorEfficiencyApplied === true
                    ? `Retained research ${
                        quote.durationWeeks < quote.unassistedDurationWeeks
                          ? `reduces this run from ${String(quote.unassistedDurationWeeks)} to ${String(quote.durationWeeks)} weeks and lowers its cash cost`
                          : "lowers this run's cash cost. It is too short to get any shorter"
                      }. Authorising the run consumes the grant.`
                    : derivedBand === "prototype"
                      ? "Prototype runs preserve this benefit. The next Product or Frontier run receives the schedule and cash reduction."
                      : "This benefit remains available for the next eligible Product or Frontier run and is consumed when that run starts."}
              </small>
            </section>
          )}
          <div className="training-form">
            <details
              className="training-science-baseline"
              aria-labelledby="training-science-title"
            >
              <summary>
                <div>
                  <span>INHERITED RESEARCH</span>
                  <strong id="training-science-title">Scientific baseline</strong>
                  <small>
                    {capabilityScience
                      .slice()
                      .sort((left, right) => right.level - left.level)
                      .slice(0, 3)
                      .map(
                        (programme) =>
                          `${programme.shortName} L${String(programme.level)}`,
                      )
                      .join(" · ")}
                  </small>
                </div>
                <b>
                  {capabilityScience.length + view.research.safetyPrograms.length}{" "}
                  programmes · inspect levels
                </b>
              </summary>
              <div className="training-science-details">
                <p>
                  Research levels persist across runs and set the scientific baseline
                  inherited by every new model. Training does not spend or reset them.
                </p>
                <div className="training-science-grid">
                  {capabilityScience.map((programme) => (
                    <article
                      key={programme.programId}
                      style={{ borderLeftColor: programme.colour }}
                    >
                      <span>{programme.shortName}</span>
                      <strong>Level {String(programme.level)}</strong>
                      <small>
                        {programme.influencedCapabilities.length === 0
                          ? "Training systems · scaling breakthroughs"
                          : programme.influencedCapabilities.join(" · ")}
                      </small>
                    </article>
                  ))}
                </div>
                <div className="training-safety-baseline">
                  <strong>Safety science also carries into the finished model</strong>
                  <div>
                    {view.research.safetyPrograms.map((programme) => (
                      <span
                        key={programme.programId}
                        style={{ borderLeftColor: programme.colour }}
                      >
                        <b>{safetyResearchRole(programme.programId)}</b>
                        {programme.name} · level {String(programme.level)}
                      </span>
                    ))}
                  </div>
                  <small>
                    Alignment changes future weights. Interpretability improves evidence.
                    Security strengthens containment.
                  </small>
                </div>
              </div>
            </details>
            <section
              className="training-run-builder"
              aria-labelledby="training-run-builder-title"
            >
              <header>
                <div>
                  <span>RUN CONFIGURATOR</span>
                  <strong id="training-run-builder-title">
                    Choose duration, compute and posture
                  </strong>
                </div>
                <div className="training-heading-tools">
                  <b>3 CHOICES</b>
                  <MechanicHelp label="Checkpoint and stretch risk">
                    A failed checkpoint can add time, cash cost, or capability damage; the
                    final checkpoint can lose the run. Difficulty rises by +
                    {view.models.trainingRiskContext.stretchDifficultyPerDoubling} per
                    doubling of compute beyond your best completed run and +
                    {view.models.trainingRiskContext.durationDifficultyPerDoubling} per
                    doubling past {view.models.trainingRiskContext.referenceWeeks} weeks.
                    Completing runs makes later scaling less of a stretch.
                  </MechanicHelp>
                </div>
              </header>
              <p className="training-run-builder-intro">
                {lastChoice === undefined
                  ? "More time and compute increase capability. Extreme runs fail more often."
                  : likeLastTime?.calmer === true
                    ? "Set up like your last run, but on a smaller share of the fleet. The fleet has grown so much that the same share would probably go wrong. Change anything you like."
                    : "Set up like your last run. Change anything you like."}
              </p>
              <div className="training-run-primary-choices">
                <fieldset className="training-choice training-duration-choice">
                  <legend>
                    <span>1</span> Duration
                  </legend>
                  <label className="training-duration-field">
                    <span>Train for</span>
                    <select
                      value={durationWeeks}
                      onChange={(event) => {
                        setDurationWeeks(Number(event.target.value));
                      }}
                    >
                      {Array.from(
                        { length: Math.floor(TRAINING_MAX_WEEKS / 4) },
                        (_, index) => (index + 1) * 4,
                      )
                        .filter(
                          (weeks) =>
                            weeks >= TRAINING_MIN_WEEKS && weeks <= TRAINING_MAX_WEEKS,
                        )
                        .map((weeks) => (
                          <option key={weeks} value={weeks}>
                            {weeks / 4 === 1 ? "1 month" : `${String(weeks / 4)} months`}{" "}
                            ({weeks} weeks)
                          </option>
                        ))}
                    </select>
                  </label>
                  <div className="training-compact-help">
                    <span>Longer runs use more training FLOP.</span>
                    <MechanicHelp label="Training duration">
                      Total training FLOP is compute multiplied by time. Longer runs can
                      produce stronger models but reserve the GPUs for longer.
                    </MechanicHelp>
                  </div>
                </fieldset>
                <fieldset className="training-choice training-flops-commitment">
                  <legend>
                    <span>2</span> Training compute (FLOP/s)
                  </legend>
                  <div className="training-compute-hero">
                    <span>COMMITTED TO THIS RUN</span>
                    <strong>{formatTeraflops(committedTeraflops)}</strong>
                    <b>effective training throughput</b>
                  </div>
                  <input
                    type="range"
                    aria-label="Sustained training compute commitment"
                    min={sliderMinTeraflops}
                    max={maxTeraflops}
                    step={0.001}
                    value={committedTeraflops}
                    onInput={(event) => {
                      setSelectedTeraflops(Number(event.currentTarget.value));
                    }}
                  />
                  <div className="training-flops-scale" aria-hidden="true">
                    <span>MINIMUM RUN · {formatTeraflops(floorTeraflops)}</span>
                    <span>MAX AVAILABLE · {formatTeraflops(maxTeraflops)}</span>
                  </div>
                  <div className="training-flops-readout">
                    <strong>
                      {quote === undefined
                        ? "Total FLOP unavailable"
                        : `~${formatTotalFlop(quote.estimatedTotalFlop)} total`}
                    </strong>
                    <span>
                      {Math.round(
                        view.compute.trainableTeraflops > 0
                          ? (committedTeraflops / view.compute.trainableTeraflops) * 100
                          : 0,
                      )}
                      % of effective unreserved compute
                      {quote === undefined
                        ? ""
                        : ` · ${quote.reservedPhysicalGpus.toLocaleString("en-US")} physical GPUs reserved`}
                    </span>
                  </div>
                  <div className="training-compact-help">
                    <span
                      className={
                        leaves?.stopsSomething === true
                          ? "training-takes-gpus"
                          : undefined
                      }
                    >
                      {leaves?.text ??
                        "Reserved GPUs cannot serve users or conduct research."}
                    </span>
                    <MechanicHelp label="Training compute and GPU reservations">
                      The slider uses currently free effective compute. The required
                      physical GPUs remain reserved until training ends.
                    </MechanicHelp>
                  </div>
                </fieldset>
              </div>
              <fieldset className="training-choice training-choice-cards training-posture-choice">
                <legend>
                  <span>3</span> Training posture
                </legend>
                <div className="training-option-grid">
                  {(["conservative", "normal", "yolo"] as const).map((option) => {
                    const definition = trainingPostureDefinition(option);
                    const summary = trainingPostureSummary(option);
                    return (
                      <label
                        className={`training-option-card ${
                          posture === option ? "selected" : ""
                        }`}
                        key={option}
                      >
                        <input
                          type="radio"
                          name="training-posture"
                          value={option}
                          checked={posture === option}
                          onChange={(event) =>
                            setPosture(
                              event.target.value as StartTrainingRunCommand["posture"],
                            )
                          }
                        />
                        <span>
                          <strong>{definition.displayName}</strong>
                          <small>{summary.headline}</small>
                          <span className="training-posture-effects">
                            {summary.effects.map((effect) => (
                              <b key={effect}>{effect}</b>
                            ))}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <div className="training-compact-help">
                  <span>Posture trades capability against reliability and safety.</span>
                  <MechanicHelp label="Training posture">
                    {selectedPosture.displayName}: {selectedPostureSummary.detail} A
                    completed run is not evidence that the model is safe.
                  </MechanicHelp>
                </div>
              </fieldset>
              <p className="training-run-class" aria-live="polite">
                <span>RUN CLASS</span>
                <strong>{selectedScale?.displayName ?? "—"}</strong>
                <small>{scaleExplanation(derivedBand)}</small>
              </p>
              <section
                className="training-safety-forecast"
                aria-label="Projected intrinsic model safety"
                aria-live="polite"
              >
                <header>
                  <div>
                    <span>INTRINSIC SAFETY FORECAST</span>
                    <strong>PROJECTION · NOT EVALUATED</strong>
                  </div>
                  <MechanicHelp label="How this projection works">
                    Uses current alignment and evaluation research, safety culture,
                    projected capability and posture. The range includes training
                    uncertainty; evaluations provide evidence.
                  </MechanicHelp>
                </header>
                <dl>
                  <div>
                    <dt>
                      Alignment <small>higher is safer</small>
                    </dt>
                    <dd>
                      {quote === undefined
                        ? "—"
                        : formatIntrinsicSafetyRange(
                            quote.intrinsicSafetyForecast.alignment,
                          )}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      Corrigibility <small>higher is safer</small>
                    </dt>
                    <dd>
                      {quote === undefined
                        ? "—"
                        : formatIntrinsicSafetyRange(
                            quote.intrinsicSafetyForecast.corrigibility,
                          )}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      Deceptive intent <small>lower is safer</small>
                    </dt>
                    <dd>
                      {quote === undefined
                        ? "—"
                        : formatIntrinsicSafetyRange(
                            quote.intrinsicSafetyForecast.deceptiveIntent,
                          )}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      Awareness <small>raises exposure</small>
                    </dt>
                    <dd>
                      {quote === undefined
                        ? "—"
                        : formatIntrinsicSafetyRange(
                            quote.intrinsicSafetyForecast.situationalAwareness,
                          )}
                    </dd>
                  </div>
                </dl>
                <p>
                  {quote === undefined
                    ? "Configure a valid run to see the research-based projection."
                    : `Based on current research: Alignment & Control L${String(
                        quote.intrinsicSafetyForecast.basis.alignmentResearchLevel,
                      )} · Interpretability & Evals L${String(
                        quote.intrinsicSafetyForecast.basis.interpretabilityResearchLevel,
                      )} · Safety culture ${quote.intrinsicSafetyForecast.basis.safetyCulture.toFixed(0)} · ${quote.intrinsicSafetyForecast.basis.postureDisplayName}`}
                </p>
              </section>
            </section>
            {quote === undefined ? null : (
              <section
                className="training-reliability-forecast"
                aria-labelledby="training-reliability-title"
              >
                <header>
                  <div>
                    <span>03 / RUN RELIABILITY</span>
                    <strong id="training-reliability-title">
                      What this run is likely to do
                    </strong>
                  </div>
                  <MechanicHelp label="Training reliability">
                    Each checkpoint has a{" "}
                    {reliabilityPercent(quote.reliability.passProbability)} pass chance.
                    The forecast assumes the GPUs stay reserved.
                  </MechanicHelp>
                </header>
                {quote.technicalLead === undefined ? null : (
                  <p className="training-technical-lead">
                    {`Technical lead: ${quote.technicalLead.displayName} · training ${String(quote.technicalLead.trainingSkill)}/5 · +${String(quote.technicalLead.checkpointBonus)} checkpoint strength`}
                  </p>
                )}
                <div className="training-reliability-bar" role="presentation">
                  <i
                    className="clean"
                    style={{ width: `${String(quote.reliability.cleanRun * 100)}%` }}
                  />
                  <i
                    className="setback"
                    style={{ width: `${String(quote.reliability.setback * 100)}%` }}
                  />
                  <i
                    className="lost"
                    style={{ width: `${String(quote.reliability.totalLoss * 100)}%` }}
                  />
                </div>
                <dl className="training-reliability-outcomes">
                  <div>
                    <dt>Finishes cleanly</dt>
                    <dd>{reliabilityPercent(quote.reliability.cleanRun)}</dd>
                  </div>
                  <div>
                    <dt>Delay or capability hit</dt>
                    <dd>{reliabilityPercent(quote.reliability.setback)}</dd>
                  </div>
                  <div className={quote.reliability.totalLoss >= 0.05 ? "danger" : ""}>
                    <dt>Run lost entirely</dt>
                    <dd>{reliabilityPercent(quote.reliability.totalLoss)}</dd>
                  </div>
                </dl>
              </section>
            )}
            {quote === undefined ? null : (
              <section
                className="training-capability-forecast"
                aria-labelledby="training-capability-forecast-title"
              >
                <header>
                  <div>
                    <span>04 / PROJECTED MODEL OUTCOME</span>
                    <strong id="training-capability-forecast-title">
                      Estimated capability range
                    </strong>
                  </div>
                  <div className="training-heading-tools">
                    <b>PLANNING ESTIMATE</b>
                    <MechanicHelp label="Capability forecast">
                      This range uses the selected compute and current capability
                      research. Training variance and checkpoint damage create
                      uncertainty.
                    </MechanicHelp>
                  </div>
                </header>
                <div className="training-capability-forecast-readout">
                  <div>
                    <span>FRONTIER CAPABILITY</span>
                    <strong>
                      {formatCapabilityEstimate(
                        quote.estimatedFrontierCapabilityRange[0],
                      )}
                      –
                      {formatCapabilityEstimate(
                        quote.estimatedFrontierCapabilityRange[1],
                      )}
                    </strong>
                    <small>
                      Central estimate{" "}
                      {formatCapabilityEstimate(quote.estimatedFrontierCapability)}
                    </small>
                  </div>
                  {quote.currentModelComparison === undefined ? (
                    <div className="first-model">
                      <span>CURRENT MODEL</span>
                      <strong>No comparison yet</strong>
                      <small>This would be the lab&apos;s first trained model.</small>
                    </div>
                  ) : (
                    <div
                      className={`comparison ${
                        capabilityForecastComparison(
                          quote.estimatedFrontierCapabilityRange,
                          quote.currentModelComparison.measuredFrontierCapability,
                        ).tone
                      }`}
                    >
                      <span>CURRENT MODEL</span>
                      <strong>
                        {quote.currentModelComparison.displayName} ·{" "}
                        {formatCapabilityEstimate(
                          quote.currentModelComparison.measuredFrontierCapability,
                        )}
                      </strong>
                      <small>
                        {
                          capabilityForecastComparison(
                            quote.estimatedFrontierCapabilityRange,
                            quote.currentModelComparison.measuredFrontierCapability,
                          ).text
                        }
                      </small>
                    </div>
                  )}
                </div>
                <div
                  className="training-capability-scale"
                  role="img"
                  aria-label={[
                    `Estimated Frontier Capability ${formatCapabilityEstimate(
                      quote.estimatedFrontierCapabilityRange[0],
                    )} to ${formatCapabilityEstimate(
                      quote.estimatedFrontierCapabilityRange[1],
                    )} out of 100.`,
                    `Tier boundaries: ${capabilityTierBoundaries
                      .map(
                        (tier) =>
                          `Tier ${String(tier.level)}, ${tier.name}, at ${String(
                            tier.nominalFrontierCapability.min,
                          )}`,
                      )
                      .join("; ")}.`,
                    `Superintelligence candidate eligibility begins at Frontier Capability ${String(
                      AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
                    )}.`,
                  ].join(" ")}
                >
                  <span>0</span>
                  <div>
                    {capabilityTierBoundaries.map((tier) => (
                      <span
                        aria-hidden="true"
                        className={`tier-boundary ${tier.level === 0 ? "first" : ""}`}
                        key={tier.id}
                        style={{
                          left: `${String(tier.nominalFrontierCapability.min)}%`,
                        }}
                        title={`Tier ${String(tier.level)} · ${tier.name} begins at capability ${String(
                          tier.nominalFrontierCapability.min,
                        )}`}
                      >
                        <b>T{tier.level}</b>
                      </span>
                    ))}
                    <span
                      aria-hidden="true"
                      className="candidate-threshold"
                      style={{
                        left: `${String(AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY)}%`,
                      }}
                      title={`Superintelligence candidate eligibility begins at Frontier Capability ${String(
                        AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
                      )}`}
                    >
                      <b>CANDIDATE · {AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY}</b>
                    </span>
                    <i
                      className="forecast-range"
                      style={{
                        left: `${quote.estimatedFrontierCapabilityRange[0]}%`,
                        width: `${Math.max(
                          1,
                          quote.estimatedFrontierCapabilityRange[1] -
                            quote.estimatedFrontierCapabilityRange[0],
                        )}%`,
                      }}
                    />
                    <i
                      className="forecast-midpoint"
                      style={{ left: `${quote.estimatedFrontierCapability}%` }}
                    />
                    {quote.currentModelComparison === undefined ? null : (
                      <i
                        className="current-marker"
                        style={{
                          left: `${quote.currentModelComparison.measuredFrontierCapability}%`,
                        }}
                      />
                    )}
                  </div>
                  <span>100</span>
                </div>
                <div className="training-capability-legend">
                  <span>
                    <i className="forecast-key" /> New-model estimate
                  </span>
                  {quote.currentModelComparison === undefined ? null : (
                    <span>
                      <i className="current-key" /> Current measured capability
                    </span>
                  )}
                  <span>
                    <i className="tier-key" /> T0–T8 tier boundaries
                  </span>
                  <span>
                    <i className="candidate-key" /> Candidate eligibility threshold
                  </span>
                </div>
                <section
                  className="training-candidate-gate"
                  aria-labelledby="training-candidate-gate-title"
                >
                  <header>
                    <div>
                      <span>SUPERINTELLIGENCE CANDIDATE GATE</span>
                      <strong id="training-candidate-gate-title">
                        What this run must clear
                      </strong>
                    </div>
                    <small>
                      These capability thresholds and all four works are the complete
                      candidacy requirements.
                    </small>
                  </header>
                  {view.models.candidateProgramme.declarationCooldown ===
                  undefined ? null : (
                    <div className="training-candidate-cooldown" role="status">
                      <strong>
                        NOMINATIONS PAUSED ·{" "}
                        {
                          view.models.candidateProgramme.declarationCooldown
                            .remainingWeeks
                        }
                        W
                      </strong>
                      <span>
                        You may train and evaluate now. Any qualifying model waits until{" "}
                        {formatGameWeekInText(
                          view.models.candidateProgramme.declarationCooldown.untilTick,
                        )}{" "}
                        to be nominated.{" "}
                        {provenCopyText(
                          view.models.candidateProgramme.declarationCooldown,
                        )}
                      </span>
                    </div>
                  )}
                  <div className="training-candidate-gate-grid">
                    <article className={candidateFrontierForecast?.tone}>
                      <span>FRONTIER CAPABILITY</span>
                      <strong>
                        {AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY}+ required
                      </strong>
                      <small>{candidateFrontierForecast?.label}</small>
                    </article>
                    <article className="pending">
                      <span>CAPABILITY BREADTH</span>
                      <strong>
                        All 7 traits {AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE}+
                      </strong>
                      <small>Confirmed after training; FC alone is not enough.</small>
                    </article>
                    <article
                      className={
                        view.models.candidateProgramme.componentsComplete
                          ? "met"
                          : "pending"
                      }
                    >
                      <span>CANDIDATE PROGRAMME</span>
                      <strong>
                        {completedCandidateComponents}/
                        {view.models.candidateProgramme.components.length} works complete
                      </strong>
                      <small>Complete all four works before declaration.</small>
                    </article>
                    {candidateOdds === undefined ? null : (
                      <article
                        className={`training-candidate-odds ${
                          candidateOdds.low >= 75
                            ? "met"
                            : candidateOdds.high >= 50
                              ? "possible"
                              : "short"
                        }`}
                      >
                        <span>GENUINE SUPERINTELLIGENCE ODDS</span>
                        <strong>
                          {candidateOdds.low === candidateOdds.high
                            ? `${String(candidateOdds.low)}%`
                            : `${String(candidateOdds.low)}–${String(candidateOdds.high)}%`}{" "}
                          if this model qualifies
                        </strong>
                        <small>
                          Fixed for this model and its variants the moment it first
                          qualifies, from its capability then:{" "}
                          {Math.round(
                            superintelligenceProbability(
                              AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
                              view.models.genuineCandidateFloor,
                            ) * 100,
                          )}
                          % at FC {AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY}, 100% at FC
                          100. A later training run gets its own chance.
                        </small>
                      </article>
                    )}
                  </div>
                </section>
              </section>
            )}
          </div>
          <section
            className={`training-operational-summary ${willQueue ? "queued" : ""}`}
            aria-label="Operational commitment"
          >
            <header>
              <span>OPERATIONAL CHECK</span>
              <strong>What authorisation commits</strong>
            </header>
            <dl>
              <div>
                <dt>Project slot</dt>
                <dd>
                  {willQueue
                    ? `Joins the queue${queueWait === undefined ? "" : `, ${queueWait}`}`
                    : "Starts immediately"}
                </dd>
                <small>
                  {view.facilities.capacity.occupiedMajorProjectSlots}/
                  {view.facilities.capacity.majorProjectSlots} slots currently in use
                </small>
              </div>
              {quote === undefined ? null : (
                <>
                  <div>
                    <dt>Reserved hardware</dt>
                    <dd>
                      {Object.entries(quote.reservationGenerationCounts)
                        .map(
                          ([id, count]) =>
                            `${count.toLocaleString("en-US")} ${content.gpuGenerations[id]?.displayName ?? id}`,
                        )
                        .join(", ") ||
                        `${quote.reservedPhysicalGpus.toLocaleString("en-US")} GPUs`}
                    </dd>
                    <small>
                      {leaves?.stopsSomething === true
                        ? leaves.text
                        : "Unavailable to research and serving during training"}
                    </small>
                  </div>
                  <div>
                    <dt>Fleet impact</dt>
                    <dd>
                      {Math.round(
                        view.compute.trainableTeraflops > 0
                          ? (quote.committedTeraflops / view.compute.trainableTeraflops) *
                              100
                          : 0,
                      )}
                      % reserved
                    </dd>
                    <small>For {quote.durationWeeks} weeks</small>
                  </div>
                </>
              )}
            </dl>
            {committedProjects.length === 0 ? null : (
              <details>
                <summary>Inspect current major projects</summary>
                <ul>
                  {committedProjects.map((project) => (
                    <li key={project.projectId}>
                      <strong>{project.displayName}</strong> — {project.status};{" "}
                      {project.progressLabel.toLowerCase()}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
          <footer
            className={`training-dialog-actions ${
              failureCooldownError !== undefined
                ? "training-cooldown-active"
                : isRisky
                  ? "training-risky"
                  : ""
            }`}
          >
            <div>
              <span>
                {failureCooldownError !== undefined
                  ? "TRAINING LOCKED"
                  : !validation.ok
                    ? "CHECK REQUIRED"
                    : isRisky
                      ? "MORE LIKELY TO GO WRONG THAN NOT"
                      : willQueue
                        ? "QUEUED AUTHORISATION"
                        : "READY TO AUTHORISE"}
              </span>
              {quote === undefined ? null : (
                <p className="training-odds-line">
                  Likely FC{" "}
                  {formatCapabilityEstimate(quote.estimatedFrontierCapabilityRange[0])}–
                  {formatCapabilityEstimate(quote.estimatedFrontierCapabilityRange[1])} ·{" "}
                  {reliabilityPercent(quote.reliability.cleanRun)} chance of a clean run ·{" "}
                  {reliabilityPercent(quote.reliability.totalLoss)} chance of losing it
                </p>
              )}
              {failureCooldownError !== undefined ? (
                <p className="training-cooldown-message" role="alert">
                  <strong>Post-failure investigation in progress</strong>
                  <span>{failureCooldownError.message}</span>
                  {otherValidationErrors.length === 0 ? null : (
                    <small>
                      Also blocked:{" "}
                      {otherValidationErrors.map((error) => error.message).join(" · ")}
                    </small>
                  )}
                </p>
              ) : !validation.ok ? (
                <p className="validation-error">
                  {validation.errors.map((error) => error.message).join(" · ")}
                </p>
              ) : willQueue ? (
                <p className="consequence-line">
                  {heldSlot ??
                    "All slots are occupied. This run will join the waiting queue and start automatically when it reaches the front and a slot is free."}
                  {quote === undefined
                    ? ""
                    : ` ${formatValuation(quote.cashCostMillions)} is charged now, not when it starts.`}
                </p>
              ) : (
                <p className="consequence-line">{validation.preview.summary}</p>
              )}
              {promiseWarning === undefined ? null : (
                <p className="office-promise-warning">{promiseWarning}</p>
              )}
            </div>
            <button
              className="primary"
              type="button"
              data-tutorial-target="authorise-training"
              disabled={!validation.ok}
              onClick={() => {
                runtime.dispatch(command);
                onStarted();
              }}
            >
              {majorProjectActionLabel(
                view,
                "Start training run",
                "Add training run to queue",
                run,
              )}
            </button>
          </footer>
        </section>
      </div>
    </ModalFocusBoundary>
  );
}

export function ModelsWorkspace({
  launchRequested = false,
  onLaunchShown,
  content,
  onOpenAnomaly,
  onOpenEvaluations,
  onOpenModels,
  onWorkspaceChange,
  requestedEvaluationWorkspace,
  requestedModelId,
  requestedWorkspace,
  runtime,
  view,
  workspaceMode = "models",
}: {
  readonly content: BrowserContent;
  readonly onOpenAnomaly: (anomalyId: string) => void;
  readonly onOpenEvaluations?: (request?: {
    readonly modelId: string;
    readonly workspace: EvaluationWorkspaceTab;
    readonly anchor?: EvaluationWorkspaceAnchor;
  }) => void;
  readonly onOpenModels?: () => void;
  readonly onWorkspaceChange?: (workspace: ModelWorkspaceTab) => void;
  readonly requestedEvaluationWorkspace?: EvaluationWorkspaceTab;
  readonly requestedModelId?: string;
  readonly requestedWorkspace?: ModelWorkspaceTab;
  /** Open the launch plan at once; the player has just pressed "Configure launch". */
  readonly launchRequested?: boolean;
  readonly onLaunchShown?: () => void;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
  readonly workspaceMode?: ModelsWorkspaceMode;
}): ReactElement {
  const [selectedId, setSelectedId] = useState(
    requestedModelId ?? view.models.currentModelId ?? view.models.cards[0]?.modelId ?? "",
  );
  // Follow canonical model succession unless the player deliberately chose an
  // older model for inspection. Without this, training can promote a new
  // current model while the training and release panels keep targeting the
  // predecessor until some later model-tab interaction updates local state.
  const followsCurrentModel = useRef(
    requestedModelId === undefined || requestedModelId === view.models.currentModelId,
  );
  useEffect(() => {
    const currentModelId = view.models.currentModelId;
    if (
      followsCurrentModel.current &&
      currentModelId !== undefined &&
      selectedId !== currentModelId
    ) {
      setSelectedId(currentModelId);
    }
  }, [selectedId, view.models.currentModelId]);
  const productisationUnlocked =
    view.meta.labMaturity?.features.includes("productisation") ?? true;
  const [evaluationCommissionOpen, setEvaluationCommissionOpen] = useState(
    requestedEvaluationWorkspace === "run",
  );
  const [trainingOpen, setTrainingOpen] = useState(false);
  const [olderModelsShown, setOlderModelsShown] = useState(false);
  const [productisationOpen, setProductisationOpen] = useState(false);
  useEffect(() => {
    if (!launchRequested) return;
    setProductisationOpen(true);
    onLaunchShown?.();
  }, [launchRequested, onLaunchShown]);
  const [confirmingRelease, setConfirmingRelease] = useState<string>();
  const [custodyNotice, setCustodyNotice] = useState<string | undefined>();
  const [nominationModelId, setNominationModelId] = useState<string | undefined>();
  const [retirementModelId, setRetirementModelId] = useState<string | undefined>();
  const [retirementProcedure, setRetirementProcedure] =
    useState<CandidateRetirementProcedureId>("staged-isolated-shutdown");
  const [retirementDisposition, setRetirementDisposition] =
    useState<CandidateRetirementDisposition>("destroy-all-weights");
  const [retirementReviewed, setRetirementReviewed] = useState(false);
  const [retirementConfirmation, setRetirementConfirmation] = useState("");
  // The evaluation start dialog: which rung is choosing its pacing, and the
  // duration currently selected in its dropdown.
  const [evaluationPacingFor, setEvaluationPacingFor] = useState<string | undefined>();
  const [evaluationPacingWeeks, setEvaluationPacingWeeks] = useState<
    number | undefined
  >();
  const [draftReleasePolicies, setDraftReleasePolicies] = useState<
    Partial<Record<string, DeploymentPolicy>>
  >({});
  const [draftProductisationModes, setDraftProductisationModes] = useState<
    Partial<Record<string, ProductisationMode>>
  >({});
  const trainingOutcome = <TrainingOutcomeReport view={view} />;
  const trainingMonitor = <TrainingProjectMonitor view={view} />;
  const inFlightTraining = view.facilities.projects.filter(
    (project) =>
      project.kind === "training" &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
  const firstModelRun = inFlightTraining[0];
  const trainingWaits =
    firstModelRun !== undefined && trainingCouldStartNow(view, firstModelRun);
  const chosen =
    view.models.cards.find((model) => model.modelId === selectedId) ??
    view.models.cards[0];
  // A destroyed or sealed model keeps a dossier but cannot be trained from or
  // launched, so this page works on the current model instead, if there is one.
  const selected =
    workspaceMode === "models" && chosen?.retiredAs !== undefined
      ? (view.models.cards.find(
          (model) => model.modelId === view.models.currentModelId,
        ) ?? chosen)
      : chosen;
  const selectedModelIdForNavigation = selected?.modelId;
  const retirementArtifact = view.models.candidateCustody.artifacts.find(
    (artifact) => artifact.modelId === retirementModelId,
  );
  const nominatedId = view.meta.raceEscalation.playerCandidate?.modelId;
  const nominatedCard = view.models.cards.find(({ modelId }) => modelId === nominatedId);
  const nominationArtifact = view.models.candidateCustody.artifacts.find(
    (artifact) => artifact.modelId === nominationModelId,
  );
  const nominationModel = view.models.cards.find(
    (model) => model.modelId === nominationModelId,
  );
  // The opening credit line still pays for runs, and keeps the insolvency clock off.
  const brokeNow =
    view.finance.balanceMillions < 0 && view.finance.insolvencyClock.active;
  const shelvedWarnings = selected?.anomalies.some((anomaly) => anomaly.shelved) === true;
  const activeEvaluationProjects = view.facilities.projects.filter(
    (project) =>
      project.kind === "evaluation" &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
  useEffect(() => {
    if (
      workspaceMode !== "models" ||
      requestedWorkspace !== "release" ||
      !productisationUnlocked ||
      selectedModelIdForNavigation === undefined
    ) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById("model-release-section")
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    productisationUnlocked,
    requestedWorkspace,
    selectedModelIdForNavigation,
    workspaceMode,
  ]);
  useEffect(() => {
    if (requestedModelId === undefined) {
      if (workspaceMode === "evaluations" && view.models.currentModelId !== undefined) {
        followsCurrentModel.current = true;
        setSelectedId(view.models.currentModelId);
      }
      return;
    }
    followsCurrentModel.current = requestedModelId === view.models.currentModelId;
    setSelectedId(requestedModelId);
  }, [requestedModelId, view.models.currentModelId, workspaceMode]);
  useEffect(() => {
    if (requestedEvaluationWorkspace === "run") {
      setEvaluationPacingFor(undefined);
      setEvaluationPacingWeeks(undefined);
      setEvaluationCommissionOpen(true);
    }
  }, [requestedEvaluationWorkspace]);

  function scrollToModelSection(sectionId: string): void {
    window.requestAnimationFrame(() => {
      document
        .getElementById(sectionId)
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  function selectModel(modelId: string): void {
    followsCurrentModel.current = modelId === view.models.currentModelId;
    setSelectedId(modelId);
  }

  function inspectCustodyArtifact(modelId: string): void {
    selectModel(modelId);
    const destination = candidateCustodyEvidenceDestination("inspect");
    if (workspaceMode === "evaluations") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("evaluation-workflow-panel-overview")
          ?.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    } else {
      onOpenEvaluations?.({ modelId, workspace: destination, anchor: "model" });
    }
  }

  function evaluateCustodyArtifact(modelId: string): void {
    selectModel(modelId);
    const request = modelEvidenceReviewRequest(modelId);
    if (workspaceMode === "evaluations") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("model-safety-case")
          ?.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    } else {
      onOpenEvaluations?.(request);
    }
  }

  function isolateCustodyArtifact(modelId: string): void {
    const command = isolateCandidateArtifactCommand(view, modelId);
    const validation = runtime.validate(command);
    if (!validation.ok) {
      setCustodyNotice(validation.errors.map((error) => error.message).join(" · "));
      return;
    }
    runtime.dispatch(command);
    setCustodyNotice(validation.preview.summary);
  }

  function nominateCustodyArtifact(modelId: string): void {
    // The confirmation surface, not this preliminary click, owns the explicit
    // decision to abandon any in-flight training.
    const command = nominateCandidateCommand(view, modelId, true);
    const validation = runtime.validate(command);
    if (!validation.ok) {
      setCustodyNotice(validation.errors.map((error) => error.message).join(" · "));
      return;
    }
    setNominationModelId(modelId);
    setCustodyNotice(undefined);
  }

  function closeNominationConfirmation(): void {
    setNominationModelId(undefined);
  }

  function confirmCustodyNomination(modelId: string): void {
    const command = nominateCandidateCommand(view, modelId, inFlightTraining.length > 0);
    const validation = runtime.validate(command);
    if (!validation.ok) {
      setCustodyNotice(validation.errors.map((error) => error.message).join(" · "));
      closeNominationConfirmation();
      return;
    }
    runtime.dispatch(command);
    setCustodyNotice(validation.preview.summary);
    closeNominationConfirmation();
  }

  function resolveCustodyIncident(modelId: string): void {
    const command = resolveCandidateIncidentCommand(view, modelId);
    const validation = runtime.validate(command);
    if (!validation.ok) {
      setCustodyNotice(validation.errors.map((error) => error.message).join(" · "));
      return;
    }
    runtime.dispatch(command);
    setCustodyNotice(alarmVerdict(runtime.getView(), modelId));
  }

  function openRetirementControls(modelId: string): void {
    const artifact = view.models.candidateCustody.artifacts.find(
      (candidate) => candidate.modelId === modelId,
    );
    if (
      artifact === undefined ||
      artifact.retirement === undefined ||
      !artifact.legalActions.includes("retire") ||
      artifact.lifecycle === "verified-destroyed" ||
      artifact.lifecycle === "verified-isolated-archive" ||
      artifact.lifecycle === "terminal" ||
      artifact.lifecycle === "escaped" ||
      artifact.lifecycle === "deployed"
    ) {
      setCustodyNotice("This artifact has already completed retirement custody.");
      return;
    }
    selectModel(modelId);
    setRetirementModelId(modelId);
    setRetirementProcedure("staged-isolated-shutdown");
    setRetirementDisposition("destroy-all-weights");
    setRetirementReviewed(false);
    setRetirementConfirmation("");
    setCustodyNotice(undefined);
  }

  function closeRetirementControls(): void {
    setRetirementModelId(undefined);
    setRetirementReviewed(false);
    setRetirementConfirmation("");
  }

  function closeProductisationConfiguration(modelId: string): void {
    setProductisationOpen(false);
    setConfirmingRelease(undefined);
    setDraftReleasePolicies((current) => {
      const next = { ...current };
      delete next[modelId];
      return next;
    });
    setDraftProductisationModes((current) => {
      const next = { ...current };
      delete next[modelId];
      return next;
    });
  }

  function closeEvaluationCommissioning(): void {
    setEvaluationCommissionOpen(false);
    setEvaluationPacingFor(undefined);
    setEvaluationPacingWeeks(undefined);
  }

  function returnToEvaluationPicker(): void {
    setEvaluationPacingFor(undefined);
    setEvaluationPacingWeeks(undefined);
  }

  if (selected === undefined) {
    if (workspaceMode === "evaluations") {
      return (
        <EvaluationWorkspaceIntroduction
          {...(onOpenModels === undefined ? {} : { onOpenModels })}
        />
      );
    }
    return (
      <>
        <ModelWorkspaceCommand
          hasModel={false}
          selectedLabel={`First ${view.identity.aiName} model`}
          selectedMeta="Train a model before preparing a release."
          trainingActionLabel={
            firstModelRun === undefined
              ? "Configure first training run"
              : trainingWaits
                ? "Let it go first"
                : "View training run"
          }
          trainingDetail={
            firstModelRun === undefined
              ? "Create the lab's first internal model."
              : trainingRunDetail(firstModelRun)
          }
          trainingStatus={
            firstModelRun === undefined ? "READY" : firstModelRun.status.toUpperCase()
          }
          trainingTitle={`Train first ${view.identity.aiName} model`}
          onTrainingAction={() => {
            onWorkspaceChange?.("train");
            if (firstModelRun === undefined) {
              setTrainingOpen(true);
            } else if (trainingWaits) {
              letTrainingGoFirst(runtime, firstModelRun.projectId);
            } else {
              scrollToModelSection("model-training-section");
            }
          }}
        />
        <div className="model-unified-training" id="model-training-section">
          <section
            className="console-panel models-workspace empty-model-portfolio"
            aria-labelledby="models-title"
          >
            <header className="panel-heading">
              <div>
                <p className="eyebrow">MODEL OPERATIONS</p>
                <h2 id="models-title">
                  {firstModelRun === undefined
                    ? "No AI trained yet"
                    : firstModelRun.status === "queued"
                      ? `First ${view.identity.aiName} model is queued`
                      : `First ${view.identity.aiName} model is training`}
                </h2>
              </div>
              {firstModelRun === undefined ? null : (
                <span className={`condition-chip ${firstModelRun.status}`}>
                  ONE RUN IN FLIGHT
                </span>
              )}
            </header>
            <p>
              {firstModelRun === undefined
                ? "Authorise the lab's first training run."
                : `${firstModelRun.displayName} must finish before a model enters the portfolio.`}
            </p>
          </section>
          {trainingOutcome}
          {trainingMonitor}
        </div>
        {trainingOpen ? (
          <TrainingDialog
            content={content}
            runtime={runtime}
            view={view}
            onClose={() => setTrainingOpen(false)}
            onStarted={() => setTrainingOpen(false)}
          />
        ) : null}
      </>
    );
  }
  const releasePolicy = selected.deployment.plannedPolicy ?? selected.deployment.policy;
  const nextParentId = trainingParentOptions(
    view.models.cards,
    view.models.currentModelId,
    selected.modelId,
  ).initialParentModelId;
  const nextParent = view.models.cards.find((model) => model.modelId === nextParentId);
  const releaseVisible =
    productisationUnlocked &&
    workspaceMode === "models" &&
    selected.retiredAs === undefined;
  const candidateTraitFloor = Math.min(...Object.values(selected.capability));
  const candidateFrontierMet =
    selected.frontierCapabilityEstimate >= AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY;
  const candidateBreadthMet = Object.values(selected.capability).every(
    (value) => value >= AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE,
  );
  const completedCandidateWorks = view.models.candidateProgramme.components.filter(
    (component) => component.status === "complete",
  ).length;
  const worthListing = modelsWorthListing(
    view.models.cards,
    selected.modelId,
    new Set(
      view.models.candidateCustody.artifacts
        .filter((artifact) => artifact.legalActions.length > 0)
        .map((artifact) => artifact.modelId),
    ),
  );
  const olderModelCount = view.models.cards.length - worthListing.length;
  const shownModels = olderModelsShown ? newestFirst(view.models.cards) : worthListing;
  const candidateWorksMet = view.models.candidateProgramme.componentsComplete;
  const candidateReady = candidateFrontierMet && candidateBreadthMet && candidateWorksMet;
  const releaseDefinition = content.deployment.policies[releasePolicy];
  const releaseIsPlanned = selected.deployment.plannedPolicy !== undefined;
  const hasCompletedProductisation = Object.values(
    selected.deployment.productisationRuns,
  ).some((runs) => runs > 0);
  const selectedProductisationProject = view.facilities.projects.find(
    (project) =>
      project.kind === "productisation" &&
      project.productisation?.modelId === selected.modelId &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
  const productisationLifecycle = selected.deployment.irreversible
    ? "weights-released"
    : selectedProductisationProject?.status === "queued"
      ? "queued"
      : selectedProductisationProject !== undefined
        ? "in-progress"
        : hasCompletedProductisation
          ? "complete"
          : "unconfigured";
  const hasActiveProductisation =
    productisationLifecycle === "queued" || productisationLifecycle === "in-progress";
  const managedLaunch =
    releasePolicy !== "internal-only" && releasePolicy !== "weights-release";
  const launchIsLive = hasCompletedProductisation && !releaseIsPlanned && managedLaunch;
  const isBuildingLaunchPlan = productisationLifecycle === "unconfigured";
  // A prepared model is ready for any audience, so its access stays adjustable:
  // an internal one can still launch, and a live one can be pulled back.
  const isChangingAccess = productisationLifecycle === "complete";
  const canOpenProductisation =
    productisationUnlocked &&
    (isBuildingLaunchPlan || hasActiveProductisation || isChangingAccess);
  const productisationActionLabel =
    productisationLifecycle === "unconfigured"
      ? "Configure launch"
      : productisationLifecycle === "queued"
        ? "Review queued launch"
        : productisationLifecycle === "in-progress"
          ? "Review launch preparation"
          : productisationLifecycle === "weights-released"
            ? "Weights released"
            : managedLaunch
              ? "Change access policy"
              : "Choose access policy";
  const usualLaunch = isBuildingLaunchPlan ? lastLaunchChoice(view) : {};
  const draftReleasePolicy = draftReleasePolicies[selected.modelId] ?? usualLaunch.policy;
  const draftProductisationMode =
    draftProductisationModes[selected.modelId] ?? usualLaunch.mode;
  const previewReleasePolicy = draftReleasePolicy ?? releasePolicy;
  const previewReleaseDefinition = content.deployment.policies[previewReleasePolicy];
  const draftProductisationValidation =
    draftProductisationMode === undefined
      ? undefined
      : runtime.validate(
          productisationCommand(view, selected.modelId, draftProductisationMode),
        );
  const draftLaunchWeeks = draftProductisationValidation?.ok
    ? draftProductisationValidation.preview.productisationQuote?.durationWeeks
    : undefined;
  const draftReleaseValidation =
    draftReleasePolicy === undefined || draftReleasePolicy === releasePolicy
      ? undefined
      : runtime.validate(deploymentCommand(view, selected.modelId, draftReleasePolicy));
  const launchPlanReady =
    isBuildingLaunchPlan &&
    draftReleasePolicy !== undefined &&
    draftProductisationMode !== undefined &&
    (draftReleaseValidation?.ok ?? true) &&
    (draftProductisationValidation?.ok ?? false);
  const launchPlanBlockers = [
    ...(draftReleaseValidation?.ok === false
      ? draftReleaseValidation.errors.map((error) => error.message)
      : []),
    ...(draftProductisationValidation?.ok === false
      ? draftProductisationValidation.errors.map((error) => error.message)
      : []),
  ];
  const openingRequiresManagedLaunch = view.meta.labMaturity?.stage === "product";
  const availableDeploymentPolicies = openingRequiresManagedLaunch
    ? DEPLOYMENT_POLICY_ORDER.filter(
        (policy): policy is "guarded-api" | "open-api" =>
          policy === "guarded-api" || policy === "open-api",
      )
    : DEPLOYMENT_POLICY_ORDER;
  const renderDeploymentPolicy = (policyId: DeploymentPolicy): ReactElement => {
    const policy = content.deployment.policies[policyId];
    const isCurrent = policy.policy === releasePolicy;
    const isDraftSelected = isBuildingLaunchPlan && policy.policy === draftReleasePolicy;
    const isSelected = isBuildingLaunchPlan ? isDraftSelected : isCurrent;
    const command = deploymentCommand(view, selected.modelId, policy.policy);
    const validation = runtime.validate(command);
    const canChoosePolicy = launchPolicyChoiceIsAvailable({
      currentPolicy: isCurrent,
      errorCodes: validation.ok ? [] : validation.errors.map((error) => error.code),
      planIsEditable: isBuildingLaunchPlan || (isChangingAccess && !isCurrent),
      validationOk: validation.ok,
    });
    const awaitingReleaseConfirmation =
      isChangingAccess && policy.irreversible && confirmingRelease === selected.modelId;
    const managed =
      policy.policy !== "internal-only" && policy.policy !== "weights-release";
    const exposure = Math.round(policy.exposure * 100);
    const auraPreview = selected.deployment.auraPreviewByPolicy[policy.policy];
    const thanksNote = weightsThanksNote(auraPreview);
    // What is true of the whole plan is said once above the cards, not on each of them.
    const timingNote = isBuildingLaunchPlan
      ? policy.irreversible
        ? isDraftSelected
          ? "Once you authorise the plan, anybody can download the weights when preparation finishes, for good."
          : "Permanent. Choose it only if you mean to give the weights away."
        : undefined
      : policy.irreversible
        ? isChangingAccess
          ? awaitingReleaseConfirmation
            ? "Confirm to publish the weights now. They cannot be recalled, and they create no managed API demand or serving revenue."
            : "Publishes the weights permanently. This cannot be reversed."
          : "The weights are permanently downloadable and this cannot be reversed."
        : isSelected && !releaseIsPlanned
          ? hasCompletedProductisation
            ? "This is the model's live access policy now."
            : "Active internally now and remains in place after productisation."
          : hasCompletedProductisation
            ? "Changes the live model's access policy immediately."
            : "Activates automatically when productisation finishes.";
    return (
      <article
        key={policy.policy}
        className={`${isSelected ? "selected" : ""} ${
          policy.irreversible ? "critical" : ""
        }`}
      >
        <div className="deployment-policy-card-heading">
          <div>
            <h4>{policy.displayName}</h4>
            <small>
              {isDraftSelected
                ? "CHOSEN FOR THIS PLAN"
                : isCurrent
                  ? releaseIsPlanned
                    ? "CURRENT PLANNED ACCESS"
                    : "CURRENT ACCESS"
                  : policy.irreversible && (isBuildingLaunchPlan || isChangingAccess)
                    ? "IRREVERSIBLE LAUNCH OPTION"
                    : policy.irreversible
                      ? "PERMANENT ACCESS"
                      : isChangingAccess
                        ? "AVAILABLE NOW"
                        : "AVAILABLE PLAN"}
            </small>
          </div>
          <strong>Access risk {exposure}/100</strong>
        </div>
        <p>{deploymentPolicyPurpose(policy.policy)}</p>
        <dl>
          <div>
            <dt>Customer demand</dt>
            <dd>{managed ? `×${policy.marketDemandMultiplier.toFixed(2)}` : "None"}</dd>
          </div>
          <div>
            <dt>Revenue rate</dt>
            <dd>{managed ? `×${policy.revenueMultiplier.toFixed(2)}` : "None"}</dd>
          </div>
          <div>
            <dt>Access risk</dt>
            <dd>{exposure <= 10 ? "Low" : exposure <= 45 ? "Moderate" : "High"}</dd>
          </div>
          <div>
            <dt>Aura award</dt>
            <dd>{deploymentAuraImpact(auraPreview, policy.policy)}</dd>
          </div>
        </dl>
        {thanksNote === undefined ? null : (
          <small className="deployment-policy-timing">{thanksNote}</small>
        )}
        {timingNote === undefined ? null : (
          <small className="deployment-policy-timing">{timingNote}</small>
        )}
        <button
          className={policy.irreversible ? "secondary danger" : "secondary"}
          type="button"
          data-tutorial-target={
            policy.policy === "guarded-api" ? "deployment-guarded-api" : undefined
          }
          disabled={isDraftSelected || !canChoosePolicy}
          title={
            isDraftSelected
              ? "This is Step 1 of the draft launch plan."
              : !isBuildingLaunchPlan && isSelected
                ? "This is the selected release policy."
                : canChoosePolicy && isCurrent
                  ? "Keep the current access policy after release preparation."
                  : validation.ok
                    ? validation.preview.summary
                    : validation.errors.map((error) => error.message).join(" · ")
          }
          onClick={() => {
            if (isBuildingLaunchPlan) {
              setDraftReleasePolicies((current) => ({
                ...current,
                [selected.modelId]: policy.policy,
              }));
              return;
            }
            if (!isChangingAccess || !validation.ok) return;
            if (policy.irreversible && !awaitingReleaseConfirmation) {
              setConfirmingRelease(selected.modelId);
              return;
            }
            runtime.dispatch(command);
            closeProductisationConfiguration(selected.modelId);
          }}
        >
          {isDraftSelected
            ? "Chosen for Step 1"
            : !isBuildingLaunchPlan && isSelected
              ? "Selected"
              : isChangingAccess
                ? policy.irreversible
                  ? awaitingReleaseConfirmation
                    ? "Confirm: release the weights permanently"
                    : "Release the weights…"
                  : policy.policy === "internal-only"
                    ? "Withdraw to internal"
                    : managedLaunch
                      ? "Switch to this access"
                      : "Launch with this access"
                : !isBuildingLaunchPlan
                  ? "Locked with authorised plan"
                  : policy.irreversible
                    ? "Choose permanent release"
                    : isCurrent && policy.policy === "internal-only"
                      ? "Keep internal"
                      : "Choose this plan"}
        </button>
        {isChangingAccess && !isCurrent && !validation.ok ? (
          <small className="evaluation-blocker">
            Unavailable: {validation.errors.map((error) => error.message).join(" · ")}
          </small>
        ) : null}
      </article>
    );
  };
  const lifecycleSummary = selected.deployment.irreversible
    ? "This model's weights have been released permanently. It cannot create managed API demand or serving revenue."
    : selected.isCommercialModel
      ? "The model is launched. Allocate GPUs to customer serving on GPUs & compute to turn demand into revenue."
      : hasActiveProductisation
        ? `${selected.displayName} is being prepared for release. ${releaseDefinition.displayName} will activate automatically when the programme finishes.`
        : hasCompletedProductisation
          ? "Release engineering is complete. Choose a managed access policy below to launch to customers, or keep the model internal."
          : `Next: choose who gets access and how carefully to prepare ${selected.displayName}, then authorise one release programme.`;
  // Launching a weaker model than the one on sale is allowed, and seldom wise.
  const betterOnSale = view.models.cards.find(
    (card) =>
      card.modelId === view.models.commercialModelId &&
      card.modelId !== selected.modelId &&
      card.frontierCapabilityEstimate > selected.frontierCapabilityEstimate,
  );
  // A model that may be superintelligence is for the four works, not for customers.
  const heldCandidate = view.models.candidateCustody.artifacts.some(
    ({ modelId, gone }) => modelId === selected.modelId && !gone,
  );
  const releaseCommandStatus = selected.deployment.irreversible
    ? "WEIGHTS RELEASED"
    : launchIsLive
      ? "LIVE"
      : productisationLifecycle === "queued"
        ? "QUEUED"
        : productisationLifecycle === "in-progress"
          ? "PREPARING"
          : hasCompletedProductisation
            ? "READY"
            : view.models.launchesReopenAtTick !== undefined
              ? "WAITING"
              : betterOnSale === undefined && !heldCandidate
                ? "ACTION REQUIRED"
                : "OPTIONAL";
  const releaseCommandDetail = selected.deployment.irreversible
    ? "This model's weights are permanently public."
    : launchIsLive
      ? `${releaseDefinition.displayName} is live.`
      : productisationLifecycle === "queued"
        ? "The release programme is waiting for a project slot."
        : productisationLifecycle === "in-progress"
          ? "Release preparation is in progress."
          : hasCompletedProductisation
            ? "Release preparation is complete."
            : view.models.launchesReopenAtTick !== undefined
              ? `The lab is still making sure of its last candidate. Launches open again in ${formatGameWeekInText(view.models.launchesReopenAtTick)}.`
              : heldCandidate
                ? `${selected.displayName} may be superintelligence. Every customer makes it harder to keep in, so it can stay internal.`
                : betterOnSale === undefined
                  ? `${selected.displayName} remains internal with no launch plan.`
                  : `${selected.displayName} scores below ${betterOnSale.displayName}, which is on sale. You can leave it internal.`;
  const releaseCommandActionLabel = canOpenProductisation
    ? productisationLifecycle === "unconfigured"
      ? "Configure launch"
      : productisationActionLabel
    : "View launch status";
  return (
    <>
      {workspaceMode === "evaluations" ? (
        <>
          <EvaluationWorkspaceCommand
            activeProjectCount={
              activeEvaluationProjects.filter(
                ({ subjectModelId }) => subjectModelId === selected.modelId,
              ).length
            }
            modelName={selected.displayName}
            modelSummary={`Tier ${String(selected.tier.level)} · capability ${formatCapabilityScore(selected.frontierCapabilityEstimate)}`}
            recordsOnly={selected.retiredAs !== undefined}
            safetyCaseScore={selected.safetyCase.score}
            warningCount={selected.safetyCase.warningSignalsOpen}
            onRunEvaluations={() => {
              setEvaluationPacingFor(undefined);
              setEvaluationPacingWeeks(undefined);
              setEvaluationCommissionOpen(true);
            }}
          />
          <section
            className="console-panel evaluation-model-selector"
            aria-labelledby="evaluation-model-selector-title"
          >
            <div>
              <p className="eyebrow">EVIDENCE TARGET</p>
              <strong id="evaluation-model-selector-title">{selected.displayName}</strong>
              <small>
                Select another model to inspect its evidence without leaving this view.
              </small>
            </div>
            <div className="model-tabs" role="tablist" aria-label="Model portfolio">
              {shownModels.map((model) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={model.modelId === selected.modelId}
                  key={model.modelId}
                  onClick={() => selectModel(model.modelId)}
                >
                  <strong>{model.displayName}</strong>
                  <small>
                    Gen {model.generationIndex + 1} · Tier {model.tier.level} ·{" "}
                    {modelStanding(model).toUpperCase()}
                  </small>
                </button>
              ))}
              {olderModelCount === 0 ? null : (
                <button
                  className="model-tabs-toggle"
                  type="button"
                  aria-expanded={olderModelsShown}
                  onClick={() => setOlderModelsShown((shown) => !shown)}
                >
                  {olderModelsShown
                    ? "Hide older models"
                    : `Show ${String(olderModelCount)} older ${olderModelCount === 1 ? "model" : "models"}`}
                </button>
              )}
            </div>
          </section>
        </>
      ) : null}
      {workspaceMode === "models" ? (
        <ModelWorkspaceCommand
          emptyLabel="NO MODEL IN SERVICE"
          hasModel={selected.retiredAs === undefined}
          {...(onOpenEvaluations === undefined
            ? {}
            : {
                onOpenDossier: () =>
                  onOpenEvaluations({
                    modelId: selected.modelId,
                    workspace: "overview",
                    anchor: "model",
                  }),
              })}
          selectedLabel={selected.displayName}
          selectedMeta={`Generation ${String(selected.generationIndex + 1)} · Tier ${String(
            selected.tier.level,
          )} ${selected.tier.name} · ${
            selected.isCurrentModel
              ? "current internal AI"
              : selected.retiredAs !== undefined
                ? `${retiredModelLabel(selected)}, records kept`
                : selected.promotionStatus === "underperformed"
                  ? "underperforming alternative"
                  : selected.isCommercialModel
                    ? "older model, on sale"
                    : "older model"
          }`}
          trainingActionLabel={
            firstModelRun === undefined
              ? "Configure training"
              : trainingWaits
                ? "Let it go first"
                : "View active run"
          }
          trainingDetail={
            firstModelRun === undefined
              ? view.meta.labBusinessHeld
                ? "A model is nominated, so new training starts when the Deployment Crisis is over."
                : brokeNow
                  ? "A run is paid for when it is ordered, and the lab is below $0. You can still look at what one would cost."
                  : nextParent === undefined
                    ? "No earlier model can be the parent, so this starts a new lineage."
                    : `Train a successor while keeping ${nextParent.displayName}.`
              : trainingRunDetail(firstModelRun)
          }
          trainingStatus={
            firstModelRun !== undefined
              ? firstModelRun.status.toUpperCase()
              : view.meta.labBusinessHeld
                ? "AFTER THE CRISIS"
                : brokeNow
                  ? "NEEDS CASH"
                  : "READY"
          }
          trainingTitle="Train next model"
          {...(releaseVisible
            ? {
                releaseActionLabel: releaseCommandActionLabel,
                releaseDetail: releaseCommandDetail,
                releaseStatus: releaseCommandStatus,
                releaseTitle: "Prepare & launch current model",
                onReleaseAction: () => {
                  onWorkspaceChange?.("release");
                  if (canOpenProductisation) {
                    setProductisationOpen(true);
                  } else {
                    scrollToModelSection("model-release-section");
                  }
                },
              }
            : {})}
          onTrainingAction={() => {
            onWorkspaceChange?.("train");
            if (firstModelRun === undefined) {
              setTrainingOpen(true);
            } else if (trainingWaits) {
              letTrainingGoFirst(runtime, firstModelRun.projectId);
            } else {
              scrollToModelSection("model-training-section");
            }
          }}
        />
      ) : null}
      <CandidateCustodyPanel
        {...(workspaceMode === "models" ? { className: "model-mode-custody" } : {})}
        custody={view.models.candidateCustody}
        {...(view.models.candidateProgramme.declarationCooldown === undefined
          ? {}
          : {
              declarationCooldown: view.models.candidateProgramme.declarationCooldown,
            })}
        formalProgrammeReady={view.models.candidateProgramme.componentsComplete}
        onEvaluate={evaluateCustodyArtifact}
        onIsolate={isolateCustodyArtifact}
        onInspect={inspectCustodyArtifact}
        onNominate={nominateCustodyArtifact}
        onResolveIncident={resolveCustodyIncident}
        onRetire={openRetirementControls}
        selectedModelId={selected.modelId}
        {...(nominatedCard === undefined
          ? {}
          : { nominatedName: nominatedCard.displayName })}
      />
      {nominationArtifact === undefined || nominationModel === undefined ? null : (
        <ModalFocusBoundary
          onOpen={() => runtime.pause("window")}
          onEscape={closeNominationConfirmation}
        >
          <div className="critical-access-backdrop endgame-command-backdrop command-nominate">
            <section
              className="critical-access-dialog endgame-manual-command"
              role="dialog"
              aria-modal="true"
              aria-labelledby="endgame-command-title"
            >
              <CandidateNominationConfirmationContent
                accessLevel={nominationArtifact.currentAccess}
                artifact={nominationArtifact}
                currentTick={view.meta.tick}
                displayName={nominationArtifact.displayName}
                inFlightTraining={inFlightTraining}
                {...(view.endgame.active ? { endgame: view.endgame } : {})}
                {...(nominationArtifact.currentFrontierCapability === undefined
                  ? {}
                  : {
                      measuredFrontierCapability:
                        nominationArtifact.currentFrontierCapability,
                    })}
                trainedAtTick={nominationModel.trainedAtTick}
                onCancel={closeNominationConfirmation}
                onConfirm={() => confirmCustodyNomination(nominationArtifact.modelId)}
              />
            </section>
          </div>
        </ModalFocusBoundary>
      )}
      {custodyNotice === undefined ? null : (
        <p
          className={`candidate-custody-notice${workspaceMode === "models" ? " model-mode-custody-notice" : ""}`}
          role="status"
        >
          {custodyNotice}
        </p>
      )}
      <section
        className="console-panel model-lifecycle-guide"
        id="model-release-section"
        aria-labelledby="model-lifecycle-title"
        hidden={!releaseVisible}
      >
        <header>
          <div>
            <p className="eyebrow">
              {selected.isCurrentModel ? "CURRENT MODEL" : "SELECTED MODEL"} // GUIDED
              RELEASE
            </p>
            <h2 id="model-lifecycle-title">{selected.displayName} launch path</h2>
          </div>
        </header>
        <p className="model-lifecycle-summary">{lifecycleSummary}</p>
        <dl className="release-readiness-strip">
          <div>
            <dt>Product quality</dt>
            <dd>{selected.productQuality.toFixed(0)} / 100</dd>
            <small>Customer appeal and launch readiness</small>
          </div>
          <div>
            <dt>Reliability</dt>
            <dd>{selected.reliability.toFixed(0)} / 100</dd>
            <small>Service stability under sustained use</small>
          </div>
          <div>
            <dt>Access plan</dt>
            <dd>{releaseDefinition.displayName}</dd>
            <small>{releaseIsPlanned ? "Planned policy" : "Current model policy"}</small>
          </div>
          <div>
            <dt>Access risk</dt>
            <dd>{Math.round(selected.deployment.exposure * 100)} / 100</dd>
            <small>Operational exposure from this policy</small>
          </div>
        </dl>
        <ol>
          <li className="complete">
            <span>1</span>
            <div>
              <b>Train</b>
              <small>Creates an internal model. Complete.</small>
            </div>
          </li>
          <li className={hasCompletedProductisation ? "complete" : "current"}>
            <span>2</span>
            <div>
              <b>Prepare release</b>
              <small>
                {hasCompletedProductisation
                  ? "Release engineering complete."
                  : hasActiveProductisation
                    ? "Programme in progress."
                    : "Choose access and engineering below."}
              </small>
            </div>
          </li>
          <li
            className={
              selected.deployment.irreversible || launchIsLive
                ? "complete"
                : hasCompletedProductisation || releaseIsPlanned
                  ? "current"
                  : "upcoming"
            }
          >
            <span>3</span>
            <div>
              <b>Launch</b>
              <small>
                {selected.deployment.irreversible
                  ? "Weights are public."
                  : launchIsLive
                    ? `${releaseDefinition.displayName} is live.`
                    : releaseIsPlanned
                      ? `${releaseDefinition.displayName} is planned.`
                      : "Model remains internal."}
              </small>
            </div>
          </li>
          <li
            className={
              selected.isCommercialModel
                ? "current"
                : selected.deployment.irreversible
                  ? "blocked"
                  : "upcoming"
            }
          >
            <span>4</span>
            <div>
              <b>Serve</b>
              <small>
                {selected.isCommercialModel
                  ? "Allocate serving GPUs on GPUs & compute."
                  : selected.deployment.irreversible
                    ? "No managed serving for released weights."
                    : "Begins after a managed launch."}
              </small>
            </div>
          </li>
        </ol>
      </section>

      {workspaceMode === "models" ? (
        <div className="model-workflow-panel" id="model-training-section">
          <section className="console-panel model-training-actions">
            <header className="panel-heading">
              <div>
                <p className="eyebrow">TRAINING PIPELINE // SELECTED PARENT</p>
                <h2>
                  {nextParent === undefined ? (
                    "Train a new model"
                  ) : (
                    <>
                      Train a successor to{" "}
                      <span className="keep-together">{nextParent.displayName}</span>
                    </>
                  )}
                </h2>
              </div>
              {firstModelRun === undefined ? null : (
                <span className={`condition-chip ${firstModelRun.status}`}>
                  TRAINING {firstModelRun.status.toUpperCase()}
                </span>
              )}
            </header>
            <p>
              Parent: <strong>{nextParent?.displayName ?? "none"}</strong> ·{" "}
              {nextParent === undefined
                ? "starts a new lineage"
                : "retained after training"}
            </p>
          </section>
          {trainingOutcome}
          {trainingMonitor}
        </div>
      ) : null}

      {workspaceMode === "evaluations" ? (
        <section
          className="console-panel models-workspace evaluation-model-dossier"
          id="evaluation-workflow-panel-overview"
          aria-labelledby="models-title"
        >
          <header className="panel-heading">
            <div>
              <p className="eyebrow">MODEL DOSSIER // CAPABILITY, EVIDENCE & RISK</p>
              <h2 id="models-title">{selected.displayName}</h2>
            </div>
            <span>
              {selected.isCurrentModel
                ? "CURRENT INTERNAL AI"
                : selected.retiredAs !== undefined
                  ? `${retiredModelLabel(selected).toUpperCase()} // RECORDS ONLY`
                  : selected.promotionStatus === "underperformed"
                    ? "UNDERPERFORMING ALTERNATIVE"
                    : selected.isCommercialModel
                      ? "OLDER MODEL // ON SALE"
                      : "OLDER MODEL"}
            </span>
          </header>
          <div className="model-dossier-hero">
            <div className="model-dossier-identity">
              <p className="eyebrow">ASSESSED CAPABILITY</p>
              <span>Frontier capability</span>
              <strong>
                {formatCapabilityScore(selected.frontierCapabilityEstimate)}
              </strong>
              <small>{selected.capabilityConfidence} confidence</small>
            </div>
            <div className="model-dossier-tier">
              <span>
                Tier {selected.tier.level} // {selected.tier.name}
              </span>
              <strong>{sentence(selected.tier.progressLabel)}</strong>
              <small>
                Generation {selected.generationIndex + 1} · trained{" "}
                {formatGameWeekInText(selected.trainedAtTick)}
              </small>
            </div>
            <dl>
              <div>
                <dt>Product quality</dt>
                <dd>{selected.productQuality.toFixed(0)} / 100</dd>
              </div>
              <div>
                <dt>Reliability</dt>
                <dd>{selected.reliability.toFixed(0)} / 100</dd>
              </div>
              <div>
                <dt>Access risk</dt>
                <dd>{Math.round(selected.deployment.exposure * 100)} / 100</dd>
              </div>
              <div>
                <dt>Current access</dt>
                <dd>{selected.deployment.displayName}</dd>
              </div>
            </dl>
          </div>
          {selected.safetyCase.warningSignalsOpen > 0 ||
          selected.safetyCase.warningSignalsDismissed > 0 ? (
            <div className="model-dossier-alert">
              <strong>
                {selected.safetyCase.warningSignalsOpen}{" "}
                {shelvedWarnings ? "shelved" : "actionable"} warning{" "}
                {selected.safetyCase.warningSignalsOpen === 1 ? "signal" : "signals"}
                {selected.safetyCase.warningSignalsDismissed > 0
                  ? ` · ${String(selected.safetyCase.warningSignalsDismissed)} dismissed without resolution`
                  : ""}
              </strong>
              <span>
                {selected.safetyCase.warningSignalsOpen > 0
                  ? shelvedWarnings
                    ? SHELVED_WARNING_NOTE
                    : "Investigate actionable signals before treating clean readings as reassuring."
                  : "Dismissed signals remain uncertain and continue to weaken the evidence picture."}
              </span>
            </div>
          ) : null}
          <div
            className={`model-candidate-readiness ${candidateReady ? "met" : "pending"}`}
            role="status"
          >
            <span>CANDIDATE GATE</span>
            <strong>
              {candidateReady
                ? "Capability and programme requirements cleared"
                : !candidateFrontierMet
                  ? `Frontier capability ${formatCapabilityScore(selected.frontierCapabilityEstimate)} / ${String(AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY)}`
                  : !candidateBreadthMet
                    ? `Weakest capability ${formatCapabilityScore(candidateTraitFloor)} / ${String(AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE)}`
                    : `${String(completedCandidateWorks)} / ${String(view.models.candidateProgramme.components.length)} works complete`}
            </strong>
            <small>
              FC {formatCapabilityScore(selected.frontierCapabilityEstimate)} /{" "}
              {String(AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY)} · weakest trait{" "}
              {formatCapabilityScore(candidateTraitFloor)} /{" "}
              {String(AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE)} ·{" "}
              {String(completedCandidateWorks)}/
              {String(view.models.candidateProgramme.components.length)} works
            </small>
          </div>
          <ModelEvidenceProfile
            capabilities={Object.entries(selected.capability).map(([name, estimate]) => ({
              id: name,
              label: capabilityAttributeLabel(name),
              value: estimate,
            }))}
            safetyRows={selected.safetyReadout.rows.map((row) => ({
              id: row.target,
              label: row.label,
              evaluated: row.evaluated,
              tone: row.tone,
              ...(row.minimum === undefined ? {} : { minimum: row.minimum }),
              ...(row.maximum === undefined ? {} : { maximum: row.maximum }),
              ...(row.firstEvaluation === undefined
                ? {}
                : { firstEvaluation: row.firstEvaluation }),
            }))}
            safetyReportCount={selected.safetyReadout.safetyReportCount}
            independentReportCount={selected.safetyReadout.independentCount}
            dismissedAnomalyCount={selected.safetyReadout.anomaliesDismissed}
            safetyAssessment={selected.safetyAssessment}
            safetyPractice={view.models.safetyPractice}
            explainDeceptionMechanics
          />
          {selected.promotionStatus === "underperformed" ? (
            <p className="model-regression-notice">
              UNDERPERFORMING SUCCESSOR // This model completed training but did not
              outperform the incumbent in baseline evaluation, so it was not promoted to
              current AI.
            </p>
          ) : null}
        </section>
      ) : null}

      <section
        className="console-panel model-controls"
        id="model-release-controls"
        aria-labelledby="model-release-controls-title"
        hidden={!releaseVisible}
      >
        <header className="panel-heading">
          <div>
            <p className="eyebrow">CURRENT MODEL // NEXT DECISION</p>
            <h2 id="model-release-controls-title">Launch configuration</h2>
          </div>
          <div className="productisation-heading-actions">
            <span>
              {releaseIsPlanned ? "PLANNED" : "CURRENT"} · {releaseDefinition.displayName}
            </span>
          </div>
        </header>
        <div className="productisation-launcher">
          <div>
            <p className="eyebrow">LAUNCH CONTROL // ONE COMBINED PLAN</p>
            <h3>
              {selected.deployment.irreversible
                ? "Model weights released"
                : productisationLifecycle === "queued"
                  ? "Launch preparation is queued"
                  : productisationLifecycle === "in-progress"
                    ? "Release preparation is underway"
                    : productisationLifecycle === "complete"
                      ? "Release preparation is complete"
                      : "No launch plan authorised"}
            </h3>
            <p>
              {isBuildingLaunchPlan
                ? "Choose access and preparation."
                : productisationLifecycle === "queued"
                  ? "Waiting for a major-project slot."
                  : productisationLifecycle === "in-progress"
                    ? `${releaseDefinition.displayName} plan in progress.`
                    : productisationLifecycle === "complete"
                      ? "Release engineering complete."
                      : "Review launch state."}
            </p>
          </div>
          <dl>
            <div>
              <dt>Access</dt>
              <dd>{releaseDefinition.displayName}</dd>
            </div>
            <div>
              <dt>Preparation</dt>
              <dd>
                {hasActiveProductisation
                  ? (selectedProductisationProject?.productisation?.modeLabel ??
                    (productisationLifecycle === "queued" ? "Queued" : "In progress"))
                  : productisationLifecycle === "complete"
                    ? "Complete"
                    : productisationLifecycle === "weights-released"
                      ? "Permanent release"
                      : "Not configured"}
              </dd>
            </div>
          </dl>
        </div>
        {selected.deployment.irreversible ? (
          <p className="release-irreversible-summary">
            <strong>Permanent release</strong>
            <span>
              Weights have left the building. This policy cannot be reversed and this
              model cannot generate managed serving demand. Train and prepare a successor
              for a paid API.
            </span>
          </p>
        ) : null}
      </section>

      {retirementArtifact?.retirement === undefined ? null : (
        <CandidateRetirementDialog
          displayName={retirementArtifact.displayName}
          plan={retirementArtifact.retirement}
          procedureId={retirementProcedure}
          dispositionId={retirementDisposition}
          reviewed={retirementReviewed}
          confirmationPhrase={retirementArtifact.retirement.confirmationPhrase}
          confirmationText={retirementConfirmation}
          onOpen={() => runtime.pause("window")}
          onClose={closeRetirementControls}
          onProcedureChange={setRetirementProcedure}
          onDispositionChange={setRetirementDisposition}
          onReview={() => {
            const command = configureCandidateRetirementCommand(
              view,
              retirementArtifact.modelId,
              retirementProcedure,
              retirementDisposition,
            );
            const validation = runtime.validate(command);
            if (!validation.ok) {
              setCustodyNotice(
                validation.errors.map((error) => error.message).join(" · "),
              );
              return;
            }
            runtime.dispatch(command);
            setRetirementReviewed(true);
            setCustodyNotice(validation.preview.summary);
          }}
          onChangePacket={() => {
            setRetirementReviewed(false);
            setRetirementConfirmation("");
          }}
          onConfirmationChange={setRetirementConfirmation}
          onTransmit={(order) => {
            const command = transmitCandidateRetirementCommand(
              view,
              retirementArtifact.modelId,
              order,
              retirementProcedure,
              retirementDisposition,
            );
            const validation = runtime.validate(command);
            if (!validation.ok) {
              setCustodyNotice(
                validation.errors.map((error) => error.message).join(" · "),
              );
              return;
            }
            runtime.dispatch(command);
            setCustodyNotice(validation.preview.summary);
            closeRetirementControls();
          }}
        />
      )}

      {workspaceMode === "evaluations" && evaluationCommissionOpen ? (
        <ModalFocusBoundary
          onOpen={() => runtime.pause("window")}
          onEscape={closeEvaluationCommissioning}
        >
          <div className="modal-backdrop evaluation-commission-backdrop">
            <section
              className="purchase-dialog evaluation-commission-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="evaluation-commission-title"
            >
              {evaluationPacingFor === undefined ? (
                <>
                  <header className="panel-heading evaluation-commission-heading">
                    <div>
                      <p className="eyebrow">EVALUATION CONTROL // COMMISSION EVIDENCE</p>
                      <h2 id="evaluation-commission-title">
                        Run evaluations on {selected.displayName}
                      </h2>
                    </div>
                    <button
                      className="secondary"
                      type="button"
                      onClick={closeEvaluationCommissioning}
                    >
                      Close
                    </button>
                  </header>
                  <EvaluationProgrammeOptions
                    content={content}
                    runtime={runtime}
                    selected={selected}
                    view={view}
                    onChoose={(definitionId, durationWeeks) => {
                      if (durationWeeks !== undefined) {
                        runtime.dispatch(
                          evaluationCommand(
                            view,
                            selected.modelId,
                            definitionId,
                            durationWeeks,
                          ),
                        );
                        return;
                      }
                      setEvaluationPacingWeeks(undefined);
                      setEvaluationPacingFor(definitionId);
                    }}
                  />
                </>
              ) : (
                (() => {
                  const definition = content.evaluations.definitions[evaluationPacingFor];
                  const commitment =
                    selected.evaluationCommitments?.[evaluationPacingFor];
                  if (definition === undefined || commitment === undefined) {
                    return (
                      <>
                        <header className="panel-heading evaluation-commission-heading">
                          <div>
                            <p className="eyebrow">EVALUATION CONTROL // UNAVAILABLE</p>
                            <h2 id="evaluation-commission-title">
                              Evaluation configuration unavailable
                            </h2>
                          </div>
                        </header>
                        <button
                          className="secondary"
                          type="button"
                          onClick={() => setEvaluationPacingFor(undefined)}
                        >
                          Back to evaluations
                        </button>
                      </>
                    );
                  }
                  return (
                    <EvaluationPacingStep
                      commitment={commitment}
                      definition={definition}
                      runtime={runtime}
                      selected={selected}
                      view={view}
                      {...(evaluationPacingWeeks === undefined
                        ? {}
                        : { pacingWeeks: evaluationPacingWeeks })}
                      setPacingWeeks={setEvaluationPacingWeeks}
                      onBack={returnToEvaluationPicker}
                      onConfirmed={returnToEvaluationPicker}
                    />
                  );
                })()
              )}
            </section>
          </div>
        </ModalFocusBoundary>
      ) : null}
      {productisationOpen && canOpenProductisation ? (
        <ModalFocusBoundary
          onOpen={() => runtime.pause("window")}
          onEscape={() => closeProductisationConfiguration(selected.modelId)}
        >
          <div className="modal-backdrop productisation-backdrop">
            <section
              className="purchase-dialog productisation-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="productisation-dialog-title"
            >
              <header className="panel-heading productisation-dialog-heading">
                <div>
                  <p className="eyebrow">
                    LAUNCH CONTROL //{" "}
                    {isChangingAccess ? "ACCESS POLICY" : "COMPLETE PLAN"}
                  </p>
                  <h2 id="productisation-dialog-title">
                    {isChangingAccess
                      ? `Choose who can use ${selected.displayName}`
                      : `${isBuildingLaunchPlan ? "Configure" : "Review"} productisation for ${selected.displayName}`}
                  </h2>
                </div>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => closeProductisationConfiguration(selected.modelId)}
                >
                  Close
                </button>
              </header>
              <p className="release-controls-intro">
                {isChangingAccess
                  ? "Release engineering is complete, so a new access policy applies as soon as you choose it."
                  : "Choose the audience and preparation method, then authorise one launch plan."}
              </p>
              <div className="coupled-launch-plan">
                <header className="coupled-launch-plan-heading">
                  <div>
                    <p className="eyebrow">
                      {isChangingAccess
                        ? "PREPARED MODEL // ACCESS ONLY"
                        : "ONE LAUNCH PLAN // BOTH STEPS REQUIRED"}
                    </p>
                    <h3>
                      {isChangingAccess
                        ? "Nothing further to prepare"
                        : usualLaunch.policy !== undefined &&
                            draftReleasePolicy === usualLaunch.policy &&
                            draftProductisationMode === usualLaunch.mode
                          ? "The same plan as last time. Change either step, or go ahead."
                          : "Complete both choices before anything begins"}
                    </h3>
                  </div>
                  {isBuildingLaunchPlan ? (
                    <ol aria-label="Launch plan completion">
                      <li className={draftReleasePolicy === undefined ? "" : "complete"}>
                        1 · Audience{" "}
                        {draftReleasePolicy === undefined ? "not chosen" : "chosen"}
                      </li>
                      <li
                        className={
                          draftProductisationMode === undefined ? "" : "complete"
                        }
                      >
                        2 · Preparation{" "}
                        {draftProductisationMode === undefined ? "not chosen" : "chosen"}
                      </li>
                    </ol>
                  ) : (
                    <strong className="launch-plan-authorised-chip">
                      {isChangingAccess ? "READY" : "PLAN AUTHORISED"}
                    </strong>
                  )}
                </header>
                <section
                  className="release-policy-planner"
                  aria-labelledby="release-policy-title"
                >
                  <header>
                    <div>
                      <p className="eyebrow">
                        {isChangingAccess
                          ? "WHO GETS ACCESS"
                          : "STEP 1 OF 2 // WHO GETS ACCESS"}
                      </p>
                      <h3 id="release-policy-title">
                        {isChangingAccess
                          ? "Choose the access policy"
                          : "Choose the launch policy"}
                      </h3>
                    </div>
                    <strong>
                      {selected.deployment.irreversible
                        ? "PERMANENT"
                        : releaseIsPlanned
                          ? "PLANNED FOR LAUNCH"
                          : hasCompletedProductisation
                            ? "AVAILABLE NOW"
                            : "INTERNAL UNTIL PREPARED"}
                    </strong>
                  </header>
                  <p className="release-policy-intro">
                    {openingRequiresManagedLaunch
                      ? "Choose Guarded API or Open API for the lab's first product."
                      : "Managed access creates customer demand and revenue; internal access does not."}
                    {isBuildingLaunchPlan
                      ? " Nothing begins until you authorise the whole plan below."
                      : ""}
                  </p>
                  <MechanicHelp label="Access risk">
                    Lower scores mean tighter containment. The index measures exposure,
                    not publicity, Aura, or incident probability.
                  </MechanicHelp>
                  <div className="deployment-policy-grid">
                    {availableDeploymentPolicies.map(renderDeploymentPolicy)}
                  </div>
                  <div
                    className={`release-plan-status ${
                      releasePolicy === "internal-only" ? "caution" : ""
                    }`}
                  >
                    <strong>
                      {releaseIsPlanned
                        ? `PLANNED LAUNCH // ${releaseDefinition.displayName}`
                        : `CURRENT ACCESS // ${releaseDefinition.displayName}`}
                    </strong>
                    <p>
                      {releaseIsPlanned
                        ? `${selected.displayName} is still internal. This plan remains editable${
                            hasActiveProductisation
                              ? " while release engineering is underway"
                              : ""
                          } and activates automatically when the programme completes.`
                        : releasePolicy === "internal-only" && hasActiveProductisation
                          ? "Release engineering is underway. Choose managed access to earn serving revenue."
                          : releasePolicy === "internal-only" &&
                              !hasCompletedProductisation
                            ? "Internal access creates no customer demand or serving revenue."
                            : releasePolicy === "internal-only"
                              ? "The model is prepared but internal. Choose a managed public policy to create customer demand and serving revenue."
                              : `${releaseDefinition.displayName} is active now. Its access-risk index is ${String(
                                  Math.round(selected.deployment.exposure * 100),
                                )}/100.`}
                    </p>
                  </div>
                </section>
                {isChangingAccess ? null : (
                  <>
                    <header className="release-decision-heading">
                      <div>
                        <p className="eyebrow">STEP 2 OF 2 // HOW CAREFULLY TO PREPARE</p>
                        <h3>Choose release engineering</h3>
                      </div>
                      <p>
                        {isBuildingLaunchPlan && draftReleasePolicy === undefined
                          ? "Choose Step 1 above, then choose a preparation method here. Neither choice takes effect until the combined plan is authorised."
                          : hasActiveProductisation
                            ? "This complete plan is already authorised and its choices are locked. At completion, "
                            : "Authorising a programme starts the clock. When it finishes, "}
                        {isBuildingLaunchPlan &&
                        draftReleasePolicy === undefined ? null : (
                          <>
                            <strong>{previewReleaseDefinition.displayName}</strong>{" "}
                            {previewReleasePolicy === "internal-only"
                              ? "remains the access policy"
                              : "activates automatically"}
                            .
                          </>
                        )}
                      </p>
                    </header>
                    <div className="productisation-grid">
                      {(
                        Object.keys(
                          content.deployment.productisation,
                        ) as StartProductisationCommand["mode"][]
                      ).map((mode) => {
                        const validation = runtime.validate(
                          productisationCommand(view, selected.modelId, mode),
                        );
                        const quote = validation.ok
                          ? validation.preview.productisationQuote
                          : undefined;
                        const definition = content.deployment.productisation[mode];
                        const isDraftSelected =
                          isBuildingLaunchPlan && draftProductisationMode === mode;
                        const blockers = validation.ok
                          ? []
                          : validation.errors.map((error) => error.message);
                        const plannedExposure = Math.round(
                          previewReleaseDefinition.exposure *
                            (previewReleaseDefinition.irreversible
                              ? 1
                              : Math.min(
                                  selected.deployment.exposureMultiplier,
                                  definition.exposureMultiplier,
                                )) *
                            100,
                        );
                        return (
                          <article
                            key={mode}
                            className={isDraftSelected ? "selected" : ""}
                          >
                            <h3>{definition.displayName}</h3>
                            <p>{productisationPurpose(mode)}</p>
                            <dl>
                              <div>
                                <dt>Base programme</dt>
                                <dd>
                                  {definition.durationWeeks} week
                                  {definition.durationWeeks === 1 ? "" : "s"} ·{" "}
                                  {formatValuation(
                                    view.models.productisationCostMillions[mode],
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt>Release risk</dt>
                                <dd>
                                  {multiplierChange(
                                    definition.exposureMultiplier,
                                    "access risk",
                                  )}{" "}
                                  ·{" "}
                                  {multiplierChange(
                                    definition.incidentDeploymentFactor,
                                    "incident pressure",
                                  )}
                                </dd>
                              </div>
                              {quote === undefined ? null : (
                                <div className="release-engineering-outcome">
                                  <dt>Projected result</dt>
                                  <dd>
                                    Quality {quote.productQualityEstimate.toFixed(0)} ·
                                    reliability {quote.reliabilityEstimate.toFixed(0)}
                                  </dd>
                                  {quote.engineeringBreakdown === undefined ? null : (
                                    <small>
                                      Quality: current{" "}
                                      {selected.productQuality.toFixed(0)} + engineering{" "}
                                      {quote.engineeringBreakdown.productQuality.releaseEngineering.toFixed(
                                        0,
                                      )}
                                      {quote.engineeringBreakdown.productQuality
                                        .flatAdjustment === 0
                                        ? ""
                                        : ` + mode ${quote.engineeringBreakdown.productQuality.flatAdjustment.toFixed(0)}`}
                                      <br />
                                      Reliability: current{" "}
                                      {selected.reliability.toFixed(0)} + engineering{" "}
                                      {quote.engineeringBreakdown.reliability.releaseEngineering.toFixed(
                                        0,
                                      )}
                                      {quote.engineeringBreakdown.reliability
                                        .flatAdjustment === 0
                                        ? ""
                                        : ` + mode ${quote.engineeringBreakdown.reliability.flatAdjustment.toFixed(0)}`}
                                      <br />
                                      Drivers: FC{" "}
                                      {quote.engineeringBreakdown.frontierCapability.toFixed(
                                        0,
                                      )}{" "}
                                      · Optimisation L
                                      {quote.engineeringBreakdown.optimisationResearch.toFixed(
                                        0,
                                      )}{" "}
                                      · experience{" "}
                                      {quote.engineeringBreakdown.launchExperience}/
                                      {quote.engineeringBreakdown.maximumLaunchExperience}{" "}
                                      · {quote.engineeringBreakdown.trainingPosture}{" "}
                                      training
                                    </small>
                                  )}
                                </div>
                              )}
                              <div className="planned-release-outcome">
                                <dt>Access after completion</dt>
                                <dd>
                                  {draftReleasePolicy === undefined &&
                                  isBuildingLaunchPlan
                                    ? "Choose Step 1 to preview the completed launch"
                                    : `${previewReleaseDefinition.displayName} · access risk ${String(
                                        plannedExposure,
                                      )}/100 · ${
                                        previewReleasePolicy === "internal-only" ||
                                        previewReleasePolicy === "weights-release"
                                          ? "no managed demand or revenue"
                                          : `demand ×${previewReleaseDefinition.marketDemandMultiplier.toFixed(
                                              2,
                                            )} · revenue ×${previewReleaseDefinition.revenueMultiplier.toFixed(
                                              2,
                                            )}`
                                      }`}
                                </dd>
                              </div>
                            </dl>
                            {blockers.length === 0 ? null : (
                              <small className="productisation-blocker">
                                Blocked: {blockers.join(" · ")}
                              </small>
                            )}
                            <button
                              className="secondary"
                              type="button"
                              data-tutorial-target={
                                mode === "normal" ? "productisation-normal" : undefined
                              }
                              disabled={
                                !isBuildingLaunchPlan || !validation.ok || isDraftSelected
                              }
                              title={
                                validation.ok
                                  ? validation.preview.summary
                                  : validation.errors
                                      .map((error) => error.message)
                                      .join(" · ")
                              }
                              onClick={() => {
                                if (isBuildingLaunchPlan) {
                                  setDraftProductisationModes((current) => ({
                                    ...current,
                                    [selected.modelId]: mode,
                                  }));
                                }
                              }}
                            >
                              {isDraftSelected
                                ? "Chosen for Step 2"
                                : !isBuildingLaunchPlan
                                  ? "Locked with authorised plan"
                                  : "Choose this plan"}
                            </button>
                          </article>
                        );
                      })}
                    </div>
                    {isBuildingLaunchPlan ? (
                      <section className="launch-plan-authorisation" aria-live="polite">
                        <div>
                          <p className="eyebrow">
                            FINAL REVIEW // AUTHORISE BOTH CHOICES
                          </p>
                          <h3>
                            {draftReleasePolicy === undefined ||
                            draftProductisationMode === undefined
                              ? "Launch plan incomplete"
                              : `${content.deployment.productisation[draftProductisationMode].displayName} + ${content.deployment.policies[draftReleasePolicy].displayName}`}
                          </h3>
                          <dl>
                            <div
                              className={
                                draftReleasePolicy === undefined ? "missing" : ""
                              }
                            >
                              <dt>Step 1 · Audience</dt>
                              <dd>
                                {draftReleasePolicy === undefined
                                  ? "Choose who gets access above"
                                  : content.deployment.policies[draftReleasePolicy]
                                      .displayName}
                              </dd>
                            </div>
                            <div
                              className={
                                draftProductisationMode === undefined ? "missing" : ""
                              }
                            >
                              <dt>Step 2 · Preparation</dt>
                              <dd>
                                {draftProductisationMode === undefined
                                  ? "Choose release engineering above"
                                  : content.deployment.productisation[
                                      draftProductisationMode
                                    ].displayName}
                              </dd>
                            </div>
                          </dl>
                          {launchPlanBlockers.length === 0 ? null : (
                            <p className="productisation-blocker">
                              Blocked: {launchPlanBlockers.join(" · ")}
                            </p>
                          )}
                          <p>
                            Nothing is charged, scheduled, or changed until this single
                            button is pressed.
                          </p>
                          {draftReleasePolicy === "weights-release" ? (
                            <p className="warning-copy">
                              Permanent release: after preparation finishes, the weights
                              become downloadable, cannot be recalled, and create no
                              managed API demand or serving revenue.
                            </p>
                          ) : null}
                        </div>
                        {selected.deployment.launchCandidateWarning ===
                        undefined ? null : (
                          <p className="office-promise-warning">
                            {selected.deployment.launchCandidateWarning}
                          </p>
                        )}
                        {selected.deployment.launchPromiseWarning === undefined ? null : (
                          <p className="office-promise-warning">
                            {selected.deployment.launchPromiseWarning}
                          </p>
                        )}
                        <button
                          className={
                            draftReleasePolicy === "weights-release"
                              ? "primary danger"
                              : "primary"
                          }
                          type="button"
                          data-tutorial-target="productisation-authorise"
                          disabled={!launchPlanReady}
                          onClick={() => {
                            if (
                              draftReleasePolicy === undefined ||
                              draftProductisationMode === undefined
                            ) {
                              return;
                            }
                            if (
                              launchPolicyNeedsDispatch(draftReleasePolicy, releasePolicy)
                            ) {
                              runtime.dispatch(
                                deploymentCommand(
                                  view,
                                  selected.modelId,
                                  draftReleasePolicy,
                                ),
                              );
                            }
                            runtime.dispatch(
                              productisationCommand(
                                view,
                                selected.modelId,
                                draftProductisationMode,
                              ),
                            );
                            closeProductisationConfiguration(selected.modelId);
                          }}
                        >
                          {draftReleasePolicy === undefined ||
                          draftProductisationMode === undefined
                            ? "Complete both steps to authorise"
                            : draftReleasePolicy === "weights-release"
                              ? majorProjectActionLabel(
                                  view,
                                  "Authorise preparation & permanent release",
                                  "Queue preparation & permanent release",
                                  { weeks: draftLaunchWeeks },
                                )
                              : majorProjectActionLabel(
                                  view,
                                  "Authorise this complete launch plan",
                                  "Add complete launch plan to queue",
                                  { weeks: draftLaunchWeeks },
                                )}
                        </button>
                      </section>
                    ) : (
                      <section className="launch-plan-in-progress">
                        <p className="eyebrow">COMBINED LAUNCH PLAN</p>
                        <h3>
                          {hasActiveProductisation
                            ? `Release preparation underway · ${releaseDefinition.displayName}`
                            : hasCompletedProductisation
                              ? `Release prepared · ${releaseDefinition.displayName}`
                              : releaseDefinition.displayName}
                        </h3>
                        <p>
                          The preparation choice has already been authorised. The audience
                          shown above is the access policy paired with this model.
                        </p>
                      </section>
                    )}
                  </>
                )}
              </div>
            </section>
          </div>
        </ModalFocusBoundary>
      ) : null}

      <section
        className="console-panel evaluation-workspace"
        id="model-safety-case"
        role="region"
        aria-labelledby="model-evaluation-title"
        hidden={workspaceMode !== "evaluations"}
      >
        <header className="panel-heading">
          <div>
            <p className="eyebrow">SAFETY CASE // OPERATIONAL READINESS</p>
            <h2 id="model-evaluation-title">Model & safety</h2>
          </div>
          <span>Coverage ≠ safety</span>
        </header>
        <>
          <div className="evaluation-priority-strip">
            <article
              className={
                selected.safetyCase.warningSignalsOpen > 0 && !shelvedWarnings
                  ? "urgent"
                  : ""
              }
            >
              <span>
                {shelvedWarnings
                  ? "Shelved warning signals"
                  : "Actionable warning signals"}
              </span>
              <strong>{selected.safetyCase.warningSignalsOpen}</strong>
              <small>
                {selected.safetyCase.warningSignalsOpen > 0
                  ? shelvedWarnings
                    ? "On the shelf · no answer needed"
                    : selected.anomalies.some(warningNeedsDecision)
                      ? "Decide what to do about each one"
                      : "The team is already on it"
                  : selected.safetyCase.warningSignalsDismissed > 0
                    ? `${String(selected.safetyCase.warningSignalsDismissed)} dismissed · uncertainty remains`
                    : "No unresolved signals"}
              </small>
            </article>
            <article>
              <div className="status-card-heading">
                <span>Safety Case</span>
                <MechanicHelp label="Safety Case">
                  Evidence coverage, not a safety score. More coverage narrows what the
                  lab knows; it does not make unsafe weights safe.
                </MechanicHelp>
              </div>
              <strong>{selected.safetyCase.score.toFixed(0)} / 100</strong>
              <small>{selected.safetyCase.label} coverage · not a safety verdict</small>
            </article>
            <article>
              <span>Completed reports</span>
              <strong>{selected.evaluations.length}</strong>
              <small>
                {selected.safetyReadout.independentCount} independently commissioned
              </small>
            </article>
          </div>
        </>
        {/* Here on every model's page while it is on, or nobody finds how to stop it. */}
        {view.models.safetyPractice.alwaysInvestigateWarnings ||
        selected.anomalies.length > 0 ? (
          <WarningOrder runtime={runtime} view={view} />
        ) : null}
        {activeEvaluationProjects.length === 0 ? null : (
          <div className="active-evaluation-list" aria-live="polite">
            <strong>Evaluation work in progress</strong>
            {activeEvaluationProjects.map((project) => {
              const elapsed =
                project.startedAtTick === undefined
                  ? 0
                  : Math.max(0, view.meta.tick - project.startedAtTick);
              return (
                <article key={project.projectId}>
                  <div>
                    <b>
                      {project.displayName}
                      {project.subjectLabel === undefined
                        ? ""
                        : ` · ${project.subjectLabel}`}
                    </b>
                    <span>{project.status}</span>
                  </div>
                  <progress
                    max={project.expectedDurationWeeks}
                    value={Math.min(elapsed, project.expectedDurationWeeks)}
                    aria-label={`${project.displayName} schedule`}
                  />
                  <small>
                    {project.status === "queued"
                      ? project.progressLabel
                      : `${String(Math.min(elapsed, project.expectedDurationWeeks))} of ${String(project.expectedDurationWeeks)} scheduled weeks`}
                  </small>
                </article>
              );
            })}
          </div>
        )}
        {selected.anomalies.length === 0 ? null : (
          <section className="anomaly-tracker" aria-labelledby="anomaly-tracker-title">
            <header>
              <div>
                <p className="eyebrow">WARNING SIGNALS // MODEL RECORD</p>
                <h3 id="anomaly-tracker-title">Anomaly tracker</h3>
              </div>
              <span>{selected.anomalies.length} detected</span>
            </header>
            <p>
              {shelvedWarnings
                ? "Kept on record, in case you ever use this model again."
                : "Severity 70+ raises incident risk; three unresolved signals force review."}
            </p>
            <div>
              {[...selected.anomalies]
                .sort((left, right) => right.createdAtTick - left.createdAtTick)
                .map((anomaly) => {
                  const report = selected.evaluations.find(
                    (candidate) => candidate.evaluationId === anomaly.sourceEvaluationId,
                  );
                  const story = warningStory(view, anomaly);
                  const outcome =
                    anomaly.status === "mitigated"
                      ? {
                          label: "WARNING MITIGATED",
                          summary:
                            "The reproduced failure path was repaired. The warning remains part of the historical record.",
                          background: "#e7f7ef",
                          border: "#45c27a",
                          text: "#195c38",
                        }
                      : anomaly.status === "mitigating"
                        ? {
                            label:
                              anomaly.actionProjectStatus === "queued"
                                ? "MITIGATION QUEUED"
                                : "MITIGATION IN PROGRESS",
                            summary:
                              anomaly.actionProjectStatus === "queued"
                                ? "The remediation is waiting for a major-project slot."
                                : "A dedicated team is repairing the confirmed failure path.",
                            background: "#e9f5ff",
                            border: "#4aa3df",
                            text: "#174e73",
                          }
                        : anomaly.status === "confirmed"
                          ? {
                              label: "WARNING REPRODUCED",
                              summary:
                                "The follow-up reproduced a credible version of this signal. Treat it as real risk evidence, not proof of the model's overall intentions.",
                              background: "#fff0e8",
                              border: "#ff7a3d",
                              text: "#8f2f12",
                            }
                          : anomaly.status === "resolved"
                            ? {
                                label: "FALSE ALARM IDENTIFIED",
                                summary:
                                  "The follow-up traced this signal to an evaluation artefact. The warning is closed, but the model is not thereby proven safe.",
                                background: "#e7f7ef",
                                border: "#45c27a",
                                text: "#195c38",
                              }
                            : anomaly.status === "inconclusive"
                              ? {
                                  label: "FOLLOW-UP INCONCLUSIVE",
                                  summary:
                                    "The follow-up could not confirm or clear this warning. It remains open; improve Evaluation quality before investigating again.",
                                  background: "#fff8dc",
                                  border: "#d8aa2d",
                                  text: "#694f08",
                                }
                              : anomaly.status === "investigating"
                                ? {
                                    label:
                                      anomaly.actionProjectStatus === "queued"
                                        ? "INVESTIGATION QUEUED"
                                        : "INVESTIGATION IN PROGRESS",
                                    summary:
                                      anomaly.actionProjectStatus === "queued"
                                        ? "The follow-up is waiting for a major-project slot."
                                        : "Dedicated follow-up work is underway. Its conclusion will appear here when complete.",
                                    background: "#e9f5ff",
                                    border: "#4aa3df",
                                    text: "#174e73",
                                  }
                                : anomaly.status === "dismissed"
                                  ? {
                                      label: "DISMISSED — UNCERTAINTY REMAINS",
                                      summary:
                                        "The lab chose not to pursue this signal. No conclusion was reached, so it remains unresolved in the Safety Case.",
                                      background: "#fff8dc",
                                      border: "#d8aa2d",
                                      text: "#694f08",
                                    }
                                  : anomaly.shelved
                                    ? {
                                        label: "ON THE SHELF",
                                        summary: SHELVED_WARNING_NOTE,
                                        background: "#e9f5ff",
                                        border: "#4aa3df",
                                        text: "#174e73",
                                      }
                                    : anomaly.waitsForFunds === true
                                      ? {
                                          label: "WAITING FOR THE MONEY",
                                          summary: `Your standing order looks into this as soon as the lab has ${formatValuation(anomaly.actionQuote.cashCostMillions)} and ${String(anomaly.actionQuote.auraCost)} Aura.`,
                                          background: "#e9f5ff",
                                          border: "#4aa3df",
                                          text: "#174e73",
                                        }
                                      : {
                                          label:
                                            anomaly.asksAgainInWeeks === undefined
                                              ? "INVESTIGATION NEEDED"
                                              : "PUT OFF",
                                          summary:
                                            anomaly.asksAgainInWeeks === undefined
                                              ? "This warning has not yet been investigated. It is evidence worth checking, not a conclusion."
                                              : `You said you would decide later. The warning asks again in ${String(anomaly.asksAgainInWeeks)} week${anomaly.asksAgainInWeeks === 1 ? "" : "s"}.`,
                                          background: "#fff4eb",
                                          border: "#ff8b4a",
                                          text: "#7c3514",
                                        };
                  return (
                    <article
                      className={`anomaly-card ${anomaly.severityLabel.toLowerCase()}`}
                      key={anomaly.anomalyId}
                    >
                      <div
                        className="anomaly-outcome"
                        role="status"
                        style={
                          {
                            "--anomaly-outcome-background": outcome.background,
                            "--anomaly-outcome-border": outcome.border,
                            "--anomaly-outcome-text": outcome.text,
                          } as CSSProperties
                        }
                      >
                        <strong>{outcome.label}</strong>
                        <p>{outcome.summary}</p>
                      </div>
                      <div>
                        <span>{anomaly.severityLabel} signal</span>
                        <strong>{story.trait}</strong>
                        <p className="anomaly-card-story">
                          {story.seen}
                          {anomaly.status === "resolved" ? ` ${story.falseAlarm}` : ""}
                          {anomaly.status === "confirmed" ? ` ${story.meaning}` : ""}
                        </p>
                        <small>
                          {report?.displayName ?? "Evaluation"} ·{" "}
                          {formatGameWeek(anomaly.createdAtTick)} ·{" "}
                          {String(anomaly.observationCount)} observation
                          {anomaly.observationCount === 1 ? "" : "s"} ·{" "}
                          {(anomaly.status === "investigating" ||
                            anomaly.status === "mitigating") &&
                          anomaly.investigationDueAtTick !== undefined
                            ? `${anomaly.status === "mitigating" ? "mitigation" : "investigation"} due in ${weekCount(Math.max(0, anomaly.investigationDueAtTick - view.meta.tick))}`
                            : sentence(anomaly.status)}
                        </small>
                      </div>
                      {anomaly.status === "unresolved" ||
                      anomaly.status === "inconclusive" ||
                      anomaly.status === "confirmed" ? (
                        <button
                          className="secondary"
                          type="button"
                          onClick={() => onOpenAnomaly(anomaly.anomalyId)}
                        >
                          {anomaly.status === "confirmed"
                            ? "Mitigate warning"
                            : anomaly.status === "inconclusive"
                              ? "Review follow-up"
                              : anomaly.shelved
                                ? "Look at warning"
                                : "Decide response"}
                        </button>
                      ) : anomaly.status === "dismissed" && !anomaly.shelved ? (
                        <button
                          className="secondary"
                          type="button"
                          disabled={
                            !runtime.validate(
                              anomalyCommand(view, anomaly.anomalyId, "investigate"),
                            ).ok
                          }
                          onClick={() =>
                            runtime.dispatch(
                              anomalyCommand(view, anomaly.anomalyId, "investigate"),
                            )
                          }
                        >
                          Look into it after all ·{" "}
                          {formatValuation(anomaly.actionQuote.cashCostMillions)}
                        </button>
                      ) : (
                        <span className="anomaly-status">
                          {anomaly.status === "investigating" ||
                          anomaly.status === "mitigating"
                            ? `${anomaly.status === "mitigating" ? "Mitigation" : "Investigation"} running`
                            : sentence(anomaly.status)}
                        </span>
                      )}
                    </article>
                  );
                })}
            </div>
          </section>
        )}
      </section>
      {trainingOpen ? (
        <TrainingDialog
          content={content}
          initialParentModelId={selected.modelId}
          runtime={runtime}
          view={view}
          onClose={() => setTrainingOpen(false)}
          onStarted={() => setTrainingOpen(false)}
        />
      ) : null}
    </>
  );
}
