import { useState, type ReactElement } from "react";

import {
  type EventQueueItemView,
  type EventQueueOptionView,
  type GameCommand,
  type GameView,
} from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { PixelPortrait } from "../portraits/pixel-portrait.tsx";
import {
  describeEventEffect,
  eventLikelihoodCopy,
  formatEventEvidenceValue,
} from "./decision-event-formatters.ts";
import { whyNow } from "../world/why-now.ts";
import { useEventCopy } from "./event-copy.ts";
import { eventResult, type EventResult } from "./event-result-dialog.tsx";
import { EventStakes } from "./event-stakes.tsx";

const CANDIDATE_DECLARATION_EVENT_ID = "base:event.endgame.candidate-declaration";
const AUTONOMY_ESCALATION_EVENT_PREFIX = "base:event.autonomy.";
/** By how many candidates the lab has nominated before this one. */
const ARRIVAL_COPY = [
  "event.endgame.candidate.arrival",
  "event.endgame.candidate.arrival.again",
  "event.endgame.candidate.arrival.again-2",
  "event.endgame.candidate.arrival.again-3",
] as const;

function candidatePostureEffects(
  optionId: string,
  reviewPlanned: boolean,
): readonly string[] {
  if (optionId === "quiet-review" && reviewPlanned) {
    return [
      "First capability proof: an outside review is already planned. Yours runs beside it, takes no longer and removes no more measurement error",
    ];
  }
  if (optionId === "quiet-review") {
    return [
      "First capability proof: 2 weeks longer",
      "First capability proof: a fifth less measurement error",
    ];
  }
  if (optionId === "rapid-push") {
    return [
      "Candidate access: raised immediately to Access 3/5",
      "First capability proof: up to 2 weeks faster (never below zero)",
    ];
  }
  if (optionId === "notify-regulators") {
    return ["Candidate access unchanged · normal capability-proof schedule"];
  }
  return [];
}

export function DecisionEventDialog({
  item,
  view,
  runtime,
  closable,
  onClose,
  onResolved,
}: {
  readonly item: EventQueueItemView;
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
  readonly closable: boolean;
  readonly onClose: () => void;
  /** The answer was accepted. A gamble also says how it went. */
  readonly onResolved: (result: EventResult | undefined) => void;
}): ReactElement {
  const [pendingConfirmation, setPendingConfirmation] = useState<string>();
  const [error, setError] = useState<string>();
  const copy = useEventCopy();
  const isCandidateDeclaration = item.definitionId === CANDIDATE_DECLARATION_EVENT_ID;
  const interventionId = item.tokens["INTERVENTION_ID"];
  const reason =
    interventionId === undefined
      ? undefined
      : whyNow(
          view.politics.pendingInterventions.find(
            (intervention) => intervention.interventionId === interventionId,
          )?.trigger,
          view.identity.aiName,
        );
  // The second time is not the first time, nor the third, and the window says so.
  const arrivalCopy =
    ARRIVAL_COPY[
      Math.min(
        view.endgame.active ? view.endgame.earlierCrises : 0,
        ARRIVAL_COPY.length - 1,
      )
    ] ?? ARRIVAL_COPY[0];
  const reviewPlanned =
    isCandidateDeclaration &&
    view.endgame.active &&
    view.endgame.stageActions.kind === "confirmation" &&
    view.endgame.stageActions.combinations.some(
      ({ internallyReviewed }) => internallyReviewed,
    );
  const isAutonomyEscalation = item.definitionId.startsWith(
    AUTONOMY_ESCALATION_EVENT_PREFIX,
  );

  function resolve(option: EventQueueOptionView): void {
    if (option.confirmationRequired && pendingConfirmation !== option.optionId) {
      setPendingConfirmation(option.optionId);
      setError(undefined);
      return;
    }
    const command = {
      kind: "respond-to-decision-event",
      meta: {
        commandId: `command:event:${item.instanceId}:${option.optionId}:${String(view.meta.tick)}`,
        expectedTick: view.meta.tick,
        issuedBy: "player",
      },
      instanceId: item.instanceId,
      optionId: option.optionId,
    } as GameCommand;
    try {
      const receipt = runtime.dispatch(command);
      onResolved(eventResult(item, option.optionId, receipt.domainEvents));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <div
      className={`modal-backdrop event-backdrop severity-${item.severity}${
        isCandidateDeclaration ? " candidate-declaration-backdrop" : ""
      }${isAutonomyEscalation ? " autonomy-escalation-backdrop" : ""}`}
    >
      <section
        className={`event-dialog${
          isCandidateDeclaration ? " candidate-declaration-dialog" : ""
        }${isAutonomyEscalation ? " autonomy-escalation-dialog" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`event-title-${item.instanceId}`}
        data-testid={`decision-event-${item.severity}`}
        data-modal-initial-focus={isCandidateDeclaration ? "" : undefined}
        tabIndex={isCandidateDeclaration ? -1 : undefined}
      >
        <header className="event-dialog-header">
          <div>
            <p className="eyebrow">
              {isCandidateDeclaration
                ? "SUPERINTELLIGENCE ENDGAME // FINAL STAGE"
                : isAutonomyEscalation
                  ? `⚠ ROGUE AI // ${item.severity.toUpperCase()} SECURITY INCIDENT`
                  : item.tokens["INTERVENTION_ID"] === undefined
                    ? item.researcher !== undefined
                      ? `PERSONAL // ${item.researcher.displayName.toUpperCase()}`
                      : item.leader !== undefined
                        ? `INCOMING OFFER // ${item.leader.displayName.toUpperCase()}, ${item.leader.labName.toUpperCase()}`
                        : item.official !== undefined
                          ? `${item.official.displayName.toUpperCase()} // ${item.official.officeName.toUpperCase()}`
                          : item.ownLabName !== undefined
                            ? `ONLY AT ${item.ownLabName.toUpperCase()} // ${item.category.toUpperCase()}`
                            : `${item.severity.toUpperCase()} // ${item.category.toUpperCase()}`
                    : "GOVERNMENT INTERVENTION // DECISION"}
            </p>
            <h2 id={`event-title-${item.instanceId}`}>
              {copy(item.titleKey, item.tokens, "title")}
            </h2>
          </div>
          <span className="event-deadline">{item.deadlineLabel}</span>
        </header>

        {isCandidateDeclaration ? (
          <section
            className="candidate-endgame-arrival"
            aria-label="Entering the singularity"
          >
            <p className="candidate-endgame-kicker">
              {copy(`${arrivalCopy}.kicker`, item.tokens, "title")}
            </p>
            <h3>{copy(`${arrivalCopy}.title`, item.tokens, "title")}</h3>
            <p>{copy(`${arrivalCopy}.body`, item.tokens, "body")}</p>
            <div className="candidate-victory-objective">
              <strong>
                {copy("event.endgame.candidate.objective.title", item.tokens, "title")}
              </strong>
              <p>{copy("event.endgame.candidate.objective.body", item.tokens, "body")}</p>
            </div>
          </section>
        ) : null}

        {item.leader !== undefined ? (
          <div className="event-researcher">
            <PixelPortrait
              className="researcher-pixel-portrait"
              subjectId={item.leader.leaderId}
              name={item.leader.displayName}
              altText={`Pixel portrait of ${item.leader.displayName}`}
            />
            <p className="event-body">{copy(item.bodyKey, item.tokens, "body")}</p>
          </div>
        ) : item.official !== undefined ? (
          <div className="event-researcher">
            <PixelPortrait
              className="researcher-pixel-portrait"
              subjectId={item.official.portraitId}
              name={item.official.displayName}
              altText={item.official.altText}
            />
            <p className="event-body">{copy(item.bodyKey, item.tokens, "body")}</p>
          </div>
        ) : item.researcher === undefined ? (
          <p className="event-body">{copy(item.bodyKey, item.tokens, "body")}</p>
        ) : (
          <div className="event-researcher">
            <PixelPortrait
              className="researcher-pixel-portrait"
              subjectId={item.researcher.portraitAssetId}
              name={item.researcher.displayName}
              brief={item.researcher.portraitBrief}
              altText={item.researcher.portraitAltText}
            />
            <p className="event-body">{copy(item.bodyKey, item.tokens, "body")}</p>
          </div>
        )}
        {reason === undefined ? null : (
          <p className="event-why-now">
            <strong>Why now:</strong> {reason}
          </p>
        )}
        {item.educationKey === undefined ? null : (
          <aside className="event-education" aria-label="In the real world">
            <strong>In the real world</strong>
            <p>{copy(item.educationKey, item.tokens, "body")}</p>
          </aside>
        )}

        {isCandidateDeclaration ? (
          <section className="candidate-next-steps" aria-label="What happens next">
            <h3>{copy("event.endgame.candidate.next.title", item.tokens, "title")}</h3>
            <ol>
              <li>{copy("event.endgame.candidate.next.confirm", item.tokens, "body")}</li>
              <li>{copy("event.endgame.candidate.next.contain", item.tokens, "body")}</li>
              <li>{copy("event.endgame.candidate.next.decide", item.tokens, "body")}</li>
            </ol>
          </section>
        ) : null}

        {item.evidence.length === 0 ? null : (
          <section className="event-evidence" aria-label="Available evidence">
            <h3>Available evidence</h3>
            <ul>
              {item.evidence.map((evidence, index) => (
                <li key={`${evidence.textKey}:${String(index)}`}>
                  <span>{copy(evidence.textKey, item.tokens, "evidence")}</span>
                  {evidence.value === undefined ? null : (
                    <strong>
                      {formatEventEvidenceValue(evidence.metric, evidence.value)}
                    </strong>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="event-options">
          {item.options.map((option) => {
            const label = copy(option.labelKey, item.tokens, "label");
            const confirming = pendingConfirmation === option.optionId;
            // What a sure answer's flag does is said in the option's notes, below.
            const guaranteedEffects = [
              ...option.knownCosts,
              ...option.immediateEffects,
            ].filter(({ kind }) => kind !== "set-flag");
            const unlistedEffects = isCandidateDeclaration
              ? [
                  ...candidatePostureEffects(option.optionId, reviewPlanned),
                  ...option.notes,
                ]
              : option.notes;
            const nothingGuaranteed =
              guaranteedEffects.length === 0 && unlistedEffects.length === 0;
            return (
              <article key={option.optionId} className="event-option-card">
                <div>
                  <h3>{label}</h3>
                  <p>{copy(option.previewKey, item.tokens, "preview")}</p>
                </div>
                {option.uncertainty === "none" ? null : (
                  <span className="uncertainty-tag">{eventLikelihoodCopy(option)}</span>
                )}
                {option.isExpiryDefault ? (
                  <span className="uncertainty-tag expiry-default-tag">
                    Happens if you don't choose
                  </span>
                ) : null}
                {option.stakes.map((stakes) => (
                  <EventStakes
                    key={stakes.checkId}
                    researcherName={item.researcher?.displayName}
                    stakes={stakes}
                  />
                ))}
                {nothingGuaranteed && option.stakes.length > 0 ? null : (
                  <section className="guaranteed-effects">
                    <strong>Guaranteed effects</strong>
                    {nothingGuaranteed ? (
                      <p>No immediate stat change.</p>
                    ) : (
                      <ul>
                        {guaranteedEffects.map((effect, index) => (
                          <li key={`${effect.kind}:${String(index)}`}>
                            {describeEventEffect(effect, item.researcher?.displayName)}
                          </li>
                        ))}
                        {unlistedEffects.map((effect) => (
                          <li key={effect}>{effect}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
                {option.blockers.length === 0 ? null : (
                  <p className="validation-error">
                    {option.blockers
                      .map((blocker) => copy(blocker, item.tokens, "body"))
                      .join(" · ")}
                  </p>
                )}
                {confirming ? (
                  <p className="confirmation-warning">
                    This option asked for explicit confirmation. Review the known costs,
                    then confirm once more.
                  </p>
                ) : null}
                <button
                  className={confirming ? "primary danger" : "secondary"}
                  type="button"
                  disabled={!option.enabled}
                  onClick={() => resolve(option)}
                >
                  {confirming ? `Confirm: ${label}` : label}
                </button>
              </article>
            );
          })}
        </div>
        {error === undefined ? null : (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {closable ? (
          <footer className="event-dialog-actions">
            <button className="secondary event-defer" type="button" onClick={onClose}>
              Decide later — find this in the Lab feed
            </button>
          </footer>
        ) : (
          <p className="critical-lock">
            Critical decisions must be resolved before time advances.
          </p>
        )}
      </section>
    </div>
  );
}
