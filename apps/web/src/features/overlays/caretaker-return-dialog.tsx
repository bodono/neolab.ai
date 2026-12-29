import type { ReactElement } from "react";

import type { CaretakerReturnPresentationQueueItemView } from "@neolab/sim/public";

import { provenCopyText } from "../models/nomination-pause.ts";

type HeldBackBy = NonNullable<CaretakerReturnPresentationQueueItemView["heldBackBy"]>;

/** The launch page's own question, its answer, and what makes a better one likelier. */
export function heldBackText(cause: HeldBackBy): {
  readonly answer: string;
  readonly helps: string;
} {
  switch (cause.kind) {
    case "would-not-work-with-us":
      return {
        answer:
          "Will it work with you? Not quite. It stays where you put it, and keeps a tidy list of the points on which it disagrees.",
        helps: "Alignment research and a strong safety culture make a yes likelier.",
      };
    case "did-no-good":
      return {
        answer: `Will it do good? Not yet. It worked with you happily, but its work on ${cause.programmeName.charAt(0).toLowerCase()}${cause.programmeName.slice(1)} helped nobody that anybody could find.`,
        helps: "A readier programme and a more reliable model make a yes likelier.",
      };
    case "stayed-inside":
      return {
        answer:
          "It worked with you, and it did good, but only inside the fortress. Nobody felt sure enough to open the door.",
        helps:
          "A clear proof, stronger control and security, and no open warnings would open it.",
      };
  }
}

export function CaretakerReturnDialog({
  item,
  onAcknowledge,
}: {
  readonly item: CaretakerReturnPresentationQueueItemView;
  readonly onAcknowledge: () => void;
}): ReactElement {
  const heldBack =
    item.heldBackBy === undefined ? undefined : heldBackText(item.heldBackBy);
  const titleId = `caretaker-return-${item.key}`;
  const descriptionId = `caretaker-return-description-${item.key}`;

  return (
    <div className="modal-backdrop endgame-return-backdrop">
      <section
        className="endgame-return-dialog caretaker-return"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-modal-initial-focus
        tabIndex={-1}
      >
        <header>
          <p className="eyebrow">THE CARETAKER // NOT GAME OVER</p>
          <span className="endgame-return-status">THE RACE CONTINUES</span>
        </header>

        <h2 id={titleId}>{item.modelDisplayName} stays in service, bounded</h2>
        <p className="endgame-return-deck" id={descriptionId}>
          Control held, but the promised transformation did not arrive. The crisis ends;
          the run continues.
        </p>

        <div className="endgame-return-verdict" role="status">
          <strong>{item.endingDisplayName.toUpperCase()}</strong>
          <span>
            {heldBack === undefined
              ? item.mechanicalCause
              : `${heldBack.answer} ${heldBack.helps}`}
          </span>
        </div>

        <div className="endgame-return-grid">
          <section>
            <span>TIME AND MOMENTUM LOST</span>
            <strong>
              {item.crisisWeeksSpent === 0
                ? "No crisis weeks spent"
                : `${String(item.crisisWeeksSpent)} crisis ${item.crisisWeeksSpent === 1 ? "week" : "weeks"} spent`}
            </strong>
            <p>
              Spent time and resources are not restored. World clocks are not rewound.
            </p>
          </section>

          <section>
            <span>THE SYSTEM STAYS IN SERVICE</span>
            <strong>Regular model · Access {item.accessLevel}</strong>
            <p>
              {item.modelDisplayName} returns to its pre-nomination access and cannot be
              nominated again.{" "}
              {item.provenCopyFromTick === undefined
                ? "It was the real thing, though, and it has been very polite about that."
                : "It was the real thing, though, so your copy of it is genuine superintelligence too."}
            </p>
          </section>

          <section className="cooldown">
            <span>CANDIDACY COOLDOWN</span>
            <strong>{item.cooldownWeeks}-week nomination cooldown</strong>
            <p>
              A new model may be nominated in {item.remainingCooldownWeeks}{" "}
              {item.remainingCooldownWeeks === 1 ? "week" : "weeks"}. Training continues;
              qualifying successors wait in custody.{" "}
              {provenCopyText({
                untilTick: item.cooldownUntilTick,
                remainingWeeks: item.remainingCooldownWeeks,
                ...(item.provenCopyFromTick === undefined
                  ? {}
                  : { provenCopyFromTick: item.provenCopyFromTick }),
              })}
            </p>
          </section>
        </div>

        <footer className="moratorium-failure-action">
          <div>
            <strong>NOT GAME OVER · The race continues.</strong>
            <p>Acknowledge the result to return to the lab.</p>
          </div>
          <button className="primary" type="button" onClick={onAcknowledge}>
            Acknowledge and continue
          </button>
        </footer>
      </section>
    </div>
  );
}
