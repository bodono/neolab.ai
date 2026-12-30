import type { ReactElement } from "react";

import {
  FRONTIER_PHASE_FRONTIER_CAPABILITY,
  SCALING_PHASE_FRONTIER_CAPABILITY,
  type GameView,
} from "@neolab/sim/public";

import type { BrowserContent } from "../../app/runtime-provider.tsx";

function prerequisiteMentionsPhase(node: unknown, phase: string): boolean {
  if (node === null || typeof node !== "object") return false;
  const record = node as Record<string, unknown>;
  if (record["kind"] === "phase-at-least" && record["phase"] === phase) return true;
  return Object.values(record).some((value) =>
    Array.isArray(value)
      ? value.some((item) => prerequisiteMentionsPhase(item, phase))
      : prerequisiteMentionsPhase(value, phase),
  );
}

function papersUnlockedByPhase(content: BrowserContent, phase: string): number {
  return Object.values(content.papers.definitions).filter((paper) =>
    prerequisiteMentionsPhase(paper.prerequisites, phase),
  ).length;
}

function facilityTierUnlockedByPhase(phase: "scaling" | "frontier"): number {
  return phase === "scaling" ? 2 : 3;
}

export function facilitiesUnlockedByPhase(
  content: BrowserContent,
  phase: "scaling" | "frontier",
): readonly string[] {
  const tier = facilityTierUnlockedByPhase(phase);
  return (
    Object.values(content.facilities)
      // A building with hardware of its own has already been announced.
      .filter(
        (facility) =>
          facility.tier === tier && facility.opensWithGpuGenerationId === undefined,
      )
      .map((facility) => facility.displayName)
      .sort((left, right) => left.localeCompare(right))
  );
}

const PHASE_COPY = {
  scaling: {
    title: "The Scaling era begins",
    threshold: SCALING_PHASE_FRONTIER_CAPABILITY,
    pace: "Compute, capital, and headcount now set the pace.",
    ownModel: "Every other lab is having a meeting about it.",
    otherModel: "Another lab got there first, and it isn't saying how.",
    next: `The Frontier era begins when any lab's model reaches Frontier Capability ${String(FRONTIER_PHASE_FRONTIER_CAPABILITY)}.`,
  },
  frontier: {
    title: "The Frontier era begins",
    threshold: FRONTIER_PHASE_FRONTIER_CAPABILITY,
    pace: "The race now turns on capability and safety evidence.",
    ownModel: "The meetings at the other labs no longer have an end time.",
    otherModel: "It happened behind somebody's closed door, and no lab will say whose.",
    next: "AGI candidacy is ahead. Build evidence before you need it.",
  },
} as const;

/** The player's own model that crossed the line first, when it was one of theirs. */
export function modelThatOpenedEra(
  view: GameView,
  phase: "scaling" | "frontier",
): string | undefined {
  const threshold = PHASE_COPY[phase].threshold;
  const openedAtTick = view.meta.phaseChangedAtTick;
  if (openedAtTick === undefined) return undefined;
  return view.models.cards.find(
    (card) =>
      card.frontierCapabilityEstimate >= threshold &&
      card.trainedAtTick <= openedAtTick &&
      openedAtTick - card.trainedAtTick <= 1,
  )?.displayName;
}

export function PhaseTransitionDialog({
  phase,
  content,
  ownModelName,
  onReviewFacilities,
  onReviewResearch,
  onContinue,
}: {
  readonly phase: "scaling" | "frontier";
  /** The player's model that got the world here, when it was one of theirs. */
  readonly ownModelName?: string | undefined;
  readonly content: BrowserContent;
  readonly onReviewFacilities: () => void;
  readonly onReviewResearch: () => void;
  readonly onContinue: () => void;
}): ReactElement {
  const copy = PHASE_COPY[phase];
  const unlockedFacilities = facilitiesUnlockedByPhase(content, phase);
  const unlockedPapers = papersUnlockedByPhase(content, phase);
  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog phase-transition-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="phase-transition-title"
      >
        <p className="eyebrow">
          {ownModelName === undefined
            ? "WORLD SHIFT // GLOBAL RACE"
            : "WORLD SHIFT // THIS ONE WAS YOU"}
        </p>
        <h2 id="phase-transition-title">{copy.title}</h2>
        <p>
          {ownModelName === undefined
            ? `World capability has reached ${String(copy.threshold)}. ${copy.otherModel}`
            : `${ownModelName} has reached ${String(copy.threshold)} before anybody else's model did. ${copy.ownModel}`}{" "}
          {copy.pace}
        </p>
        <section className="phase-transition-unlocks" aria-label="New era unlocks">
          {unlockedFacilities.length > 0 ? (
            <div>
              <p className="eyebrow">FACILITIES // NEW PLANS</p>
              <strong>
                {unlockedFacilities.length} new facility
                {unlockedFacilities.length === 1 ? " plan" : " plans"} unlocked
              </strong>
              <p>{unlockedFacilities.join(" · ")}</p>
              <small>
                Some need another building first. Facilities shows what each one needs.
              </small>
            </div>
          ) : null}
          {unlockedPapers > 0 ? (
            <div>
              <p className="eyebrow">RESEARCH // NEW HORIZONS</p>
              <strong>
                {unlockedPapers} landmark research results are now discoverable
              </strong>
            </div>
          ) : null}
        </section>
        <p className="phase-transition-next">{copy.next}</p>
        <div className="exit-dialog-actions">
          <button className="secondary" type="button" onClick={onContinue}>
            Continue
          </button>
          <button className="secondary" type="button" onClick={onReviewResearch}>
            Open research tree
          </button>
          <button
            className="primary"
            type="button"
            autoFocus
            onClick={onReviewFacilities}
          >
            Open facilities
          </button>
        </div>
      </section>
    </div>
  );
}
