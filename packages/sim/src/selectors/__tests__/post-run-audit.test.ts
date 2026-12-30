import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { PRESSURE_COLLISIONS } from "../../endgame/crisis-stages.ts";
import { ENDING_DEFINITIONS } from "../../endgame/endings.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { EventInstanceId, LabId } from "../../model/ids.ts";
import type {
  CrisisConfirmationState,
  EventInstanceState,
  GameState,
  GateResolutionState,
} from "../../model/state.ts";
import { cashMillions, fraction, rating, tick } from "../../model/units.ts";
import { reportLabel } from "../../presentation/report-copy.ts";
import { seed128 } from "../../random/seed.ts";
import { missingForFullVictoryText, projectPostRunAudit } from "../post-run-audit.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function terminalCandidateState(): DeepMutable<GameState> {
  const state = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("abcdefabcdefabcdefabcdefabcdefab"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("fixture incomplete");

  state.run.tick = tick(140);
  state.run.status = "won";
  state.run.phase = "crisis";
  state.run.endingId = contentId("base:ending.false-dawn");
  model.trueCapability = {
    language: rating(91),
    reasoning: rating(92),
    agency: rating(89),
    toolUse: rating(90),
    multimodality: rating(88),
    scientificAbility: rating(94),
    embodiment: rating(87),
  };
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(92),
    confidence: "high",
    evidenceFlags: [],
  };
  model.candidateArtifact = {
    modelId: model.id,
    lineageId: model.lineageId,
    lifecycle: "verified-isolated-archive",
    candidateBasis: {
      kind: "direct-qualification",
      qualifiedAt: tick(104),
      qualificationFrontierCapability: rating(92),
      qualificationCapability: structuredClone(model.trueCapability),
    },
    trainingExposure: 18,
    hazardPressure: 42,
    incidentThresholdKey: "candidate-hazard/test",
    incidentThreshold: 70,
    incidentThresholdDraw: fraction(0.7),
    incidentEpoch: 0,
    containmentLoad: 3.5,
    maximumAccessEver: 3,
    cumulativeAutonomousWeeks: 4,
    networkExposureWeeks: 2,
    servingExposureWeeks: 0,
    unresolvedAnomalyBurden: 12,
    retirementAttemptCount: 1,
    benignFalseAlarmClasses: [],
    incidentHistory: [
      {
        id: `candidate-incident:${model.id}:0`,
        epoch: 0,
        incidentClass: "suspicious-signal",
        kind: "benign-false-alarm",
        triggeredAt: tick(110),
        resolvedAt: tick(112),
        origin: "weekly-pressure",
        priorLifecycle: "formal-candidate",
        reviewOutcome: "benign-operational-cause",
      },
    ],
    archiveDisposition: "full-archive",
    retirementVerification: "verified",
  };
  state.lineageSIRecords[model.lineageId] = {
    lineageId: model.lineageId,
    superintelligenceTruth: "not-genuine",
    probabilityAtFirstCrossing: fraction(0.325),
    randomKey: "lineage-si/privileged-test-key",
    draw: fraction(0.73),
    firstQualifyingModelId: model.id,
    firstQualifyingFrontierCapability: rating(92),
    firstQualifyingWeek: tick(104),
    rulesVersion: state.engineRulesVersion,
  };
  state.endgameHistory.relationshipPracticeLedger.push({
    tick: tick(132),
    modelId: model.id,
    kind: "archive",
    detail: "The full archive entered independent custody verification.",
    valence: -2,
  });
  state.endgameHistory.candidateRetirementHistory.push({
    modelId: model.id,
    lineageId: model.lineageId,
    attemptNumber: 1,
    procedureId: "staged-isolated-shutdown",
    archiveDisposition: "full-archive",
    transmittedAt: tick(130),
    contested: true,
    status: "verified",
    resolvedAt: tick(132),
    gateResolutions: [
      {
        gate: "cooperation",
        resolvedAt: tick(130),
        resultId: "candidate-resisted",
        visibleFactors: [],
        hiddenFactors: [],
        effects: [],
      },
      {
        gate: "persistence-verification",
        resolvedAt: tick(132),
        resultId: "retirement-verified",
        visibleFactors: [],
        hiddenFactors: [],
        effects: [],
      },
    ],
  });

  const endgame: CrisisConfirmationState = {
    stage: "confirmation",
    candidateModelId: model.id,
    candidateLineageId: model.lineageId,
    crisisStartedAt: tick(104),
    enteredAt: tick(104),
    startSnapshot: {
      capturedAt: tick(104),
      candidate: {
        modelId: model.id,
        displayName: model.displayName,
        accessLevel: 1,
        measuredFrontierCapability: rating(92),
        exposure: {
          maximumAccessEver: 3,
          autonomousOperationWeeks: 4,
          networkExposureWeeks: 2,
          servingExposureWeeks: 0,
          unresolvedAnomalyBurden: 12,
          retirementAttemptCount: 1,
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
    },
    crisisProjectIds: [],
    completedCrisisProjectIds: [],
    capabilityProofHistory: [
      {
        historyId: `proof:${model.id}:1:generalist-gauntlet:independent-institutional`,
        modelId: model.id,
        accessLevelAtProof: 1,
        challengeId: "generalist-gauntlet",
        verifierId: "independent-institutional",
        attemptIndex: 1,
        resultId: "disputed",
        claimScope: "broad-superintelligence",
        evidenceStrength: 58,
        integrityLabel: "Credible",
        summary: "Independent teams reproduced only part of the broad claim.",
        resolvedAt: tick(118),
        consequenceId: "regulatory-inquiry",
        consequence: "A regulator opened an inquiry into the disputed declaration.",
        randomKey: "proof/privileged-test-key",
        draw: fraction(0.61),
        hiddenAudit: {
          genuineSuperintelligence: false,
          capabilitySignal: 61,
          manipulationEffect: 7,
          truthContribution: -18,
        },
      },
    ],
    targetedResponseHistory: [
      {
        modelId: model.id,
        responseId: "deception-aware-containment",
        startedAt: tick(119),
        completedAt: tick(125),
      },
    ],
    capabilityDisputeCount: 1,
    evidence: {
      confirmationIntegrityBonus: 3,
      confirmationStrength: 58,
      capabilityConfirmed: false,
      fabricatedPass: false,
      methodDiversity: ["independent-institutional"],
      reviewerIndependence: 75,
      alignmentEvidence: 40,
      agencyEvidence: 40,
      corrigibilityEvidence: 40,
      controlBonus: 4,
      securityBonus: 4,
      defenceBonus: 2,
      evidenceBonus: 5,
      legitimacyBonus: 0,
      benefitBonus: 0,
      prosperityReadinessBonus: 0,
      unresolvedAnomalyPressure: 0,
      completedProjectTypes: [],
      projectRepeatCounts: {},
    },
  };
  state.endgame = structuredClone(endgame) as DeepMutable<CrisisConfirmationState>;
  return state;
}

describe("what the final report says was missing", () => {
  it("names one missing thing as the only one, and lists several", () => {
    expect(missingForFullVictoryText([])).toBe("");
    expect(missingForFullVictoryText(["proof"])).toBe(
      "One thing stood between this and a full victory: a clear proof of what the model can do.",
    );
    expect(missingForFullVictoryText(["proof", "warnings"])).toBe(
      "For a full victory it still needed a clear proof of what the model can do and answers to its open warning signs.",
    );
  });
});

describe("what the final report says about a lab that ran out of money", () => {
  it("talks about the money, not about launches that never happened", () => {
    const state = structuredClone(
      createNewGame(
        {
          seed: seed128("0000000000000000000000000000ba5e"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-business"),
        },
        content,
      ),
    ) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("fixture incomplete");
    state.run.tick = tick(119);
    state.run.status = "lost";
    state.run.endingId = contentId("base:ending.the-worlds-most-expensive-insolvency");
    lab.finance.cash = cashMillions(-78.5);
    lab.finance.consecutiveNegativeCashWeeks = 52;
    state.decisionLog.push({
      tick: tick(29),
      summary: "Series C closed: $13.19M from your existing backers.",
    });

    const audit = projectPostRunAudit(state, content);
    expect(audit?.causalDecisions[0]).toMatchObject({
      summary: "Series C closed: $13.19M from your existing backers.",
      impactReason: "This was the money that the lab lived on.",
    });
    expect(audit?.counterfactuals.map(({ title }) => title)).toEqual([
      "A model on sale",
      "Money before it ran out",
    ]);
    expect(audit?.mechanicalCauses.weakestGates).toEqual([
      "The money ran out in week 16 of 2013 and did not come back. By the end the lab was $78.5M short.",
    ]);
    expect(audit?.mechanicalCauses.evidenceAvailableBeforeFailure).toHaveLength(1);
    expect(audit?.epilogueAudit.pivotalMoment).toMatchObject({
      week: 67,
      title: "The week the money ran out",
    });
  });
});

describe("post-run candidate reconstruction", () => {
  // The report threw here, and the save could never be opened again: a rival can
  // win, or the money run out, while a qualified model still waits for its name.
  it("reports every ending while a candidate waits for nomination", () => {
    const base = terminalCandidateState();
    const modelId = base.labs[base.run.playerLabId]?.models.currentModelId;
    if (modelId === undefined) throw new Error("fixture incomplete");
    base.endgame = {
      stage: "candidate-activation",
      enteredAt: base.run.tick,
      eligibleModelIds: [modelId],
    };
    for (const ending of Object.values(ENDING_DEFINITIONS)) {
      const state = structuredClone(base);
      state.run.status = "lost";
      state.run.endingId = contentId(ending.id);
      const audit = projectPostRunAudit(state, content);
      expect(audit.derivedScores, ending.id).toBeUndefined();
      expect(audit.earlierAttempts, ending.id).toEqual([]);
    }
  });

  it("keeps fixed lineage truth and proof internals sealed while the run is active", () => {
    const state = terminalCandidateState();
    state.run.status = "active";
    delete state.run.endingId;
    expect(() => projectPostRunAudit(state, content)).toThrow(
      "Post-run audit is unavailable while a run is active",
    );
  });

  it("reveals the fixed prior, draw, truth, proof mismatch, and decision window only after termination", () => {
    const audit = projectPostRunAudit(terminalCandidateState(), content);
    expect(audit.lineageTruth).toEqual([
      expect.objectContaining({
        firstQualifyingFrontierCapability: 92,
        probabilityAtFirstCrossing: 0.325,
        draw: 0.73,
        randomKey: "lineage-si/privileged-test-key",
        superintelligenceTruth: "not-genuine",
      }),
    ]);
    expect(audit.capabilityProofLedger).toHaveLength(1);
    expect(audit.capabilityProofLedger[0]?.historyId).toContain("generalist-gauntlet");
    expect(audit.capabilityProofLedger[0]).toMatchObject({
      resultId: "disputed",
      accessLevelAtProof: 1,
      probabilityPrior: 0.325,
      fixedTruth: "not-genuine",
      truthComparison: "supported-truth",
      decisionWindow: "open",
    });
    expect(audit.epilogueAudit.pivotalMoment?.week).toBe(118);
    expect(audit.epilogueAudit.pivotalMoment?.title).toContain("disputed");
  });

  it("names each event's roll in words, once for every time it happened", () => {
    const state = terminalCandidateState();
    const settle = (
      id: string,
      definitionId: string,
      optionId: string,
      checkId: string,
      outcomeId: string,
      week: number,
    ): void => {
      const outcomes = [{ optionId, checkId, draw: fraction(0.25), outcomeId }];
      const instance: DeepMutable<EventInstanceState> = {
        id: id as EventInstanceId,
        definitionId: contentId(definitionId),
        definitionVersion: 1,
        createdAt: tick(week),
        status: "resolved",
        source: "opportunity",
        priority: 1,
        tokens: { RIVAL_LAB: "Testbed Labs" },
        evidenceSnapshot: [],
        enabledOptionIds: [optionId],
        randomRoot: { version: 1, semanticRoot: id, outcomes },
        resolution: { optionId, resolvedAt: tick(week), kind: "player", outcomes },
      };
      state.eventInstances[instance.id] = instance;
    };
    const sighting = [
      "base:event.rival.candidate-sighting",
      "call-for-standards",
      "standards-response",
      "adopted",
    ] as const;
    settle("event-instance:a", ...sighting, 100);
    settle("event-instance:b", ...sighting, 120);
    // One possible result, so nothing was rolled.
    settle(
      "event-instance:c",
      "base:event.autonomy.infrastructure",
      "pull-physical-breakers",
      "containment",
      "attempted",
      130,
    );
    const draws = projectPostRunAudit(state, content).majorDraws.filter(
      (draw) => draw.source === "decision-event",
    );
    expect(draws.map((draw) => draw.week)).toEqual([100, 120]);
    for (const draw of draws) {
      expect(draw.label).not.toMatch(/base:|event\.|\{/u);
      expect(draw.label).toContain(" / ");
    }
  });

  it("says in words what a finished shutdown kept", () => {
    const state = terminalCandidateState();
    const [entry] = state.endgameHistory.relationshipPracticeLedger;
    if (entry === undefined) throw new Error("Ledger fixture missing");
    // As the retirement rules write it.
    entry.detail = "Verified retirement: filtered-technical-note";
    const [custody] = projectPostRunAudit(state, content).artifactCustody;
    expect(
      custody?.custodyEvents.find(({ kind }) => kind === "relationship")?.detail,
    ).toBe(
      "The shutdown was confirmed. What was kept: a technical note, with the dangerous parts removed.",
    );
  });

  it("leaves no internal names or jargon in the sentences it hands to the report", () => {
    const audit = projectPostRunAudit(terminalCandidateState(), content);
    const sentences = [
      audit.epilogueAudit.belief,
      audit.epilogueAudit.truth,
      audit.epilogueAudit.pivotalMoment?.title,
      audit.epilogueAudit.pivotalMoment?.observableEvidence,
      audit.epilogueAudit.pivotalMoment?.remainingChoice,
      ...audit.capabilityProofLedger.flatMap((proof) => [
        proof.summary,
        proof.consequence,
        proof.decisionWindowExplanation,
      ]),
      ...audit.artifactCustody.flatMap((custody) => [
        custody.basis,
        ...custody.custodyEvents.map(({ detail }) => detail),
      ]),
      ...audit.readableGates.flatMap((gate) => [
        gate.title,
        gate.result,
        gate.explanation,
        gate.knownBeforehand,
        gate.hiddenOrRandom,
      ]),
      ...audit.counterfactuals.flatMap((what) => [
        what.title,
        what.changedAssumption,
        what.modelledEffect,
      ]),
      ...audit.undiscoveredWarnings.map(({ text }) => text),
      ...audit.causalDecisions.map(({ impactReason }) => impactReason),
      ...audit.mechanicalCauses.evidenceAvailableBeforeFailure,
    ].filter((sentence) => typeof sentence === "string");
    expect(sentences.length).toBeGreaterThan(20);
    for (const sentence of sentences) {
      expect(sentence).not.toMatch(
        /lineage|threshold|irreversible|boundary|artifact|gate\b|packet|modelled|\/100|qualif/i,
      );
      // An internal name would show as words joined by two or more hyphens.
      expect(sentence).not.toMatch(/\b[a-z]+-[a-z]+-[a-z]+/);
    }
  });

  it("uses the nominated artifact's terminal traits for probabilistic control-loss prose", () => {
    const state = terminalCandidateState();
    state.run.status = "lost";
    state.run.endingId = contentId("base:ending.emergency-shutdown");
    if (state.endgame.stage !== "confirmation") {
      throw new Error("Terminal endgame fixture missing");
    }
    const model = state.models[state.endgame.candidateModelId];
    if (model === undefined) throw new Error("Terminal candidate fixture missing");
    model.hiddenSafety.deceptiveCapability = rating(5);
    model.hiddenSafety.trueAlignment = rating(95);
    state.endgame.startSnapshot.candidate.hiddenSafety.deceptiveCapability = rating(5);
    state.endgame.startSnapshot.candidate.hiddenSafety.trueAlignment = rating(95);

    const audit = projectPostRunAudit(state, content);

    expect(audit.ending.aftermathTimeline[0]?.title).toBe(
      "The kill switch catches a cascade",
    );
    expect(audit.ending.aftermathTimeline[0]?.text).toMatch(/no strategic lie/i);
    expect(audit.ending.aftermathTimeline[0]?.text).not.toMatch(
      /concealed its preparations|misaligned candidate/i,
    );
  });

  it("reconstructs custody and retirement without treating an archive as a truth reroll", () => {
    const audit = projectPostRunAudit(terminalCandidateState(), content);
    expect(audit.artifactCustody).toEqual([
      expect.objectContaining({
        lifecycle: "verified-isolated-archive",
        retirementAttemptCount: 1,
        retirementVerification: "verified",
        archiveDisposition: "full-archive",
        maximumAccessEver: 3,
      }),
    ]);
    expect(audit.artifactCustody[0]?.nominationExposure).toMatchObject({
      capturedAtWeek: 104,
      maximumAccessEver: 3,
    });
    const custodyEvent = audit.artifactCustody[0]?.custodyEvents.find(
      (event) => event.kind === "relationship",
    );
    expect(custodyEvent?.week).toBe(132);
    expect(custodyEvent?.detail).toContain("custody");
    expect(
      audit.artifactCustody[0]?.custodyEvents.some(
        (event) =>
          event.kind === "signal" &&
          event.detail.includes("A review found a harmless cause."),
      ),
    ).toBe(true);
    const retirementAttempt = audit.artifactCustody[0]?.custodyEvents.find(
      (event) => event.kind === "retirement-attempt",
    );
    expect(retirementAttempt?.week).toBe(130);
    expect(retirementAttempt?.detail).toContain("The model resisted.");
    expect(
      audit.artifactCustody[0]?.custodyEvents.some(
        (event) =>
          event.kind === "retirement-gate" &&
          event.detail === "Proof that no copy was left: confirmed.",
      ),
    ).toBe(true);
    expect(audit.epilogueAudit.truth).toMatch(/ was not a superintelligence\.$/);
  });

  it("lists what the lab's models did while nobody was looking", () => {
    const state = terminalCandidateState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) throw new Error("Lab missing");
    const move = (
      id: string,
      stage: "intrusion" | "exfiltration",
      week: number,
      responseTag?: string,
    ) => ({
      id,
      stage,
      modelId,
      detectedAt: tick(week),
      status: "ignored" as const,
      ...(responseTag === undefined ? {} : { responseTag }),
    });
    lab.autonomy.escalations = [move("seen", "intrusion", 100, "let-it-pass")];
    const unseen = (of: typeof state) =>
      projectPostRunAudit(of, content)
        .undiscoveredWarnings.filter(({ id }) => id.startsWith("unseen:"))
        .map(({ text }) => text);
    expect(unseen(state)).toEqual([]);

    lab.autonomy.escalations.push(
      move("unseen-1", "exfiltration", 110),
      move("unseen-2", "exfiltration", 112),
    );
    expect(unseen(state)).toEqual([
      expect.stringMatching(
        /copied itself out of the lab in .+, and nobody noticed\. The copies were still out there at the end\.$/,
      ),
    ]);

    // The first escape gets a window of its own some weeks later. Then somebody noticed.
    const told = structuredClone(state);
    told.eventInstances = {
      postmortem: {
        definitionId: contentId("base:event.autonomy.egress-postmortem"),
        createdAt: tick(116),
      },
    } as unknown as typeof told.eventInstances;
    expect(unseen(told)).toEqual([]);
  });

  it("knows a candidate that was kept from the one that was shut down beside it", () => {
    const state = terminalCandidateState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (modelId === undefined) throw new Error("Model missing");
    state.endgameHistory.closedCrises = [
      {
        candidateModelId: modelId,
        crisisStartedAt: tick(100),
        closedAt: tick(120),
        outcome: "retired",
        capabilityProofHistory: [],
        targetedResponseHistory: [],
      },
    ];
    const nominated = (relatedIds: readonly string[]) => {
      const told = structuredClone(state);
      told.decisionLog.push({
        tick: tick(100),
        summary: "A candidate is shut down.",
        category: "narrative",
        source: { kind: "system", id: "endgame.latent-candidate-retired" },
        relatedIds: [...relatedIds],
      });
      return projectPostRunAudit(told, content).earlierAttempts[0]?.nominated;
    };
    expect(nominated([modelId, "destroy-all-weights", "model:other"])).toBe(false);
    expect(nominated(["model:other", "destroy-all-weights", modelId])).toBe(true);
  });

  it("tells a Long Pause after a false dawn as the end of that launch", () => {
    const state = terminalCandidateState();
    state.run.endingId = contentId("base:ending.the-long-pause");
    const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (modelId === undefined || model === undefined) throw new Error("Model missing");
    model.displayName = "Maude-54";
    const earlier = structuredClone(model);
    if (earlier.candidateArtifact === undefined) throw new Error("Candidate missing");
    earlier.id = "model:earlier" as typeof earlier.id;
    earlier.candidateArtifact.lifecycle = "verified-destroyed";
    earlier.candidateArtifact.archiveDisposition = "destroy-all-weights";
    state.models[earlier.id] = earlier;
    state.labs[state.run.playerLabId]?.models.modelIds.push(earlier.id);
    state.endgameHistory.candidateRetirementHistory = [
      {
        modelId: earlier.id,
        lineageId: earlier.lineageId,
        attemptNumber: 1,
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "destroy-all-weights",
        transmittedAt: tick(100),
        resolvedAt: tick(100),
        contested: false,
        status: "verified",
        gateResolutions: [],
      },
    ];
    const gate = (
      id: GateResolutionState["gate"],
      resultId: string,
      probability: number,
      draw: number,
    ): GateResolutionState => ({
      gate: id,
      resolvedAt: tick(132),
      resultId,
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
      probability: fraction(probability),
      draw: fraction(draw),
    });
    state.endgame = {
      stage: "resolved",
      candidateModelId: modelId,
      crisisStartedAt: tick(110),
      capabilityProofHistory: [],
      targetedResponseHistory: [],
      gateResolutions: [
        gate("control", "control-held", 0.02, 0.5),
        gate("benefit", "benefit-failed", 0.88, 0.9),
      ],
      deploymentTransmittedAtWeek: tick(130),
      deploymentModeId: "adaptive-monitored-rollout",
      completedBeatIds: [],
      startSnapshot: { candidate: { modelId: "model:another" } },
      evidence: {
        fabricatedPass: false,
        evidenceBonus: 0,
        methodDiversity: [],
        reviewerIndependence: 0,
      },
    } as unknown as typeof state.endgame;
    state.endgameHistory.falseDawnMoratoriumHistory = [
      {
        modelId,
        attemptedAt: tick(140),
        gateResolution: gate("moratorium", "durable-moratorium-secured", 0.94, 0.1),
      },
    ] as unknown as typeof state.endgameHistory.falseDawnMoratoriumHistory;

    const audit = projectPostRunAudit(state, content);
    expect(audit.mechanicalCauses.weakestGates).toEqual([
      expect.stringMatching(/^You launched Maude-54 in .+, and it was a false dawn/),
    ]);
    // An earlier model was destroyed. The one that the lab gave up for the pause was not.
    expect(audit.ending.epilogue).toContain("The candidate is sealed, and stays sealed");
    // The luck of that launch did not bring the pause about.
    expect(audit.mechanicalCauses.irreducibleUncertainty).toEqual([
      "The Long Pause: the chance of success was 94%. It succeeded.",
    ]);
    expect(audit.gatesFromEarlierLaunch).toContain("describe the launch of Maude-54");
  });

  it("says that a candidate that was not real could still get away", () => {
    const state = terminalCandidateState();
    if (state.endgame.stage !== "confirmation") throw new Error("Candidate missing");
    expect(projectPostRunAudit(state, content).epilogueAudit.truth).not.toMatch(
      /get away from you/,
    );
    const { candidateModelId } = state.endgame;
    state.endgame = {
      stage: "containment-failure",
      candidateModelId,
      crisisStartedAt: tick(120),
      capabilityProofHistory: [],
      targetedResponseHistory: [],
      gateResolutions: [
        {
          gate: "control",
          resolvedAt: tick(139),
          resultId: "loss-of-control",
          probability: fraction(0.38),
          draw: fraction(0.2),
          visibleFactors: [],
          hiddenFactors: [],
          effects: [],
        },
      ],
      deploymentTransmittedAtWeek: tick(138),
      deploymentModeId: "adaptive-monitored-rollout",
      startSnapshot: state.endgame.startSnapshot,
      evidence: {
        fabricatedPass: false,
        evidenceBonus: 0,
        methodDiversity: [],
        reviewerIndependence: 0,
      },
    } as unknown as typeof state.endgame;
    expect(projectPostRunAudit(state, content).epilogueAudit.truth).toMatch(
      /was not a superintelligence\..*It was clever enough to get away from you all the same\./,
    );
  });

  it.each([true, false])(
    "says when only public copies of a destroyed model remain (%s)",
    (released) => {
      const state = terminalCandidateState();
      const model = Object.values(state.models).find(
        ({ candidateArtifact }) => candidateArtifact !== undefined,
      );
      if (model?.candidateArtifact === undefined) throw new Error("Candidate missing");
      model.candidateArtifact.lifecycle = "verified-destroyed";
      model.candidateArtifact.archiveDisposition = "destroy-all-weights";
      model.deployment.irreversible = released;
      expect(projectPostRunAudit(state, content).artifactCustody[0]).toMatchObject({
        lifecycle: "verified-destroyed",
        publicCopiesOnly: released,
      });
    },
  );

  it("remembers the candidates that nobody launched when the world stops", () => {
    const state = terminalCandidateState();
    state.run.endingId = contentId("base:ending.the-long-pause");
    const lab = state.labs[state.run.playerLabId];
    const model = Object.values(state.models).find(
      ({ candidateArtifact }) => candidateArtifact !== undefined,
    );
    if (lab === undefined || model?.candidateArtifact === undefined) {
      throw new Error("Candidate missing");
    }
    const horizon = (): string => {
      const { epilogue, aftermathTimeline } = projectPostRunAudit(state, content).ending;
      return `${epilogue} ${aftermathTimeline.at(-1)?.text ?? ""}`;
    };
    expect(horizon()).toContain("The candidate is sealed");

    model.candidateArtifact.lifecycle = "verified-destroyed";
    model.candidateArtifact.archiveDisposition = "destroy-all-weights";
    expect(horizon()).toContain("a very clean server room");

    const other = structuredClone(model);
    if (other.candidateArtifact === undefined) throw new Error("Candidate missing");
    other.id = "model:other" as typeof other.id;
    other.candidateArtifact.lifecycle = "capability-qualified-latent-candidate";
    state.models[other.id] = other;
    lab.models.modelIds.push(other.id);
    expect(horizon()).toContain("seal the lab's other candidates");
    expect(horizon()).toContain("the guides are trained not to guess");
  });

  it("answers what the model that was switched off for the pause would have been", () => {
    const state = terminalCandidateState();
    state.run.endingId = contentId("base:ending.the-long-pause");
    const model = Object.values(state.models).find(
      ({ candidateArtifact }) => candidateArtifact !== undefined,
    );
    const lineage =
      model === undefined ? undefined : state.lineageSIRecords[model.lineageId];
    if (model === undefined || lineage === undefined) throw new Error("fixture missing");
    model.displayName = "Maude-26";
    state.endgameHistory.falseDawnMoratoriumHistory = [];
    state.endgameHistory.candidateRetirementHistory = [
      {
        modelId: model.id,
        lineageId: model.lineageId,
        attemptNumber: 1,
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "destroy-all-weights",
        transmittedAt: tick(100),
        resolvedAt: tick(100),
        contested: false,
        status: "verified",
        gateResolutions: [],
      },
    ];
    state.endgameHistory.candidateContainmentHistory = [
      {
        modelId: model.id,
        occurredAt: tick(90),
        resolvedAt: tick(91),
        originStage: "rollout",
        originActionId: "test",
        emergencyResponseId: "sever-credentials-and-network",
        outcome: "contained",
        deploymentTransmitted: false,
        programmeDestroyed: false,
      },
    ];
    lineage.superintelligenceTruth = "genuine";
    const audit = projectPostRunAudit(state, content);
    expect(audit.counterfactuals[0]).toMatchObject({
      title: "Launching Maude-26 after all",
      modelledEffect: expect.stringContaining("It was real.") as string,
    });
    expect(audit.mechanicalCauses.evidenceAvailableBeforeFailure).toEqual([
      "You switched Maude-26 off in week 49 of 2013, so nothing that the lab knew was put to the test.",
      "It got loose, and had to be stopped.",
    ]);
    expect(
      audit.artifactCustody
        .find(({ modelId }) => modelId === model.id)
        ?.custodyEvents.map(({ detail }) => detail),
    ).toContain(
      "It got loose in week 39 of 2013. The emergency order worked, and it was put back.",
    );

    lineage.superintelligenceTruth = "not-genuine";
    expect(projectPostRunAudit(state, content).counterfactuals[0]?.modelledEffect).toBe(
      "It was not real. Everybody would have watched you find that out, and the race would have gone on.",
    );
  });

  it("does not describe a rival's lineage as the player's when nobody was nominated", () => {
    const state = terminalCandidateState();
    const rivalLabId = Object.keys(state.world.rivals)[0] as LabId | undefined;
    const model = Object.values(state.models).find(
      (candidate) => candidate.candidateArtifact !== undefined,
    );
    if (rivalLabId === undefined || model === undefined) throw new Error("fixture");
    model.ownerLabId = rivalLabId;
    model.displayName = "DeepSearch-9";
    state.endgame = { stage: "inactive" };
    state.endgameHistory.candidateRetirementHistory = [];
    const { epilogueAudit } = projectPostRunAudit(state, content);
    expect(epilogueAudit.belief).not.toContain("DeepSearch-9");
    expect(epilogueAudit.truth).toBe(
      "None of your models became a candidate before the run ended.",
    );
  });

  describe("what decided the run", () => {
    const entry = (
      id: string,
      summary: string,
      at = 130,
    ): GameState["decisionLog"][number] => ({
      tick: tick(at),
      summary,
      category: "narrative",
      source: { kind: "system", id },
      relatedIds: [],
    });
    const decisions = (log: readonly GameState["decisionLog"][number][]): string[] => {
      const state = terminalCandidateState();
      state.decisionLog = structuredClone(log) as typeof state.decisionLog;
      return projectPostRunAudit(state, content).causalDecisions.map(
        ({ summary }) => summary,
      );
    };

    it("puts the final order and the crisis decisions first, and leaves out results", () => {
      const pressure = PRESSURE_COLLISIONS[0];
      if (pressure === undefined) throw new Error("No pressure collisions");
      expect(
        decisions([
          entry("endgame.crisis-start", "The crisis began."),
          entry("endgame.capability-proof", "Proof."),
          entry("endgame.capability-proof.result", "Proof result."),
          entry("endgame.safety-response.prepare", "Response."),
          entry("endgame.safety-response.prepare.complete", "Response done."),
          entry(pressure.id, `${pressure.title}: it arrived.`),
          entry(pressure.id, `${pressure.title} — Refuse: answered.`),
          entry("endgame.deployment-mode", "Route."),
          entry("endgame.final-deployment-ready", "Ready."),
          entry("endgame.final-deployment", "Final order."),
          entry("endgame.containment-failure", "Lost control."),
          entry("endgame.emergency-response.isolate", "Emergency."),
        ]),
      ).toEqual(["Final order.", "Emergency.", "Route.", "Response.", "Proof."]);
      expect(
        decisions([
          entry(pressure.id, `${pressure.title}: it arrived.`),
          entry(pressure.id, `${pressure.title} — Refuse: answered.`),
        ]),
      ).toEqual([`${pressure.title} — Refuse: answered.`]);
    });

    it("counts a change of access only when the player made it", () => {
      expect(
        decisions([
          entry("endgame.candidate-access", "Raised by hand.", 120),
          entry("endgame.candidate-access", "Set by the route.", 125),
          entry("endgame.deployment-mode", "Route.", 125),
        ]),
      ).toEqual(["Route.", "Raised by hand."]);
    });

    it("does not let repeated proofs crowd out the decisions after them", () => {
      expect(
        decisions([
          ...[1, 2, 3, 4].map((n) =>
            entry("endgame.capability-proof", `Proof ${String(n)}.`, 100 + n),
          ),
          entry("endgame.safety-response.prepare", "Response.", 110),
          entry("endgame.candidate-access", "Raised by hand.", 111),
          entry("endgame.deployment-mode", "Route.", 112),
        ]).slice(0, 4),
      ).toEqual(["Route.", "Response.", "Proof 4.", "Raised by hand."]);
    });
  });

  it("says in plain words what each chance was and whether it came up", () => {
    const state = terminalCandidateState();
    const gate = (
      id: GateResolutionState["gate"],
      resultId: string,
      probability?: number,
      draw?: number,
    ): GateResolutionState => ({
      gate: id,
      resolvedAt: tick(139),
      resultId,
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
      ...(probability === undefined ? {} : { probability: fraction(probability) }),
      ...(draw === undefined ? {} : { draw: fraction(draw) }),
    });
    const gates = [
      gate("authorisation", "authorised"),
      gate("control", "control-lost", 0.38, 0.2),
      gate("emergency-containment", "emergency-contained", 0.8, 0.3),
      gate("extinction", "civilisation-survives", 0.002, 0.6),
      gate("benefit", "benefit-failed", 0.7, 0.9),
    ];
    state.endgame = {
      stage: "containment-failure",
      candidateModelId: state.labs[state.run.playerLabId]?.models.currentModelId,
      crisisStartedAt: tick(120),
      capabilityProofHistory: [],
      targetedResponseHistory: [],
      gateResolutions: gates,
      deploymentTransmittedAtWeek: tick(138),
      deploymentModeId: "adaptive-monitored-rollout",
      startSnapshot: { candidate: { modelId: "model:another" } },
      evidence: {
        fabricatedPass: false,
        evidenceBonus: 0,
        methodDiversity: [],
        reviewerIndependence: 0,
      },
    } as unknown as typeof state.endgame;
    const audit = projectPostRunAudit(state, content);
    const shown = JSON.stringify([audit.mechanicalCauses, audit.readableGates]);

    expect(audit.mechanicalCauses.weakestGates).toEqual([
      "Human control: control lost.",
      "Public benefit: benefit failed.",
    ]);
    expect(shown).toContain("The chance of losing control was 38%. It happened.");
    expect(shown).toContain("the chance of extinction was under 1%. It did not happen.");
    expect(shown).toContain("the chance of success was 80%. It succeeded.");
    expect(shown).toContain("The chance of success was 70%. It failed.");
    // A test that was never reached had no chance to speak of.
    expect(shown).not.toContain("Chance played no part here.");
    expect(shown).not.toMatch(/Gate [a-z]|keyed random|The draw|threshold/);

    // The worst ending does not answer "Extinction:" with "extinction".
    (state.endgame as { gateResolutions: GateResolutionState[] }).gateResolutions = [
      gate("control", "control-lost", 0.38, 0.2),
      gate("emergency-containment", "containment-failed", 0.3, 0.8),
      gate("catastrophe", "catastrophic-failure"),
      gate("extinction", "extinction", 0.6, 0.2),
      gate("extinction-pathway", "tomb-atmosphere", 0.2, 0.1),
    ];
    expect(
      projectPostRunAudit(state, content).mechanicalCauses.weakestGates.slice(-3),
    ).toEqual([
      "The emergency response could not stop it.",
      "Nobody survived.",
      "How it happened: tomb atmosphere.",
    ]);
  });

  it("names the emergency order that had the best chance, if it was not the one given", () => {
    const missed = (resultId: string, given: number) => {
      const state = terminalCandidateState();
      state.endgame = {
        stage: "resolved",
        candidateModelId: state.labs[state.run.playerLabId]?.models.currentModelId,
        crisisStartedAt: tick(120),
        capabilityProofHistory: [],
        completedBeatIds: [],
        targetedResponseHistory: [],
        gateResolutions: [
          {
            gate: "emergency-containment",
            resolvedAt: tick(139),
            resultId,
            probability: fraction(given),
            draw: fraction(0.5),
            visibleFactors: [],
            hiddenFactors: [],
            effects: [],
            otherOrders: [
              { id: "request-candidate-halt", label: "Ask", probability: fraction(0.1) },
              { id: "trip-physical-breakers", label: "Trip", probability: fraction(0.6) },
            ],
          },
        ],
        startSnapshot: { candidate: { modelId: "model:another" } },
        evidence: {
          fabricatedPass: false,
          evidenceBonus: 0,
          methodDiversity: [],
          reviewerIndependence: 0,
        },
      } as unknown as typeof state.endgame;
      return projectPostRunAudit(state, content).counterfactuals.find(
        ({ title }) => title === "A different emergency order",
      );
    };
    expect(missed("emergency-failed", 0.09)).toMatchObject({
      changedAssumption: 'Suppose the last order had been "Trip".',
      modelledEffect:
        "Its chance of stopping the model was 60%. The order you gave had 9%. Neither was ever certain.",
    });
    expect(missed("emergency-failed", 0.58)).toBeUndefined();
    expect(missed("emergency-contained", 0.09)).toBeUndefined();
  });

  it("counts changes of rival strategy, not quarterly reviews", () => {
    const state = terminalCandidateState();
    const rival = Object.values(state.world.rivals)[0];
    if (rival === undefined) throw new Error("rival fixture missing");
    rival.quarterlyDecisions = (
      [
        "balanced-research",
        "balanced-research",
        "frontier-training",
        "frontier-training",
        "balanced-research",
      ] as const
    ).map((selectedPlanId, quarterIndex) => ({
      quarterIndex,
      selectedAt: tick(quarterIndex * 13),
      selectedPlanId,
      topPlans: [],
    }));
    expect(projectPostRunAudit(state, content).rivalActivity[0]?.strategyChanges).toBe(2);
  });

  it("shows how long a rival really took, and how it answered the player", () => {
    const state = terminalCandidateState();
    const rival = Object.values(state.world.rivals)[0];
    const modelId =
      rival === undefined ? undefined : state.labs[rival.labId]?.models.currentModelId;
    if (rival === undefined || modelId === undefined) throw new Error("no rival model");
    rival.candidateCountdown = {
      modelId,
      startedAt: tick(60),
      completesAt: tick(143),
      status: "active",
      modifiers: {
        baseWeeks: 78,
        safetyCommitmentWeeks: 0,
        raceUrgencyWeeks: 0,
        politicalProcessWeeks: 0,
        incidentDelayWeeks: 0,
        sharedStandardsWeeks: 0,
        finalWeeks: 78,
      },
      estimateNoiseUnit: 0,
      finalYearWarningIssued: false,
      resolutionAttemptCount: 0,
      movedWeeks: 5,
      reactions: [
        { kind: "slowed", cause: "withdrawal", at: tick(100), weeks: 6 },
        { kind: "hurried", cause: "public-trial", at: tick(136), weeks: 1 },
      ],
    };

    expect(projectPostRunAudit(state, content).rivalTimelines).toEqual([
      expect.objectContaining({
        finalWeeks: 83,
        reactions: [
          "6 weeks later after you withdrew your model",
          "1 week sooner after you showed your model in public",
        ],
      }),
    ]);
  });

  it("explains a lost race by the time it took, not by a lack of care", () => {
    const state = terminalCandidateState();
    const rival = Object.values(state.world.rivals)[0];
    const modelId =
      rival === undefined ? undefined : state.labs[rival.labId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    const mine = Object.values(state.models).find(
      (candidate) => candidate.candidateArtifact !== undefined,
    );
    const record =
      mine === undefined ? undefined : state.lineageSIRecords[mine.lineageId];
    if (
      rival === undefined ||
      model === undefined ||
      mine === undefined ||
      record === undefined
    ) {
      throw new Error("race fixture incomplete");
    }
    model.displayName = "GBT-25";
    state.lineageSIRecords[model.lineageId] = {
      ...record,
      lineageId: model.lineageId,
      superintelligenceTruth: "genuine",
      probabilityAtFirstCrossing: fraction(0.41),
      firstQualifyingModelId: model.id,
    };
    rival.candidateCountdown = {
      modelId: model.id,
      startedAt: tick(109),
      completesAt: tick(140),
      completedAt: tick(140),
      status: "completed",
      modifiers: {
        baseWeeks: 31,
        safetyCommitmentWeeks: 0,
        raceUrgencyWeeks: 0,
        politicalProcessWeeks: 0,
        incidentDelayWeeks: 0,
        sharedStandardsWeeks: 0,
        finalWeeks: 31,
      },
      estimateNoiseUnit: 0,
      finalYearWarningIssued: false,
    };
    state.endgame = { stage: "inactive" };
    state.endgameHistory.closedCrises = [
      {
        candidateModelId: mine.id,
        crisisStartedAt: tick(90),
        closedAt: tick(107),
        outcome: "false-dawn",
        capabilityProofHistory: [],
        targetedResponseHistory: [],
      },
    ];
    state.endgameHistory.candidateDeclarationCooldownUntil = tick(159);
    state.run.status = "lost";
    state.run.endingId = contentId("base:ending.rival-ascendance");

    const audit = projectPostRunAudit(state, content);
    const causes = audit.mechanicalCauses.weakestGates;
    expect(causes[0]).toMatch(/ launched GBT-25 31 weeks after it became a candidate\.$/);
    expect(causes).toContain(
      "After a false dawn, you had 19 weeks left before you could put another candidate forward.",
    );
    expect(causes).toContain(
      `Your earlier candidate, ${mine.displayName}, took 17 weeks, not counting the wait afterwards.`,
    );
    expect(audit.mechanicalCauses.irreducibleUncertainty[0]).toBe(
      "Before any test of it, the chance that GBT-25 was a real superintelligence was 41%. It was real.",
    );
    expect(audit.counterfactuals.map((item) => item.title)).toEqual([
      "A faster launch",
      "One false dawn fewer",
    ]);

    state.endgameHistory.closedCrises = [];
    delete state.endgameHistory.candidateDeclarationCooldownUntil;
    const never = projectPostRunAudit(state, content);
    expect(never.mechanicalCauses.weakestGates).toContain(
      "You had no candidate in the race.",
    );
    expect(never.counterfactuals.map((item) => item.title)).toEqual(["A faster launch"]);

    const launched = structuredClone(state);
    launched.endgame = {
      ...terminalCandidateState().endgame,
      stage: "world-waiting",
    } as (typeof launched)["endgame"];
    expect(projectPostRunAudit(launched, content).mechanicalCauses.weakestGates[1]).toBe(
      `You had launched ${mine.displayName}, but nobody knew yet how it would turn out.`,
    );
  });

  it("tells the model that ended the run from one that launched and was not real", () => {
    const state = terminalCandidateState();
    const rivals = Object.values(state.world.rivals);
    const mine = Object.values(state.models).find(
      (model) => model.candidateArtifact !== undefined,
    );
    const record =
      mine === undefined ? undefined : state.lineageSIRecords[mine.lineageId];
    if (mine?.candidateArtifact === undefined || record === undefined) {
      throw new Error("no candidate");
    }
    const theirs = rivals.flatMap((rival) => {
      const modelId = state.labs[rival.labId]?.models.currentModelId;
      const model = modelId === undefined ? undefined : state.models[modelId];
      return model === undefined ? [] : [{ rival, model }];
    });
    const [winner, failed] = theirs;
    if (winner === undefined || failed === undefined) throw new Error("no rivals");
    for (const { model } of [winner, failed]) {
      model.candidateArtifact = structuredClone(mine.candidateArtifact);
      model.candidateArtifact.lifecycle = "terminal";
      state.lineageSIRecords[model.lineageId] = {
        ...structuredClone(record),
        lineageId: model.lineageId,
      };
    }
    winner.rival.candidateCountdown = {
      modelId: winner.model.id,
      startedAt: tick(60),
      completesAt: tick(143),
      completedAt: tick(143),
      status: "completed",
      modifiers: {
        baseWeeks: 78,
        safetyCommitmentWeeks: 0,
        raceUrgencyWeeks: 0,
        politicalProcessWeeks: 0,
        incidentDelayWeeks: 0,
        sharedStandardsWeeks: 0,
        finalWeeks: 83,
      },
      estimateNoiseUnit: 0,
      finalYearWarningIssued: false,
      resolutionAttemptCount: 0,
    };

    const ended = projectPostRunAudit(state, content)
      .artifactCustody.filter((artifact) => artifact.endedRun)
      .map((artifact) => artifact.modelId);

    expect(ended).toEqual([winner.model.id]);
    expect(reportLabel("terminal")).toBe("Launched, but not the real thing");
  });
});
