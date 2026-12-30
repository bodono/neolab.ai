import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  formatGameWeekInText,
  formatValuation,
  type CapabilityChallengeId,
  type CapabilityVerifierId,
  type ChooseDeploymentModeCommand,
} from "@neolab/sim/public";

import {
  candidateSafetyResponseCommand,
  capabilityProofCommand,
  choosePostRetirementPathCommand,
  configureCandidateRetirementCommand,
  deploymentModeCommand,
  enterFinalReviewCommand,
  isolateCandidateArtifactCommand,
  nominateCandidateCommand,
  pressureCollisionCommand,
  resolveCandidateIncidentCommand,
  transmitCandidateRetirementCommand,
  transmitDeploymentCommand,
} from "../../app/command-builders.ts";
import type { BrowserGameRuntime, GameView } from "../../runtime/index.ts";
import {
  ModelEvidenceProfile,
  type SafetyProfileReading,
} from "../models/model-evidence-profile.tsx";
import { ModelSafetyAtAGlance } from "../models/model-safety-at-a-glance.tsx";
import { formatCapabilityScore } from "../models/capability-format.ts";
import { ModalFocusBoundary } from "../overlays/modal-focus-boundary.tsx";
import { TypedOrder, typedOrderMatches } from "../overlays/typed-order.tsx";
import { alarmVerdict } from "./alarm-verdict.ts";
import { CandidateAlarmPanel } from "./candidate-alarm-panel.tsx";
import {
  CandidateNominationConfirmationContent,
  lineageFindingDetail,
  lineageFindingTitle,
  ConfirmationDecisionContext,
} from "./candidate-nomination-confirmation.tsx";
import {
  CandidateRetirementDialog,
  DEFAULT_RETIREMENT_DISPOSITION,
  DEFAULT_RETIREMENT_PROCEDURE,
  type CandidateRetirementDisposition,
  type CandidateRetirementProcedureId,
} from "./candidate-retirement-dialog.tsx";
import { ControlRiskLegend, controlRiskText } from "./control-risk.tsx";
import { RouteComparison, routeCardId } from "./route-comparison.tsx";
import { isDisputedClaim } from "./disputed-claim.ts";
import { AnswerEffects } from "./answer-effects.tsx";
import { FourAnswers } from "./four-answers.tsx";
import { LaunchStakes } from "./launch-stakes.tsx";
import { CandidateComparison } from "./candidate-comparison.tsx";
import { MoratoriumForecast } from "./moratorium-forecast.tsx";
import { pressureWeeksText } from "./pressure-decision-dialog.tsx";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
type StageActions = ActiveEndgame["stageActions"];
type ActivationActions = Extract<StageActions, { readonly kind: "candidate-activation" }>;
type ActivationDossier = ActivationActions["options"][number]["safetyDossier"];
type ProofActions = Extract<StageActions, { readonly kind: "confirmation" }>;
type CandidateDossier = Extract<
  StageActions,
  { readonly kind: "evidence-sprint" }
>["dossier"];
type ProofCombination = ProofActions["combinations"][number];
type RouteAction = NonNullable<
  Extract<
    StageActions,
    { readonly kind: "final-review" }
  >["deploymentModesByProgramme"][string]
>[number];
type RolloutAction = Extract<StageActions, { readonly kind: "rollout" }>;

const ROLLOUT_BEATS = [
  "authorisation",
  "first-operation",
  "stress-collision",
  "demonstration",
  "settlement",
] as const;

const PRE_COMMAND_KINDS = new Set<StageActions["kind"]>([
  "confirmation",
  "evidence-sprint",
  "pressure-collision",
  "final-review",
  "rollout",
  "retirement-attempt",
]);

function formatCost(option: {
  readonly durationWeeks: number;
  readonly cashCostMillions: number;
  readonly auraCost: number;
}): string {
  return [
    option.durationWeeks === 0
      ? "Immediate"
      : `${String(option.durationWeeks)} week${option.durationWeeks === 1 ? "" : "s"}`,
    option.cashCostMillions > 0 ? formatValuation(option.cashCostMillions) : "",
    option.auraCost > 0 ? `${String(option.auraCost)} Aura` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function humanLabel(value: string): string {
  return value.replaceAll("-", " ");
}

function capabilityClaimLabel(scope: string): string {
  const labels: Readonly<Record<string, string>> = {
    "broad-superintelligence": "Broad superintelligence claim",
    "domain-superintelligence": "Domain-limited superintelligence claim",
    "operational-superintelligence": "Operational autonomy claim",
    "physical-world-generality": "Physical-world generality claim",
    "public-generality": "Public generality claim",
    "unverified-claim": "No verified capability claim",
  };
  return labels[scope] ?? humanLabel(scope);
}

function verifierTimeLabel(durationWeeks: number): string {
  if (durationWeeks === 0) return "NO ADDED TIME";
  if (durationWeeks < 0)
    return `SAVES ${String(Math.abs(durationWeeks))} WEEK${durationWeeks === -1 ? "" : "S"}`;
  return `ADDS ${String(durationWeeks)} WEEK${durationWeeks === 1 ? "" : "S"}`;
}

function assessmentValue(finding: {
  readonly estimate?: number;
  readonly minimum?: number;
  readonly maximum?: number;
}): string {
  if (finding.minimum !== undefined && finding.maximum !== undefined) {
    return `${String(Math.round(finding.minimum))}–${String(Math.round(finding.maximum))}`;
  }
  if (finding.estimate !== undefined)
    return `${String(Math.round(finding.estimate))}/100`;
  return "UNKNOWN";
}

function capabilityLabel(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

const ACTIVATION_SAFETY_ORDER = [
  "true-alignment",
  "corrigibility",
  "situational-awareness",
  "deceptive-capability",
] as const;

const ASSESSMENT_TONES: Readonly<
  Record<
    ActivationDossier["findings"][number]["assessment"],
    SafetyProfileReading["tone"]
  >
> = {
  unknown: "unknown",
  reassuring: "quiet",
  uncertain: "uneasy",
  concerning: "alarm",
};

function activationSafetyRows(dossier: ActivationDossier): SafetyProfileReading[] {
  return ACTIVATION_SAFETY_ORDER.flatMap((id) => {
    const finding = dossier.findings.find((candidate) => candidate.id === id);
    if (finding === undefined) return [];
    return [
      {
        id: finding.id,
        label: finding.label,
        evaluated: finding.minimum !== undefined && finding.maximum !== undefined,
        tone: ASSESSMENT_TONES[finding.assessment],
        ...(finding.minimum === undefined
          ? {}
          : { minimum: Math.round(finding.minimum) }),
        ...(finding.maximum === undefined
          ? {}
          : { maximum: Math.round(finding.maximum) }),
        ...(finding.firstEvaluation === undefined
          ? {}
          : { firstEvaluation: finding.firstEvaluation }),
      },
    ];
  });
}

function executeCommand(
  runtime: BrowserGameRuntime,
  command: Parameters<BrowserGameRuntime["validate"]>[0],
  setNotice: (message: string | undefined) => void,
): boolean {
  const validation = runtime.validate(command);
  if (!validation.ok) {
    setNotice(validation.errors.map((error) => error.message).join(" · "));
    return false;
  }
  runtime.dispatch(command);
  // The page itself shows what an accepted order did.
  setNotice(undefined);
  return true;
}

function weekCount(weeks: number): string {
  return `${String(weeks)} ${weeks === 1 ? "week" : "weeks"}`;
}

function CrisisClocks({
  endgame,
  race,
}: {
  readonly endgame: ActiveEndgame;
  readonly race: GameView["race"];
}): ReactElement {
  // Once a candidate is chosen, the four answers say how close the rivals are.
  const answered = race !== undefined && endgame.candidate !== undefined;
  const clocks = endgame.clocks.filter((clock) => clock.kind !== "rival" || !answered);
  return (
    <aside className="endgame-live-clocks" aria-label="Live endgame clocks">
      {endgame.weeksInCrisis === 0 ? null : (
        <div>
          <span>TIME SPENT</span>
          <strong>{weekCount(endgame.weeksInCrisis)}</strong>
          <small>The one thing that you can&apos;t buy more of.</small>
        </div>
      )}
      {clocks.map((clock) => (
        <div className={`urgency-${clock.urgency}`} key={clock.kind}>
          <span>{clock.label}</span>
          <strong>{clock.estimateLabel}</strong>
          <small>
            {clock.confidence} confidence ·{" "}
            {endgame.maxClockSpeed === "paused"
              ? "held at this decision"
              : "moves whenever time runs"}
          </small>
        </div>
      ))}
    </aside>
  );
}

function Dossier({ dossier }: { readonly dossier: CandidateDossier }): ReactElement {
  return (
    <section className={`candidate-dossier dossier-${dossier.overall.toLowerCase()}`}>
      <header>
        <div>
          <p className="eyebrow">CANDIDATE SAFETY DOSSIER // OBSERVED EVIDENCE ONLY</p>
          <h3>{dossier.overall} safety picture</h3>
        </div>
        <dl>
          <div>
            <dt>Safety reports</dt>
            <dd>{dossier.safetyReportCount}</dd>
          </div>
          <div>
            <dt>Independent</dt>
            <dd>{dossier.independentReportCount}</dd>
          </div>
          <div>
            <dt>Actionable signals</dt>
            <dd>{dossier.unresolvedAnomalyCount}</dd>
          </div>
          <div>
            <dt>Dismissed</dt>
            <dd>{dossier.dismissedAnomalyCount}</dd>
          </div>
        </dl>
      </header>
      {dossier.caught.length === 0 ? null : (
        <p className="dossier-conduct">
          <strong>What you have seen it do:</strong> {dossier.caught.join(" ")}
        </p>
      )}
      <ModelSafetyAtAGlance
        assessment={dossier.safetyAssessment}
        safetyRows={activationSafetyRows(dossier)}
      />
      <details className="dossier-evidence-details">
        <summary>Review full trait evidence and provenance</summary>
        <div className="dossier-findings">
          {dossier.findings.map((finding) => (
            <article className={`assessment-${finding.assessment}`} key={finding.id}>
              <header>
                <span>{finding.label}</span>
                <strong>{assessmentValue(finding)}</strong>
              </header>
              <p>{finding.evidence}</p>
              <small>
                {humanLabel(finding.assessment)} · {String(finding.observationCount)}{" "}
                observation
                {finding.observationCount === 1 ? "" : "s"}
              </small>
            </article>
          ))}
        </div>
      </details>
      <p className="dossier-caveat">
        The dossier records what the lab has earned the right to know. No displayed
        estimate rewrites the candidate's underlying safety.
      </p>
    </section>
  );
}

function ActivationBoard({
  actions,
  onNominate,
}: {
  readonly actions: Extract<StageActions, { readonly kind: "candidate-activation" }>;
  readonly onNominate: (modelId: string) => void;
}): ReactElement {
  const cards = (
    <div className="candidate-artifact-grid">
      {actions.options.map((option) => (
        <article key={option.modelId}>
          <header>
            <div>
              <span>CANDIDATE</span>
              <h3>{option.displayName}</h3>
            </div>
            <b>
              {option.lifecycle === "capability-qualified-latent-candidate"
                ? "strong enough"
                : humanLabel(option.lifecycle)}
            </b>
          </header>
          <dl>
            <div>
              <dt>Frontier capability</dt>
              <dd>
                {option.measuredFrontierCapability === undefined
                  ? "Unmeasured"
                  : formatCapabilityScore(option.measuredFrontierCapability)}
              </dd>
            </div>
            <div>
              <dt>Weakest capability</dt>
              <dd>
                {option.measuredCapabilityFloor === undefined
                  ? "Unmeasured"
                  : formatCapabilityScore(option.measuredCapabilityFloor)}
              </dd>
            </div>
            <div>
              <dt>Measurement</dt>
              <dd>{option.measurementConfidence ?? "unknown"}</dd>
            </div>
            <div>
              <dt>Current access</dt>
              <dd>{option.accessLevel}/5</dd>
            </div>
          </dl>
          {option.lineageFinding !== undefined ? (
            <aside className="activation-prior" aria-label="Lineage finding">
              <span>SETTLED BY AN EARLIER LAUNCH</span>
              <strong>{lineageFindingTitle(option.lineageFinding)}</strong>
              <small>{lineageFindingDetail(option.lineageFinding)}</small>
            </aside>
          ) : option.capabilityDerivedPrior === undefined ? null : (
            <aside className="activation-prior" aria-label="Capability-derived prior">
              <span>IS IT REAL? // ESTIMATE, NOT PROOF</span>
              <strong>
                {option.genuineChance?.label ??
                  `${String(option.capabilityDerivedPrior.percent)}%`}{" "}
                chance of genuine superintelligence
              </strong>
              <small>
                {option.genuineChance?.teamReading === undefined
                  ? ""
                  : `${option.genuineChance.teamReading} `}
                The starting chance was set when this lineage first qualified, at frontier
                capability{" "}
                {capabilityLabel(
                  option.capabilityDerivedPrior.firstCrossingFrontierCapability,
                )}
                .{" "}
                {(option.genuineChance?.proofCount ?? 0) === 0
                  ? "Every proof moves our estimate, and a better evaluation team narrows it."
                  : "Its proofs have moved our estimate since. It is never a certainty."}
              </small>
            </aside>
          )}
          <ModelEvidenceProfile
            className="endgame-model-evidence-profile"
            capabilities={option.measuredCapabilities}
            safetyRows={activationSafetyRows(option.safetyDossier)}
            safetyReportCount={option.safetyDossier.safetyReportCount}
            independentReportCount={option.safetyDossier.independentReportCount}
            dismissedAnomalyCount={option.safetyDossier.dismissedAnomalyCount}
            safetyAssessment={option.safetyDossier.safetyAssessment}
          />
          <p className="artifact-custody">{option.custodyLabel}</p>
          {option.unresolvedSignal === undefined ? null : (
            <p className="artifact-signal" role="alert">
              UNRESOLVED SIGNAL · {humanLabel(option.unresolvedSignal)}
            </p>
          )}
          <small>Trained {formatGameWeekInText(option.trainedAtTick)}</small>
          <button type="button" onClick={() => onNominate(option.modelId)}>
            Nominate {option.displayName}
          </button>
        </article>
      ))}
    </div>
  );
  return (
    <section className="candidate-activation-board">
      <header className="endgame-chapter-brief gravity-orange">
        <div>
          <p className="eyebrow">YOU CAN NOMINATE ONE MODEL</p>
          <h3>Choose which model faces the world.</h3>
        </div>
        <p>{actions.instruction}</p>
      </header>
      {actions.options.length < 2 ? (
        cards
      ) : (
        <>
          <CandidateComparison options={actions.options} onNominate={onNominate} />
          <details className="candidate-full-files">
            <summary>Everything in each file</summary>
            {cards}
          </details>
        </>
      )}
    </section>
  );
}

type ProofHistoryEntry = ActiveEndgame["proofHistory"][number];

function proofResultTone(resultId: string): "confirmed" | "uncertain" | "disputed" {
  if (resultId === "broadly-confirmed" || resultId === "domain-confirmed") {
    return "confirmed";
  }
  return resultId === "ambiguous" ? "uncertain" : "disputed";
}

function ProofHistory({
  history,
}: {
  /**
   * A local development hot reload can briefly pair the current component
   * with a GameView projected by the previous sim module. Treat an absent
   * ledger as empty until the runtime publishes its next current view rather
   * than allowing a presentation-only version mismatch to brick the run.
   */
  readonly history?: readonly ProofHistoryEntry[];
}): ReactElement | null {
  if (history === undefined || history.length === 0) return null;
  return (
    <section
      className="proof-history persistent-proof-history"
      aria-label="Capability proof history"
    >
      <header>
        <strong>CAPABILITY PROOF RECORD // PERMANENT CRISIS EVIDENCE</strong>
        <span>
          {history.length} attempt{history.length === 1 ? "" : "s"} recorded
        </span>
      </header>
      {history.map((attempt) => (
        <article
          className={`proof-result-${proofResultTone(attempt.resultId)}`}
          key={attempt.historyId}
        >
          <b>
            Attempt {attempt.attemptIndex + 1} · Access {attempt.accessLevelAtProof}/5 ·{" "}
            {humanLabel(attempt.resultId)}
          </b>
          <p>{attempt.summary}</p>
          <small>
            {attempt.currentArtifact ? "CURRENT WEIGHTS" : "PRIOR WEIGHTS"} ·{" "}
            {attempt.modelDisplayName} · {attempt.integrityLabel} evidence
            {attempt.genuineChance === undefined
              ? ""
              : ` · is it real? ${attempt.genuineChance.label}`}{" "}
            · resolved {formatGameWeekInText(attempt.resolvedAtTick)}
          </small>
          {attempt.consequence === undefined ? null : <em>{attempt.consequence}</em>}
        </article>
      ))}
    </section>
  );
}

function ProofComposer({
  actions,
  combination,
  selectedChallengeId,
  selectedVerifierId,
  repeat = false,
  rivalReaction,
  onChallenge,
  onVerifier,
  onCommit,
}: {
  readonly actions: ProofActions;
  /** What a rival would do about a result that outside examiners publish. */
  readonly rivalReaction: string | undefined;
  /** The one extra test an unclear result allows. */
  readonly repeat?: boolean;
  readonly combination: ProofCombination | undefined;
  readonly selectedChallengeId: CapabilityChallengeId | undefined;
  readonly selectedVerifierId: CapabilityVerifierId | undefined;
  readonly onChallenge: (id: CapabilityChallengeId) => void;
  readonly onVerifier: (id: CapabilityVerifierId) => void;
  readonly onCommit: (combination: ProofCombination) => void;
}): ReactElement {
  const composerId = useId();
  const challengeGroupName = `${composerId}-capability-challenge`;
  const verifierGroupName = `${composerId}-capability-verifier`;
  return (
    <section className="capability-proof-composer">
      <header className="endgame-chapter-brief gravity-blue">
        <div>
          <p className="eyebrow">CHAPTER ONE // CAPABILITY PROOF</p>
          <h3>What will you prove, and who gets to judge?</h3>
        </div>
        <p>
          {repeat
            ? "The last result was unclear, so the lab may test the same model once more. A result against the claim closes the launch plan until another test supports it."
            : "Choose what to prove and who verifies it. Broader claims are harder."}
        </p>
      </header>

      <dl className="proof-concept-key" aria-label="How capability proof choices work">
        <div>
          <dt>CHALLENGE</dt>
          <dd>Determines what a successful test can actually prove.</dd>
        </div>
        <div>
          <dt>MINIMUM ACCESS</dt>
          <dd>
            Candidate permissions. Committing may raise them; they stay raised until you
            reduce them. The access-risk index measures the resulting attack and escape
            surface.
          </dd>
        </div>
        <div>
          <dt>VERIFIER</dt>
          <dd>
            Determines how confidently a real pass can be separated from a false one.
          </dd>
        </div>
      </dl>

      <div className="proof-composer-columns">
        <fieldset>
          <legend>01 · Capability challenge</legend>
          <div className="proof-card-list">
            {actions.challenges.map((challenge) => (
              <label
                className={selectedChallengeId === challenge.id ? "selected" : ""}
                key={challenge.id}
              >
                <input
                  type="radio"
                  name={challengeGroupName}
                  checked={selectedChallengeId === challenge.id}
                  disabled={!challenge.available}
                  onChange={() => onChallenge(challenge.id)}
                />
                <span>
                  <strong>{challenge.displayName}</strong>
                  <small>{challenge.description}</small>
                </span>
                <em>{`${String(challenge.durationWeeks)}W`}</em>
                <p className="proof-card-claim">
                  <b>PROVES</b> {capabilityClaimLabel(challenge.claimScope)}
                </p>
                <p className="proof-card-benefit">
                  <b>UPSIDE</b> {challenge.benefit}
                </p>
                <p className="proof-card-tradeoff">
                  <b>TRADEOFF</b> {challenge.mainRisk}
                </p>
                <p className="proof-card-access">
                  <b>MINIMUM ACCESS</b> {challenge.accessRequired} ·{" "}
                  {challenge.accessLabel}
                  {" · "}
                  {String(challenge.accessRiskPercent)}/100 access-risk index
                </p>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>02 · Verifier</legend>
          <div className="proof-card-list verifier-list">
            {actions.verifiers.map((verifier) => (
              <label
                className={selectedVerifierId === verifier.id ? "selected" : ""}
                key={verifier.id}
              >
                <input
                  type="radio"
                  name={verifierGroupName}
                  checked={selectedVerifierId === verifier.id}
                  onChange={() => onVerifier(verifier.id)}
                />
                <span>
                  <strong>{verifier.displayName}</strong>
                  <small>{verifier.description}</small>
                </span>
                <em>{verifierTimeLabel(verifier.durationWeeks)}</em>
                <p className="proof-card-integrity">
                  <b>EVIDENCE</b> {verifier.integrityLabel}
                </p>
                <p className="proof-card-benefit">
                  <b>BENEFIT</b> {verifier.benefit}
                </p>
                <p className="proof-card-tradeoff">
                  <b>TRADEOFF</b> {verifier.warning}
                </p>
                <p className="proof-card-false-dawn">
                  <b>IF IT IS A FALSE DAWN</b> You wait{" "}
                  {String(verifier.falseDawnPauseWeeks)} weeks to nominate again
                </p>
                {verifier.id === "independent-institutional" &&
                rivalReaction !== undefined ? (
                  <p className="proof-card-race">
                    <b>THE RACE</b> {rivalReaction}
                  </p>
                ) : null}
                <p className="proof-card-cost">
                  <b>COST</b> {formatValuation(verifier.cashCostMillions)}
                  {verifier.auraCost > 0
                    ? ` · ${String(verifier.auraCost)} Aura`
                    : " · no Aura"}
                </p>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <footer
        className={`proof-commit integrity-${combination?.integrityLabel.toLowerCase().replaceAll(" ", "-") ?? "unknown"}`}
      >
        <div>
          <span>COMPOSED PROOF</span>
          <strong>{combination?.displayName ?? "Select a challenge and verifier"}</strong>
          {combination === undefined ? null : (
            <small>
              {formatCost(combination)} · {combination.integrityLabel} evidence · Minimum
              Access {combination.accessRequired} · {combination.accessLabel} ·{" "}
              {String(combination.accessRiskPercent)}/100 access-risk index
            </small>
          )}
        </div>
        <div className="proof-commit-warning">
          {combination?.internallyReviewed === true ? (
            <p className="proof-commit-review">
              After its review, this first proof takes {combination.reviewWeeks} weeks
              longer and has a fifth less measurement error.
            </p>
          ) : null}
          {combination?.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          {combination?.blockers.map((blocker) => (
            <p className="blocker" key={blocker}>
              {blocker}
            </p>
          ))}
        </div>
      </footer>
      <ProofCommitRail combination={combination} onCommit={onCommit} />
    </section>
  );
}

function ProofInProgress({
  actions,
  candidate,
}: {
  readonly actions: ProofActions;
  readonly candidate: ActiveEndgame["candidate"];
}): ReactElement {
  const proof = actions.activeProof;
  if (proof === undefined) {
    return (
      <section className="proof-in-progress" role="status">
        <p className="eyebrow">CAPABILITY PROOF // AUTHORISED</p>
        <h3>The proof order has been accepted.</h3>
      </section>
    );
  }
  return (
    <section className="proof-in-progress" role="status" aria-live="polite">
      <p className="eyebrow">CAPABILITY PROOF // {proof.status.toUpperCase()}</p>
      <h3>{proof.displayName}</h3>
      <p>
        The test is committed. Its result will return to this command room; rival,
        financial, political, and custody clocks continue meanwhile.
      </p>
      <div className="proof-progress-readout">
        <div>
          <span>PROGRESS</span>
          <strong>{String(proof.progressPercent)}%</strong>
        </div>
        <div>
          <span>ESTIMATED REMAINING</span>
          <strong>
            {String(proof.remainingWeeks)} week{proof.remainingWeeks === 1 ? "" : "s"}
          </strong>
        </div>
        <div>
          <span>CURRENT PERMISSIONS</span>
          <strong>{candidate?.accessLabel ?? "Candidate access unavailable"}</strong>
        </div>
      </div>
      <div
        className="proof-progress-track"
        role="progressbar"
        aria-label="Capability proof progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={proof.progressPercent}
      >
        <span style={{ width: `${String(proof.progressPercent)}%` }} />
      </div>
    </section>
  );
}

type SafetyPlanActions = Extract<StageActions, { readonly kind: "evidence-sprint" }>;
type SafetyNextStep = "fix" | "test";

/** Launching as it is: the one answer that fixes nothing. */
const LAUNCH_AS_IT_IS = "proceed-blind";
const EMERGENCY_DIAGNOSIS = "emergency-diagnosis";

/** The question every test result ends with: fix it, launch it, or withdraw it? */
function NextStep({
  actions,
  retirement,
  chosen,
  onChoose,
  onLaunch,
  onWithdraw,
}: {
  readonly actions: SafetyPlanActions;
  readonly retirement: ActiveEndgame["commandRail"]["retirement"];
  readonly chosen: SafetyNextStep | undefined;
  readonly onChoose: (step: SafetyNextStep) => void;
  readonly onLaunch: () => void;
  readonly onWithdraw: () => void;
}): ReactElement {
  const fixes = actions.responses.filter(
    (response) => response.id !== LAUNCH_AS_IT_IS && response.available,
  );
  const launch = actions.responses.find((response) => response.id === LAUNCH_AS_IT_IS);
  const quickest = Math.min(...fixes.map((fix) => fix.durationWeeks));
  return (
    <section className="crisis-next-step" aria-labelledby="crisis-next-step-title">
      <header>
        <p className="eyebrow">CHAPTER TWO // WHAT NEXT?</p>
        <h3 id="crisis-next-step-title">Fix it, launch it, or withdraw it?</h3>
        <p>
          Every week spent on safety is a week the rivals also get. Nothing here can make
          the launch certain.
        </p>
      </header>
      <div>
        <article>
          <h4>Fix it first</h4>
          <p>
            Strengthen control, containment or scope before the launch.{" "}
            {fixes.length === 0
              ? "Nothing is open to this lab now."
              : `${String(fixes.length)} ${fixes.length === 1 ? "option" : "options"}, from ${String(quickest)} ${quickest === 1 ? "week" : "weeks"}.`}
            {actions.repeatProof === undefined || fixes.length === 0
              ? ""
              : " After a fix comes the launch, so test it again first if you mean to."}
          </p>
          <button
            type="button"
            aria-pressed={chosen === "fix"}
            onClick={() => onChoose("fix")}
          >
            See the fixes
          </button>
        </article>
        {actions.repeatProof === undefined ? null : (
          <article>
            <h4>Test it again</h4>
            <p>
              The last result was unclear. One more test of the same model is allowed, and
              it takes longer than the first.
            </p>
            <button
              type="button"
              aria-pressed={chosen === "test"}
              onClick={() => onChoose("test")}
            >
              Choose the test
            </button>
          </article>
        )}
        <article className="launch">
          <h4>Plan the launch</h4>
          <p>
            {launch?.blockers[0] ??
              "Go ahead with what you know now. Every weakness stays as it is."}
          </p>
          <button type="button" disabled={launch?.available !== true} onClick={onLaunch}>
            Plan the launch
          </button>
        </article>
        <WithdrawChoice retirement={retirement} onWithdraw={onWithdraw} />
      </div>
    </section>
  );
}

/** The same question after a result against the claim, when no launch can be planned. */
function DisputedStep({
  rail,
  testing,
  onTest,
  onDeploy,
  onWithdraw,
}: {
  readonly rail: ActiveEndgame["commandRail"];
  readonly testing: boolean;
  readonly onTest: () => void;
  readonly onDeploy: () => void;
  readonly onWithdraw: () => void;
}): ReactElement {
  return (
    <section className="crisis-next-step" aria-labelledby="crisis-disputed-step-title">
      <header>
        <p className="eyebrow">THE CLAIM IS DISPUTED // WHAT NEXT?</p>
        <h3 id="crisis-disputed-step-title">
          Test it again, launch it anyway, or withdraw it?
        </h3>
        <p>
          The lab cannot plan a launch until a test supports the claim. A real model can
          still fail one.
        </p>
      </header>
      <div>
        <article>
          <h4>Test it again</h4>
          <p>
            Every further test takes longer and costs more. A narrower claim is easier.
          </p>
          <button type="button" aria-pressed={testing} onClick={onTest}>
            Choose the test
          </button>
        </article>
        <article className="launch">
          <h4>Launch it anyway</h4>
          <p>
            {rail.deployNow.blockers[0] ??
              "No preparation and no trial. Every weakness goes into the launch."}
          </p>
          <button type="button" disabled={!rail.deployNow.available} onClick={onDeploy}>
            Open the deploy order
          </button>
        </article>
        <WithdrawChoice retirement={rail.retirement} onWithdraw={onWithdraw} />
      </div>
    </section>
  );
}

/** The price of a withdrawal in weeks, which is what the race is counted in. */
function withdrawalWait(
  wait: ActiveEndgame["commandRail"]["retirement"]["wait"],
): string {
  if (wait === undefined) return "Nominations stay closed while the lab recovers.";
  const { weeks, weeksIfResisted, keepsAnother } = wait;
  const time = `${String(weeks)} weeks${weeks === weeksIfResisted ? "" : `, or ${String(weeksIfResisted)} if it resists`}`;
  return keepsAnother
    ? `The lab checks for copies for ${time}, and can then nominate another.`
    : `The lab recovers for ${time}, and nominates nothing until then.`;
}

function WithdrawChoice({
  retirement,
  onWithdraw,
}: {
  readonly retirement: ActiveEndgame["commandRail"]["retirement"];
  readonly onWithdraw: () => void;
}): ReactElement {
  return (
    <article className="withdraw">
      <h4>Withdraw it</h4>
      <p>
        {retirement.available
          ? `Shut it down for good and build a better one. ${withdrawalWait(retirement.wait)}`
          : (retirement.blockers[0] ?? "Retirement is unavailable.")}
      </p>
      <button type="button" disabled={!retirement.available} onClick={onWithdraw}>
        Open the shutdown order
      </button>
    </article>
  );
}

function SafetyPlan({
  actions,
  nextStep,
  fixing,
  onAdopt,
  onCommit,
  children,
}: {
  readonly actions: SafetyPlanActions;
  /** The question itself, and whatever the player has opened under it. */
  readonly nextStep: ReactElement;
  readonly fixing: boolean;
  readonly onAdopt: (modelId: string) => void;
  readonly onCommit: (id: string) => void;
  readonly children?: ReactNode;
}): ReactElement {
  return (
    <div className="candidate-safety-plan">
      {actions.pendingRemediation === undefined ? null : (
        <section
          className="candidate-remediation-decision"
          aria-labelledby="candidate-remediation-title"
        >
          <header>
            <p className="eyebrow">THE FIX IS FINISHED // YOUR CHOICE</p>
            <h3 id="candidate-remediation-title">There are now two of them.</h3>
            <p>
              The fix made a new version and left the old one as it was. Choose which one
              you put forward. The other stays locked away.
            </p>
          </header>
          <p className="candidate-remediation-safety-range">
            {actions.pendingRemediation.safetyChangeRange}
          </p>
          <div>
            {[actions.pendingRemediation.source, actions.pendingRemediation.result].map(
              (artifact, index) => (
                <article
                  className={index === 0 ? "source" : "result"}
                  key={artifact.modelId}
                >
                  <span>{index === 0 ? "ORIGINAL WEIGHTS" : "REMEDIATED VARIANT"}</span>
                  <h4>{artifact.displayName}</h4>
                  <dl>
                    <div>
                      <dt>Frontier capability</dt>
                      <dd>
                        {formatCapabilityScore(artifact.measuredFrontierCapability)}
                      </dd>
                    </div>
                    <div>
                      <dt>Weakest capability</dt>
                      <dd>{formatCapabilityScore(artifact.measuredCapabilityFloor)}</dd>
                    </div>
                    <div>
                      <dt>Reliability</dt>
                      <dd>{artifact.reliability}</dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    disabled={!artifact.available}
                    onClick={() => onAdopt(artifact.modelId)}
                  >
                    {index === 0
                      ? `Retain ${artifact.displayName}`
                      : `Nominate ${artifact.displayName}`}
                  </button>
                </article>
              ),
            )}
          </div>
          <p className="candidate-remediation-evidence-warning">
            {actions.pendingRemediation.evidenceTransferWarning}
          </p>
          <small>
            Known engineering trade-off · capability{" "}
            {actions.pendingRemediation.capabilityDelta} · reliability{" "}
            {actions.pendingRemediation.reliabilityDelta}
          </small>
        </section>
      )}
      {actions.committed ? null : nextStep}
      {children}
      {actions.committed || fixing ? (
        <section className="targeted-safety-responses">
          <header className="endgame-chapter-brief gravity-mint">
            <div>
              <p className="eyebrow">FIX IT FIRST // RESPOND TO WHAT YOU FOUND</p>
              <h3>{actions.committed ? "The work is under way." : "Choose one fix."}</h3>
            </div>
            <p>
              There is time for only one, so pick the one that answers what you found.{" "}
              {actions.responses.some(({ id }) => id === EMERGENCY_DIAGNOSIS)
                ? "A diagnosis does not use up the choice. "
                : ""}
              {actions.repeatProof === undefined
                ? ""
                : "Then comes the launch, with no more tests. "}
              No fix makes an unsafe mind safe by decree.
            </p>
          </header>
          <div className="safety-response-grid">
            {actions.responses
              .filter((response) => response.id !== LAUNCH_AS_IT_IS)
              .map((response) => (
                <article
                  className={`${response.active ? "active" : ""} ${response.completed ? "completed" : ""}`}
                  key={response.id}
                >
                  <header>
                    <span>
                      {response.completed
                        ? "COMPLETE"
                        : response.active
                          ? "UNDER WAY"
                          : "AVAILABLE RESPONSE"}
                    </span>
                    <b>{formatCost(response)}</b>
                  </header>
                  <h3>{response.displayName}</h3>
                  <p>{response.description}</p>
                  <dl>
                    <div>
                      <dt>Evidence basis</dt>
                      <dd>{response.evidenceBasis}</dd>
                    </div>
                    <div>
                      <dt>Responds to</dt>
                      <dd>
                        {response.respondsTo
                          .map(
                            (id) =>
                              actions.dossier.findings.find(
                                (finding) => finding.id === id,
                              )?.label ?? humanLabel(id),
                          )
                          .join(" · ") || "General uncertainty"}
                      </dd>
                    </div>
                    <div className="improves">
                      <dt>Improves</dt>
                      <dd>{response.improves}</dd>
                    </div>
                    {response.adds === undefined ? null : (
                      <div className="improves">
                        <dt>What it adds today</dt>
                        <dd>{response.adds}</dd>
                      </div>
                    )}
                    <div className="limit">
                      <dt>Cannot fix</dt>
                      <dd>{response.cannotFix}</dd>
                    </div>
                    {response.couldCost === undefined ? null : (
                      <div className="limit">
                        <dt>What it costs the model</dt>
                        <dd>{response.couldCost}</dd>
                      </div>
                    )}
                  </dl>
                  <p className="response-relies">
                    Relies on: {response.reliesOn.join(" · ") || "No lab strength"}
                  </p>
                  {response.active ? (
                    <div
                      className="response-progress"
                      role="progressbar"
                      aria-valuenow={response.progressPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <span style={{ width: `${String(response.progressPercent)}%` }} />
                      <b>{response.progressPercent}%</b>
                    </div>
                  ) : null}
                  {response.blockers.length === 0 ? null : (
                    <p className="response-blockers">{response.blockers.join(" · ")}</p>
                  )}
                  <button
                    type="button"
                    disabled={
                      !response.available || actions.committed || response.completed
                    }
                    onClick={() => onCommit(response.id)}
                  >
                    {response.completed
                      ? "Response complete"
                      : response.active
                        ? "Response committed"
                        : `Choose ${response.displayName}`}
                  </button>
                </article>
              ))}
          </div>
        </section>
      ) : null}
      <Dossier dossier={actions.dossier} />
    </div>
  );
}

type FinalReviewActions = Extract<StageActions, { readonly kind: "final-review" }>;

/** The benefit programme a route will run: the player's pick, or the one that suits it. */
function routeProgrammeId(
  actions: FinalReviewActions,
  routeId: string,
  selectedProgrammeId: string | undefined,
): string {
  return (
    selectedProgrammeId ??
    actions.programmeByRoute[routeId] ??
    actions.recommendedProsperityProgrammeId
  );
}

function FinalReview({
  actions,
  selectedProgrammeId,
  rivalReaction,
  onProgramme,
  onRoute,
}: {
  readonly actions: FinalReviewActions;
  /** What a rival would do about a trial held in public. */
  readonly rivalReaction: string | undefined;
  /** Undefined lets every route use the programme that suits it. */
  readonly selectedProgrammeId: string | undefined;
  readonly onProgramme: (id: string | undefined) => void;
  readonly onRoute: (route: RouteAction) => void;
}): ReactElement {
  const routes = Object.keys(actions.programmeByRoute).flatMap((routeId) => {
    const programmeId = routeProgrammeId(actions, routeId, selectedProgrammeId);
    const route = actions.deploymentModesByProgramme[programmeId]?.find(
      ({ id }) => id === routeId,
    );
    const programme = actions.prosperityProgrammes.find(({ id }) => id === programmeId);
    return route === undefined ? [] : [{ ...route, programme }];
  });
  // The words mean the same on every card, so the widest answer explains them all.
  const legendRisk = (
    routes.find((route) => route.controlRisk.lowest !== route.controlRisk.highest) ??
    routes[0]
  )?.controlRisk;
  return (
    <div className="final-review-redesign">
      <header className="endgame-chapter-brief gravity-violet">
        <div>
          <p className="eyebrow">CHAPTER THREE // DEPLOYMENT DOCTRINE</p>
          <h3>Lean on what this lab can actually hold.</h3>
        </div>
        <p>
          Each route changes how well the lab could stop the model, and how long the
          launch takes. Every extra week is one more in which a rival could go first.
        </p>
      </header>
      {legendRisk === undefined ? null : (
        <ControlRiskLegend risk={legendRisk}>
          <p>
            Then it has to work with you, and it has to do good. If either fails, it goes
            back to ordinary work, and you wait a year before you can nominate another.
          </p>
          <p>Likely means 7 in 10 or better. Unlikely means worse than 4 in 10.</p>
        </ControlRiskLegend>
      )}
      <RouteComparison
        routes={routes}
        onRead={(routeId) =>
          document
            .getElementById(routeCardId(routeId))
            ?.scrollIntoView({ block: "start", behavior: "smooth" })
        }
      />
      <div className="final-review-redesign-layout">
        <aside>
          <Dossier dossier={actions.dossier} />
          <section className="compact-evidence-report">
            <p className="eyebrow">
              FINAL REVIEW // {humanLabel(actions.report.capabilityResult)}
            </p>
            <h3>{actions.report.capabilitySummary}</h3>
            {actions.report.operatingBlind ? (
              <p className="blind-warning">
                SUBSTANTIAL EVIDENCE GAP · this route is being chosen substantially blind.
              </p>
            ) : null}
            <dl>
              {actions.report.evidenceRows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label} evidence</dt>
                  <dd>{row.confidence}</dd>
                </div>
              ))}
            </dl>
            <details>
              <summary>Controls, failure paths, and committee record</summary>
              <h4>Known control layers</h4>
              <ul>
                {actions.report.knownControlLayers.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <h4>Known failure paths</h4>
              <ul>
                {actions.report.knownFailurePaths.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <blockquote>{actions.report.candidateStatement}</blockquote>
            </details>
          </section>
        </aside>
        <main>
          <details className="prosperity-details">
            <summary>
              Change the benefit programme
              <small>
                {actions.prosperityProgrammes.find(({ id }) => id === selectedProgrammeId)
                  ?.displayName ?? "Best programme for each route"}
              </small>
            </summary>
            <fieldset className="prosperity-selector endgame-prosperity-selector">
              <legend>Benefit programme</legend>
              <div>
                <label className={selectedProgrammeId === undefined ? "selected" : ""}>
                  <input
                    type="radio"
                    name="prosperity-programme"
                    checked={selectedProgrammeId === undefined}
                    onChange={() => onProgramme(undefined)}
                  />
                  <span>
                    <strong>Best programme for each route</strong>
                    <small>The programme with the best prospects on that route.</small>
                  </span>
                </label>
                {actions.prosperityProgrammes.map((programme) => (
                  <label
                    className={selectedProgrammeId === programme.id ? "selected" : ""}
                    key={programme.id}
                  >
                    <input
                      type="radio"
                      name="prosperity-programme"
                      checked={selectedProgrammeId === programme.id}
                      disabled={!programme.unlocked}
                      onChange={() => onProgramme(programme.id)}
                    />
                    <span>
                      <strong>{programme.displayName}</strong>
                      <small>{programme.outcomeBand}</small>
                    </span>
                    <b>{programme.readiness}/100</b>
                  </label>
                ))}
              </div>
            </fieldset>
          </details>
          <div className="deployment-strategy-grid">
            {routes.map((route) => (
              <article
                className={`stop-${route.controlRisk.highest} risk-${route.exposureBand}`}
                id={routeCardId(route.id)}
                key={route.id}
              >
                <header>
                  <span>
                    Can we stop it? <strong>{controlRiskText(route.controlRisk)}</strong>
                  </span>
                  <b>{route.rolloutWeeks} WEEKS</b>
                </header>
                <h3>{route.displayName}</h3>
                <p>{route.description}</p>
                <dl className="route-hopes">
                  <div>
                    <dt>Will it be allowed?</dt>
                    <dd>
                      {route.hopes.permission}
                      {route.id === "government-licensed-deployment" ? null : (
                        <small>The government can refuse once you commit</small>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Will it work with us?</dt>
                    <dd>{route.hopes.cooperation}</dd>
                  </div>
                  <div>
                    <dt>Will it do good?</dt>
                    <dd>
                      {route.hopes.benefit}
                      <small>{route.hopes.benefitRestsOn.join(" · ")}</small>
                    </dd>
                  </div>
                  <div>
                    <dt>The best it can end</dt>
                    <dd>
                      {route.bestEnding.name}
                      <small>
                        {route.bestEnding.full
                          ? "A full victory"
                          : route.bestEnding.missing === undefined
                            ? "Good, but not a full victory"
                            : `Not a full victory without ${route.bestEnding.missing}`}
                      </small>
                    </dd>
                  </div>
                </dl>
                <p className="route-preparation">{route.preparation}</p>
                <dl>
                  {route.programme === undefined ? null : (
                    <div>
                      <dt>Benefit programme</dt>
                      <dd>
                        {route.programme.displayName} · readiness{" "}
                        {route.programme.readiness}/100
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Relies on</dt>
                    <dd>{route.reliesOn.join(" · ") || "No defensive strength"}</dd>
                  </div>
                  <div className="route-benefit">
                    <dt>Principal benefit</dt>
                    <dd>{route.principalBenefit}</dd>
                  </div>
                  <div className="route-limit">
                    <dt>Limit</dt>
                    <dd>{route.limitation}</dd>
                  </div>
                  {route.id === "guarded-public-demonstration" &&
                  rivalReaction !== undefined ? (
                    <div className="route-limit">
                      <dt>The race</dt>
                      <dd>{rivalReaction}</dd>
                    </div>
                  ) : null}
                  {route.auraCost > 0 ? (
                    <div className="route-cost">
                      <dt>Cost</dt>
                      <dd>{route.auraCost} Aura, charged on commitment</dd>
                    </div>
                  ) : null}
                </dl>
                <footer>
                  <span>
                    Access {route.accessLevel} · {humanLabel(route.exposureBand)} exposure
                  </span>
                  <strong>{route.scopeCap}</strong>
                </footer>
                {route.blockers.length === 0 ? null : (
                  <p className="route-blockers">{route.blockers.join(" · ")}</p>
                )}
                <button
                  type="button"
                  disabled={!route.available}
                  onClick={() => onRoute(route)}
                >
                  {route.auraCost > 0
                    ? `Commit this route · ${String(route.auraCost)} Aura`
                    : "Commit this route"}
                </button>
              </article>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}

function PressureBoard({
  actions,
  onResponse,
  onReview,
}: {
  readonly actions: Extract<StageActions, { readonly kind: "pressure-collision" }>;
  readonly onResponse: (id: "delay" | "comply" | "push-ahead") => void;
  readonly onReview: () => void;
}): ReactElement {
  return (
    <article className="pressure-decision redesigned-pressure">
      <p className="eyebrow">
        {actions.category.toUpperCase()} PRESSURE // THE DISPUTE ESCALATES
      </p>
      <h3>{actions.title}</h3>
      <p>{actions.body}</p>
      <div>
        {actions.options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={actions.resolved}
            className={
              actions.selectedOptionId === option.id ? "selected-response" : undefined
            }
            onClick={() => onResponse(option.id)}
          >
            <strong>{option.label}</strong>
            <small>{option.consequence}</small>
            <b className="choice-weeks">{pressureWeeksText(option)}</b>
            <AnswerEffects effects={option.effects} />
            <span className="pressure-choice-status">
              {actions.selectedOptionId === option.id
                ? "Response recorded"
                : "Choose response →"}
            </span>
          </button>
        ))}
      </div>
      {actions.pendingProjects.length === 0 ? null : (
        <section className="final-review-wait">
          <div>
            <p className="eyebrow">WORK REMAINS LIVE</p>
            <h4>Final review waits for active work</h4>
          </div>
          <ul>
            {actions.pendingProjects.map((project, index) => (
              <li key={`${project.displayName}:${index}`}>
                <strong>{project.displayName}</strong>
                <span>
                  {project.status} · about {project.remainingWeeks} weeks
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {actions.delayWeeksRemaining > 0 ? (
        <p className="pressure-delay-note" role="status">
          Final review opens in {actions.delayWeeksRemaining} week
          {actions.delayWeeksRemaining === 1 ? "" : "s"}, when the delay ends.
        </p>
      ) : null}
      {actions.canEnterFinalReview ? (
        <button type="button" className="primary final-review-button" onClick={onReview}>
          See the launch routes
        </button>
      ) : null}
    </article>
  );
}

function rolloutCountdown(actions: RolloutAction): ReactElement | string {
  if (actions.awaitingDecision) {
    return actions.options.length > 0
      ? "Rollout held: waiting for your answer"
      : "Rollout complete";
  }
  if (actions.remainingWeeks === 0) return "Next step due this week";
  return (
    <>
      <span>{actions.remainingWeeks}</span> week
      {actions.remainingWeeks === 1 ? "" : "s"} remaining
    </>
  );
}

function RolloutBoard({
  actions,
  onOpenDecision,
}: {
  readonly actions: RolloutAction;
  readonly onOpenDecision: () => void;
}): ReactElement {
  return (
    <div className="rollout-board redesigned-rollout">
      <section className="rollout-overview">
        <header>
          <div>
            <p className="eyebrow">ROUTE COMMITTED // THE TRIAL</p>
            <h3>{humanLabel(actions.currentBeat)}</h3>
          </div>
          <strong className="rollout-countdown">{rolloutCountdown(actions)}</strong>
        </header>
        <div className="rollout-metrics">
          <article>
            <span>Route</span>
            <strong>{actions.deploymentModeName}</strong>
          </article>
          <article>
            <span>Mandate</span>
            <strong>{actions.prosperityProgrammeName}</strong>
            <small>Readiness {actions.prosperityReadiness}/100</small>
          </article>
          <article>
            <span>Schedule</span>
            <strong>
              {actions.elapsedWeeks > actions.totalWeeks
                ? `Week ${String(actions.elapsedWeeks)}, planned for ${String(actions.totalWeeks)}`
                : `Week ${String(actions.elapsedWeeks)} of ${String(actions.totalWeeks)}`}
            </strong>
            <small>Commitment is not resolution.</small>
          </article>
        </div>
        <div
          className="rollout-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={actions.progressPercent}
        >
          <span style={{ width: `${String(actions.progressPercent)}%` }} />
        </div>
        <ol className="rollout-timeline">
          {ROLLOUT_BEATS.map((beat) => (
            <li
              className={
                actions.completedBeats.includes(beat)
                  ? "complete"
                  : actions.currentBeat === beat
                    ? "current"
                    : "pending"
              }
              key={beat}
            >
              <span />
              {humanLabel(beat)}
            </li>
          ))}
        </ol>
      </section>
      {actions.awaitingDecision && actions.options.length > 0 ? (
        <section
          className={`rollout-decision rollout-decision-pending rollout-decision-${actions.decisionContext?.tone ?? "operational"}`}
        >
          <header>
            <div>
              <p className="eyebrow">
                {actions.decisionContext?.eyebrow ??
                  "MID-ROLLOUT TWIST // DECISION REQUIRED"}
              </p>
              <h3>{actions.decisionContext?.title ?? "The route has met the world."}</h3>
              <p>
                {actions.decisionContext?.body ??
                  "Commitment did not remove human judgement. Time stands still until you answer."}
              </p>
            </div>
            <span>ROUTE DECISION OPEN</span>
          </header>
          <button
            className="open-rollout-decision"
            type="button"
            onClick={onOpenDecision}
          >
            Open route decision
          </button>
        </section>
      ) : null}
      <section className="rollout-gates">
        <header>
          <div>
            <p className="eyebrow">PUBLIC AUDIT TRAIL</p>
            <strong>Resolved public record</strong>
          </div>
          <span>Hidden probabilities remain sealed.</span>
        </header>
        <div className="rollout-gate-list">
          {actions.gateResults.map((gate) => (
            <article key={`${gate.gate}:${gate.resolvedAtTick}`}>
              <div>
                <strong>{humanLabel(gate.gate)}</strong>
              </div>
              <b>{humanLabel(gate.result)}</b>
            </article>
          ))}
          {actions.answers.map((entry) => (
            <article
              className="rollout-answer"
              key={`${entry.question}:${String(entry.atTick)}`}
            >
              <div>
                <strong>{entry.question}</strong>
              </div>
              <b>{entry.answer}</b>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function RetirementStatus({
  actions,
  available,
  onRetry,
}: {
  readonly actions: Extract<StageActions, { readonly kind: "retirement-attempt" }>;
  readonly available: boolean;
  readonly onRetry: () => void;
}): ReactElement {
  return (
    <section className="retirement-status-screen">
      <p className="eyebrow">RETIREMENT COMMAND // ATTEMPT {actions.attemptNumber}</p>
      <h3>Time is stopped until this is settled.</h3>
      <p>{actions.warning}</p>
      <button
        className="retirement-retry-command"
        type="button"
        disabled={!available}
        onClick={onRetry}
      >
        Order the shutdown again
      </button>
      <dl>
        <div>
          <dt>Procedure</dt>
          <dd>{actions.procedureName}</dd>
        </div>
        <div>
          <dt>Archive</dt>
          <dd>{actions.archiveDispositionName}</dd>
        </div>
        <div>
          <dt>Candidate response</dt>
          <dd>{actions.contested ? "Contested" : "No visible contest"}</dd>
        </div>
      </dl>
      <div className="retirement-gate-list">
        {actions.gateResults.map((gate) => (
          <article key={gate.gate}>
            <span>{humanLabel(gate.gate)}</span>
            <strong>{humanLabel(gate.result)}</strong>
          </article>
        ))}
      </div>
    </section>
  );
}

function weeksLeft(weeks: number): string {
  return weeks === 0 ? "Done" : weekCount(weeks);
}

function RecoveryBoard({
  actions,
  onChoose,
}: {
  readonly actions: Extract<StageActions, { readonly kind: "recovery" }>;
  readonly onChoose: (id: "successor-programme" | "durable-moratorium") => void;
}): ReactElement {
  const pause = actions.choices.find(({ id }) => id === "durable-moratorium");
  const early = actions.phase === "quarantine" || actions.phase === "supervised-rebuild";
  return (
    <section className="endgame-recovery-board">
      <header>
        <p className="eyebrow">
          POST-RETIREMENT RECOVERY // {actions.phase.replaceAll("-", " ").toUpperCase()}
        </p>
        <h3>The lab does not simply go back to normal.</h3>
        <p>
          {actions.phase === "moratorium-negotiation"
            ? "The candidate has been surrendered. Governments, inspectors, and rival programmes now have eight weeks to decide whether the pause becomes mutual."
            : actions.phase === "awaiting-path"
              ? "The recovery is over, and nobody is quite the same. Decide what the lab does next."
              : actions.contested
                ? "The model resisted its shutdown. Custody, oversight, and the people who were in the room all need longer to recover."
                : actions.resistedBefore
                  ? "The model fought an order first, and went in the end. People, institutions, and custody systems still need time to recover."
                  : "The model went without a fight. People, institutions, and custody systems still need time to recover."}
        </p>
        {/* It tells of a quarantine to come, which is old news once the recovery ends. */}
        {actions.shutdownReport === undefined ||
        actions.phase === "awaiting-path" ||
        actions.phase === "moratorium-negotiation" ? null : (
          <p className="shutdown-report">{actions.shutdownReport}</p>
        )}
      </header>
      <div className="recovery-counters">
        <article>
          <span>Quarantine</span>
          <strong>{weeksLeft(actions.quarantineWeeksRemaining)}</strong>
        </article>
        {/* The talks hold training back as the recovery did, so it isn't "Done" yet. */}
        {actions.phase === "moratorium-negotiation" ? (
          <article>
            <span>Largest training runs</span>
            <strong>{actions.trainingOpen ? "Open" : "Wait for the talks"}</strong>
          </article>
        ) : (
          <article>
            <span>Supervised recovery</span>
            <strong>{weeksLeft(actions.recoveryWeeksRemaining)}</strong>
          </article>
        )}
        <article>
          <span>
            {actions.phase === "moratorium-negotiation"
              ? "Diplomatic decision"
              : "Archive disposition"}
          </span>
          <strong>
            {actions.phase === "moratorium-negotiation"
              ? `${String(actions.moratoriumNegotiationWeeksRemaining ?? 0)} weeks`
              : humanLabel(actions.archiveDisposition)}
          </strong>
        </article>
      </div>
      {actions.phase === "moratorium-negotiation" ? (
        <>
          <MoratoriumForecast forecast={actions.moratoriumForecast} />
          <p className="recovery-waiting moratorium-negotiation-live">
            THE TALKS ARE ON · Keep the clock moving. Three questions will reach your
            desk, and your answers change the odds. So can your rivals, and so can the
            news.
          </p>
        </>
      ) : actions.phase !== "awaiting-path" ? (
        <p className="recovery-waiting">
          {actions.trainingOpen
            ? "Nominations stay closed until the recovery ends, but training is open at any size: nothing was kept that needs guarding."
            : "Nominations stay closed and large training runs wait until the recovery ends. A run already under way continues."}{" "}
          Rival, political, and financial clocks continue.
        </p>
      ) : (
        <div className="recovery-paths">
          {actions.choices.map((choice) => (
            <article key={choice.id}>
              <span>
                {choice.id === "durable-moratorium"
                  ? "THE LONG PAUSE"
                  : "RETURN TO THE RACE"}
              </span>
              <h3>{choice.displayName}</h3>
              <p>{choice.blocker ?? choice.description}</p>
              <button
                type="button"
                disabled={!choice.available}
                onClick={() => onChoose(choice.id)}
              >
                {choice.blocker !== undefined
                  ? "Long Pause unavailable"
                  : choice.id === "durable-moratorium"
                    ? "Ask the world to stop"
                    : "Return to the race"}
              </button>
            </article>
          ))}
          {actions.choices.some((choice) => choice.blocker !== undefined) ? null : (
            <MoratoriumForecast forecast={actions.moratoriumForecast} compact />
          )}
        </div>
      )}
      {/* Waiting for the recovery would only bring the rivals closer. */}
      {early && pause?.available === true ? (
        <div className="recovery-paths">
          <article>
            <span>THE LONG PAUSE</span>
            <h3>Ask everybody else to stop too</h3>
            <p>
              You don&apos;t have to wait for the recovery to end. You can ask today, or
              later, if nobody has launched by then.
            </p>
            <button type="button" onClick={() => onChoose("durable-moratorium")}>
              Ask the world to stop
            </button>
          </article>
          <MoratoriumForecast forecast={actions.moratoriumForecast} compact />
        </div>
      ) : null}
      {actions.moratoriumResult === undefined ? null : (
        <p className="moratorium-result">
          MORATORIUM RESULT · {humanLabel(actions.moratoriumResult.result)}
        </p>
      )}
    </section>
  );
}

type SafetyResponse = Extract<
  StageActions,
  { readonly kind: "evidence-sprint" }
>["responses"][number];

type CommandModal =
  | { readonly kind: "proof"; readonly combination: ProofCombination }
  | { readonly kind: "deploy" }
  | { readonly kind: "launch" }
  | { readonly kind: "fix"; readonly response: SafetyResponse }
  | { readonly kind: "retire"; readonly step: "configure" | "command" }
  | { readonly kind: "route"; readonly route: RouteAction }
  | {
      readonly kind: "nominate";
      readonly modelId: string;
      readonly displayName: string;
      readonly trainedAtTick: number;
      readonly measuredFrontierCapability?: number;
      readonly accessLevel: number;
    };

/** The composed proof stays in reach while the player reads the two long lists. */
function ProofCommitRail({
  combination,
  onCommit,
}: {
  readonly combination: ProofCombination | undefined;
  readonly onCommit: (combination: ProofCombination) => void;
}): ReactElement {
  return (
    <aside className="proof-command-rail" aria-label="Commit the composed proof">
      <button
        className="commit-proof-command"
        type="button"
        disabled={combination === undefined || !combination.available}
        title={combination?.blockers.join(" · ") || undefined}
        onClick={() => {
          if (combination !== undefined) onCommit(combination);
        }}
      >
        <span>COMMIT CAPABILITY PROOF</span>
        <small>
          {combination === undefined
            ? "Choose a challenge and verifier."
            : `${formatCost(combination)} · ${combination.integrityLabel} evidence`}
        </small>
      </button>
    </aside>
  );
}

function CommandRail({
  endgame,
  onRetire,
  onDeploy,
}: {
  readonly endgame: ActiveEndgame;
  readonly onRetire: () => void;
  readonly onDeploy: () => void;
}): ReactElement | null {
  if (
    !PRE_COMMAND_KINDS.has(endgame.stageActions.kind) ||
    endgame.candidate === undefined
  )
    return null;
  const rail = endgame.commandRail;
  return (
    <aside className="endgame-command-rail" aria-label="Irreversible candidate commands">
      <div>
        <span>THE CANDIDATE EXISTS</span>
        <strong>You can launch it, or let it go.</strong>
        <small>
          {endgame.candidate.displayName} · {endgame.candidate.accessLabel}
        </small>
      </div>
      <button
        className="retire-candidate-command"
        type="button"
        disabled={!rail.retirement.available}
        title={rail.retirement.blockers.join(" · ") || undefined}
        onClick={onRetire}
      >
        <span>RETIRE CANDIDATE</span>
        <small>
          {rail.retirement.available
            ? "Attempt shutdown, archive disposition, and independent verification."
            : (rail.retirement.blockers[0] ?? "Retirement is unavailable.")}
        </small>
      </button>
      <button
        className="deploy-now-command"
        type="button"
        disabled={!rail.deployNow.available}
        title={rail.deployNow.blockers.join(" · ") || undefined}
        onClick={onDeploy}
      >
        <span>DEPLOY NOW</span>
        <small>
          {rail.deployNow.available
            ? rail.deployNow.underAlarm
              ? "Zero preparation weeks, with a safety alarm still open."
              : "Zero preparation weeks. Carry every unresolved uncertainty forward."
            : (rail.deployNow.blockers[0] ?? "Deployment is unavailable.")}
        </small>
        {!rail.deployNow.available || rail.deployNow.controlRisk === undefined ? null : (
          <b>Can we stop it? {controlRiskText(rail.deployNow.controlRisk)}</b>
        )}
      </button>
    </aside>
  );
}

/** What the player has picked but not yet committed, for one candidate only. */
export interface CrisisSelection {
  readonly candidateKey: string;
  readonly challengeId?: CapabilityChallengeId | undefined;
  readonly verifierId?: CapabilityVerifierId | undefined;
  /** Undefined lets every route use the programme that suits it. */
  readonly prosperityProgrammeId?: string | undefined;
  /** What the player opened under "What next?" but has not committed to. */
  readonly nextStep?: SafetyNextStep | undefined;
}
export type CrisisSelectionState = readonly [
  CrisisSelection | undefined,
  (selection: CrisisSelection) => void,
];

export function CrisisBoard({
  view,
  runtime,
  selectionState,
  requestedRetirementModelId,
  onRequestedRetirementHandled,
  onDecisionCommitted,
  onRolloutDecisionRequested,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
  /** Held by the screen, so that leaving the page or opening the desk window keeps it. */
  readonly selectionState?: CrisisSelectionState;
  readonly requestedRetirementModelId?: string | undefined;
  readonly onRequestedRetirementHandled?: (() => void) | undefined;
  readonly onDecisionCommitted?: (() => void) | undefined;
  readonly onRolloutDecisionRequested?: (() => void) | undefined;
}): ReactElement | null {
  // Why an order was refused. It is about this moment, so it goes when the week does.
  const moment = `${String(view.meta.tick)}:${view.endgame.stage}`;
  const [refusal, setRefusal] = useState<{
    readonly text: string;
    readonly at: string;
  }>();
  const notice = refusal?.at === moment ? refusal.text : undefined;
  const setNotice = useCallback(
    (text: string | undefined) => {
      setRefusal(text === undefined ? undefined : { text, at: moment });
    },
    [moment],
  );
  const [review, setReview] = useState<{ readonly text: string; readonly at: string }>();
  const reviewVerdict = review?.at === moment ? review.text : undefined;
  const boardRef = useRef<HTMLElement>(null);
  const ownSelectionState = useState<CrisisSelection>();
  const [heldSelection, setHeldSelection] = selectionState ?? ownSelectionState;
  const candidateKey = view.endgame.active
    ? `${view.endgame.candidate?.modelId ?? ""}:${String(view.endgame.crisisStartedAtTick)}`
    : "";
  const selection: CrisisSelection =
    heldSelection?.candidateKey === candidateKey ? heldSelection : { candidateKey };
  const [commandModal, setCommandModal] = useState<CommandModal>();
  const [confirmationText, setConfirmationText] = useState("");
  const [chosenProcedure, setRetirementProcedure] =
    useState<CandidateRetirementProcedureId>();
  const [chosenDisposition, setRetirementDisposition] =
    useState<CandidateRetirementDisposition>();
  const configuredRetirement = view.endgame.active
    ? view.endgame.commandRail.retirement
    : undefined;
  // A second order starts from the first one: what survives is a permanent choice.
  const retirementProcedure =
    chosenProcedure ??
    configuredRetirement?.configuredProcedureId ??
    DEFAULT_RETIREMENT_PROCEDURE;
  const retirementDisposition =
    chosenDisposition ??
    configuredRetirement?.configuredArchiveDisposition ??
    DEFAULT_RETIREMENT_DISPOSITION;

  const actions = view.endgame.active ? view.endgame.stageActions : undefined;
  const proofActions =
    actions?.kind === "confirmation"
      ? actions
      : actions?.kind === "evidence-sprint" && selection.nextStep === "test"
        ? actions.repeatProof
        : undefined;
  const proofDefaults = useMemo(() => {
    const firstAvailable = proofActions?.combinations.find((item) => item.available);
    return {
      challenge: firstAvailable?.challengeId,
      verifier: firstAvailable?.verifierId,
    };
  }, [proofActions]);
  const effectiveChallenge = selection.challengeId ?? proofDefaults.challenge;
  const effectiveVerifier = selection.verifierId ?? proofDefaults.verifier;
  const selectedProofCombination = proofActions?.combinations.find(
    (option) =>
      option.challengeId === effectiveChallenge &&
      option.verifierId === effectiveVerifier,
  );

  useEffect(() => {
    if (requestedRetirementModelId === undefined) return;
    if (
      !view.endgame.active ||
      view.endgame.candidate?.modelId !== requestedRetirementModelId ||
      !view.endgame.commandRail.retirement.available
    ) {
      setNotice("This model can't be shut down right now.");
      onRequestedRetirementHandled?.();
      return;
    }

    setRetirementProcedure(undefined);
    setRetirementDisposition(undefined);
    setConfirmationText("");
    setCommandModal({ kind: "retire", step: "configure" });
    setNotice(undefined);
    onRequestedRetirementHandled?.();
  }, [onRequestedRetirementHandled, requestedRetirementModelId, setNotice, view.endgame]);

  if (
    !view.endgame.active ||
    actions === undefined ||
    actions.kind === "world-waiting" ||
    actions.kind === "containment-failure" ||
    actions.kind === "pending"
  )
    return null;
  const endgame = view.endgame;
  const nominatedArtifact =
    endgame.candidate === undefined
      ? undefined
      : view.models?.candidateCustody?.artifacts.find(
          (artifact) => artifact.modelId === endgame.candidate?.modelId,
        );
  const nominationArtifact =
    commandModal?.kind === "nominate"
      ? view.models?.candidateCustody?.artifacts.find(
          (artifact) => artifact.modelId === commandModal.modelId,
        )
      : undefined;

  const execute = (command: Parameters<BrowserGameRuntime["validate"]>[0]): boolean =>
    executeCommand(runtime, command, setNotice);

  function closeModal(): void {
    setCommandModal(undefined);
    setConfirmationText("");
  }

  /** What a next step opens is under the other answers, so bring it into view. */
  function openNextStep(nextStep: SafetyNextStep): void {
    setHeldSelection({ ...selection, nextStep });
    window.requestAnimationFrame(() => {
      boardRef.current
        ?.querySelector(
          nextStep === "fix"
            ? ".targeted-safety-responses"
            : ".capability-proof-composer",
        )
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  function openRetirement(): void {
    setConfirmationText("");
    setCommandModal({ kind: "retire", step: "configure" });
  }

  function openDeployNow(): void {
    setConfirmationText("");
    setCommandModal({ kind: "deploy" });
  }

  function clearCandidateAlarm(artifact: NonNullable<typeof nominatedArtifact>): void {
    if (
      artifact.incidentReview?.isolationRequired === true &&
      !execute(isolateCandidateArtifactCommand(view, artifact.modelId))
    ) {
      return;
    }
    if (execute(resolveCandidateIncidentCommand(view, artifact.modelId))) {
      setReview({
        text: alarmVerdict(runtime.getView(), artifact.modelId),
        at: moment,
      });
    }
  }

  function respond(id: string): void {
    const response = id as Parameters<typeof candidateSafetyResponseCommand>[1];
    if (execute(candidateSafetyResponseCommand(view, response))) {
      setHeldSelection({ ...selection, nextStep: undefined });
    }
  }

  function configureRetirement(): void {
    if (endgame.candidate === undefined) return;
    if (
      execute(
        configureCandidateRetirementCommand(
          view,
          endgame.candidate.modelId,
          retirementProcedure,
          retirementDisposition,
        ),
      )
    ) {
      setCommandModal({ kind: "retire", step: "command" });
      setConfirmationText("");
    }
  }

  const deployPhrase =
    endgame.commandRail.deployNow.confirmationPhrase ??
    `DEPLOY ${endgame.candidate?.displayName ?? "CANDIDATE"}`;

  function deployNow(): void {
    if (
      endgame.candidate !== undefined &&
      execute(transmitDeploymentCommand(view, endgame.candidate.modelId, deployPhrase))
    )
      closeModal();
  }

  function commitRoute(route: RouteAction, suppliedConfirmation?: string): void {
    if (actions?.kind !== "final-review") return;
    if (
      execute(
        deploymentModeCommand(
          view,
          route.id as ChooseDeploymentModeCommand["modeId"],
          suppliedConfirmation,
          routeProgrammeId(
            actions,
            route.id,
            selection.prosperityProgrammeId,
          ) as ChooseDeploymentModeCommand["prosperityProgrammeId"],
        ),
      )
    )
      closeModal();
  }

  // Only a result against the claim leaves the tested model waiting for a new proof.
  const disputed = isDisputedClaim(actions);
  const wouldReact = view.race?.wouldReact;
  const proofComposer =
    proofActions !== undefined && !proofActions.committed ? (
      <ProofComposer
        actions={proofActions}
        repeat={actions.kind === "evidence-sprint"}
        rivalReaction={wouldReact?.["confirmed-claim"]}
        combination={selectedProofCombination}
        selectedChallengeId={effectiveChallenge}
        selectedVerifierId={effectiveVerifier}
        onChallenge={(challengeId) =>
          setHeldSelection({
            ...selection,
            challengeId,
            ...(effectiveVerifier === undefined
              ? { verifierId: proofActions.verifiers[0]?.id }
              : {}),
          })
        }
        onVerifier={(verifierId) => setHeldSelection({ ...selection, verifierId })}
        onCommit={(combination) => {
          setConfirmationText("");
          setCommandModal({ kind: "proof", combination });
        }}
      />
    ) : null;

  const stageTitle =
    actions.kind === "candidate-activation"
      ? "Choose your candidate"
      : actions.kind === "confirmation"
        ? disputed
          ? "The claim is disputed"
          : "Prove the capability claim"
        : actions.kind === "evidence-sprint"
          ? "Decide what to do with it"
          : actions.kind === "pressure-collision"
            ? "The evidence has met the world"
            : actions.kind === "final-review"
              ? "Choose how to launch it"
              : actions.kind === "retirement-attempt"
                ? actions.archiveDisposition === "destroy-all-weights"
                  ? "The shutdown is not proven. Order it again."
                  : "The shutdown is not proven. Order it again, or keep less."
                : actions.kind === "recovery"
                  ? "Recovery under supervision"
                  : "Deployment route in progress";

  return (
    <section
      ref={boardRef}
      className={`crisis-board crisis-board-redesign stage-${actions.kind}`}
      aria-labelledby="crisis-board-title"
    >
      <header className="endgame-stage-heading">
        <div>
          <p className="eyebrow">TENSE ENDGAME // {endgame.stageLabel}</p>
          <h2 id="crisis-board-title">{stageTitle}</h2>
        </div>
        <span>
          {endgame.maxClockSpeed === "paused"
            ? "CLOCK STOPPED FOR HUMAN DECISION"
            : "TIME MAY RUN · UP TO 4×"}
        </span>
      </header>
      {nominatedArtifact === undefined ? null : (
        <CandidateAlarmPanel
          artifact={nominatedArtifact}
          retirementAvailable={endgame.commandRail.retirement.available}
          onClear={() => clearCandidateAlarm(nominatedArtifact)}
          onRetire={openRetirement}
        />
      )}
      {/* In the place of the alarm it closed, where the player is looking. */}
      {reviewVerdict === undefined ? null : (
        <p className="crisis-notice" role="status">
          {reviewVerdict}
        </p>
      )}

      {/* A model that was shut down leaves nothing to launch, so nothing to ask. */}
      {actions.kind === "recovery" ? null : (
        <FourAnswers
          endgame={endgame}
          race={view.race}
          {...(actions.kind === "rollout"
            ? {
                route: {
                  displayName: actions.deploymentModeName,
                  risk: actions.controlRisk,
                },
              }
            : {})}
        />
      )}

      {endgame.safetyWorkNote === undefined ? null : (
        <p className="crisis-notice safety-work-note">{endgame.safetyWorkNote}</p>
      )}

      {actions.kind === "candidate-activation" ? (
        <ActivationBoard
          actions={actions}
          onNominate={(modelId) => {
            const option = actions.options.find((item) => item.modelId === modelId);
            if (option !== undefined)
              setCommandModal({
                kind: "nominate",
                modelId,
                displayName: option.displayName,
                trainedAtTick: option.trainedAtTick,
                ...(option.measuredFrontierCapability === undefined
                  ? {}
                  : {
                      measuredFrontierCapability: option.measuredFrontierCapability,
                    }),
                accessLevel: option.accessLevel,
              });
          }}
        />
      ) : null}
      {disputed ? (
        <DisputedStep
          rail={endgame.commandRail}
          testing={selection.nextStep === "test"}
          onTest={() => openNextStep("test")}
          onDeploy={openDeployNow}
          onWithdraw={openRetirement}
        />
      ) : null}
      {actions.kind === "confirmation" && (!disputed || selection.nextStep === "test")
        ? proofComposer
        : null}
      {actions.kind === "confirmation" && actions.committed ? (
        <ProofInProgress actions={actions} candidate={endgame.candidate} />
      ) : null}
      {actions.kind === "evidence-sprint" ? (
        <SafetyPlan
          actions={actions}
          fixing={selection.nextStep === "fix"}
          nextStep={
            <NextStep
              actions={actions}
              retirement={endgame.commandRail.retirement}
              chosen={selection.nextStep}
              onChoose={openNextStep}
              onLaunch={() => setCommandModal({ kind: "launch" })}
              onWithdraw={openRetirement}
            />
          }
          onAdopt={(modelId) => execute(nominateCandidateCommand(view, modelId))}
          onCommit={(id) => {
            const response =
              actions.kind === "evidence-sprint"
                ? actions.responses.find((each) => each.id === id)
                : undefined;
            // Only one fix fits before the launch, so it asks first. The rest don't use it up.
            if (response === undefined || id === EMERGENCY_DIAGNOSIS) respond(id);
            else setCommandModal({ kind: "fix", response });
          }}
        >
          {proofComposer}
        </SafetyPlan>
      ) : null}
      {actions.kind === "pressure-collision" ? (
        <PressureBoard
          actions={actions}
          onResponse={(id) => execute(pressureCollisionCommand(view, id))}
          onReview={() => execute(enterFinalReviewCommand(view))}
        />
      ) : null}
      {actions.kind === "final-review" ? (
        <FinalReview
          actions={actions}
          selectedProgrammeId={selection.prosperityProgrammeId}
          rivalReaction={wouldReact?.["public-trial"]}
          onProgramme={(prosperityProgrammeId) =>
            setHeldSelection({ ...selection, prosperityProgrammeId })
          }
          onRoute={(route) => {
            setConfirmationText("");
            setCommandModal({ kind: "route", route });
          }}
        />
      ) : null}
      {actions.kind === "rollout" ? (
        <RolloutBoard
          actions={actions}
          onOpenDecision={() => onRolloutDecisionRequested?.()}
        />
      ) : null}
      {actions.kind === "retirement-attempt" ? (
        <RetirementStatus
          actions={actions}
          available={endgame.commandRail.retirement.available}
          onRetry={openRetirement}
        />
      ) : null}
      {actions.kind === "recovery" ? (
        <RecoveryBoard
          actions={actions}
          onChoose={(id) => execute(choosePostRetirementPathCommand(view, id))}
        />
      ) : null}

      {notice === undefined ? null : (
        <p className="crisis-notice" role="status">
          {notice}
        </p>
      )}

      <CrisisClocks endgame={endgame} race={view.race} />
      <ProofHistory history={endgame.proofHistory} />
      <CommandRail endgame={endgame} onRetire={openRetirement} onDeploy={openDeployNow} />

      {commandModal === undefined ? null : commandModal.kind === "retire" ? (
        <CandidateRetirementDialog
          displayName={endgame.candidate?.displayName ?? "candidate"}
          plan={endgame.commandRail.retirement}
          rivalReaction={wouldReact?.withdrawal}
          procedureId={retirementProcedure}
          dispositionId={retirementDisposition}
          reviewed={commandModal.step === "command"}
          confirmationPhrase={
            endgame.commandRail.retirement.confirmationPhrase ??
            `RETIRE ${endgame.candidate?.displayName ?? "CANDIDATE"}`
          }
          confirmationText={confirmationText}
          onOpen={() => runtime.pause("window")}
          onClose={closeModal}
          onProcedureChange={setRetirementProcedure}
          onDispositionChange={setRetirementDisposition}
          onReview={configureRetirement}
          onChangePacket={() => {
            setCommandModal({ kind: "retire", step: "configure" });
            setConfirmationText("");
          }}
          onConfirmationChange={setConfirmationText}
          onTransmit={(order) => {
            if (
              endgame.candidate !== undefined &&
              execute(
                transmitCandidateRetirementCommand(
                  view,
                  endgame.candidate.modelId,
                  order,
                ),
              )
            )
              closeModal();
          }}
        />
      ) : (
        <ModalFocusBoundary onOpen={() => runtime.pause("window")} onEscape={closeModal}>
          <div
            className={`critical-access-backdrop endgame-command-backdrop command-${commandModal.kind}`}
          >
            <section
              className="critical-access-dialog endgame-manual-command"
              role="dialog"
              aria-modal="true"
              aria-labelledby="endgame-command-title"
            >
              {commandModal.kind === "proof" ? (
                <>
                  <p className="eyebrow">CAPABILITY PROOF // AUTHORISATION</p>
                  <h2 id="endgame-command-title">
                    {`Authorise ${commandModal.combination.displayName}?`}
                  </h2>
                  <p>Spend the quoted resources and start the proof project now.</p>
                  <dl className="proof-confirmation-summary">
                    <div>
                      <dt>CLAIM IF CONFIRMED</dt>
                      <dd>{capabilityClaimLabel(commandModal.combination.claimScope)}</dd>
                    </div>
                    <div>
                      <dt>EVIDENCE STANDARD</dt>
                      <dd>{commandModal.combination.integrityLabel}</dd>
                    </div>
                    <div>
                      <dt>TIME AND COST</dt>
                      <dd>{formatCost(commandModal.combination)}</dd>
                    </div>
                    <div>
                      <dt>IF IT IS A FALSE DAWN</dt>
                      <dd>
                        {String(
                          proofActions?.verifiers.find(
                            ({ id }) => id === commandModal.combination.verifierId,
                          )?.falseDawnPauseWeeks ?? 0,
                        )}{" "}
                        weeks before another nomination
                      </dd>
                    </div>
                    <div>
                      <dt>PERMISSION CHANGE</dt>
                      <dd>
                        {endgame.candidate?.accessLabel ?? "Current access unavailable"}
                        {" → "}
                        {(endgame.candidate?.accessLevel ?? 0) >=
                        commandModal.combination.accessRequired
                          ? (endgame.candidate?.accessLabel ?? "unchanged")
                          : `Access ${String(commandModal.combination.accessRequired)} · ${commandModal.combination.accessLabel}`}
                      </dd>
                    </div>
                    <div>
                      <dt>ACCESS-RISK INDEX</dt>
                      <dd>
                        {(endgame.candidate?.accessLevel ?? 0) >=
                        commandModal.combination.accessRequired
                          ? String(endgame.candidate?.accessRiskPercent ?? 0)
                          : String(commandModal.combination.accessRiskPercent)}
                        /100
                      </dd>
                    </div>
                  </dl>
                  <div className="proof-access-warning">
                    <strong>ACCESS IS A PERSISTENT PERMISSION LEVEL</strong>
                    <p>
                      {(endgame.candidate?.accessLevel ?? 0) >=
                      commandModal.combination.accessRequired
                        ? "The candidate already has the access this test needs, so nothing changes."
                        : "The protocol raises access automatically. It stays raised until you reduce it after the proof."}
                    </p>
                    <small>
                      Systems in scope:{" "}
                      {((endgame.candidate?.accessLevel ?? 0) >=
                      commandModal.combination.accessRequired
                        ? endgame.candidate?.exposedSystems
                        : commandModal.combination.accessSystems
                      )?.join(" · ") ?? "Unavailable"}
                    </small>
                  </div>
                  <ul className="manual-command-warnings">
                    {commandModal.combination.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                  <ConfirmationDecisionContext
                    endgame={endgame}
                    actionCost={`${formatCost(commandModal.combination)} · charged when authorised`}
                  />
                  <footer>
                    <button type="button" className="secondary" onClick={closeModal}>
                      Reconsider proof design
                    </button>
                    <button
                      type="button"
                      className="commit-proof-order"
                      disabled={!commandModal.combination.available}
                      onClick={() => {
                        if (
                          execute(
                            capabilityProofCommand(
                              view,
                              commandModal.combination.challengeId,
                              commandModal.combination.verifierId,
                            ),
                          )
                        ) {
                          closeModal();
                          setHeldSelection({ ...selection, nextStep: undefined });
                          onDecisionCommitted?.();
                        }
                      }}
                    >
                      Begin capability proof
                    </button>
                  </footer>
                </>
              ) : null}
              {commandModal.kind === "nominate" ? (
                nominationArtifact === undefined ? null : (
                  <CandidateNominationConfirmationContent
                    accessLevel={commandModal.accessLevel}
                    artifact={nominationArtifact}
                    displayName={commandModal.displayName}
                    endgame={endgame}
                    inFlightTraining={(view.facilities?.projects ?? []).filter(
                      (project) =>
                        project.kind === "training" &&
                        (project.status === "queued" ||
                          project.status === "active" ||
                          project.status === "paused"),
                    )}
                    {...(commandModal.measuredFrontierCapability === undefined
                      ? {}
                      : {
                          measuredFrontierCapability:
                            commandModal.measuredFrontierCapability,
                        })}
                    trainedAtTick={commandModal.trainedAtTick}
                    onCancel={closeModal}
                    onConfirm={() => {
                      if (
                        execute(
                          nominateCandidateCommand(
                            view,
                            commandModal.modelId,
                            (view.facilities?.projects ?? []).some(
                              (project) =>
                                project.kind === "training" &&
                                (project.status === "queued" ||
                                  project.status === "active" ||
                                  project.status === "paused"),
                            ),
                          ),
                        )
                      )
                        closeModal();
                    }}
                  />
                )
              ) : null}
              {commandModal.kind === "deploy" ? (
                <>
                  <p className="eyebrow">FINAL WORLD-SCALE ORDER // ZERO PREPARATION</p>
                  <h2 id="endgame-command-title">Deploy now.</h2>
                  <p>{endgame.commandRail.deployNow.warning}</p>
                  <ul className="manual-command-warnings">
                    <li>
                      No further proof, mitigation, trial, or institutional preparation
                      will occur.
                    </li>
                    <li>The candidate receives root and external-network access.</li>
                    <li>The order cannot be recalled once it is sent.</li>
                  </ul>
                  <FourAnswers endgame={endgame} race={view.race} />
                  <LaunchStakes deployNow={endgame.commandRail.deployNow} />
                  <ConfirmationDecisionContext
                    endgame={endgame}
                    actionCost="Immediate · zero preparation weeks · 0 Aura"
                  />
                  <TypedOrder
                    phrase={deployPhrase}
                    value={confirmationText}
                    onChange={setConfirmationText}
                    onSubmit={deployNow}
                  >
                    Type <strong>{deployPhrase}</strong> to transmit
                  </TypedOrder>
                  <footer>
                    <button type="button" className="secondary" onClick={closeModal}>
                      Keep preparing
                    </button>
                    <button
                      type="button"
                      className="danger deploy-order"
                      disabled={!typedOrderMatches(confirmationText, deployPhrase)}
                      onClick={deployNow}
                    >
                      Transmit DEPLOY order
                    </button>
                  </footer>
                </>
              ) : null}
              {commandModal.kind === "fix" ? (
                <>
                  <p className="eyebrow">CHAPTER TWO // THE ONE FIX</p>
                  <h2 id="endgame-command-title">{commandModal.response.displayName}?</h2>
                  <p>
                    There is time for only one fix. After it comes the launch, with no
                    more tests.
                  </p>
                  {actions.kind === "evidence-sprint" && actions.unproven ? (
                    <ul className="manual-command-warnings">
                      <li>
                        No test has shown clearly what this model can do. Without that, a
                        launch can&apos;t end in a full victory.
                      </li>
                    </ul>
                  ) : null}
                  <ConfirmationDecisionContext
                    endgame={endgame}
                    actionCost={formatCost(commandModal.response)}
                  />
                  <footer>
                    <button type="button" className="secondary" onClick={closeModal}>
                      Look at the others
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        respond(commandModal.response.id);
                        closeModal();
                      }}
                    >
                      Start this fix
                    </button>
                  </footer>
                </>
              ) : null}
              {commandModal.kind === "launch" ? (
                <>
                  <p className="eyebrow">CHAPTER TWO // LAST CHANCE TO FIX OR TEST</p>
                  <h2 id="endgame-command-title">
                    Plan the launch of {endgame.candidate?.displayName ?? "this model"}?
                  </h2>
                  <p>
                    This ends the safety work. You can&apos;t come back to fix or test it,
                    though you can still withdraw it.
                  </p>
                  <FourAnswers endgame={endgame} race={view.race} />
                  <footer>
                    <button type="button" className="secondary" onClick={closeModal}>
                      Keep working on it
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        respond(LAUNCH_AS_IT_IS);
                        closeModal();
                      }}
                    >
                      End safety work
                    </button>
                  </footer>
                </>
              ) : null}
              {commandModal.kind === "route" ? (
                <>
                  <p className="eyebrow">
                    ROUTE COMMITMENT // ACCESS {commandModal.route.accessLevel}
                  </p>
                  <h2 id="endgame-command-title">{commandModal.route.displayName}</h2>
                  <p>{commandModal.route.limitation}</p>
                  <FourAnswers
                    endgame={endgame}
                    race={view.race}
                    route={{
                      displayName: commandModal.route.displayName,
                      risk: commandModal.route.controlRisk,
                    }}
                  />
                  <LaunchStakes deployNow={endgame.commandRail.deployNow} />
                  <ConfirmationDecisionContext
                    endgame={endgame}
                    actionCost={formatCost({
                      durationWeeks: commandModal.route.rolloutWeeks,
                      cashCostMillions: 0,
                      auraCost: commandModal.route.auraCost,
                    })}
                  />
                  {commandModal.route.confirmationPhrase === undefined ? null : (
                    <TypedOrder
                      phrase={commandModal.route.confirmationPhrase}
                      value={confirmationText}
                      onChange={setConfirmationText}
                      onSubmit={() =>
                        commitRoute(
                          commandModal.route,
                          commandModal.route.confirmationPhrase,
                        )
                      }
                    >
                      Type <strong>{commandModal.route.confirmationPhrase}</strong> to
                      commit
                    </TypedOrder>
                  )}
                  <footer>
                    <button type="button" className="secondary" onClick={closeModal}>
                      Return to review
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={
                        commandModal.route.confirmationPhrase !== undefined &&
                        !typedOrderMatches(
                          confirmationText,
                          commandModal.route.confirmationPhrase,
                        )
                      }
                      onClick={() =>
                        commitRoute(
                          commandModal.route,
                          commandModal.route.confirmationPhrase,
                        )
                      }
                    >
                      Commit route
                    </button>
                  </footer>
                </>
              ) : null}
            </section>
          </div>
        </ModalFocusBoundary>
      )}
    </section>
  );
}
