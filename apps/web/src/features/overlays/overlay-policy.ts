import type { EventQueueItemView, PresentationQueueItemView } from "@neolab/sim/public";

export type OverlayTier = "critical" | "discovery" | "urgent" | "decision" | "user";

export type OverlaySelection =
  | {
      readonly kind: "event";
      readonly tier: "critical" | "urgent" | "decision" | "user";
      readonly item: EventQueueItemView;
    }
  | {
      readonly kind: "presentation";
      readonly tier: "discovery";
      readonly item: PresentationQueueItemView;
    }
  | { readonly kind: "user"; readonly tier: "user"; readonly key: string };

export interface OverlayPolicyInput {
  readonly events: readonly EventQueueItemView[];
  readonly presentations: readonly PresentationQueueItemView[];
  readonly deferredEventIds: ReadonlySet<string>;
  readonly exclusiveSequenceActive?: boolean;
  readonly requestedEventId?: string;
  readonly userOverlayKey?: string;
}

function highestPriority(
  items: readonly EventQueueItemView[],
): EventQueueItemView | undefined {
  return [...items].sort(
    (left, right) =>
      right.priority - left.priority ||
      left.createdAtTick - right.createdAtTick ||
      (left.instanceId < right.instanceId ? -1 : 1),
  )[0];
}

/**
 * Full-screen terminal sequences are exclusive. Otherwise: critical > Deployment Crisis
 * decision > an open dossier > discovery > urgent > ordinary decision > user.
 */
export function chooseOverlay(input: OverlayPolicyInput): OverlaySelection | undefined {
  if (input.exclusiveSequenceActive === true) return undefined;

  // Endgame outcomes, proof verdicts, and a collapsed rival candidacy are
  // high-attention records, not ambient notices. They must not sit behind an
  // older discovery or stale crisis overlay. Presenting a rival setback pauses
  // the browser clock only while its modal is open; it does not create a
  // canonical simulation blocker.
  const highAttentionResult = input.presentations.find(
    (item) =>
      (item.kind === "endgame-return" ||
        item.kind === "moratorium-result" ||
        item.kind === "caretaker-return" ||
        item.kind === "rival-candidate-setback" ||
        item.kind === "model-incident-result") &&
      item.attention === "modal",
  );
  const capabilityProofResult = input.presentations.find(
    (item) => item.kind === "capability-proof-result" && item.attention === "modal",
  );
  // The lab waited weeks for the verdict, so an alarm in the same week comes after it.
  const containmentAlarm = input.presentations.find(
    (item) =>
      item.kind === "candidate-containment-incident" && item.attention === "modal",
  );
  const highAttentionPresentation =
    highAttentionResult ?? capabilityProofResult ?? containmentAlarm;
  if (highAttentionPresentation !== undefined) {
    return {
      kind: "presentation",
      tier: "discovery",
      item: highAttentionPresentation,
    };
  }

  const critical = highestPriority(
    input.events.filter((item) => item.severity === "critical"),
  );
  if (critical !== undefined) return { kind: "event", tier: "critical", item: critical };

  // A rival with a candidate is the news. What the board makes of it comes after.
  if (
    input.userOverlayKey?.startsWith("crisis-decision:") === true ||
    input.userOverlayKey?.startsWith("rival-crisis-stage:") === true
  ) {
    return { kind: "user", tier: "user", key: input.userOverlayKey };
  }

  // "Review rival approach" opens the dossier it names, not the next window in line.
  if (input.userOverlayKey?.startsWith("researcher:") === true) {
    return { kind: "user", tier: "user", key: input.userOverlayKey };
  }

  const presentation = input.presentations.find(
    (item) =>
      item.attention === "modal" &&
      item.kind !== "leader-banter" &&
      item.kind !== "candidate-arrival",
  );
  if (presentation !== undefined) {
    return { kind: "presentation", tier: "discovery", item: presentation };
  }

  const urgent = highestPriority(
    input.events.filter(
      (item) =>
        item.severity === "urgent" && !input.deferredEventIds.has(item.instanceId),
    ),
  );
  if (urgent !== undefined) return { kind: "event", tier: "urgent", item: urgent };

  const decision = highestPriority(
    input.events.filter(
      (item) =>
        item.severity === "decision" && !input.deferredEventIds.has(item.instanceId),
    ),
  );
  if (decision !== undefined) {
    return { kind: "event", tier: "decision", item: decision };
  }

  const requested = input.events.find(
    (item) => item.instanceId === input.requestedEventId,
  );
  if (requested !== undefined) return { kind: "event", tier: "user", item: requested };

  if (input.userOverlayKey !== undefined) {
    return { kind: "user", tier: "user", key: input.userOverlayKey };
  }

  // The player's own candidate is what the whole run was for. It comes once the week's
  // papers, warnings and decisions are dealt with, so its buttons lead straight to the
  // page they name.
  const arrival = input.presentations.find((item) => item.kind === "candidate-arrival");
  if (arrival !== undefined) {
    return { kind: "presentation", tier: "discovery", item: arrival };
  }

  // Leaders gossiping can wait for everything else, including whatever the
  // player has open.
  const banter = input.presentations.find((item) => item.kind === "leader-banter");
  return banter === undefined
    ? undefined
    : { kind: "presentation", tier: "discovery", item: banter };
}
