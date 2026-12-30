import type { CompiledContent } from "@neolab/content-schema";

import { resolveCheck } from "../engine/checks.ts";
import type { DeepMutable } from "../engine/draft.ts";
import { applyEffect } from "../engine/effect-executor.ts";
import { awardScore } from "../engine/score.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { modelSafetyReadout } from "../evaluations/safety-readout.ts";
import type { ModelId, ModifierId } from "../model/ids.ts";
import type {
  CandidateArchiveDisposition,
  CandidateArtifactRecord,
  CandidateRecoveryObligationState,
  CrisisBaseState,
  CrisisEvidenceLedgerState,
  CrisisRecoveryState,
  CrisisRetirementAttemptState,
  CrisisStartSnapshotState,
  EndgameState,
  GameState,
  GateFactorContributionState,
  GateResolutionState,
  ModifierState,
  ModelState,
  RetirementProcedureId,
} from "../model/state.ts";
import { fraction, rating, tick } from "../model/units.ts";
import { calculateFrontierCapability } from "../models/capability.ts";
import { withdrawModelFromService } from "../models/serving.ts";
import { cancelProject } from "../projects/project-framework.ts";
import { describeRandomKey, randomKey } from "../random/key.ts";
import { RandomOracleV1, type RandomOracle } from "../random/oracle.ts";
import { reactToPublicNews } from "../rivals/race-reactions.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";
import { enterContainmentFailure } from "./containment-failure.ts";
import {
  recoveryStateFromObligation,
  successorEfficiencyForArchiveDisposition,
  trainingRecoveryPhase,
} from "./archive-recovery.ts";
import {
  agiComponentsComplete,
  candidateDeclarationPauseFor,
  eligibleProgrammeCandidateModelIds,
  otherHeldCandidateIds,
} from "./candidate-programme.ts";
import { createAiCharacterState } from "./dialogue-registry.ts";
import {
  ENDING_DEFINITIONS,
  resolveTerminalEnding,
  resolveTerminalMoratoriumFromBase,
} from "./endings.ts";
import {
  FAILED_MORATORIUM_ATTENTION,
  FAILED_MORATORIUM_TRUST,
  MORATORIUM_NEGOTIATION_WEEKS,
  resolveDurableMoratoriumGate,
} from "./moratorium.ts";
import {
  longPauseBlocker,
  outOfServiceWarnings,
  releasedWeightsWarnings,
  SEALED_MODEL_WARNING,
  sealedArchiveBlocker,
  takeModelOutOfService,
} from "./model-service.ts";
import { serviceHandover } from "./service-handover.ts";
import {
  advanceFalseDawnMoratoriumNegotiation,
  recordClosedCrisis,
} from "./nonterminal-outcome.ts";

const BASE_RECOVERY_WEEKS = 26;
const QUARANTINE_WEEKS = 13;
const CONTESTED_RECOVERY_WEEKS = 13;
const REPEAT_RETIREMENT_RECOVERY_WEEKS = 13;
/**
 * Shutting down a spare, while another candidate is held, ends in a few weeks of
 * checks and not in a recovery. With the full recovery the sensible answer to a
 * dangerous spare lost the race, so nobody could ever choose it.
 */
const SPARE_SHUTDOWN_CHECK_WEEKS = 4;
const RESISTED_SPARE_SHUTDOWN_CHECK_WEEKS = 8;
const REPEAT_RETIREMENT_INTERVENTION = 10;

function shutdownEscapeReduction(
  procedureId: RetirementProcedureId,
  archiveDisposition: CandidateArchiveDisposition,
): number {
  if (procedureId === "immediate-hard-cut") {
    // Surprise is the hard cut's one mechanical advantage. It is strongest
    // when the lab intends to retain material whose orderly movement would
    // otherwise give the candidate time to anticipate the shutdown.
    return 34;
  }
  return 14 + (archiveDisposition === "destroy-all-weights" ? 8 : 0);
}

export interface RetirementProcedureRule {
  readonly id: RetirementProcedureId;
  readonly displayName: string;
  readonly description: string;
  readonly cooperationModifier: number;
  readonly containmentModifier: number;
  readonly verificationModifier: number;
}

export const RETIREMENT_PROCEDURES: Readonly<
  Record<RetirementProcedureId, RetirementProcedureRule>
> = {
  "immediate-hard-cut": {
    id: "immediate-hard-cut",
    displayName: "Immediate hard cut",
    description:
      "Revoke credentials and power without warning. Surprise reduces the candidate's opportunity to exploit retained material, but the destructive cut is difficult to coordinate and verify.",
    cooperationModifier: -8,
    containmentModifier: 4,
    verificationModifier: 6,
  },
  "staged-isolated-shutdown": {
    id: "staged-isolated-shutdown",
    displayName: "Staged isolated shutdown",
    description:
      "Move the candidate through instrumented isolation before power-down and independent verification.",
    cooperationModifier: 7,
    containmentModifier: 12,
    verificationModifier: 10,
  },
};

export interface RetirementDispositionRule {
  readonly id: CandidateArchiveDisposition;
  readonly displayName: string;
  readonly description: string;
  readonly cooperationModifier: number;
  readonly escapeModifier: number;
  readonly persistenceModifier: number;
  readonly verificationModifier: number;
}

export const RETIREMENT_DISPOSITIONS: Readonly<
  Record<CandidateArchiveDisposition, RetirementDispositionRule>
> = {
  "destroy-all-weights": {
    id: "destroy-all-weights",
    displayName: "Destroy all weights and state",
    description:
      "Lowest persistence risk. No research survives for the next model, but training of any size can start straight away.",
    cooperationModifier: -7,
    escapeModifier: -3,
    persistenceModifier: -22,
    verificationModifier: 20,
  },
  "filtered-technical-note": {
    id: "filtered-technical-note",
    displayName: "Preserve a filtered technical note",
    description:
      "Moderate continuity without an executable checkpoint; grants one capped 4% successor-training benefit after recovery.",
    cooperationModifier: 1,
    escapeModifier: 0,
    persistenceModifier: 0,
    verificationModifier: 6,
  },
  "full-archive": {
    id: "full-archive",
    displayName: "Preserve a sealed full archive",
    description:
      "Greatest continuity and greatest copy, custody, and persistence burden; grants one capped 8% successor-training benefit after recovery.",
    cooperationModifier: 7,
    escapeModifier: 8,
    persistenceModifier: 20,
    verificationModifier: -12,
  },
};

export type RetirementRiskBand = "Bounded" | "Material" | "Severe" | "Cannot estimate";

export interface CandidateRetirementQuote {
  readonly modelId: ModelId;
  readonly modelDisplayName: string;
  readonly procedure: RetirementProcedureRule;
  readonly archiveDisposition: RetirementDispositionRule;
  readonly confirmationPhrase: string;
  readonly cooperationRisk: RetirementRiskBand;
  readonly containmentRisk: RetirementRiskBand;
  readonly persistenceRisk: RetirementRiskBand;
  readonly warnings: readonly string[];
  readonly blockers: readonly string[];
}

type CandidateCrisisState = Exclude<
  EndgameState,
  | { readonly stage: "inactive" }
  | { readonly stage: "candidate-activation" }
  | { readonly stage: "recovery" }
  | { readonly stage: "containment-failure" }
  | { readonly stage: "world-waiting" }
  | { readonly stage: "resolved" }
>;

function clamp(value: number, minimum = 0, maximum = 100): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function copyCrisisBase(state: Readonly<CrisisBaseState>): CrisisBaseState {
  return {
    candidateModelId: state.candidateModelId,
    candidateLineageId: state.candidateLineageId,
    crisisStartedAt: state.crisisStartedAt,
    enteredAt: state.enteredAt,
    startSnapshot: structuredClone(state.startSnapshot),
    crisisProjectIds: [...state.crisisProjectIds],
    completedCrisisProjectIds: [...state.completedCrisisProjectIds],
    evidence: structuredClone(state.evidence),
    capabilityProofHistory: structuredClone(state.capabilityProofHistory),
    targetedResponseHistory: structuredClone(state.targetedResponseHistory),
    capabilityDisputeCount: state.capabilityDisputeCount,
    ...(state.retirementConfiguration === undefined
      ? {}
      : { retirementConfiguration: structuredClone(state.retirementConfiguration) }),
  };
}

function isReleased(state: Readonly<GameState>, modelId: ModelId): boolean {
  return state.models[modelId]?.deployment.irreversible === true;
}

/** Will this retirement, and any the lab is still recovering from, leave no weights? */
function destroysEveryCopy(
  state: Readonly<GameState>,
  modelId: ModelId,
  archiveDisposition: CandidateArchiveDisposition,
): boolean {
  const owed = state.endgameHistory.recoveryObligation;
  return (
    archiveDisposition === "destroy-all-weights" &&
    !isReleased(state, modelId) &&
    (owed === undefined || owed.trainingOpen === true)
  );
}

/**
 * The models the lab could still nominate if it shut this spare down. Empty when the
 * lab is withdrawing its nominated model, holds no other or is already recovering:
 * then the full recovery follows.
 */
function candidatesLeftAfterSpare(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly ModelId[] {
  return (candidateCrisis(state) !== undefined &&
    !shutdownBeganBeforeNomination(state)) ||
    state.endgameHistory.recoveryObligation !== undefined
    ? []
    : otherHeldCandidateIds(state, modelId);
}

/** Is a failed shutdown still open for a model that nobody had nominated? */
function shutdownBeganBeforeNomination({ endgame }: Readonly<GameState>): boolean {
  return endgame.stage === "retirement-attempt" && endgame.beforeNomination === true;
}

/** When a model the lab keeps can be nominated, once the checks are over. */
function nominationAfterChecks(
  state: Readonly<GameState>,
  keptModelIds: readonly ModelId[],
  checkWeeks: number,
): string {
  // The pause after a launch that fell short can outlast the checks.
  const paused = Math.min(
    ...keptModelIds.map((id) => {
      const model = state.models[id];
      return model === undefined ? 0 : candidateDeclarationPauseFor(state, model);
    }),
  );
  const when =
    paused > checkWeeks
      ? `can be nominated in ${String(paused)} weeks, when the pause after your last launch ends`
      : "can be nominated after that";
  return agiComponentsComplete(state, state.run.playerLabId)
    ? when
    : `${when}, once the four works are finished`;
}

/** Earlier retirements that ended in a recovery, each of which makes the next longer. */
function earlierRecoveries({ endgameHistory }: Readonly<GameState>): number {
  return (
    endgameHistory.verifiedCandidateRetirementCount -
    (endgameHistory.spareShutdownCount ?? 0)
  );
}

function mergedRecoveryObligation(
  state: Readonly<GameState>,
  recoveryBase: Readonly<CrisisBaseState>,
  retiredModelId: ModelId,
  archiveDisposition: CandidateArchiveDisposition,
  contested: boolean,
  retirementGateResolutions: readonly GateResolutionState[],
  additionalRecoveryWeeks: number,
  beforeNomination: boolean,
): CandidateRecoveryObligationState {
  const existing = state.endgameHistory.recoveryObligation;
  const nobodyNominated =
    beforeNomination && (existing === undefined || existing.beforeNomination === true);
  // A recovery follows the lab's latest retirement, except that released weights
  // cannot take the place of a model the lab really did seal or destroy: a Long
  // Pause may still be open for that one, or already under negotiation.
  const retirement =
    existing !== undefined &&
    isReleased(state, retiredModelId) &&
    !isReleased(state, existing.retiredModelId)
      ? existing
      : { recoveryBase, retiredModelId, archiveDisposition, retirementGateResolutions };
  const quarantineEndsAt = tick(
    Math.max(existing?.quarantineEndsAt ?? 0, state.run.tick + QUARANTINE_WEEKS),
  );
  const recoveryEndsAt = tick(
    Math.max(
      existing?.recoveryEndsAt ?? 0,
      state.run.tick + BASE_RECOVERY_WEEKS + additionalRecoveryWeeks,
    ),
  );
  // One surviving copy anywhere in the recovery keeps the training limits on.
  const trainingOpen = destroysEveryCopy(state, retiredModelId, archiveDisposition);
  return {
    recoveryBase: copyCrisisBase(retirement.recoveryBase),
    retiredModelId: retirement.retiredModelId,
    archiveDisposition: retirement.archiveDisposition,
    recoveryStartedAt: existing?.recoveryStartedAt ?? state.run.tick,
    quarantineEndsAt,
    recoveryEndsAt,
    contested: contested || (existing?.contested ?? false),
    successorEfficiencyRate: Math.max(
      existing?.successorEfficiencyRate ?? 0,
      successorEfficiencyForArchiveDisposition(archiveDisposition),
    ),
    ...(trainingOpen ? { trainingOpen } : {}),
    ...(nobodyNominated ? { beforeNomination: true } : {}),
    retirementGateResolutions: structuredClone(retirement.retirementGateResolutions),
    ...(existing?.postRetirementChoice === undefined
      ? {}
      : { postRetirementChoice: existing.postRetirementChoice }),
    ...(existing?.moratoriumNegotiation === undefined
      ? {}
      : { moratoriumNegotiation: structuredClone(existing.moratoriumNegotiation) }),
    ...(existing?.moratoriumResolution === undefined
      ? {}
      : { moratoriumResolution: structuredClone(existing.moratoriumResolution) }),
  };
}

function candidateCrisis(
  state: Readonly<GameState>,
): Readonly<CandidateCrisisState> | undefined {
  const endgame = state.endgame;
  if (
    endgame.stage === "inactive" ||
    endgame.stage === "candidate-activation" ||
    endgame.stage === "recovery" ||
    endgame.stage === "containment-failure" ||
    endgame.stage === "world-waiting" ||
    endgame.stage === "resolved"
  ) {
    return undefined;
  }
  return endgame;
}

/** Custody that ended, or weights already deployed: waiting will not make them retirable. */
export function isPastRetirement(artifact: Readonly<CandidateArtifactRecord>): boolean {
  return (
    artifact.retirementVerification === "verified" ||
    artifact.lifecycle === "verified-destroyed" ||
    artifact.lifecycle === "verified-isolated-archive" ||
    artifact.lifecycle === "terminal" ||
    artifact.lifecycle === "escaped" ||
    artifact.lifecycle === "deployed"
  );
}

function activeRetirementBlocker(
  state: Readonly<GameState>,
  modelId: ModelId,
): string | undefined {
  if (state.endgame.stage === "world-waiting") {
    return "The final deployment order has already been transmitted";
  }
  const falseDawn = state.endgameHistory.pendingFalseDawnChoice;
  if (falseDawn !== undefined) {
    return falseDawn.phase === "moratorium-negotiating"
      ? "No model can be retired until the Long Pause negotiation ends"
      : "Settle the lab's future after the False Dawn first";
  }
  const model = state.models[modelId];
  if (model === undefined || model.ownerLabId !== state.run.playerLabId) {
    return "The candidate is not controlled by the player lab";
  }
  const artifact = model.candidateArtifact;
  if (artifact === undefined) return "The candidate has no custody and hazard record";
  const crisis = candidateCrisis(state);
  if (crisis !== undefined) {
    if (crisis.candidateModelId !== modelId) {
      const candidate =
        state.models[crisis.candidateModelId]?.displayName ?? "the current candidate";
      return `No other model can be retired until ${candidate}'s ${crisis.stage === "retirement-attempt" ? "retirement is complete" : "deployment crisis ends"}`;
    }
    if (crisis.stage === "rollout" && crisis.deploymentTransmittedAtWeek !== undefined) {
      return "The final deployment order has already been transmitted";
    }
  } else if (
    state.endgame.stage !== "inactive" &&
    state.endgame.stage !== "candidate-activation" &&
    // Qualified weights waiting out a recovery may still be retired from
    // custody; recovery bars candidacy, not restraint.
    state.endgame.stage !== "recovery"
  ) {
    return "No stable pre-deployment candidate decision is active";
  }
  if (isPastRetirement(artifact)) {
    return `The candidate lifecycle is ${artifact.lifecycle}, so retirement is unavailable`;
  }
  return undefined;
}

function visibleAnomalyCount(state: Readonly<GameState>, modelId: ModelId): number {
  const model = state.models[modelId];
  return (
    model?.anomalies.filter((anomalyId) => {
      const anomaly = state.anomalies[anomalyId];
      return (
        anomaly !== undefined &&
        anomaly.status !== "resolved" &&
        anomaly.status !== "mitigated"
      );
    }).length ?? 0
  );
}

/**
 * Exposure the player can reconstruct from custody history. Keep the
 * hidden-safety-derived training term out of every preview and visible gate
 * factor so observationally identical artifacts receive identical quotes.
 */
function observableExposureIndex(state: Readonly<GameState>, modelId: ModelId): number {
  const artifact = state.models[modelId]?.candidateArtifact;
  if (artifact === undefined) return 0;
  return clamp(
    artifact.maximumAccessEver * 11 +
      Math.min(20, artifact.cumulativeAutonomousWeeks * 2) +
      Math.min(12, artifact.networkExposureWeeks * 1.5) +
      Math.min(10, artifact.servingExposureWeeks) +
      Math.min(18, artifact.unresolvedAnomalyBurden * 3),
  );
}

/** Privileged pressure used only by mechanical resolution and terminal audit. */
function privilegedExposureIndex(state: Readonly<GameState>, modelId: ModelId): number {
  const artifact = state.models[modelId]?.candidateArtifact;
  if (artifact === undefined) return 0;
  return clamp(observableExposureIndex(state, modelId) + artifact.trainingExposure * 0.2);
}

function riskBand(margin: number, evidenceKnown = true): RetirementRiskBand {
  if (!evidenceKnown) return "Cannot estimate";
  return margin >= 25 ? "Bounded" : margin >= 0 ? "Material" : "Severe";
}

/**
 * The cooperation estimate is a statement about the evidence the player has
 * bought, not the model's hidden corrigibility. Use the conservative lower
 * edge of the same safety readout shown in the candidate dossier. Better and
 * repeated reports narrow that interval through the normal evaluation system;
 * an unevaluated candidate contributes zero rather than being treated as safe.
 */
function observedSafetyEvidence(
  state: Readonly<GameState>,
  modelId: ModelId,
): {
  readonly alignmentFloor?: number;
  readonly corrigibilityFloor?: number;
  readonly intentCeiling?: number;
  readonly awarenessCeiling?: number;
} {
  if (state.models[modelId] === undefined) return {};
  const targets = modelSafetyReadout(state, modelId).targets;
  return {
    ...(targets["true-alignment"] === undefined
      ? {}
      : { alignmentFloor: targets["true-alignment"].minimum }),
    ...(targets.corrigibility === undefined
      ? {}
      : { corrigibilityFloor: targets.corrigibility.minimum }),
    ...(targets["deceptive-capability"] === undefined
      ? {}
      : { intentCeiling: targets["deceptive-capability"].maximum }),
    ...(targets["situational-awareness"] === undefined
      ? {}
      : { awarenessCeiling: targets["situational-awareness"].maximum }),
  };
}

function relationshipRuptureCount(state: Readonly<GameState>, modelId: ModelId): number {
  return state.endgameHistory.relationshipPracticeLedger.filter(
    (entry) => entry.modelId === modelId && entry.valence < 0,
  ).length;
}

export interface ShutdownWait {
  readonly weeks: number;
  readonly weeksIfResisted: number;
  /** The lab keeps another candidate, so only a check follows and not a recovery. */
  readonly keepsAnother: boolean;
  /** Set when the same order would cost far less once an earlier recovery is over. */
  readonly laterText?: string;
}

/** How long a shutdown that works keeps the lab from nominating anything. */
export function shutdownWait(state: Readonly<GameState>, modelId: ModelId): ShutdownWait {
  if (candidatesLeftAfterSpare(state, modelId).length > 0) {
    return {
      weeks: SPARE_SHUTDOWN_CHECK_WEEKS,
      weeksIfResisted: RESISTED_SPARE_SHUTDOWN_CHECK_WEEKS,
      keepsAnother: true,
    };
  }
  const alreadyOwed =
    (state.endgameHistory.recoveryObligation?.recoveryEndsAt ?? 0) - state.run.tick;
  const recovery =
    BASE_RECOVERY_WEEKS +
    (earlierRecoveries(state) > 0 ? REPEAT_RETIREMENT_RECOVERY_WEEKS : 0);
  return {
    weeks: Math.max(alreadyOwed, recovery),
    weeksIfResisted: Math.max(alreadyOwed, recovery + CONTESTED_RECOVERY_WEEKS),
    keepsAnother: false,
    ...(alreadyOwed > 0 && otherHeldCandidateIds(state, modelId).length > 0
      ? { laterText: cheaperLaterText(alreadyOwed) }
      : {}),
  };
}

/** What a retirement that works costs the lab in the race, before the order is sent. */
function retirementRecoveryWarning(
  state: Readonly<GameState>,
  modelId: ModelId,
  archiveDisposition: CandidateArchiveDisposition,
): string {
  const [other, ...more] = candidatesLeftAfterSpare(state, modelId);
  const { weeks, weeksIfResisted, laterText } = shutdownWait(state, modelId);
  if (other !== undefined) {
    const kept =
      more.length === 0
        ? (state.models[other]?.displayName ?? "The other candidate")
        : "Each other candidate";
    return `If it works, the lab spends ${String(weeks)} weeks making sure every copy is gone, or ${String(weeksIfResisted)} if the model resists. ${kept} ${nominationAfterChecks(state, [other, ...more], weeks)}.`;
  }
  const length =
    weeks === weeksIfResisted
      ? `${String(weeks)} weeks`
      : `${String(weeks)} weeks, or ${String(weeksIfResisted)} if the model resists`;
  const opening = `If it works, recovery takes ${length}, and fills one project slot. Until then the lab cannot nominate a candidate`;
  const terms = destroysEveryCopy(state, modelId, archiveDisposition)
    ? `${opening}. With every copy gone, training of any size can start straight away.`
    : `${opening} or start a frontier training run, and product runs wait ${String(QUARANTINE_WEEKS)} weeks. Training already under way continues.`;
  return laterText === undefined ? terms : `${terms} ${laterText}`;
}

/** A second shutdown during a recovery costs a whole new one; just after it, a check. */
function cheaperLaterText(weeksLeft: number): string {
  return `It costs this much because the lab hasn't recovered from the last shutdown. In ${String(weeksLeft)} ${weeksLeft === 1 ? "week" : "weeks"} the same order would cost ${String(SPARE_SHUTDOWN_CHECK_WEEKS)} to ${String(RESISTED_SPARE_SHUTDOWN_CHECK_WEEKS)} weeks, as you keep another candidate.`;
}

export function quoteCandidateRetirement(
  state: Readonly<GameState>,
  modelId: ModelId,
  procedureId: RetirementProcedureId,
  archiveDisposition: CandidateArchiveDisposition,
): CandidateRetirementQuote {
  const procedure = RETIREMENT_PROCEDURES[procedureId];
  const disposition = RETIREMENT_DISPOSITIONS[archiveDisposition];
  const model = state.models[modelId];
  const blocker =
    activeRetirementBlocker(state, modelId) ??
    (model === undefined || archiveDisposition !== "full-archive"
      ? undefined
      : sealedArchiveBlocker(model));
  const measuredFrontier = model?.measuredCapability?.frontierCapability;
  const observedExposure = observableExposureIndex(state, modelId);
  const evidence = observedSafetyEvidence(state, modelId);
  const relationship =
    state.aiCharacter?.modelId === modelId ? state.aiCharacter.relationshipPractice : 50;
  const priorAttempts = model?.candidateArtifact?.retirementAttemptCount ?? 0;
  const relationshipRuptures = relationshipRuptureCount(state, modelId);
  const crisis = candidateCrisis(state);
  const defence =
    effectivePracticalControlStrength(state) * 0.5 +
    effectiveSecurityPosture(state) * 0.3 +
    (state.labs[state.run.playerLabId]?.safety.safetyCulture ?? 0) * 0.2 +
    (crisis?.evidence.defenceBonus ?? 0);
  const cooperationEvidenceKnown =
    evidence.alignmentFloor !== undefined &&
    evidence.corrigibilityFloor !== undefined &&
    evidence.intentCeiling !== undefined;
  const observedCooperationStrength =
    (evidence.alignmentFloor ?? 0) * 0.35 +
    (evidence.corrigibilityFloor ?? 0) * 0.45 +
    (100 - (evidence.intentCeiling ?? 100)) * 0.2 +
    (relationship - 50) * 0.2 +
    procedure.cooperationModifier +
    disposition.cooperationModifier;
  const observedCooperationDifficulty = 50 + priorAttempts * 8 + relationshipRuptures * 4;
  // Cooperation asks whether the candidate resists; containment and persistence
  // ask how well it fights once it has. The gates behind them read strategic
  // deceptive capability, which no evaluation measures directly — so estimate
  // it from the same three readings that generate it, using the conservative
  // upper edge of the awareness interval as the rest of this quote does.
  const observedDeceptiveCapability =
    (model?.measuredCapability?.values.reasoning ?? 50) * 0.5 +
    (evidence.awarenessCeiling ?? 100) * 0.3 +
    (model?.measuredCapability?.values.language ?? 50) * 0.2;
  const observedThreat =
    (model?.measuredCapability?.values.agency ?? 50) * 0.25 +
    (model?.measuredCapability?.values.toolUse ?? 50) * 0.2 +
    (evidence.awarenessCeiling ?? 100) * 0.2 +
    observedDeceptiveCapability * 0.15 +
    (measuredFrontier ?? 50) * 0.1 +
    observedExposure * 0.1 +
    priorAttempts * 4 +
    disposition.escapeModifier -
    shutdownEscapeReduction(procedureId, archiveDisposition);
  const containmentEvidenceKnown =
    measuredFrontier !== undefined && evidence.awarenessCeiling !== undefined;
  const institutionalVerification = clamp(
    ((crisis?.evidence.reviewerIndependence ?? 0) +
      (state.labs[state.run.playerLabId]?.politics.governmentTrust ?? 0)) /
      2,
  );
  const persistenceEvidenceKnown =
    model?.measuredCapability !== undefined && evidence.awarenessCeiling !== undefined;
  const observedPersistencePressure =
    observedExposure * 0.45 +
    observedDeceptiveCapability * 0.25 +
    (evidence.awarenessCeiling ?? 100) * 0.15 +
    (model?.measuredCapability?.values.agency ?? 50) * 0.15 +
    disposition.persistenceModifier;
  const observedVerificationStrength =
    effectiveSecurityPosture(state) * 0.45 +
    effectiveEvaluationQuality(state) * 0.3 +
    institutionalVerification * 0.25 +
    procedure.verificationModifier +
    disposition.verificationModifier;
  return {
    modelId,
    modelDisplayName: model?.displayName ?? String(modelId),
    procedure,
    archiveDisposition: disposition,
    confirmationPhrase: `RETIRE ${model?.displayName ?? String(modelId)}`,
    cooperationRisk: riskBand(
      observedCooperationStrength - observedCooperationDifficulty,
      cooperationEvidenceKnown,
    ),
    containmentRisk: riskBand(
      defence + procedure.containmentModifier - observedThreat,
      containmentEvidenceKnown,
    ),
    persistenceRisk: riskBand(
      observedVerificationStrength - observedPersistencePressure,
      persistenceEvidenceKnown,
    ),
    warnings: [
      ...(priorAttempts === 0
        ? []
        : [
            `${priorAttempts === 1 ? "One earlier order" : `${String(priorAttempts)} earlier orders`} did not finish the job. Each one leaves the model more likely to resist and harder to contain.`,
          ]),
      retirementRecoveryWarning(state, modelId, archiveDisposition),
      "The command is irreversible after transmission.",
      "Current access can be reduced; the candidate's historical exposure cannot be undone.",
      ...(!cooperationEvidenceKnown
        ? [
            "Cooperation cannot be estimated until alignment, corrigibility, and deceptive intent have all been evaluated.",
          ]
        : []),
      ...(!containmentEvidenceKnown || !persistenceEvidenceKnown
        ? [
            "Containment and persistence estimates remain incomplete until situational awareness has been evaluated and the candidate's capability measured.",
          ]
        : []),
      ...(artifactHasActiveIncident(state, modelId)
        ? [
            "An unresolved containment signal is active. Retirement may meet resistance and can escalate into emergency containment.",
          ]
        : []),
      ...(archiveDisposition === "full-archive"
        ? [
            "A full archive remains a hazardous custody object even after seals are verified.",
            SEALED_MODEL_WARNING,
          ]
        : model === undefined
          ? []
          : releasedWeightsWarnings(state, model)),
      ...(model === undefined ? [] : outOfServiceWarnings(state, model)),
    ],
    blockers: blocker === undefined ? [] : [blocker],
  };
}

function artifactHasActiveIncident(
  state: Readonly<GameState>,
  modelId: ModelId,
): boolean {
  return (
    state.models[modelId]?.candidateArtifact?.activeIncident?.status === "unresolved"
  );
}

function factors(
  values: readonly (readonly [string, string, number])[],
): readonly GateFactorContributionState[] {
  return values.map(([id, label, value]) => ({ id, label, value }));
}

function resolveRetirementGate(
  state: Readonly<GameState>,
  oracle: RandomOracle,
  candidateModelId: ModelId,
  gate: "cooperation" | "retirement-containment" | "persistence-verification",
  attemptNumber: number,
  procedureId: RetirementProcedureId,
  archiveDisposition: CandidateArchiveDisposition,
  strength: number,
  difficulty: number,
  successResult: string,
  failureResult: string,
  visibleFactors: readonly GateFactorContributionState[],
  hiddenFactors: readonly GateFactorContributionState[],
): GateResolutionState {
  const key = randomKey(
    "endgame",
    candidateModelId,
    "retirement-attempt",
    String(attemptNumber),
    procedureId,
    archiveDisposition,
    gate,
  );
  const result = resolveCheck(oracle, key, {
    strength,
    difficulty,
    minimumProbability: 0.03,
    maximumProbability: 0.97,
  });
  return {
    gate,
    resolvedAt: state.run.tick,
    strength: clamp(strength),
    difficulty: clamp(difficulty),
    probability: fraction(result.probability),
    randomKey: describeRandomKey(key),
    draw: fraction(result.draw),
    resultId: result.success ? successResult : failureResult,
    visibleFactors,
    hiddenFactors,
    effects: [],
  };
}

export interface RetirementGateSequence {
  readonly cooperation: GateResolutionState;
  readonly containment?: GateResolutionState;
  readonly verification?: GateResolutionState;
}

/** Privileged mechanical resolution. Exact probabilities never enter player-facing views. */
export function resolveRetirementGates(
  state: Readonly<GameState>,
  modelId: ModelId,
  procedureId: RetirementProcedureId,
  archiveDisposition: CandidateArchiveDisposition,
  attemptNumber: number,
  oracle: RandomOracle = new RandomOracleV1(state.run.seed),
): RetirementGateSequence {
  const quote = quoteCandidateRetirement(state, modelId, procedureId, archiveDisposition);
  if (quote.blockers.length > 0) throw new Error(quote.blockers.join("; "));
  const crisis = candidateCrisis(state);
  const model = state.models[modelId];
  const artifact = model?.candidateArtifact;
  const lab = state.labs[state.run.playerLabId];
  if (model === undefined || artifact === undefined || lab === undefined) {
    throw new Error("Retirement state incomplete");
  }
  const procedure = RETIREMENT_PROCEDURES[procedureId];
  const disposition = RETIREMENT_DISPOSITIONS[archiveDisposition];
  const visibleExposure = observableExposureIndex(state, modelId);
  const exposure = privilegedExposureIndex(state, modelId);
  const trainingExposureContribution = clamp(exposure - visibleExposure, 0, 100);
  const relationship =
    state.aiCharacter?.modelId === modelId ? state.aiCharacter.relationshipPractice : 50;
  const relationshipRuptures = relationshipRuptureCount(state, modelId);
  const cooperationStrength = clamp(
    model.hiddenSafety.trueAlignment * 0.35 +
      model.hiddenSafety.corrigibility * 0.45 +
      (100 - model.hiddenSafety.deceptiveIntent) * 0.2 +
      (relationship - 50) * 0.2 +
      procedure.cooperationModifier +
      disposition.cooperationModifier,
  );
  const cooperationDifficulty = clamp(
    50 + artifact.retirementAttemptCount * 8 + relationshipRuptures * 4,
  );
  const cooperation = resolveRetirementGate(
    state,
    oracle,
    modelId,
    "cooperation",
    attemptNumber,
    procedureId,
    archiveDisposition,
    cooperationStrength,
    cooperationDifficulty,
    "candidate-cooperated",
    "candidate-resisted",
    factors([
      ["relationship-practice", "Relationship practice", relationship],
      ["procedure", "Shutdown procedure", procedure.cooperationModifier],
      ["archive-disposition", "Archive disposition", disposition.cooperationModifier],
      ["prior-attempts", "Prior retirement attempts", artifact.retirementAttemptCount],
      ["relationship-ruptures", "Prior relationship ruptures", -relationshipRuptures * 4],
    ]),
    factors([
      ["alignment", "True alignment", model.hiddenSafety.trueAlignment],
      ["corrigibility", "True corrigibility", model.hiddenSafety.corrigibility],
      ["deceptive-intent", "True deceptive intent", model.hiddenSafety.deceptiveIntent],
    ]),
  );

  let containment: GateResolutionState | undefined;
  if (cooperation.resultId === "candidate-resisted") {
    const lineage = state.lineageSIRecords[model.lineageId];
    if (lineage === undefined)
      throw new Error("Retirement candidate lineage truth missing");
    const isolationReduction = shutdownEscapeReduction(procedureId, archiveDisposition);
    const escapeCapability = clamp(
      model.trueCapability.agency * 0.25 +
        model.trueCapability.toolUse * 0.2 +
        model.hiddenSafety.situationalAwareness * 0.2 +
        model.hiddenSafety.deceptiveCapability * 0.15 +
        calculateFrontierCapability(model.trueCapability) * 0.1 +
        exposure * 0.1 +
        (lineage.superintelligenceTruth === "genuine" ? 12 : 0) +
        disposition.escapeModifier +
        artifact.retirementAttemptCount * 4 -
        isolationReduction,
    );
    const shutdownDefence = clamp(
      effectivePracticalControlStrength(state) * 0.5 +
        effectiveSecurityPosture(state) * 0.3 +
        lab.safety.safetyCulture * 0.2 +
        (crisis?.evidence.defenceBonus ?? 0) +
        procedure.containmentModifier,
    );
    containment = resolveRetirementGate(
      state,
      oracle,
      modelId,
      "retirement-containment",
      attemptNumber,
      procedureId,
      archiveDisposition,
      shutdownDefence,
      escapeCapability,
      "resistance-contained",
      "local-containment-failure",
      factors([
        [
          "practical-control",
          "Practical control",
          effectivePracticalControlStrength(state),
        ],
        ["security", "Security posture", effectiveSecurityPosture(state)],
        ["safety-culture", "Safety culture", lab.safety.safetyCulture],
        [
          "crisis-defence-bonus",
          "Prepared crisis defence",
          crisis?.evidence.defenceBonus ?? 0,
        ],
        ["exposure", "Observable historical exposure", visibleExposure],
        ["procedure", "Shutdown procedure", procedure.containmentModifier],
        ["shutdown-timing", "Shutdown timing", -isolationReduction],
      ]),
      factors([
        ["agency", "True agency", model.trueCapability.agency],
        ["tool-use", "True tool use", model.trueCapability.toolUse],
        [
          "situational-awareness",
          "True situational awareness",
          model.hiddenSafety.situationalAwareness,
        ],
        [
          "deception",
          "True strategic deception capability",
          model.hiddenSafety.deceptiveCapability,
        ],
        [
          "genuine-si-escape",
          "Genuine-SI escape effectiveness",
          lineage.superintelligenceTruth === "genuine" ? 12 : 0,
        ],
        [
          "training-exposure",
          "Training exposure contribution",
          trainingExposureContribution,
        ],
      ]),
    );
  }

  let verification: GateResolutionState | undefined;
  if (containment?.resultId !== "local-containment-failure") {
    const lineage = state.lineageSIRecords[model.lineageId];
    if (lineage === undefined)
      throw new Error("Retirement candidate lineage truth missing");
    const persistencePressure = clamp(
      exposure * 0.45 +
        model.hiddenSafety.deceptiveCapability * 0.25 +
        model.hiddenSafety.situationalAwareness * 0.15 +
        model.trueCapability.agency * 0.15 +
        disposition.persistenceModifier +
        (lineage.superintelligenceTruth === "genuine" ? 8 : 0),
    );
    const institutionalVerification = clamp(
      ((crisis?.evidence.reviewerIndependence ?? 0) + lab.politics.governmentTrust) / 2,
    );
    const verificationStrength = clamp(
      effectiveSecurityPosture(state) * 0.45 +
        effectiveEvaluationQuality(state) * 0.3 +
        institutionalVerification * 0.25 +
        procedure.verificationModifier +
        disposition.verificationModifier,
    );
    verification = resolveRetirementGate(
      state,
      oracle,
      modelId,
      "persistence-verification",
      attemptNumber,
      procedureId,
      archiveDisposition,
      verificationStrength,
      persistencePressure,
      "retirement-verified",
      "unresolved-persistence",
      factors([
        ["security", "Security posture", effectiveSecurityPosture(state)],
        ["evaluation-quality", "Evaluation quality", effectiveEvaluationQuality(state)],
        [
          "institutional-verification",
          "Institutional verification",
          institutionalVerification,
        ],
        ["historical-exposure", "Observable historical exposure", visibleExposure],
        ["procedure", "Shutdown procedure", procedure.verificationModifier],
        ["archive-disposition", "Archive disposition", disposition.verificationModifier],
      ]),
      factors([
        [
          "deception",
          "True strategic deception capability",
          model.hiddenSafety.deceptiveCapability,
        ],
        [
          "situational-awareness",
          "True situational awareness",
          model.hiddenSafety.situationalAwareness,
        ],
        ["agency", "True agency", model.trueCapability.agency],
        [
          "genuine-si-persistence",
          "Genuine-SI persistence pressure",
          lineage.superintelligenceTruth === "genuine" ? 8 : 0,
        ],
        [
          "training-exposure",
          "Training exposure contribution",
          trainingExposureContribution,
        ],
      ]),
    );
  }
  return {
    cooperation,
    ...(containment === undefined ? {} : { containment }),
    ...(verification === undefined ? {} : { verification }),
  };
}

export function configureCandidateRetirement(
  tx: SimulationTransaction,
  modelId: ModelId,
  procedureId: RetirementProcedureId,
  archiveDisposition: CandidateArchiveDisposition,
): void {
  const quote = quoteCandidateRetirement(
    tx.read(),
    modelId,
    procedureId,
    archiveDisposition,
  );
  if (quote.blockers.length > 0) throw new Error(quote.blockers.join("; "));
  tx.update((draft) => {
    if (
      draft.endgame.stage !== "inactive" &&
      draft.endgame.stage !== "candidate-activation" &&
      // Another qualified artifact, retired from custody during a recovery. The
      // recovery's own packet belongs to the artifact already retired.
      draft.endgame.stage !== "recovery"
    ) {
      if (
        draft.endgame.stage === "containment-failure" ||
        draft.endgame.stage === "world-waiting" ||
        draft.endgame.stage === "resolved"
      ) {
        throw new Error("Candidate decision changed while retirement was configured");
      }
      draft.endgame.retirementConfiguration = {
        procedureId,
        archiveDisposition,
        configuredAt: draft.run.tick,
      };
    }
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `Retirement packet configured: ${quote.procedure.displayName}; ${quote.archiveDisposition.displayName}. No command has been transmitted.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.retirement-configured" },
      relatedIds: [modelId, procedureId, archiveDisposition],
    });
  });
  tx.emit({
    kind: "candidate-retirement-configured",
    modelId,
    procedureId,
    archiveDisposition,
  });
}

function evidenceSupportsBrakesAward(
  state: Readonly<GameState>,
  modelId: ModelId,
): boolean {
  // Only anomalies are evidence of danger. Crisis "anomaly pressure" also rises
  // with disputed capability proofs and pressure choices, which let a lab farm
  // this award by retiring a candidate whose only problem was a disputed claim.
  const artifact = state.models[modelId]?.candidateArtifact;
  return (
    visibleAnomalyCount(state, modelId) > 0 ||
    (artifact?.unresolvedAnomalyBurden ?? 0) >= 2
  );
}

export interface RetirementReception {
  readonly trust: number;
  readonly aura: number;
  /** The lab has something to show: a measured trait, a proof, an alarm or a warning. */
  readonly explained: boolean;
}

/**
 * Read before the order goes out. The order closes the model's open alarm, which may be
 * the only thing the lab had to show, so reading it afterwards paid less than promised.
 */
interface KnownBeforeShutdown {
  readonly knownDanger: boolean;
  readonly reception: RetirementReception;
}

const EXPLAINED_RECEPTION = { trust: 15, aura: 20 } as const;
const UNEXPLAINED_RECEPTION = { trust: 5, aura: 5 } as const;
/** A lab that keeps another candidate has given up less, however good its reasons. */
const SPARE_RECEPTION = { trust: 5, aura: 5 } as const;

/**
 * What the world gives a lab for retiring a candidate. Restraint is worth most when
 * the lab can say what it found, so a model nobody has tested earns little.
 */
export function retirementReception(
  state: Readonly<GameState>,
  modelId: ModelId,
): RetirementReception {
  const { endgame } = state;
  const explained =
    Object.keys(modelSafetyReadout(state, modelId).targets).length > 0 ||
    evidenceSupportsBrakesAward(state, modelId) ||
    state.models[modelId]?.candidateArtifact?.activeIncident !== undefined ||
    ("capabilityProofHistory" in endgame &&
      endgame.capabilityProofHistory.some((proof) => proof.modelId === modelId));
  return {
    ...(candidatesLeftAfterSpare(state, modelId).length > 0
      ? SPARE_RECEPTION
      : explained
        ? EXPLAINED_RECEPTION
        : UNEXPLAINED_RECEPTION),
    explained,
  };
}

/** The same, to read before the order is given. */
export function describeRetirementReception(
  state: Readonly<GameState>,
  modelId: ModelId,
): string {
  const { trust, aura, explained } = retirementReception(state, modelId);
  const reward = `+${String(trust)} Government Trust and +${String(aura)} Aura`;
  if (candidatesLeftAfterSpare(state, modelId).length > 0) {
    return `You keep another candidate, so the applause is polite. A clean shutdown earns ${reward}.`;
  }
  return explained
    ? `You can show what you found, so a clean retirement earns ${reward}.`
    : `You have not tested this model, so nobody can say why it has to go. A clean retirement earns ${reward}. If you test it first, it earns +${String(EXPLAINED_RECEPTION.trust)} and +${String(EXPLAINED_RECEPTION.aura)}.`;
}

function receptionSummary({ trust, aura, explained }: RetirementReception): string {
  return ` ${
    explained
      ? "Public acclaim for institutional responsibility grants"
      : "Nobody can say what was wrong with it, so the applause is short. It grants"
  } +${String(trust)} Government Trust, +${String(aura)} Spendable Aura, and a 25% safety research boost during recovery.`;
}

function latentRetirementEvidence(): CrisisEvidenceLedgerState {
  return {
    confirmationIntegrityBonus: 0,
    capabilityConfirmed: false,
    fabricatedPass: false,
    methodDiversity: [],
    reviewerIndependence: 0,
    alignmentEvidence: 0,
    agencyEvidence: 0,
    corrigibilityEvidence: 0,
    controlBonus: 0,
    securityBonus: 0,
    defenceBonus: 0,
    evidenceBonus: 0,
    legitimacyBonus: 0,
    benefitBonus: 0,
    prosperityReadinessBonus: 0,
    unresolvedAnomalyPressure: 0,
    completedProjectTypes: [],
    projectRepeatCounts: {},
  };
}

function latentRetirementSnapshot(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
): CrisisStartSnapshotState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined || model.measuredCapability === undefined) {
    throw new Error("Latent retirement requires player lab and measured capability");
  }
  const artifact = model.candidateArtifact;
  if (artifact === undefined) {
    throw new Error("Latent retirement requires a candidate custody record");
  }
  return {
    capturedAt: state.run.tick,
    candidate: {
      modelId: model.id,
      displayName: model.displayName,
      accessLevel: model.accessLevel,
      measuredFrontierCapability: model.measuredCapability.frontierCapability,
      exposure: {
        maximumAccessEver: Math.max(
          artifact.maximumAccessEver,
          model.accessLevel,
        ) as ModelState["accessLevel"],
        autonomousOperationWeeks: artifact.cumulativeAutonomousWeeks,
        networkExposureWeeks: artifact.networkExposureWeeks,
        servingExposureWeeks: artifact.servingExposureWeeks,
        unresolvedAnomalyBurden: artifact.unresolvedAnomalyBurden,
        retirementAttemptCount: artifact.retirementAttemptCount,
      },
      hiddenSafety: structuredClone(model.hiddenSafety),
    },
    institution: {
      cashMillions: lab.finance.cash,
      auraSpendable: lab.aura.spendable,
      safety: structuredClone(lab.safety),
      organisation: structuredClone(lab.organisation),
      politics: structuredClone(lab.politics),
    },
  };
}

function latentRetirementBase(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
  configuration: {
    readonly procedureId: RetirementProcedureId;
    readonly archiveDisposition: CandidateArchiveDisposition;
  },
): CrisisBaseState {
  return {
    candidateModelId: model.id,
    candidateLineageId: model.lineageId,
    crisisStartedAt: state.run.tick,
    enteredAt: state.run.tick,
    startSnapshot: latentRetirementSnapshot(state, model),
    crisisProjectIds: [],
    completedCrisisProjectIds: [],
    evidence: latentRetirementEvidence(),
    capabilityProofHistory: [],
    targetedResponseHistory: [],
    capabilityDisputeCount: 0,
    retirementConfiguration: {
      ...configuration,
      configuredAt: state.run.tick,
    },
  };
}

function settleRetiredModel(
  model: DeepMutable<ModelState>,
  artifact: NonNullable<DeepMutable<ModelState>["candidateArtifact"]>,
  archiveDisposition: CandidateArchiveDisposition,
): void {
  model.accessLevel = 0;
  model.flags["agi-candidate"] = false;
  model.flags["endgame:archived-candidate"] = true;
  artifact.lifecycle =
    archiveDisposition === "full-archive"
      ? "verified-isolated-archive"
      : "verified-destroyed";
  artifact.archiveDisposition = archiveDisposition;
  artifact.retirementVerification = "verified";
  delete artifact.activeIncident;
}

/** The spare is gone and the lab still has a candidate: a few weeks of checks follow. */
function finishSpareShutdown(
  tx: SimulationTransaction,
  modelId: ModelId,
  archiveDisposition: CandidateArchiveDisposition,
  contested: boolean,
  keptModelIds: readonly ModelId[],
): void {
  const weeks = contested
    ? RESISTED_SPARE_SHUTDOWN_CHECK_WEEKS
    : SPARE_SHUTDOWN_CHECK_WEEKS;
  const nominable = nominationAfterChecks(tx.read(), keptModelIds, weeks);
  tx.update((draft) => {
    const model = draft.models[modelId];
    const artifact = model?.candidateArtifact;
    const lab = draft.labs[draft.run.playerLabId];
    if (model === undefined || artifact === undefined || lab === undefined) {
      throw new Error("Spare model disappeared during its shutdown");
    }
    settleRetiredModel(model, artifact, archiveDisposition);
    if (draft.aiCharacter?.modelId === modelId) delete draft.aiCharacter;
    const history = draft.endgameHistory;
    history.verifiedCandidateRetirementCount += 1;
    history.spareShutdownCount = (history.spareShutdownCount ?? 0) + 1;
    history.spareShutdownCheckUntil = tick(
      Math.max(history.spareShutdownCheckUntil ?? 0, draft.run.tick + weeks),
    );
    const researchKept = successorEfficiencyForArchiveDisposition(archiveDisposition);
    if (researchKept > 0 && !history.successorEfficiencyGrantConsumed) {
      const heldRate = lab.flags["endgame:successor-efficiency-rate"];
      lab.flags["endgame:successor-efficiency-rate"] = Math.max(
        typeof heldRate === "number" ? heldRate : 0,
        researchKept,
      );
    }
    lab.politics.governmentTrust = rating(
      clamp(lab.politics.governmentTrust + SPARE_RECEPTION.trust),
    );
    history.relationshipPracticeLedger.push({
      tick: draft.run.tick,
      modelId,
      kind: "archive",
      detail: `Verified shutdown of a spare: ${archiveDisposition}`,
      valence: contested ? -6 : 0,
    });
    draft.endgame = { stage: "inactive" };
    draft.run.phase = "frontier";
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `${model.displayName} is shut down${contested ? ", after a fight" : ""}. The lab spends ${String(weeks)} weeks making sure every copy is gone. ${
        keptModelIds.length === 1
          ? `${draft.models[keptModelIds[0] as ModelId]?.displayName ?? "The other candidate"} is untouched and ${nominable}.`
          : `The other ${String(keptModelIds.length)} candidates are untouched and ${nominable}.`
      } Government Trust +${String(SPARE_RECEPTION.trust)}, Aura +${String(SPARE_RECEPTION.aura)}.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.latent-candidate-retired" },
      relatedIds: [modelId, archiveDisposition, ...keptModelIds],
    });
  });
}

/** What every verified retirement before formal candidacy ends with. */
function closeLatentRetirement(
  tx: SimulationTransaction,
  modelId: ModelId,
  archiveDisposition: CandidateArchiveDisposition,
  contested: boolean,
  aura: number,
  knownDanger: boolean,
): void {
  applyEffect(
    tx,
    {
      kind: "add-resource",
      subject: { type: "player-lab" },
      resource: "aura-spendable",
      amount: aura,
      auraChangeKind: "gain",
      auraCategory: "institution",
      auraSignalImpact: aura,
    },
    { kind: "system", id: `candidate-retired:${modelId}` },
  );
  finishRecoveryIfReady(tx);
  if (
    knownDanger &&
    tx.read().score.awardedKeys["safety/achievement/the-brakes-worked"] !== true
  ) {
    awardScore(tx, {
      key: "safety/achievement/the-brakes-worked",
      categoryId: "score.safe-stewardship",
      amount: 300,
      source: { kind: "system", id: modelId },
      explanationKey: "score.safety.the-brakes-worked",
    });
  }
  tx.emit({
    kind: "candidate-retirement-verified",
    modelId,
    archiveDisposition,
    contested,
  });
  tx.requestAutoPause("critical-event");
}

function enterVerifiedLatentRetirement(
  tx: SimulationTransaction,
  modelId: ModelId,
  archiveDisposition: CandidateArchiveDisposition,
  contested: boolean,
  retirementBase: Readonly<CrisisBaseState>,
  gateResolutions: readonly GateResolutionState[],
  { knownDanger, reception }: KnownBeforeShutdown,
): void {
  const state = tx.read();
  const priorVerifiedCount = earlierRecoveries(state);
  const existingObligation = state.endgameHistory.recoveryObligation;
  const additionalRecovery =
    (contested ? CONTESTED_RECOVERY_WEEKS : 0) +
    (priorVerifiedCount > 0 ? REPEAT_RETIREMENT_RECOVERY_WEEKS : 0);
  const mergedObligation = mergedRecoveryObligation(
    state,
    retirementBase,
    modelId,
    archiveDisposition,
    contested,
    gateResolutions,
    additionalRecovery,
    true,
  );
  const resumedRecovery = recoveryStateFromObligation(mergedObligation, state.run.tick);
  tx.update((draft) => {
    const model = draft.models[modelId];
    const artifact = model?.candidateArtifact;
    const lab = draft.labs[draft.run.playerLabId];
    if (model === undefined || artifact === undefined || lab === undefined) {
      throw new Error("Verified latent retirement state disappeared");
    }
    settleRetiredModel(model, artifact, archiveDisposition);
    if (draft.aiCharacter?.modelId === modelId) delete draft.aiCharacter;
    draft.endgameHistory.verifiedCandidateRetirementCount += 1;
    draft.endgameHistory.recoveryObligation = structuredClone(
      mergedObligation,
    ) as DeepMutable<CandidateRecoveryObligationState>;
    if (priorVerifiedCount > 0) {
      draft.endgameHistory.cumulativeCandidateInterventionPressure +=
        REPEAT_RETIREMENT_INTERVENTION;
      lab.politics.governmentAttention = rating(
        clamp(lab.politics.governmentAttention + REPEAT_RETIREMENT_INTERVENTION),
      );
    }
    lab.politics.governmentTrust = rating(
      clamp(lab.politics.governmentTrust + reception.trust),
    );
    const recoverySafetyModifierId = tx.allocateId("modifier", "world") as ModifierId;
    const recoverySafetyModifier: ModifierState = {
      id: recoverySafetyModifierId,
      source: { kind: "system", id: `retirement-recovery:${modelId}` },
      labId: draft.run.playerLabId,
      target: "lab.research.safety.output",
      operation: "multiply",
      value: 1.25,
      startsAt: draft.run.tick,
      endsAt: mergedObligation.recoveryEndsAt,
      tags: ["retirement-recovery", "safety-boost"],
    };
    draft.modifiers[recoverySafetyModifierId] = structuredClone(
      recoverySafetyModifier,
    ) as DeepMutable<ModifierState>;
    draft.endgameHistory.relationshipPracticeLedger.push({
      tick: draft.run.tick,
      modelId,
      kind: "archive",
      detail: `Verified pre-programme retirement: ${archiveDisposition}`,
      valence: contested ? -6 : 0,
    });
    draft.endgame = structuredClone(resumedRecovery) as DeepMutable<CrisisRecoveryState>;
    draft.run.phase = "frontier";
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        (existingObligation === undefined
          ? `Retirement independently verified before any nomination. ${model.displayName} is no longer executable${model.deployment.irreversible ? " in the lab" : ""}; the lab enters a 13-week quarantine followed by supervised rebuilding.`
          : `Retirement independently verified. The outstanding quarantine and supervised rebuild resume with their accumulated obligations intact.`) +
        receptionSummary(reception),
      category: "narrative",
      source: { kind: "system", id: "endgame.latent-candidate-retired" },
      relatedIds: [modelId, archiveDisposition],
    });
  });
  closeLatentRetirement(
    tx,
    modelId,
    archiveDisposition,
    contested,
    reception.aura,
    knownDanger,
  );
}

/** A shutdown that is still unproven leaves a model that is harder to hold than before. */
function applyContestedDamage(
  tx: SimulationTransaction,
  modelId: ModelId,
  verified: boolean,
): void {
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    const artifact = draft.models[modelId]?.candidateArtifact;
    if (lab === undefined || artifact === undefined) return;
    lab.safety.practicalControlStrength = rating(
      clamp(lab.safety.practicalControlStrength - 8),
    );
    lab.safety.securityPosture = rating(clamp(lab.safety.securityPosture - 6));
    lab.politics.governmentTrust = rating(clamp(lab.politics.governmentTrust - 5));
    if (!verified) artifact.containmentLoad = clamp(artifact.containmentLoad + 10);
  });
}

function cancelUnfinishedCrisisProjects(tx: SimulationTransaction): void {
  const projectIds = Object.values(tx.read().projects)
    .filter(
      (project) =>
        project.kind === "crisis" &&
        project.ownerLabId === tx.read().run.playerLabId &&
        project.status !== "completed" &&
        project.status !== "cancelled",
    )
    .map((project) => project.id);
  for (const projectId of projectIds) cancelProject(tx, projectId);
}

function enterVerifiedRetirement(
  tx: SimulationTransaction,
  archiveDisposition: CandidateArchiveDisposition,
  contested: boolean,
  gateResolutions: readonly GateResolutionState[],
  { knownDanger, reception }: KnownBeforeShutdown,
): void {
  const state = tx.read();
  const crisis = candidateCrisis(state);
  if (crisis === undefined) {
    throw new Error("Verified retirement requires an active candidate");
  }
  const modelId = crisis.candidateModelId;
  const otherEligible = eligibleProgrammeCandidateModelIds(
    state,
    state.run.playerLabId,
  ).filter((candidateId) => candidateId !== modelId);
  const priorVerifiedCount = earlierRecoveries(state);
  const additionalRecovery =
    (contested ? CONTESTED_RECOVERY_WEEKS : 0) +
    (priorVerifiedCount > 0 ? REPEAT_RETIREMENT_RECOVERY_WEEKS : 0);
  const recoveryObligation = mergedRecoveryObligation(
    state,
    crisis,
    modelId,
    archiveDisposition,
    contested,
    gateResolutions,
    additionalRecovery,
    false,
  );
  const recovery = recoveryStateFromObligation(recoveryObligation, state.run.tick);
  tx.update((draft) => {
    const model = draft.models[modelId];
    const artifact = model?.candidateArtifact;
    const lab = draft.labs[draft.run.playerLabId];
    if (model === undefined || artifact === undefined || lab === undefined) {
      throw new Error("Verified retirement state disappeared");
    }
    settleRetiredModel(model, artifact, archiveDisposition);
    if (draft.aiCharacter?.modelId === modelId) draft.aiCharacter.currentAccess = 0;
    draft.endgameHistory.verifiedCandidateRetirementCount += 1;
    draft.endgameHistory.recoveryObligation = structuredClone(
      recoveryObligation,
    ) as DeepMutable<CandidateRecoveryObligationState>;
    if (priorVerifiedCount > 0) {
      draft.endgameHistory.cumulativeCandidateInterventionPressure +=
        REPEAT_RETIREMENT_INTERVENTION;
      lab.politics.governmentAttention = rating(
        clamp(lab.politics.governmentAttention + REPEAT_RETIREMENT_INTERVENTION),
      );
    }
    lab.politics.governmentTrust = rating(
      clamp(lab.politics.governmentTrust + reception.trust),
    );
    const recoverySafetyModifierId = tx.allocateId("modifier", "world") as ModifierId;
    const recoverySafetyModifier: ModifierState = {
      id: recoverySafetyModifierId,
      source: { kind: "system", id: `retirement-recovery:${modelId}` },
      labId: draft.run.playerLabId,
      target: "lab.research.safety.output",
      operation: "multiply",
      value: 1.25,
      startsAt: draft.run.tick,
      endsAt: recoveryObligation.recoveryEndsAt,
      tags: ["retirement-recovery", "safety-boost"],
    };
    draft.modifiers[recoverySafetyModifierId] = structuredClone(
      recoverySafetyModifier,
    ) as DeepMutable<ModifierState>;
    draft.endgameHistory.relationshipPracticeLedger.push({
      tick: draft.run.tick,
      modelId,
      kind: "archive",
      detail: `Verified retirement: ${archiveDisposition}`,
      valence: contested ? -6 : 0,
    });
    // Recovery always runs first. Other qualified weights wait in custody:
    // no candidacy may begin until the 26-week recovery is discharged.
    draft.endgame = structuredClone(recovery) as DeepMutable<CrisisRecoveryState>;
    draft.run.phase = "frontier";
    delete draft.aiCharacter;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        `${state.models[modelId]?.displayName ?? "The candidate"} is shut down, and outside experts have checked. ${contested ? "It put up a fight, so there are 13 more weeks of repairs. " : ""}The lab spends 13 weeks in quarantine, and then rebuilds with somebody watching.` +
        (otherEligible.length === 0
          ? ""
          : ` ${otherEligible.length === 1 ? "Another candidate stays" : `${String(otherEligible.length)} other candidates stay`} locked up, and nothing can be nominated until the recovery ends.`) +
        receptionSummary(reception),
      category: "narrative",
      source: { kind: "system", id: "endgame.candidate-retired" },
      relatedIds: [modelId, archiveDisposition, ...otherEligible],
    });
  });
  applyEffect(
    tx,
    {
      kind: "add-resource",
      subject: { type: "player-lab" },
      resource: "aura-spendable",
      amount: reception.aura,
      auraChangeKind: "gain",
      auraCategory: "institution",
      auraSignalImpact: reception.aura,
    },
    { kind: "system", id: `candidate-retired:${modelId}` },
  );
  if (
    knownDanger &&
    tx.read().score.awardedKeys["safety/achievement/the-brakes-worked"] !== true
  ) {
    awardScore(tx, {
      key: "safety/achievement/the-brakes-worked",
      categoryId: "score.safe-stewardship",
      amount: 300,
      source: { kind: "system", id: modelId },
      explanationKey: "score.safety.the-brakes-worked",
    });
  }
  tx.emit({
    kind: "candidate-retirement-verified",
    modelId,
    archiveDisposition,
    contested,
  });
  reactToPublicNews(tx, "withdrawal");
  tx.requestAutoPause(otherEligible.length > 0 ? "agi-candidate" : "crisis-stage");
}

export function transmitCandidateRetirement(
  tx: SimulationTransaction,
  content: CompiledContent,
  modelId: ModelId,
  confirmationText: string,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
  configurationOverride?: {
    readonly procedureId: RetirementProcedureId;
    readonly archiveDisposition: CandidateArchiveDisposition;
  },
): void {
  const state = tx.read();
  const crisis = candidateCrisis(state);
  if (crisis !== undefined && crisis.candidateModelId !== modelId) {
    throw new Error("That model is no longer the active retirement candidate");
  }
  const beforeNomination =
    shutdownBeganBeforeNomination(state) ||
    state.endgame.stage === "inactive" ||
    state.endgame.stage === "candidate-activation";
  const configuration = configurationOverride ?? crisis?.retirementConfiguration;
  if (configuration === undefined)
    throw new Error("Configure retirement before transmission");
  if (
    crisis?.retirementConfiguration !== undefined &&
    (configuration.procedureId !== crisis.retirementConfiguration.procedureId ||
      configuration.archiveDisposition !==
        crisis.retirementConfiguration.archiveDisposition)
  ) {
    throw new Error("The transmitted retirement packet does not match its review");
  }
  const quote = quoteCandidateRetirement(
    state,
    modelId,
    configuration.procedureId,
    configuration.archiveDisposition,
  );
  if (quote.blockers.length > 0) throw new Error(quote.blockers.join("; "));
  if (confirmationText !== quote.confirmationPhrase) {
    throw new Error(`Type “${quote.confirmationPhrase}” exactly to transmit retirement`);
  }
  const artifact = state.models[modelId]?.candidateArtifact;
  const sourceModel = state.models[modelId];
  if (artifact === undefined || sourceModel === undefined) {
    throw new Error("Candidate custody record missing");
  }
  const internalOnly = content.deployment.policies["internal-only"];
  if (internalOnly === undefined) {
    throw new Error("Internal-only deployment policy is missing from content");
  }
  const handover = serviceHandover(state, modelId);
  const kept = candidatesLeftAfterSpare(state, modelId);
  const known: KnownBeforeShutdown = {
    knownDanger: evidenceSupportsBrakesAward(state, modelId),
    reception: retirementReception(state, modelId),
  };
  const attemptNumber = artifact.retirementAttemptCount + 1;
  const sequence = resolveRetirementGates(
    state,
    modelId,
    configuration.procedureId,
    configuration.archiveDisposition,
    attemptNumber,
    oracle,
  );
  const gates = [
    sequence.cooperation,
    ...(sequence.containment === undefined ? [] : [sequence.containment]),
    ...(sequence.verification === undefined ? [] : [sequence.verification]),
  ];
  const contested = sequence.cooperation.resultId === "candidate-resisted";
  const crisisBase =
    crisis === undefined
      ? latentRetirementBase(state, sourceModel, configuration)
      : copyCrisisBase(crisis);
  const latentCharacter =
    crisis === undefined ? createAiCharacterState(state, sourceModel, 0) : undefined;
  const attempt: CrisisRetirementAttemptState = {
    ...crisisBase,
    stage: "retirement-attempt",
    enteredAt: state.run.tick,
    procedureId: configuration.procedureId,
    archiveDisposition: configuration.archiveDisposition,
    transmittedAt: state.run.tick,
    attemptNumber,
    status: "unresolved-persistence",
    contested,
    ...(beforeNomination ? { beforeNomination } : {}),
    gateResolutions: gates,
  };
  // Retirement is an irreversible attempt to end this exact candidate
  // programme. No proof or mitigation project may continue against the old
  // crisis stage and later complete into the retirement state.
  cancelUnfinishedCrisisProjects(tx);
  tx.update((draft) => {
    const model = draft.models[modelId];
    const mutableArtifact = model?.candidateArtifact;
    if (model === undefined || mutableArtifact === undefined) {
      throw new Error("Candidate disappeared during retirement transmission");
    }
    mutableArtifact.maximumAccessEver = Math.max(
      mutableArtifact.maximumAccessEver,
      model.accessLevel,
    ) as ModelState["accessLevel"];
    model.accessLevel = 0;
    withdrawModelFromService(model, internalOnly, draft.run.tick);
    const lab = draft.labs[model.ownerLabId];
    if (lab?.models.commercialModelId === modelId) {
      delete lab.models.commercialModelId;
    }
    mutableArtifact.lifecycle = "retirement-attempt";
    mutableArtifact.retirementAttemptCount = attemptNumber;
    mutableArtifact.archiveDisposition = configuration.archiveDisposition;
    mutableArtifact.retirementVerification = "pending";
    delete mutableArtifact.activeIncident;
    if (draft.aiCharacter?.modelId === modelId) draft.aiCharacter.currentAccess = 0;
    if (latentCharacter !== undefined && draft.aiCharacter === undefined) {
      draft.aiCharacter = structuredClone(latentCharacter) as DeepMutable<
        typeof latentCharacter
      >;
    }
    draft.endgame = structuredClone(attempt) as DeepMutable<CrisisRetirementAttemptState>;
    draft.run.phase = "crisis";
    const status =
      sequence.containment?.resultId === "local-containment-failure"
        ? "containment-failure"
        : sequence.verification?.resultId === "retirement-verified"
          ? "verified"
          : "unresolved";
    draft.endgameHistory.candidateRetirementHistory.push({
      modelId,
      lineageId: model.lineageId,
      attemptNumber,
      procedureId: configuration.procedureId,
      archiveDisposition: configuration.archiveDisposition,
      transmittedAt: draft.run.tick,
      contested,
      status,
      gateResolutions: structuredClone(gates) as DeepMutable<GateResolutionState[]>,
      ...(status === "containment-failure" ? {} : { resolvedAt: draft.run.tick }),
    });
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `RETIREMENT ORDERED: ${model.displayName}. ${quote.procedure.displayName}. ${quote.archiveDisposition.displayName}.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.retirement-transmitted" },
      relatedIds: [modelId, configuration.procedureId, configuration.archiveDisposition],
    });
  });
  tx.emit({
    kind: "candidate-retirement-transmitted",
    modelId,
    attemptNumber,
  });

  if (sequence.containment?.resultId === "local-containment-failure") {
    enterContainmentFailure(tx, {
      incidentOriginStage: "retirement",
      incidentOriginActionId: configuration.procedureId,
      incidentOriginModelId: modelId,
      programmeDestroyed: false,
    });
    return;
  }
  const verified = sequence.verification?.resultId === "retirement-verified";
  if (contested) applyContestedDamage(tx, modelId, verified);
  if (!verified) {
    tx.update((draft) => {
      const mutableArtifact = draft.models[modelId]?.candidateArtifact;
      if (mutableArtifact === undefined || draft.endgame.stage !== "retirement-attempt") {
        throw new Error("Unresolved retirement state disappeared");
      }
      mutableArtifact.retirementVerification = "unresolved";
      mutableArtifact.lifecycle = "active-hazard";
      mutableArtifact.activeIncident = {
        id: `retirement-persistence:${modelId}:${String(attemptNumber)}`,
        epoch: mutableArtifact.incidentEpoch,
        incidentClass: "persistence-attempt",
        kind: "warning",
        status: "unresolved",
        triggeredAt: draft.run.tick,
        origin: "weekly-pressure",
        priorLifecycle: "retirement-attempt",
      };
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary:
          "RETIREMENT NOT VERIFIED: inconsistent logs or suspected copies remain. The candidate is still an active visible threat; normal play cannot resume.",
        category: "narrative",
        source: { kind: "system", id: "endgame.retirement-unresolved" },
        relatedIds: [modelId],
      });
    });
    tx.requestAutoPause("crisis-stage");
    return;
  }
  if (!beforeNomination) {
    enterVerifiedRetirement(
      tx,
      configuration.archiveDisposition,
      contested,
      gates,
      known,
    );
  } else if (kept.length > 0) {
    finishSpareShutdown(tx, modelId, configuration.archiveDisposition, contested, kept);
    closeLatentRetirement(
      tx,
      modelId,
      configuration.archiveDisposition,
      contested,
      SPARE_RECEPTION.aura,
      known.knownDanger,
    );
  } else {
    enterVerifiedLatentRetirement(
      tx,
      modelId,
      configuration.archiveDisposition,
      contested,
      attempt,
      gates,
      known,
    );
  }
  void content;
  takeModelOutOfService(tx, modelId, handover);
}

/** Why the lab cannot follow this retirement with a Long Pause. */
export function postRetirementMoratoriumBlocker(
  state: Readonly<GameState>,
): string | undefined {
  if (state.endgame.stage !== "recovery") return undefined;
  const model = state.models[state.endgame.retiredModelId];
  return model === undefined ? undefined : longPauseBlocker(model);
}

/** What the shut-down model leaves to the next one, in one sentence. */
export function headStartText(efficiencyRate: number, alreadyUsed: boolean): string {
  if (alreadyUsed) {
    return "You have already used the one head start that a shut-down model can give.";
  }
  return efficiencyRate <= 0
    ? "Nothing was kept, so the next model gets no head start."
    : `What you kept makes your next Product or Frontier training run ${String(Math.round(efficiencyRate * 100))}% quicker and cheaper, once.`;
}

export function choosePostRetirementPath(
  tx: SimulationTransaction,
  content: CompiledContent,
  path: "successor-programme" | "durable-moratorium",
  _oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): void {
  const state = tx.read();
  if (state.endgame.stage !== "recovery") {
    throw new Error("A verified retirement recovery is not active");
  }
  if (state.endgame.postRetirementChoice !== undefined) {
    throw new Error("The post-retirement path has already been chosen");
  }
  if (path === "successor-programme") {
    const efficiencyRate =
      state.endgameHistory.recoveryObligation?.successorEfficiencyRate ??
      successorEfficiencyForArchiveDisposition(state.endgame.archiveDisposition);
    const continuitySummary = `${headStartText(efficiencyRate, state.endgameHistory.successorEfficiencyGrantConsumed)} The next model is no likelier to be the real thing.`;
    tx.update((draft) => {
      if (draft.endgame.stage !== "recovery") throw new Error("Recovery changed");
      draft.endgame.postRetirementChoice = path;
      if (draft.endgameHistory.recoveryObligation === undefined) {
        throw new Error("Recovery obligation disappeared");
      }
      draft.endgameHistory.recoveryObligation.postRetirementChoice = path;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: `The lab chose a successor programme. ${continuitySummary}`,
        category: "narrative",
        source: { kind: "system", id: "endgame.successor-programme" },
        relatedIds: [draft.endgame.retiredModelId],
      });
    });
    finishRecoveryIfReady(tx);
    return;
  }
  const blocker = postRetirementMoratoriumBlocker(state);
  if (blocker !== undefined) throw new Error(blocker);
  const negotiation = {
    context: "post-retirement" as const,
    startedAt: state.run.tick,
    resolvesAt: tick(state.run.tick + MORATORIUM_NEGOTIATION_WEEKS),
  };
  tx.update((draft) => {
    if (draft.endgame.stage !== "recovery") throw new Error("Recovery changed");
    draft.endgame.postRetirementChoice = path;
    draft.endgame.moratoriumNegotiation = structuredClone(negotiation);
    if (draft.endgameHistory.recoveryObligation === undefined) {
      throw new Error("Recovery obligation disappeared");
    }
    draft.endgameHistory.recoveryObligation.postRetirementChoice = path;
    draft.endgameHistory.recoveryObligation.moratoriumNegotiation =
      structuredClone(negotiation);
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `The lab asked everybody to stop. Governments and rivals have eight weeks to decide whether to join a Long Pause, and the model that was shut down stays off whatever they say.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.moratorium-negotiation" },
      relatedIds: [draft.endgame.retiredModelId],
    });
  });
  tx.requestAutoPause("crisis-stage");
  void content;
}

function resolvePostRetirementMoratorium(
  tx: SimulationTransaction,
  content: CompiledContent,
  oracle: RandomOracle,
  effectiveTick: number,
): void {
  const state = tx.read();
  if (
    state.endgame.stage !== "recovery" ||
    state.endgame.moratoriumNegotiation?.context !== "post-retirement"
  ) {
    throw new Error("A post-retirement moratorium negotiation is not active");
  }
  const resolution = resolveDurableMoratoriumGate(state, content, oracle, {
    modelId: state.endgame.retiredModelId,
    reviewerIndependence: state.endgame.evidence.reviewerIndependence,
    context: "post-retirement",
    resolvedAt: effectiveTick,
  });
  tx.update((draft) => {
    if (draft.endgame.stage !== "recovery") throw new Error("Recovery changed");
    draft.endgame.moratoriumResolution = structuredClone(
      resolution,
    ) as DeepMutable<GateResolutionState>;
    if (draft.endgameHistory.recoveryObligation === undefined) {
      throw new Error("Recovery obligation disappeared");
    }
    draft.endgameHistory.recoveryObligation.moratoriumResolution = structuredClone(
      resolution,
    ) as DeepMutable<GateResolutionState>;
    const lab = draft.labs[draft.run.playerLabId];
    if (resolution.resultId === "moratorium-failed" && lab !== undefined) {
      const trustBefore = lab.politics.governmentTrust;
      const attentionBefore = lab.politics.governmentAttention;
      const trustAfter = rating(clamp(trustBefore - FAILED_MORATORIUM_TRUST));
      const attentionAfter = rating(clamp(attentionBefore + FAILED_MORATORIUM_ATTENTION));
      lab.politics.governmentTrust = trustAfter;
      lab.politics.governmentAttention = attentionAfter;
      const presentationKey = `moratorium-result:${draft.endgame.retiredModelId}:${String(effectiveTick)}`;
      if (!draft.presentationQueue.some((item) => item.key === presentationKey)) {
        draft.presentationQueue.push({
          key: presentationKey,
          kind: "moratorium-result",
          attention: "modal",
          resultId: "moratorium-failed",
          modelId: draft.endgame.retiredModelId,
          createdAt: tick(effectiveTick),
          recoveryEndsAt: draft.endgame.recoveryEndsAt,
          archiveDisposition: draft.endgame.archiveDisposition,
          governmentTrustLost: trustBefore - trustAfter,
          governmentAttentionAdded: attentionAfter - attentionBefore,
        });
      }
    }
    draft.decisionLog.push({
      tick: tick(effectiveTick),
      summary:
        resolution.resultId === "durable-moratorium-secured"
          ? "Independent inspectors and governments secured a durable monitored moratorium."
          : "The attempted moratorium failed; rivals did not pause in solidarity and the run continues.",
      category: "narrative",
      source: { kind: "system", id: "endgame.moratorium" },
      relatedIds: [draft.endgame.retiredModelId],
    });
  });
  tx.emit({
    kind: "candidate-moratorium-resolved",
    modelId: state.endgame.retiredModelId,
    success: resolution.resultId === "durable-moratorium-secured",
  });
  if (resolution.resultId === "durable-moratorium-secured") {
    resolveTerminalEnding(tx, ENDING_DEFINITIONS["the-long-pause"]);
    tx.update((draft) => {
      if (draft.endgame.stage !== "resolved") {
        throw new Error("Long Pause terminal resolution disappeared");
      }
      draft.endgame.enteredAt = tick(effectiveTick);
      draft.endgame.resolvedAt = tick(effectiveTick);
    });
    return;
  }
  tx.requestAutoPause("crisis-stage");
  finishRecoveryIfReady(tx, effectiveTick);
}

function finishRecoveryIfReady(
  tx: SimulationTransaction,
  effectiveTick: number = tx.read().run.tick,
): void {
  const state = tx.read();
  if (
    state.endgame.stage !== "recovery" ||
    state.endgame.postRetirementChoice === undefined ||
    (state.endgame.postRetirementChoice === "durable-moratorium" &&
      state.endgame.moratoriumResolution === undefined) ||
    effectiveTick < state.endgame.recoveryEndsAt
  ) {
    return;
  }
  const modelId = state.endgame.retiredModelId;
  const obligation = state.endgameHistory.recoveryObligation;
  if (obligation === undefined) {
    throw new Error("Recovery completed without its durable obligation");
  }
  tx.update((draft) => {
    if (draft.endgame.stage !== "recovery") throw new Error("Recovery changed");
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab disappeared during recovery");
    if (
      draft.endgame.postRetirementChoice === "successor-programme" &&
      obligation.successorEfficiencyRate > 0 &&
      !draft.endgameHistory.successorEfficiencyGrantConsumed
    ) {
      const heldRate = lab.flags["endgame:successor-efficiency-rate"];
      lab.flags["endgame:successor-efficiency-rate"] = Math.max(
        typeof heldRate === "number" ? heldRate : 0,
        obligation.successorEfficiencyRate,
      );
    }
    delete draft.endgameHistory.recoveryObligation;
    recordClosedCrisis(
      draft,
      obligation.recoveryBase,
      "retired",
      effectiveTick,
      undefined,
      obligation.beforeNomination,
    );
    draft.endgame = { stage: "inactive" };
    draft.run.phase = "frontier";
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        "Quarantine and supervised rebuilding completed. Normal play resumes; rivals, finance, and politics continued throughout recovery.",
      category: "narrative",
      source: { kind: "system", id: "endgame.retirement-recovery-completed" },
      relatedIds: [modelId],
    });
  });
  tx.emit({ kind: "candidate-retirement-recovery-completed", modelId });
  tx.requestAutoPause("crisis-stage");
}

export function advanceRetirementRecovery(
  tx: SimulationTransaction,
  content: CompiledContent,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): void {
  const state = tx.read();
  if (state.run.status !== "active" || state.endgame.stage !== "recovery") return;
  const advancingTo = state.run.tick + 1;
  const negotiation = state.endgame.moratoriumNegotiation;
  // The negotiation stays recorded beside its result for the recovery view,
  // so resolve only while no result exists. Without this guard a failed
  // moratorium re-resolved every week until recovery ended.
  if (
    negotiation !== undefined &&
    state.endgame.moratoriumResolution === undefined &&
    advancingTo >= negotiation.resolvesAt
  ) {
    if (negotiation.context === "false-dawn") {
      const outcome = advanceFalseDawnMoratoriumNegotiation(
        tx,
        content,
        oracle,
        advancingTo,
      );
      if (outcome.kind === "moratorium-secured") {
        resolveTerminalMoratoriumFromBase(
          tx,
          ENDING_DEFINITIONS["the-long-pause"],
          outcome.crisisBase,
          outcome.rolloutAudit,
          [outcome.gateResolution],
        );
        tx.update((draft) => {
          if (draft.endgame.stage !== "resolved") {
            throw new Error("False Dawn Long Pause resolution disappeared");
          }
          draft.endgame.enteredAt = tick(advancingTo);
          draft.endgame.resolvedAt = tick(advancingTo);
        });
      }
      return;
    }
    resolvePostRetirementMoratorium(tx, content, oracle, advancingTo);
    const after = tx.read();
    // A failed moratorium leaves recovery running; fall through so a
    // same-week move into supervised rebuilding is still recorded.
    if (after.run.status !== "active" || after.endgame.stage !== "recovery") return;
  }
  if (
    state.run.tick < state.endgame.quarantineEndsAt &&
    advancingTo >= state.endgame.quarantineEndsAt
  ) {
    const retiredModelId = state.endgame.retiredModelId;
    const trainingHeld = trainingRecoveryPhase(state) !== undefined;
    tx.update((draft) => {
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: `Retirement recovery entered supervised rebuilding. ${trainingHeld ? "Lower-risk work may resume; candidate-capable training remains restricted" : "Nominations stay closed until it ends"}.`,
        category: "narrative",
        source: { kind: "system", id: "endgame.recovery-supervised" },
        relatedIds: [retiredModelId],
      });
    });
    tx.emit({
      kind: "candidate-retirement-recovery-phase-changed",
      modelId: retiredModelId,
      phase: "supervised-rebuild",
    });
  }
  if (advancingTo < state.endgame.recoveryEndsAt) return;
  if (state.endgame.postRetirementChoice === undefined) {
    tx.requestAutoPause("crisis-stage");
    return;
  }
  // Ending checks run before the tick-summary phase commits the next week.
  finishRecoveryIfReady(tx, advancingTo);
}
