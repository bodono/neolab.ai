import { describe, expect, it } from "vitest";

import type { EventQueueItemView, PresentationQueueItemView } from "@neolab/sim/public";

import { chooseOverlay } from "./overlay-policy.ts";

function event(
  instanceId: string,
  severity: EventQueueItemView["severity"],
  priority: number,
): EventQueueItemView {
  return {
    instanceId,
    definitionId: `base:event.test.${instanceId}`,
    severity,
    category: "ai",
    source: "mandatory",
    priority,
    titleKey: `event.${instanceId}.title`,
    bodyKey: `event.${instanceId}.body`,
    tokens: {},
    evidence: [],
    createdAtTick: 3,
    deadlineLabel: "Blocking decision · no expiry",
    options: [],
  };
}

const discovery: PresentationQueueItemView = {
  key: "capability-tier:test",
  kind: "capability-tier",
  attention: "modal",
  definitionId: "base:capability-tier.test",
  modelId: "run:model:player:0001",
  createdAtTick: 2,
  title: "A milestone",
  summary: "Something has happened in a neural network.",
  tierLevel: 1,
  modelDisplayName: "Test Model-1",
  ownerLabId: "lab:player",
  ownerLabName: "Test Lab",
  ownerAiName: "Test AI",
  isPlayerModel: true,
  unlockLabels: ["Test Products"],
};

const endgameReturn: PresentationQueueItemView = {
  key: "endgame-return:false-dawn:model:1:140",
  kind: "endgame-return",
  earlierFalseDawns: 0,
  attention: "modal",
  endingId: "base:ending.false-dawn",
  endingDisplayName: "False Dawn",
  endingSummary: "The candidate was not superintelligence.",
  mechanicalCause: "The capability claim failed.",
  modelId: "model:1",
  modelDisplayName: "Aquarius-7",
  createdAtTick: 140,
  crisisWeeksSpent: 18,
  cooldownUntilTick: 192,
  cooldownWeeks: 52,
  remainingCooldownWeeks: 52,
  restoredAccessLevel: 2,
  productQuality: 91,
  phase: "choice",
  durableMoratoriumAvailable: true,
  durableMoratoriumWarnings: [],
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
      trainingWaits: true,
      nextRivalLaunch: {
        labName: "ClopenAI",
        estimateLabel: "5–8 weeks",
        mayBeatTheTalks: true,
      },
    },
  },
};

const moratoriumResult: PresentationQueueItemView = {
  key: "moratorium-result:model:1:140",
  kind: "moratorium-result",
  attention: "modal",
  resultId: "moratorium-failed",
  modelId: "model:1",
  modelDisplayName: "Aquarius-7",
  createdAtTick: 140,
  archiveDisposition: "filtered-technical-note",
  archiveDispositionName: "Preserve a filtered technical note",
  recoveryEndsAtTick: 153,
  recoveryWeeksRemaining: 13,
  governmentTrustLost: 8,
  governmentAttentionAdded: 10,
};

const proofResult: PresentationQueueItemView = {
  key: "capability-proof-result:proof:model:1:0",
  kind: "capability-proof-result",
  attention: "modal",
  historyId: "proof:model:1:0",
  modelId: "model:1",
  modelDisplayName: "Aquarius-7",
  createdAtTick: 36,
  attemptNumber: 1,
  resultId: "disputed",
  outcome: "disputed",
  challengeName: "Generalist gauntlet",
  verifierName: "Independent institutional verification",
  claimScope: "Broad superintelligence",
  accessLevelAtProof: 2,
  integrityLabel: "Durable",
  summary: "The candidate did not produce a durable pass.",
  explanation: "The evidence did not clear the protocol standard.",
  consequence: "Regulators opened an inquiry.",
};

const rivalSetback: PresentationQueueItemView = {
  key: "rival-candidate-setback:lab:rival:model:rival:80",
  kind: "rival-candidate-setback",
  earlier: { sameKind: 0, inAll: 0 },
  attention: "modal",
  outcome: "false-dawn",
  rivalLabId: "lab:rival",
  rivalLabName: "Kestrel Systems",
  rivalAiName: "DeepSearch",
  modelId: "model:rival",
  modelDisplayName: "DeepSearch-9",
  createdAtTick: 80,
  countdownStartedAtTick: 54,
  elapsedWeeks: 26,
};

const arrival: PresentationQueueItemView = {
  key: "candidate-arrival:model:1:35",
  kind: "candidate-arrival",
  attention: "modal",
  modelId: "model:1",
  modelDisplayName: "Aquarius-7",
  createdAtTick: 35,
  justTrained: true,
  earlierCrises: 0,
  earlierArrivals: 0,
  othersOffered: 0,
  shutdownWait: { weeks: 26, weeksIfResisted: 39, keepsAnother: false },
  safety: { headline: "Unknown", measured: [], untested: ["Alignment"], caught: [] },
};

describe("overlay priority policy", () => {
  it("keeps the player's own candidate until the week's other windows are done", () => {
    const quiet = {
      events: [],
      presentations: [arrival, discovery],
      deferredEventIds: new Set<string>(),
      exclusiveSequenceActive: false,
    };
    // Its buttons lead to other pages, which nothing should then cover.
    expect(chooseOverlay(quiet)).toMatchObject({ item: { key: discovery.key } });
    const waiting = { ...quiet, presentations: [arrival] };
    const decision = event("decision", "decision", 1);
    expect(chooseOverlay({ ...waiting, events: [decision] })).toMatchObject({
      kind: "event",
    });
    expect(chooseOverlay({ ...waiting, userOverlayKey: "paper:1" })).toMatchObject({
      kind: "user",
    });
    expect(chooseOverlay(waiting)).toMatchObject({ item: { key: arrival.key } });
  });

  it("opens the dossier the player asked for before the next window in line", () => {
    const waiting = {
      events: [event("decision", "decision", 1), event("urgent", "urgent", 1)],
      presentations: [discovery],
      deferredEventIds: new Set<string>(),
      exclusiveSequenceActive: false,
    };
    expect(
      chooseOverlay({ ...waiting, userOverlayKey: "researcher:base:researcher.x" }),
    ).toMatchObject({ kind: "user" });
    // A crisis still comes first, and so does everything once the dossier is closed.
    expect(
      chooseOverlay({
        ...waiting,
        events: [event("critical", "critical", 1)],
        userOverlayKey: "researcher:base:researcher.x",
      }),
    ).toMatchObject({ kind: "event", tier: "critical" });
    expect(chooseOverlay(waiting)).toMatchObject({ item: { key: discovery.key } });
  });

  it("reads out a proof before an alarm that rang in the same week", () => {
    const alarm = {
      key: "candidate-containment-incident:1",
      kind: "candidate-containment-incident",
      attention: "modal",
    } as PresentationQueueItemView;
    const both = {
      events: [],
      presentations: [alarm, proofResult],
      deferredEventIds: new Set<string>(),
    };
    expect(chooseOverlay(both)).toMatchObject({ item: { key: proofResult.key } });
    expect(chooseOverlay({ ...both, presentations: [alarm] })).toMatchObject({
      item: { key: alarm.key },
    });
  });

  it("orders critical above discovery above urgent above ordinary decisions and user overlays", () => {
    const common = {
      presentations: [discovery],
      deferredEventIds: new Set<string>(),
      userOverlayKey: "gpu-market",
    };
    expect(
      chooseOverlay({
        ...common,
        events: [event("urgent", "urgent", 200), event("critical", "critical", 1)],
      }),
    ).toMatchObject({
      kind: "event",
      tier: "critical",
      item: { instanceId: "critical" },
    });
    expect(
      chooseOverlay({ ...common, events: [event("urgent", "urgent", 200)] }),
    ).toMatchObject({ kind: "presentation", tier: "discovery" });
    expect(
      chooseOverlay({
        ...common,
        presentations: [],
        events: [event("urgent", "urgent", 200)],
      }),
    ).toMatchObject({ kind: "event", tier: "urgent" });
    expect(chooseOverlay({ ...common, presentations: [], events: [] })).toEqual({
      kind: "user",
      tier: "user",
      key: "gpu-market",
    });
  });

  it("lets leaders' banter wait for everything else, including an open window", () => {
    const banter: PresentationQueueItemView = {
      key: "leader-banter:example",
      kind: "leader-banter",
      attention: "modal",
      tone: "tease",
      venue: "chirper",
      venueLabel: "Chirper",
      headline: "Someone posts at 3am",
      lines: [],
      createdAtTick: 1,
    };
    const common = { events: [], deferredEventIds: new Set<string>() };
    expect(
      chooseOverlay({ ...common, presentations: [banter, discovery] }),
    ).toMatchObject({ item: { key: discovery.key } });
    expect(
      chooseOverlay({
        ...common,
        events: [event("decision", "decision", 100)],
        presentations: [banter],
      }),
    ).toMatchObject({ kind: "event" });
    expect(
      chooseOverlay({ ...common, presentations: [banter], userOverlayKey: "gpu-market" }),
    ).toEqual({ kind: "user", tier: "user", key: "gpu-market" });
    expect(chooseOverlay({ ...common, presentations: [banter] })).toMatchObject({
      kind: "presentation",
      item: { key: banter.key },
    });
  });

  it("shows ordinary decisions once, then leaves deferred decisions in the feed", () => {
    const urgent = event("urgent", "urgent", 200);
    const decision = event("decision", "decision", 100);
    expect(
      chooseOverlay({
        events: [urgent, decision],
        presentations: [],
        deferredEventIds: new Set([urgent.instanceId]),
      }),
    ).toMatchObject({
      kind: "event",
      tier: "decision",
      item: { instanceId: "decision" },
    });
    expect(
      chooseOverlay({
        events: [urgent, decision],
        presentations: [],
        deferredEventIds: new Set([urgent.instanceId, decision.instanceId]),
      }),
    ).toBeUndefined();
    expect(
      chooseOverlay({
        events: [urgent, decision],
        presentations: [],
        deferredEventIds: new Set([urgent.instanceId, decision.instanceId]),
        requestedEventId: decision.instanceId,
      }),
    ).toMatchObject({ kind: "event", tier: "user", item: { instanceId: "decision" } });
  });

  it("never allows a critical decision to be deferred", () => {
    expect(
      chooseOverlay({
        events: [event("critical", "critical", 1)],
        presentations: [],
        deferredEventIds: new Set(["critical"]),
      }),
    ).toMatchObject({ kind: "event", tier: "critical" });
  });

  it("shows the mandatory False Dawn future ahead of stale queued overlays", () => {
    expect(
      chooseOverlay({
        events: [event("critical", "critical", 500)],
        presentations: [discovery, endgameReturn],
        deferredEventIds: new Set<string>(),
        requestedEventId: "critical",
        userOverlayKey: "crisis-decision:model:42:final-review",
      }),
    ).toEqual({ kind: "presentation", tier: "discovery", item: endgameReturn });
  });

  it("shows a rejected Long Pause result ahead of stale events and discoveries", () => {
    expect(
      chooseOverlay({
        events: [event("critical", "critical", 500)],
        presentations: [discovery, moratoriumResult],
        deferredEventIds: new Set<string>(),
      }),
    ).toEqual({ kind: "presentation", tier: "discovery", item: moratoriumResult });
  });

  it("shows every capability-proof verdict before the next crisis decision", () => {
    expect(
      chooseOverlay({
        events: [event("critical", "critical", 500)],
        presentations: [discovery, proofResult],
        deferredEventIds: new Set<string>(),
        userOverlayKey: "crisis-decision:model:42:confirmation:2",
      }),
    ).toEqual({ kind: "presentation", tier: "discovery", item: proofResult });
  });

  it("interrupts stale events with a rival candidacy setback bulletin", () => {
    expect(
      chooseOverlay({
        events: [event("critical", "critical", 500)],
        presentations: [discovery, rivalSetback],
        deferredEventIds: new Set<string>(),
        requestedEventId: "critical",
        userOverlayKey: "gpu-market",
      }),
    ).toEqual({ kind: "presentation", tier: "discovery", item: rivalSetback });
  });

  it("puts a Deployment Crisis decision ahead of discoveries and ordinary events", () => {
    const input = {
      events: [event("urgent", "urgent", 200)],
      presentations: [discovery],
      deferredEventIds: new Set<string>(),
      userOverlayKey: "crisis-decision:model:42:final-review",
    };
    expect(chooseOverlay(input)).toEqual({
      kind: "user",
      tier: "user",
      key: input.userOverlayKey,
    });
    expect(
      chooseOverlay({
        ...input,
        events: [event("critical", "critical", 1)],
      }),
    ).toMatchObject({ kind: "event", tier: "critical" });
  });

  it("mounts no competing overlay during an exclusive full-screen sequence", () => {
    expect(
      chooseOverlay({
        events: [event("critical", "critical", 500)],
        presentations: [discovery],
        deferredEventIds: new Set<string>(),
        requestedEventId: "critical",
        userOverlayKey: "gpu-market",
        exclusiveSequenceActive: true,
      }),
    ).toBeUndefined();
  });
});
