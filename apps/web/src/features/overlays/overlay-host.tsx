import { useState, type ReactElement, type ReactNode } from "react";
import { formatGameWeek } from "@neolab/sim/public";

import type { GameView, PresentationQueueItemView } from "@neolab/sim/public";

import {
  nominateCandidateCommand,
  setAutonomyCommand,
} from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { DecisionEventDialog } from "../events/decision-event-dialog.tsx";
import { EventResultDialog, type EventResult } from "../events/event-result-dialog.tsx";
import { AgiWorkCompleteDialog } from "./agi-work-complete-dialog.tsx";
import { AutonomyAccessRequestDialog } from "./autonomy-access-request-dialog.tsx";
import {
  CandidateArrivalDialog,
  type CandidateArrivalChoice,
} from "./candidate-arrival-dialog.tsx";
import { CapabilityProofResultDialog } from "./capability-proof-result-dialog.tsx";
import { EndgameReturnDialog, type FalseDawnNextPath } from "./endgame-return-dialog.tsx";
import { LeaderBanterDialog } from "./leader-banter-dialog.tsx";
import { ModalFocusBoundary } from "./modal-focus-boundary.tsx";
import { CaretakerReturnDialog } from "./caretaker-return-dialog.tsx";
import { TheUsual, usualSteps } from "../models/the-usual.tsx";
import { MoratoriumResultDialog } from "./moratorium-result-dialog.tsx";
import { chooseOverlay } from "./overlay-policy.ts";
import { RivalCandidateSetbackDialog } from "./rival-candidate-setback-dialog.tsx";
import { LabMaturityUnlockDialog } from "./lab-maturity-unlock-dialog.tsx";
import { SafetyPracticeLevelDialog } from "./safety-practice-level-dialog.tsx";
import { ResearcherDepartureDialog } from "../people/researcher-departure-dialog.tsx";
import { ResearcherPoachingDialog } from "../people/researcher-poaching-dialog.tsx";
import { starLossText } from "../people/star-loss.ts";
import {
  CandidateContainmentIncidentAlertDialog,
  ModelIncidentAlertDialog,
} from "./incident-alert-dialog.tsx";

export interface UserOverlayRequest {
  readonly key: string;
  readonly node: ReactNode;
  /** Does what the window's own "later" button does. Left out where there is none. */
  readonly onEscape?: () => void;
}

function usableOwnerLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.toLowerCase() === "undefined"
    ? undefined
    : trimmed;
}

function presentationOwner(
  item: Extract<PresentationQueueItemView, { readonly ownerLabId: string }>,
  view: GameView,
): { readonly labName: string; readonly aiName: string } {
  const directRival = view.world.rivals.find((rival) => rival.labId === item.ownerLabId);
  const signalRival = view.world.rivals.find((rival) =>
    rival.latestCapabilitySignal?.summary.includes(item.modelDisplayName),
  );
  const rival = directRival ?? signalRival;
  return {
    labName: usableOwnerLabel(item.ownerLabName) ?? rival?.labName ?? "Rival lab",
    aiName: usableOwnerLabel(item.ownerAiName) ?? rival?.aiName ?? "Undisclosed AI",
  };
}

function sameTierComparisonText(
  previousModelDisplayName: string,
  frontierCapabilityDelta: number,
): string {
  const roundedDelta = Number(frontierCapabilityDelta.toFixed(1));
  if (roundedDelta > 0) {
    return `${roundedDelta.toFixed(1)} FC above ${previousModelDisplayName}.`;
  }
  if (roundedDelta < 0) {
    return `${Math.abs(roundedDelta).toFixed(1)} FC below ${previousModelDisplayName}.`;
  }
  return `Matched ${previousModelDisplayName} on FC.`;
}

function signedFrontierCapabilityDelta(frontierCapabilityDelta: number): string {
  const roundedDelta = Number(frontierCapabilityDelta.toFixed(1));
  return `${roundedDelta >= 0 ? "+" : ""}${roundedDelta.toFixed(1)} FC`;
}

export function OverlayHost({
  view,
  runtime,
  deferredEventIds,
  requestedEventId,
  exclusiveSequenceActive,
  userOverlay,
  onAcknowledgePresentation,
  onDeferEvent,
  onCloseRequestedEvent,
  onEventResolved,
  onResolveEndgameReturn,
  onResolveArrival,
  onInspectPresentation,
  onProductisePresentation,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
  readonly deferredEventIds: ReadonlySet<string>;
  readonly requestedEventId: string | undefined;
  readonly exclusiveSequenceActive: boolean;
  readonly userOverlay: UserOverlayRequest | undefined;
  readonly onAcknowledgePresentation: (key: string) => void;
  readonly onDeferEvent: (instanceId: string) => void;
  readonly onCloseRequestedEvent: () => void;
  readonly onEventResolved: (instanceId: string) => void;
  readonly onResolveEndgameReturn: (key: string, path: FalseDawnNextPath) => void;
  /** The player answered their own candidate's arrival, or has nominated it. */
  readonly onResolveArrival: (
    key: string,
    modelId: string,
    choice: CandidateArrivalChoice | "nominated",
  ) => void;
  readonly onInspectPresentation: (key: string) => void;
  readonly onProductisePresentation: (key: string) => void;
}): ReactElement | null {
  const [gambleResult, setGambleResult] = useState<EventResult>();
  const selection = chooseOverlay({
    events: view.eventQueue.items,
    presentations: view.presentationQueue,
    deferredEventIds,
    exclusiveSequenceActive,
    ...(requestedEventId === undefined ? {} : { requestedEventId }),
    ...(userOverlay === undefined ? {} : { userOverlayKey: userOverlay.key }),
  });
  // How a gamble went follows straight on from the choice, ahead of anything else.
  if (gambleResult !== undefined && !exclusiveSequenceActive) {
    const close = () => setGambleResult(undefined);
    return (
      <ModalFocusBoundary
        key={`${gambleResult.item.instanceId}:result`}
        onOpen={() => runtime.pause("window")}
        onEscape={close}
      >
        <EventResultDialog result={gambleResult} onContinue={close} />
      </ModalFocusBoundary>
    );
  }
  if (selection === undefined) return null;
  if (selection.kind === "event") {
    return (
      <ModalFocusBoundary
        key={selection.item.instanceId}
        onOpen={() => runtime.pause("window")}
        onEscape={
          selection.tier === "critical"
            ? undefined
            : () => {
                if (selection.tier === "urgent" || selection.tier === "decision") {
                  onDeferEvent(selection.item.instanceId);
                } else {
                  onCloseRequestedEvent();
                }
              }
        }
      >
        <DecisionEventDialog
          key={selection.item.instanceId}
          item={selection.item}
          view={view}
          runtime={runtime}
          closable={selection.tier !== "critical"}
          onClose={() => {
            if (selection.tier === "urgent" || selection.tier === "decision") {
              onDeferEvent(selection.item.instanceId);
            } else {
              onCloseRequestedEvent();
            }
          }}
          onResolved={(result) => {
            setGambleResult(result);
            onEventResolved(selection.item.instanceId);
          }}
        />
      </ModalFocusBoundary>
    );
  }
  if (selection.kind === "presentation") {
    if (selection.item.kind === "researcher-poaching") {
      const { researcherId } = selection.item;
      const approach = view.people.roster.find(
        (researcher) => researcher.researcherId === researcherId,
      )?.rivalApproach;
      const ifTheyLeave =
        approach === undefined ? undefined : starLossText(approach.ifTheyLeave, "if");
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <ResearcherPoachingDialog
            item={selection.item}
            {...(ifTheyLeave === undefined ? {} : { ifTheyLeave })}
            onReview={() => onInspectPresentation(selection.item.key)}
            onDefer={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "researcher-departure") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <ResearcherDepartureDialog
            researcherName={selection.item.researcherDisplayName}
            reason={selection.item.reason}
            {...(selection.item.cause === undefined
              ? {}
              : { cause: selection.item.cause })}
            {...(selection.item.rivalLabName === undefined
              ? {}
              : { rivalLabName: selection.item.rivalLabName })}
            {...(selection.item.leftAgainstOddsPercent === undefined
              ? {}
              : { leftAgainstOddsPercent: selection.item.leftAgainstOddsPercent })}
            earlierDepartures={selection.item.earlierDepartures}
            loss={selection.item.loss}
            onReviewPeople={() => onInspectPresentation(selection.item.key)}
            onResume={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "lab-maturity-unlock") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <LabMaturityUnlockDialog
            item={selection.item}
            onContinue={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "safety-practice-level") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <SafetyPracticeLevelDialog
            item={selection.item}
            onContinue={() => onAcknowledgePresentation(selection.item.key)}
            onReview={() => onInspectPresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "leader-banter") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <LeaderBanterDialog
            item={selection.item}
            onAcknowledge={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "rival-candidate-setback") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <RivalCandidateSetbackDialog
            item={selection.item}
            onAcknowledge={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "model-incident-result") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <ModelIncidentAlertDialog
            item={selection.item}
            onAcknowledge={() => onAcknowledgePresentation(selection.item.key)}
            onReview={() => onInspectPresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "candidate-containment-incident") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <CandidateContainmentIncidentAlertDialog
            item={selection.item}
            onAcknowledge={() => onAcknowledgePresentation(selection.item.key)}
            onReview={() => onInspectPresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "agi-work-complete") {
      const { key } = selection.item;
      return (
        <ModalFocusBoundary
          key={key}
          onOpen={() => runtime.pause("window")}
          onEscape={() => onAcknowledgePresentation(key)}
        >
          <AgiWorkCompleteDialog
            item={selection.item}
            onContinue={() => onAcknowledgePresentation(key)}
            onInspect={() => onInspectPresentation(key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "candidate-arrival") {
      const { key, modelId } = selection.item;
      // Abandoning a training run is agreed to on the order itself.
      const command = nominateCandidateCommand(view, modelId, true);
      const validation = runtime.validate(command);
      return (
        <ModalFocusBoundary
          key={key}
          onOpen={() => runtime.pause("window")}
          onEscape={() => onResolveArrival(key, modelId, "later")}
        >
          <CandidateArrivalDialog
            item={selection.item}
            view={view}
            {...(validation.ok
              ? {}
              : {
                  nominationBlocker: validation.errors
                    .map((error) => error.message)
                    .join(" · "),
                })}
            onNominate={() => {
              if (runtime.dispatch(command).fault === undefined) {
                onResolveArrival(key, modelId, "nominated");
              }
            }}
            onChoose={(choice) => onResolveArrival(key, modelId, choice)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "endgame-return") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <EndgameReturnDialog
            item={selection.item}
            onChoose={(path) => onResolveEndgameReturn(selection.item.key, path)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "caretaker-return") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <CaretakerReturnDialog
            item={selection.item}
            onAcknowledge={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "moratorium-result") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <MoratoriumResultDialog
            item={selection.item}
            onAcknowledge={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "capability-proof-result") {
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <CapabilityProofResultDialog
            item={selection.item}
            onContinue={() => onAcknowledgePresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    if (selection.item.kind === "autonomy-unlock") {
      const requestedLevel = selection.item.level;
      const stillCurrent = view.models.currentModelId === selection.item.modelId;
      const command = setAutonomyCommand(
        view,
        requestedLevel,
        selection.item.confirmationPhrase,
      );
      const validation = runtime.validate(command);
      const grantAvailable = stillCurrent && validation.ok;
      const grantBlocker = stillCurrent
        ? validation.ok
          ? undefined
          : validation.errors.map((error) => error.message).join(" · ")
        : "a newer model is now current";
      const promised = view.politics.office.promise?.warnings.access;
      const { usualAccess } = selection.item;
      const usualCommand =
        usualAccess === undefined || !stillCurrent
          ? undefined
          : setAutonomyCommand(view, usualAccess.level);
      const grantUsual =
        usualCommand === undefined || !runtime.validate(usualCommand).ok
          ? undefined
          : (): void => {
              runtime.dispatch(usualCommand);
              onAcknowledgePresentation(selection.item.key);
            };
      return (
        <ModalFocusBoundary
          key={selection.item.key}
          onOpen={() => runtime.pause("window")}
        >
          <AutonomyAccessRequestDialog
            item={selection.item}
            crisisControlled={view.endgame.active}
            grantAvailable={grantAvailable}
            {...(grantBlocker === undefined ? {} : { grantBlocker })}
            {...(promised === undefined || requestedLevel <= promised.level
              ? {}
              : { promiseWarning: promised.text })}
            onDecline={() => onAcknowledgePresentation(selection.item.key)}
            {...(grantUsual === undefined ? {} : { onGrantUsual: grantUsual })}
            onGrant={({ confirmationText, handOn }) => {
              if (!grantAvailable) return;
              const confirmedCommand = setAutonomyCommand(
                view,
                requestedLevel,
                confirmationText,
                handOn === true ? true : undefined,
              );
              if (!runtime.validate(confirmedCommand).ok) return;
              runtime.dispatch(confirmedCommand);
              onAcknowledgePresentation(selection.item.key);
            }}
            onReview={() => onInspectPresentation(selection.item.key)}
          />
        </ModalFocusBoundary>
      );
    }
    const owner = presentationOwner(selection.item, view);
    const productisationUnlocked =
      view.meta.labMaturity?.features.includes("productisation") ?? true;
    // A model that may be superintelligence is never offered as next week's product.
    const { modelId } = selection.item;
    const mayBeSuperintelligence = view.models.candidateCustody.artifacts.some(
      (artifact) => artifact.modelId === modelId,
    );
    const canProductise =
      selection.item.isPlayerModel && productisationUnlocked && !mayBeSuperintelligence;
    const comparison = selection.item.previousModelComparison;
    const labBest = comparison?.labBest ?? true;
    const usual = canProductise && usualSteps(view, runtime, modelId, labBest).length > 0;
    const comparisonCopy =
      comparison === undefined
        ? undefined
        : comparison.kind === "higher-tier"
          ? {
              label: "NEW LAB BEST",
              text: `+${String(comparison.tierDelta)} ${comparison.tierDelta === 1 ? "tier" : "tiers"} · ${signedFrontierCapabilityDelta(comparison.frontierCapabilityDelta)} vs ${comparison.previousModelDisplayName}.`,
            }
          : comparison.kind === "lower-tier"
            ? {
                label: "BELOW YOUR BEST MODEL",
                text: `${String(comparison.tierDelta)} ${Math.abs(comparison.tierDelta) === 1 ? "tier" : "tiers"} · ${signedFrontierCapabilityDelta(comparison.frontierCapabilityDelta)} vs ${comparison.previousModelDisplayName}.`,
              }
            : {
                label: comparison.labBest ? "NEW LAB BEST" : "SAME CAPABILITY TIER",
                text: sameTierComparisonText(
                  comparison.previousModelDisplayName,
                  comparison.frontierCapabilityDelta,
                ),
              };
    return (
      <ModalFocusBoundary key={selection.item.key} onOpen={() => runtime.pause("window")}>
        <div className="modal-backdrop discovery-backdrop">
          <section
            className={[
              "discovery-dialog",
              selection.item.isPlayerModel ? "player-milestone" : "competitor-milestone",
              comparison === undefined ? undefined : `model-${comparison.kind}`,
            ]
              .filter((className) => className !== undefined)
              .join(" ")}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`discovery-${selection.item.key}`}
          >
            <p className="eyebrow">
              {selection.item.isPlayerModel
                ? comparison?.kind === "higher-tier"
                  ? "MODEL EVALUATION // NEW LAB BEST"
                  : comparison?.kind === "same-tier"
                    ? comparison.labBest
                      ? "MODEL EVALUATION // NEW LAB BEST"
                      : "MODEL EVALUATION // TIER HELD"
                    : comparison?.kind === "lower-tier"
                      ? "MODEL EVALUATION // REGRESSION"
                      : "MODEL EVALUATION"
                : "COMPETITOR CAPABILITY SIGNAL"}{" "}
              // {formatGameWeek(selection.item.createdAtTick)}
            </p>
            <h2 id={`discovery-${selection.item.key}`}>
              {selection.item.modelDisplayName}{" "}
              {selection.item.isPlayerModel ? "evaluated at" : "reportedly reached"} Tier{" "}
              {selection.item.tierLevel}
            </h2>
            {selection.item.isPlayerModel ? null : (
              <div className="competitor-model-owner">
                <strong>
                  {owner.labName} · {owner.aiName} programme
                </strong>
              </div>
            )}
            <p className="milestone-tier-name">{selection.item.title}</p>
            {selection.item.summary === undefined ? null : (
              <p className="milestone-summary">{selection.item.summary}</p>
            )}
            {comparisonCopy === undefined ? null : (
              <div className="model-tier-comparison">
                <strong>{comparisonCopy.label}</strong>
                <span>{comparisonCopy.text}</span>
              </div>
            )}
            {selection.item.isPlayerModel &&
            selection.item.unlockLabels.length > 0 &&
            (comparison === undefined || comparison.kind === "higher-tier") ? (
              <p className="milestone-unlocks">
                <strong>WHAT COMES WITH IT</strong>
                <span>{selection.item.unlockLabels.join(" · ")}</span>
              </p>
            ) : null}
            {canProductise ? (
              <TheUsual
                key={selection.item.key}
                view={view}
                runtime={runtime}
                modelId={modelId}
                labBest={labBest}
                onDone={() => {
                  onAcknowledgePresentation(selection.item.key);
                  runtime.resume();
                }}
              />
            ) : null}
            <div className="milestone-actions">
              {canProductise ? (
                <button
                  className={usual ? "secondary" : "primary"}
                  type="button"
                  onClick={() => onProductisePresentation(selection.item.key)}
                >
                  Configure launch
                </button>
              ) : null}
              <button
                className={canProductise ? "secondary" : "primary"}
                type="button"
                onClick={() => onInspectPresentation(selection.item.key)}
              >
                {selection.item.isPlayerModel
                  ? `Inspect ${selection.item.modelDisplayName}`
                  : `Inspect ${owner.labName}`}
              </button>
              <button
                className="secondary"
                type="button"
                onClick={() => onAcknowledgePresentation(selection.item.key)}
              >
                Continue
              </button>
            </div>
          </section>
        </div>
      </ModalFocusBoundary>
    );
  }
  return userOverlay?.key === selection.key ? (
    <ModalFocusBoundary
      key={selection.key}
      onOpen={() => runtime.pause("window")}
      onEscape={userOverlay.onEscape}
    >
      {userOverlay.node}
    </ModalFocusBoundary>
  ) : null;
}
