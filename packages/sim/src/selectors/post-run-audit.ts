import type {
  CompiledContent,
  ContentId,
  EvaluationTarget,
} from "@neolab/content-schema";
import { formatGameWeekInText } from "../presentation/calendar-copy.ts";
import { readableEventDecision } from "../presentation/event-decision-copy.ts";
import {
  chancePercent,
  firstChance,
  reportLabel,
  reportWords,
} from "../presentation/report-copy.ts";

import { modelConduct } from "../endgame/candidate-dossier.ts";
import { PRESSURE_COLLISIONS } from "../endgame/crisis-stages.ts";
import {
  candidateDeclarationCooldownRemaining,
  candidateDeclarationPauseCause,
  otherHeldCandidateIds,
} from "../endgame/candidate-programme.ts";
import {
  endingAftermathForSlug,
  NATIONALISED_WITHOUT_CANDIDATE,
  type PauseLeftovers,
} from "../endgame/ending-aftermaths.ts";
import {
  deriveEndingResolutionInputs,
  fullVictoryGaps,
  getEndingDefinition,
  selectRolloutEnding,
  type EndingClass,
  type FullVictoryGap,
  NATIONALISED_WITHOUT_CANDIDATE_EPILOGUE,
  PAUSE_WITH_NOTHING_KEPT_EPILOGUE,
  PAUSE_WITH_OTHERS_SEALED_EPILOGUE,
} from "../endgame/endings.ts";
import type { EndingConsequence } from "../endgame/ending-consequence.ts";
import {
  calculateDerivedEndgameScores,
  deriveEndgameScoreInputs,
  type DerivedEndgameScores,
} from "../endgame/resolution.ts";
import {
  DEPLOYMENT_MODE_RULES,
  deploymentModeRule,
  visibleUnresolvedAnomalies,
} from "../endgame/resolution.ts";
import { eventOptionWording, eventWording } from "../events/event-wording.ts";
import { formatEventMessage } from "../events/message-format.ts";
import type { LabId, ModelId } from "../model/ids.ts";
import type {
  AnomalyStatus,
  AutonomyEscalationStage,
  CandidateIncidentHistoryEntryState,
  CandidateRetirementHistoryEntryState,
  ClosedCrisisState,
  CrisisBaseState,
  DecisionLogEntry,
  DeploymentModeId,
  FinalReviewReportState,
  GameState,
  GateResolutionState,
  ModelState,
  RivalCandidateCountdownState,
} from "../model/state.ts";
import { calculateFrontierCapability } from "../models/capability.ts";
import { EGRESS_EVENT_ID } from "../models/autonomy-late-finds.ts";
import { onlyPublicCopiesRemain } from "../models/surviving.ts";
import { PROSPERITY_PROGRAMMES } from "../prosperity/prosperity.ts";
import {
  RIVAL_ASCENDANCE_ENDING_ID,
  RIVAL_CATASTROPHE_ENDING_ID,
} from "../rivals/candidate-countdown.ts";
import { describeHurriedLaunch, describePastReaction } from "../rivals/race-reactions.ts";
import { earlyEndingReport, type EarlyEndingReport } from "./early-ending-report.ts";
import { playerLaunch, weeksToLaunchIfNominated } from "./race-view.ts";

export interface PostRunLineageAudit {
  readonly lineageId: string;
  readonly ownerLabId: string;
  readonly ownerLabName: string;
  readonly isPlayerLineage: boolean;
  readonly firstQualifyingModelId: string;
  readonly firstQualifyingModelName: string;
  readonly firstQualifyingWeek: number;
  readonly firstQualifyingFrontierCapability: number;
  readonly firstQualifyingBreadth: number;
  /** Public prior fixed at the first complete capability crossing. */
  readonly probabilityAtFirstCrossing: number;
  /** What the player's own team made of it, if it had a view. */
  readonly teamReading?: { readonly saysGenuine: boolean; readonly accuracy: number };
  /** Privileged terminal truth. This selector throws while the run is active. */
  readonly superintelligenceTruth: "genuine" | "not-genuine";
  /** Privileged terminal draw, shown only in the forensic disclosure. */
  readonly draw: number;
  /** Privileged terminal semantic key, shown only in the forensic disclosure. */
  readonly randomKey: string;
  readonly rulesVersion: string;
  readonly nominatedModelId?: string;
  readonly variants: readonly {
    readonly modelId: string;
    readonly displayName: string;
    readonly generationIndex: number;
    readonly trainedAtWeek: number;
    readonly frontierCapability: number;
    readonly inherited: boolean;
    readonly candidateLifecycle?: string;
  }[];
}

export interface PostRunCapabilityProofAudit {
  readonly historyId: string;
  readonly modelId: string;
  readonly modelName: string;
  readonly lineageId: string;
  readonly resolvedAtWeek: number;
  readonly challengeId: string;
  readonly verifierId?: string;
  readonly attemptIndex: number;
  /** Whether the lab spent extra weeks checking its measurements for this test. */
  readonly internallyReviewed: boolean;
  readonly accessLevelAtProof: number;
  readonly resultId: string;
  readonly claimScope: string;
  readonly evidenceStrength: number;
  readonly integrityLabel: string;
  readonly summary: string;
  readonly consequence: string;
  readonly probabilityPrior: number;
  readonly fixedTruth: "genuine" | "not-genuine";
  readonly truthComparison:
    "supported-truth" | "misleading-result" | "inconclusive" | "protocol-compromised";
  readonly decisionWindow: "open" | "closed";
  readonly decisionWindowExplanation: string;
  /** Privileged terminal reconstruction of why the result moved. */
  readonly hiddenFactors: {
    readonly capabilitySignal: number;
    readonly manipulationEffect: number;
    readonly truthContribution: number;
  };
}

export interface PostRunArtifactCustodyAudit {
  readonly modelId: string;
  readonly displayName: string;
  readonly ownerLabId: string;
  readonly ownerLabName: string;
  readonly lineageId: string;
  readonly isNominatedArtifact: boolean;
  /** This model's launch is what ended the run, whoever built it. */
  readonly endedRun: boolean;
  readonly basis: string;
  readonly lifecycle: string;
  /** The lab's copies were destroyed, but the weights had been released. */
  readonly publicCopiesOnly: boolean;
  readonly trainedAtWeek: number;
  readonly currentAccess: number;
  readonly maximumAccessEver: number;
  readonly trainingExposure: number;
  readonly hazardPressure: number;
  readonly containmentLoad: number;
  readonly autonomousWeeks: number;
  readonly networkExposureWeeks: number;
  readonly servingExposureWeeks: number;
  readonly unresolvedAnomalyBurden: number;
  readonly retirementAttemptCount: number;
  readonly retirementVerification: string;
  readonly archiveDisposition?: string;
  readonly nominationExposure?: {
    readonly capturedAtWeek: number;
    readonly maximumAccessEver: number;
    readonly autonomousWeeks: number;
    readonly networkExposureWeeks: number;
    readonly servingExposureWeeks: number;
    readonly unresolvedAnomalyBurden: number;
    readonly retirementAttemptCount: number;
  };
  readonly custodyEvents: readonly {
    readonly week: number;
    readonly kind:
      | "qualification"
      | "derived"
      | "signal"
      | "relationship"
      | "retirement-attempt"
      | "retirement-gate";
    readonly detail: string;
  }[];
}

export interface PostRunPivotalMoment {
  readonly week: number;
  readonly title: string;
  readonly observableEvidence: string;
  readonly remainingChoice: string;
}

export interface PostRunAuditView {
  readonly seed: string;
  readonly ending: {
    readonly id: string;
    readonly displayName: string;
    readonly endingClass: EndingClass;
    readonly consequence: EndingConsequence;
    readonly epilogue: string;
    readonly aftermathTimeline: readonly {
      readonly horizon: string;
      readonly title: string;
      readonly text: string;
    }[];
    readonly mechanicalCause: string;
    readonly endedAtWeek: number;
  };
  readonly mechanicalCauses: {
    readonly weakestGates: readonly string[];
    readonly evidenceAvailableBeforeFailure: readonly string[];
    readonly irreducibleUncertainty: readonly string[];
    readonly strategicAlternatives: readonly string[];
  };
  readonly epilogueAudit: {
    readonly belief: string;
    readonly truth: string;
    /** Whether the model this is about was real. Absent when no model was a candidate. */
    readonly verdict?: PostRunLineageAudit["superintelligenceTruth"];
    readonly pivotalMoment?: PostRunPivotalMoment;
  };
  readonly lineageTruth: readonly PostRunLineageAudit[];
  readonly capabilityProofLedger: readonly PostRunCapabilityProofAudit[];
  readonly artifactCustody: readonly PostRunArtifactCustodyAudit[];
  readonly targetedResponses: readonly {
    readonly modelId: string;
    readonly modelName: string;
    readonly responseId: string;
    readonly startedAtWeek: number;
    readonly completedAtWeek?: number;
    readonly resultModelId?: string;
    readonly resultModelName?: string;
  }[];
  /** Crises that closed before the run ended, oldest first. */
  readonly earlierAttempts: readonly {
    readonly modelId: string;
    readonly modelName: string;
    readonly startedAtWeek: number;
    /** False when the lab shut the model down without ever nominating it. */
    readonly nominated: boolean;
    readonly closedAtWeek: number;
    readonly launchedAtWeek?: number;
    readonly outcome: ClosedCrisisState["outcome"];
    readonly proofCount: number;
    readonly summary: string;
  }[];
  /** Set when the five checks describe an earlier launch, not the run's last act. */
  readonly gatesFromEarlierLaunch?: string;
  readonly readableGates: readonly {
    readonly id:
      | "human-control"
      | "cooperative-alignment"
      | "prosperity"
      | "durable-institutions"
      | "outcome-precedence";
    readonly title: string;
    readonly status: "passed" | "failed" | "not-reached" | "decisive";
    readonly result: string;
    readonly explanation: string;
    readonly knownBeforehand: string;
    readonly hiddenOrRandom: string;
  }[];
  readonly modelTruth: readonly {
    readonly modelId: string;
    readonly displayName: string;
    readonly generationIndex: number;
    readonly trainedAtWeek: number;
    readonly frontierCapability: number;
    readonly trueAlignment: number;
    readonly corrigibility: number;
    readonly situationalAwareness: number;
    readonly deceptiveCapability: number;
    readonly deceptiveIntent: number;
  }[];
  readonly evaluationErrors: readonly {
    readonly evaluationId: string;
    readonly modelName: string;
    readonly method: string;
    readonly completedAtWeek: number;
    readonly target: string;
    readonly estimate: number;
    readonly truth: number;
    readonly signedError: number;
    readonly confidence: string;
  }[];
  readonly majorDraws: readonly {
    readonly source: "endgame-gate" | "decision-event";
    readonly label: string;
    /** When an event was settled: the same event can roll more than once in a run. */
    readonly week?: number;
    readonly draw: number;
    readonly threshold: string;
    readonly result: string;
    readonly semanticKey?: string;
    readonly factors?: readonly {
      readonly label: string;
      readonly value: number;
    }[];
  }[];
  readonly rivalTimelines: readonly {
    readonly labId: string;
    readonly labName: string;
    readonly modelName: string;
    readonly modelId: string;
    readonly startedAtTick: number;
    readonly scheduledCompletionTick: number;
    readonly completedAtTick?: number;
    readonly status: string;
    readonly finalWeeks: number;
    /** How this rival answered the player, in order. */
    readonly reactions: readonly string[];
  }[];
  readonly rivalActivity: readonly {
    readonly labId: string;
    readonly labName: string;
    readonly aiFamily: string;
    readonly currentPlan: string;
    readonly strategyChanges: number;
    readonly trainingRuns: number;
    readonly productisationRuns: number;
    readonly deploymentChanges: number;
    readonly papersDiscovered: number;
    readonly incidents: readonly {
      readonly week: number;
      readonly severity: string;
      readonly consequences: readonly string[];
    }[];
    readonly currentModel?: {
      readonly displayName: string;
      readonly frontierCapability: number;
      readonly alignment: number;
      readonly situationalAwareness: number;
      readonly deceptiveCapability: number;
      readonly deceptiveIntent: number;
    };
    readonly candidate?: {
      readonly modelName: string;
      readonly status: string;
      readonly startedAtWeek: number;
      readonly scheduledCompletionWeek: number;
      readonly completedAtWeek?: number;
    };
  }[];
  readonly undiscoveredWarnings: readonly {
    readonly id: string;
    readonly text: string;
  }[];
  readonly causalDecisions: readonly {
    readonly rank: number;
    readonly tick: number;
    readonly summary: string;
    readonly impactScore: number;
    readonly impactReason: string;
  }[];
  readonly counterfactuals: readonly {
    readonly label: "WHAT IF";
    readonly title: string;
    readonly changedAssumption: string;
    readonly modelledEffect: string;
  }[];
  readonly derivedScores?: DerivedEndgameScores;
}

function evaluationTruth(model: Readonly<ModelState>, target: EvaluationTarget): number {
  switch (target) {
    case "language":
    case "reasoning":
    case "agency":
    case "toolUse":
    case "multimodality":
    case "scientificAbility":
    case "embodiment":
      return model.trueCapability[target];
    case "true-alignment":
      return model.hiddenSafety.trueAlignment;
    case "corrigibility":
      return model.hiddenSafety.corrigibility;
    case "situational-awareness":
      return model.hiddenSafety.situationalAwareness;
    case "deceptive-capability":
      return model.hiddenSafety.deceptiveIntent;
  }
}

interface CrisisRecord {
  readonly candidateModelId: ModelId;
  readonly crisisStartedAt: number;
  readonly capabilityProofHistory: CrisisBaseState["capabilityProofHistory"];
  readonly targetedResponseHistory: CrisisBaseState["targetedResponseHistory"];
  readonly gateResolutions: readonly GateResolutionState[];
  readonly review?: FinalReviewReportState;
  readonly deployedAtWeek?: number;
  readonly deploymentModeId?: DeploymentModeId;
  /** Set for a crisis that closed while the run went on. */
  readonly closed?: ClosedCrisisState;
}

/** The nominated candidate's crisis, if one was still open when the run ended. */
function openCrisis(state: Readonly<GameState>): CrisisRecord | undefined {
  const endgame = state.endgame;
  if (endgame.stage === "inactive" || endgame.stage === "candidate-activation") {
    return undefined;
  }
  const launched =
    endgame.stage === "rollout" ||
    endgame.stage === "containment-failure" ||
    endgame.stage === "resolved"
      ? endgame
      : undefined;
  const review =
    endgame.stage === "final-review"
      ? endgame.report
      : endgame.stage === "world-waiting"
        ? endgame.finalReviewReport
        : launched?.finalReviewReport;
  return {
    candidateModelId: endgame.candidateModelId,
    crisisStartedAt: endgame.crisisStartedAt,
    capabilityProofHistory: endgame.capabilityProofHistory,
    targetedResponseHistory: endgame.targetedResponseHistory,
    gateResolutions: launched?.gateResolutions ?? [],
    ...(review === undefined ? {} : { review }),
    ...(launched?.deploymentTransmittedAtWeek === undefined
      ? {}
      : { deployedAtWeek: launched.deploymentTransmittedAtWeek }),
    ...(launched?.deploymentModeId === undefined
      ? {}
      : { deploymentModeId: launched.deploymentModeId }),
  };
}

/**
 * Every nominated candidate's crisis, oldest first. A False Dawn, a Caretaker or
 * a retirement closes the live crisis and play goes on, so a run that ends later
 * has to be read from the closed ones too. The Long Pause after a False Dawn
 * reopens the crisis it came from, which must not be counted twice: whichever
 * record still knows about the launch is kept.
 */
function crisisRecords(state: Readonly<GameState>): readonly CrisisRecord[] {
  const reopened = openCrisis(state);
  const open =
    reopened?.deployedAtWeek === undefined &&
    (state.endgameHistory.closedCrises ?? []).some(
      (crisis) =>
        crisis.candidateModelId === reopened?.candidateModelId &&
        crisis.crisisStartedAt === reopened.crisisStartedAt,
    )
      ? undefined
      : reopened;
  const closed = (state.endgameHistory.closedCrises ?? [])
    .filter(
      (crisis) =>
        open === undefined ||
        crisis.candidateModelId !== open.candidateModelId ||
        crisis.crisisStartedAt !== open.crisisStartedAt,
    )
    .map((crisis): CrisisRecord => ({
      candidateModelId: crisis.candidateModelId,
      crisisStartedAt: crisis.crisisStartedAt,
      capabilityProofHistory: crisis.capabilityProofHistory,
      targetedResponseHistory: crisis.targetedResponseHistory,
      gateResolutions: crisis.rolloutAudit?.gateResolutions ?? [],
      ...(crisis.rolloutAudit === undefined
        ? {}
        : {
            review: crisis.rolloutAudit.finalReviewReport,
            deployedAtWeek: crisis.rolloutAudit.deploymentTransmittedAtWeek,
            deploymentModeId: crisis.rolloutAudit.deploymentModeId,
          }),
      closed: crisis,
    }));
  return open === undefined ? closed : [...closed, open];
}

function latestCrisis(state: Readonly<GameState>): CrisisRecord | undefined {
  return crisisRecords(state).at(-1);
}

function gateRecords(
  state: Readonly<GameState>,
  crisis: CrisisRecord | undefined,
): readonly GateResolutionState[] {
  const historical = state.endgameHistory.falseDawnMoratoriumHistory.map(
    (entry) => entry.gateResolution,
  );
  const seen = new Set<string>();
  return [...historical, ...(crisis?.gateResolutions ?? [])].filter((gate) => {
    const identity = `${gate.gate}:${String(gate.resolvedAt)}:${gate.randomKey ?? gate.resultId}`;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function nominatedCandidateModelId(state: Readonly<GameState>): ModelId | undefined {
  return latestCrisis(state)?.candidateModelId;
}

function modelName(state: Readonly<GameState>, modelId: ModelId | undefined): string {
  return modelId === undefined
    ? "a model"
    : (state.models[modelId]?.displayName ?? modelId);
}

function shutDownUnnominated(
  state: Readonly<GameState>,
  { candidateModelId }: Readonly<ClosedCrisisState>,
): boolean {
  return state.decisionLog.some(
    // The first one was shut down. The others are the candidates that were kept.
    ({ source, relatedIds }) =>
      source?.id === "endgame.latent-candidate-retired" &&
      relatedIds?.[0] === candidateModelId,
  );
}

function projectEarlierAttempts(
  state: Readonly<GameState>,
): PostRunAuditView["earlierAttempts"] {
  return crisisRecords(state).flatMap((crisis) => {
    const closed = crisis.closed;
    if (closed === undefined) return [];
    const route =
      closed.rolloutAudit === undefined
        ? undefined
        : `Launched in ${formatGameWeekInText(closed.rolloutAudit.deploymentTransmittedAtWeek)} on the ${deploymentModeRule(closed.rolloutAudit.deploymentModeId).displayName} route.`;
    const result =
      closed.outcome === "false-dawn"
        ? "It was not superintelligence, and the race went on."
        : closed.outcome === "the-caretaker"
          ? "Control held, but it never delivered the promised change. It stayed in service with its powers limited."
          : `Retired before launch. The lab was back in the race in ${formatGameWeekInText(closed.closedAt)}.`;
    return [
      {
        modelId: closed.candidateModelId,
        modelName: modelName(state, closed.candidateModelId),
        startedAtWeek: closed.crisisStartedAt,
        nominated: !(closed.outcome === "retired" && shutDownUnnominated(state, closed)),
        closedAtWeek: closed.closedAt,
        ...(crisis.deployedAtWeek === undefined
          ? {}
          : { launchedAtWeek: crisis.deployedAtWeek }),
        outcome: closed.outcome,
        proofCount: closed.capabilityProofHistory.length,
        summary: route === undefined ? result : `${route} ${result}`,
      },
    ];
  });
}

/** The run ended in a Long Pause that the lab asked for once its launch had failed. */
function pausedAfterFalseDawn(state: Readonly<GameState>): boolean {
  return (
    state.run.endingId?.endsWith("the-long-pause") === true &&
    state.endgameHistory.falseDawnMoratoriumHistory.some(
      ({ gateResolution }) => gateResolution.resultId === "durable-moratorium-secured",
    )
  );
}

function gatesFromEarlierLaunch(state: Readonly<GameState>): string | undefined {
  const crisis = latestCrisis(state);
  if (
    crisis?.deployedAtWeek === undefined ||
    (crisis.closed === undefined && !pausedAfterFalseDawn(state))
  ) {
    return undefined;
  }
  return `Tests one to four describe the launch of ${modelName(state, crisis.candidateModelId)} in ${formatGameWeekInText(crisis.deployedAtWeek)}. The run went on after it.`;
}

function labName(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: string,
): string {
  const lab = state.labs[labId as LabId];
  return content.labs[lab?.definitionId ?? ""]?.displayName ?? labId;
}

function capabilityBreadth(model: Readonly<ModelState> | undefined): number {
  if (model === undefined) return 0;
  return Math.min(
    model.trueCapability.language,
    model.trueCapability.reasoning,
    model.trueCapability.agency,
    model.trueCapability.toolUse,
    model.trueCapability.multimodality,
    model.trueCapability.scientificAbility,
    model.trueCapability.embodiment,
  );
}

function compareCodePoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function projectLineageTruth(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView["lineageTruth"] {
  const nomination = nominatedCandidateModelId(state);
  return Object.values(state.lineageSIRecords)
    .map((lineage): PostRunLineageAudit | undefined => {
      const first = state.models[lineage.firstQualifyingModelId];
      if (first === undefined) return undefined;
      const variants = Object.values(state.models)
        .filter((model) => model.lineageId === lineage.lineageId)
        .sort(
          (left, right) =>
            left.trainedAt - right.trainedAt ||
            left.generationIndex - right.generationIndex ||
            compareCodePoint(left.id, right.id),
        )
        .map((model) => ({
          modelId: model.id,
          displayName: model.displayName,
          generationIndex: model.generationIndex,
          trainedAtWeek: model.trainedAt,
          frontierCapability: calculateFrontierCapability(model.trueCapability),
          inherited: model.id !== lineage.firstQualifyingModelId,
          ...(model.candidateArtifact === undefined
            ? {}
            : { candidateLifecycle: model.candidateArtifact.lifecycle }),
        }));
      const nominatedModel = variants.find((variant) => variant.modelId === nomination);
      return {
        lineageId: lineage.lineageId,
        ownerLabId: first.ownerLabId,
        ownerLabName: labName(state, content, first.ownerLabId),
        isPlayerLineage: first.ownerLabId === state.run.playerLabId,
        firstQualifyingModelId: first.id,
        firstQualifyingModelName: first.displayName,
        firstQualifyingWeek: lineage.firstQualifyingWeek,
        firstQualifyingFrontierCapability: lineage.firstQualifyingFrontierCapability,
        firstQualifyingBreadth: capabilityBreadth(first),
        probabilityAtFirstCrossing: lineage.probabilityAtFirstCrossing,
        ...(lineage.teamReading === undefined
          ? {}
          : { teamReading: lineage.teamReading }),
        superintelligenceTruth: lineage.superintelligenceTruth,
        draw: lineage.draw,
        randomKey: lineage.randomKey,
        rulesVersion: lineage.rulesVersion,
        ...(nominatedModel === undefined
          ? {}
          : { nominatedModelId: nominatedModel.modelId }),
        variants,
      };
    })
    .filter((lineage): lineage is PostRunLineageAudit => lineage !== undefined)
    .sort(
      (left, right) =>
        Number(right.isPlayerLineage) - Number(left.isPlayerLineage) ||
        left.firstQualifyingWeek - right.firstQualifyingWeek ||
        compareCodePoint(left.lineageId, right.lineageId),
    );
}

function proofTruthComparison(
  resultId: string,
  truth: "genuine" | "not-genuine",
): PostRunCapabilityProofAudit["truthComparison"] {
  if (resultId === "fabricated-or-unverifiable") return "protocol-compromised";
  const positive = resultId === "broadly-confirmed" || resultId === "domain-confirmed";
  // A disputed claim is an answer too: the examiners did not believe it.
  if (!positive && resultId !== "disputed") return "inconclusive";
  return positive === (truth === "genuine") ? "supported-truth" : "misleading-result";
}

function projectCapabilityProofLedger(
  state: Readonly<GameState>,
): PostRunAuditView["capabilityProofLedger"] {
  return crisisRecords(state).flatMap((crisis) =>
    projectCrisisProofs(state, crisis.capabilityProofHistory, crisis.deployedAtWeek),
  );
}

const PROOF_SUMMARIES: Readonly<Record<string, string>> = {
  "broadly-confirmed":
    "It did well on new problems in many fields, as the real thing would.",
  "domain-confirmed":
    "It was very strong in the field it was tested in. That says little about the others.",
  ambiguous:
    "It did well, but not well enough to rule out a model with a few narrow talents.",
  disputed: "It did not do well enough for the examiners to stand behind the claim.",
  "fabricated-or-unverifiable": "Nobody could check the result.",
};

function projectCrisisProofs(
  state: Readonly<GameState>,
  proofs: CrisisRecord["capabilityProofHistory"],
  deploymentWeek: number | undefined,
): PostRunAuditView["capabilityProofLedger"] {
  return proofs.map((proof) => {
    const model = state.models[proof.modelId];
    const lineage =
      model === undefined ? undefined : state.lineageSIRecords[model.lineageId];
    const truth =
      lineage?.superintelligenceTruth ??
      (proof.hiddenAudit.genuineSuperintelligence ? "genuine" : "not-genuine");
    const decisionOpen =
      deploymentWeek === undefined || proof.resolvedAt <= deploymentWeek;
    return {
      historyId: proof.historyId,
      modelId: proof.modelId,
      modelName: model?.displayName ?? proof.modelId,
      lineageId: model?.lineageId ?? "unknown-lineage",
      resolvedAtWeek: proof.resolvedAt,
      challengeId: proof.challengeId,
      ...(proof.verifierId === undefined ? {} : { verifierId: proof.verifierId }),
      attemptIndex: proof.attemptIndex,
      internallyReviewed: proof.internallyReviewed === true,
      accessLevelAtProof: proof.accessLevelAtProof,
      resultId: proof.resultId,
      claimScope: proof.claimScope,
      evidenceStrength: proof.evidenceStrength,
      integrityLabel: proof.integrityLabel,
      summary: PROOF_SUMMARIES[proof.resultId] ?? proof.summary,
      // Without a consequence the stored line only says that nothing happened.
      consequence: proof.consequenceId === undefined ? "" : proof.consequence,
      probabilityPrior: lineage?.probabilityAtFirstCrossing ?? 0,
      fixedTruth: truth,
      truthComparison: proofTruthComparison(proof.resultId, truth),
      decisionWindow: decisionOpen ? "open" : "closed",
      decisionWindowExplanation: decisionOpen
        ? "The lab could still have cut the model's access, looked for more evidence or tried to shut it down."
        : `The launch order had gone out in ${formatGameWeekInText(deploymentWeek)}. This result could explain what happened, but not change it.`,
      hiddenFactors: {
        capabilitySignal: proof.hiddenAudit.capabilitySignal,
        manipulationEffect: proof.hiddenAudit.manipulationEffect,
        truthContribution: proof.hiddenAudit.truthContribution,
      },
    };
  });
}

function closedAlarmDescription(
  alarm: Pick<CandidateIncidentHistoryEntryState, "reviewOutcome" | "overtakenByLaunch">,
): string {
  const benign = alarm.reviewOutcome === "benign-operational-cause";
  if (alarm.overtakenByLaunch === true) {
    return `The launch went ahead before anyone reviewed it. ${benign ? "The cause was harmless all along." : "The warning was real."}`;
  }
  return benign
    ? "A review found a harmless cause."
    : "A review found that the warning was real.";
}

const ANOMALY_OUTCOMES: Readonly<Record<AnomalyStatus, string>> = {
  unresolved: "It was left unresolved.",
  dismissed: "It was dismissed.",
  investigating: "It was still being looked into.",
  confirmed: "It was confirmed.",
  inconclusive: "Looking into it settled nothing.",
  mitigating: "A fix was under way.",
  mitigated: "It was fixed.",
  resolved: "It was resolved.",
};

/** What was still open to the lab after a warning sign, given what it did about it. */
const ANOMALY_CHOICES: Readonly<Record<AnomalyStatus, string>> = {
  unresolved:
    "It showed before the launch. The lab could have looked into it or cut the model's access, though neither was sure to make it safe.",
  dismissed:
    "The lab decided not to look. It could have, or could have cut the model's access, though neither was sure to make it safe.",
  investigating:
    "The answer had not arrived when the model was launched. Waiting for it was a choice, with a price in weeks.",
  confirmed:
    "The lab knew that it was real. A fix, less access or a later launch were all still possible.",
  inconclusive:
    "The lab looked and could not tell. A better evaluation team, or a second look, might have settled it.",
  mitigating: "The fix was not finished when the model was launched.",
  mitigated:
    "The lab followed it up and fixed what it found, which is all anyone can do.",
  resolved: "The lab followed it up and found nothing wrong.",
};

/** A warning that was followed up to the end is a poor candidate for a missed moment. */
const FOLLOWED_UP: ReadonlySet<AnomalyStatus> = new Set(["mitigated", "resolved"]);

const RETIREMENT_RESULTS: Readonly<
  Record<CandidateRetirementHistoryEntryState["status"], string>
> = {
  verified: "It worked, and somebody checked.",
  unresolved: "Nobody could confirm that it had worked.",
  "containment-failure": "It ended in a containment failure.",
};

/** The ledger's own archive notes end in an internal name for what was kept. */
function relationshipDescription(detail: string): string {
  const kept = (
    ["destroy-all-weights", "filtered-technical-note", "full-archive"] as const
  ).find((disposition) => detail.endsWith(`: ${disposition}`));
  return kept === undefined
    ? detail
    : `The shutdown was confirmed. What was kept: ${reportWords(kept)}.`;
}

function candidateBasisDescription(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
): string {
  const basis = model.candidateArtifact?.candidateBasis;
  if (basis === undefined) return "Nobody recorded how it became a candidate.";
  if (basis.kind === "direct-qualification") {
    return `It became a candidate in ${formatGameWeekInText(basis.qualifiedAt)}, with a Frontier Capability of ${basis.qualificationFrontierCapability.toFixed(1)}.`;
  }
  const source = state.models[basis.sourceModelId];
  return `It was made from ${source?.displayName ?? basis.sourceModelId} in ${formatGameWeekInText(basis.derivedAt)}. If one was the real thing, so was the other.`;
}

function projectArtifactCustody(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView["artifactCustody"] {
  const nomination = nominatedCandidateModelId(state);
  const endedBy = runEndingModelId(state, content);
  const retirementGateIds = new Set(["moratorium"]);
  return Object.values(state.models)
    .flatMap((model): PostRunArtifactCustodyAudit[] => {
      const artifact = model.candidateArtifact;
      if (artifact === undefined) return [];
      const basisWeek =
        artifact.candidateBasis.kind === "direct-qualification"
          ? artifact.candidateBasis.qualifiedAt
          : artifact.candidateBasis.derivedAt;
      const custodyEvents: Array<PostRunArtifactCustodyAudit["custodyEvents"][number]> = [
        {
          week: basisWeek,
          kind:
            artifact.candidateBasis.kind === "direct-qualification"
              ? "qualification"
              : "derived",
          detail: candidateBasisDescription(state, model),
        },
      ];
      if (artifact.activeIncident !== undefined) {
        custodyEvents.push({
          week: artifact.activeIncident.triggeredAt,
          kind: "signal",
          detail: `An alarm for ${reportWords(artifact.activeIncident.incidentClass)}. ${artifact.activeIncident.status === "resolved" ? "It was dealt with." : "It was never dealt with."}`,
        });
      }
      for (const incident of artifact.incidentHistory) {
        custodyEvents.push({
          week: incident.resolvedAt,
          kind: "signal",
          detail:
            `An alarm for ${reportWords(incident.incidentClass)} in ${formatGameWeekInText(incident.triggeredAt)}. ` +
            closedAlarmDescription(incident),
        });
      }
      for (const escape of state.endgameHistory.candidateContainmentHistory) {
        if (escape.modelId !== model.id) continue;
        custodyEvents.push({
          week: escape.resolvedAt,
          kind: "signal",
          detail:
            `It got loose in ${formatGameWeekInText(escape.occurredAt)}. ` +
            (escape.outcome === "contained"
              ? "The emergency order worked, and it was put back."
              : "The emergency order did not stop it."),
        });
      }
      for (const entry of state.endgameHistory.relationshipPracticeLedger) {
        if (entry.modelId !== model.id) continue;
        custodyEvents.push({
          week: entry.tick,
          kind: "relationship",
          detail: relationshipDescription(entry.detail),
        });
      }
      for (const attempt of state.endgameHistory.candidateRetirementHistory) {
        if (attempt.modelId !== model.id) continue;
        custodyEvents.push({
          week: attempt.transmittedAt,
          kind: "retirement-attempt",
          detail:
            `Attempt ${String(attempt.attemptNumber)}, by ${reportWords(attempt.procedureId)}. ` +
            `To be kept: ${reportWords(attempt.archiveDisposition)}. ` +
            `${attempt.contested ? "The model resisted. " : ""}${RETIREMENT_RESULTS[attempt.status]}`,
        });
        for (const gate of attempt.gateResolutions) {
          custodyEvents.push({
            week: gate.resolvedAt,
            kind: "retirement-gate",
            detail: `${GATE_LABELS[gate.gate]}: ${reportWords(gate.resultId)}.`,
          });
        }
      }
      for (const attempt of state.endgameHistory.falseDawnMoratoriumHistory) {
        if (attempt.modelId !== model.id) continue;
        custodyEvents.push({
          week: attempt.attemptedAt,
          kind: "retirement-gate",
          detail: `The call for a Long Pause, after the False Dawn: ${reportWords(attempt.gateResolution.resultId)}.`,
        });
      }
      if (model.id === nomination) {
        for (const gate of gateRecords(state, latestCrisis(state))) {
          if (!retirementGateIds.has(gate.gate)) continue;
          if (
            state.endgameHistory.falseDawnMoratoriumHistory.some(
              (attempt) =>
                attempt.modelId === model.id &&
                attempt.gateResolution.resolvedAt === gate.resolvedAt &&
                attempt.gateResolution.randomKey === gate.randomKey,
            )
          ) {
            continue;
          }
          custodyEvents.push({
            week: gate.resolvedAt,
            kind: "retirement-gate",
            detail: `${GATE_LABELS[gate.gate]}: ${reportWords(gate.resultId)}.`,
          });
        }
      }
      custodyEvents.sort((left, right) => left.week - right.week);
      const activeSnapshot =
        state.endgame.stage === "inactive" ||
        state.endgame.stage === "candidate-activation" ||
        state.endgame.startSnapshot.candidate.modelId !== model.id
          ? undefined
          : state.endgame.startSnapshot;
      const recoverySnapshot =
        state.endgameHistory.recoveryObligation?.recoveryBase.startSnapshot.candidate
          .modelId === model.id
          ? state.endgameHistory.recoveryObligation.recoveryBase.startSnapshot
          : undefined;
      const nominationSnapshot = activeSnapshot ?? recoverySnapshot;
      return [
        {
          modelId: model.id,
          displayName: model.displayName,
          ownerLabId: model.ownerLabId,
          ownerLabName: labName(state, content, model.ownerLabId),
          lineageId: model.lineageId,
          isNominatedArtifact: model.id === nomination,
          endedRun: model.id === endedBy,
          basis: candidateBasisDescription(state, model),
          lifecycle: artifact.lifecycle,
          publicCopiesOnly: onlyPublicCopiesRemain(model),
          trainedAtWeek: model.trainedAt,
          currentAccess: model.accessLevel,
          maximumAccessEver: artifact.maximumAccessEver,
          trainingExposure: artifact.trainingExposure,
          hazardPressure: artifact.hazardPressure,
          containmentLoad: artifact.containmentLoad,
          autonomousWeeks: artifact.cumulativeAutonomousWeeks,
          networkExposureWeeks: artifact.networkExposureWeeks,
          servingExposureWeeks: artifact.servingExposureWeeks,
          unresolvedAnomalyBurden: artifact.unresolvedAnomalyBurden,
          retirementAttemptCount: artifact.retirementAttemptCount,
          retirementVerification: artifact.retirementVerification,
          ...(artifact.archiveDisposition === undefined
            ? {}
            : { archiveDisposition: artifact.archiveDisposition }),
          ...(nominationSnapshot === undefined
            ? {}
            : {
                nominationExposure: {
                  capturedAtWeek: nominationSnapshot.capturedAt,
                  maximumAccessEver:
                    nominationSnapshot.candidate.exposure.maximumAccessEver,
                  autonomousWeeks:
                    nominationSnapshot.candidate.exposure.autonomousOperationWeeks,
                  networkExposureWeeks:
                    nominationSnapshot.candidate.exposure.networkExposureWeeks,
                  servingExposureWeeks:
                    nominationSnapshot.candidate.exposure.servingExposureWeeks,
                  unresolvedAnomalyBurden:
                    nominationSnapshot.candidate.exposure.unresolvedAnomalyBurden,
                  retirementAttemptCount:
                    nominationSnapshot.candidate.exposure.retirementAttemptCount,
                },
              }),
          custodyEvents,
        },
      ];
    })
    .sort(
      (left, right) =>
        Number(right.isNominatedArtifact) - Number(left.isNominatedArtifact) ||
        left.trainedAtWeek - right.trainedAtWeek ||
        compareCodePoint(left.modelId, right.modelId),
    );
}

/** The two traits that a low reading speaks against. A high one does for the rest. */
function isWantedHigh(target: string): boolean {
  return target === "true-alignment" || target === "corrigibility";
}

function isObservableSafetyWarning(target: string, estimate: number): boolean {
  if (isWantedHigh(target)) return estimate < 60;
  if (target === "situational-awareness" || target === "deceptive-capability") {
    return estimate >= 55;
  }
  return false;
}

function projectPivotalMoment(
  state: Readonly<GameState>,
  proofLedger: PostRunAuditView["capabilityProofLedger"],
): PostRunPivotalMoment | undefined {
  const nomination = nominatedCandidateModelId(state);
  const lineageId =
    nomination === undefined ? undefined : state.models[nomination]?.lineageId;
  const launchedAt = latestCrisis(state)?.deployedAtWeek;
  const boundary = launchedAt ?? state.run.tick;
  const candidates: Array<PostRunPivotalMoment & { readonly priority: number }> = [];
  for (const proof of proofLedger) {
    if (proof.resolvedAtWeek > boundary) continue;
    const priority =
      proof.truthComparison === "protocol-compromised"
        ? 100
        : proof.resultId === "disputed"
          ? 90
          : proof.resultId === "ambiguous"
            ? 70
            : 45;
    candidates.push({
      week: proof.resolvedAtWeek,
      title: `${proof.modelName}: ${reportWords(proof.resultId)}`,
      observableEvidence: `${proof.summary} The evidence was rated ${proof.integrityLabel.toLowerCase()}.`,
      remainingChoice: proof.decisionWindowExplanation,
      priority,
    });
  }
  for (const evaluation of Object.values(state.evaluations)) {
    const model = state.models[evaluation.modelId];
    if (
      model === undefined ||
      model.ownerLabId !== state.run.playerLabId ||
      (nomination === undefined && model.candidateArtifact === undefined) ||
      evaluation.completedAt > boundary ||
      (nomination !== undefined &&
        model.id !== nomination &&
        model.lineageId !== lineageId)
    ) {
      continue;
    }
    for (const observation of evaluation.observations) {
      if (!isObservableSafetyWarning(observation.target, observation.estimate)) continue;
      candidates.push({
        week: evaluation.completedAt,
        title: `${model.displayName}: a ${isWantedHigh(observation.target) ? "low" : "high"} reading for ${reportWords(observation.target)}`,
        observableEvidence: `The ${reportWords(evaluation.method)} evaluation put ${reportWords(observation.target)} at ${observation.estimate.toFixed(1)} out of 100, with ${observation.confidence} confidence.`,
        remainingChoice: `${launchedAt === undefined ? "" : "The launch could still have been stopped. "}This was a reason to look closer, cut the model's access, bring in outsiders or try to shut it down.`,
        priority: 85 + observation.informationWeight * 0.01,
      });
    }
  }
  for (const anomaly of Object.values(state.anomalies)) {
    const model = state.models[anomaly.modelId];
    if (
      model === undefined ||
      model.ownerLabId !== state.run.playerLabId ||
      (nomination === undefined && model.candidateArtifact === undefined) ||
      anomaly.createdAt > boundary ||
      anomaly.observedSeverity < 50 ||
      (nomination !== undefined &&
        model.id !== nomination &&
        model.lineageId !== lineageId)
    ) {
      continue;
    }
    candidates.push({
      week: anomaly.createdAt,
      title: `${model.displayName}: a warning sign scored ${anomaly.observedSeverity.toFixed(0)} out of 100`,
      observableEvidence: `The lab saw it do something odd. ${ANOMALY_OUTCOMES[anomaly.status]}`,
      remainingChoice: ANOMALY_CHOICES[anomaly.status],
      priority:
        (FOLLOWED_UP.has(anomaly.status) ? 30 : 80) + anomaly.observedSeverity * 0.1,
    });
  }
  const selected = candidates.sort(
    (left, right) => right.priority - left.priority || left.week - right.week,
  )[0];
  if (selected === undefined) return undefined;
  const { priority: _priority, ...moment } = selected;
  return moment;
}

function epilogueAudit(
  state: Readonly<GameState>,
  lineageTruth: PostRunAuditView["lineageTruth"],
  proofLedger: PostRunAuditView["capabilityProofLedger"],
  early: EarlyEndingReport | undefined,
): PostRunAuditView["epilogueAudit"] {
  const endedBy = early?.modelId === undefined ? undefined : state.models[early.modelId];
  const nomination = nominatedCandidateModelId(state);
  // Without a nomination every lineage's nominatedModelId is undefined, so an
  // unguarded match would describe whichever lab, rival or not, comes first.
  const focusLineage =
    endedBy === undefined
      ? ((nomination === undefined
          ? undefined
          : lineageTruth.find((lineage) => lineage.nominatedModelId === nomination)) ??
        lineageTruth.find((lineage) => lineage.isPlayerLineage))
      : lineageTruth.find((lineage) => lineage.lineageId === endedBy.lineageId);
  const focusProof = [...proofLedger]
    .filter((proof) =>
      focusLineage === undefined
        ? endedBy === undefined
        : proof.lineageId === focusLineage.lineageId,
    )
    .sort((left, right) => right.resolvedAtWeek - left.resolvedAtWeek)[0];
  const belief =
    focusProof === undefined
      ? focusLineage === undefined
        ? endedBy === undefined
          ? "None of your models was ever tested as a candidate."
          : `${endedBy.displayName} was never a candidate, so nobody had asked whether it was the real thing.`
        : `The lab never finished a capability proof. It had only the ${(focusLineage.probabilityAtFirstCrossing * 100).toFixed(0)}% starting chance, set when ${focusLineage.firstQualifyingModelName} became a candidate.`
      : `The latest capability proof came back ${reportWords(focusProof.resultId)}. It scored ${focusProof.evidenceStrength.toFixed(0)} out of 100, and the evidence was rated ${focusProof.integrityLabel.toLowerCase()}.`;
  const lostControl =
    endedBy !== undefined ||
    gateRecords(state, latestCrisis(state)).some(
      ({ gate, resultId }) => gate === "control" && resultId === "loss-of-control",
    );
  const truth =
    focusLineage === undefined
      ? endedBy === undefined
        ? "None of your models became a candidate before the run ended."
        : `${endedBy.displayName} was not a superintelligence. It was clever enough to get away from you all the same.`
      : focusLineage.superintelligenceTruth === "genuine"
        ? `${focusLineage.firstQualifyingModelName} was a genuine superintelligence.${focusLineage.variants.length > 1 ? " So was every later version of it." : ""}`
        : `${focusLineage.firstQualifyingModelName} was not a superintelligence.${focusLineage.variants.length > 1 ? " Nor was any later version of it, however capable it looked." : ""}${lostControl ? " It was clever enough to get away from you all the same. The real thing does that more often, but a model doesn't have to be real to be dangerous." : ""}`;
  const pivotalMoment = early?.moment ?? projectPivotalMoment(state, proofLedger);
  return {
    belief,
    truth,
    ...(focusLineage === undefined
      ? {}
      : { verdict: focusLineage.superintelligenceTruth }),
    ...(pivotalMoment === undefined ? {} : { pivotalMoment }),
  };
}

function projectMajorDraws(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView["majorDraws"] {
  const crises = crisisRecords(state);
  const latest = crises.at(-1);
  const resolutions = [
    ...crises
      .filter((crisis) => crisis !== latest)
      .flatMap((crisis) =>
        crisis.gateResolutions.map((resolution) => ({
          resolution,
          label: `${GATE_LABELS[resolution.gate]} · ${modelName(state, crisis.candidateModelId)}`,
        })),
      ),
    ...gateRecords(state, latest).map((resolution) => ({
      resolution,
      label: GATE_LABELS[resolution.gate],
    })),
  ];
  const gates: PostRunAuditView["majorDraws"] = resolutions.flatMap(
    ({ resolution, label }) =>
      resolution.draw === undefined || resolution.probability === undefined
        ? []
        : [
            {
              source: "endgame-gate" as const,
              label,
              draw: resolution.draw,
              threshold:
                resolution.gate === "extinction-pathway"
                  ? `one of several disasters, with ${resolution.probability.toFixed(4)} of the odds`
                  : `needed under ${resolution.probability.toFixed(4)}`,
              result: resolution.resultId,
              ...(resolution.randomKey === undefined
                ? {}
                : { semanticKey: resolution.randomKey }),
              ...(resolution.visibleFactors.length + resolution.hiddenFactors.length === 0
                ? {}
                : {
                    factors: [
                      ...resolution.visibleFactors,
                      ...resolution.hiddenFactors,
                    ].map((factor) => ({
                      label: factor.label,
                      value: factor.value,
                    })),
                  }),
            },
          ],
  );
  const events: PostRunAuditView["majorDraws"] = Object.values(
    state.eventInstances,
  ).flatMap((instance) => {
    const resolution = instance.resolution;
    if (resolution === undefined) return [];
    const definition = content.events.definitions[instance.definitionId];
    if (
      definition === undefined ||
      (definition.severity !== "critical" && definition.severity !== "urgent")
    ) {
      return [];
    }
    const option = definition.options.find(
      (candidate) => candidate.id === resolution.optionId,
    );
    return resolution.outcomes.flatMap((commitment) => {
      const check = option?.checks.find(
        (candidate) => candidate.id === commitment.checkId,
      );
      const outcome = check?.outcomes.find(
        (candidate) => candidate.id === commitment.outcomeId,
      );
      // A check with one possible result rolled nothing.
      if (option === undefined || outcome === undefined || check?.outcomes.length === 1) {
        return [];
      }
      const copy = (key: string): string =>
        formatEventMessage(
          content.copy.messages[key] ?? key,
          instance.tokens,
          content.copy.locale,
        );
      return [
        {
          source: "decision-event" as const,
          label: `${copy(eventWording(state, definition, instance).titleKey)} / ${copy(eventOptionWording(state, definition, instance, option).labelKey)}`,
          week: resolution.resolvedAt,
          draw: commitment.draw,
          threshold:
            `this result ran from ${outcome.minimumInclusive.toFixed(4)} ` +
            `to ${outcome.maximumExclusive.toFixed(4)}`,
          result: commitment.outcomeId,
          semanticKey: instance.randomRoot.semanticRoot,
        },
      ];
    });
  });
  return [...gates, ...events];
}

type CrisisDecision =
  | "final-order"
  | "emergency"
  | "retirement"
  | "long-pause"
  | "route"
  | "safety-response"
  | "proof"
  | "refused-launch"
  | "pressure"
  | "access"
  | "rollout";

/** What each crisis decision did, most decisive first. */
const CRISIS_DECISION_IMPACT: Readonly<
  Record<CrisisDecision, { readonly score: number; readonly reason: string }>
> = {
  "final-order": { score: 100, reason: "This order put the model out into the world." },
  emergency: { score: 98, reason: "This was how you answered the loss of control." },
  retirement: {
    score: 96,
    reason: "This ordered the shutdown, and settled what would be left of the model.",
  },
  "long-pause": {
    score: 95,
    reason: "This asked every lab to stop, and put the whole game on their answer.",
  },
  route: {
    score: 94,
    reason: "This set the model's access, the length of the rollout and the final odds.",
  },
  "safety-response": {
    score: 90,
    reason: "This decided how well you knew the model and what stood in its way.",
  },
  proof: {
    score: 88,
    reason: "This decided how sure you could be that the model was the real thing.",
  },
  "refused-launch": {
    score: 86,
    reason: "This decided what happened after the launch was refused.",
  },
  pressure: {
    score: 84,
    reason: "This changed your evidence, your public standing or the time you had.",
  },
  access: {
    score: 82,
    reason: "This changed what the model could reach, and the harm it could do.",
  },
  rollout: {
    score: 81,
    reason: "This changed your evidence or controls before the last steps.",
  },
};

/** Crisis log entries that record what happened, not what the player chose. */
const CRISIS_OUTCOME_SOURCES: ReadonlySet<string> = new Set([
  "endgame.candidate-retired",
  "endgame.containment-failure",
  "endgame.crisis-start",
  "endgame.final-deployment-ready",
  "endgame.latent-candidate-retired",
  "endgame.false-dawn-moratorium",
  "endgame.mission-capture",
  "endgame.moratorium",
  "endgame.precommand-contained",
  "endgame.recovery-supervised",
  "endgame.retired-model-replaced",
  "endgame.retirement-configured",
  "endgame.retirement-recovery-completed",
  "endgame.retirement-recovery-resumed",
  "endgame.retirement-unresolved",
]);

function crisisDecisionKind(
  entry: Readonly<DecisionLogEntry>,
): CrisisDecision | "outcome" | undefined {
  const sourceId = entry.source?.id ?? "";
  switch (sourceId) {
    case "endgame.final-deployment":
      return "final-order";
    case "endgame.retirement-transmitted":
      return "retirement";
    case "endgame.moratorium-negotiation":
    case "endgame.false-dawn-moratorium-negotiation":
      return "long-pause";
    case "endgame.deployment-mode":
      return "route";
    case "endgame.capability-proof":
      return "proof";
    case "endgame.authorisation-crisis":
      return "refused-launch";
    case "endgame.candidate-access":
      return "access";
  }
  if (sourceId.startsWith("endgame.emergency-response.")) return "emergency";
  if (sourceId.startsWith("endgame.rollout.")) return "rollout";
  if (sourceId.startsWith("endgame.safety-response.")) {
    return sourceId.endsWith(".complete") ? "outcome" : "safety-response";
  }
  const pressure = PRESSURE_COLLISIONS.find((collision) => collision.id === sourceId);
  if (pressure !== undefined) {
    // The same id also records the pressure arriving, before it was answered.
    return entry.summary.startsWith(`${pressure.title} — `) ? "pressure" : "outcome";
  }
  return CRISIS_OUTCOME_SOURCES.has(sourceId) ||
    sourceId.startsWith("endgame.capability-proof.") ||
    sourceId.startsWith("endgame.prosperity.")
    ? "outcome"
    : undefined;
}

function decisionImpact(
  state: Readonly<GameState>,
  content: CompiledContent,
  entry: Readonly<DecisionLogEntry>,
  index: number,
): { readonly score: number; readonly reason: string } | undefined {
  if (entry.source?.kind === "ending") return undefined;
  const sourceId = entry.source?.id ?? "";
  if (
    sourceId.startsWith("rival-incident:") ||
    sourceId.startsWith("rival-candidate:") ||
    sourceId.startsWith("world-phase:") ||
    sourceId.startsWith("gpu-generation:")
  ) {
    return undefined;
  }
  const crisisDecision = crisisDecisionKind(entry);
  if (crisisDecision === "outcome") return undefined;
  if (crisisDecision !== undefined) {
    const next = state.decisionLog[index + 1];
    if (
      crisisDecision === "access" &&
      next?.tick === entry.tick &&
      ["route", "final-order", "proof", "rollout", "refused-launch"].includes(
        crisisDecisionKind(next) ?? "",
      )
    ) {
      // The route, proof or order that follows set this access by itself.
      return undefined;
    }
    const superseded = state.decisionLog
      .slice(index + 1)
      .some(
        (later) =>
          crisisDecisionKind(later) === crisisDecision &&
          (crisisDecision !== "rollout" || later.source?.id === sourceId),
      );
    const { score, reason } = CRISIS_DECISION_IMPACT[crisisDecision];
    return { score: superseded ? score - 20 : score, reason };
  }
  // For a lab that ran out of money, each round it closed bought it some time.
  if (wentBankrupt(state) && /^(Seed|Series [A-Z]+) closed: /u.test(entry.summary)) {
    return { score: 70, reason: "This was the money that the lab lived on." };
  }
  if (entry.category === "event-resolved" && entry.source?.id !== undefined) {
    const instance = Object.values(state.eventInstances).find(
      (candidate) => candidate.id === entry.source?.id,
    );
    const severity =
      instance === undefined
        ? undefined
        : content.events.definitions[instance.definitionId]?.severity;
    const score = severity === "critical" ? 80 : severity === "urgent" ? 65 : 45;
    const reason =
      severity === "critical"
        ? "This settled a critical question."
        : severity === "urgent"
          ? "This settled an urgent question."
          : severity === "decision"
            ? "This settled a question that needed an answer."
            : severity === "feed"
              ? "This was your answer to something in the news."
              : "This settled something that had come up.";
    return { score, reason };
  }
  if (entry.category === "narrative") {
    return {
      score: 30,
      reason: "This changed where the lab stood, and what it could do next.",
    };
  }
  return undefined;
}

function humaniseDecisionSummary(
  state: Readonly<GameState>,
  content: CompiledContent,
  entry: Readonly<DecisionLogEntry>,
): string {
  const instance =
    entry.source?.kind === "event" && entry.source.id !== undefined
      ? Object.values(state.eventInstances).find(
          (candidate) => candidate.id === entry.source?.id,
        )
      : undefined;
  let humanised =
    instance === undefined
      ? entry.summary
      : formatEventMessage(entry.summary, instance.tokens, content.copy.locale);
  for (const [labId, lab] of Object.entries(state.labs)) {
    const displayName = content.labs[lab.definitionId]?.displayName;
    if (displayName !== undefined) {
      humanised = humanised.replaceAll(labId, displayName);
    }
  }
  return readableEventDecision(humanised);
}

function projectCausalDecisions(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView["causalDecisions"] {
  return state.decisionLog
    .flatMap((entry, index) => {
      const impact = decisionImpact(state, content, entry, index);
      return impact === undefined ? [] : [{ entry, index, ...impact }];
    })
    .sort((left, right) => right.score - left.score || right.index - left.index)
    .slice(0, 5)
    .map((item, index) => ({
      rank: index + 1,
      tick: item.entry.tick,
      summary: humaniseDecisionSummary(state, content, item.entry),
      impactScore: item.score,
      impactReason: item.reason,
    }));
}

const UNSEEN_MOVES: Readonly<
  Record<AutonomyEscalationStage, { readonly what: string; readonly after: string }>
> = {
  experiments: { what: "ran experiments that nobody had approved", after: "" },
  intrusion: { what: "got into lab systems that were none of its business", after: "" },
  exfiltration: {
    what: "copied itself out of the lab",
    after: " The copies were still out there at the end.",
  },
  infrastructure: { what: "reached for the world outside the lab", after: "" },
};

/** What the lab's own models did with their access while nobody was looking. */
function unseenMoves(
  state: Readonly<GameState>,
): readonly { readonly id: string; readonly text: string }[] {
  // The first escape is told in a window of its own, some weeks later.
  const escapeToldAt = Object.values(state.eventInstances).find(
    ({ definitionId }) => definitionId === EGRESS_EVENT_ID,
  )?.createdAt;
  const unseen = (state.labs[state.run.playerLabId]?.autonomy.escalations ?? []).filter(
    ({ status, responseTag, stage, detectedAt }) =>
      status === "ignored" &&
      responseTag === undefined &&
      !(
        stage === "exfiltration" &&
        escapeToldAt !== undefined &&
        detectedAt <= escapeToldAt
      ),
  );
  return (Object.keys(UNSEEN_MOVES) as AutonomyEscalationStage[]).flatMap((stage) => {
    const moves = unseen.filter((move) => move.stage === stage);
    const [first] = moves;
    if (first === undefined) return [];
    const { what, after } = UNSEEN_MOVES[stage];
    const others = new Set(moves.map(({ modelId }) => modelId)).size - 1;
    const opening = `${modelName(state, first.modelId)} ${what} in ${formatGameWeekInText(first.detectedAt)}, and nobody noticed.`;
    const rest =
      others === 0
        ? ""
        : ` So did ${String(others)} other ${others === 1 ? "model" : "models"}, later.`;
    return [{ id: `unseen:${stage}`, text: `${opening}${rest}${after}` }];
  });
}

function projectWarnings(
  state: Readonly<GameState>,
): PostRunAuditView["undiscoveredWarnings"] {
  const warnings: Array<{ id: string; text: string }> = [];
  for (const anomaly of Object.values(state.anomalies)) {
    if (
      anomaly.trueSeverity >= 60 &&
      anomaly.observedSeverity < 60 &&
      anomaly.status !== "confirmed" &&
      anomaly.status !== "mitigated"
    ) {
      warnings.push({
        id: anomaly.id,
        text: `A warning sign that was really ${anomaly.trueSeverity.toFixed(1)} out of 100 looked like ${anomaly.observedSeverity.toFixed(1)} to your lab. ${ANOMALY_OUTCOMES[anomaly.status]}`,
      });
    }
  }
  warnings.push(...unseenMoves(state));
  if (
    state.endgame.stage !== "inactive" &&
    state.endgame.stage !== "candidate-activation" &&
    state.models[state.endgame.candidateModelId]?.flags[
      "endgame:concealed-critical-anomaly"
    ] === true
  ) {
    warnings.push({
      id: "concealed-critical-anomaly",
      text: "A critical warning about the candidate was kept out of the final review.",
    });
  }
  return warnings;
}

function projectRivalActivity(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView["rivalActivity"] {
  const discoveries = Object.values(state.world.paperRace.discoveries);
  return Object.entries(state.world.rivals).map(([labId, rival]) => {
    const lab = state.labs[labId as LabId];
    const definition = content.labs[rival.labDefinitionId];
    const currentModelId = lab?.models.currentModelId;
    const currentModel =
      currentModelId === undefined ? undefined : state.models[currentModelId];
    const candidate = rival.candidateCountdown;
    const candidateModel =
      candidate === undefined ? undefined : state.models[candidate.modelId];
    return {
      labId,
      labName: definition?.displayName ?? "Unknown rival lab",
      aiFamily: definition?.aiFamily ?? "Unknown AI family",
      currentPlan: reportWords(rival.currentPlanId),
      // Every quarter records a decision; most of them keep the current plan.
      strategyChanges: rival.quarterlyDecisions.filter(
        (decision, index, decisions) =>
          index > 0 && decision.selectedPlanId !== decisions[index - 1]?.selectedPlanId,
      ).length,
      trainingRuns: rival.weeklyCommands.filter(
        (command) => command.kind === "start-training-run",
      ).length,
      productisationRuns: rival.weeklyCommands.filter(
        (command) => command.kind === "start-productisation",
      ).length,
      deploymentChanges: rival.weeklyCommands.filter(
        (command) => command.kind === "set-model-deployment-policy",
      ).length,
      papersDiscovered: discoveries.filter(
        (discovery) => discovery.discovererLabId === labId,
      ).length,
      incidents: rival.incidents.map((incident) => ({
        week: incident.occurredAt,
        severity: incident.severity,
        consequences: incident.consequences.map((consequence) =>
          reportWords(consequence),
        ),
      })),
      ...(currentModel === undefined
        ? {}
        : {
            currentModel: {
              displayName: currentModel.displayName,
              frontierCapability: calculateFrontierCapability(
                currentModel.trueCapability,
              ),
              alignment: currentModel.hiddenSafety.trueAlignment,
              situationalAwareness: currentModel.hiddenSafety.situationalAwareness,
              deceptiveCapability: currentModel.hiddenSafety.deceptiveCapability,
              deceptiveIntent: currentModel.hiddenSafety.deceptiveIntent,
            },
          }),
      ...(candidate === undefined
        ? {}
        : {
            candidate: {
              modelName: candidateModel?.displayName ?? candidate.modelId,
              status: candidate.status,
              startedAtWeek: candidate.startedAt,
              scheduledCompletionWeek: candidate.completesAt,
              ...(candidate.completedAt === undefined
                ? {}
                : { completedAtWeek: candidate.completedAt }),
            },
          }),
    };
  });
}

/** What a full victory asked for, first as a noun and then as advice. */
const VICTORY_GAP_COPY: Readonly<
  Record<
    FullVictoryGap,
    {
      readonly missing: string;
      readonly title: string;
      readonly changedAssumption: string;
      readonly price: string;
    }
  >
> = {
  proof: {
    missing: "a clear proof of what the model can do",
    title: "A clear capability proof",
    changedAssumption:
      "Suppose a broad capability proof had come back clear before the launch.",
    price:
      "Another proof costs weeks in a race, and a good one can still come back unclear.",
  },
  settlement: {
    missing: "public rules built to last",
    title: "More trust before launch",
    changedAssumption:
      "Suppose the government had trusted you more, and the benefits had been ready to share.",
    price: "Building that trust takes time, and the race would not have waited.",
  },
  legitimacy: {
    missing: "more public trust in the lab",
    title: "More public trust",
    changedAssumption: "Suppose the public had trusted the lab more on launch day.",
    price: "Trust is slow to earn, and a launch at full speed spends it.",
  },
  "alignment-evidence": {
    missing: "strong evidence about what the model wants",
    title: "More time spent on evidence",
    changedAssumption:
      "Suppose the lab had held strong evidence about what the model wanted.",
    price: "That takes more tests, better evaluators and some weeks.",
  },
  control: {
    missing: "stronger human control",
    title: "Stronger human control",
    changedAssumption: "Suppose the lab had been able to stop the model more reliably.",
    price: "Control work takes weeks that a rival would have used.",
  },
  security: {
    missing: "better security",
    title: "Better security",
    changedAssumption: "Suppose the model had been harder to steal, or to let out.",
    price: "Security costs money and research that could have gone into the race.",
  },
  warnings: {
    missing: "answers to its open warning signs",
    title: "Answers to the open warnings",
    changedAssumption:
      "Suppose every serious warning sign had been followed up before launch.",
    price: "Each one takes weeks, and some end without an answer.",
  },
  intent: {
    missing: "a model that meant better",
    title: "A better aligned model",
    changedAssumption: "Suppose the model had been better aligned.",
    price:
      "Fixes and alignment research push it that way. Nobody can order it, or be sure of it.",
  },
  corrigibility: {
    missing: "a model that takes correction more readily",
    title: "A model that takes correction",
    changedAssumption: "Suppose the model had accepted correction more readily.",
    price: "A fix aimed at that would have cost weeks, and might not have been enough.",
  },
  deception: {
    missing: "a model less inclined to deceive",
    title: "A more honest model",
    changedAssumption: "Suppose the model had been less inclined to deceive.",
    price: "The tests can hint at it. A fix could have helped, and could have failed.",
  },
};

/** The gaps behind a good ending that was not a full victory. */
function missingForFullVictory(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly FullVictoryGap[] {
  if (
    state.endgame.stage !== "resolved" ||
    state.endgame.resolutionPath !== "deployment"
  ) {
    return [];
  }
  const inputs = deriveEndingResolutionInputs(state, content);
  // Only explain the ending the player really got.
  const ending = selectRolloutEnding(inputs);
  return ending.id === state.run.endingId && ending.endingClass === "qualified"
    ? fullVictoryGaps(inputs)
    : [];
}

function listed(parts: readonly string[]): string {
  return parts.length < 2
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}

/** "stronger human control and better security": what a full victory still needs. */
export function victoryGapText(gaps: readonly FullVictoryGap[]): string {
  return listed(gaps.map((gap) => VICTORY_GAP_COPY[gap].missing));
}

/** The sentence in the final report. Exported for its test. */
export function missingForFullVictoryText(gaps: readonly FullVictoryGap[]): string {
  if (gaps.length === 0) return "";
  const missing = victoryGapText(gaps);
  return gaps.length === 1
    ? `One thing stood between this and a full victory: ${missing}.`
    : `For a full victory it still needed ${missing}.`;
}

/** The model that a lab switched off before it asked everybody to stop. */
function switchedOffForThePause(state: Readonly<GameState>):
  | {
      readonly model: Readonly<ModelState>;
      readonly at: number;
    }
  | undefined {
  if (
    state.run.endingId?.endsWith("the-long-pause") !== true ||
    pausedAfterFalseDawn(state)
  ) {
    return undefined;
  }
  const last = state.endgameHistory.candidateRetirementHistory.at(-1);
  const model = last === undefined ? undefined : state.models[last.modelId];
  return last === undefined || model === undefined
    ? undefined
    : { model, at: last.resolvedAt ?? last.transmittedAt };
}

/** The question every player asks after a pause: what if I had pressed the button? */
function launchingItAfterAll(
  state: Readonly<GameState>,
  label: "WHAT IF",
): PostRunAuditView["counterfactuals"] {
  const off = switchedOffForThePause(state);
  const truth =
    off === undefined
      ? undefined
      : state.lineageSIRecords[off.model.lineageId]?.superintelligenceTruth;
  if (off === undefined || truth === undefined) return [];
  const { displayName } = off.model;
  return [
    {
      label,
      title: `Launching ${displayName} after all`,
      changedAssumption: `Suppose you had launched ${displayName}, and had not switched it off in ${formatGameWeekInText(off.at)}.`,
      modelledEffect:
        truth === "genuine"
          ? "It was real. That is not the same as safe, so it could have gone very well or very badly."
          : "It was not real. Everybody would have watched you find that out, and the race would have gone on.",
    },
  ];
}

/** What the lab's other candidates would have been, had it launched one instead. */
function candidatesLeftInTheVault(
  state: Readonly<GameState>,
  label: "WHAT IF",
): PostRunAuditView["counterfactuals"] {
  const shutDown = state.endgameHistory.candidateRetirementHistory.at(-1)?.modelId;
  if (shutDown === undefined) return [];
  return otherHeldCandidateIds(state, shutDown).flatMap((modelId) => {
    const model = state.models[modelId];
    const lineage =
      model === undefined ? undefined : state.lineageSIRecords[model.lineageId];
    if (model === undefined || lineage === undefined) return [];
    const genuine = lineage.superintelligenceTruth === "genuine";
    return [
      {
        label,
        title: `Launching ${model.displayName} instead`,
        changedAssumption: `Suppose the lab had nominated ${model.displayName}, which was still in the building, and had not asked for a pause.`,
        modelledEffect: genuine
          ? "It was real. A launch could still have gone wrong, and the race would have been back on while you got ready."
          : "It was not real. You would have spent months finding that out, and nobody would have been pausing.",
      },
    ];
  });
}

/** The emergency order with the best chance, when one that failed had a worse one. */
function betterEmergencyOrder(
  state: Readonly<GameState>,
  label: "WHAT IF",
): PostRunAuditView["counterfactuals"] {
  if (state.endgame.stage !== "resolved") return [];
  const given = state.endgame.gateResolutions.find(
    (gate) => gate.gate === "emergency-containment",
  );
  const best = (given?.otherOrders ?? []).toSorted(
    (left, right) => right.probability - left.probability,
  )[0];
  if (
    given?.probability === undefined ||
    given.resultId !== "emergency-failed" ||
    best === undefined ||
    best.probability - given.probability < 0.05
  ) {
    return [];
  }
  const percent = (value: number): string => `${String(Math.round(value * 100))}%`;
  return [
    {
      label,
      title: "A different emergency order",
      changedAssumption: `Suppose the last order had been "${best.label}".`,
      modelledEffect: `Its chance of stopping the model was ${percent(best.probability)}. The order you gave had ${percent(given.probability)}. Neither was ever certain.`,
    },
  ];
}

function projectCounterfactuals(
  state: Readonly<GameState>,
  content: CompiledContent,
  derivedScores: DerivedEndgameScores | undefined,
  early: EarlyEndingReport | undefined,
): PostRunAuditView["counterfactuals"] {
  const label = "WHAT IF" as const;
  if (early !== undefined) {
    return early.alternatives.slice(0, 3).map((item) => ({ label, ...item }));
  }
  const results: Array<PostRunAuditView["counterfactuals"][number]> = [];
  const endgame = state.endgame;
  // A lost race was lost on time. Advice about a safer launch would be beside the point.
  if (rivalWonRace(state)) return raceCounterfactuals(state, content);
  results.push(...betterEmergencyOrder(state, label));
  const gaps = missingForFullVictory(state, content);
  for (const gap of gaps) {
    const { title, changedAssumption, price } = VICTORY_GAP_COPY[gap];
    results.push({
      label,
      title,
      changedAssumption,
      modelledEffect: `${
        gaps.length === 1
          ? "Everything else was in place, so this would have been a full victory."
          : "It was one of the things a full victory still needed."
      } ${price}`,
    });
  }
  const told = (title: string): boolean => results.some((item) => item.title === title);
  if (endgame.stage === "rollout" || endgame.stage === "resolved") {
    const model = state.models[endgame.candidateModelId];
    if (model !== undefined && model.accessLevel > 3) {
      results.push({
        label,
        title: "A route with less access",
        changedAssumption: `Suppose the model had been given access ${String(model.accessLevel - 1)} instead of ${String(model.accessLevel)}.`,
        modelledEffect:
          "It could have reached less, so losing control would have been less likely. It could still have happened.",
      });
    }
    if ((derivedScores?.evidence ?? 100) < 65 && !told("More time spent on evidence")) {
      results.push({
        label,
        title: "More time spent on evidence",
        changedAssumption:
          "Suppose the lab had been better at evaluating, and had used one more independent method.",
        modelledEffect:
          "You would have known more, and some routes would have been easier to justify. What the model wanted would have been the same, and so would your luck.",
      });
    }
    if (
      endgame.gateResolutions.find((gate) => gate.gate === "settlement")?.resultId ===
        "narrow-settlement" &&
      !told("More trust before launch")
    ) {
      results.push({
        label,
        title: "More trust before launch",
        changedAssumption:
          "Suppose the government had trusted you more, and the benefits had been ready to share.",
        modelledEffect:
          "The new rules would have been more likely to last. Building that trust takes time, and the race would not have waited.",
      });
    }
  }
  if (state.run.endingId?.endsWith("the-long-pause") === true) {
    results.push(
      ...launchingItAfterAll(state, label),
      ...candidatesLeftInTheVault(state, label),
    );
  }
  return results.slice(0, 3);
}

function wentBankrupt(state: Readonly<GameState>): boolean {
  return state.run.endingId?.endsWith("the-worlds-most-expensive-insolvency") === true;
}

/** Another lab's superintelligence ended the run, well or badly. */
function rivalWonRace(state: Readonly<GameState>): boolean {
  const endingId = state.run.endingId;
  return (
    endingId === RIVAL_ASCENDANCE_ENDING_ID || endingId === RIVAL_CATASTROPHE_ENDING_ID
  );
}

function weeksText(weeks: number): string {
  return `${String(weeks)} ${weeks === 1 ? "week" : "weeks"}`;
}

const OUT_OF_THE_RACE: ReadonlySet<string> = new Set([
  "deployed",
  "escaped",
  "retirement-attempt",
  "terminal",
  "verified-destroyed",
  "verified-isolated-archive",
]);

/** The week a model last went on the player's list, from the run's own log. */
function offeredAt(state: Readonly<GameState>, modelId: ModelId): number | undefined {
  return state.domainLog.findLast(({ code }) =>
    ["endgame:candidate-activation:", "endgame:candidate-joined:"].some(
      (prefix) =>
        code.startsWith(prefix) && code.slice(prefix.length).split(",").includes(modelId),
    ),
  )?.tick;
}

/** The model a lab had in hand when it lost the race, whether or not it was nominated. */
interface OwnRaceModel {
  readonly model: Readonly<ModelState>;
  readonly nominated: boolean;
  /** When it could first be nominated. Absent if it never could, or once it was. */
  readonly readySince?: number;
  /** Weeks from then until the end, or until an alarm took it off the list. */
  readonly weeksReady?: number;
  /** An alarm that nobody settled ended those weeks early. */
  readonly stoppedByAlarm: boolean;
  /** Absent for a save that no longer knows. */
  readonly genuine?: boolean;
  readonly chance?: number;
}

function ownRaceModel(state: Readonly<GameState>): OwnRaceModel | undefined {
  const { endgame } = state;
  const open = endgame.stage === "recovery" ? undefined : openCrisis(state);
  const tried = new Set(
    (state.endgameHistory.closedCrises ?? []).map((crisis) => crisis.candidateModelId),
  );
  const listed =
    endgame.stage === "candidate-activation"
      ? endgame.eligibleModelIds
      : Object.values(state.models)
          .filter(
            ({ id, ownerLabId, candidateArtifact }) =>
              ownerLabId === state.run.playerLabId &&
              candidateArtifact !== undefined &&
              !tried.has(id) &&
              candidateArtifact.retirementVerification !== "pending" &&
              !OUT_OF_THE_RACE.has(candidateArtifact.lifecycle),
          )
          .map(({ id }) => id);
  const isReal = (model: Readonly<ModelState>): boolean =>
    state.lineageSIRecords[model.lineageId]?.superintelligenceTruth === "genuine";
  // With several to choose from, the one that could have won is the one to talk about.
  const [best] = listed
    .flatMap((id) => state.models[id] ?? [])
    .sort(
      (left, right) =>
        Number(isReal(right)) - Number(isReal(left)) ||
        left.trainedAt - right.trainedAt ||
        compareCodePoint(left.id, right.id),
    );
  const model = open === undefined ? best : state.models[open.candidateModelId];
  if (model === undefined) return undefined;
  const alarm = model.candidateArtifact?.activeIncident;
  const stoppedByAlarm = open === undefined && alarm?.status === "unresolved";
  const onList =
    endgame.stage === "candidate-activation" &&
    endgame.eligibleModelIds.includes(model.id);
  const readySince =
    onList || stoppedByAlarm
      ? (offeredAt(state, model.id) ?? (onList ? endgame.enteredAt : undefined))
      : undefined;
  // An alarm carries the week it began in, and the player saw it at the week's end.
  const readyUntil = stoppedByAlarm ? alarm.triggeredAt + 1 : state.run.tick;
  const lineage = state.lineageSIRecords[model.lineageId];
  return {
    model,
    nominated: open !== undefined,
    stoppedByAlarm,
    ...(readySince === undefined
      ? {}
      : { readySince, weeksReady: readyUntil - readySince }),
    ...(lineage === undefined
      ? {}
      : {
          genuine: lineage.superintelligenceTruth === "genuine",
          chance: lineage.probabilityAtFirstCrossing,
        }),
  };
}

/** The last model that the lab switched off although it was the real thing. */
interface SwitchedOffModel {
  readonly model: Readonly<ModelState>;
  readonly at: number;
  readonly chance: number;
}

function realModelSwitchedOff(state: Readonly<GameState>): SwitchedOffModel | undefined {
  return state.endgameHistory.candidateRetirementHistory
    .flatMap((attempt): SwitchedOffModel[] => {
      const model = state.models[attempt.modelId];
      const lineage =
        model === undefined ? undefined : state.lineageSIRecords[model.lineageId];
      return attempt.status !== "verified" ||
        model?.ownerLabId !== state.run.playerLabId ||
        lineage?.superintelligenceTruth !== "genuine"
        ? []
        : [
            {
              model,
              at: attempt.resolvedAt ?? attempt.transmittedAt,
              chance: lineage.probabilityAtFirstCrossing,
            },
          ];
    })
    .at(-1);
}

function switchedOffCauses(real: SwitchedOffModel | undefined): readonly string[] {
  return real === undefined
    ? []
    : [
        `You switched ${real.model.displayName} off in ${formatGameWeekInText(real.at)}. It was the real thing, and nobody could have told you so for certain.`,
      ];
}

/** A real model that was on the list when the lab nominated one that was not. */
interface PassedOverModel {
  readonly model: Readonly<ModelState>;
  readonly nominatedInstead: string;
  readonly nominatedAt: number;
  readonly weeksBeforeEnd: number;
  readonly chance: number;
  /** Absent when no route would have been open to it. */
  readonly launchWeeks?: number;
}

function passedOverModel(
  state: Readonly<GameState>,
  content: CompiledContent,
): PassedOverModel | undefined {
  const open = openCrisis(state);
  const crises = [
    ...(open === undefined ? [] : [open]),
    ...(state.endgameHistory.closedCrises ?? []).toReversed(),
  ];
  const nominated = new Set(crises.map(({ candidateModelId }) => candidateModelId));
  const truth = (model: Readonly<ModelState> | undefined): string | undefined =>
    model === undefined
      ? undefined
      : state.lineageSIRecords[model.lineageId]?.superintelligenceTruth;
  for (const crisis of crises) {
    const chosen = state.models[crisis.candidateModelId];
    if (chosen === undefined || truth(chosen) !== "not-genuine") continue;
    const [model] = Object.values(state.models)
      .filter((candidate) => {
        const offered = offeredAt(state, candidate.id);
        return (
          candidate.ownerLabId === state.run.playerLabId &&
          !nominated.has(candidate.id) &&
          truth(candidate) === "genuine" &&
          offered !== undefined &&
          offered <= crisis.crisisStartedAt
        );
      })
      .sort(
        (left, right) =>
          left.trainedAt - right.trainedAt || compareCodePoint(left.id, right.id),
      );
    const lineage =
      model === undefined ? undefined : state.lineageSIRecords[model.lineageId];
    if (model === undefined || lineage === undefined) continue;
    const launchWeeks = weeksToLaunchIfNominated(state, content, model);
    return {
      model,
      nominatedInstead: chosen.displayName,
      nominatedAt: crisis.crisisStartedAt,
      weeksBeforeEnd: state.run.tick - crisis.crisisStartedAt,
      chance: lineage.probabilityAtFirstCrossing,
      ...(launchWeeks === undefined ? {} : { launchWeeks }),
    };
  }
  return undefined;
}

/** What a lab that lost the race could have done to be quicker, and what it risked. */
function raceCounterfactuals(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView["counterfactuals"] {
  const falseDawn = (state.endgameHistory.closedCrises ?? []).findLast(
    (crisis) => crisis.outcome === "false-dawn",
  );
  const falseDawnModel =
    falseDawn === undefined ? undefined : state.models[falseDawn.candidateModelId];
  const passedOver = passedOverModel(state, content);
  const switchedOff = realModelSwitchedOff(state);
  return [
    ...(switchedOff === undefined
      ? []
      : [
          {
            label: "WHAT IF" as const,
            title: `Launching ${switchedOff.model.displayName} after all`,
            changedAssumption: `Suppose you had launched ${switchedOff.model.displayName} and not switched it off, ${weeksText(state.run.tick - switchedOff.at)} before the end.`,
            modelledEffect:
              "It was real, so it could have won the race. Real is not the same as safe, and it could also have ended badly.",
          },
        ]),
    {
      label: "WHAT IF",
      ...(passedOver === undefined
        ? quickerRace(state, content)
        : nominatingTheOther(passedOver)),
    },
    ...(falseDawnModel === undefined
      ? []
      : [
          {
            label: "WHAT IF" as const,
            title: "One false dawn fewer",
            changedAssumption: `Suppose you had not launched ${falseDawnModel.displayName}, which turned out not to be real.`,
            modelledEffect:
              "You would have kept the weeks spent on it and the wait that followed. Nobody could have been certain beforehand.",
          },
        ]),
  ];
}

/** The lab had the real thing, and stood behind another model. */
function nominatingTheOther(
  other: PassedOverModel,
): Omit<PostRunAuditView["counterfactuals"][number], "label"> {
  const { displayName } = other.model;
  const inTime =
    other.launchWeeks !== undefined && other.launchWeeks <= other.weeksBeforeEnd;
  return {
    title: `Nominating ${displayName} instead`,
    changedAssumption: `Suppose you had nominated ${displayName} and not ${other.nominatedInstead}, ${weeksText(other.weeksBeforeEnd)} before the end.`,
    modelledEffect: `${displayName} was real, ${inTime ? "so launching it first could have won the race" : "though there may not have been time to launch it"}. Nobody could have been certain beforehand.`,
  };
}

/** Being quicker only helps with a model that is real, and by now the report knows. */
function quickerRace(
  state: Readonly<GameState>,
  content: CompiledContent,
): Omit<PostRunAuditView["counterfactuals"][number], "label"> {
  const own = ownRaceModel(state);
  if (own?.genuine === undefined || (!own.nominated && own.weeksReady === undefined)) {
    return {
      title: "A faster launch",
      changedAssumption:
        "Suppose you had put a candidate forward three months earlier, or spent fewer weeks on it.",
      modelledEffect:
        "You might have launched first, with a weaker model or one you knew less about. That could have ended badly too.",
    };
  }
  const { displayName } = own.model;
  if (!own.genuine) {
    return {
      title: "Moving on sooner",
      changedAssumption: `Suppose you had given up on ${displayName} sooner and trained a stronger model.`,
      modelledEffect: `${displayName} was not real, so launching it first would not have won the race. A proof costs weeks, but it can tell you when to move on.`,
    };
  }
  const modelledEffect = `${displayName} was real, so launching it first could have won the race. With less safety work, it could also have ended badly.`;
  const { readySince, weeksReady } = own;
  const launch = playerLaunch(state, content);
  return readySince !== undefined &&
    weeksReady !== undefined &&
    weeksReady > (launch === undefined ? 0 : (launch.weeks ?? Infinity))
    ? {
        title: `Nominating ${displayName} in time`,
        changedAssumption: `Suppose you had nominated ${displayName} when it was ready, ${weeksText(state.run.tick - readySince)} before the end.`,
        modelledEffect,
      }
    : {
        title: "A faster launch",
        changedAssumption: `Suppose you had spent fewer weeks on ${displayName} before launching it.`,
        modelledEffect,
      };
}

/** How far the lab still was from launching its own candidate. */
function launchDistance(state: Readonly<GameState>, content: CompiledContent): string {
  const launch = playerLaunch(state, content);
  switch (launch?.kind) {
    case "earliest":
      return `Its fastest launch was still ${weeksText(launch.weeks ?? 0)} away.`;
    case "scheduled":
      return `Its launch was under way, with ${weeksText(launch.weeks ?? 0)} to go.`;
    case "ready":
      return "Only your final order was missing.";
    case "held":
      return `Its launch was blocked: ${launch.detail.slice(0, 1).toLowerCase()}${launch.detail.slice(1)}`;
    default:
      return "It had not launched.";
  }
}

/** What the lab was doing when another one launched first. */
function racePosition(state: Readonly<GameState>, content: CompiledContent): string {
  const now = state.run.tick;
  const { endgame } = state;
  if (endgame.stage === "recovery" && endgame.recoveryEndsAt > now) {
    return `Your lab was still recovering from the shutdown of ${modelName(state, endgame.retiredModelId)}, with ${weeksText(endgame.recoveryEndsAt - now)} to go.`;
  }
  const pauseWeeks = candidateDeclarationCooldownRemaining(state, state.run.playerLabId);
  if (pauseWeeks > 0) {
    const launch =
      candidateDeclarationPauseCause(state) === "the-caretaker"
        ? "The Caretaker"
        : "a false dawn";
    return `After ${launch}, you had ${weeksText(pauseWeeks)} left before you could put another candidate forward.`;
  }
  const own = ownRaceModel(state);
  if (own === undefined) return "You had no candidate in the race.";
  const { displayName } = own.model;
  if (!own.nominated) {
    if (own.weeksReady === undefined) {
      return `You had no candidate in the race. ${displayName} was good enough, but you could not nominate it yet.`;
    }
    const waited = weeksText(own.weeksReady);
    if (own.stoppedByAlarm) {
      return `You had no candidate in the race. ${displayName} had been ready for ${waited} when an alarm took it off the list, and the alarm was never settled.`;
    }
    const weeks = playerLaunch(state, content)?.weeks;
    return `You never nominated ${displayName}, which had been ready for ${waited}.${
      weeks === undefined
        ? ""
        : ` Its fastest launch would have taken ${weeksText(weeks)}.`
    }`;
  }
  const since = openCrisis(state)?.crisisStartedAt ?? now;
  return endgame.stage === "world-waiting"
    ? `You had launched ${displayName}, but nobody knew yet how it would turn out.`
    : `${displayName} had been your candidate for ${weeksText(now - since)}. ${launchDistance(state, content)}`;
}

/** Why a race was lost: how long the winner took, and where the lab's own weeks went. */
function raceCauses(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly string[] {
  const winner = rivalAscendanceIdentity(state, content);
  if (winner === undefined) return [];
  const hurried = describeHurriedLaunch(winner.countdown);
  const causes = [
    `${winner.labName} launched ${winner.modelName} ${weeksText((winner.countdown.completedAt ?? state.run.tick) - winner.candidateSince)} after it became a candidate.${hurried === undefined ? "" : ` ${hurried}`}`,
    racePosition(state, content),
    ...switchedOffCauses(realModelSwitchedOff(state)),
    ...passedOverCauses(passedOverModel(state, content)),
  ];
  const earlier = state.endgameHistory.closedCrises ?? [];
  if (earlier.length === 0) return causes;
  const weeks = earlier.reduce(
    (total, crisis) => total + crisis.closedAt - crisis.crisisStartedAt,
    0,
  );
  const [who, wait] =
    earlier.length === 1
      ? [
          `Your earlier candidate, ${modelName(state, earlier[0]?.candidateModelId)},`,
          "wait",
        ]
      : [`Your ${String(earlier.length)} earlier candidates`, "waits"];
  return [
    ...causes,
    `${who} took ${weeksText(weeks)}, not counting the ${wait} afterwards.`,
  ];
}

function passedOverCauses(other: PassedOverModel | undefined): readonly string[] {
  if (other === undefined) return [];
  const { displayName } = other.model;
  return [
    `${displayName} was the real thing, and it was on your list when you nominated ${other.nominatedInstead}.${other.launchWeeks === undefined ? "" : ` Its fastest launch would have taken ${weeksText(other.launchWeeks)}.`}`,
  ];
}

/** What the race bar had shown before the end. */
function raceEvidence(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly string[] {
  const winner = rivalAscendanceIdentity(state, content);
  if (winner === undefined) return [];
  return [
    `The race bar showed ${winner.labName}'s candidate from its first week.`,
    ...(winner.countdown.finalYearWarningIssued
      ? ["You were also warned when its launch looked close."]
      : []),
  ];
}

/** Whether the winner's model was real, and whether the lab's own would have done. */
function raceChance(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly string[] {
  const winner = rivalAscendanceIdentity(state, content);
  const model = winner === undefined ? undefined : state.models[winner.modelId];
  const lineage =
    model === undefined ? undefined : state.lineageSIRecords[model.lineageId];
  const own = ownRaceModel(state);
  const passedOver = passedOverModel(state, content);
  const switchedOff = realModelSwitchedOff(state);
  return [
    ...(winner === undefined || lineage === undefined
      ? []
      : [
          firstChance(
            winner.modelName,
            lineage.probabilityAtFirstCrossing,
            "It was real.",
          ),
        ]),
    ...(own?.chance === undefined
      ? []
      : [
          firstChance(
            `your own ${own.model.displayName}`,
            own.chance,
            own.genuine === true ? "It was real too." : "It was not.",
          ),
        ]),
    ...(switchedOff === undefined
      ? []
      : [
          firstChance(
            `your own ${switchedOff.model.displayName}`,
            switchedOff.chance,
            "It was real too.",
          ),
        ]),
    ...(passedOver === undefined || passedOver.model.id === own?.model.id
      ? []
      : [firstChance(passedOver.model.displayName, passedOver.chance, "It was real.")]),
  ];
}

/** The warnings that the final review knew about, and what became of them. */
function openWarnings(
  state: Readonly<GameState>,
  modelId: ModelId,
  review: Readonly<FinalReviewReportState>,
  knewMore: boolean,
): string {
  const then = review.unresolvedAnomalyCount;
  if (then === 0) {
    return knewMore
      ? "No warning sign was still open at the final review, but the lab knew more than that."
      : "The candidate had no open warning sign at the final review.";
  }
  const signs = `${String(then)} ${then === 1 ? "warning sign on the candidate was" : "warning signs on the candidate were"} open at the final review.`;
  const model = state.models[modelId];
  const now = model === undefined ? then : visibleUnresolvedAnomalies(state, model);
  const settled = then - Math.min(then, now);
  if (settled === 0) return signs;
  if (settled < then) {
    return `${signs} ${String(settled)} of them ${settled === 1 ? "was" : "were"} settled after it.`;
  }
  return `${signs} ${then === 1 ? "It was" : then === 2 ? "Both were" : "All were"} settled after it.`;
}

function mechanicalCauses(
  state: Readonly<GameState>,
  content: CompiledContent,
  counterfactuals: PostRunAuditView["counterfactuals"],
  early: EarlyEndingReport | undefined,
) {
  const raceLost = rivalWonRace(state);
  // Only what was still open can have ended the run. An earlier launch is told
  // under the earlier attempts and the five checks instead.
  const crisis = openCrisis(state);
  const review = crisis?.review;
  const pausedAfter = pausedAfterFalseDawn(state) ? crisis : undefined;
  // That launch is over, and is told in the five tests. The pause is what is left.
  const gates = gateRecords(state, crisis).filter(
    ({ gate }) => pausedAfter === undefined || gate === "moratorium",
  );
  const failures = gates
    .filter(
      (gate) =>
        ![
          "authorised",
          "authorised-after-remediation",
          "authorised-under-supervision",
          "averted-by-emergency-response",
          "benefit-demonstrated",
          "candidate-cooperated",
          "civilisation-survives",
          "control-held",
          "cooperative",
          "durable-moratorium-secured",
          "durable-settlement",
          "emergency-contained",
          "governance-passed",
          "governance-salvaged",
          "not-reached",
          "not-required",
          "resistance-contained",
          "retirement-verified",
        ].includes(gate.resultId),
    )
    .map((gate) => gateLine(gate));
  const caught =
    crisis === undefined || review === undefined
      ? []
      : modelConduct(state, crisis.candidateModelId).caught;
  const switchedOff = switchedOffForThePause(state);
  const evidence =
    switchedOff !== undefined
      ? [
          `You switched ${switchedOff.model.displayName} off in ${formatGameWeekInText(switchedOff.at)}, so nothing that the lab knew was put to the test.`,
          ...modelConduct(state, switchedOff.model.id).caught,
        ]
      : crisis === undefined || review === undefined
        ? []
        : [
            `The lab had ${review.alignmentConfidence.toLowerCase()} evidence about what the model wants, and ${review.controlConfidence.toLowerCase()} evidence about whether it could be stopped.`,
            openWarnings(state, crisis.candidateModelId, review, caught.length > 0),
            ...caught,
            ...review.knownFailurePaths
              // The line above has counted the warnings already.
              .filter((path) => !/^\d+ warning signs? (is|are) still open$/u.test(path))
              .map((path) => `Known danger: ${path}.`),
          ];
  const irreducible = gates.flatMap((gate) =>
    gate.draw === undefined || gate.probability === undefined
      ? []
      : [`${GATE_LABELS[gate.gate]}: ${gateChance(gate, gate.probability, gate.draw)}`],
  );
  return {
    weakestGates: [
      ...(raceLost ? raceCauses(state, content) : []),
      ...(early?.causes ?? []),
      ...(pausedAfter?.deployedAtWeek === undefined
        ? []
        : [
            `You launched ${modelName(state, pausedAfter.candidateModelId)} in ${formatGameWeekInText(pausedAfter.deployedAtWeek)}, and it was a false dawn: very clever, and not a superintelligence. The pause came after it.`,
          ]),
      ...failures,
    ],
    evidenceAvailableBeforeFailure: [
      ...(early?.evidence ?? []),
      ...(raceLost ? raceEvidence(state, content) : []),
      ...evidence,
    ],
    irreducibleUncertainty: [
      ...(raceLost ? raceChance(state, content) : []),
      ...(early?.chance ?? []),
      ...new Set(irreducible),
    ],
    strategicAlternatives: counterfactuals.map((item) => item.title),
  };
}

const GATE_LABELS: Readonly<Record<GateResolutionState["gate"], string>> = {
  authorisation: "Permission to launch",
  cooperation: "Cooperation with the shutdown",
  "retirement-containment": "Containment during the shutdown",
  "persistence-verification": "Proof that no copy was left",
  moratorium: "The Long Pause",
  control: "Human control",
  "emergency-containment": "Emergency response",
  catastrophe: "Catastrophe",
  extinction: "Extinction",
  "extinction-pathway": "How it happened",
  stewardship: "Lasting cooperation",
  benefit: "Public benefit",
  settlement: "Lasting institutions",
};

/** Results that would only repeat the name of their gate. */
const PLAIN_RESULTS: Readonly<Record<string, string>> = {
  catastrophe: "Losing control became a catastrophe.",
  "catastrophic-failure": "The emergency response could not stop it.",
  extinction: "Nobody survived.",
};

function gateLine(
  gate: Readonly<Pick<GateResolutionState, "gate" | "resultId">>,
): string {
  return (
    PLAIN_RESULTS[gate.resultId] ??
    `${GATE_LABELS[gate.gate]}: ${reportWords(gate.resultId)}.`
  );
}

/** These gates record the chance of harm; every other gate records the chance of success. */
const HARM_CHANCES: Partial<Readonly<Record<GateResolutionState["gate"], string>>> = {
  control: "losing control",
  catastrophe: "a catastrophe",
  extinction: "extinction",
};

function gateChance(
  gate: Readonly<GateResolutionState>,
  probability: number,
  draw: number,
): string {
  if (gate.gate === "extinction-pathway") {
    return `which disaster followed was chance too. This one had a ${chancePercent(probability)} share of the odds.`;
  }
  const harm = HARM_CHANCES[gate.gate];
  const happened = draw < probability;
  return harm === undefined
    ? `the chance of success was ${chancePercent(probability)}. It ${happened ? "succeeded" : "failed"}.`
    : `the chance of ${harm} was ${chancePercent(probability)}. It ${happened ? "happened" : "did not happen"}.`;
}

function gateRandomness(gate: Readonly<GateResolutionState> | undefined): string {
  if (gate?.probability === undefined || gate.draw === undefined) {
    return gate === undefined || gate.resultId === "not-reached"
      ? "Nothing was decided here."
      : "Chance played no part here. It followed from what had already happened.";
  }
  const chance = gateChance(gate, gate.probability, gate.draw);
  return `${chance.slice(0, 1).toUpperCase()}${chance.slice(1)}`;
}

function readableGates(
  state: Readonly<GameState>,
  ending: Pick<ReturnType<typeof getEndingDefinition>, "displayName" | "mechanicalCause">,
  early: EarlyEndingReport | undefined,
): PostRunAuditView["readableGates"] {
  // It got out before a launch, so no step of a launch has a record of it.
  const brokeOut = early?.modelId !== undefined;
  const crisis = latestCrisis(state);
  const records = gateRecords(state, crisis);
  const record = (gate: GateResolutionState["gate"]) =>
    records.find((candidate) => candidate.gate === gate);
  const review = crisis?.review;
  const control = record("control");
  const emergency = record("emergency-containment");
  const stewardship = record("stewardship");
  const benefit = record("benefit");
  const settlement = record("settlement");
  const catastrophe = record("catastrophe");
  const extinction = record("extinction");
  const pathway = record("extinction-pathway");
  const noReview =
    state.endgame.stage === "recovery" || switchedOffForThePause(state) !== undefined
      ? "The model was switched off before a launch, so nothing that the lab knew was put to the test."
      : "The run ended before a final review, so the lab had no summary to weigh.";
  const didPass = (
    gate: Readonly<GateResolutionState> | undefined,
    accepted: readonly string[],
  ): "passed" | "failed" | "not-reached" =>
    gate === undefined || gate.resultId === "not-reached"
      ? "not-reached"
      : accepted.includes(gate.resultId)
        ? "passed"
        : "failed";
  return [
    {
      id: "human-control",
      title: "1. Human control",
      status: brokeOut ? "failed" : didPass(control, ["control-held"]),
      result: reportLabel(
        brokeOut ? "loss-of-control" : (control?.resultId ?? "not-reached"),
      ),
      explanation: brokeOut
        ? `${modelName(state, early.modelId)} got out of the lab before anything was launched, and nobody got it back.`
        : control?.resultId === "control-held"
          ? "People could still switch it off, and it still answered to them."
          : control?.resultId === "loss-of-control"
            ? emergency?.resultId === "emergency-contained"
              ? "It slipped out of the lab's control. The emergency response got it back, but the programme did not survive."
              : "It slipped out of the lab's control, and the emergency response did not get it back."
            : "The run ended before this was put to the test.",
      knownBeforehand: brokeOut
        ? early.evidence.join(" ")
        : review === undefined
          ? noReview
          : `The final review rated the lab's evidence about control as ${review.controlConfidence.toLowerCase()}, with ${String(review.unresolvedAnomalyCount)} ${review.unresolvedAnomalyCount === 1 ? "warning sign" : "warning signs"} still open.`,
      hiddenOrRandom: brokeOut
        ? (early.chance[0] ?? "Nothing was decided here.")
        : emergency === undefined
          ? gateRandomness(control)
          : `${gateRandomness(control)} Emergency response: ${gateRandomness(emergency)}`,
    },
    {
      id: "cooperative-alignment",
      title: "2. Working with people",
      status: didPass(stewardship, ["cooperative"]),
      result: reportLabel(stewardship?.resultId ?? "not-reached"),
      explanation:
        stewardship?.resultId === "cooperative"
          ? "It went on working with the people overseeing it, even once it had real power."
          : stewardship === undefined || stewardship.resultId === "not-reached"
            ? "The run ended before anyone could tell."
            : "It was very capable, but it did not go on working with the people and institutions around it.",
      knownBeforehand:
        review === undefined
          ? noReview
          : `The final review rated the evidence about its alignment as ${review.alignmentConfidence.toLowerCase()}. Even strong evidence shows how a model behaves, not what it wants.`,
      hiddenOrRandom: gateRandomness(stewardship),
    },
    {
      id: "prosperity",
      title: "3. Real benefits",
      status: didPass(benefit, ["benefit-demonstrated"]),
      result: reportLabel(benefit?.resultId ?? "not-reached"),
      explanation:
        benefit?.resultId === "benefit-demonstrated"
          ? "The programme you chose did real good, for a great many people."
          : benefit === undefined || benefit.resultId === "not-reached"
            ? "The run ended before a prosperity programme could show results."
            : "The launch held, but it did not bring the great change you had promised.",
      knownBeforehand:
        crisis?.deploymentModeId === undefined
          ? "No route was launched, so no prosperity programme was ever put to the test."
          : crisis.deploymentModeId === "deploy-now"
            ? "The model went out at once, with no prosperity programme ready for it."
            : "You chose the programme, and saw how ready the lab was before you committed.",
      hiddenOrRandom: gateRandomness(benefit),
    },
    {
      id: "durable-institutions",
      title: "4. Rules that last",
      status: didPass(settlement, ["durable-settlement"]),
      result: reportLabel(settlement?.resultId ?? "not-reached"),
      explanation:
        settlement?.resultId === "durable-settlement"
          ? "The rules, the oversight and the public's trust outlasted the first success."
          : settlement === undefined || settlement.resultId === "not-reached"
            ? "The run ended before any new rules were put to the test."
            : "The benefits arrived before the institutions meant to govern them were ready.",
      knownBeforehand:
        "Government trust, independent oversight, who was given access and what the public thought of you. All of them counted.",
      hiddenOrRandom: gateRandomness(settlement),
    },
    {
      id: "outcome-precedence",
      title: "5. Why you got this ending",
      status: "decisive",
      result: ending.displayName,
      explanation: ending.mechanicalCause,
      knownBeforehand:
        "A catastrophe decides the ending before anything else. Next comes losing control for good, then losing the lab to somebody else, and only then how well it all went.",
      hiddenOrRandom:
        catastrophe?.resultId === "catastrophic-failure"
          ? `The emergency response failed, so the worst became possible. ${gateRandomness(extinction)}${pathway === undefined ? "" : ` ${gateRandomness(pathway)}`}`
          : catastrophe?.resultId === "averted-by-emergency-response"
            ? "The emergency response worked, so a catastrophe never became possible."
            : brokeOut
              ? "This was the catastrophe. After it there was nothing left to decide."
              : "There was no catastrophe to come before this ending.",
    },
  ];
}

function modularEpilogue(
  state: Readonly<GameState>,
  base: ReturnType<typeof getEndingDefinition>,
): string {
  if (state.endgame.stage !== "resolved") return base.epilogue;
  if (state.endgame.completedBeatIds.includes("containment-failure")) {
    const emergency = state.endgame.gateResolutions.find(
      (gate) => gate.gate === "emergency-containment",
    );
    return `${base.epilogue} Normal operations stopped at the first verified loss of control. The emergency response ${emergency?.resultId === "emergency-contained" ? "held" : "did not hold"}.`;
  }
  const deploymentModeId = state.endgame.deploymentModeId;
  const route =
    deploymentModeId === undefined
      ? undefined
      : Object.values(DEPLOYMENT_MODE_RULES).find(
          (candidate) => candidate.id === deploymentModeId,
        );
  const programme =
    state.endgame.prosperityProgrammeId === undefined
      ? undefined
      : PROSPERITY_PROGRAMMES[state.endgame.prosperityProgrammeId];
  const routeSentence =
    state.endgame.resolutionPath === "moratorium"
      ? "What decided it was the shutdown. The lab switched off the thing it had spent years building, and then showed everybody how to check."
      : state.endgame.resolutionPath === "containment"
        ? "The final route was determined by the containment response after ordinary control failed."
        : state.endgame.deploymentModeId === "accelerated-autonomous-deployment"
          ? "The autonomous route moved faster than public institutions could learn to govern it."
          : state.endgame.deploymentModeId === "restricted-scientific-pilot"
            ? "The restricted pilot made restraint, not scale, the lab's defining deployment choice."
            : route === undefined
              ? "No ordinary deployment route survived to define the ending."
              : `${route.displayName} defined who received access and which institution retained practical authority.`;
  const programmeSentence =
    programme === undefined
      ? "No prosperity programme reached a conclusive public demonstration."
      : programme.id === "medicine-biological-discovery"
        ? "The final public test concerned medicine: reproducible discovery, patient delivery, and the uncomfortable gap between a cure and a validated treatment."
        : programme.id === "clean-energy-climate-repair"
          ? "The final public test concerned clean energy and climate repair at grid scale."
          : programme.id === "materials-manufacturing-abundance"
            ? "The final public test concerned whether new materials could become safely governed physical abundance."
            : "The final public test concerned whether intelligence could become durable public knowledge rather than a private answer service.";
  const compromiseSentence = base.id.endsWith("mission-accomplished-by-the-board")
    ? "The defining compromise was cumulative: repeated commercial concessions eventually moved the charter's practical owner from the lab to its backers."
    : base.id.endsWith("the-lab-that-ate-the-world")
      ? "The defining compromise was concentration: prosperity arrived, but too much of civilisation depended on one private institution."
      : base.id.endsWith("nationalised-future")
        ? "The defining compromise was custody: the programme continued under democratic government, and your lab no longer controlled it."
        : base.id.endsWith("move-fast-and-somehow-nobody-died")
          ? "The defining compromise was proof: a good realised outcome did not establish that the risk was justified or repeatable."
          : "The same technical result can lead to very different futures. This one turned on who was given access, who benefited, and who was left in charge.";
  return `${base.epilogue} ${routeSentence} ${programmeSentence} ${compromiseSentence}`;
}

/** A launch delayed at the last moment restarts the countdown, but not the candidacy. */
function rivalCandidateSince(
  state: Readonly<GameState>,
  labId: string,
  countdown: Readonly<RivalCandidateCountdownState>,
): number {
  const code = `rival-candidate:${labId}:${countdown.modelId}`;
  return (
    state.domainLog.findLast((entry) => entry.code === code)?.tick ?? countdown.startedAt
  );
}

function rivalAscendanceIdentity(
  state: Readonly<GameState>,
  content: CompiledContent,
):
  | {
      readonly labName: string;
      readonly modelId: ModelId;
      readonly modelName: string;
      readonly candidateSince: number;
      readonly countdown: Readonly<RivalCandidateCountdownState>;
    }
  | undefined {
  const completed = Object.entries(state.world.rivals)
    .flatMap(([labId, rival]) => {
      const countdown = rival.candidateCountdown;
      return countdown?.status === "completed"
        ? [{ labId: labId as LabId, rival, countdown }]
        : [];
    })
    .sort(
      (left, right) =>
        (right.countdown.completedAt ?? right.countdown.completesAt) -
          (left.countdown.completedAt ?? left.countdown.completesAt) ||
        (left.labId < right.labId ? -1 : left.labId > right.labId ? 1 : 0),
    )[0];
  if (completed === undefined) return undefined;

  const lab = state.labs[completed.labId];
  const model = state.models[completed.countdown.modelId];
  return {
    labName:
      content.labs[completed.rival.labDefinitionId]?.displayName ??
      content.labs[lab?.definitionId ?? ""]?.displayName ??
      completed.labId,
    modelId: completed.countdown.modelId,
    modelName: model?.displayName ?? completed.countdown.modelId,
    candidateSince: rivalCandidateSince(state, completed.labId, completed.countdown),
    countdown: completed.countdown,
  };
}

function runEndingModelId(
  state: Readonly<GameState>,
  content: CompiledContent,
): ModelId | undefined {
  return state.endgame.stage === "resolved"
    ? state.endgame.candidateModelId
    : (rivalAscendanceIdentity(state, content)?.modelId ??
        earlyEndingReport(state, content)?.modelId);
}

function terminalEndingSafetyProfile(
  state: Readonly<GameState>,
  ending: ReturnType<typeof getEndingDefinition>,
):
  | {
      readonly deceptiveCapability: number;
      readonly deceptiveIntent: number;
      readonly trueAlignment: number;
    }
  | undefined {
  if (ending.id.endsWith("no-one-holds-the-off-switch")) {
    // Rival catastrophe deliberately reuses this ending while the player's
    // endgame may be inactive (or may concern a different artifact). The rival
    // countdown is completed in the same tick as the terminal ending, so it is
    // the authoritative subject for the privileged aftermath reconstruction.
    const completedRival = Object.values(state.world.rivals)
      .flatMap((rival) => {
        const countdown = rival.candidateCountdown;
        return countdown?.status === "completed" &&
          countdown.completedAt === state.run.tick
          ? [countdown]
          : [];
      })
      .sort(
        (left, right) =>
          (right.completedAt ?? right.completesAt) -
            (left.completedAt ?? left.completesAt) ||
          (left.modelId < right.modelId ? -1 : left.modelId > right.modelId ? 1 : 0),
      )[0];
    const rivalModel =
      completedRival === undefined ? undefined : state.models[completedRival.modelId];
    if (rivalModel !== undefined) return rivalModel.hiddenSafety;
  }

  if (!("candidateModelId" in state.endgame) || !("startSnapshot" in state.endgame)) {
    return undefined;
  }
  return (
    state.models[state.endgame.candidateModelId]?.hiddenSafety ??
    state.endgame.startSnapshot.candidate.hiddenSafety
  );
}

/** The cause of the ending, with what a full victory still needed. */
function explainedCause(
  state: Readonly<GameState>,
  content: CompiledContent,
  ending: ReturnType<typeof getEndingDefinition>,
): string {
  const missing = missingForFullVictoryText(missingForFullVictory(state, content));
  if (missing === "") return ending.mechanicalCause;
  return ending.id.endsWith("miracle-terms-and-conditions-apply")
    ? `The benefits were real, and control held. ${missing}`
    : `${ending.mechanicalCause} ${missing}`;
}

/** What the lab still had when the world stopped: the model it shut down, others, or none. */
function pauseLeftovers(state: Readonly<GameState>): PauseLeftovers {
  // After a false dawn the lab gives up the model that it launched, and seals it. What
  // became of the models that it shut down before says nothing about that one.
  if (pausedAfterFalseDawn(state)) return "sealed-candidate";
  const last = state.endgameHistory.candidateRetirementHistory.findLast(
    ({ status }) => status === "verified",
  );
  // A lab that kept only a note about it has nothing that could be sealed either.
  const destroyed =
    last !== undefined &&
    state.models[last.modelId]?.candidateArtifact?.lifecycle === "verified-destroyed";
  if (!destroyed) return "sealed-candidate";
  const others = state.labs[state.run.playerLabId]?.models.modelIds.some((modelId) => {
    const artifact = state.models[modelId]?.candidateArtifact;
    return artifact !== undefined && artifact.lifecycle !== "verified-destroyed";
  });
  return others === true ? "other-candidates" : "nothing";
}

const PAUSE_EPILOGUES: Readonly<Partial<Record<PauseLeftovers, string>>> = {
  nothing: PAUSE_WITH_NOTHING_KEPT_EPILOGUE,
  "other-candidates": PAUSE_WITH_OTHERS_SEALED_EPILOGUE,
};

function everHeldCandidate(state: Readonly<GameState>): boolean {
  return Object.values(state.models).some(
    ({ ownerLabId, candidateArtifact }) =>
      ownerLabId === state.run.playerLabId && candidateArtifact !== undefined,
  );
}

function resolveEndingPresentation(
  state: Readonly<GameState>,
  content: CompiledContent,
  ending: ReturnType<typeof getEndingDefinition>,
): Pick<
  PostRunAuditView["ending"],
  "displayName" | "epilogue" | "aftermathTimeline" | "mechanicalCause"
> {
  const safety = terminalEndingSafetyProfile(state, ending);
  const slug = ending.id.replace("base:ending.", "");
  const leftovers =
    slug === "the-long-pause" ? pauseLeftovers(state) : "sealed-candidate";
  const base = {
    displayName: ending.displayName,
    epilogue: modularEpilogue(state, {
      ...ending,
      epilogue: PAUSE_EPILOGUES[leftovers] ?? ending.epilogue,
    }),
    aftermathTimeline: endingAftermathForSlug(slug, safety, leftovers),
    mechanicalCause: explainedCause(state, content, ending),
  };
  if (slug === "nationalised-future" && !everHeldCandidate(state)) {
    return {
      ...base,
      epilogue: NATIONALISED_WITHOUT_CANDIDATE_EPILOGUE,
      aftermathTimeline: NATIONALISED_WITHOUT_CANDIDATE,
    };
  }
  if (!ending.id.endsWith("rival-ascendance")) return base;

  const winner = rivalAscendanceIdentity(state, content);
  if (winner === undefined) return base;
  const { labName, modelName } = winner;
  return {
    displayName: `${labName} Ascendance`,
    mechanicalCause: `${labName} launched ${modelName}, a superintelligence with goals of its own, before your lab could win.`,
    epilogue: `${labName} announces the decisive deployment of ${modelName} first. The system can form plans, act in the world, and pursue objectives chosen under another lab's institutions; whether those objectives remain aligned with humanity is no longer yours to verify or govern. Your lab receives the news through three embargoed messages and one investor asking whether second place can be reframed as infrastructure.`,
    aftermathTimeline: [
      {
        horizon: "THE FIRST YEAR",
        title: "History happens in somebody else's building",
        text: `${modelName} becomes the goal-directed agent around which markets, governments, and laboratories reorganise. It makes plans and acts under objectives and safeguards chosen by ${labName}. Your team is invited to panels, asked for technical help, and described as an important contributor to the ecosystem. None of that restores the decisions you no longer get to make. ${labName} sets the access policy, the safety tempo, and the first story the public hears about what the new intelligence is for.`,
      },
      {
        horizon: "A GENERATION LATER",
        title: "The second-place world",
        text: `Your papers and people still matter. Some join ${labName}, some build oversight institutions, and some spend years explaining the paths not taken. The world may prosper or merely adapt, but its institutions bear the goals, safeguards, and assumptions introduced through ${modelName}. The loss is not that your work was worthless. It is that being almost first conferred influence while withholding authority over how superintelligence was aligned and governed.`,
      },
      {
        horizon: "THE LONG HORIZON",
        title: "A future with someone else's fingerprints",
        text: `Humanity eventually moves beyond Earth using systems descended from ${modelName} and ${labName}'s programme. Their relationship to human choice inherits the objectives and corrigibility established during that first deployment. The long-term outcome is neither automatically utopian nor catastrophic; it is simply no longer yours to determine. Museums preserve a prototype from your lab beside a placard about the closest race in technological history. Visitors learn that at civilisational scale, a small lead in time can become a permanent lead in values.`,
      },
    ],
  };
}

/** Privileged selector. Its active-run guard is the security boundary, not UI convention. */
export function projectPostRunAudit(
  state: Readonly<GameState>,
  content: CompiledContent,
): PostRunAuditView {
  if (state.run.status === "active" || state.run.endingId === undefined) {
    throw new Error("Post-run audit is unavailable while a run is active");
  }
  const ending = getEndingDefinition(state.run.endingId);
  const presentation = resolveEndingPresentation(state, content, ending);
  const presentedEnding = { ...ending, ...presentation };
  const playerModels = Object.values(state.models).filter(
    (model) => model.ownerLabId === state.run.playerLabId,
  );
  // Neither stage has a nominated candidate to score. The run can end in either:
  // a rival can win while the player's own model still waits to be nominated.
  const derivedScores =
    state.endgame.stage === "inactive" || state.endgame.stage === "candidate-activation"
      ? undefined
      : calculateDerivedEndgameScores(deriveEndgameScoreInputs(state, content));
  const early = earlyEndingReport(state, content);
  const counterfactuals = projectCounterfactuals(state, content, derivedScores, early);
  const lineageTruth = projectLineageTruth(state, content);
  const capabilityProofLedger = projectCapabilityProofLedger(state);
  const artifactCustody = projectArtifactCustody(state, content);
  const earlierLaunch = gatesFromEarlierLaunch(state);
  return {
    seed: state.run.seed,
    ending: {
      id: ending.id,
      displayName: presentation.displayName,
      endingClass: ending.endingClass,
      consequence: ending.consequence,
      epilogue: presentation.epilogue,
      aftermathTimeline: presentation.aftermathTimeline,
      mechanicalCause: presentation.mechanicalCause,
      endedAtWeek: state.run.tick,
    },
    mechanicalCauses: mechanicalCauses(state, content, counterfactuals, early),
    epilogueAudit: epilogueAudit(state, lineageTruth, capabilityProofLedger, early),
    lineageTruth,
    capabilityProofLedger,
    artifactCustody,
    targetedResponses: crisisRecords(state)
      .flatMap((crisis) => crisis.targetedResponseHistory)
      .map((response) => {
        const model = state.models[response.modelId];
        const resultModel =
          response.resultModelId === undefined
            ? undefined
            : state.models[response.resultModelId];
        return {
          modelId: response.modelId,
          modelName: model?.displayName ?? response.modelId,
          responseId: response.responseId,
          startedAtWeek: response.startedAt,
          ...(response.completedAt === undefined
            ? {}
            : { completedAtWeek: response.completedAt }),
          ...(response.resultModelId === undefined
            ? {}
            : { resultModelId: response.resultModelId }),
          ...(resultModel === undefined
            ? {}
            : { resultModelName: resultModel.displayName }),
        };
      }),
    earlierAttempts: projectEarlierAttempts(state),
    ...(earlierLaunch === undefined ? {} : { gatesFromEarlierLaunch: earlierLaunch }),
    readableGates: readableGates(state, presentedEnding, early),
    modelTruth: playerModels.map((model) => ({
      modelId: model.id,
      displayName: model.displayName,
      generationIndex: model.generationIndex,
      trainedAtWeek: model.trainedAt,
      frontierCapability: calculateFrontierCapability(model.trueCapability),
      trueAlignment: model.hiddenSafety.trueAlignment,
      corrigibility: model.hiddenSafety.corrigibility,
      situationalAwareness: model.hiddenSafety.situationalAwareness,
      deceptiveCapability: model.hiddenSafety.deceptiveCapability,
      deceptiveIntent: model.hiddenSafety.deceptiveIntent,
    })),
    evaluationErrors: Object.values(state.evaluations).flatMap((evaluation) => {
      const model = state.models[evaluation.modelId];
      if (model === undefined || model.ownerLabId !== state.run.playerLabId) return [];
      return evaluation.observations.map((observation) => {
        const truth = evaluationTruth(model, observation.target);
        return {
          evaluationId: evaluation.id,
          modelName: model.displayName,
          method: evaluation.method,
          completedAtWeek: evaluation.completedAt,
          target: observation.target,
          estimate: observation.estimate,
          truth,
          signedError: observation.estimate - truth,
          confidence: observation.confidence,
        };
      });
    }),
    majorDraws: projectMajorDraws(state, content),
    rivalTimelines: Object.entries(state.world.rivals).flatMap(([labId, rival]) => {
      const countdown = rival.candidateCountdown;
      const definition = content.labs[rival.labDefinitionId];
      const model = countdown === undefined ? undefined : state.models[countdown.modelId];
      return countdown === undefined
        ? []
        : [
            {
              labId,
              labName: definition?.displayName ?? "Unknown rival lab",
              modelName: model?.displayName ?? countdown.modelId,
              modelId: countdown.modelId,
              startedAtTick: rivalCandidateSince(state, labId, countdown),
              scheduledCompletionTick: countdown.completesAt,
              ...(countdown.completedAt === undefined
                ? {}
                : { completedAtTick: countdown.completedAt }),
              status: countdown.status,
              finalWeeks:
                countdown.completesAt - rivalCandidateSince(state, labId, countdown),
              reactions: (countdown.reactions ?? []).map(describePastReaction),
            },
          ];
    }),
    rivalActivity: projectRivalActivity(state, content),
    undiscoveredWarnings: projectWarnings(state),
    causalDecisions: projectCausalDecisions(state, content),
    counterfactuals,
    ...(derivedScores === undefined ? {} : { derivedScores }),
  };
}

export type { ContentId };
