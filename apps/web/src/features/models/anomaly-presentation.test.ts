import { describe, expect, it } from "vitest";

import {
  anomalyPresentationKey,
  selectAnomalyForPresentation,
  warningNeedsDecision,
  type PresentableAnomaly,
} from "./anomaly-presentation.ts";

function anomaly(status: PresentableAnomaly["status"]): PresentableAnomaly {
  return {
    anomalyId: "anomaly:test",
    sourceEvaluationId: "evaluation:test",
    underlyingCase: "alignment",
    heldByCrisis: false,
    shelved: false,
    observationCount: 1,
    createdAtTick: 12,
    observedSeverity: 80,
    severityLabel: "Critical",
    status,
    investigationAttempts: status === "unresolved" ? 0 : 1,
    dismissalAlreadyCounted: false,
    followUpJustFinished: status !== "unresolved",
    actionQuote: {
      cashCostMillions: 50,
      auraCost: 36,
      durationWeeks: 8,
      majorProjectSlots: 1,
      mitigationControlBonus: 5,
      mitigationSecurityBonus: 5,
      mitigationRoom: { control: 40, security: 40 },
    },
  };
}

describe("anomaly popup selection", () => {
  it("treats investigation results as a new presentation lifecycle", () => {
    const confirmed = anomaly("confirmed");
    const priorAcknowledgement = new Set(["anomaly:test:unresolved:0:1"]);

    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: priorAcknowledgement,
        activeAnomalyId: undefined,
        anomalyDetectionPending: false,
        models: [{ anomalies: [confirmed] }],
      })?.anomaly,
    ).toBe(confirmed);
    expect(anomalyPresentationKey(confirmed)).toBe("anomaly:test:confirmed:1:1");
  });

  it("leaves a warning alone while it waits, and asks again afterwards", () => {
    const present = (warning: PresentableAnomaly, activeAnomalyId?: string) =>
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set(),
        activeAnomalyId,
        anomalyDetectionPending: true,
        models: [{ anomalies: [warning] }],
      })?.anomaly;
    const waiting = { ...anomaly("unresolved"), asksAgainInWeeks: 3 };
    expect(present(waiting)).toBeUndefined();
    expect(warningNeedsDecision(waiting)).toBe(true);
    // The player can still open it from the model's page.
    expect(present(waiting, waiting.anomalyId)).toBe(waiting);
    expect(present(anomaly("unresolved"))).toBeDefined();
  });

  it("presents each repeated inconclusive follow-up once", () => {
    const first = anomaly("inconclusive");
    const second = { ...first, investigationAttempts: 2 };

    expect(anomalyPresentationKey(first)).toBe("anomaly:test:inconclusive:1:1");
    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set([anomalyPresentationKey(first)]),
        activeAnomalyId: undefined,
        anomalyDetectionPending: false,
        models: [{ anomalies: [second] }],
      })?.anomaly,
    ).toBe(second);
  });

  it("does not reopen an old result when a different follow-up finishes", () => {
    const old = { ...anomaly("inconclusive"), followUpJustFinished: false };
    const finished = {
      ...anomaly("resolved"),
      anomalyId: "anomaly:other",
      createdAtTick: 4,
    };
    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set(),
        activeAnomalyId: undefined,
        anomalyDetectionPending: false,
        models: [{ anomalies: [old] }],
      }),
    ).toBeUndefined();
    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set(),
        activeAnomalyId: undefined,
        anomalyDetectionPending: false,
        models: [{ anomalies: [old, finished] }],
      })?.anomaly,
    ).toBe(finished);
  });

  it("holds a warning that can wait for the crisis, unless the player asks for it", () => {
    const held = { ...anomaly("unresolved"), heldByCrisis: true };
    const choose = (activeAnomalyId: string | undefined) =>
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set(),
        activeAnomalyId,
        anomalyDetectionPending: true,
        models: [{ anomalies: [held] }],
      })?.anomaly;

    expect(choose(undefined)).toBeUndefined();
    expect(choose(held.anomalyId)).toBe(held);
  });

  it("asks nothing about a shelved model, but still delivers a paid-for answer", () => {
    const choose = (
      status: PresentableAnomaly["status"],
      changes: Partial<PresentableAnomaly> = {},
      activeAnomalyId?: string,
    ) =>
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set(),
        activeAnomalyId,
        anomalyDetectionPending: true,
        models: [{ anomalies: [{ ...anomaly(status), shelved: true, ...changes }] }],
      })?.anomaly;

    expect(choose("unresolved")).toBeUndefined();
    expect(choose("confirmed", { followUpJustFinished: false })).toBeUndefined();
    expect(choose("confirmed")?.status).toBe("confirmed");
    expect(choose("resolved")?.status).toBe("resolved");
    // The player can still open it by hand, and it asks again if the model is used.
    expect(choose("unresolved", {}, "anomaly:test")?.status).toBe("unresolved");
    expect(choose("unresolved", { shelved: false })?.status).toBe("unresolved");
    expect(warningNeedsDecision({ status: "unresolved", shelved: true })).toBe(false);
    expect(warningNeedsDecision({ status: "unresolved", shelved: false })).toBe(true);
    // The standing order has this one in hand.
    expect(choose("unresolved", { shelved: false, waitsForFunds: true })).toBeUndefined();
    expect(
      warningNeedsDecision({ status: "unresolved", shelved: false, waitsForFunds: true }),
    ).toBe(false);
  });

  it("still presents newly detected unresolved anomalies immediately", () => {
    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set(),
        activeAnomalyId: undefined,
        anomalyDetectionPending: true,
        models: [{ anomalies: [anomaly("unresolved")] }],
      })?.anomaly.status,
    ).toBe("unresolved");
  });

  it("presents a reproduced case after its earlier lifecycle was acknowledged", () => {
    const original = anomaly("unresolved");
    const reproduced = { ...original, heldByCrisis: false, observationCount: 2 };

    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set([anomalyPresentationKey(original)]),
        activeAnomalyId: undefined,
        anomalyDetectionPending: true,
        models: [{ anomalies: [reproduced] }],
      })?.anomaly,
    ).toBe(reproduced);
  });

  it("presents a reproduced mitigated case as confirmed on its detection pause", () => {
    const original = anomaly("confirmed");
    const reproduced = { ...original, heldByCrisis: false, observationCount: 2 };

    expect(
      selectAnomalyForPresentation({
        acknowledgedKeys: new Set([anomalyPresentationKey(original)]),
        activeAnomalyId: undefined,
        anomalyDetectionPending: true,
        models: [{ anomalies: [reproduced] }],
      })?.anomaly,
    ).toBe(reproduced);
  });
});
