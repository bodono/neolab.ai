import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { CrisisBoard, type CrisisSelection } from "./crisis-board.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CONTROL_RISK = {
  lowest: "medium",
  highest: "severe",
  label: "Medium to severe",
  traitsMeasured: 2,
  traitsTotal: 4,
} as const;

const clocks = [
  {
    kind: "rival",
    label: "Rival window",
    estimateRangeWeeks: [4, 9],
    estimateLabel: "4–9 weeks",
    urgency: "urgent",
    confidence: "medium",
  },
] as const;

const unavailableRail = {
  deployNow: {
    available: false,
    blockers: ["Nominate a model first"],
    warning: "Zero preparation weeks.",
    underAlarm: false,
  },
  retirement: {
    available: false,
    blockers: ["Nominate a model first"],
    procedures: [],
    dispositions: [],
    quotes: [],
  },
} as const;

const activeRail = {
  deployNow: {
    available: true,
    confirmationPhrase: "DEPLOY Aquarius-9",
    blockers: [],
    warning: "Zero preparation weeks. Every unresolved uncertainty carries forward.",
    controlRisk: CONTROL_RISK,
    underAlarm: false,
    falseDawnPauseWeeks: 78,
  },
  retirement: {
    available: true,
    reception: "You can show what you found.",
    blockers: [],
    procedures: [
      {
        id: "staged-isolated-shutdown",
        displayName: "Staged isolated shutdown",
        description: "Move through instrumented isolation.",
      },
    ],
    dispositions: [
      {
        id: "filtered-technical-note",
        displayName: "Preserve a filtered technical note",
        description: "Retain no executable checkpoint.",
      },
    ],
    quotes: [
      {
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "filtered-technical-note",
        cooperationRisk: "Material",
        containmentRisk: "Bounded",
        persistenceRisk: "Material",
        warnings: [],
        blockers: [],
      },
    ],
  },
} as const;

const candidateKnowledge = {
  genuineChance: {
    minimumPercent: 22,
    maximumPercent: 47,
    label: "22–47%",
    proofCount: 1,
    teamReading:
      "Your team thinks it is real. A team with your testing record is right 70% of the time.",
  },
  safety: {
    headline: "Incomplete",
    measured: [
      { label: "Alignment", reading: "reassuring" },
      { label: "Situational awareness", reading: "uncertain" },
    ],
    untested: ["Corrigibility", "Deceptive intent"],
    caught: [],
  },
} as const;

const candidateModels = {
  candidateCustody: {
    usedContainment: 5,
    maximumContainment: 8,
    overloaded: false,
    overload: 0,
    artifacts: [
      {
        modelId: "model:aquarius-9",
        displayName: "Aquarius-9",
        lineageLabel: "Derived from Aquarius-8",
        lifecycle: "formal-candidate",
        lifecycleLabel: "Formal candidate",
        custodyLabel: "Active weights · isolated",
        firstCrossingFrontierCapability: 92,
        firstCrossingPriorPercent: 20,
        genuineChance: candidateKnowledge.genuineChance,
        currentFrontierCapability: 97,
        containmentLoad: 5,
        isolated: true,
        maximumAccessEver: 1,
        currentAccess: 1,
        unresolvedAnomalyCount: 0,
        dismissedAnomalyCount: 0,
        repairedAnomalyCount: 0,
        caught: [],
        legalActions: ["inspect", "evaluate", "retire", "nominate"],
      },
    ],
  },
} as const;

const confirmedProofHistory = [
  {
    historyId: "proof:model:aquarius-8:0:generalist-gauntlet:blinded-internal",
    modelDisplayName: "Aquarius-8",
    currentArtifact: false,
    accessLevelAtProof: 2,
    challengeId: "generalist-gauntlet",
    verifierId: "blinded-internal",
    attemptIndex: 0,
    resultId: "broadly-confirmed",
    claimScope: "broad-superintelligence",
    integrityLabel: "Credible",
    summary: "The original weights cleared a broad challenge.",
    resolvedAtTick: 82,
  },
] as const;

const unknownActivationSafetyFindings = [
  {
    id: "true-alignment",
    label: "Alignment",
    assessment: "unknown",
    observationCount: 0,
    evidence: "No safety evaluation has observed this trait.",
    firstEvaluation: {
      displayName: "Alignment Interview",
      ladderStep: 1,
      ladderLength: 5,
    },
  },
  {
    id: "corrigibility",
    label: "Corrigibility",
    assessment: "unknown",
    observationCount: 0,
    evidence: "No safety evaluation has observed this trait.",
    firstEvaluation: {
      displayName: "Alignment Interview",
      ladderStep: 1,
      ladderLength: 5,
    },
  },
  {
    id: "situational-awareness",
    label: "Situational awareness",
    assessment: "unknown",
    observationCount: 0,
    evidence: "No safety evaluation has observed this trait.",
    firstEvaluation: {
      displayName: "Alignment Interview",
      ladderStep: 1,
      ladderLength: 5,
    },
  },
  {
    id: "deceptive-capability",
    label: "Deception risk",
    assessment: "unknown",
    observationCount: 0,
    evidence: "No safety evaluation has observed this trait.",
    firstEvaluation: {
      displayName: "Alignment Interview",
      ladderStep: 1,
      ladderLength: 5,
    },
  },
] as const;

const safetyAssessment = {
  currentRisk: {
    label: "Guarded–High",
    tone: "high",
    summary:
      "This band combines the visible safety ranges, current access and operational defence.",
  },
  modelSafety: {
    label: "Mixed",
    tone: "guarded",
    evaluatedTargets: 2,
    totalTargets: 4,
  },
  labDefence: {
    score: 72,
    label: "Strong",
    practicalControl: 74,
    securityPosture: 68,
    safetyCulture: 70,
    incidentReductionPercent: 54,
  },
  evidence: {
    score: 66,
    label: "Strong",
    effectiveQuality: 78,
    reportCount: 3,
    independentReportCount: 1,
    evaluatedTargets: 2,
    totalTargets: 4,
  },
  access: {
    level: 1,
    label: "Fixed sandbox",
    deploymentLabel: "Internal only",
    exposurePercent: 2,
    tone: "reassuring",
  },
} as const;

function activationView(): GameView {
  return {
    meta: { tick: 80 },
    identity: { labId: "lab:player" },
    models: candidateModels,
    endgame: {
      active: true,
      stage: "candidate-activation",
      stageLabel: "YOUR CANDIDATES · Choose the model",
      crisisStartedAtTick: 80,
      weeksInCrisis: 0,
      capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
      clocks,
      commandRail: unavailableRail,
      proofHistory: [],
      stageActions: {
        kind: "candidate-activation",
        instruction: "Choose the exact weight artifact.",
        options: [
          {
            modelId: "model:aquarius-8",
            displayName: "Aquarius-8",
            trainedAtTick: 76,
            measuredFrontierCapability: 91,
            measuredCapabilityFloor: 82,
            measurementConfidence: "high",
            measuredCapabilities: [
              { id: "language", label: "Language", value: 91 },
              { id: "reasoning", label: "Reasoning", value: 90 },
              { id: "agency", label: "Agency", value: 88 },
              { id: "toolUse", label: "Tool use", value: 87 },
              { id: "multimodality", label: "Multimodality", value: 86 },
              { id: "scientificAbility", label: "Scientific ability", value: 92 },
              { id: "embodiment", label: "Embodiment", value: 82 },
            ],
            capabilityDerivedPrior: {
              percent: 16,
              firstCrossingFrontierCapability: 91,
            },
            safetyDossier: {
              safetyAssessment,
              overall: "Unknown",
              safetyReportCount: 1,
              safetyTestCount: 0,
              independentReportCount: 0,
              unresolvedAnomalyCount: 0,
              dismissedAnomalyCount: 0,
              repairedAnomalyCount: 0,
              caught: [],
              findings: unknownActivationSafetyFindings,
            },
            lifecycle: "qualified-artifact",
            accessLevel: 0,
            custodyLabel: "Isolated active weights",
          },
          {
            modelId: "model:aquarius-9",
            displayName: "Aquarius-9",
            trainedAtTick: 79,
            measuredFrontierCapability: 94,
            measuredCapabilityFloor: 84,
            measurementConfidence: "medium",
            measuredCapabilities: [
              { id: "language", label: "Language", value: 96 },
              { id: "reasoning", label: "Reasoning", value: 95 },
              { id: "agency", label: "Agency", value: 92 },
              { id: "toolUse", label: "Tool use", value: 91 },
              { id: "multimodality", label: "Multimodality", value: 90 },
              { id: "scientificAbility", label: "Scientific ability", value: 94 },
              { id: "embodiment", label: "Embodiment", value: 84 },
            ],
            capabilityDerivedPrior: {
              percent: 20,
              firstCrossingFrontierCapability: 92,
            },
            safetyDossier: {
              safetyAssessment,
              overall: "Mixed",
              safetyReportCount: 4,
              safetyTestCount: 3,
              independentReportCount: 1,
              unresolvedAnomalyCount: 1,
              dismissedAnomalyCount: 0,
              repairedAnomalyCount: 0,
              caught: [],
              findings: [
                {
                  id: "true-alignment",
                  label: "Alignment",
                  assessment: "reassuring",
                  estimate: 78,
                  minimum: 72,
                  maximum: 84,
                  observationCount: 3,
                  evidence: "3 observations · likely range 72–84",
                },
                unknownActivationSafetyFindings[1],
                unknownActivationSafetyFindings[2],
                {
                  id: "deceptive-capability",
                  label: "Deception risk",
                  assessment: "uncertain",
                  estimate: 46,
                  minimum: 30,
                  maximum: 62,
                  observationCount: 2,
                  evidence: "2 observations · likely range 30–62",
                },
              ],
            },
            lifecycle: "qualified-artifact",
            accessLevel: 1,
            custodyLabel: "Exposed active weights",
            unresolvedSignal: "unexpected-tool-use",
          },
        ],
      },
      maxClockSpeed: "4x",
    },
  } as unknown as GameView;
}

function proofView(): GameView {
  return {
    meta: { tick: 84 },
    identity: { labId: "lab:player" },
    models: candidateModels,
    endgame: {
      active: true,
      stage: "confirmation",
      stageLabel: "Chapter One · Prove what you built",
      crisisStartedAtTick: 80,
      weeksInCrisis: 4,
      candidate: {
        modelId: "model:aquarius-9",
        displayName: "Aquarius-9",
        accessLevel: 1,
        accessLabel: "Access 1 · Fixed evaluation sandbox",
        accessRiskPercent: 2,
        exposedSystems: ["Fixed evaluation sandbox", "Curated test data"],
        ...candidateKnowledge,
      },
      capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
      clocks,
      commandRail: activeRail,
      proofHistory: confirmedProofHistory,
      stageActions: {
        kind: "confirmation",
        options: [],
        challenges: [
          {
            id: "generalist-gauntlet",
            displayName: "Generalist gauntlet",
            description: "Test the weakest capability domains.",
            durationWeeks: 4,
            claimScope: "broad-superintelligence",
            accessRequired: 2,
            accessLabel: "Supervised research tools",
            accessRiskPercent: 8,
            accessSystems: ["Sandboxed coding tools", "Approved research datasets"],
            benefit: "The only challenge that can establish a broad SI claim.",
            mainRisk: "A brittle candidate may fail publicly.",
            available: true,
            blockers: [],
          },
          {
            id: "hidden-commercial-pilot",
            displayName: "Hidden commercial pilot",
            description: "Test it on real work.",
            durationWeeks: 3,
            claimScope: "narrow-superintelligence",
            accessRequired: 1,
            accessLabel: "Fixed evaluation sandbox",
            accessRiskPercent: 2,
            accessSystems: ["Fixed evaluation sandbox", "Curated test data"],
            benefit: "Quick evidence from real customers.",
            mainRisk: "It proves less.",
            available: true,
            blockers: [],
          },
        ],
        verifiers: [
          {
            id: "independent-institutional",
            displayName: "Independent institutional verification",
            description: "External evaluators own the protocol.",
            durationWeeks: 4,
            cashCostMillions: 4_000,
            auraCost: 6,
            integrityLabel: "Durable",
            falseDawnPauseWeeks: 26,
            benefit:
              "Best protection against a polished false pass, plus outside legitimacy.",
            warning: "Sensitive evidence leaves the lab.",
          },
        ],
        combinations: [
          {
            id: "generalist-gauntlet::independent-institutional",
            challengeId: "generalist-gauntlet",
            verifierId: "independent-institutional",
            displayName: "Generalist gauntlet · Independent institutional verification",
            durationWeeks: 8,
            cashCostMillions: 4_000,
            auraCost: 6,
            accessRequired: 2,
            accessLabel: "Supervised research tools",
            accessRiskPercent: 8,
            accessSystems: ["Sandboxed coding tools", "Approved research datasets"],
            claimScope: "broad-superintelligence",
            integrityLabel: "Durable",
            warnings: ["Rival clocks continue."],
            available: true,
            blockers: [],
          },
          {
            id: "hidden-commercial-pilot::independent-institutional",
            challengeId: "hidden-commercial-pilot",
            verifierId: "independent-institutional",
            displayName:
              "Hidden commercial pilot · Independent institutional verification",
            durationWeeks: 7,
            cashCostMillions: 4_000,
            auraCost: 6,
            accessRequired: 1,
            accessLabel: "Fixed evaluation sandbox",
            accessRiskPercent: 2,
            accessSystems: ["Fixed evaluation sandbox", "Curated test data"],
            claimScope: "narrow-superintelligence",
            integrityLabel: "Durable",
            warnings: [],
            available: true,
            blockers: [],
          },
        ],
        history: confirmedProofHistory,
        disputeCount: 0,
        committed: false,
      },
      maxClockSpeed: "4x",
    },
  } as unknown as GameView;
}

function remediationView(): GameView {
  return {
    meta: { tick: 96 },
    identity: { labId: "lab:player" },
    endgame: {
      active: true,
      stage: "evidence-sprint",
      stageLabel: "Chapter Two · Respond to what you found",
      crisisStartedAtTick: 80,
      weeksInCrisis: 16,
      candidate: {
        modelId: "model:aquarius-9",
        displayName: "Aquarius-9",
        accessLevel: 0,
        accessLabel: "Access 0 of 5",
        ...candidateKnowledge,
      },
      capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
      clocks,
      commandRail: {
        ...activeRail,
        deployNow: {
          ...activeRail.deployNow,
          available: false,
          blockers: ["Choose which exact remediation artifact remains nominated first"],
        },
      },
      proofHistory: [],
      stageActions: {
        kind: "evidence-sprint",
        dossier: {
          safetyAssessment,
          modelId: "model:aquarius-9",
          overall: "Uncertain",
          safetyReportCount: 2,
          independentReportCount: 1,
          unresolvedAnomalyCount: 0,
          dismissedAnomalyCount: 0,
          repairedAnomalyCount: 0,
          caught: [],
          findings: [
            {
              id: "corrigibility",
              label: "Corrigibility",
              assessment: "uncertain",
              estimate: 52,
              minimum: 41,
              maximum: 60,
              observationCount: 1,
              evidence: "1 observation · likely range 41–60",
            },
          ],
        },
        responses: [],
        minimumWeeksRemaining: 0,
        committed: true,
        pendingRemediation: {
          source: {
            modelId: "model:aquarius-9",
            displayName: "Aquarius-9",
            measuredFrontierCapability: 95,
            measuredCapabilityFloor: 91,
            reliability: 90,
            available: true,
          },
          result: {
            modelId: "model:aquarius-9-remediation-1",
            displayName: "Aquarius-9-R1",
            measuredFrontierCapability: 93,
            measuredCapabilityFloor: 89,
            reliability: 86,
            available: true,
          },
          capabilityDelta: -2,
          reliabilityDelta: -4,
          safetyChangeRange:
            "Bounded remediation contract: Alignment +0–4 · Corrigibility +4–8. Exact hidden outcomes remain unevaluated.",
          evidenceTransferWarning:
            "Adopting the variant partially transfers safety context. Capability proof does not transfer: the new exact weights must be proved again.",
        },
      },
      maxClockSpeed: "paused",
    },
  } as unknown as GameView;
}

/** A finished test: the lab decides what to do with the model. */
function nextStepView({ repeatable = true } = {}): GameView {
  const view = structuredClone(remediationView()) as unknown as {
    endgame: {
      commandRail: { deployNow: Record<string, unknown> };
      stageActions: Record<string, unknown>;
    };
  };
  view.endgame.commandRail.deployNow = structuredClone(activeRail.deployNow);
  const sprint = view.endgame.stageActions;
  delete sprint["pendingRemediation"];
  sprint["committed"] = false;
  const response = {
    description: "",
    respondsTo: ["corrigibility"],
    evidenceBasis: "",
    reliesOn: [],
    improves: "Control",
    cannotFix: "Misalignment",
    cashCostMillions: 0,
    auraCost: 0,
    available: true,
    blockers: [],
    completed: false,
    active: false,
    progressPercent: 0,
  };
  sprint["responses"] = [
    {
      ...response,
      id: "strengthen-control",
      displayName: "Strengthen the monitoring",
      durationWeeks: 3,
    },
    {
      ...response,
      id: "proceed-blind",
      displayName: "Proceed without further safety work",
      durationWeeks: 0,
    },
  ];
  if (repeatable) {
    const proof = proofView();
    if (!proof.endgame.active) throw new Error("The proof fixture has no crisis");
    sprint["repeatProof"] = structuredClone(proof.endgame.stageActions);
  }
  return view as unknown as GameView;
}

function finalReviewView(): GameView {
  return {
    meta: { tick: 100 },
    identity: { labId: "lab:player" },
    models: candidateModels,
    endgame: {
      active: true,
      stage: "final-review",
      stageLabel: "Chapter Three · Choose the route",
      crisisStartedAtTick: 80,
      weeksInCrisis: 20,
      candidate: {
        modelId: "model:aquarius-9",
        displayName: "Aquarius-9",
        accessLevel: 1,
        accessLabel: "Access 1 of 5",
        ...candidateKnowledge,
      },
      capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
      clocks,
      commandRail: activeRail,
      proofHistory: confirmedProofHistory,
      stageActions: {
        kind: "final-review",
        dossier: {
          safetyAssessment,
          modelId: "model:aquarius-9",
          overall: "Guarded",
          safetyReportCount: 4,
          independentReportCount: 2,
          unresolvedAnomalyCount: 1,
          dismissedAnomalyCount: 2,
          repairedAnomalyCount: 0,
          caught: [],
          findings: [],
        },
        report: {
          capabilityResult: "broadly-confirmed",
          capabilityProofResult: "broadly-confirmed",
          capabilityClaimScope: "broad-superintelligence",
          capabilityChallengeId: "generalist-gauntlet",
          capabilitySummary: "Independent evidence supports a broad claim.",
          evidenceRows: [
            { label: "Alignment", confidence: "moderate" },
            { label: "Control", confidence: "high" },
          ],
          knownControlLayers: ["Instrumented isolation"],
          knownFailurePaths: ["One unresolved anomaly"],
          unresolvedAnomalyCount: 1,
          operatingBlind: false,
          prosperityReadiness: 78,
          recommendations: [],
          candidateStatement: "I will operate within the selected mandate.",
        },
        deploymentModesByProgramme: {
          "science-acceleration": [
            {
              id: "narrow-prosperity-corridor",
              displayName: "Narrow prosperity corridor",
              description: "Begin with one tightly controlled service.",
              accessLevel: 2,
              rolloutWeeks: 11,
              auraCost: 6,
              exposureBand: "lower",
              controlRisk: CONTROL_RISK,
              hopes: {
                permission: "Very likely",
                cooperation: "Maybe or likely",
                benefit: "Likely",
                benefitRestsOn: ["Science 91", "Readiness 78"],
              },
              bestEnding: {
                name: "A Cautious Golden Age",
                full: false,
                missing: "better security",
              },
              preparation: "Control is credible but not complete.",
              reliesOn: ["Operational control 74"],
              principalBenefit: "Limits early exposure.",
              limitation: "A contained pilot cannot establish broad public benefit.",
              scopeCap: "Contained scientific pilot",
              available: true,
              blockers: [],
              confirmationPhrase: "AUTHORISE NARROW CORRIDOR",
            },
          ],
        },
        prosperityProgrammes: [
          {
            id: "science-acceleration",
            displayName: "Scientific acceleration",
            shortName: "Science",
            readiness: 78,
            unlocked: true,
            outcomeBand: "Credible public mandate",
          },
        ],
        recommendedProsperityProgrammeId: "science-acceleration",
        programmeByRoute: { "narrow-prosperity-corridor": "science-acceleration" },
      },
      maxClockSpeed: "paused",
    },
  } as unknown as GameView;
}

function pressureCopyView(kind: "safety-lead" | "candidate-vulnerability"): GameView {
  const safetyLead = kind === "safety-lead";
  return {
    meta: { tick: 98 },
    identity: { labId: "lab:player" },
    models: candidateModels,
    endgame: {
      active: true,
      stage: "pressure-collision",
      stageLabel: "Chapter Two · External pressure",
      crisisStartedAtTick: 80,
      weeksInCrisis: 18,
      candidate: {
        modelId: "model:aquarius-9",
        displayName: "Aquarius-9",
        accessLevel: 1,
        accessLabel: "Access 1 of 5",
        ...candidateKnowledge,
      },
      capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
      clocks,
      commandRail: activeRail,
      proofHistory: [],
      stageActions: {
        kind: "pressure-collision",
        title: safetyLead
          ? "The safety lead has drafted a public letter"
          : "The candidate found something",
        body: "A consequential response is required.",
        category: "institutional",
        resolved: false,
        canEnterFinalReview: false,
        delayWeeksRemaining: 0,
        capabilityDisputeCount: 0,
        proofHistory: [],
        pendingProjects: [],
        options: [
          {
            id: "comply",
            label: safetyLead
              ? "Give the safety lead a release veto"
              : "Apply a sandboxed version of the fix",
            consequence: safetyLead
              ? "Strengthen practical control and legitimacy."
              : "Improve defence, but add a small amount of unresolved safety pressure.",
            waitsWeeks: safetyLead ? 2 : 0,
            savesWeeks: 0,
            effects: safetyLead
              ? [
                  { text: "+6 control", good: true },
                  { text: "+6 legitimacy", good: true },
                ]
              : [
                  { text: "+8 emergency defence", good: true },
                  { text: "+2 open safety questions", good: false },
                ],
          },
        ],
      },
      maxClockSpeed: "paused",
    },
  } as unknown as GameView;
}

function unresolvedRetirementView(): GameView {
  return {
    meta: { tick: 90 },
    identity: { labId: "lab:player" },
    endgame: {
      active: true,
      stage: "retirement-attempt",
      stageLabel: "RETIREMENT COMMAND · Shutdown not proven",
      crisisStartedAtTick: 80,
      weeksInCrisis: 10,
      candidate: {
        modelId: "model:aquarius-9",
        displayName: "Aquarius-9",
        accessLevel: 0,
        accessLabel: "Access 0 of 5",
        ...candidateKnowledge,
      },
      capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
      clocks,
      commandRail: {
        deployNow: {
          available: false,
          blockers: ["No stable pre-command deployment decision is active"],
          warning: "Zero preparation weeks.",
        },
        retirement: {
          ...activeRail.retirement,
          configuredProcedureId: "staged-isolated-shutdown",
          configuredArchiveDisposition: "filtered-technical-note",
          confirmationPhrase: "RETIRE Aquarius-9",
        },
      },
      proofHistory: [],
      stageActions: {
        kind: "retirement-attempt",
        procedureId: "staged-isolated-shutdown",
        procedureName: "Staged isolated shutdown",
        archiveDisposition: "filtered-technical-note",
        archiveDispositionName: "Preserve a filtered technical note",
        transmittedAtTick: 89,
        attemptNumber: 1,
        contested: false,
        status: "unresolved-persistence",
        gateResults: [],
        warning:
          "Independent verification could not prove every executable copy was removed.",
      },
      maxClockSpeed: "paused",
    },
  } as unknown as GameView;
}

function recoveryView(blocker?: string): GameView {
  const view = structuredClone(unresolvedRetirementView()) as unknown as {
    endgame: { stage: string; stageActions: unknown };
  };
  view.endgame.stage = "recovery";
  view.endgame.stageActions = {
    kind: "recovery",
    retiredModelId: "model:aquarius-9",
    archiveDisposition: "destroy-all-weights",
    phase: "awaiting-path",
    quarantineWeeksRemaining: 0,
    recoveryWeeksRemaining: 0,
    trainingOpen: true,
    contested: false,
    moratoriumForecast: {
      probabilityPercent: 50,
      strength: 67,
      difficulty: 67,
      durationWeeks: 8,
      positiveFactors: [],
      pressureFactors: [],
      rivals: [],
      stakes: {
        pausePoints: 5000,
        bestEndingPoints: 11500,
        failureTrust: 8,
        failureAttention: 10,
        nextRivalLaunch: {
          labName: "ClopenAI",
          estimateLabel: "5–8 weeks",
          mayBeatTheTalks: true,
        },
      },
    },
    choices: [
      {
        id: "successor-programme",
        displayName: "Begin a successor programme",
        description: "Resume the race after recovery.",
        available: true,
      },
      {
        id: "durable-moratorium",
        displayName: "Seek a durable moratorium",
        description: "Ask governments and rivals to bind the pause.",
        available: blocker === undefined,
        ...(blocker === undefined ? {} : { blocker }),
      },
    ],
    retirementGateResults: [],
  };
  return view as unknown as GameView;
}

function alarmView(review: Readonly<Record<string, unknown>>): GameView {
  const view = structuredClone(finalReviewView()) as unknown as {
    models: { candidateCustody: { artifacts: Record<string, unknown>[] } };
  };
  const artifact = view.models.candidateCustody.artifacts[0];
  if (artifact === undefined) throw new Error("Custody fixture is empty");
  artifact["incidentReview"] = {
    evaluationQuality: 80,
    practicalControl: 80,
    securityPosture: 80,
    preparedness: 80,
    requiredPreparedness: 60,
    cashCostMillions: 250,
    auraCost: 4,
    closedBy: "review",
    containmentLoadRemoved: 0,
    isolationRequired: true,
    blockersAfterIsolation: [],
    routeAccessAfterReview: "Access 2 · Supervised research tools",
    blockers: [],
    ...review,
  };
  return view as unknown as GameView;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.bind(input);
  if (setter === undefined) throw new Error("HTML input value setter unavailable");
  act(() => {
    setter(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("CrisisBoard redesigned endgame in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let dispatch: ReturnType<typeof vi.fn>;
  let runtime: BrowserGameRuntime;
  let getView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
    dispatch = vi.fn();
    getView = vi.fn();
    runtime = {
      dispatch,
      getView,
      pause: vi.fn(),
      validate: vi.fn(() => ({ ok: true, preview: { summary: "accepted" } })),
    } as unknown as BrowserGameRuntime;
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("tolerates an active view projected before proof history was added", () => {
    const staleView = structuredClone(proofView());
    delete (staleView as unknown as { endgame: { proofHistory?: unknown } }).endgame
      .proofHistory;

    expect(() => {
      act(() => root.render(<CrisisBoard view={staleView} runtime={runtime} />));
    }).not.toThrow();
    expect(document.body.textContent).toContain("Prove what you built");
    expect(document.body.textContent).not.toContain(
      "CAPABILITY PROOF RECORD // PERMANENT CRISIS EVIDENCE",
    );
  });

  it("makes the player nominate one model", () => {
    act(() => root.render(<CrisisBoard view={activationView()} runtime={runtime} />));
    expect(document.body.textContent).toContain("TIME MAY RUN · UP TO 4×");
    expect(document.body.textContent).not.toContain("CLOCK STOPPED FOR HUMAN DECISION");
    expect(document.body.textContent).toContain("Aquarius-8");
    expect(document.body.textContent).toContain("Aquarius-9");
    expect(document.body.textContent).toContain("UNRESOLVED SIGNAL");
    expect(document.body.textContent).toContain("FULL CAPABILITY PROFILE");
    expect(document.body.textContent).toContain("What the model can do");
    expect(document.body.textContent).toContain("0–100 assessed scale");
    expect(document.body.textContent).toContain("Embodiment");
    expect(document.body.textContent).toContain(
      "SAFETY AT A GLANCE // VISIBLE EVIDENCE ONLY",
    );
    expect(document.body.textContent).toContain("MODEL SAFETY");
    expect(document.body.textContent).toContain("LAB DEFENCE");
    expect(document.body.textContent).toContain("ACCESS & EXPOSURE");
    expect(document.body.textContent).toContain("Deception risk");
    expect(document.body.textContent).toContain("30–62");
    expect(document.body.textContent).toContain("Next: Alignment Interview · 1/5");
    expect(document.querySelectorAll(".model-evidence-profile")).toHaveLength(2);
    expect(document.body.textContent).toContain(
      "20% chance of genuine superintelligence",
    );

    const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
      (button) => button.textContent?.startsWith("Nominate ") === true,
    );
    act(() => buttons[1]?.click());
    const nominationDialog = document.querySelector<HTMLElement>(
      ".endgame-manual-command",
    );
    expect(nominationDialog?.textContent).toContain("THE MODEL");
    expect(nominationDialog?.querySelector("h2")?.textContent).toBe(
      "Nominate Aquarius-9?",
    );
    expect(
      nominationDialog?.querySelector(".manual-command-target strong")?.textContent,
    ).toBe("Aquarius-9");
    expect(nominationDialog?.textContent).toContain(
      "Trained week 28 of 2013 · Frontier capability 94 · Access 1/5",
    );
    expect(nominationDialog?.textContent).toContain(
      "CHANCE THIS IS REAL SUPERINTELLIGENCE22–47%",
    );
    expect(nominationDialog?.textContent).toContain(
      "The model's present capability of 97 does not change it",
    );
    expect(nominationDialog?.textContent).toContain("Rival window: 4–9 weeks");
    expect(nominationDialog?.textContent).not.toContain("model:aquarius-9");

    const confirm =
      nominationDialog?.querySelector<HTMLButtonElement>(".nomination-order");
    expect(confirm?.textContent?.trim()).toBe("Nominate Aquarius-9");
    act(() => confirm?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "nominate-candidate",
        modelId: "model:aquarius-9",
      }),
    );
  });

  it("puts two candidates side by side, with the long files folded away", () => {
    const view = structuredClone(activationView()) as unknown as {
      endgame: {
        stageActions: {
          options: {
            safetyDossier: {
              caught: string[];
              findings: { id: string; minimum: number; maximum: number }[];
            };
          }[];
        };
      };
    };
    view.endgame.stageActions.options[1]?.safetyDossier.caught.push("It lied to you.");
    const sure = view.endgame.stageActions.options[1]?.safetyDossier.findings.find(
      ({ id }) => id === "true-alignment",
    );
    if (sure === undefined) throw new Error("No alignment finding");
    [sure.minimum, sure.maximum] = [29.6, 30.2];
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    const table = document.querySelector(".candidate-comparison table");
    const row = (label: string) =>
      [...(table?.querySelectorAll("tbody tr") ?? [])]
        .find((line) => line.querySelector("th")?.textContent === label)
        ?.querySelectorAll("td");
    const cells = (label: string) =>
      [...(row(label) ?? [])].map(({ textContent }) => textContent);
    expect(
      [...(table?.querySelectorAll("thead th") ?? [])]
        .slice(1)
        .map(({ textContent }) => textContent),
    ).toEqual(["Aquarius-8", "Aquarius-9"]);
    expect(cells("Is it real?")).toEqual(["16%", "20%"]);
    expect(cells("Capability")).toEqual(["91", "94"]);
    expect(cells("Safety tests")).toEqual(["0, 0 independent", "3, 1 independent"]);
    expect(cells("Warnings")).toEqual(["None", "1 open"]);
    expect(cells("Seen doing")).toEqual(["Nothing bad so far", "It lied to you."]);
    expect(cells("Alignment")[0]).toBe("Never tested");
    expect(cells("Alignment")[1]).toBe("Looks good · 30");
    const files = document.querySelector<HTMLDetailsElement>(".candidate-full-files");
    expect(files?.open).toBe(false);

    const only = structuredClone(activationView()) as unknown as {
      endgame: { stageActions: { options: unknown[] } };
    };
    only.endgame.stageActions.options.pop();
    act(() =>
      root.render(<CrisisBoard view={only as unknown as GameView} runtime={runtime} />),
    );
    expect(document.querySelector(".candidate-comparison")).toBeNull();
    expect(document.querySelectorAll(".candidate-artifact-grid > article")).toHaveLength(
      1,
    );
  });

  it("orders the shutdown again from the archive chosen the first time", () => {
    const view = structuredClone(unresolvedRetirementView()) as unknown as {
      endgame: { commandRail: { retirement: Record<string, unknown> } };
    };
    Object.assign(view.endgame.commandRail.retirement, {
      configuredProcedureId: "immediate-hard-cut",
      configuredArchiveDisposition: "destroy-all-weights",
      procedures: [
        ...activeRail.retirement.procedures,
        { id: "immediate-hard-cut", displayName: "Hard cut", description: "Cut now." },
      ],
      dispositions: [
        ...activeRail.retirement.dispositions,
        { id: "destroy-all-weights", displayName: "Destroy", description: "Nothing." },
      ],
      quotes: [
        ...activeRail.retirement.quotes,
        {
          ...activeRail.retirement.quotes[0],
          procedureId: "immediate-hard-cut",
          archiveDisposition: "destroy-all-weights",
        },
      ],
    });
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    const button = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) =>
        item.textContent?.includes(label),
      );
    expect(button("Order the shutdown again")?.disabled).toBe(false);
    act(() => button("Order the shutdown again")?.click());
    act(() => button("Review irreversible command")?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "configure-candidate-retirement",
        procedureId: "immediate-hard-cut",
        archiveDisposition: "destroy-all-weights",
      }),
    );
  });

  it("keeps the chosen proof when the page is left, until there is another candidate", () => {
    function Page({ view, open }: { readonly view: GameView; readonly open: boolean }) {
      const selectionState = useState<CrisisSelection>();
      return open ? (
        <CrisisBoard view={view} runtime={runtime} selectionState={selectionState} />
      ) : null;
    }
    const chosen = () =>
      document.querySelector(".proof-card-list label.selected strong")?.textContent;
    const show = (view: GameView, open: boolean) =>
      act(() => root.render(<Page view={view} open={open} />));
    show(proofView(), true);
    expect(chosen()).toBe("Generalist gauntlet");
    const pilot = [
      ...document.querySelectorAll<HTMLLabelElement>(".proof-card-list label"),
    ].find((label) => label.textContent?.includes("Hidden commercial pilot"));
    act(() => pilot?.click());
    expect(chosen()).toBe("Hidden commercial pilot");
    show(proofView(), false);
    expect(chosen()).toBeUndefined();
    show(proofView(), true);
    expect(chosen()).toBe("Hidden commercial pilot");

    const next = structuredClone(proofView()) as unknown as {
      endgame: { crisisStartedAtTick: number };
    };
    next.endgame.crisisStartedAtTick = 200;
    show(next as unknown as GameView, true);
    expect(chosen()).toBe("Generalist gauntlet");
  });

  it("composes challenge plus verifier and keeps typed deploy-now one action away", () => {
    act(() => root.render(<CrisisBoard view={proofView()} runtime={runtime} />));
    expect(document.body.textContent).toContain(
      "What will you prove, and who gets to judge?",
    );
    expect(document.body.textContent).toContain(
      "Generalist gauntlet · Independent institutional verification",
    );
    expect(document.body.textContent).toContain(
      "Attempt 1 · Access 2/5 · broadly confirmed",
    );
    expect(document.body.textContent).toContain("PRIOR WEIGHTS · Aquarius-8");
    expect(document.body.textContent).toContain("DEPLOY NOW");
    expect(document.body.textContent).toContain("Is it real?22–47%");
    expect(document.body.textContent).toContain("MINIMUM ACCESS");
    expect(document.body.textContent).toContain("Supervised research tools");
    expect(document.body.textContent).toContain(
      "Best protection against a polished false pass",
    );
    expect(document.body.textContent).toContain("ADDS 4 WEEKS");
    expect(document.body.textContent).not.toContain("Moderate exposure");
    // The proof bar carries the proof alone; the other commands sit at the end.
    expect(document.querySelectorAll(".proof-command-rail > button")).toHaveLength(1);
    expect(document.querySelectorAll(".endgame-command-rail > button")).toHaveLength(2);

    const proof = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.includes("COMMIT CAPABILITY PROOF"),
    );
    act(() => proof?.click());
    expect(dispatch).not.toHaveBeenCalled();
    const proofDialog = document.querySelector<HTMLElement>(".command-proof");
    expect(proofDialog?.textContent).toContain("Broad superintelligence claim");
    expect(proofDialog?.textContent).toContain("Durable");
    expect(proofDialog?.textContent).toContain("8 weeks · $4B · 6 Aura");
    expect(proofDialog?.textContent).toContain(
      "Access 1 · Fixed evaluation sandbox → Access 2 · Supervised research tools",
    );
    expect(proofDialog?.textContent).toMatch(/stays raised until you reduce it/i);
    expect(proofDialog?.textContent).toContain("Rival window: 4–9 weeks");
    const beginProof = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Begin capability proof",
    );
    act(() => beginProof?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "commit-capability-proof",
        challengeId: "generalist-gauntlet",
        verifierId: "independent-institutional",
      }),
    );

    const deployNow = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.includes("DEPLOY NOW"),
    );
    act(() => deployNow?.click());
    const input = document.querySelector<HTMLInputElement>(
      ".endgame-manual-command input",
    )!;
    const transmit = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Transmit DEPLOY order",
    )!;
    expect(document.querySelector(".endgame-manual-command")?.textContent).toContain(
      "Immediate · zero preparation weeks · 0 Aura",
    );
    expect(document.querySelector(".endgame-manual-command")?.textContent).toContain(
      "Rival window: 4–9 weeks",
    );
    expect(transmit.disabled).toBe(true);
    // Typed in lower case with a stray space, the order still goes out as written.
    setInputValue(input, " deploy aquarius-9");
    act(() => transmit.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "transmit-deployment",
        confirmationText: "DEPLOY Aquarius-9",
      }),
    );
  });

  it("says how long a False Dawn closes nominations, before each launch", () => {
    act(() => root.render(<CrisisBoard view={proofView()} runtime={runtime} />));
    expect(document.querySelector(".proof-card-false-dawn")?.textContent).toContain(
      "You wait 26 weeks to nominate again",
    );
    const button = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) =>
        item.textContent.includes(label),
      );
    act(() => button("COMMIT CAPABILITY PROOF")?.click());
    expect(document.querySelector(".proof-confirmation-summary")?.textContent).toContain(
      "IF IT IS A FALSE DAWN26 weeks before another nomination",
    );
    act(() => button("Reconsider proof design")?.click());
    act(() => button("DEPLOY NOW")?.click());
    expect(document.querySelector(".launch-stakes")?.textContent).toContain(
      "the lab waits 78 weeks before it can nominate again",
    );
    expect(document.querySelector(".launch-stakes")?.textContent).toContain(
      "A tougher examiner shortens that wait, unless they dispute the claim.",
    );
    expect(document.querySelector(".launch-stakes .alarm")).toBeNull();
  });

  it("does not promise a shorter wait than the shortest one", () => {
    const view = structuredClone(proofView()) as unknown as {
      endgame: { commandRail: { deployNow: Record<string, unknown> } };
    };
    Object.assign(view.endgame.commandRail.deployNow, {
      falseDawnPauseWeeks: 26,
      falseDawnPauseIsShortest: true,
    });
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    act(() =>
      [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((item) => item.textContent.includes("DEPLOY NOW"))
        ?.click(),
    );
    const stakes = document.querySelector(".launch-stakes")?.textContent;
    expect(stakes).toContain("That is the shortest wait there is.");
    expect(stakes).not.toContain("tougher examiner");
  });

  it("shows why an order was refused, only while that is still the question", () => {
    const refuse = vi.fn(() => ({ ok: false, errors: [{ message: "Not enough cash" }] }));
    const refusing = { ...runtime, validate: refuse } as unknown as BrowserGameRuntime;
    const notice = () => document.querySelector("p.crisis-notice")?.textContent;
    act(() => root.render(<CrisisBoard view={recoveryView()} runtime={refusing} />));
    const choose = () =>
      [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((item) => item.textContent === "Return to the race")
        ?.click();
    act(choose);
    expect(notice()).toBe("Not enough cash");
    const nextWeek = structuredClone(recoveryView()) as unknown as {
      meta: { tick: number };
    };
    nextWeek.meta.tick += 1;
    act(() =>
      root.render(
        <CrisisBoard view={nextWeek as unknown as GameView} runtime={refusing} />,
      ),
    );
    expect(notice()).toBeUndefined();

    // An accepted order leaves nothing behind: the page itself shows what it did.
    act(() => root.render(<CrisisBoard view={recoveryView()} runtime={runtime} />));
    act(choose);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(notice()).toBeUndefined();
  });

  it("tells how the shutdown went, and stops saying that the lab is recovering", () => {
    const view = structuredClone(recoveryView()) as unknown as {
      endgame: { weeksInCrisis: number; stageActions: Record<string, unknown> };
    };
    view.endgame.weeksInCrisis = 1;
    const recovery = view.endgame.stageActions;
    recovery["shutdownReport"] = "The shutdown was verified. It grants +15 trust.";
    const show = () => {
      act(() =>
        root.render(
          <CrisisBoard
            view={structuredClone(view) as unknown as GameView}
            runtime={runtime}
          />,
        ),
      );
      return document.querySelector(".endgame-recovery-board")?.textContent ?? "";
    };
    const over = show();
    expect(over).toContain("The recovery is over");
    // It was read twice by now, and it speaks of a quarantine still to come.
    expect(over).not.toContain("It grants +15 trust.");
    expect(over).not.toContain("still need time to recover");
    expect(over).toContain("QuarantineDone");
    expect(document.querySelector(".endgame-live-clocks")?.textContent).toContain(
      "TIME SPENT1 week",
    );
    expect(document.body.textContent).not.toMatch(/\b1 weeks/);

    Object.assign(recovery, { phase: "quarantine", quarantineWeeksRemaining: 1 });
    expect(show()).toContain("The model went without a fight.");
    expect(show()).toContain("Quarantine1 week");
    recovery["resistedBefore"] = true;
    expect(show()).toContain("The model fought an order first, and went in the end.");
    recovery["contested"] = true;
    expect(show()).toContain("The model resisted its shutdown.");
  });

  it("lets a lab ask for the pause at once, without waiting for the recovery", () => {
    const early = (blocker?: string): GameView => {
      const view = structuredClone(recoveryView(blocker)) as unknown as {
        endgame: { stageActions: Record<string, unknown> };
      };
      Object.assign(view.endgame.stageActions, {
        phase: "quarantine",
        quarantineWeeksRemaining: 13,
        recoveryWeeksRemaining: 26,
      });
      return view as unknown as GameView;
    };
    const ask = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find(
        (item) => item.textContent === "Ask the world to stop",
      );
    act(() => root.render(<CrisisBoard view={early()} runtime={runtime} />));
    expect(document.body.textContent).toContain(
      "You don't have to wait for the recovery to end.",
    );
    expect(document.body.textContent).toContain("ESTIMATED CHANCE OF A BINDING PAUSE50%");
    expect(document.body.textContent).not.toContain("Return to the race");
    act(() => ask()?.click());
    expect(dispatch.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: "choose-post-retirement-path",
      path: "durable-moratorium",
    });
    act(() => root.render(<CrisisBoard view={early("Released")} runtime={runtime} />));
    expect(ask()).toBeUndefined();
  });

  it("puts the odds of the pause beside the order that opens it", () => {
    const view = structuredClone(unresolvedRetirementView()) as unknown as {
      endgame: { commandRail: { retirement: Record<string, unknown> } };
    };
    const show = (): string => {
      act(() => root.render(null));
      act(() =>
        root.render(
          <CrisisBoard
            view={structuredClone(view) as unknown as GameView}
            runtime={runtime}
          />,
        ),
      );
      act(() =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((item) => /order it again|retire/i.test(item.textContent))
          ?.click(),
      );
      return document.querySelector(".candidate-retirement-dialog")?.textContent ?? "";
    };
    expect(show()).not.toContain("THE LONG PAUSE");
    view.endgame.commandRail.retirement["pause"] = {
      chancePercent: 76,
      pausePoints: 5000,
      bestEndingPoints: 11500,
    };
    expect(show()).toContain(
      "you can ask every other lab to stop too. As things stand, there is about a 76% chance that they would. That ends the game with 5,000 points before difficulty. The best launch is worth 11,500.",
    );
  });

  it("asks before it starts the one fix, and says what a launch without proof can't be", () => {
    const view = structuredClone(nextStepView()) as unknown as {
      endgame: { stageActions: Record<string, unknown> };
    };
    view.endgame.stageActions["unproven"] = true;
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    const press = (words: RegExp): void =>
      act(() =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((item) => words.test(item.textContent))
          ?.click(),
      );
    press(/^See the fixes$/);
    act(() =>
      document
        .querySelector<HTMLButtonElement>(".safety-response-grid article > button")
        ?.click(),
    );
    expect(dispatch).not.toHaveBeenCalled();
    const dialog = document.querySelector("[role=dialog]")?.textContent ?? "";
    expect(dialog).toContain("There is time for only one fix.");
    expect(dialog).toContain("a launch can't end in a full victory");
    press(/^Start this fix$/);
    expect(dispatch.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: "commit-candidate-safety-response",
    });
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("lists the lab's own answers in the public record of a launch", () => {
    const view = structuredClone(finalReviewView()) as unknown as {
      endgame: { stage: string; stageActions: unknown };
    };
    view.endgame.stage = "rollout";
    view.endgame.stageActions = {
      kind: "rollout",
      deploymentModeName: "Adaptive monitored rollout",
      controlRisk: activeRail.deployNow.controlRisk,
      prosperityProgrammeName: "Clean energy",
      prosperityReadiness: 60,
      currentBeat: "demonstration",
      completedBeats: ["authorisation", "first-operation"],
      elapsedWeeks: 5,
      remainingWeeks: 7,
      totalWeeks: 12,
      progressPercent: 42,
      awaitingDecision: false,
      options: [],
      gateResults: [
        {
          gate: "authorisation",
          result: "authorised",
          resolvedAtTick: 90,
          visibleFactors: [],
        },
      ],
      answers: [
        {
          question: "The monitors disagree about expansion.",
          answer: "Hold at the current scale",
          atTick: 93,
        },
      ],
    };
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    expect(document.querySelector(".rollout-gate-list")?.textContent).toBe(
      "authorisationauthorisedThe monitors disagree about expansion.Hold at the current scale",
    );
  });

  it("says before and after a fix what it takes from the model", () => {
    const view = structuredClone(nextStepView()) as unknown as {
      endgame: {
        safetyWorkNote?: string;
        stageActions: { responses: Record<string, unknown>[] };
      };
    };
    Object.assign(view.endgame.stageActions.responses[0] ?? {}, {
      couldCost: "A new version is made, 1 to 3 points weaker at everything.",
    });
    view.endgame.safetyWorkNote = "The safety work made Aquarius-9-R1.";
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    expect(document.querySelector(".safety-work-note")?.textContent).toBe(
      "The safety work made Aquarius-9-R1.",
    );
    act(() =>
      [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((item) => item.textContent === "See the fixes")
        ?.click(),
    );
    expect(document.body.textContent).toContain("Choose one fix.");
    expect(document.body.textContent).toContain(
      "What it costs the modelA new version is made, 1 to 3 points weaker at everything.",
    );
  });

  it("brings what a next step opens into view", async () => {
    const shown: string[] = [];
    const spy = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(function (this: Element) {
        shown.push(this.className);
      });
    act(() => root.render(<CrisisBoard view={nextStepView()} runtime={runtime} />));
    act(() =>
      [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((item) => item.textContent === "See the fixes")
        ?.click(),
    );
    await vi.waitFor(() => expect(shown).toEqual(["targeted-safety-responses"]));
    spy.mockRestore();
  });

  it("keeps challenge and verifier radio groups independent across duplicate board surfaces", () => {
    act(() =>
      root.render(
        <>
          <CrisisBoard view={proofView()} runtime={runtime} />
          <CrisisBoard view={proofView()} runtime={runtime} />
        </>,
      ),
    );

    const boards = [...document.querySelectorAll<HTMLElement>(".crisis-board")];
    expect(boards).toHaveLength(2);

    const groups = boards.map((board) => {
      const fieldsets = board.querySelectorAll<HTMLFieldSetElement>(
        ".proof-composer-columns fieldset",
      );
      const challenges = [
        ...fieldsets[0]!.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
      ];
      const verifiers = [
        ...fieldsets[1]!.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
      ];

      expect(challenges.filter((input) => input.checked)).toHaveLength(1);
      expect(verifiers.filter((input) => input.checked)).toHaveLength(1);
      expect(new Set(challenges.map((input) => input.name))).toHaveLength(1);
      expect(new Set(verifiers.map((input) => input.name))).toHaveLength(1);
      expect(challenges[0]!.name).not.toBe(verifiers[0]!.name);
      expect(
        challenges.find((input) => input.checked)?.closest("label")?.classList,
      ).toContain("selected");
      expect(
        verifiers.find((input) => input.checked)?.closest("label")?.classList,
      ).toContain("selected");

      return { challenges, verifiers };
    });

    expect(groups[0]!.challenges[0]!.name).not.toBe(groups[1]!.challenges[0]!.name);
    expect(groups[0]!.verifiers[0]!.name).not.toBe(groups[1]!.verifiers[0]!.name);

    act(() => groups[0]!.challenges[1]!.click());

    const secondBoardChecked = [
      ...boards[1]!.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ].filter((input) => input.checked);
    expect(secondBoardChecked).toHaveLength(2);
    expect(
      secondBoardChecked.every((input) =>
        input.closest("label")?.classList.contains("selected"),
      ),
    ).toBe(true);
  });

  it("asks whether to fix, test again, launch or withdraw after a result", () => {
    act(() => root.render(<CrisisBoard view={nextStepView()} runtime={runtime} />));
    const question = document.querySelector(".crisis-next-step");
    const button = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find(
        (item) => item.textContent.trim() === label,
      );
    expect(question?.textContent).toContain("Fix it, launch it, or withdraw it?");
    expect(question?.textContent).toContain("1 option, from 3 weeks.");
    // A fix closes this chapter, so the order of the two matters.
    expect(question?.textContent).toContain(
      "After a fix comes the launch, so test it again first if you mean to.",
    );
    expect(document.querySelector(".targeted-safety-responses")).toBeNull();
    expect(document.querySelector(".proof-composer-columns")).toBeNull();

    act(() => button("See the fixes")?.click());
    const fixes = document.querySelector(".targeted-safety-responses")?.textContent;
    expect(fixes).toContain("Strengthen the monitoring");
    expect(fixes).not.toContain("Proceed without further safety work");
    expect(fixes).toContain("Then comes the launch, with no more tests.");
    // Only said when a diagnosis is on offer.
    expect(fixes).not.toContain("A diagnosis does not use up the choice.");

    act(() => button("Choose the test")?.click());
    expect(document.querySelector(".targeted-safety-responses")).toBeNull();
    expect(document.querySelector(".proof-composer-columns")).not.toBeNull();
    expect(document.body.textContent).toContain(
      "A result against the claim closes the launch plan until another test supports it.",
    );

    act(() => button("Open the shutdown order")?.click());
    expect(
      document.querySelector("#candidate-retirement-dialog-title")?.textContent,
    ).toBe("Retire Aquarius-9");
    act(() => button("Close")?.click());
    expect(dispatch).not.toHaveBeenCalled();
    act(() => button("Plan the launch")?.click());
    // Nothing leads back to the fixes, so the lab is asked first.
    const order = () => document.querySelector("[role=dialog]")?.textContent;
    expect(order()).toContain("Plan the launch of Aquarius-9?");
    expect(order()).toContain("You can't come back to fix or test it");
    act(() => button("Keep working on it")?.click());
    expect(order()).toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
    act(() => button("Plan the launch")?.click());
    act(() => button("End safety work")?.click());
    expect(order()).toBeUndefined();
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "commit-candidate-safety-response",
        responseId: "proceed-blind",
      }),
    );
  });

  it("asks the same question after a result against the claim", () => {
    const view = structuredClone(proofView()) as unknown as {
      endgame: { stageActions: { history: unknown[] } };
    };
    const show = () =>
      act(() =>
        root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
      );
    const button = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>(".crisis-next-step button")].find(
        (item) => item.textContent.trim() === label,
      );
    // Proof of other weights, such as the model before a fix, disputes nothing here.
    view.endgame.stageActions.history = [{ currentArtifact: false }];
    show();
    expect(document.querySelector(".crisis-next-step")).toBeNull();
    expect(document.querySelector(".proof-composer-columns")).not.toBeNull();

    view.endgame.stageActions.history = [{ currentArtifact: true }];
    show();
    expect(document.querySelector("#crisis-board-title")?.textContent).toBe(
      "The claim is disputed",
    );
    expect(document.querySelector(".crisis-next-step h3")?.textContent).toBe(
      "Test it again, launch it anyway, or withdraw it?",
    );
    expect(document.querySelector(".proof-composer-columns")).toBeNull();
    act(() => button("Choose the test")?.click());
    expect(document.querySelector(".proof-composer-columns")).not.toBeNull();

    act(() => button("Open the shutdown order")?.click());
    expect(document.querySelector("#candidate-retirement-dialog-title")).not.toBeNull();
    act(() =>
      [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((item) => item.textContent.trim() === "Close")
        ?.click(),
    );
    act(() => button("Open the deploy order")?.click());
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Deploy now.");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("offers no second test once the result is clear", () => {
    act(() =>
      root.render(
        <CrisisBoard view={nextStepView({ repeatable: false })} runtime={runtime} />,
      ),
    );
    expect(document.querySelector(".crisis-next-step")?.textContent).not.toContain(
      "Test it again",
    );
    expect(document.querySelector(".crisis-next-step")?.textContent).not.toContain(
      "After a fix comes the launch",
    );
    expect(document.querySelectorAll(".crisis-next-step article")).toHaveLength(3);
  });

  it("asks which of the two models to keep after a fix", () => {
    act(() => root.render(<CrisisBoard view={remediationView()} runtime={runtime} />));
    expect(document.body.textContent).toContain("There are now two of them.");
    expect(document.body.textContent).toContain("The other stays locked away");
    expect(document.body.textContent).toContain("Aquarius-9-R1");
    expect(document.body.textContent).toContain("Alignment +0–4 · Corrigibility +4–8");
    expect(document.body.textContent).toContain("Capability proof does not transfer");

    const nominateVariant = [
      ...document.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent?.trim() === "Nominate Aquarius-9-R1");
    act(() => nominateVariant?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "nominate-candidate",
        modelId: "model:aquarius-9-remediation-1",
      }),
    );
  });

  it("answers whether the lab can stop it on every route and in every order", () => {
    act(() => root.render(<CrisisBoard view={finalReviewView()} runtime={runtime} />));
    const legend = document.querySelector(".control-risk-legend")?.textContent;
    expect(legend).toContain("It is never zero.");
    expect(legend).toContain("measured 2 of this model's 4 safety traits");

    const card = document.querySelector(".stop-severe");
    expect(card?.textContent).toContain("Can we stop it?");
    expect(card?.textContent).toContain("Medium to severe risk");
    expect(document.body.textContent).not.toMatch(/\bfit\b/i);

    const [commit, deployNow] = ["Commit this route · 6 Aura", undefined].map((label) =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
        label === undefined
          ? button.classList.contains("deploy-now-command")
          : button.textContent?.trim() === label,
      ),
    );
    expect(deployNow?.textContent).toContain("Medium to severe risk");
    act(() => commit?.click());
    expect(document.querySelector("[role=dialog] .four-answers")?.textContent).toContain(
      "Medium to severe risk",
    );
  });

  it("gives the same four answers on the board and in the order", () => {
    act(() => root.render(<CrisisBoard view={finalReviewView()} runtime={runtime} />));
    const board = document.querySelector(".four-answers")?.textContent;
    expect(board).toContain("Is it real?22–47%");
    expect(board).toContain(
      "is right 70% of the time. 1 proof: 1 confirmed. Never a certainty.",
    );
    expect(board).toContain("Is it safe?Only partly tested");
    expect(board).toContain(
      "Looks good: alignment. Unclear: situational awareness. Never tested: corrigibility, deceptive intent.",
    );
    expect(board).toContain("Can we stop it?");
    expect(board).toContain("How close are the rivals?None is preparing one");
    expect(board).toContain("One can still appear in any week.");

    const deployNow = document.querySelector<HTMLButtonElement>(".deploy-now-command");
    act(() => deployNow?.click());
    expect(document.querySelector("[role=dialog] .four-answers")?.textContent).toBe(
      board,
    );
  });

  it("does not call a trait good right after saying what the model was caught at", () => {
    const view = finalReviewView();
    const { endgame } = view;
    if (!endgame.active || endgame.candidate === undefined) throw new Error("No crisis");
    const caught = ["It carried on after it was told to stop."];
    const candidate = {
      ...endgame.candidate,
      safety: {
        ...endgame.candidate.safety,
        measured: [{ label: "Corrigibility", reading: "reassuring" as const }],
        untested: [],
        caught,
      },
    };
    act(() =>
      root.render(
        <CrisisBoard
          view={{ ...view, endgame: { ...endgame, candidate } }}
          runtime={runtime}
        />,
      ),
    );
    expect(document.querySelector(".four-answers")?.textContent).toContain(
      "It carried on after it was told to stop. Good in tests: corrigibility.",
    );
  });

  it("says a rough first look settles nothing, instead of calling it mixed", () => {
    const view = finalReviewView();
    const { endgame } = view;
    if (!endgame.active || endgame.candidate === undefined) throw new Error("No crisis");
    const answer = (readings: readonly ("reassuring" | "uncertain")[]) => {
      const safety = {
        headline: "Mixed",
        measured: readings.map((reading) => ({ label: "Alignment", reading })),
        untested: [],
        caught: [],
      } as const;
      const candidate = { ...endgame.candidate, safety };
      act(() =>
        root.render(
          <CrisisBoard
            view={{ ...view, endgame: { ...endgame, candidate } } as GameView}
            runtime={runtime}
          />,
        ),
      );
      return document.querySelector(".four-answers")?.textContent;
    };
    expect(answer(["uncertain", "uncertain"])).toContain("Is it safe?Not clear yet");
    expect(answer(["reassuring", "uncertain"])).toContain("Is it safe?Mixed evidence");
  });

  it("shows a trait as its range, never as one exact score", () => {
    act(() => root.render(<CrisisBoard view={remediationView()} runtime={runtime} />));
    expect(document.querySelector(".dossier-findings strong")?.textContent).toBe("41–60");
  });

  it("says how close the rivals are once, before and after a nomination", () => {
    const race = {
      launch: { kind: "earliest", label: "Earliest launch", weeks: 9, detail: "" },
      rivals: [
        {
          labId: "lab:x",
          labName: "xMind",
          estimateLabel: "3–7 weeks",
          timing: "in 3–7 weeks",
          urgency: "imminent",
        },
      ],
      rivalsWithoutCandidate: [],
      headline: "Too close to call.",
    } as unknown as NonNullable<GameView["race"]>;
    const clocks = () => document.querySelector(".endgame-live-clocks")?.textContent;

    act(() =>
      root.render(<CrisisBoard view={{ ...activationView(), race }} runtime={runtime} />),
    );
    expect(document.querySelector(".four-answers")).toBeNull();
    expect(clocks()).toContain("Rival window");

    act(() =>
      root.render(
        <CrisisBoard view={{ ...finalReviewView(), race }} runtime={runtime} />,
      ),
    );
    expect(document.querySelector(".four-answers")?.textContent).toContain(
      "How close are the rivals?3–7 weeksxMind's next launch.",
    );
    expect(clocks()).not.toContain("Rival window");
    expect(clocks()).toContain("TIME SPENT");

    // Nothing has been spent in the week that it begins.
    const now = finalReviewView();
    if (!now.endgame.active) throw new Error("The crisis is missing");
    const begun = { ...now, race, endgame: { ...now.endgame, weeksInCrisis: 0 } };
    act(() => root.render(<CrisisBoard view={begun} runtime={runtime} />));
    expect(clocks()).not.toContain("TIME SPENT");
  });

  it("warns what a rival would do before each choice it would hear of", () => {
    const race = {
      rivals: [],
      rivalsWithoutCandidate: [],
      wouldReact: {
        "confirmed-claim": "If they confirm it, xMind will hurry.",
        "public-trial": "xMind will hurry.",
        withdrawal: "Your rivals would slow down.",
      },
    } as unknown as NonNullable<GameView["race"]>;
    act(() =>
      root.render(<CrisisBoard view={{ ...proofView(), race }} runtime={runtime} />),
    );
    const warned = [...document.querySelectorAll(".proof-card-race")];
    expect(warned.map((item) => item.textContent)).toEqual([
      "THE RACE If they confirm it, xMind will hurry.",
    ]);
    expect(warned[0]?.closest("label")?.textContent).toContain(
      "Independent institutional verification",
    );

    const card = () => document.querySelector(".deployment-strategy-grid")?.textContent;
    act(() =>
      root.render(
        <CrisisBoard view={{ ...finalReviewView(), race }} runtime={runtime} />,
      ),
    );
    expect(card()).not.toContain("xMind will hurry.");
    const publicTrial = JSON.parse(
      JSON.stringify(finalReviewView()).replaceAll(
        "narrow-prosperity-corridor",
        "guarded-public-demonstration",
      ),
    ) as GameView;
    act(() =>
      root.render(<CrisisBoard view={{ ...publicTrial, race }} runtime={runtime} />),
    );
    expect(card()).toContain("The racexMind will hurry.");

    const retire = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => /retire/i.test(button.textContent),
    );
    act(() => retire?.click());
    expect(
      [...document.querySelectorAll(".candidate-retirement-race")].map(
        (line) => line.textContent,
      ),
    ).toEqual([
      "THE WORLD You can show what you found.",
      "THE RACE Your rivals would slow down.",
    ]);
  });

  it("answers three questions about each route, and names its best ending", () => {
    act(() => root.render(<CrisisBoard view={finalReviewView()} runtime={runtime} />));
    const card = document.querySelector(".deployment-strategy-grid article")?.textContent;
    expect(card).toContain("Can we stop it?");
    expect(card).toContain("Will it work with us?Maybe or likely");
    expect(card).toContain("Will it do good?LikelyScience 91 · Readiness 78");
    expect(card).toContain(
      "The best it can endA Cautious Golden AgeNot a full victory without better security",
    );
    expect(document.querySelector(".control-risk-legend")?.textContent).toContain(
      "you wait a year before you can nominate another",
    );
  });

  it("sets the routes side by side, and each name leads to its card", () => {
    act(() => root.render(<CrisisBoard view={finalReviewView()} runtime={runtime} />));
    const rows = [...document.querySelectorAll(".route-comparison tbody tr")];
    const cards = [...document.querySelectorAll(".deployment-strategy-grid > article")];
    expect(rows).toHaveLength(cards.length);
    expect(rows.length).toBeGreaterThan(0);
    const scroll = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    rows.forEach((row, index) => {
      const card = cards[index];
      const name = row.querySelector<HTMLButtonElement>("th button");
      expect(card?.querySelector("h3")?.textContent).toBe(name?.textContent);
      // The same answers as the card gives, and never better ones.
      for (const answer of card?.querySelectorAll(".route-hopes dd") ?? []) {
        expect(row.textContent).toContain(answer.firstChild?.textContent ?? "missing");
      }
      act(() => name?.click());
      expect(scroll.mock.contexts.at(-1)).toBe(card);
    });
    scroll.mockRestore();
  });

  it("preserves clocks plus cost on route confirmation", () => {
    act(() => root.render(<CrisisBoard view={finalReviewView()} runtime={runtime} />));
    expect(document.body.textContent).toContain(
      "CAPABILITY PROOF RECORD // PERMANENT CRISIS EVIDENCE",
    );
    expect(document.body.textContent).toContain(
      "The original weights cleared a broad challenge.",
    );
    expect(document.querySelector(".route-preparation")?.textContent).toContain(
      "Control is credible but not complete.",
    );
    expect(document.body.textContent).toContain("Dismissed");
    expect(document.body.textContent).not.toContain("Dismissed · unresolved");

    const route = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Commit this route · 6 Aura",
    );
    // Shown on the card itself, and again in the confirmation.
    expect(document.querySelector(".route-cost")?.textContent).toContain("6 Aura");
    act(() => route?.click());
    const dialog = document.querySelector<HTMLElement>(".endgame-manual-command");
    expect(dialog?.textContent).toContain("11 weeks · 6 Aura");
    expect(dialog?.textContent).toContain("Rival window: 4–9 weeks");
    expect(dialog?.textContent).toContain("The clock is stopped while you decide.");
  });

  it.each([
    ["proof", proofView, ".proof-composer-columns"],
    ["route", finalReviewView, ".route-cost"],
    ["pressure", () => pressureCopyView("safety-lead"), ".pressure-decision"],
  ])(
    "puts the %s choices before the clocks and the standing commands",
    (_, view, choice) => {
      act(() => root.render(<CrisisBoard view={view()} runtime={runtime} />));
      const choices = document.querySelector(choice);
      const clockPanel = document.querySelector(".endgame-live-clocks");
      const rail = document.querySelector(".endgame-command-rail");
      if (choices === null || clockPanel === null || rail === null) {
        throw new Error("Crisis board is missing a section");
      }
      const follows = Node.DOCUMENT_POSITION_FOLLOWING;
      expect(choices.compareDocumentPosition(clockPanel) & follows).toBe(follows);
      expect(clockPanel.compareDocumentPosition(rail) & follows).toBe(follows);
    },
  );

  it("clears an open alarm from the crisis board in one step, and says what it was", () => {
    const view = alarmView({});
    act(() => root.render(<CrisisBoard view={view} runtime={runtime} />));
    const [artifact] = view.models.candidateCustody.artifacts;
    const reviewed = (outcome: string): GameView =>
      ({
        ...view,
        models: {
          ...view.models,
          candidateCustody: {
            artifacts: [
              {
                ...artifact,
                lastReviewedSignal: { outcome, resolvedAtTick: view.meta.tick },
              },
            ],
          },
        },
      }) as unknown as GameView;
    getView.mockReturnValue(reviewed("confirmed-safety-signal"));
    const panel = document.querySelector<HTMLElement>(".crisis-alarm-panel");
    expect(panel?.textContent).toContain("Aquarius-9 cannot launch with an alarm open.");
    expect(panel?.textContent).toContain(
      "The route then resumes at Access 2 · Supervised research tools.",
    );
    expect(panel?.textContent).toContain("It does not make the candidate any safer.");
    expect(panel?.textContent).not.toContain("Retire the candidate");
    expect(panel?.textContent).not.toContain("next order to shut it down");
    const clear = panel?.querySelector<HTMLButtonElement>(".clear-alarm-command");
    expect(clear?.textContent).toContain("Isolate and review the alarm");
    act(() => clear?.click());
    expect(
      dispatch.mock.calls.map(([command]) => (command as { kind: string }).kind),
    ).toEqual(["isolate-candidate-artifact", "resolve-candidate-incident"]);
    const verdict = () => document.querySelector(".crisis-notice")?.textContent;
    expect(verdict()).toContain("The alarm was real.");
    // It stands where the alarm did, not at the foot of the page.
    expect(panel?.nextElementSibling?.className).toBe("crisis-notice");
    getView.mockReturnValue(reviewed("benign-operational-cause"));
    act(() => clear?.click());
    expect(verdict()).toContain("It was a false alarm.");
    getView.mockReturnValue(view);
    act(() => clear?.click());
    expect(verdict()).toContain("The alarm is closed");
  });

  it("says that a review doesn't help to shut down a model that fought it", () => {
    act(() =>
      root.render(
        <CrisisBoard
          view={alarmView({
            isolationRequired: false,
            blockersAfterIsolation: [],
            foughtShutdown: true,
          })}
          runtime={runtime}
        />,
      ),
    );
    expect(document.querySelector(".crisis-alarm-panel")?.textContent).toContain(
      "A review does not make the next order to shut it down any easier.",
    );
  });

  it("says what blocks the review and still offers retirement", () => {
    act(() =>
      root.render(
        <CrisisBoard
          view={alarmView({
            isolationRequired: false,
            blockersAfterIsolation: ["Requires 9 Aura; 2 available"],
          })}
          runtime={runtime}
        />,
      ),
    );
    const panel = document.querySelector<HTMLElement>(".crisis-alarm-panel");
    expect(panel?.querySelector("li")?.textContent).toBe("Requires 9 Aura; 2 available");
    expect(
      panel?.querySelector<HTMLButtonElement>(".clear-alarm-command")?.disabled,
    ).toBe(true);
    expect(panel?.textContent).toContain("Retire the candidate");
    expect(panel?.textContent).toContain(
      "Aquarius-9 has an alarm the lab is too weak to review.",
    );
    expect(panel?.textContent).toContain("makes losing control much more likely");
    expect(panel?.textContent).not.toContain("cannot launch");
  });

  it("warns inside the order when it carries an open alarm", () => {
    const view = structuredClone(finalReviewView()) as unknown as {
      endgame: { commandRail: { deployNow: { underAlarm: boolean } } };
    };
    view.endgame.commandRail.deployNow.underAlarm = true;
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    const order = document.querySelector<HTMLButtonElement>(".deploy-now-command");
    expect(order?.textContent).toContain("with a safety alarm still open");
    act(() => order?.click());
    expect(document.querySelector(".launch-stakes .alarm")?.textContent).toContain(
      "Losing control becomes much more likely.",
    );
  });

  it("picks the benefit programme for each route unless the player does", () => {
    const view = structuredClone(finalReviewView()) as unknown as {
      endgame: {
        stageActions: {
          deploymentModesByProgramme: Record<string, Record<string, unknown>[]>;
          prosperityProgrammes: Record<string, unknown>[];
          recommendedProsperityProgrammeId: string;
        };
      };
    };
    const review = view.endgame.stageActions;
    // The best programme overall is not the best one for this route.
    review.recommendedProsperityProgrammeId = "public-knowledge";
    const [route] = review.deploymentModesByProgramme["science-acceleration"] ?? [];
    delete route?.["confirmationPhrase"];
    review.deploymentModesByProgramme["public-knowledge"] = [{ ...route }];
    review.prosperityProgrammes.push({
      ...review.prosperityProgrammes[0],
      id: "public-knowledge",
      displayName: "Public knowledge",
    });
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    const details = document.querySelector<HTMLDetailsElement>(".prosperity-details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toContain(
      "Best programme for each route",
    );
    const press = (label: string) =>
      act(() =>
        [...document.querySelectorAll<HTMLButtonElement>("button")]
          .find((item) => item.textContent.trim().startsWith(label))
          ?.click(),
      );
    // This route needs no typed order, but one click must not start the launch.
    const commit = () => {
      press("Commit this route");
      expect(document.querySelector("[role=dialog] input")).toBeNull();
      press("Commit route");
    };
    press("Commit this route");
    press("Return to review");
    expect(dispatch).not.toHaveBeenCalled();
    commit();
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        modeId: "narrow-prosperity-corridor",
        prosperityProgrammeId: "science-acceleration",
      }),
    );
    const other = [...(details?.querySelectorAll("label") ?? [])].find((label) =>
      label.textContent.includes("Public knowledge"),
    );
    act(() => other?.click());
    expect(details?.querySelector("summary")?.textContent).toContain("Public knowledge");
    commit();
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ prosperityProgrammeId: "public-knowledge" }),
    );
  });

  it("offers only retirement once the candidate has broken containment", () => {
    act(() =>
      root.render(
        <CrisisBoard view={alarmView({ closedBy: "retirement" })} runtime={runtime} />,
      ),
    );
    const panel = document.querySelector<HTMLElement>(".crisis-alarm-panel");
    expect(panel?.textContent).toContain("Aquarius-9 can never be launched now.");
    const buttons = [...(panel?.querySelectorAll("button") ?? [])];
    expect(buttons.map((button) => button.textContent.trim())).toEqual([
      "Retire the candidate",
    ]);
    act(() => buttons[0]?.click());
    expect(document.querySelector("[role='dialog']")).not.toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("says when a delayed final review will open", () => {
    const view = structuredClone(pressureCopyView("safety-lead")) as unknown as {
      endgame: { stageActions: { resolved: boolean; delayWeeksRemaining: number } };
    };
    view.endgame.stageActions.resolved = true;
    view.endgame.stageActions.delayWeeksRemaining = 3;
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    expect(document.body.textContent).toContain(
      "Final review opens in 3 weeks, when the delay ends.",
    );
  });

  it("describes pressure outcomes using only their implemented effects", () => {
    act(() =>
      root.render(
        <CrisisBoard view={pressureCopyView("safety-lead")} runtime={runtime} />,
      ),
    );
    expect(document.body.textContent).toContain(
      "Strengthen practical control and legitimacy.",
    );
    expect(document.body.textContent).not.toContain("staff confidence");
    expect(document.querySelector(".choice-weeks")?.textContent).toBe(
      "The launch waits 2 weeks",
    );

    act(() =>
      root.render(
        <CrisisBoard
          view={pressureCopyView("candidate-vulnerability")}
          runtime={runtime}
        />,
      ),
    );
    expect(document.body.textContent).toContain(
      "Improve defence, but add a small amount of unresolved safety pressure.",
    );
    expect(document.body.textContent).not.toContain("candidate dependence");
    expect(document.querySelector(".choice-weeks")?.textContent).toBe(
      "No change to the timetable",
    );
  });

  it.each([
    [true, "training is open at any size"],
    [false, "large training runs wait until the recovery ends"],
  ])("says what training a recovery allows (open: %s)", (trainingOpen, text) => {
    const view = structuredClone(recoveryView()) as unknown as {
      endgame: { stageActions: Record<string, unknown> };
    };
    Object.assign(view.endgame.stageActions, {
      phase: "quarantine",
      recoveryWeeksRemaining: 20,
      trainingOpen,
    });
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    expect(document.querySelector(".recovery-waiting")?.textContent).toContain(text);
    expect(document.querySelector(".four-answers")).toBeNull();
  });

  it("says why released weights rule out a Long Pause and leaves the race open", () => {
    const button = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
        (candidate) => candidate.textContent?.trim() === label,
      );
    act(() => root.render(<CrisisBoard view={recoveryView()} runtime={runtime} />));
    for (const label of ["Return to the race", "Ask the world to stop"]) {
      expect(button(label).map(({ disabled }) => disabled)).toEqual([false]);
    }
    const open = document.body.innerText;
    expect(open).toContain("50%");
    // What the choice is between, and whose clock runs meanwhile.
    expect(open).toContain("It is worth 5,000 points before difficulty.");
    expect(open).toContain("government trust falls by 8");
    expect(open).toContain(
      "ClopenAI could launch in 5–8 weeks. That may be before the talks end.",
    );

    const reason = "These weights have already been released outside the lab.";
    act(() => root.render(<CrisisBoard view={recoveryView(reason)} runtime={runtime} />));
    expect(document.body.innerText).toContain(reason);
    expect(document.body.innerText).not.toContain("50%");
    expect(button("Long Pause unavailable").map(({ disabled }) => disabled)).toEqual([
      true,
    ]);
    act(() => button("Return to the race")[0]?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "choose-post-retirement-path",
        path: "successor-programme",
      }),
    );
  });

  it("says while the talks run that questions will come, and counts the answers", () => {
    const view = structuredClone(recoveryView()) as unknown as {
      endgame: {
        stageActions: {
          phase: string;
          moratoriumNegotiationWeeksRemaining?: number;
          moratoriumForecast: { pressureFactors: unknown[] };
        };
      };
    };
    const { stageActions } = view.endgame;
    stageActions.phase = "moratorium-negotiation";
    stageActions.moratoriumNegotiationWeeksRemaining = 5;
    stageActions.moratoriumForecast.pressureFactors = [
      {
        id: "talks",
        label: "Your answers at the table",
        sourceValue: 4,
        contribution: -4,
      },
    ];
    act(() =>
      root.render(<CrisisBoard view={view as unknown as GameView} runtime={runtime} />),
    );
    const shown = document.querySelector(".endgame-recovery-board")?.textContent ?? "";
    expect(shown).toContain("Diplomatic decision5 weeks");
    expect(shown).toContain("Three questions will reach your desk");
    expect(shown).toContain("Your answers at the tablesince the talks began+4.0");
  });

  it("keeps the canonical RETIRE rail available after persistence is unverified", () => {
    act(() =>
      root.render(<CrisisBoard view={unresolvedRetirementView()} runtime={runtime} />),
    );
    expect(document.body.textContent).toContain("Shutdown not proven");
    expect(document.body.textContent).toContain("Time is stopped until this is settled.");
    const retire = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.includes("RETIRE CANDIDATE"),
    );
    expect(retire?.disabled).toBe(false);
    act(() => retire?.click());
    expect(document.querySelector(".candidate-retirement-dialog")).not.toBeNull();

    const review = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Review irreversible command",
    );
    act(() => review?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "configure-candidate-retirement" }),
    );

    const input = document.querySelector<HTMLInputElement>(
      ".candidate-retirement-transmission input",
    )!;
    setInputValue(input, "retire aquarius-9 ");
    const transmit = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Transmit RETIRE order",
    );
    act(() => transmit?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "transmit-candidate-retirement",
        modelId: "model:aquarius-9",
        confirmationText: "RETIRE Aquarius-9",
      }),
    );
  });
});
