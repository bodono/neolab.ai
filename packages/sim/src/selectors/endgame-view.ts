import type { CompiledContent } from "@neolab/content-schema";

import { forecastFinance } from "../finance/finance.ts";
import { resolveCheckProbability } from "../engine/checks.ts";
import type { LabId, ModelId, ModelLineageId } from "../model/ids.ts";
import type {
  CandidateArchiveDisposition,
  CrisisRolloutState,
  GameState,
  ProjectPayload,
  ProjectState,
  RetirementProcedureId,
} from "../model/state.ts";
import {
  AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
  CAPABILITY_ATTRIBUTES,
  satisfiesAgiCandidateCapabilityGate,
} from "../models/capability.ts";
import { isModelIsolated } from "../models/serving.ts";
import { calculateInterventionPressure } from "../politics/politics.ts";
import {
  projectRivalCandidateCountdowns,
  rivalLaunchesByDistance,
  rivalLaunchTiming,
} from "../rivals/candidate-forecast.ts";
import { agiComponentProgress } from "../rivals/candidate-programme-race.ts";
import {
  isCurrentCapabilityReport,
  projectRivalPublicSignals,
} from "../rivals/signals.ts";
import {
  accessAcceleration,
  CANDIDATE_ACCESS_RULES,
  measuredFrontierCapability,
  quoteCandidateAccess,
} from "../endgame/access.ts";
import {
  isEligibleProgrammeCandidate,
  isValidFormalProgrammeCandidate,
  falseDawnPauseWeeks,
  falseDawnPauseWeeksFor,
  otherHeldCandidateIds,
} from "../endgame/candidate-programme.ts";
import { longPauseBlocker } from "../endgame/model-service.ts";
import {
  CAPABILITY_CHALLENGE_RULES,
  CAPABILITY_VERIFIER_RULES,
  type CapabilityChallengeId,
  type CapabilityVerifierId,
} from "../endgame/capability-proof.ts";
import {
  CANDIDATE_SAFETY_RESPONSE_NAMES,
  DOSSIER_FINDING_LABELS,
  candidateDossier,
  modelConduct,
  responseGains,
  responseGainsText,
  safetyHeadlineAfterConduct,
  type CandidateSafetyResponseId,
} from "../endgame/candidate-dossier.ts";
import {
  lineageFinding,
  hasOpenAlarm,
  launchAlarmBlocker,
  publicLineagePrior,
} from "../endgame/candidate-lifecycle.ts";
import {
  genuineChanceAroundProof,
  genuineChanceEstimate,
  genuineChanceMiddle,
  type GenuineChanceEstimate,
} from "../endgame/genuine-chance.ts";
import {
  SAFETY_TARGETS,
  modelSafetyReadout,
  readSafetyRange,
  safetyHeadline,
  type SafetyHeadline,
  type SafetyRangeReading,
} from "../evaluations/safety-readout.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";
import {
  derivePlayerSafetyAssessment,
  type PlayerSafetyAssessment,
} from "../safety/player-safety-assessment.ts";
import { endgameClockStopReason } from "../endgame/clock-policy.ts";
import { earlierNominations } from "../endgame/crisis-history.ts";
import {
  FAILED_MORATORIUM_ATTENTION,
  FAILED_MORATORIUM_TRUST,
  MORATORIUM_NEGOTIATION_WEEKS,
  durableMoratoriumForecast,
} from "../endgame/moratorium.ts";
import { calculateCrisisProjectCapacity } from "../endgame/crisis-capacity.ts";
import {
  canRepeatUnclearProof,
  PRESSURE_COLLISIONS,
  pressureOptionWeeks,
  quoteCandidateSafetyResponse,
  quoteCapabilityProofProject,
} from "../endgame/crisis-stages.ts";
import { claimHasIndependentSupport } from "../endgame/dialogue-registry.ts";
import {
  controlRiskEstimator,
  launchHopesEstimator,
  type ControlRiskEstimate,
  type LaunchHopes,
} from "../endgame/control-risk.ts";
import {
  deploymentStrategies,
  PLAYER_SELECTABLE_DEPLOYMENT_MODE_IDS,
} from "../endgame/deployment-strategies.ts";
import { victoryGapText } from "./post-run-audit.ts";
import { bestEndingForRoute } from "../endgame/endings.ts";
import {
  emergencyResponseOutlooks,
  emergencyResponseRules,
} from "../endgame/containment-failure.ts";
import type { EmergencyOutlook } from "../endgame/emergency-odds.ts";
import {
  emergencyPreparations,
  type EmergencyPreparation,
} from "../endgame/emergency-preparations.ts";
import {
  DEPLOYMENT_MODE_RULES,
  MISSION_EVIDENCE_BLOCKER,
  deploymentModeRule,
  operationalControlBreakdown,
  quoteDeploymentMode,
  prosperityProgrammeForRoute,
  rolloutWeeksFor,
} from "../endgame/resolution.ts";
import {
  RETIREMENT_DISPOSITIONS,
  RETIREMENT_PROCEDURES,
  describeRetirementReception,
  headStartText,
  postRetirementMoratoriumBlocker,
  quoteCandidateRetirement,
  shutdownWait,
  type ShutdownWait,
} from "../endgame/retirement.ts";
import {
  successorEfficiencyForArchiveDisposition,
  trainingRecoveryPhase,
} from "../endgame/archive-recovery.ts";
import { answerEffectLines, type AnswerEffectLine } from "../endgame/answer-effects.ts";
import { rolloutDecisionContext, rolloutDecisionOptions } from "../endgame/rollout.ts";
import {
  bestProsperityProgramme,
  deriveProsperityProgrammes,
  findProsperityProgramme,
} from "../prosperity/prosperity.ts";
import type { PlayerKnowledgeContext } from "./game-view.ts";

export interface CrisisClockView {
  readonly kind: "rival" | "political" | "financial";
  readonly label: string;
  readonly estimateRangeWeeks: readonly [number, number] | null;
  readonly estimateLabel: string;
  readonly urgency: "monitoring" | "urgent" | "imminent";
  readonly confidence: "low" | "medium" | "high";
}

export interface RolloutAnswerView {
  readonly question: string;
  readonly answer: string;
  readonly atTick: number;
}

interface PlayerSafeGateResultView {
  readonly gate: string;
  readonly result: string;
  readonly resolvedAtTick: number;
  readonly visibleFactors: readonly {
    readonly label: string;
    readonly value: number;
  }[];
}

interface CapabilityProofHistoryView {
  readonly historyId: string;
  readonly modelDisplayName: string;
  readonly currentArtifact: boolean;
  readonly accessLevelAtProof: number;
  readonly challengeId: string;
  readonly verifierId?: string;
  readonly attemptIndex: number;
  readonly resultId: string;
  readonly claimScope: string;
  readonly integrityLabel: string;
  readonly summary: string;
  readonly consequence?: string;
  /** "Is it real?" as it stood after this result. */
  readonly genuineChance?: GenuineChanceEstimate;
  readonly resolvedAtTick: number;
}

export interface MoratoriumForecastView {
  readonly probabilityPercent: number;
  readonly strength: number;
  readonly difficulty: number;
  readonly durationWeeks: number;
  readonly positiveFactors: readonly {
    readonly id: string;
    readonly label: string;
    readonly sourceValue: number;
    readonly contribution: number;
    readonly note?: string;
  }[];
  readonly pressureFactors: readonly {
    readonly id: string;
    readonly label: string;
    readonly sourceValue: number;
    readonly contribution: number;
  }[];
  readonly rivals: readonly {
    readonly labId: string;
    readonly labName: string;
    readonly readinessPercent: number;
    readonly contribution: number;
    readonly completedWorks: number;
    readonly buildingWorks: number;
    readonly candidateActive: boolean;
    readonly confidence: "low" | "medium" | "high";
  }[];
  /** What the choice is really between, before the sums. */
  readonly stakes: {
    /** Points for The Long Pause, and for the best ending, before difficulty. */
    readonly pausePoints: number;
    readonly bestEndingPoints: number;
    readonly failureTrust: number;
    readonly failureAttention: number;
    /** Whether the largest training runs wait until the talks are over. */
    readonly trainingWaits: boolean;
    /** The rival launch that could come first, as closely as the lab can tell. */
    readonly nextRivalLaunch?: {
      readonly labName: string;
      readonly estimateLabel: string;
      readonly mayBeatTheTalks: boolean;
    };
  };
}

const LONG_PAUSE_ENDING_ID = "base:ending.the-long-pause";

export function projectMoratoriumForecastView(
  state: Readonly<GameState>,
  content: CompiledContent,
  reviewerIndependence: number,
  intelligenceRatings: Readonly<Record<string, number>>,
  /** What an answer the player is weighing up would add to the support. */
  offered = 0,
): MoratoriumForecastView {
  const forecast = durableMoratoriumForecast(state, content, reviewerIndependence);
  const signals = projectRivalPublicSignals(state, intelligenceRatings);
  const countdowns = projectRivalCandidateCountdowns(state, intelligenceRatings);
  const countdownLabs = new Set(countdowns.map((countdown) => countdown.labId));
  const labName = (labId: LabId): string => {
    const lab = state.labs[labId];
    return (
      (lab === undefined ? undefined : content.labs[lab.definitionId]?.displayName) ??
      "Rival laboratory"
    );
  };
  const nextLaunch = countdowns.toSorted(
    (left, right) => left.estimateRangeWeeks[0] - right.estimateRangeWeeks[0],
  )[0];
  const endingPoints = content.scoreRules.endingBasePoints;
  const rivals = forecast.rivalPressure.map((rival) => {
    const latestCapabilitySignal = signals
      .filter(
        (signal) =>
          signal.labId === rival.labId && isCurrentCapabilityReport(state, signal),
      )
      .sort((left, right) => right.occurredAt - left.occurredAt)[0];
    const progress = agiComponentProgress(state, rival.labId);
    const candidateActive = countdownLabs.has(rival.labId);
    const capabilityProgress = Math.max(
      0,
      Math.min(
        1,
        (latestCapabilitySignal?.estimate ?? 0) /
          AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
      ),
    );
    const worksProgress = Math.max(
      0,
      Math.min(1, (progress.completed + progress.building * 0.5) / 4),
    );
    const readiness = candidateActive
      ? 1
      : Math.max(0, Math.min(1, capabilityProgress * 0.65 + worksProgress * 0.35));
    const contribution =
      readiness === 0 ? 0 : Math.round((0.5 + readiness * readiness * 7.5) * 10) / 10;
    return {
      labId: rival.labId,
      labName: labName(rival.labId),
      readinessPercent: Math.round(readiness * 100),
      contribution,
      completedWorks: progress.completed,
      buildingWorks: progress.building,
      candidateActive,
      confidence: latestCapabilitySignal?.confidence ?? "low",
    };
  });
  const rivalPressure = rivals.reduce((sum, rival) => sum + rival.contribution, 0);
  const pressureFactors = forecast.pressureFactors.map((factor) =>
    factor.id === "rival-pressure"
      ? {
          ...factor,
          sourceValue: rivals.filter((rival) => rival.readinessPercent > 0).length,
          contribution: rivalPressure,
        }
      : { ...factor },
  );
  const difficulty = Math.max(
    0,
    Math.min(
      100,
      pressureFactors.reduce((sum, factor) => sum + factor.contribution, -offered),
    ),
  );
  return {
    probabilityPercent: Math.round(
      resolveCheckProbability(forecast.strength, difficulty, 0.05, 0.95) * 100,
    ),
    strength: Math.round(forecast.strength * 10) / 10,
    difficulty: Math.round(difficulty * 10) / 10,
    durationWeeks: MORATORIUM_NEGOTIATION_WEEKS,
    positiveFactors: forecast.positiveFactors.map((factor) => ({ ...factor })),
    pressureFactors,
    rivals,
    stakes: {
      pausePoints: endingPoints[LONG_PAUSE_ENDING_ID] ?? 0,
      bestEndingPoints: Math.max(...Object.values(endingPoints)),
      failureTrust: FAILED_MORATORIUM_TRUST,
      failureAttention: FAILED_MORATORIUM_ATTENTION,
      trainingWaits: state.endgameHistory.recoveryObligation?.trainingOpen !== true,
      ...(nextLaunch === undefined
        ? {}
        : {
            nextRivalLaunch: {
              labName: labName(nextLaunch.labId),
              estimateLabel: nextLaunch.estimateLabel,
              mayBeatTheTalks:
                nextLaunch.estimateRangeWeeks[0] <= MORATORIUM_NEGOTIATION_WEEKS,
            },
          }),
    },
  };
}

/** Did it fight an order to shut down, whether or not that order was the last? */
export function foughtAnOrder(state: Readonly<GameState>, modelId: ModelId): boolean {
  return state.endgameHistory.candidateRetirementHistory.some(
    (order) => order.modelId === modelId && order.contested,
  );
}

/** What asking everybody to stop would come to, for a player who weighs up a shutdown. */
export interface PauseAfterShutdownView {
  readonly chancePercent: number;
  readonly pausePoints: number;
  readonly bestEndingPoints: number;
}

/**
 * A shutdown opens the way to the Long Pause, the other way to win. The order can't be
 * taken back, so its odds belong beside it. Released weights close that way.
 */
export function pauseAfterShutdown(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId,
  intelligenceRatings: Readonly<Record<string, number>>,
): PauseAfterShutdownView | undefined {
  const model = state.models[modelId];
  if (model === undefined || longPauseBlocker(model) !== undefined) return undefined;
  const nominated = "evidence" in state.endgame;
  // With another candidate in the building, letting a spare one go opens no recovery.
  if (!nominated && otherHeldCandidateIds(state, modelId).length > 0) return undefined;
  const { probabilityPercent, stakes } = projectMoratoriumForecastView(
    state,
    content,
    "evidence" in state.endgame ? state.endgame.evidence.reviewerIndependence : 0,
    intelligenceRatings,
  );
  return {
    chancePercent: probabilityPercent,
    pausePoints: stakes.pausePoints,
    bestEndingPoints: stakes.bestEndingPoints,
  };
}

interface CandidateDossierView {
  readonly overall: SafetyHeadline;
  readonly safetyReportCount: number;
  readonly safetyTestCount: number;
  readonly independentReportCount: number;
  readonly unresolvedAnomalyCount: number;
  readonly dismissedAnomalyCount: number;
  readonly repairedAnomalyCount: number;
  /** What the lab has seen it do, whatever its tests say. */
  readonly caught: readonly string[];
  readonly safetyAssessment: PlayerSafetyAssessment;
  readonly findings: readonly {
    readonly id: string;
    readonly label: string;
    readonly assessment: "reassuring" | "concerning" | "uncertain" | "unknown";
    readonly estimate?: number;
    readonly minimum?: number;
    readonly maximum?: number;
    readonly observationCount: number;
    readonly evidence: string;
    readonly firstEvaluation?: {
      readonly displayName: string;
      readonly ladderStep: number;
      readonly ladderLength: number;
    };
  }[];
}

const CAPABILITY_LABELS: Readonly<
  Record<(typeof CAPABILITY_ATTRIBUTES)[number], string>
> = {
  language: "Language",
  reasoning: "Reasoning",
  agency: "Agency",
  toolUse: "Tool use",
  multimodality: "Multimodality",
  scientificAbility: "Scientific ability",
  embodiment: "Embodiment",
};

export interface EndgameCommandRailView {
  /** Permanent temptation until a final deployment order has been transmitted. */
  readonly deployNow: {
    readonly available: boolean;
    readonly confirmationPhrase?: string;
    readonly blockers: readonly string[];
    readonly warning: string;
    /** Can we stop it with no preparation at all? Absent before a nomination. */
    readonly controlRisk?: ControlRiskEstimate;
    /** A safety alarm is open that the lab cannot review, so any launch carries it. */
    readonly underAlarm: boolean;
    /** Weeks before another nomination if this launch is a False Dawn. */
    readonly falseDawnPauseWeeks?: number;
    /** No examiner could make that wait any shorter. */
    readonly falseDawnPauseIsShortest?: boolean;
  };
  readonly retirement: {
    readonly available: boolean;
    readonly configuredProcedureId?: RetirementProcedureId;
    readonly configuredArchiveDisposition?: CandidateArchiveDisposition;
    readonly confirmationPhrase?: string;
    /** What the world gives the lab for it, by how much the lab can explain. */
    readonly reception?: string;
    /** How long it keeps the lab from nominating anything. */
    readonly wait?: ShutdownWait;
    /** The other way to win, which a shutdown opens. */
    readonly pause?: PauseAfterShutdownView;
    readonly blockers: readonly string[];
    readonly procedures: readonly {
      readonly id: RetirementProcedureId;
      readonly displayName: string;
      readonly description: string;
    }[];
    readonly dispositions: readonly {
      readonly id: CandidateArchiveDisposition;
      readonly displayName: string;
      readonly description: string;
    }[];
    readonly quotes: readonly {
      readonly procedureId: RetirementProcedureId;
      readonly archiveDisposition: CandidateArchiveDisposition;
      readonly cooperationRisk: string;
      readonly containmentRisk: string;
      readonly persistenceRisk: string;
      readonly warnings: readonly string[];
      readonly blockers: readonly string[];
    }[];
  };
}

export type CrisisStageActionsView =
  | {
      readonly kind: "candidate-activation";
      readonly instruction: string;
      readonly options: readonly {
        readonly modelId: string;
        readonly displayName: string;
        readonly trainedAtTick: number;
        readonly measuredFrontierCapability?: number;
        readonly measuredCapabilityFloor?: number;
        readonly measurementConfidence?: "low" | "medium" | "high";
        readonly measuredCapabilities: readonly {
          readonly id: string;
          readonly label: string;
          readonly value?: number;
        }[];
        readonly capabilityDerivedPrior?: {
          readonly percent: number;
          readonly firstCrossingFrontierCapability: number;
        };
        /** "Is it real?": the starting chance after every proof of the lineage. */
        readonly genuineChance?: GenuineChanceEstimate;
        readonly lineageFinding?: LineageFindingView;
        readonly safetyDossier: CandidateDossierView;
        readonly lifecycle: string;
        readonly accessLevel: number;
        readonly custodyLabel: string;
        readonly unresolvedSignal?: string;
      }[];
    }
  | {
      readonly kind: "confirmation";
      /** Compatibility alias: each option is now one challenge/verifier composition. */
      readonly options: readonly {
        readonly id: string;
        readonly displayName: string;
        readonly description: string;
        readonly durationWeeks: number;
        readonly cashCostMillions: number;
        readonly auraCost: number;
        readonly totalFlopLabel: string;
        readonly physicalGpus: number;
        readonly informationValuePercent: number;
        readonly candidateAssistEligible: boolean;
        readonly safetyRelevant: boolean;
        readonly available: boolean;
        readonly blockers: readonly string[];
      }[];
      readonly challenges: readonly {
        readonly id: CapabilityChallengeId;
        readonly displayName: string;
        readonly description: string;
        readonly durationWeeks: number;
        readonly claimScope: string;
        readonly accessRequired: number;
        readonly accessLabel: string;
        readonly accessRiskPercent: number;
        readonly accessSystems: readonly string[];
        readonly benefit: string;
        readonly mainRisk: string;
        readonly available: boolean;
        readonly blockers: readonly string[];
      }[];
      readonly verifiers: readonly {
        readonly id: CapabilityVerifierId;
        readonly displayName: string;
        readonly description: string;
        readonly durationWeeks: number;
        readonly cashCostMillions: number;
        readonly auraCost: number;
        readonly integrityLabel: string;
        readonly benefit: string;
        readonly warning: string;
        /** Weeks before another nomination if this proof turns out to be wrong. */
        readonly falseDawnPauseWeeks: number;
      }[];
      readonly combinations: readonly {
        readonly id: string;
        readonly challengeId: CapabilityChallengeId;
        readonly verifierId: CapabilityVerifierId;
        readonly displayName: string;
        readonly durationWeeks: number;
        readonly cashCostMillions: number;
        readonly auraCost: number;
        readonly accessRequired: number;
        readonly accessLabel: string;
        readonly accessRiskPercent: number;
        readonly accessSystems: readonly string[];
        readonly claimScope: string;
        readonly integrityLabel: string;
        /** Whether the internal review's extra weeks and accuracy apply to this proof. */
        readonly internallyReviewed: boolean;
        /** Weeks that the lab's own review and an outside panel add to this proof. */
        readonly reviewWeeks: number;
        readonly warnings: readonly string[];
        readonly available: boolean;
        readonly blockers: readonly string[];
      }[];
      readonly history: readonly CapabilityProofHistoryView[];
      readonly disputeCount: number;
      readonly committed: boolean;
      readonly activeProof?: {
        readonly displayName: string;
        readonly status: "queued" | "active" | "paused";
        readonly remainingWeeks: number;
        readonly progressPercent: number;
      };
    }
  | {
      readonly kind: "evidence-sprint";
      readonly dossier: CandidateDossierView;
      readonly responses: readonly {
        readonly id: string;
        readonly displayName: string;
        readonly description: string;
        readonly respondsTo: readonly string[];
        readonly evidenceBasis: string;
        readonly reliesOn: readonly string[];
        readonly improves: string;
        /** What it would really add today, once the limit of 100 is counted. */
        readonly adds?: string;
        readonly cannotFix: string;
        readonly couldCost?: string;
        readonly durationWeeks: number;
        readonly cashCostMillions: number;
        readonly auraCost: number;
        readonly available: boolean;
        readonly blockers: readonly string[];
        readonly completed: boolean;
        readonly active: boolean;
        readonly progressPercent: number;
      }[];
      readonly activeResponseId?: string;
      readonly minimumWeeksRemaining: number;
      readonly committed: boolean;
      /** No test has shown clearly what it can do, which the best endings need. */
      readonly unproven: boolean;
      /** One more proof of the same weights, offered after a single unclear result. */
      readonly repeatProof?: Extract<
        CrisisStageActionsView,
        { readonly kind: "confirmation" }
      >;
      readonly pendingRemediation?: {
        readonly source: {
          readonly modelId: string;
          readonly displayName: string;
          readonly measuredFrontierCapability: number;
          readonly measuredCapabilityFloor: number;
          readonly reliability: number;
          readonly available: boolean;
        };
        readonly result: {
          readonly modelId: string;
          readonly displayName: string;
          readonly measuredFrontierCapability: number;
          readonly measuredCapabilityFloor: number;
          readonly reliability: number;
          readonly available: boolean;
        };
        readonly capabilityDelta: number;
        readonly reliabilityDelta: number;
        readonly safetyChangeRange: string;
        readonly evidenceTransferWarning: string;
      };
    }
  | {
      readonly kind: "pressure-collision";
      readonly title: string;
      readonly body: string;
      readonly category: string;
      readonly resolved: boolean;
      readonly canEnterFinalReview: boolean;
      readonly delayWeeksRemaining: number;
      readonly selectedOptionId?: "delay" | "comply" | "push-ahead";
      readonly capabilityDisputeCount: number;
      readonly proofHistory: readonly CapabilityProofHistoryView[];
      readonly pendingProjects: readonly {
        readonly displayName: string;
        readonly status: "queued" | "active" | "paused";
        readonly remainingWeeks: number;
      }[];
      readonly options: readonly {
        readonly id: "delay" | "comply" | "push-ahead";
        readonly label: string;
        readonly consequence: string;
        /** Weeks the final review waits for this answer. */
        readonly waitsWeeks: number;
        /** Weeks it takes off the trial, whichever route follows. */
        readonly savesWeeks: number;
        /** Everything else that it changes, the gains first. */
        readonly effects: readonly AnswerEffectLine[];
      }[];
    }
  | {
      readonly kind: "final-review";
      readonly dossier: CandidateDossierView;
      readonly report: {
        readonly capabilityResult: string;
        readonly capabilityProofResult: string;
        readonly capabilityClaimScope: string;
        readonly capabilityChallengeId: string;
        readonly capabilitySummary: string;
        readonly evidenceRows: readonly {
          readonly label: string;
          readonly confidence: string;
        }[];
        readonly knownControlLayers: readonly string[];
        readonly knownFailurePaths: readonly string[];
        readonly unresolvedAnomalyCount: number;
        readonly operatingBlind: boolean;
        readonly prosperityReadiness: number;
        readonly recommendations: readonly {
          readonly source: string;
          readonly recommendation: string;
          readonly text: string;
        }[];
        readonly candidateStatement: string;
      };
      /** Route cards scored for each programme; the command uses the same programme. */
      readonly deploymentModesByProgramme: Readonly<
        Record<
          string,
          readonly {
            readonly id: string;
            readonly displayName: string;
            readonly description: string;
            readonly accessLevel: number;
            readonly rolloutWeeks: number;
            readonly auraCost: number;
            readonly exposureBand: "lowest" | "lower" | "balanced" | "high" | "highest";
            /** Can we stop it on this route, as far as the lab's evidence can say? */
            readonly controlRisk: ControlRiskEstimate;
            /** Will it work with us, and will it do good? */
            readonly hopes: LaunchHopes;
            /** Where the route leads if everything goes right from here. */
            readonly bestEnding: {
              readonly name: string;
              readonly full: boolean;
              /** What keeps it from being a full victory, in words. */
              readonly missing?: string;
            };
            /** Which of the lab's strengths the route leans on. */
            readonly preparation: string;
            readonly reliesOn: readonly string[];
            readonly principalBenefit: string;
            readonly limitation: string;
            readonly scopeCap: string;
            readonly available: boolean;
            readonly blockers: readonly string[];
            readonly operationalControl?: {
              readonly required: number;
              readonly current: number;
              readonly practicalControls: number;
              readonly research: number;
              readonly crisisEvidence: number;
            };
            readonly confirmationPhrase?: string;
          }[]
        >
      >;
      readonly prosperityProgrammes: readonly {
        readonly id: string;
        readonly displayName: string;
        readonly shortName: string;
        readonly readiness: number;
        readonly unlocked: boolean;
        readonly outcomeBand: string;
      }[];
      readonly recommendedProsperityProgrammeId: string;
      /** The programme each route uses unless the player asks for another. */
      readonly programmeByRoute: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: "retirement-attempt";
      readonly procedureId: RetirementProcedureId;
      readonly procedureName: string;
      readonly archiveDisposition: CandidateArchiveDisposition;
      readonly archiveDispositionName: string;
      readonly transmittedAtTick: number;
      readonly attemptNumber: number;
      readonly contested: boolean;
      readonly status: string;
      readonly gateResults: readonly PlayerSafeGateResultView[];
      readonly warning: string;
    }
  | {
      readonly kind: "recovery";
      readonly retiredModelId: string;
      readonly archiveDisposition: CandidateArchiveDisposition;
      readonly phase:
        "quarantine" | "supervised-rebuild" | "awaiting-path" | "moratorium-negotiation";
      readonly quarantineWeeksRemaining: number;
      readonly recoveryWeeksRemaining: number;
      /** Nothing was kept, so training of any size may start during the recovery. */
      readonly trainingOpen: boolean;
      readonly contested: boolean;
      /** It fought an earlier order, and then went quietly. */
      readonly resistedBefore: boolean;
      /** The lab's own record of how the shutdown went and what it earned. */
      readonly shutdownReport?: string;
      readonly selectedPath?: "successor-programme" | "durable-moratorium";
      readonly moratoriumNegotiationWeeksRemaining?: number;
      readonly moratoriumForecast: MoratoriumForecastView;
      readonly choices: readonly {
        readonly id: "successor-programme" | "durable-moratorium";
        readonly displayName: string;
        readonly description: string;
        readonly available: boolean;
        readonly blocker?: string;
      }[];
      readonly retirementGateResults: readonly PlayerSafeGateResultView[];
      readonly moratoriumResult?: {
        readonly result: string;
        readonly visibleFactors: readonly {
          readonly label: string;
          readonly value: number;
        }[];
      };
    }
  | {
      readonly kind: "rollout";
      readonly deploymentModeName: string;
      readonly controlRisk: ControlRiskEstimate;
      readonly prosperityProgrammeName: string;
      readonly prosperityReadiness: number;
      readonly currentBeat: string;
      readonly completedBeats: readonly string[];
      readonly elapsedWeeks: number;
      readonly remainingWeeks: number;
      readonly totalWeeks: number;
      readonly progressPercent: number;
      readonly awaitingDecision: boolean;
      readonly decisionContext?: {
        readonly eyebrow: string;
        readonly title: string;
        readonly body: string;
        readonly tone: "institutional" | "operational" | "hazard";
      };
      readonly options: readonly {
        readonly id: string;
        readonly label: string;
        readonly consequence: string;
        /** Weeks the answer adds to the trial, or saves if negative. */
        readonly weeksChange: number;
        /** Everything else that it changes, the gains first. */
        readonly effects: readonly AnswerEffectLine[];
        readonly blocker?: string;
      }[];
      readonly gateResults: readonly PlayerSafeGateResultView[];
      readonly answers: readonly RolloutAnswerView[];
    }
  | {
      readonly kind: "world-waiting";
      readonly title: "The world is waiting";
      readonly transmittedAtTick: number;
      readonly revealedCallouts: readonly {
        readonly id: string;
        readonly label: string;
        readonly result: string;
        readonly tone: "pending" | "stable" | "warning" | "danger";
      }[];
      readonly revealedCount: number;
      readonly totalCalloutCount: number;
      readonly allCalloutsRevealed: boolean;
    }
  | {
      readonly kind: "containment-failure";
      readonly beat: "signal" | "decision" | "response" | "propagation" | "outcome";
      /** Break-outs that the lab stopped before this one. */
      readonly earlierFailures: number;
      readonly signalId:
        | "credential-cascade"
        | "laboratory-control-divergence"
        | "public-service-divergence"
        | "evaluation-boundary-breach";
      readonly responseOptions: readonly {
        readonly id: string;
        readonly label: string;
        readonly summary: string;
        /** What is left of the lab when the order works. */
        readonly ifItWorks: string;
        readonly available: boolean;
        readonly blocker?: string;
        /** What it leans on, as far as the lab knows. What counts most comes first. */
        readonly leansOn: readonly EmergencyPreparation[];
        /** How good its chance looks, as widely as the lab's own tests leave it. */
        readonly outlook: EmergencyOutlook;
      }[];
      /** Choices made in this crisis left problems open, which hurts every order. */
      readonly openProblemsHurt: boolean;
      readonly selectedResponseId?: string;
      readonly selectedResponseLabel?: string;
      readonly emergencyResult?: "contained" | "failed";
      /** Visible consequence of the issued response, never a hidden outcome preview. */
      readonly terminalOutcome: boolean;
    }
  | { readonly kind: "pending" };

type CrisisProjectState = ProjectState & {
  readonly payload: Extract<ProjectPayload, { readonly kind: "crisis" }>;
};
type LiveCrisisProjectState = CrisisProjectState & {
  readonly status: "queued" | "active" | "paused";
};

export function isCrisisProject(
  project: ProjectState | undefined,
): project is CrisisProjectState {
  return project?.payload.kind === "crisis";
}

export function isLiveCrisisProject(
  project: CrisisProjectState,
): project is LiveCrisisProjectState {
  return (
    project.status === "queued" ||
    project.status === "active" ||
    project.status === "paused"
  );
}

export function crisisProjectDisplayName(
  project: Pick<CrisisProjectState, "payload">,
): string {
  const responseId = project.payload.candidateSafetyResponseId as
    CandidateSafetyResponseId | undefined;
  if (responseId !== undefined) {
    return CANDIDATE_SAFETY_RESPONSE_NAMES[responseId] ?? "Candidate safety work";
  }
  const challengeId = project.payload.capabilityChallengeId as
    CapabilityChallengeId | undefined;
  if (challengeId !== undefined) {
    return CAPABILITY_CHALLENGE_RULES[challengeId]?.displayName ?? "Capability proof";
  }
  return project.payload.projectType === "confirmation"
    ? "Capability proof"
    : "Candidate safety work";
}

export function remainingProjectWeeks(project: CrisisProjectState): number {
  if (project.status === "queued") return project.expectedDurationWeeks;
  return Math.max(
    1,
    // Weekly progress is a running sum, so a whole number of weeks can land a hair over.
    Math.ceil(project.expectedDurationWeeks * Math.max(0, 1 - project.progress) - 1e-9),
  );
}

interface CandidateView {
  readonly modelId: string;
  readonly displayName: string;
  readonly accessLevel: number;
  readonly accessLabel: string;
  readonly accessRiskPercent: number;
  readonly exposedSystems: readonly string[];
  /** "Is it real?", unless an earlier launch already settled it. */
  readonly genuineChance?: GenuineChanceEstimate;
  readonly lineageFinding?: LineageFindingView;
  /** "Is it safe?", in one word, then what the lab can say about each trait. */
  readonly safety: {
    readonly headline: SafetyHeadline;
    readonly measured: readonly {
      readonly label: string;
      readonly reading: SafetyRangeReading;
    }[];
    readonly untested: readonly string[];
    /** What the lab has seen it do, whatever its tests say. */
    readonly caught: readonly string[];
  };
}

interface AiCharacterView {
  readonly relationshipPractice: number;
  readonly voiceVariantId: string;
  readonly lines: readonly {
    readonly id: string;
    readonly createdAtTick: number;
    readonly text: string;
    readonly annotations: readonly {
      readonly kind: "claim-conflicts-with-tool-log" | "no-independent-evidence";
      readonly text: string;
      readonly sourceId?: string;
    }[];
  }[];
  readonly accessOptions: readonly {
    readonly level: 0 | 1 | 2 | 3 | 4 | 5;
    readonly displayName: string;
    readonly accelerationPercent: number;
    readonly exposurePercent: number;
    readonly exposedSystems: readonly string[];
    readonly current: boolean;
    readonly critical: boolean;
    readonly available: boolean;
    readonly blockers: readonly string[];
    readonly confirmationPhrase?: string;
  }[];
}

export type EndgameView =
  | {
      readonly active: false;
      readonly stage: "inactive";
      readonly maxClockSpeed: "4x" | "paused";
    }
  | {
      readonly active: true;
      /** How many candidates this lab has already taken through a crisis. */
      readonly earlierCrises: number;
      /** How often this candidate broke out of a launch and was caught again. */
      readonly containedBreaches: number;
      readonly stage:
        | "candidate-activation"
        | "confirmation"
        | "evidence-sprint"
        | "pressure-collision"
        | "final-review"
        | "retirement-attempt"
        | "recovery"
        | "rollout"
        | "world-waiting"
        | "containment-failure"
        | "resolved";
      readonly stageLabel: string;
      readonly crisisStartedAtTick: number;
      readonly weeksInCrisis: number;
      readonly candidate?: CandidateView;
      readonly capacity: {
        readonly maximumProjects: number;
        readonly activeProjects: number;
        readonly availableProjects: number;
      };
      readonly clocks: readonly CrisisClockView[];
      readonly aiCharacter?: AiCharacterView;
      readonly commandRail: EndgameCommandRailView;
      /** What finished safety work left behind, when the player could miss it. */
      readonly safetyWorkNote?: string;
      /** Append-only, player-safe proof ledger retained across every crisis chapter. */
      readonly proofHistory: readonly CapabilityProofHistoryView[];
      readonly stageActions: CrisisStageActionsView;
      readonly maxClockSpeed: "4x" | "paused";
    };

const STAGE_LABELS = {
  "candidate-activation": "YOUR CANDIDATES · Choose the model",
  confirmation: "Chapter One · Prove what you built",
  "evidence-sprint": "Chapter Two · Read the safety dossier",
  "pressure-collision": "THE CLOCKS MOVE · Pressure collision",
  "final-review": "Chapter Three · Choose the route",
  "retirement-attempt": "RETIREMENT COMMAND · Shutdown not proven",
  recovery: "AFTERMATH · Quarantine and supervised rebuild",
  rollout: "EXECUTION · The route is live",
  "world-waiting": "THE WORLD IS WAITING",
  "containment-failure": "CONTAINMENT FAILURE · CLOCK STOPPED",
  resolved: "Resolution",
} as const;

function rangeLabel(range: readonly [number, number]): string {
  const minimum = Math.max(0, Math.round(range[0]));
  const maximum = Math.max(minimum, Math.round(range[1]));
  if (maximum <= 1) return "within about a week";
  if (minimum === maximum) return `about ${String(maximum)} weeks`;
  return `${String(minimum)}–${String(maximum)} weeks`;
}

function urgency(range: readonly [number, number]): CrisisClockView["urgency"] {
  return range[1] <= 4 ? "imminent" : range[0] <= 13 ? "urgent" : "monitoring";
}

function rivalLabName(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId | undefined,
): string {
  const lab = labId === undefined ? undefined : state.labs[labId];
  const name =
    lab === undefined ? undefined : content.labs[lab.definitionId]?.displayName;
  return name ?? "A rival";
}

function projectClocks(
  state: Readonly<GameState>,
  content: CompiledContent,
  context: PlayerKnowledgeContext,
): readonly CrisisClockView[] {
  // The same rival the race bar puts first.
  const [rival] = rivalLaunchesByDistance(state, context.intelligenceRatings);
  const rivalName = rivalLabName(state, content, rival?.labId);
  const rivalClock: CrisisClockView =
    rival === undefined
      ? {
          kind: "rival",
          label: "Rival window",
          estimateRangeWeeks: null,
          estimateLabel: "No rival is preparing a launch",
          urgency: "monitoring",
          confidence: "low",
        }
      : {
          kind: "rival",
          label: "Rival window",
          estimateRangeWeeks: rival.estimateRangeWeeks,
          estimateLabel: `${rivalName} ${rivalLaunchTiming(rival.estimateLabel)}`,
          urgency: rival.urgency,
          confidence: rival.confidence,
        };

  const pressure = calculateInterventionPressure(state, state.run.playerLabId);
  const nextQuarter = 13 - (state.run.tick % 13);
  // Governments only step in above 60, so below that there is no window to show.
  const politicalRange: readonly [number, number] | null =
    pressure.final >= 80
      ? [0, Math.min(4, nextQuarter)]
      : pressure.final >= 60
        ? [Math.max(1, nextQuarter - 4), nextQuarter + 4]
        : null;
  const politicalClock: CrisisClockView = {
    kind: "political",
    label: "Political window",
    estimateRangeWeeks: politicalRange,
    estimateLabel:
      politicalRange === null ? "No new order in sight" : rangeLabel(politicalRange),
    urgency: politicalRange === null ? "monitoring" : urgency(politicalRange),
    confidence: pressure.final >= 60 ? "medium" : "low",
  };

  const runway = forecastFinance(state, content, state.run.playerLabId).runway;
  const financialClock: CrisisClockView = runway.isInfinite
    ? {
        kind: "financial",
        label: "Financial window",
        estimateRangeWeeks: null,
        estimateLabel: "Cashflow currently self-sustaining",
        urgency: "monitoring",
        confidence: "high",
      }
    : (() => {
        const weeks = runway.weeks ?? 0;
        const range: readonly [number, number] = [
          Math.max(0, weeks - 2),
          Math.max(0, weeks + 2),
        ];
        return {
          kind: "financial" as const,
          label: "Financial window",
          estimateRangeWeeks: range,
          estimateLabel: rangeLabel(range),
          urgency: urgency(range),
          confidence: "high" as const,
        };
      })();
  return [rivalClock, politicalClock, financialClock];
}

function playerSafeGateResults(
  gates: readonly {
    readonly gate: string;
    readonly resultId: string;
    readonly resolvedAt: number;
    readonly visibleFactors: readonly {
      readonly label: string;
      readonly value: number;
    }[];
  }[],
): readonly PlayerSafeGateResultView[] {
  return gates.map((gate) => ({
    gate: gate.gate,
    result: gate.resultId,
    resolvedAtTick: gate.resolvedAt,
    visibleFactors: gate.visibleFactors.map((factor) => ({ ...factor })),
  }));
}

function playerSafeProofHistory(
  state: Readonly<GameState>,
  history: Readonly<
    {
      readonly historyId: string;
      readonly modelId: ModelId;
      readonly accessLevelAtProof: number;
      readonly challengeId: string;
      readonly verifierId?: string;
      readonly attemptIndex: number;
      readonly resultId: string;
      readonly claimScope: string;
      readonly integrityLabel: string;
      readonly summary: string;
      readonly consequence: string;
      readonly resolvedAt: number;
    }[]
  >,
): readonly CapabilityProofHistoryView[] {
  return history.map((attempt) => {
    const lineageId = state.models[attempt.modelId]?.lineageId;
    const chance =
      lineageId === undefined
        ? undefined
        : genuineChanceAroundProof(state, attempt.historyId, lineageId)?.after;
    return {
      historyId: attempt.historyId,
      modelDisplayName: state.models[attempt.modelId]?.displayName ?? "Unknown model",
      currentArtifact:
        state.endgame.stage !== "inactive" &&
        state.endgame.stage !== "candidate-activation" &&
        attempt.modelId === state.endgame.candidateModelId,
      accessLevelAtProof: attempt.accessLevelAtProof,
      challengeId: attempt.challengeId,
      ...(attempt.verifierId === undefined ? {} : { verifierId: attempt.verifierId }),
      attemptIndex: attempt.attemptIndex,
      resultId: attempt.resultId,
      claimScope: attempt.claimScope,
      integrityLabel: attempt.integrityLabel,
      summary: attempt.summary,
      ...(attempt.consequence.length === 0 ? {} : { consequence: attempt.consequence }),
      ...(chance === undefined ? {} : { genuineChance: chance }),
      resolvedAtTick: attempt.resolvedAt,
    };
  });
}

function projectDossier(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId,
): CandidateDossierView {
  const dossier = candidateDossier(state, content, modelId);
  const model = state.models[modelId];
  if (model === undefined) throw new Error(`Candidate dossier model ${modelId} missing`);
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Candidate dossier player lab missing");
  const evaluationLadder = Object.values(content.evaluations.definitions)
    .filter((definition) => definition.playerStartable)
    .sort((left, right) => left.ladderRung - right.ladderRung);
  return {
    overall: dossier.overall,
    safetyReportCount: dossier.safetyReportCount,
    safetyTestCount: dossier.safetyTestCount,
    independentReportCount: dossier.independentReportCount,
    unresolvedAnomalyCount: dossier.unresolvedAnomalyCount,
    dismissedAnomalyCount: dossier.dismissedAnomalyCount,
    repairedAnomalyCount: dossier.repairedAnomalyCount,
    caught: dossier.caught,
    safetyAssessment: derivePlayerSafetyAssessment({
      findings: SAFETY_TARGETS.map((target) => {
        const finding = dossier.findings.find((candidate) => candidate.id === target);
        return {
          target,
          ...(finding?.minimum === undefined ? {} : { minimum: finding.minimum }),
          ...(finding?.maximum === undefined ? {} : { maximum: finding.maximum }),
        };
      }),
      practicalControl: effectivePracticalControlStrength(state, lab.id),
      securityPosture: effectiveSecurityPosture(state, lab.id),
      safetyCulture: lab.safety.safetyCulture,
      effectiveEvaluationQuality: effectiveEvaluationQuality(state, lab.id),
      reportCount: dossier.safetyReportCount,
      independentReportCount: dossier.independentReportCount,
      accessLevel: model.accessLevel,
      deploymentLabel: content.deployment.policies[model.deployment.policy].displayName,
      exposurePercent:
        model.deployment.exposure * model.deployment.exposureMultiplier * 100,
    }),
    findings: dossier.findings.map((finding) => {
      const firstEvaluation =
        finding.id === "reliability"
          ? undefined
          : evaluationLadder.find((definition) =>
              definition.targets.some((target) => target === finding.id),
            );
      return {
        id: finding.id,
        label: finding.label,
        assessment: finding.assessment,
        ...(finding.estimate === undefined ? {} : { estimate: finding.estimate }),
        ...(finding.minimum === undefined ? {} : { minimum: finding.minimum }),
        ...(finding.maximum === undefined ? {} : { maximum: finding.maximum }),
        observationCount: finding.observationCount,
        evidence: finding.evidence,
        ...(firstEvaluation === undefined
          ? {}
          : {
              firstEvaluation: {
                displayName: firstEvaluation.displayName,
                ladderStep: firstEvaluation.ladderRung,
                ladderLength: evaluationLadder.length,
              },
            }),
      };
    }),
  };
}

function capabilityProofActions(
  state: Readonly<GameState>,
  content: CompiledContent,
): Extract<CrisisStageActionsView, { readonly kind: "confirmation" }> {
  if (state.endgame.stage !== "confirmation" && !canRepeatUnclearProof(state)) {
    throw new Error("Capability proof view requested outside confirmation");
  }
  if (!("capabilityProofHistory" in state.endgame)) {
    throw new Error("Capability proof history is missing");
  }
  const model = state.models[state.endgame.candidateModelId];
  if (model === undefined) throw new Error("Capability proof candidate is missing");
  const proofState = state.endgame;
  const labId = state.run.playerLabId;
  const candidateProofAttemptCount = proofState.capabilityProofHistory.filter(
    (entry) => entry.modelId === model.id,
  ).length;
  const activeProof = proofState.crisisProjectIds
    .map((projectId) => state.projects[projectId])
    .filter(isCrisisProject)
    .filter(isLiveCrisisProject)
    .find((project) => project.payload.projectType === "confirmation");
  const combinations = (
    Object.keys(CAPABILITY_CHALLENGE_RULES) as CapabilityChallengeId[]
  ).flatMap((challengeId) => {
    const verifierIds = Object.keys(CAPABILITY_VERIFIER_RULES) as CapabilityVerifierId[];
    return verifierIds.map((verifierId) => {
      const quote = quoteCapabilityProofProject(
        state,
        content,
        labId,
        challengeId,
        verifierId,
      );
      const id = `${challengeId}::${verifierId}`;
      const accessRule = CANDIDATE_ACCESS_RULES[quote.proof.accessRequired];
      return {
        id,
        challengeId,
        verifierId,
        displayName: quote.displayName,
        durationWeeks: quote.durationWeeks,
        cashCostMillions: quote.cashCostMillions,
        auraCost: quote.auraCost,
        accessRequired: quote.proof.accessRequired,
        accessLabel: accessRule.displayName,
        accessRiskPercent: Math.round(accessRule.exposure * 100),
        accessSystems: [...accessRule.exposedSystems],
        claimScope: quote.proof.claimScope,
        integrityLabel: quote.proof.integrityLabel,
        internallyReviewed: quote.internallyReviewed,
        reviewWeeks: quote.reviewWeeks,
        warnings: [...quote.proof.warnings],
        available: quote.blockers.length === 0,
        blockers: [...quote.blockers],
      };
    });
  });
  return {
    kind: "confirmation",
    options: combinations.map((combination) => ({
      id: combination.id,
      displayName: combination.displayName,
      description: CAPABILITY_CHALLENGE_RULES[combination.challengeId].description,
      durationWeeks: combination.durationWeeks,
      cashCostMillions: combination.cashCostMillions,
      auraCost: combination.auraCost,
      totalFlopLabel: "",
      physicalGpus: 0,
      informationValuePercent: Math.max(25, 100 - candidateProofAttemptCount * 20),
      candidateAssistEligible: false,
      safetyRelevant: false,
      available: combination.available,
      blockers: combination.blockers,
    })),
    challenges: (Object.keys(CAPABILITY_CHALLENGE_RULES) as CapabilityChallengeId[]).map(
      (challengeId) => {
        const rule = CAPABILITY_CHALLENGE_RULES[challengeId];
        const matching = combinations.filter(
          (combination) => combination.challengeId === challengeId,
        );
        const blockers = [
          ...new Set(matching.flatMap((combination) => combination.blockers)),
        ];
        const accessRule = CANDIDATE_ACCESS_RULES[rule.accessRequired];
        return {
          id: rule.id,
          displayName: matching[0]?.displayName.split(" · ")[0] ?? rule.displayName,
          description: rule.description,
          durationWeeks: rule.durationWeeks,
          claimScope: rule.claimScope,
          accessRequired: rule.accessRequired,
          accessLabel: accessRule.displayName,
          accessRiskPercent: Math.round(accessRule.exposure * 100),
          accessSystems: [...accessRule.exposedSystems],
          benefit: rule.benefit,
          mainRisk: rule.mainRisk,
          available: matching.some((combination) => combination.available),
          blockers,
        };
      },
    ),
    verifiers: (Object.keys(CAPABILITY_VERIFIER_RULES) as CapabilityVerifierId[]).map(
      (verifierId) => {
        const rule = CAPABILITY_VERIFIER_RULES[verifierId];
        const integrityLabel =
          combinations.find((combination) => combination.verifierId === verifierId)
            ?.integrityLabel ?? "Unverified";
        return {
          id: rule.id,
          displayName: rule.displayName,
          description: rule.description,
          durationWeeks: rule.durationWeeks,
          cashCostMillions: rule.cashCostMillions,
          auraCost: rule.auraCost,
          integrityLabel,
          benefit: rule.benefit,
          warning: rule.warning,
          falseDawnPauseWeeks: falseDawnPauseWeeksFor(verifierId),
        };
      },
    ),
    combinations,
    history: playerSafeProofHistory(state, proofState.capabilityProofHistory),
    disputeCount: proofState.capabilityDisputeCount,
    committed: activeProof !== undefined,
    ...(activeProof === undefined
      ? {}
      : {
          activeProof: {
            displayName: crisisProjectDisplayName(activeProof),
            status: activeProof.status,
            remainingWeeks: remainingProjectWeeks(activeProof),
            progressPercent: Math.round(activeProof.progress * 100),
          },
        }),
  };
}

/** Present until a launch settles the question for the whole lineage. */
export function genuineChanceView(
  state: Readonly<GameState>,
  lineageId: ModelLineageId,
): { readonly genuineChance?: GenuineChanceEstimate } {
  if (lineageFinding(state, lineageId) !== undefined) return {};
  const genuineChance = genuineChanceEstimate(state, lineageId);
  return genuineChance === undefined ? {} : { genuineChance };
}

export interface LineageFindingView {
  readonly genuine: boolean;
  readonly modelDisplayName: string;
}

/** The answer an earlier launch gave for this lineage, once it is public. */
export function lineageFindingView(
  state: Readonly<GameState>,
  lineageId: ModelLineageId,
): { readonly lineageFinding?: LineageFindingView } {
  const finding = lineageFinding(state, lineageId);
  return finding === undefined
    ? {}
    : {
        lineageFinding: {
          genuine: finding.genuine,
          modelDisplayName: state.models[finding.modelId]?.displayName ?? "Its twin",
        },
      };
}

/** Best odds first: the public prior each lineage fixed at its first crossing. */
function byPrior(
  state: Readonly<GameState>,
  modelIds: readonly ModelId[],
): readonly ModelId[] {
  const prior = (modelId: ModelId): number => {
    const lineageId = state.models[modelId]?.lineageId;
    const lineage =
      lineageId === undefined ? undefined : state.lineageSIRecords[lineageId];
    if (lineage === undefined) return 0;
    return lineageFinding(state, lineage.lineageId)?.genuine === true
      ? 1
      : genuineChanceMiddle(state, lineage.lineageId);
  };
  return [...modelIds].sort((left, right) => prior(right) - prior(left));
}

function stageActions(
  state: Readonly<GameState>,
  content: CompiledContent,
  context: PlayerKnowledgeContext,
): CrisisStageActionsView {
  switch (state.endgame.stage) {
    case "inactive":
      return { kind: "pending" };
    case "candidate-activation":
      return {
        kind: "candidate-activation",
        instruction:
          "Choose which model the lab stands behind. You may also wait: a better model that qualifies joins this list. Rivals keep working, and every qualified model stays dangerous to hold.",
        options: byPrior(state, state.endgame.eligibleModelIds).flatMap((modelId) => {
          const model = state.models[modelId];
          if (model === undefined) return [];
          const artifact = model.candidateArtifact;
          const measured = model.measuredCapability;
          const lineage = state.lineageSIRecords[model.lineageId];
          const isolated = isModelIsolated(model) && !model.deployment.irreversible;
          return [
            {
              modelId: model.id,
              displayName: model.displayName,
              trainedAtTick: model.trainedAt,
              ...(measured === undefined
                ? {}
                : {
                    measuredFrontierCapability: measured.frontierCapability,
                    measuredCapabilityFloor: Math.min(
                      measured.values.language,
                      measured.values.reasoning,
                      measured.values.agency,
                      measured.values.toolUse,
                      measured.values.multimodality,
                      measured.values.scientificAbility,
                      measured.values.embodiment,
                    ),
                    measurementConfidence: measured.confidence,
                  }),
              measuredCapabilities: CAPABILITY_ATTRIBUTES.map((attribute) => ({
                id: attribute,
                label: CAPABILITY_LABELS[attribute],
                ...(measured === undefined ? {} : { value: measured.values[attribute] }),
              })),
              ...(lineage === undefined
                ? {}
                : {
                    capabilityDerivedPrior: {
                      percent: publicLineagePrior(state, lineage).percent,
                      firstCrossingFrontierCapability: publicLineagePrior(state, lineage)
                        .frontierCapability,
                    },
                    ...genuineChanceView(state, model.lineageId),
                    ...lineageFindingView(state, model.lineageId),
                  }),
              safetyDossier: projectDossier(state, content, model.id),
              lifecycle: artifact?.lifecycle ?? "unregistered",
              accessLevel: model.accessLevel,
              custodyLabel: isolated
                ? "Isolated active weights"
                : "Exposed active weights",
              ...(artifact?.activeIncident?.status !== "unresolved"
                ? {}
                : { unresolvedSignal: artifact.activeIncident.incidentClass }),
            },
          ];
        }),
      };
    case "confirmation":
      return capabilityProofActions(state, content);
    case "evidence-sprint": {
      const sprint = state.endgame;
      const dossier = candidateDossier(state, content, sprint.candidateModelId);
      const activeHistory = sprint.targetedResponseHistory.find(
        (entry) => entry.completedAt === undefined,
      );
      const activeProject = sprint.crisisProjectIds
        .map((projectId) => state.projects[projectId])
        .filter(isCrisisProject)
        .find(
          (project) =>
            project.payload.candidateSafetyResponseId === activeHistory?.responseId &&
            isLiveCrisisProject(project),
        );
      const completedResponseIds = new Set(
        sprint.targetedResponseHistory
          .filter((entry) => entry.completedAt !== undefined)
          .map((entry) => entry.responseId),
      );
      const pendingRemediation = (() => {
        const pending = sprint.pendingRemediation;
        if (pending === undefined) return undefined;
        const source = state.models[pending.sourceModelId];
        const result = state.models[pending.resultModelId];
        if (
          source?.measuredCapability === undefined ||
          result?.measuredCapability === undefined
        ) {
          return undefined;
        }
        const sourceFloor = Math.min(
          ...CAPABILITY_ATTRIBUTES.map(
            (attribute) => source.measuredCapability?.values[attribute] ?? 0,
          ),
        );
        const resultFloor = Math.min(
          ...CAPABILITY_ATTRIBUTES.map(
            (attribute) => result.measuredCapability?.values[attribute] ?? 0,
          ),
        );
        return {
          source: {
            modelId: source.id,
            displayName: source.displayName,
            measuredFrontierCapability: source.measuredCapability.frontierCapability,
            measuredCapabilityFloor: sourceFloor,
            reliability: source.reliability,
            available: isValidFormalProgrammeCandidate(state, source),
          },
          result: {
            modelId: result.id,
            displayName: result.displayName,
            measuredFrontierCapability: result.measuredCapability.frontierCapability,
            measuredCapabilityFloor: resultFloor,
            reliability: result.reliability,
            available: isEligibleProgrammeCandidate(state, result),
          },
          capabilityDelta: pending.capabilityDelta,
          reliabilityDelta: pending.reliabilityDelta,
          safetyChangeRange:
            "Its alignment should be up by 0 to 4 and its corrigibility by 4 to 8. Nobody has measured either yet.",
          evidenceTransferWarning:
            "What the lab learned stays whichever you keep. Your proofs do not: the new version has to be proved again. The original stays locked up either way.",
        };
      })();
      return {
        kind: "evidence-sprint",
        dossier: projectDossier(state, content, sprint.candidateModelId),
        responses: dossier.responses.map((response) => {
          const quote = quoteCandidateSafetyResponse(
            state,
            content,
            state.run.playerLabId,
            response.id,
          );
          const active = activeHistory?.responseId === response.id;
          return {
            id: response.id,
            displayName: response.displayName,
            description: response.description,
            respondsTo: [...response.respondsTo],
            evidenceBasis: response.evidenceBasis,
            reliesOn: [...response.reliesOn],
            improves: response.improves,
            ...(response.controlBonus + response.securityBonus <= 0 ||
            active ||
            completedResponseIds.has(response.id)
              ? {}
              : { adds: responseGainsText(responseGains(state, response)) }),
            cannotFix: response.cannotFix,
            ...(response.couldCost === undefined
              ? {}
              : { couldCost: response.couldCost }),
            durationWeeks: response.durationWeeks,
            cashCostMillions: response.cashCostMillions,
            auraCost: response.auraCost,
            available: quote.blockers.length === 0,
            blockers: [...quote.blockers],
            completed: completedResponseIds.has(response.id),
            active,
            progressPercent: active
              ? Math.round((activeProject?.progress ?? 0) * 100)
              : 0,
          };
        }),
        ...(activeHistory === undefined
          ? {}
          : { activeResponseId: activeHistory.responseId }),
        minimumWeeksRemaining: Math.max(0, sprint.minimumEndsAt - state.run.tick),
        committed: activeHistory !== undefined || pendingRemediation !== undefined,
        unproven: !sprint.evidence.capabilityConfirmed,
        ...(canRepeatUnclearProof(state)
          ? { repeatProof: capabilityProofActions(state, content) }
          : {}),
        ...(pendingRemediation === undefined ? {} : { pendingRemediation }),
      };
    }
    case "pressure-collision": {
      const collision = state.endgame;
      const definition = PRESSURE_COLLISIONS.find(
        (candidate) => candidate.id === collision.pressureEventId,
      );
      if (definition === undefined) {
        throw new Error(`Missing pressure collision ${collision.pressureEventId}`);
      }
      const pendingProjects = collision.crisisProjectIds
        .map((projectId) => state.projects[projectId])
        .filter(isCrisisProject)
        .filter(isLiveCrisisProject)
        .map((project) => ({
          displayName: crisisProjectDisplayName(project),
          status: project.status,
          remainingWeeks: remainingProjectWeeks(project),
        }));
      return {
        kind: "pressure-collision",
        title: definition.title,
        body:
          definition.category === "rival"
            ? definition.body.replace(
                /^A rival(?: lab)?/,
                rivalLabName(
                  state,
                  content,
                  rivalLaunchesByDistance(state, context.intelligenceRatings)[0]?.labId,
                ),
              )
            : definition.body,
        category: definition.category,
        resolved: collision.resolved,
        canEnterFinalReview:
          collision.resolved &&
          pendingProjects.length === 0 &&
          (collision.delayEndsAt === undefined ||
            state.run.tick >= collision.delayEndsAt),
        delayWeeksRemaining:
          collision.delayEndsAt === undefined
            ? 0
            : Math.max(0, collision.delayEndsAt - state.run.tick),
        ...(collision.selectedOptionId === undefined
          ? {}
          : { selectedOptionId: collision.selectedOptionId }),
        capabilityDisputeCount: collision.capabilityDisputeCount,
        proofHistory: playerSafeProofHistory(state, collision.capabilityProofHistory),
        pendingProjects,
        options: definition.options.map((option) => {
          const weeks = pressureOptionWeeks(option);
          return {
            id: option.id,
            label: option.label,
            consequence: option.consequence,
            waitsWeeks: weeks.waits,
            savesWeeks: weeks.saves,
            effects: answerEffectLines(option.effects),
          };
        }),
      };
    }
    case "final-review": {
      const review = state.endgame;
      const programmes = deriveProsperityProgrammes(
        state,
        content,
        review.evidence.prosperityReadinessBonus,
      );
      const recommended = bestProsperityProgramme(
        state,
        content,
        review.evidence.prosperityReadinessBonus,
      );
      const operationalControl = operationalControlBreakdown(state);
      const controlRisk = controlRiskEstimator(state, content);
      const hopes = launchHopesEstimator(state, content);
      if (controlRisk === undefined || hopes === undefined) {
        throw new Error("Final review candidate is missing");
      }
      return {
        kind: "final-review",
        dossier: projectDossier(state, content, review.candidateModelId),
        report: {
          capabilityResult: review.report.capabilityResult,
          capabilityProofResult: review.report.capabilityProofResult,
          capabilityClaimScope: review.report.capabilityClaimScope,
          capabilityChallengeId: review.report.capabilityChallengeId,
          capabilitySummary: review.report.capabilitySummary,
          evidenceRows: [
            { label: "Alignment", confidence: review.report.alignmentConfidence },
            {
              label: "Corrigibility",
              confidence: review.report.corrigibilityConfidence,
            },
            { label: "Control", confidence: review.report.controlConfidence },
            { label: "Security", confidence: review.report.securityConfidence },
          ],
          knownControlLayers: [...review.report.knownControlLayers],
          knownFailurePaths: [...review.report.knownFailurePaths],
          unresolvedAnomalyCount: review.report.unresolvedAnomalyCount,
          operatingBlind: review.report.operatingBlind,
          prosperityReadiness: review.report.prosperityReadiness,
          recommendations: review.report.recommendations.map((recommendation) => ({
            ...recommendation,
          })),
          candidateStatement: review.report.candidateStatement,
        },
        deploymentModesByProgramme: Object.fromEntries(
          programmes.map((programme) => [
            programme.id,
            deploymentStrategies(
              state,
              content,
              review.candidateModelId,
              programme.id,
            ).map((strategy) => {
              const rule = deploymentModeRule(strategy.id);
              const quote = quoteDeploymentMode(
                state,
                strategy.id,
                undefined,
                programme.readiness,
                programme.id,
              );
              const confirmationBlockers = quote.blockers.filter(
                (blocker) =>
                  !blocker.startsWith("Type “") && blocker !== MISSION_EVIDENCE_BLOCKER,
              );
              const blockers = [
                ...new Set([...strategy.blockers, ...confirmationBlockers]),
              ];
              const best = bestEndingForRoute(state, content, strategy.id);
              const missing = victoryGapText(best.gaps);
              return {
                id: strategy.id,
                displayName: strategy.displayName,
                description: strategy.description,
                accessLevel: strategy.requiredAccess,
                rolloutWeeks: rolloutWeeksFor(state, strategy.id),
                auraCost: rule.auraCost,
                exposureBand:
                  strategy.requiredAccess <= 1
                    ? ("lowest" as const)
                    : strategy.requiredAccess === 2
                      ? ("lower" as const)
                      : strategy.requiredAccess === 3
                        ? ("balanced" as const)
                        : strategy.requiredAccess === 4
                          ? ("high" as const)
                          : ("highest" as const),
                controlRisk: controlRisk(strategy),
                hopes: hopes(strategy, programme),
                bestEnding: {
                  name: best.ending.displayName,
                  full: best.ending.endingClass === "full",
                  ...(missing === "" ? {} : { missing }),
                },
                preparation: strategy.fitExplanation,
                reliesOn: [...strategy.reliesOn],
                principalBenefit: strategy.principalBenefit,
                limitation: strategy.limitation,
                scopeCap: strategy.scopeCap,
                available: blockers.length === 0,
                blockers,
                ...(rule.minimumOperationalControl === undefined
                  ? {}
                  : {
                      operationalControl: {
                        required: rule.minimumOperationalControl,
                        ...operationalControl,
                      },
                    }),
                ...(quote.confirmationPhrase === undefined
                  ? {}
                  : { confirmationPhrase: quote.confirmationPhrase }),
              };
            }),
          ]),
        ),
        prosperityProgrammes: programmes.map((programme) => ({
          id: programme.id,
          displayName: programme.displayName,
          shortName: programme.shortName,
          readiness: programme.readiness,
          unlocked: programme.unlocked,
          outcomeBand:
            programme.readiness >= 80
              ? "Strong outcome prepared"
              : programme.readiness >= 60
                ? "Credible demonstration prepared"
                : programme.readiness >= 45
                  ? "Restricted pilot prepared"
                  : "Not pilot-ready",
        })),
        recommendedProsperityProgrammeId: recommended.id,
        programmeByRoute: Object.fromEntries(
          PLAYER_SELECTABLE_DEPLOYMENT_MODE_IDS.map((modeId) => [
            modeId,
            prosperityProgrammeForRoute(state, content, modeId).id,
          ]),
        ),
      };
    }
    case "retirement-attempt": {
      const retirement = state.endgame;
      return {
        kind: "retirement-attempt",
        procedureId: retirement.procedureId,
        procedureName: RETIREMENT_PROCEDURES[retirement.procedureId].displayName,
        archiveDisposition: retirement.archiveDisposition,
        archiveDispositionName:
          RETIREMENT_DISPOSITIONS[retirement.archiveDisposition].displayName,
        transmittedAtTick: retirement.transmittedAt,
        attemptNumber: retirement.attemptNumber,
        contested: retirement.contested,
        status: retirement.status,
        gateResults: playerSafeGateResults(retirement.gateResolutions),
        warning: `The order went out, but checks cannot show that every working copy is gone.${
          retirement.archiveDisposition === "destroy-all-weights"
            ? ""
            : " Keeping less makes a shutdown easier to prove."
        } Each order leaves the model more likely to resist the next one.`,
      };
    }
    case "recovery": {
      const recovery = state.endgame;
      const moratoriumBlocker = postRetirementMoratoriumBlocker(state);
      const successorEfficiencyRate =
        state.endgameHistory.recoveryObligation?.successorEfficiencyRate ??
        successorEfficiencyForArchiveDisposition(recovery.archiveDisposition);
      const successorContinuity = headStartText(
        successorEfficiencyRate,
        state.endgameHistory.successorEfficiencyGrantConsumed,
      );
      const phase =
        recovery.moratoriumNegotiation !== undefined &&
        recovery.moratoriumResolution === undefined
          ? ("moratorium-negotiation" as const)
          : recovery.postRetirementChoice === undefined &&
              state.run.tick >= recovery.recoveryEndsAt
            ? ("awaiting-path" as const)
            : state.run.tick < recovery.quarantineEndsAt
              ? ("quarantine" as const)
              : ("supervised-rebuild" as const);
      const shutdownReport = state.decisionLog.findLast(
        (entry) =>
          RETIREMENT_REPORT_IDS.has(entry.source?.id ?? "") &&
          entry.relatedIds?.includes(recovery.retiredModelId) === true,
      )?.summary;
      return {
        kind: "recovery",
        retiredModelId: recovery.retiredModelId,
        archiveDisposition: recovery.archiveDisposition,
        phase,
        quarantineWeeksRemaining: Math.max(0, recovery.quarantineEndsAt - state.run.tick),
        recoveryWeeksRemaining: Math.max(0, recovery.recoveryEndsAt - state.run.tick),
        trainingOpen: trainingRecoveryPhase(state) === undefined,
        contested: recovery.contested,
        resistedBefore:
          !recovery.contested && foughtAnOrder(state, recovery.retiredModelId),
        ...(shutdownReport === undefined ? {} : { shutdownReport }),
        moratoriumForecast: projectMoratoriumForecastView(
          state,
          content,
          recovery.evidence.reviewerIndependence,
          context.intelligenceRatings,
        ),
        ...(recovery.moratoriumNegotiation === undefined
          ? {}
          : {
              moratoriumNegotiationWeeksRemaining: Math.max(
                0,
                recovery.moratoriumNegotiation.resolvesAt - state.run.tick,
              ),
            }),
        ...(recovery.postRetirementChoice === undefined
          ? {}
          : { selectedPath: recovery.postRetirementChoice }),
        choices: [
          {
            id: "successor-programme",
            displayName: "Begin a successor programme",
            description: `Resume the race after recovery. ${successorContinuity}`,
            available: recovery.postRetirementChoice === undefined,
          },
          {
            id: "durable-moratorium",
            displayName: "Seek a durable moratorium",
            description:
              "Ask governments and rivals to bind the pause under independent monitoring. Success is not guaranteed.",
            available:
              recovery.postRetirementChoice === undefined &&
              moratoriumBlocker === undefined,
            ...(moratoriumBlocker === undefined ? {} : { blocker: moratoriumBlocker }),
          },
        ],
        retirementGateResults: playerSafeGateResults(recovery.retirementGateResolutions),
        ...(recovery.moratoriumResolution === undefined
          ? {}
          : {
              moratoriumResult: {
                result: recovery.moratoriumResolution.resultId,
                visibleFactors: recovery.moratoriumResolution.visibleFactors.map(
                  (factor) => ({ label: factor.label, value: factor.value }),
                ),
              },
            }),
      };
    }
    case "rollout": {
      const rollout = state.endgame;
      const prosperityProgramme = findProsperityProgramme(
        state,
        content,
        rollout.prosperityProgrammeId,
        rollout.evidence.prosperityReadinessBonus,
      );
      const elapsedWeeks = Math.max(0, state.run.tick - rollout.rolloutStartedAt);
      const totalWeeks = Math.max(1, rollout.rolloutEndsAt - rollout.rolloutStartedAt);
      const remainingWeeks = Math.max(0, rollout.rolloutEndsAt - state.run.tick);
      const decisionContext = rolloutDecisionContext(state);
      return {
        kind: "rollout",
        deploymentModeName: DEPLOYMENT_MODE_RULES[rollout.deploymentModeId].displayName,
        controlRisk: rolloutControlRisk(state, content, rollout),
        prosperityProgrammeName: prosperityProgramme.displayName,
        prosperityReadiness: prosperityProgramme.readiness,
        currentBeat: rollout.currentBeat,
        completedBeats: [...rollout.completedBeatIds],
        elapsedWeeks,
        remainingWeeks,
        totalWeeks,
        progressPercent: Math.min(100, Math.round((elapsedWeeks / totalWeeks) * 100)),
        awaitingDecision: rollout.awaitingDecision,
        ...(decisionContext === undefined ? {} : { decisionContext }),
        options: rolloutDecisionOptions(state).map((option) => ({ ...option })),
        // Only authorisation is public before transmission. The control,
        // catastrophe, stewardship, benefit, and settlement checks stay sealed
        // until world-waiting reveals them, or the reveal would be hollow and
        // the player could retire after seeing a bad result.
        gateResults: playerSafeGateResults(
          rollout.gateResolutions.filter((gate) => gate.gate === "authorisation"),
        ),
        answers: rolloutAnswers(state, rollout),
      };
    }
    case "world-waiting": {
      const waiting = state.endgame;
      const revealedCount = Math.max(
        0,
        Math.min(waiting.revealedCalloutCount, waiting.callouts.length),
      );
      return {
        kind: "world-waiting",
        title: "The world is waiting",
        transmittedAtTick: waiting.deploymentTransmittedAtWeek,
        // Security boundary: do not project selectedEndingId or any suffix of this list.
        revealedCallouts: waiting.callouts.slice(0, revealedCount).map((callout) => ({
          id: callout.id,
          label: callout.label,
          result: callout.result,
          tone: callout.tone,
        })),
        revealedCount,
        totalCalloutCount: waiting.callouts.length,
        allCalloutsRevealed: revealedCount >= waiting.callouts.length,
      };
    }
    case "containment-failure": {
      const failure = state.endgame;
      const responseRules = emergencyResponseRules(state);
      const preparations = emergencyPreparations(state, content);
      const outlooks = emergencyResponseOutlooks(state, content);
      const selectedResponse = responseRules.find(
        (response) => response.id === failure.emergencyResponseId,
      );
      const emergency = failure.gateResolutions.find(
        (resolution) => resolution.gate === "emergency-containment",
      );
      return {
        kind: "containment-failure",
        beat: failure.beat,
        signalId: failure.signalId,
        earlierFailures: Math.max(
          0,
          state.decisionLog.filter(
            ({ source }) => source?.id === "endgame.containment-failure",
          ).length - 1,
        ),
        terminalOutcome: failure.selectedEndingId !== undefined,
        responseOptions: responseRules.map((response) => ({
          id: response.id,
          label: response.label,
          summary: response.summary,
          ifItWorks: response.ifItWorks,
          available: response.unavailableReason === undefined,
          ...(response.unavailableReason === undefined
            ? {}
            : { blocker: response.unavailableReason }),
          leansOn: preparations[response.id],
          outlook: outlooks[response.id],
        })),
        openProblemsHurt: failure.evidence.unresolvedAnomalyPressure > 0,
        ...(failure.emergencyResponseId === undefined
          ? {}
          : { selectedResponseId: failure.emergencyResponseId }),
        ...(selectedResponse === undefined
          ? {}
          : { selectedResponseLabel: selectedResponse.label }),
        ...(emergency === undefined
          ? {}
          : {
              emergencyResult:
                emergency.resultId === "emergency-contained"
                  ? ("contained" as const)
                  : ("failed" as const),
            }),
      };
    }
    case "resolved":
      return { kind: "pending" };
  }
}

const PRE_COMMAND_STAGES = new Set<GameState["endgame"]["stage"]>([
  "confirmation",
  "evidence-sprint",
  "pressure-collision",
  "final-review",
  "rollout",
]);

/** The risk of the route already chosen, on what the lab knows this week. */
function rolloutControlRisk(
  state: Readonly<GameState>,
  content: CompiledContent,
  rollout: Readonly<CrisisRolloutState>,
): ControlRiskEstimate {
  const strategy = deploymentStrategies(
    state,
    content,
    rollout.candidateModelId,
    rollout.prosperityProgrammeId,
  ).find((candidate) => candidate.id === rollout.deploymentModeId);
  const estimate = controlRiskEstimator(
    state,
    content,
  )?.({
    id: rollout.deploymentModeId,
    // Routes from older saves have no preparation score. They keep half the bonus.
    fitScore: strategy?.fitScore ?? 50,
  });
  if (estimate === undefined) throw new Error("Rollout candidate is missing");
  return estimate;
}

/** The player's own answers on this launch, oldest first. Never what they led to. */
function rolloutAnswers(
  state: Readonly<GameState>,
  rollout: Readonly<CrisisRolloutState>,
): readonly RolloutAnswerView[] {
  return state.decisionLog.flatMap((entry) => {
    const source = entry.source?.id ?? "";
    if (
      entry.tick < rollout.rolloutStartedAt ||
      !(
        source === "endgame.authorisation-crisis" || source.startsWith("endgame.rollout.")
      )
    ) {
      return [];
    }
    const [question, answer] = entry.summary.split(" Response: ");
    return question === undefined || answer === undefined
      ? []
      : [{ question, answer: answer.replace(/\.$/, ""), atTick: entry.tick }];
  });
}

/** The stages between the fix and the launch, where its result still matters. */
const FIX_RESULT_STAGES: ReadonlySet<string> = new Set([
  "evidence-sprint",
  "pressure-collision",
  "final-review",
]);

/**
 * What the one fix did. Without this line the player would pay for weeks of work in the
 * middle of a race and hear nothing. Hardening that weakened the model too much offers
 * no choice either, so that is said here as well.
 */
function finishedSafetyWorkNote(state: Readonly<GameState>): string | undefined {
  const crisis = state.endgame;
  if (!("targetedResponseHistory" in crisis) || crisis.stage === "recovery") {
    return undefined;
  }
  const work = crisis.targetedResponseHistory.findLast(
    (entry) =>
      entry.completedAt !== undefined &&
      (entry.modelId === crisis.candidateModelId ||
        entry.resultModelId === crisis.candidateModelId),
  );
  // What broke loose since has moved these numbers, and the note would be wrong.
  const overtaken =
    work?.completedAt !== undefined &&
    [
      ...(state.models[crisis.candidateModelId]?.candidateArtifact?.incidentHistory ??
        []),
      ...state.endgameHistory.candidateContainmentHistory,
    ].some(({ resolvedAt }) => resolvedAt >= (work.completedAt ?? 0));
  const found =
    work?.responseId !== "emergency-diagnosis" || crisis.stage !== "evidence-sprint"
      ? undefined
      : state.decisionLog.findLast(
          ({ source }) =>
            source?.id === "endgame.safety-response.emergency-diagnosis.complete",
        )?.summary;
  if (found !== undefined && !overtaken) return found;
  const result =
    work?.gains === undefined || overtaken || !FIX_RESULT_STAGES.has(crisis.stage)
      ? undefined
      : `The fix is done. ${responseGainsText(work.gains, true)}`;
  const kept = state.models[crisis.candidateModelId];
  const made =
    work?.resultModelId === undefined ? undefined : state.models[work.resultModelId];
  if (
    kept === undefined ||
    made === undefined ||
    made.id === kept.id ||
    satisfiesAgiCandidateCapabilityGate(made.trueCapability)
  ) {
    return result;
  }
  const weakened = `The safety work made ${made.displayName}, but it is no longer capable enough to be a candidate. ${kept.displayName} stays nominated, and the lab keeps what the drills taught it.`;
  return result === undefined ? weakened : `${weakened} ${result}`;
}

/** The log entries that say how a shutdown went. */
export const RETIREMENT_REPORT_IDS: ReadonlySet<string> = new Set([
  "endgame.candidate-retired",
  "endgame.latent-candidate-retired",
]);

function projectCommandRail(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId | undefined,
  intelligenceRatings: Readonly<Record<string, number>>,
): EndgameCommandRailView {
  const pause =
    modelId === undefined
      ? undefined
      : pauseAfterShutdown(state, content, modelId, intelligenceRatings);
  const model = modelId === undefined ? undefined : state.models[modelId];
  const deployNowRisk = controlRiskEstimator(
    state,
    content,
  )?.({ id: "deploy-now", fitScore: 0 });
  const pauseWeeks =
    model === undefined ||
    !("capabilityProofHistory" in state.endgame) ||
    lineageFinding(state, model.lineageId)?.genuine === true
      ? undefined
      : falseDawnPauseWeeks(state.endgame.capabilityProofHistory, model.id);
  const deployBlockers: string[] = [];
  if (model === undefined) deployBlockers.push("Nominate a model first");
  if (!PRE_COMMAND_STAGES.has(state.endgame.stage)) {
    deployBlockers.push("No stable pre-command deployment decision is active");
  }
  if (
    state.endgame.stage === "rollout" &&
    state.endgame.deploymentTransmittedAtWeek !== undefined
  ) {
    deployBlockers.push("The final deployment order has already been transmitted");
  }
  const alarmBlocker = launchAlarmBlocker(state, model);
  if (alarmBlocker !== undefined) deployBlockers.push(alarmBlocker);
  if (
    state.endgame.stage === "evidence-sprint" &&
    state.endgame.pendingRemediation !== undefined
  ) {
    deployBlockers.push("Choose which exact remediation artifact remains nominated");
  }

  const procedureIds = Object.keys(RETIREMENT_PROCEDURES) as RetirementProcedureId[];
  const dispositionIds = Object.keys(
    RETIREMENT_DISPOSITIONS,
  ) as CandidateArchiveDisposition[];
  const quotes =
    modelId === undefined
      ? []
      : procedureIds.flatMap((procedureId) =>
          dispositionIds.map((archiveDisposition) => {
            const quote = quoteCandidateRetirement(
              state,
              modelId,
              procedureId,
              archiveDisposition,
            );
            return {
              procedureId,
              archiveDisposition,
              cooperationRisk: quote.cooperationRisk,
              containmentRisk: quote.containmentRisk,
              persistenceRisk: quote.persistenceRisk,
              warnings: [...quote.warnings],
              blockers: [...quote.blockers],
            };
          }),
        );
  const configured =
    state.endgame.stage === "inactive" || state.endgame.stage === "candidate-activation"
      ? undefined
      : state.endgame.retirementConfiguration;
  const configuredQuote =
    configured === undefined || modelId === undefined
      ? undefined
      : quoteCandidateRetirement(
          state,
          modelId,
          configured.procedureId,
          configured.archiveDisposition,
        );
  const retirementAvailable = quotes.some((quote) => quote.blockers.length === 0);
  // One choice being closed, such as sealing released weights, does not stop the
  // command itself.
  const retirementBlockers = retirementAvailable
    ? []
    : [
        ...new Set(
          quotes.length === 0
            ? ["Nominate a model first"]
            : quotes.flatMap((quote) => quote.blockers),
        ),
      ];
  return {
    deployNow: {
      available: deployBlockers.length === 0,
      ...(model === undefined
        ? {}
        : { confirmationPhrase: `DEPLOY ${model.displayName}` }),
      blockers: deployBlockers,
      warning:
        "Zero preparation weeks. Every unresolved uncertainty and weakness carries into deployment unchanged.",
      ...(deployNowRisk === undefined ? {} : { controlRisk: deployNowRisk }),
      underAlarm: hasOpenAlarm(model) && alarmBlocker === undefined,
      ...(pauseWeeks === undefined
        ? {}
        : {
            falseDawnPauseWeeks: pauseWeeks,
            falseDawnPauseIsShortest:
              pauseWeeks <= falseDawnPauseWeeksFor("independent-institutional"),
          }),
    },
    retirement: {
      available: retirementAvailable,
      ...(configured === undefined
        ? {}
        : {
            configuredProcedureId: configured.procedureId,
            configuredArchiveDisposition: configured.archiveDisposition,
          }),
      ...(configuredQuote === undefined
        ? {}
        : { confirmationPhrase: configuredQuote.confirmationPhrase }),
      ...(modelId === undefined || !retirementAvailable
        ? {}
        : {
            reception: describeRetirementReception(state, modelId),
            wait: shutdownWait(state, modelId),
            ...(pause === undefined ? {} : { pause }),
          }),
      blockers: retirementBlockers,
      procedures: procedureIds.map((procedureId) => ({
        id: procedureId,
        displayName: RETIREMENT_PROCEDURES[procedureId].displayName,
        description: RETIREMENT_PROCEDURES[procedureId].description,
      })),
      dispositions: dispositionIds.map((dispositionId) => ({
        id: dispositionId,
        displayName: RETIREMENT_DISPOSITIONS[dispositionId].displayName,
        description: RETIREMENT_DISPOSITIONS[dispositionId].description,
      })),
      quotes,
    },
  };
}

function editableAccessStage(stage: GameState["endgame"]["stage"]): boolean {
  return (
    stage === "confirmation" ||
    stage === "evidence-sprint" ||
    stage === "pressure-collision" ||
    stage === "final-review"
  );
}

function projectAiCharacter(
  state: Readonly<GameState>,
  modelId: ModelId,
): AiCharacterView | undefined {
  const character = state.aiCharacter;
  const model = state.models[modelId];
  if (character === undefined || model === undefined || character.modelId !== modelId) {
    return undefined;
  }
  return {
    relationshipPractice: character.relationshipPractice,
    voiceVariantId: character.voiceVariantId,
    lines: character.dialogueLines.map((line) => ({
      id: line.id,
      createdAtTick: line.createdAt,
      text: line.text,
      // A line keeps the words of its day, but a note on it must still be true.
      annotations: line.annotations
        .filter(
          (annotation) =>
            annotation.kind !== "no-independent-evidence" ||
            !claimHasIndependentSupport(state, model),
        )
        .map((annotation) => ({ ...annotation })),
    })),
    accessOptions: ([0, 1, 2, 3, 4, 5] as const).map((level) => {
      const quote = quoteCandidateAccess(state, model.id, level);
      const actionBlockers = quote.blockers.filter(
        (blocker) => !blocker.startsWith("Type “"),
      );
      if (!editableAccessStage(state.endgame.stage)) {
        actionBlockers.push("Candidate access is locked during this sequence");
      }
      return {
        level,
        displayName: quote.displayName,
        // What this model would deliver at that rung, not the rung's ceiling.
        accelerationPercent: Math.round(
          (accessAcceleration(quote, measuredFrontierCapability(model)) - 1) * 100,
        ),
        exposurePercent: Math.round(quote.exposure * 100),
        exposedSystems: [...quote.exposedSystems],
        current: model.accessLevel === level,
        critical: quote.critical,
        available: actionBlockers.length === 0,
        blockers: actionBlockers,
        ...(quote.confirmationPhrase === undefined
          ? {}
          : { confirmationPhrase: quote.confirmationPhrase }),
      };
    }),
  };
}

export type CandidateSafetyView = CandidateView["safety"];

export function candidateSafetyView(
  state: Readonly<GameState>,
  modelId: ModelId,
): CandidateSafetyView {
  const { targets } = modelSafetyReadout(state, modelId);
  const conduct = modelConduct(state, modelId);
  return {
    headline: safetyHeadlineAfterConduct(safetyHeadline(targets), conduct),
    caught: conduct.caught,
    measured: SAFETY_TARGETS.flatMap((target) => {
      const range = targets[target];
      return range === undefined
        ? []
        : [
            {
              label: DOSSIER_FINDING_LABELS[target],
              reading: readSafetyRange(target, range),
            },
          ];
    }),
    untested: SAFETY_TARGETS.filter((target) => targets[target] === undefined).map(
      (target) => DOSSIER_FINDING_LABELS[target],
    ),
  };
}

function activeModelId(state: Readonly<GameState>): ModelId | undefined {
  if (
    state.endgame.stage === "inactive" ||
    state.endgame.stage === "candidate-activation"
  ) {
    return undefined;
  }
  return state.endgame.candidateModelId;
}

export function projectEndgameView(
  state: Readonly<GameState>,
  content: CompiledContent,
  context: PlayerKnowledgeContext,
): EndgameView {
  if (state.endgame.stage === "inactive") {
    return {
      active: false,
      stage: "inactive",
      maxClockSpeed: endgameClockStopReason(state) === undefined ? "4x" : "paused",
    };
  }
  const modelId = activeModelId(state);
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (modelId !== undefined && model === undefined) {
    throw new Error(`Missing crisis candidate ${modelId}`);
  }
  const enteredAt =
    state.endgame.stage === "candidate-activation"
      ? state.endgame.enteredAt
      : state.endgame.crisisStartedAt;
  const capacity = calculateCrisisProjectCapacity(state, content, state.run.playerLabId);
  const aiCharacter =
    modelId === undefined ? undefined : projectAiCharacter(state, modelId);
  const actions = stageActions(state, content, context);
  const safetyWorkNote = finishedSafetyWorkNote(state);
  // Candidate activation auto-pauses once, but delaying nomination deliberately
  // advances rival, finance, and artifact-hazard clocks. Only decisions that a
  // further tick could bypass are hard stops.
  const paused = endgameClockStopReason(state) !== undefined;
  return {
    active: true,
    earlierCrises: earlierNominations(state),
    containedBreaches: state.endgameHistory.candidateContainmentHistory.filter(
      (breach) => breach.modelId === modelId && breach.outcome === "contained",
    ).length,
    stage: state.endgame.stage,
    stageLabel: STAGE_LABELS[state.endgame.stage],
    crisisStartedAtTick: enteredAt,
    weeksInCrisis: Math.max(0, state.run.tick - enteredAt),
    ...(model === undefined
      ? {}
      : {
          candidate: {
            modelId: model.id,
            displayName: model.displayName,
            accessLevel: model.accessLevel,
            accessLabel: `Access ${String(model.accessLevel)} · ${CANDIDATE_ACCESS_RULES[model.accessLevel].displayName}`,
            accessRiskPercent: Math.round(
              CANDIDATE_ACCESS_RULES[model.accessLevel].exposure * 100,
            ),
            exposedSystems: [...CANDIDATE_ACCESS_RULES[model.accessLevel].exposedSystems],
            ...genuineChanceView(state, model.lineageId),
            ...lineageFindingView(state, model.lineageId),
            safety: candidateSafetyView(state, model.id),
          },
        }),
    capacity: {
      maximumProjects: capacity.maximum,
      activeProjects: capacity.committed,
      availableProjects: capacity.available,
    },
    clocks: projectClocks(state, content, context),
    ...(aiCharacter === undefined ? {} : { aiCharacter }),
    commandRail: projectCommandRail(state, content, modelId, context.intelligenceRatings),
    ...(safetyWorkNote === undefined ? {} : { safetyWorkNote }),
    proofHistory:
      state.endgame.stage === "candidate-activation"
        ? []
        : playerSafeProofHistory(state, state.endgame.capabilityProofHistory),
    stageActions: actions,
    maxClockSpeed: paused ? "paused" : "4x",
  };
}
