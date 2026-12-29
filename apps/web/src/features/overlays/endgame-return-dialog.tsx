import type { ReactElement } from "react";
import { formatGameWeek, formatGameWeekInText } from "@neolab/sim/public";

import type { EndgameReturnPresentationQueueItemView } from "@neolab/sim/public";

import { MoratoriumForecast } from "../endgame/moratorium-forecast.tsx";
import { pauseRefusedText } from "./pause-refused.ts";

interface FalseDawnAgain {
  readonly title: string;
  readonly deck: string;
  readonly summary: string;
}

/** For a lab that has been here before. The first false dawn explains what one is. */
const FALSE_DAWN_AGAIN: readonly [
  (model: string) => FalseDawnAgain,
  ...((model: string) => FalseDawnAgain)[],
] = [
  (model) => ({
    title: `${model} was not the one either`,
    deck: `The lab has been here before, and knows where the coats are. ${model} is very powerful, and it is not superintelligence. The race goes on.`,
    summary:
      "It can plan, use tools and want things, and it fooled people who had been fooled before. It is still very useful. What the lab does next is up to you.",
  }),
  (model) => ({
    title: `It was nearly ${model}`,
    deck: `Nobody had ordered a cake this time. ${model} came close, and close is not superintelligence. The lab is still open, and so is the race.`,
    summary:
      "Every one of these has been better than the last, and each time it was easier to believe. The next one may be real, or only easier to believe.",
  }),
];

export type FalseDawnNextPath = "successor-programme" | "durable-moratorium";

export function EndgameReturnDialog({
  item,
  onChoose,
}: {
  readonly item: EndgameReturnPresentationQueueItemView;
  readonly onChoose: (path: FalseDawnNextPath) => void;
}): ReactElement {
  const titleId = `endgame-return-${item.key}`;
  const descriptionId = `endgame-return-description-${item.key}`;

  if (item.phase === "moratorium-failed") {
    return (
      <div className="modal-backdrop endgame-return-backdrop">
        <section
          className="endgame-return-dialog false-dawn moratorium-failed"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          data-modal-initial-focus
          tabIndex={-1}
        >
          <header>
            <p className="eyebrow">
              FALSE DAWN // MORATORIUM RESULT // {formatGameWeek(item.createdAtTick)}
            </p>
            <span className="endgame-return-status failed">
              BLOCKING RESULT · DECISION REQUIRED
            </span>
          </header>

          <h2 id={titleId}>The Long Pause attempt failed</h2>
          <p className="endgame-return-deck" id={descriptionId}>
            {pauseRefusedText(item.pauseWasClose)} The race continues without{" "}
            {item.modelDisplayName}.
          </p>

          <div className="endgame-return-verdict failed" role="status">
            <strong>NO INTERNATIONAL PAUSE</strong>
            <span>The archive remains sealed at Access 0.</span>
          </div>

          <div className="endgame-return-grid moratorium-failure-grid">
            <section className="archive">
              <span>ARCHIVE STATUS</span>
              <strong>{item.modelDisplayName} · Sealed at Access 0</strong>
              <p>These weights cannot serve, deploy, or train a successor.</p>
            </section>

            <section className="political-cost">
              <span>POLITICAL COST</span>
              <strong>Government trust fell · Attention rose</strong>
              <p>The failed appeal weakened the lab and drew more scrutiny.</p>
            </section>

            <section className="cooldown">
              <span>THE RACE AND CANDIDACY COOLDOWN CONTINUE</span>
              <strong>
                {item.remainingCooldownWeeks} of {item.cooldownWeeks} cooldown weeks
                remain
              </strong>
              <p>
                Training may resume. Nominations reopen in{" "}
                {formatGameWeekInText(item.cooldownUntilTick)}.
              </p>
            </section>
          </div>

          <footer className="moratorium-failure-action">
            <div>
              <strong>THE PAUSE FAILED · Return without the archive.</strong>
            </div>
            <button
              className="primary"
              type="button"
              onClick={() => onChoose("successor-programme")}
            >
              Return to the race
            </button>
          </footer>
        </section>
      </div>
    );
  }

  const again =
    item.earlierFalseDawns === 0
      ? undefined
      : (
          FALSE_DAWN_AGAIN[(item.earlierFalseDawns - 1) % FALSE_DAWN_AGAIN.length] ??
          FALSE_DAWN_AGAIN[0]
        )(item.modelDisplayName);
  return (
    <div className="modal-backdrop endgame-return-backdrop">
      <section
        className="endgame-return-dialog false-dawn"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-modal-initial-focus
        tabIndex={-1}
      >
        <header>
          <p className="eyebrow">
            FALSE DAWN // NOT GAME OVER // {formatGameWeek(item.createdAtTick)}
          </p>
          <span className="endgame-return-status">THE RACE CONTINUES</span>
        </header>

        <h2 id={titleId}>
          {again?.title ?? `${item.modelDisplayName} was not superintelligence`}
        </h2>
        <p className="endgame-return-deck" id={descriptionId}>
          {again?.deck ??
            "This is powerful Near-AGI, not superintelligence. The crisis ends; the run continues."}
        </p>

        <div className="endgame-return-verdict" role="status">
          <strong>FALSE DAWN</strong>
          <span>{again?.summary ?? item.endingSummary}</span>
        </div>

        <div className="endgame-return-grid">
          <section>
            <span>TIME AND MOMENTUM LOST</span>
            <strong>
              {item.crisisWeeksSpent === 0
                ? "No preparation time recovered"
                : `${String(item.crisisWeeksSpent)} crisis ${item.crisisWeeksSpent === 1 ? "week" : "weeks"} spent`}
            </strong>
            <p>
              Spent time and resources are not restored. World clocks are not rewound.
            </p>
          </section>

          <section>
            <span>THE MODEL REMAINS USABLE</span>
            <strong>Regular model · Access {item.restoredAccessLevel}</strong>
            <p>
              {item.modelDisplayName} remains available for serving, productisation,
              evaluations, and RSI. Product Quality: {Math.round(item.productQuality)}
              /100. It cannot be nominated again, and neither can any variant of it: they
              all share the same lineage.
            </p>
          </section>

          <section className="cooldown">
            <span>CANDIDACY COOLDOWN</span>
            <strong>{item.cooldownWeeks}-week nomination cooldown</strong>
            <p>
              {item.remainingCooldownWeeks} weeks remain. Training continues; qualifying
              weights wait in custody.
            </p>
            <p>
              The best test behind the claim sets the wait: independent 26 weeks, your own
              52, the model&apos;s own or none 78. A test that disputed the claim does not
              count.
            </p>
          </section>
        </div>

        <footer>
          <div>
            <strong>NOT GAME OVER · Choose what the lab does next.</strong>
            <p>Build a successor or seek a durable moratorium.</p>
          </div>
        </footer>

        <div className="endgame-return-paths" aria-label="Choose the lab's future">
          <article>
            <span>RETURN TO THE RACE</span>
            <h3>Begin a successor programme</h3>
            <p>
              Train a new lineage now. Nominations remain closed for {item.cooldownWeeks}{" "}
              weeks while rivals keep moving.
            </p>
            <small>Serving, evaluations, and RSI continue during the cooldown.</small>
            <button
              className="primary"
              type="button"
              onClick={() => onChoose("successor-programme")}
            >
              Begin successor programme
            </button>
          </article>
          <article
            className={item.durableMoratoriumAvailable ? undefined : "unavailable"}
          >
            <span>THE LONG PAUSE</span>
            <h3>Seek a durable moratorium</h3>
            {item.durableMoratoriumAvailable ? (
              <>
                <p>
                  Seal {item.modelDisplayName} at Access 0 and begin an eight-week
                  diplomatic campaign. The archive stays sealed even if talks fail.
                </p>
                {item.durableMoratoriumWarnings.length === 0 ? null : (
                  <p>{item.durableMoratoriumWarnings.join(" ")}</p>
                )}
                <small>Trust and verification help; rival readiness hurts.</small>
                <MoratoriumForecast forecast={item.moratoriumForecast} compact />
              </>
            ) : (
              <>
                <p>
                  Released weights cannot be recalled, so this artifact cannot anchor a
                  verified pause.
                </p>
                <small>{item.durableMoratoriumBlocker}</small>
              </>
            )}
            <button
              className="secondary"
              type="button"
              disabled={!item.durableMoratoriumAvailable}
              onClick={() => onChoose("durable-moratorium")}
            >
              {item.durableMoratoriumAvailable
                ? "Surrender model and seek moratorium"
                : "Long Pause unavailable"}
            </button>
          </article>
        </div>
      </section>
    </div>
  );
}
