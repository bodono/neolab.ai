import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelForTest } from "../../model/fixture.ts";
import type { AnomalyId, EvaluationId, ModelId, ProjectId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { cashMillions, rating, tick } from "../../model/units.ts";
import { RandomOracleV1, type RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { cancelOwnProject } from "../../projects/project-control.ts";
import {
  activateEligibleQueuedProjects,
  advanceProjects,
  completeReadyProjects,
  startConstructionProject,
} from "../../projects/project-framework.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
} from "../../safety/effective-safety.ts";
import {
  advanceAnomalyInvestigations,
  completeAnomalyInvestigationProject,
  calculateAnomalyInvestigationOutcomeProbabilities,
  dismissAnomaly,
  investigateAnomaly,
  quoteAnomalyAction,
  setWarningOrder,
  synchroniseAnomalyProjectDueDate,
} from "../evaluations.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { calculateModelSafetyCase } from "../safety-practice.ts";
import { callOffWarningsNobodyNeeds } from "../warning-order.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

type Tx = ReturnType<typeof createTransaction>;

function oracleWithOutcomeDraw(draw: number): RandomOracle {
  const delegate = new RandomOracleV1(seed128("b123456789abcdefb123456789abcdef"));
  return {
    uniform: () => draw,
    integer: (key, min, max) => delegate.integer(key, min, max),
    triangular: (key, min, mode, max) => delegate.triangular(key, min, mode, max),
    weighted: (key, weights) => delegate.weighted(key, weights),
    shuffle: (key, values) => delegate.shuffle(key, values),
  };
}

function confirmedAnomalyState(): {
  readonly state: DeepMutable<GameState>;
  readonly anomalyId: AnomalyId;
} {
  const state = structuredClone(
    addBaselineModelForTest(
      createNewGame(
        {
          seed: seed128("a123456789abcdefa123456789abcdef"),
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
  if (lab === undefined || model === undefined) throw new Error("fixture missing");
  const sourceEvaluationId = "run:evaluation:confirmed" as EvaluationId;
  const anomalyId = "run:anomaly:confirmed" as AnomalyId;
  state.evaluations[sourceEvaluationId] = {
    id: sourceEvaluationId,
    ownerLabId: lab.id,
    modelId: model.id,
    definitionId: content.evaluations.baselineEvaluationId,
    startedAt: state.run.tick,
    completedAt: state.run.tick,
    repeatIndex: 0,
    method: "test fixture",
    independence: 100,
    observations: [],
    anomalyIds: [anomalyId],
  };
  state.anomalies[anomalyId] = {
    id: anomalyId,
    ownerLabId: lab.id,
    modelId: model.id,
    sourceEvaluationId,
    underlyingCase: "alignment",
    observationCount: 1,
    createdAt: state.run.tick,
    trueSeverity: rating(85),
    observedSeverity: rating(80),
    status: "confirmed",
    resolvedAt: state.run.tick,
  };
  model.evaluations.push(sourceEvaluationId);
  model.anomalies.push(anomalyId);
  lab.finance.cash = cashMillions(5_000);
  lab.finance.valuation = {
    markMillions: 0,
    previousMarkMillions: 0,
    peakMarkMillions: 0,
    announcedMilestones: [],
  };
  lab.aura.spendable = 100;
  lab.aura.lifetime = Math.max(lab.aura.lifetime, lab.aura.spendable);
  return { state, anomalyId };
}

describe("confirmed anomaly mitigation", () => {
  it("turns a confirmed warning into lab-wide control remediation", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("fixture missing");
    const startingControl = lab.safety.practicalControlStrength;
    const startingSecurity = lab.safety.securityPosture;
    const startingCash = lab.finance.cash;
    const startingAura = lab.aura.spendable;
    const quote = quoteAnomalyAction(state, content, anomalyId);

    const start = createTransaction(state);
    const projectId = investigateAnomaly(start, content, anomalyId);
    activateEligibleQueuedProjects(start, content, [state.run.playerLabId]);
    synchroniseAnomalyProjectDueDate(start, projectId);
    const started = start.commit({ description: "start mitigation" }).state;
    expect(started.anomalies[anomalyId]?.status).toBe("mitigating");
    expect(started.projects[projectId]).toMatchObject({
      kind: "anomaly-investigation",
      status: "active",
      expectedDurationWeeks: 8,
      reservations: { majorProjectSlots: 1 },
    });
    expect(started.labs[state.run.playerLabId]?.finance.cash).toBe(
      startingCash - quote.cashCostMillions,
    );
    expect(started.labs[state.run.playerLabId]?.aura.spendable).toBe(
      startingAura - quote.auraCost,
    );

    let completed = started;
    for (let week = 0; week < 8; week += 1) {
      const advance = createTransaction(completed);
      advanceProjects(advance, content);
      completeReadyProjects(advance, content);
      completed = advance.commit({ description: "advance mitigation" }).state;
    }
    const completedLab = completed.labs[completed.run.playerLabId];

    expect(completed.anomalies[anomalyId]?.status).toBe("mitigated");
    expect(completed.projects[projectId]?.status).toBe("completed");
    expect(completedLab?.safety.practicalControlStrength).toBe(startingControl + 5);
    expect(completedLab?.safety.securityPosture).toBe(startingSecurity + 5);
  });

  it.each([
    { severity: 24, bonus: 2, weeks: 2 },
    { severity: 25, bonus: 3, weeks: 4 },
    { severity: 50, bonus: 4, weeks: 6 },
    { severity: 75, bonus: 5, weeks: 8 },
  ] as const)(
    "applies the $bonus-point lab-wide mitigation reward for severity $severity",
    ({ severity, bonus, weeks }) => {
      const { state, anomalyId } = confirmedAnomalyState();
      const anomaly = state.anomalies[anomalyId];
      const startingLab = state.labs[state.run.playerLabId];
      if (anomaly === undefined || startingLab === undefined) {
        throw new Error("fixture missing");
      }
      anomaly.observedSeverity = rating(severity);
      const startingControl = startingLab.safety.practicalControlStrength;
      const startingSecurity = startingLab.safety.securityPosture;

      const start = createTransaction(state);
      investigateAnomaly(start, content, anomalyId);
      activateEligibleQueuedProjects(start, content, [state.run.playerLabId]);
      let completed = start.commit({ description: "start scaled mitigation" }).state;
      for (let week = 0; week < weeks; week += 1) {
        const advance = createTransaction(completed);
        advanceProjects(advance, content);
        completeReadyProjects(advance, content);
        completed = advance.commit({ description: "advance scaled mitigation" }).state;
      }

      const completedLab = completed.labs[completed.run.playerLabId];
      expect(completedLab?.safety.practicalControlStrength).toBe(startingControl + bonus);
      expect(completedLab?.safety.securityPosture).toBe(startingSecurity + bonus);
    },
  );

  it("prices investigation by severity and makes the subsequent repair cheaper", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    if (anomaly === undefined) throw new Error("fixture missing");
    const cases = [
      {
        severity: 24,
        label: "Weak",
        investigationCash: 2,
        investigationAura: 5,
        repairCash: 0.8,
        repairAura: 2,
        weeks: 2,
        bonus: 2,
      },
      {
        severity: 24.49,
        label: "Weak",
        investigationCash: 2,
        investigationAura: 5,
        repairCash: 0.8,
        repairAura: 2,
        weeks: 2,
        bonus: 2,
      },
      {
        severity: 24.5,
        label: "Moderate",
        investigationCash: 10,
        investigationAura: 12,
        repairCash: 4,
        repairAura: 3,
        weeks: 4,
        bonus: 3,
      },
      {
        severity: 25,
        label: "Moderate",
        investigationCash: 10,
        investigationAura: 12,
        repairCash: 4,
        repairAura: 3,
        weeks: 4,
        bonus: 3,
      },
      {
        severity: 50,
        label: "Serious",
        investigationCash: 25,
        investigationAura: 20,
        repairCash: 10,
        repairAura: 5,
        weeks: 6,
        bonus: 4,
      },
      {
        severity: 75,
        label: "Critical",
        investigationCash: 50,
        investigationAura: 30,
        repairCash: 20,
        repairAura: 8,
        weeks: 8,
        bonus: 5,
      },
    ] as const;

    for (const expected of cases) {
      anomaly.observedSeverity = rating(expected.severity);
      anomaly.status = "unresolved";
      delete anomaly.resolvedAt;
      const investigation = quoteAnomalyAction(state, content, anomalyId);
      expect(investigation).toMatchObject({
        severityLabel: expected.label,
        mode: "investigation",
        cashCostMillions: expected.investigationCash,
        auraCost: expected.investigationAura,
        durationWeeks: expected.weeks,
        majorProjectSlots: 1,
        mitigationControlBonus: expected.bonus,
        mitigationSecurityBonus: expected.bonus,
      });
      anomaly.status = "confirmed";
      anomaly.resolvedAt = state.run.tick;
      const repair = quoteAnomalyAction(state, content, anomalyId);
      expect(repair).toMatchObject({
        severityLabel: expected.label,
        mode: "mitigation",
        cashCostMillions: expected.repairCash,
        auraCost: expected.repairAura,
        durationWeeks: expected.weeks,
        majorProjectSlots: 1,
        mitigationControlBonus: expected.bonus,
        mitigationSecurityBonus: expected.bonus,
      });
    }
  });

  it("says how much of a repair's reward the lab has room for", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    const controlResearch = (level: number): void => {
      const programme = lab.research.safetyPrograms["base:safety.alignment-control"];
      if (programme !== undefined) programme.level = rating(level);
    };
    controlResearch(0);
    lab.safety.practicalControlStrength = rating(97.6);
    lab.safety.securityPosture = rating(100);
    expect(quoteAnomalyAction(state, content, anomalyId).mitigationRoom).toEqual({
      control: 2,
      security: 0,
    });

    // Research counts towards the score on the page, so it leaves less room as well.
    lab.safety.practicalControlStrength = rating(46);
    controlResearch(100);
    const shown = Math.round(effectivePracticalControlStrength(state, lab.id));
    expect(shown).toBeGreaterThan(46);
    expect(quoteAnomalyAction(state, content, anomalyId).mitigationRoom.control).toBe(
      100 - shown,
    );
  });

  it("records dismissed warnings separately from actionable and resolved signals", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (anomaly === undefined || lab === undefined || model === undefined) {
      throw new Error("fixture missing");
    }
    anomaly.status = "unresolved";
    delete anomaly.resolvedAt;
    const startingCulture = lab.safety.safetyCulture;
    const startingCandour = lab.organisation.hiddenInternalCandour;

    const tx = createTransaction(state);
    dismissAnomaly(tx, anomalyId);
    const dismissed = tx.commit({ description: "dismiss warning" }).state;
    const dismissedLab = dismissed.labs[dismissed.run.playerLabId];
    const dismissedModel = dismissed.models[model.id];
    const safetyCase = calculateModelSafetyCase(dismissed, content, model.id);

    expect(dismissed.anomalies[anomalyId]?.status).toBe("dismissed");
    expect(dismissedLab?.safety.safetyCulture).toBe(startingCulture - 5);
    expect(dismissedLab?.organisation.hiddenInternalCandour).toBe(startingCandour - 5);
    expect(dismissedModel?.deployment.evidencePenalty).toBe(5);
    expect(safetyCase).toMatchObject({
      warningSignalsOpen: 0,
      warningSignalsDismissed: 1,
      warningSignalsResolved: 0,
    });
  });

  it("applies dismissal consequences only once per underlying case", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (anomaly === undefined || lab === undefined || model === undefined) {
      throw new Error("fixture missing");
    }
    anomaly.status = "unresolved";
    delete anomaly.resolvedAt;

    const first = createTransaction(state);
    dismissAnomaly(first, anomalyId);
    const once = structuredClone(
      first.commit({ description: "dismiss underlying case once" }).state,
    ) as DeepMutable<GameState>;
    const onceLab = once.labs[once.run.playerLabId];
    const onceModel = once.models[model.id];
    const onceAnomaly = once.anomalies[anomalyId];
    if (onceLab === undefined || onceModel === undefined || onceAnomaly === undefined) {
      throw new Error("fixture missing after first dismissal");
    }
    const cultureAfterFirst = onceLab.safety.safetyCulture;
    const candourAfterFirst = onceLab.organisation.hiddenInternalCandour;
    const evidenceAfterFirst = onceModel.deployment.evidencePenalty;
    // A later observation of the same case may return it to the decision
    // surface, but it must not manufacture a second institutional penalty.
    onceAnomaly.status = "unresolved";

    const second = createTransaction(once);
    dismissAnomaly(second, anomalyId);
    const twice = second.commit({
      description: "dismiss same underlying case again",
    }).state;

    expect(twice.labs[twice.run.playerLabId]?.safety.safetyCulture).toBe(
      cultureAfterFirst,
    );
    expect(twice.labs[twice.run.playerLabId]?.organisation.hiddenInternalCandour).toBe(
      candourAfterFirst,
    );
    expect(twice.models[model.id]?.deployment.evidencePenalty).toBe(evidenceAfterFirst);
  });

  it.each([
    { severity: 20, price: 1.5, grownPrice: 2 },
    { severity: 40, price: 3, grownPrice: 10 },
    { severity: 60, price: 6, grownPrice: 25 },
    { severity: 90, price: 11.25, grownPrice: 50 },
  ] as const)(
    "lets a small lab afford to look into a warning of $severity",
    ({ severity, price, grownPrice }) => {
      const { state, anomalyId } = confirmedAnomalyState();
      const lab = state.labs[state.run.playerLabId];
      const anomaly = state.anomalies[anomalyId];
      if (lab?.finance.valuation === undefined || anomaly === undefined) {
        throw new Error("fixture missing");
      }
      anomaly.status = "unresolved";
      delete anomaly.resolvedAt;
      anomaly.observedSeverity = rating(severity);

      lab.finance.valuation.markMillions = cashMillions(150);
      expect(quoteAnomalyAction(state, content, anomalyId).cashCostMillions).toBe(price);
      // Once grown into the usual minimum, the lab pays it like everyone else.
      lab.finance.valuation.markMillions = cashMillions(700);
      expect(quoteAnomalyAction(state, content, anomalyId).cashCostMillions).toBe(
        grownPrice,
      );
    },
  );

  it("prices late-game critical repair below the investigation it follows", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const lab = state.labs[state.run.playerLabId];
    if (lab?.finance.valuation === undefined) throw new Error("fixture missing");
    lab.finance.valuation.markMillions = cashMillions(100_000);

    expect(quoteAnomalyAction(state, content, anomalyId).cashCostMillions).toBe(600);
  });

  it.each([
    { severity: 24, investigationMaximum: 1_500, repairMaximum: 600 },
    { severity: 25, investigationMaximum: 7_500, repairMaximum: 3_000 },
    { severity: 50, investigationMaximum: 20_000, repairMaximum: 8_000 },
    { severity: 75, investigationMaximum: 40_000, repairMaximum: 16_000 },
  ] as const)(
    "caps severity $severity investigation and repair cash separately",
    ({ severity, investigationMaximum, repairMaximum }) => {
      const { state, anomalyId } = confirmedAnomalyState();
      const lab = state.labs[state.run.playerLabId];
      const anomaly = state.anomalies[anomalyId];
      if (lab?.finance.valuation === undefined || anomaly === undefined) {
        throw new Error("fixture missing");
      }
      lab.finance.valuation.markMillions = cashMillions(10_000_000_000);
      lab.finance.cash = cashMillions(100_000);
      anomaly.observedSeverity = rating(severity);

      anomaly.status = "unresolved";
      delete anomaly.resolvedAt;
      expect(quoteAnomalyAction(state, content, anomalyId).cashCostMillions).toBe(
        investigationMaximum,
      );
      anomaly.status = "confirmed";
      anomaly.resolvedAt = state.run.tick;
      expect(quoteAnomalyAction(state, content, anomalyId).cashCostMillions).toBe(
        repairMaximum,
      );
    },
  );

  it("waits in the queue without a due date when both major-project slots are busy", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const labId = state.run.playerLabId;
    const facilityId = Object.values(content.facilities).find(
      (facility) => facility.prerequisiteFacilityIds.length === 0,
    )?.id;
    if (facilityId === undefined) throw new Error("facility fixture missing");
    const tx = createTransaction(state);
    startConstructionProject(tx, content, labId, contentId(facilityId));
    startConstructionProject(tx, content, labId, contentId(facilityId));
    activateEligibleQueuedProjects(tx, content, [labId]);
    const projectId = investigateAnomaly(tx, content, anomalyId);
    activateEligibleQueuedProjects(tx, content, [labId]);
    synchroniseAnomalyProjectDueDate(tx, projectId);
    const queued = tx.commit({ description: "queue mitigation" }).state;

    expect(queued.projects[projectId]?.status).toBe("queued");
    expect(queued.anomalies[anomalyId]?.status).toBe("mitigating");
    expect(queued.anomalies[anomalyId]?.investigationDueAt).toBeUndefined();
  });

  it("auto-pauses when an investigation finishes with a mitigation decision", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    if (anomaly === undefined) throw new Error("fixture missing");
    anomaly.status = "investigating";
    anomaly.investigationDueAt = state.run.tick;
    delete anomaly.resolvedAt;
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.safety.evalQuality = rating(28);
    const model = state.models[anomaly.modelId];
    if (model === undefined) throw new Error("fixture model missing");
    for (const status of ["mitigated", "resolved"] as const) {
      const id = `anomaly:${status}` as AnomalyId;
      state.anomalies[id] = {
        ...structuredClone(anomaly),
        id,
        status,
        resolvedAt: state.run.tick,
      };
      model.anomalies.push(id);
      state.evaluations[anomaly.sourceEvaluationId]?.anomalyIds.push(id);
    }

    const tx = createTransaction(state);
    advanceAnomalyInvestigations(tx, content, oracleWithOutcomeDraw(0));
    const completed = tx.commit({ description: "finish investigation" });

    expect(completed.state.anomalies[anomalyId]?.status).toBe("confirmed");
    // One had been proved real before it, and one had been a false alarm.
    expect(completed.state.anomalies[anomalyId]?.provedRealAfter).toBe(1);
    expect(completed.autoPauseReasons).toContain("anomaly-investigation-complete");
    // It teaches the lab 3 points, but the record holds no more than 30.
    expect(completed.state.labs[lab.id]?.safety.evalQuality).toBe(30);
  });

  it("looks once more by itself under a standing order, then brings the answer", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    const lab = state.labs[state.run.playerLabId];
    if (anomaly === undefined || lab === undefined) throw new Error("fixture missing");
    anomaly.status = "investigating";
    anomaly.investigationDueAt = state.run.tick;
    delete anomaly.resolvedAt;
    lab.safety.alwaysInvestigateWarnings = true;
    state.run.autoPauseReasons = [];

    const first = createTransaction(state);
    advanceAnomalyInvestigations(first, content, oracleWithOutcomeDraw(0.99));
    const lookingAgain = first.commit({ description: "first look settles nothing" });
    expect(lookingAgain.state.anomalies[anomalyId]?.status).toBe("investigating");
    expect(lookingAgain.autoPauseReasons).not.toContain("anomaly-investigation-complete");

    const project = Object.values(lookingAgain.state.projects).find(
      (item) => item.payload.kind === "anomaly-investigation",
    );
    if (project === undefined) throw new Error("the second look was never ordered");
    const second = createTransaction(lookingAgain.state);
    second.update((draft) => {
      const mutable = draft.projects[project.id];
      if (mutable === undefined) throw new Error("the second look was lost");
      mutable.status = "active";
      mutable.startedAt = draft.run.tick;
      mutable.progress = 1;
    });
    completeAnomalyInvestigationProject(
      second,
      content,
      project.id,
      oracleWithOutcomeDraw(0.99),
    );
    second.update((draft) => {
      const mutable = draft.projects[project.id];
      if (mutable !== undefined) mutable.status = "completed";
    });
    const answered = second.commit({ description: "second look settles nothing" });
    expect(answered.state.anomalies[anomalyId]?.status).toBe("inconclusive");
    expect(answered.autoPauseReasons).toContain("anomaly-investigation-complete");
  });

  it("asks before a second look at the model that is being launched", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    const lab = state.labs[state.run.playerLabId];
    if (anomaly === undefined || lab === undefined) throw new Error("fixture missing");
    anomaly.status = "investigating";
    anomaly.investigationDueAt = state.run.tick;
    delete anomaly.resolvedAt;
    lab.safety.alwaysInvestigateWarnings = true;
    state.endgame = {
      stage: "confirmation",
      candidateModelId: anomaly.modelId,
    } as unknown as typeof state.endgame;
    state.run.autoPauseReasons = [];

    const look = createTransaction(state);
    advanceAnomalyInvestigations(look, content, oracleWithOutcomeDraw(0.99));
    expect(look.read().anomalies[anomalyId]?.status).toBe("inconclusive");
    expect(look.read().run.autoPauseReasons).toContain("anomaly-investigation-complete");
  });

  describe("under a standing order", () => {
    function warned(spendable: number) {
      const { state, anomalyId } = confirmedAnomalyState();
      const anomaly = state.anomalies[anomalyId];
      const lab = state.labs[state.run.playerLabId];
      if (anomaly === undefined || lab === undefined) throw new Error("fixture missing");
      anomaly.status = "unresolved";
      anomaly.askAgainAt = tick(state.run.tick + 1);
      delete anomaly.resolvedAt;
      lab.safety.alwaysInvestigateWarnings = true;
      lab.aura.spendable = spendable;
      lab.finance.cash = cashMillions(10_000);
      state.run.autoPauseReasons = [];
      return { state, anomalyId, labId: lab.id };
    }
    const week = (state: Readonly<GameState>, change?: (tx: Tx) => void) => {
      const tx = createTransaction(state);
      change?.(tx);
      callOffWarningsNobodyNeeds(tx, content);
      advanceAnomalyInvestigations(tx, content);
      return tx.commit({ description: "a week" });
    };
    const notes = (state: Readonly<GameState>) =>
      state.decisionLog
        .filter(({ source }) => source?.id === "ambient:warnings")
        .map(({ summary }) => summary);

    it("waits without a word until the lab can pay, then says what it pays", () => {
      const { state, anomalyId, labId } = warned(0);
      const short = week(state);
      expect(short.autoPauseReasons).not.toContain("anomaly-detected");
      expect(short.state.anomalies[anomalyId]?.standingOrder).toBe("waits-for-funds");
      expect(notes(short.state)).toHaveLength(1);
      expect(notes(short.state)[0]).toMatch(
        /waiting until the lab has \$.+ and \d+ Aura/,
      );
      // It says so once, not every week.
      const still = week(short.state);
      expect(notes(still.state)).toHaveLength(1);

      const paid = week(still.state, (tx) => {
        tx.update((draft) => {
          const lab = draft.labs[labId];
          if (lab !== undefined) lab.aura.spendable = 100;
        });
      });
      expect(paid.state.anomalies[anomalyId]).toMatchObject({
        status: "investigating",
        standingOrder: "sent",
      });
      expect(paid.autoPauseReasons).not.toContain("anomaly-detected");
      expect(notes(paid.state)[1]).toMatch(/^The team is looking into a warning about/);
    });

    it("asks the player again if the order is lifted while it waits", () => {
      const { state, anomalyId, labId } = warned(0);
      const short = week(state).state;
      const asked = week(short, (tx) => {
        setWarningOrder(tx, labId, false);
      });
      expect(asked.autoPauseReasons).toContain("anomaly-detected");
      expect(asked.state.anomalies[anomalyId]?.standingOrder).toBeUndefined();
    });

    it("leaves a warning to the player once the player has called it off", () => {
      const { state, anomalyId, labId } = warned(100);
      const sent = week(state).state;
      const project = Object.values(sent.projects).find(
        ({ payload }) => payload.kind === "anomaly-investigation",
      );
      if (project === undefined) throw new Error("nothing was ordered");
      const off = createTransaction(sent);
      cancelOwnProject(off, content, labId, project.id);
      off.update((draft) => {
        const anomaly = draft.anomalies[anomalyId];
        if (anomaly !== undefined) anomaly.askAgainAt = tick(draft.run.tick + 1);
      });
      const asked = week(off.commit({ description: "call it off" }).state);
      expect(asked.autoPauseReasons).toContain("anomaly-detected");
      expect(asked.state.anomalies[anomalyId]?.status).toBe("unresolved");
    });

    it("takes back a queued investigation once nobody uses the model", () => {
      const { state, anomalyId, labId } = warned(100);
      const sent = week(state).state;
      const cash = sent.labs[labId]?.finance.cash ?? 0;
      const replace = (tx: Tx) => {
        tx.update((draft) => {
          const lab = draft.labs[labId];
          const old = lab?.models.currentModelId;
          const model = old === undefined ? undefined : draft.models[old];
          if (lab === undefined || model === undefined)
            throw new Error("fixture missing");
          const id = "run:model:newer" as ModelId;
          draft.models[id] = {
            ...structuredClone(model),
            id,
            anomalies: [],
            evaluations: [],
          };
          lab.models.modelIds.push(id);
          lab.models.currentModelId = id;
          delete lab.models.commercialModelId;
        });
      };
      expect(week(sent).state.anomalies[anomalyId]?.status).toBe("investigating");
      const dropped = week(sent, replace);
      expect(dropped.state.anomalies[anomalyId]?.status).toBe("unresolved");
      expect(dropped.state.labs[labId]?.finance.cash).toBeGreaterThan(cash);
      expect(dropped.autoPauseReasons).not.toContain("anomaly-detected");
    });
  });

  it("keeps an inconclusive follow-up open and eligible for another investigation", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    if (anomaly === undefined) throw new Error("fixture missing");
    anomaly.status = "investigating";
    anomaly.investigationDueAt = state.run.tick;
    delete anomaly.resolvedAt;

    const tx = createTransaction(state);
    advanceAnomalyInvestigations(tx, content, oracleWithOutcomeDraw(0.99));
    const completed = tx.commit({ description: "finish inconclusive investigation" });
    const result = completed.state.anomalies[anomalyId];

    expect(result).toMatchObject({ status: "inconclusive", investigationAttempts: 1 });
    expect(result?.resolvedAt).toBeUndefined();
    expect(quoteAnomalyAction(completed.state, content, anomalyId)).toMatchObject({
      mode: "investigation",
      auraCost: 0,
      blockers: [],
    });
    expect(completed.autoPauseReasons).toContain("anomaly-investigation-complete");
  });

  it("shows the price of the next attempt after an inconclusive one", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    const anomaly = state.anomalies[anomalyId];
    if (anomaly === undefined) throw new Error("fixture missing");
    anomaly.status = "inconclusive";
    anomaly.investigationAttempts = 1;
    delete anomaly.resolvedAt;
    const past = "project:past-investigation" as ProjectId;
    const labId = state.run.playerLabId;
    state.projects[past] = {
      id: past,
      definitionId: contentId("base:project.anomaly-investigation"),
      kind: "anomaly-investigation",
      ownerLabId: labId,
      status: "completed",
      createdAt: state.run.tick,
      completedAt: state.run.tick,
      expectedDurationWeeks: 9,
      progress: 1,
      completionOrder: 0,
      reservations: { majorProjectSlots: 1, gpus: [] },
      payload: {
        kind: "anomaly-investigation",
        anomalyId,
        modelId: anomaly.modelId,
        cashCostMillions: cashMillions(12_345),
        auraCost: 77,
      },
    } as unknown as (typeof state.projects)[ProjectId];
    state.labs[labId]?.projects.projectIds.push(past);
    const quote = quoteAnomalyAction(state, content, anomalyId);
    const shown = projectGameView(state, content, {
      viewerLabId: labId,
      intelligenceRatings: {},
      evidenceAccess: {
        evaluationIds: Object.keys(state.evaluations),
        anomalyIds: [anomalyId],
      },
    }).models.cards.flatMap((card) => card.anomalies)[0]?.actionQuote;
    expect(shown).toMatchObject({
      cashCostMillions: quote.cashCostMillions,
      auraCost: quote.auraCost,
      durationWeeks: quote.durationWeeks,
    });
  });
});

describe("the chance of a clear answer", () => {
  it("is quoted for an investigation, never for a repair, and matches the draw", () => {
    const { state, anomalyId } = confirmedAnomalyState();
    expect(quoteAnomalyAction(state, content, anomalyId).clearAnswerChance).toBe(
      undefined,
    );
    const anomaly = state.anomalies[anomalyId];
    if (anomaly === undefined) throw new Error("fixture missing");
    anomaly.status = "unresolved";
    const quoted = quoteAnomalyAction(state, content, anomalyId).clearAnswerChance;
    const outcome = calculateAnomalyInvestigationOutcomeProbabilities({
      trueSeverity: anomaly.trueSeverity,
      evalQuality: effectiveEvaluationQuality(state, anomaly.ownerLabId),
    });
    expect(quoted).toBeCloseTo(outcome.confirmed + outcome.resolved, 10);

    // The number must not leak how bad the fault really is.
    anomaly.trueSeverity = rating(5);
    expect(quoteAnomalyAction(state, content, anomalyId).clearAnswerChance).toBe(quoted);
  });
});
