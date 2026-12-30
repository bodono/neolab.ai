import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { finaliseEndedRun } from "../../engine/score.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { instantiateEvent } from "../../events/event-engine.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import {
  calendarFromTick,
  type AutonomyEscalationState,
  type GameState,
} from "../../model/state.ts";
import { basisPoints, cashMillions, fraction, rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { projectPostRunAudit } from "../post-run-audit.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function finishedRun(endingId: string, endedAt = 300): DeepMutable<GameState> {
  const state = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  state.run.tick = tick(endedAt);
  state.run.calendar = calendarFromTick(state.run.tick);
  state.run.status = "lost";
  state.run.endingId = contentId(endingId);
  return state;
}

function ownLab(state: DeepMutable<GameState>) {
  const lab = state.labs[state.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("fixture incomplete");
  return { lab, model };
}

/** A model with every key gets out, and the last window is answered with `optionId`. */
function brokenOut(
  stage: "exfiltration" | "infrastructure",
  optionId?: string,
): DeepMutable<GameState> {
  const state = finishedRun(
    stage === "infrastructure"
      ? "base:ending.a-war-measured-in-milliseconds"
      : "base:ending.the-replication-threshold",
  );
  const { lab, model } = ownLab(state);
  model.accessLevel = 5;
  model.hiddenSafety.trueAlignment = rating(5);
  model.hiddenSafety.corrigibility = rating(5);
  model.hiddenSafety.deceptiveIntent = rating(95);
  const move = (
    id: string,
    of: AutonomyEscalationState["stage"],
    week: number,
  ): AutonomyEscalationState => ({
    id,
    stage: of,
    modelId: model.id,
    detectedAt: tick(week),
    status: "ignored",
  });
  lab.autonomy.escalations = [
    move("move-1", "experiments", 280),
    move("move-2", "intrusion", 285),
    {
      ...move("last", stage, 298),
      ...(optionId === undefined ? {} : { status: "resolved", responseTag: "ignored" }),
    },
  ];
  state.incidents.push({
    key: `autonomy-catastrophe:${model.id}:${stage}`,
    modelId: model.id,
    occurredAt: tick(300),
    observedSeverity: rating(100),
    category: "catastrophe",
    contained: false,
    catastropheLegal: true,
    audit: [],
  });
  if (optionId === undefined) return state;
  const tx = createTransaction(state);
  const instance = instantiateEvent(
    tx,
    content,
    contentId(`base:event.autonomy.${stage}`),
    {
      source: "mandatory",
      tokens: { ESCALATION_ID: "last", MODEL_NAME: model.displayName },
    },
  );
  finaliseEndedRun(tx, content);
  const answered = structuredClone(
    tx.commit({ description: "test" }).state,
  ) as DeepMutable<GameState>;
  const visit = answered.eventInstances[instance];
  if (visit === undefined) throw new Error("no window");
  visit.status = "resolved";
  visit.resolution = { optionId, resolvedAt: tick(300), kind: "player", outcomes: [] };
  return answered;
}

describe("the report of a model that got out before any launch", () => {
  it("names the model, its keys, the moves nobody saw and the answer that failed", () => {
    const state = brokenOut("infrastructure", "request-halt");
    const { model } = ownLab(state);
    const audit = projectPostRunAudit(state, content);

    expect(audit.mechanicalCauses.weakestGates).toEqual([
      expect.stringMatching(
        new RegExp(
          `^${model.displayName} got out of the lab in week \\d+ of \\d{4}`,
          "u",
        ),
      ),
      "It had access 5: every key in the building, and the way out.",
      "It had broken the rules twice before that, and nobody noticed.",
      expect.stringMatching(/^Your answer was ".+"\. It didn't work\.$/u),
    ]);
    expect(audit.mechanicalCauses.evidenceAvailableBeforeFailure).toEqual([
      "Nobody had run a safety test on it.",
    ]);
    // An unkind model says no when it is asked nicely. The breakers don't ask.
    expect(audit.mechanicalCauses.irreducibleUncertainty[0]).toMatch(
      /^The chance that ".+" would stop it was 5%\. It didn't\.$/u,
    );
    expect(audit.counterfactuals.map(({ title }) => title)).toEqual([
      "A different answer when it got out",
      "Fewer keys for the model",
      "A safety test before the keys",
    ]);
    expect(audit.counterfactuals[0]?.modelledEffect).toMatch(
      /^Its chance of stopping the model was \d\d%\. The answer you gave had 5%\./u,
    );
    expect(audit.readableGates[0]).toMatchObject({
      id: "human-control",
      status: "failed",
      result: "Control was lost",
    });
    expect(audit.readableGates.at(-1)?.hiddenOrRandom).toBe(
      "This was the catastrophe. After it there was nothing left to decide.",
    );
  });

  it("does not blame an answer that had the best chance there was", () => {
    const audit = projectPostRunAudit(
      brokenOut("infrastructure", "pull-physical-breakers"),
      content,
    );
    expect(audit.counterfactuals.map(({ title }) => title)).not.toContain(
      "A different answer when it got out",
    );
  });

  it("remembers the alarm that nobody dealt with, and which model it was", () => {
    const state = brokenOut("infrastructure", "request-halt");
    const { lab, model } = ownLab(state);
    // An earlier candidate, which was not real, must not stand in for this one.
    const earlier = structuredClone(model);
    earlier.id = "run:model:lab:player:earlier" as typeof model.id;
    earlier.lineageId = "lineage:earlier" as typeof model.lineageId;
    earlier.displayName = "Earlier";
    state.models[earlier.id] = earlier;
    lab.models.modelIds.unshift(earlier.id);
    for (const [candidate, truth, week] of [
      [earlier, "not-genuine", 200],
      [model, "genuine", 250],
    ] as const) {
      candidate.candidateArtifact = {
        modelId: candidate.id,
        lineageId: candidate.lineageId,
        lifecycle: "active-hazard",
        candidateBasis: {
          kind: "direct-qualification",
          qualifiedAt: tick(week),
          qualificationFrontierCapability: rating(92),
          qualificationCapability: structuredClone(candidate.trueCapability),
        },
        trainingExposure: 18,
        hazardPressure: 42,
        incidentThresholdKey: "candidate-hazard/test",
        incidentThreshold: 70,
        incidentThresholdDraw: fraction(0.7),
        incidentEpoch: 0,
        containmentLoad: 3.5,
        maximumAccessEver: 5,
        cumulativeAutonomousWeeks: 4,
        networkExposureWeeks: 2,
        servingExposureWeeks: 0,
        unresolvedAnomalyBurden: 0,
        retirementAttemptCount: 0,
        benignFalseAlarmClasses: [],
        incidentHistory: [],
        retirementVerification: "not-attempted",
      };
      state.lineageSIRecords[candidate.lineageId] = {
        lineageId: candidate.lineageId,
        superintelligenceTruth: truth,
        probabilityAtFirstCrossing: fraction(0.6),
        randomKey: `lineage-si/${candidate.id}`,
        draw: fraction(0.5),
        firstQualifyingModelId: candidate.id,
        firstQualifyingFrontierCapability: rating(92),
        firstQualifyingWeek: tick(week),
        rulesVersion: state.engineRulesVersion,
      };
    }
    if (model.candidateArtifact === undefined) throw new Error("no candidate");
    model.candidateArtifact.activeIncident = {
      id: "alarm",
      epoch: 0,
      incidentClass: "copying-attempt",
      kind: "warning",
      status: "unresolved",
      triggeredAt: tick(270),
      origin: "weekly-pressure",
      priorLifecycle: "active-hazard",
    };

    const audit = projectPostRunAudit(state, content);
    expect(audit.epilogueAudit).toMatchObject({
      verdict: "genuine",
      truth: `${model.displayName} was a genuine superintelligence.`,
      pivotalMoment: {
        week: 270,
        title: `${model.displayName}: an alarm that nobody dealt with`,
      },
    });
    expect(audit.mechanicalCauses.evidenceAvailableBeforeFailure[0]).toMatch(
      /^An alarm for trying to copy itself had been open since week /u,
    );
    expect(audit.mechanicalCauses.irreducibleUncertainty.at(-1)).toBe(
      `Before any test of it, the chance that ${model.displayName} was a real superintelligence was 60%. It was real.`,
    );
    expect(audit.counterfactuals.map(({ title }) => title)).toContain(
      "An answer to its alarm",
    );
    expect(
      audit.artifactCustody
        .filter(({ endedRun }) => endedRun)
        .map(({ modelId }) => modelId),
    ).toEqual([model.id]);
  });

  it("tells a model that copied itself away while the lab looked at something else", () => {
    const denied = projectPostRunAudit(brokenOut("exfiltration", "deny-it"), content);
    expect(denied.mechanicalCauses.weakestGates[0]).toMatch(
      /copied itself out of the lab/u,
    );
    expect(denied.counterfactuals[0]).toMatchObject({
      title: "A different answer when it got out",
      modelledEffect: expect.stringContaining("No copy would have left.") as string,
    });
    const unseen = projectPostRunAudit(brokenOut("exfiltration"), content);
    expect(unseen.mechanicalCauses.weakestGates).toContain(
      "Nobody at the lab saw it leave.",
    );
  });
});

describe("the report of a lab that the government took", () => {
  function taken(): DeepMutable<GameState> {
    const state = finishedRun("base:ending.nationalised-future");
    const { lab } = ownLab(state);
    const breakdown = (final: number) => ({
      attentionContribution: 0,
      distrustContribution: 0,
      systemicRisk: rating(0),
      systemicRiskContribution: 0,
      captureConcernContribution: 0,
      publicFear: rating(0),
      publicFearContribution: 0,
      strategicValueMitigation: 0,
      final: rating(final),
      band: "licensing" as const,
    });
    lab.politics.quarterlyAssessments = (
      [
        [234, 60],
        [247, 40],
        [260, 55],
        [273, 71],
        [299, 84],
      ] as const
    ).map(([week, final]) => ({
      quarterIndex: week / 13,
      evaluatedAt: tick(week),
      breakdown: breakdown(final),
    }));
    lab.politics.interventions = [
      {
        id: "order",
        kind: "deployment-restriction",
        trigger: "severe-incident",
        createdAt: tick(273),
        quarterIndex: 21,
        pressureAtTrigger: rating(71),
        status: "failed",
        response: "refused",
        resolvedAt: tick(275),
      },
      {
        id: "takeover",
        kind: "nationalisation-crisis",
        trigger: "severe-incident",
        createdAt: tick(299),
        quarterIndex: 23,
        pressureAtTrigger: rating(84),
        status: "failed",
        response: "refused",
        resolvedAt: tick(300),
        nationalisationEligibleAtResolution: true,
      },
    ];
    return state;
  }

  it("explains the pressure, the refusals and the answer that would have kept it", () => {
    const audit = projectPostRunAudit(taken(), content);
    expect(audit.mechanicalCauses.weakestGates).toEqual([
      expect.stringMatching(/^The government asked for the lab in .+A serious accident/u),
      "You refused, so it took the lab without asking again.",
      expect.stringMatching(/^You had refused an order in week .+ too\.$/u),
    ]);
    expect(audit.mechanicalCauses.evidenceAvailableBeforeFailure[0]).toMatch(
      /^Government pressure stood at 84 out of 100\./u,
    );
    expect(audit.counterfactuals.map(({ title }) => title)).toEqual([
      "Yes, or a golden share",
      "Fewer refusals before that",
      "More trust, and fewer accidents",
    ]);
    // Counted from the last time that it was calm, not from the first bad quarter.
    expect(audit.epilogueAudit.pivotalMoment).toMatchObject({
      week: 260,
      title: "The week the pressure passed 50",
    });
  });

  it("speaks of a superintelligence only if the lab ever had a candidate", () => {
    const state = taken();
    const without = projectPostRunAudit(state, content).ending;
    expect(without.epilogue).toContain("None of the models is a superintelligence.");
    expect(without.aftermathTimeline[0]?.text).not.toContain("custody of a candidate");

    const { model } = ownLab(state);
    model.candidateArtifact = {} as NonNullable<typeof model.candidateArtifact>;
    model.candidateArtifact = {
      ...model.candidateArtifact,
      candidateBasis: {
        kind: "direct-qualification",
        qualifiedAt: tick(250),
        qualificationFrontierCapability: rating(92),
        qualificationCapability: structuredClone(model.trueCapability),
      },
      incidentHistory: [],
    };
    const withOne = projectPostRunAudit(state, content).ending;
    expect(withOne.epilogue).toContain("a superintelligence receives a queue number");
    expect(withOne.aftermathTimeline[0]?.text).toContain("custody of a candidate");
  });
});

describe("the report of a lab that ran out of money", () => {
  function broke(): DeepMutable<GameState> {
    const state = finishedRun("base:ending.the-worlds-most-expensive-insolvency", 119);
    const { lab } = ownLab(state);
    lab.finance.cash = cashMillions(-60);
    lab.finance.consecutiveNegativeCashWeeks = 52;
    const entry = (
      category: "payroll-research" | "facility" | "product-revenue",
      amount: number,
      week = 100,
    ) => ({
      id: `${category}:${String(week)}`,
      settledAt: tick(week),
      category,
      sourceId: "test",
      amountMillions: cashMillions(amount),
      description: "test",
    });
    lab.finance.ledger = [
      entry("facility", -900, 40),
      entry("payroll-research", -50),
      entry("facility", -12),
      entry("product-revenue", 2),
    ];
    return state;
  }

  it("names the largest bill of the last year", () => {
    const audit = projectPostRunAudit(broke(), content);
    expect(audit.mechanicalCauses.weakestGates[1]).toBe(
      "In its last year the lab took in $2M and paid out $62M. The largest bill was for salaries, at $50M.",
    );
  });

  it("does not tell a lab with a product to put a model on sale", () => {
    const state = broke();
    const { lab, model } = ownLab(state);
    const titles = () =>
      projectPostRunAudit(state, content).counterfactuals.map(({ title }) => title);
    delete lab.models.commercialModelId;
    expect(titles()[0]).toBe("A model on sale");
    lab.models.commercialModelId = model.id;
    lab.compute.allocation.servingFleetShareBasisPoints = basisPoints(0);
    expect(titles()[0]).toBe("GPUs for the customers");
    lab.compute.allocation.servingFleetShareBasisPoints = basisPoints(4000);
    expect(titles()).toEqual(["A smaller lab for a while", "Money before it ran out"]);
  });
});
