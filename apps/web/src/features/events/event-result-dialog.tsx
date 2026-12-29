import type { ReactElement } from "react";

import type { DomainEvent, EventQueueItemView } from "@neolab/sim/public";

import { describeEventEffect } from "./decision-event-formatters.ts";
import { useEventCopy } from "./event-copy.ts";

type ResolvedEvent = Extract<DomainEvent, { readonly kind: "decision-event-resolved" }>;

/** An answer whose result was uncertain, and how it went. */
export interface EventResult {
  readonly item: EventQueueItemView;
  readonly optionId: string;
  readonly results: ResolvedEvent["results"];
}

/** The result of the answer just given, or nothing when the answer was a certainty. */
export function eventResult(
  item: EventQueueItemView,
  optionId: string,
  domainEvents: readonly DomainEvent[],
): EventResult | undefined {
  const resolved = domainEvents.find(
    (event): event is ResolvedEvent =>
      event.kind === "decision-event-resolved" && event.instanceId === item.instanceId,
  );
  return resolved === undefined || resolved.results.length === 0
    ? undefined
    : { item, optionId, results: resolved.results };
}

/** The player took a gamble, so they're told how it went, there and then. */
export function EventResultDialog({
  result,
  onContinue,
}: {
  readonly result: EventResult;
  readonly onContinue: () => void;
}): ReactElement {
  const copy = useEventCopy();
  const { item, results } = result;
  const option = item.options.find((candidate) => candidate.optionId === result.optionId);
  const effects = results.flatMap((entry) => entry.effects);
  const settled = results.every((entry) => entry.settled);
  return (
    <div className="modal-backdrop event-backdrop">
      <section
        className="event-dialog event-result-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-result-title"
        data-testid="event-result"
      >
        <header className="event-dialog-header">
          <div>
            <p className="eyebrow">
              HOW IT WENT // {copy(item.titleKey, item.tokens, "title")}
            </p>
            <h2 id="event-result-title">
              {option === undefined
                ? "How it went"
                : copy(option.labelKey, item.tokens, "label")}
            </h2>
          </div>
        </header>
        {results.map((entry) => (
          <p key={entry.textKey} className="event-body">
            {copy(entry.textKey, item.tokens, "body")}
          </p>
        ))}
        <section className="guaranteed-effects">
          <strong>What it changed</strong>
          {effects.length === 0 ? (
            <p>
              {!settled
                ? "Nothing yet."
                : results.some((entry) => entry.keptSecret === true)
                  ? "Nothing else that shows. It is a secret now, and somebody could tell it one day."
                  : "Nothing else changes."}
            </p>
          ) : (
            <ul>
              {effects.map((effect, index) => (
                <li key={`${effect.kind}:${String(index)}`}>
                  {describeEventEffect(effect, item.researcher?.displayName)}
                </li>
              ))}
            </ul>
          )}
        </section>
        <footer className="event-dialog-actions">
          <button className="primary" type="button" onClick={onContinue}>
            Back to work
          </button>
        </footer>
      </section>
    </div>
  );
}
