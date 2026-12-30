import { useState, type ReactElement } from "react";

import {
  formatGameWeek,
  formatValuation,
  type CandidateArrivalPresentationQueueItemView,
  type GameView,
} from "@neolab/sim/public";

import {
  CandidateNominationConfirmationContent,
  lineageFindingDetail,
  lineageFindingTitle,
} from "../endgame/candidate-nomination-confirmation.tsx";
import { SAFETY_READING_TEXT, safetyAnswer } from "../endgame/four-answers.tsx";

/** Where the player goes from here. Nominating has its own order to confirm. */
export type CandidateArrivalChoice = "compare" | "test" | "retire" | "later";

type Item = CandidateArrivalPresentationQueueItemView;

function weeksText(weeks: number): string {
  return weeks === 1 ? "1 week" : `${String(weeks)} weeks`;
}

function shutdownText({
  weeks,
  weeksIfResisted,
  keepsAnother,
  laterText,
}: Item["shutdownWait"]): string {
  const wait =
    weeks === weeksIfResisted
      ? weeksText(weeks)
      : `${weeksText(weeks)}, or ${String(weeksIfResisted)} if it resists`;
  return keepsAnother
    ? `No danger from this model. The lab checks for copies for ${wait}, and then you can nominate another.`
    : `No danger from this model, and no launch either. The lab then has to recover for ${wait}.${laterText === undefined ? "" : ` ${laterText}`}`;
}

/** What can be said about any candidate on its first day. One line for each. */
const MIGHT_BE = [
  "It behaves like the thing every lab has been racing to build. So would a very good imitation.",
  "It may be the most important thing your lab ever makes, or the best impression of it.",
  "It meets every requirement. The requirements were written by people who had never met one.",
  "Everybody who has talked to it came out a little quiet. That is not evidence, but it is something.",
  "On paper this is the one. Paper has been wrong before.",
  "The team has started to say 'it' in a different voice. The numbers can't tell them whether they should.",
  "Somebody has written 'is it?' on the whiteboard. Nobody has rubbed it out, or answered it.",
  "Half the team wants to ring their parents. The other half wants to run the tests again.",
  "It is either the end of the search or a very good reason to keep looking.",
  "The champagne is in the fridge, with a note on it that says 'not yet'.",
  "The graph goes up and to the right, and so do the eyebrows.",
  "It answers every question except the one that everybody is asking.",
] as const;

/** For a model that was ready before the lab was allowed to nominate it. */
const WAITED = [
  "The wait is over, and this model still qualifies.",
  "Nominations are open, and this one has been ready for a while.",
  "It has sat in the vault all this time, and has not complained once.",
  "The calendar has stopped you until now. The model never did.",
] as const;

function openingLine(item: Item): string {
  if (item.lineageFinding?.genuine === true) {
    return "An earlier launch proved this line of models real. Whether this one is safe is a separate question, and it has not been answered.";
  }
  const might = MIGHT_BE[item.earlierArrivals % MIGHT_BE.length] ?? MIGHT_BE[0];
  if (!item.justTrained) {
    return `${WAITED[item.earlierArrivals % WAITED.length] ?? WAITED[0]} ${might}`;
  }
  return item.earlierCrises > 0
    ? `Your lab has stood here before. This one has just finished training. ${might}`
    : `It has just finished training. ${might}`;
}

/** What stays open whatever the tests say, then what a test could still answer. */
function unknowns({ lineageFinding, safety }: Item): readonly string[] {
  const unclear = safety.measured.filter(({ reading }) => reading === "uncertain").length;
  return [
    ...(lineageFinding === undefined
      ? ["Whether it is real. Only a launch settles that."]
      : []),
    ...(safety.untested.length > 0
      ? [`Never tested: ${safety.untested.join(", ").toLowerCase()}.`]
      : []),
    ...(unclear > 0
      ? [
          `${unclear === 1 ? "One trait was" : `${String(unclear)} traits were`} tested and ${unclear === 1 ? "is" : "are"} still unclear.`,
        ]
      : []),
    "What it does when it thinks nobody is looking.",
  ];
}

function nextTestText(test: NonNullable<Item["nextTest"]>): string {
  if (test.blocker !== undefined) {
    return `${test.displayName} can't start this week. ${test.blocker}.`;
  }
  const weeks =
    test.quickestWeeks < test.durationWeeks
      ? `${String(test.quickestWeeks)} to ${weeksText(test.durationWeeks)}, depending on the compute you give it`
      : `about ${weeksText(test.durationWeeks)}`;
  const price = [
    ...(test.cashCostMillions > 0 ? [formatValuation(test.cashCostMillions)] : []),
    ...(test.auraCost > 0 ? [`${String(test.auraCost)} Aura`] : []),
  ].join(" and ");
  const wait =
    test.testsRunning === 0
      ? ""
      : ` It waits for ${test.testsRunning === 1 ? "the test that is" : "the tests that are"} still running.`;
  return `${test.displayName}: ${weeks}${price === "" ? "" : `, for ${price}`}.${wait} You learn more, and the rivals keep working.`;
}

/**
 * The player's own model qualifies. One screen says what the lab knows, what it does
 * not know and how the race stands, then asks what to do about it.
 */
export function CandidateArrivalDialog({
  item,
  view,
  nominationBlocker,
  onNominate,
  onChoose,
}: {
  readonly item: Item;
  readonly view: GameView;
  /** Why the lab may not nominate this week. */
  readonly nominationBlocker?: string;
  readonly onNominate: () => void;
  readonly onChoose: (choice: CandidateArrivalChoice) => void;
}): ReactElement {
  const [nominating, setNominating] = useState(false);
  const artifact = view.models.candidateCustody.artifacts.find(
    ({ modelId }) => modelId === item.modelId,
  );
  const option =
    view.endgame.active && view.endgame.stageActions.kind === "candidate-activation"
      ? view.endgame.stageActions.options.find(({ modelId }) => modelId === item.modelId)
      : undefined;
  const training = view.facilities.projects.filter(
    ({ kind, status }) =>
      kind === "training" &&
      (status === "queued" || status === "active" || status === "paused"),
  );

  if (nominating && artifact !== undefined && option !== undefined) {
    return (
      <div className="critical-access-backdrop endgame-command-backdrop command-nominate">
        <section
          className="critical-access-dialog endgame-manual-command"
          role="dialog"
          aria-modal="true"
          aria-labelledby="endgame-command-title"
        >
          <CandidateNominationConfirmationContent
            accessLevel={option.accessLevel}
            artifact={artifact}
            currentTick={view.meta.tick}
            displayName={option.displayName}
            inFlightTraining={training}
            {...(option.measuredFrontierCapability === undefined
              ? {}
              : { measuredFrontierCapability: option.measuredFrontierCapability })}
            trainedAtTick={option.trainedAtTick}
            cancelLabel="Go back"
            onCancel={() => setNominating(false)}
            onConfirm={onNominate}
          />
        </section>
      </div>
    );
  }

  const { genuineChance, lineageFinding, safety } = item;
  const { race } = view;
  const titleId = "candidate-arrival-title";
  const compare = item.othersOffered > 0;
  return (
    <div className="modal-backdrop candidate-arrival-backdrop">
      <section
        className="candidate-arrival-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${titleId}-opening`}
        tabIndex={-1}
        data-modal-initial-focus
      >
        <header>
          <p className="eyebrow">
            YOUR LAB HAS A CANDIDATE // {formatGameWeek(item.createdAtTick)}
          </p>
          <h2 id={titleId}>
            {item.modelDisplayName}{" "}
            {lineageFinding?.genuine === true ? "is the real thing" : "might be the one"}
          </h2>
          <p id={`${titleId}-opening`}>{openingLine(item)}</p>
        </header>

        <div className="arrival-facts">
          <section aria-label="Is it real?">
            <span>Is it real?</span>
            <strong>
              {lineageFinding === undefined
                ? (genuineChance?.label ?? "Unknown")
                : lineageFindingTitle(lineageFinding)}
            </strong>
            <p>
              {lineageFinding === undefined
                ? (genuineChance?.teamReading ?? "Nobody at the lab has a view yet.")
                : lineageFindingDetail(lineageFinding)}
            </p>
          </section>
          <section
            className={`safety-${safety.headline.toLowerCase()}`}
            aria-label="What your tests say"
          >
            <span>What your tests say</span>
            <strong>{safetyAnswer(safety)}</strong>
            {safety.measured.length === 0 ? (
              <p>No safety test has been run on this model, so you would be guessing.</p>
            ) : (
              <ul>
                {safety.measured.map(({ label, reading }) => (
                  <li className={`reading-${reading}`} key={label}>
                    {label} <b>{SAFETY_READING_TEXT[reading]}</b>
                  </li>
                ))}
              </ul>
            )}
            {safety.caught.length === 0 ? null : (
              <p>
                <b>What you have seen it do:</b> {safety.caught.join(" ")}
              </p>
            )}
          </section>
          <section aria-label="What nobody knows">
            <span>What nobody knows</span>
            <ul>
              {unknowns(item).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        </div>

        {race === undefined ? null : (
          <section
            className={`arrival-race race-${race.position ?? "open"}`}
            aria-label="The race"
          >
            <span>The race</span>
            <strong>{race.headline}</strong>
            {race.rivals.length < 2 ? null : (
              <p>
                {race.rivals
                  .map(({ labName, estimateLabel }) => `${labName}: ${estimateLabel}`)
                  .join(" · ")}
              </p>
            )}
          </section>
        )}

        <div className="arrival-choices">
          {compare ? (
            <button type="button" className="primary" onClick={() => onChoose("compare")}>
              <strong>Compare your candidates</strong>
              <small>
                {String(item.othersOffered + 1)} models qualify, and you may nominate one.
              </small>
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={nominationBlocker !== undefined}
              onClick={() => setNominating(true)}
            >
              <strong>Nominate it</strong>
              <small>
                {nominationBlocker ??
                  "Starts the Deployment Crisis. You can still prove it, fix it or withdraw it before any launch."}
              </small>
            </button>
          )}
          {item.nextTest === undefined ? null : (
            <button type="button" className="secondary" onClick={() => onChoose("test")}>
              <strong>Test it first</strong>
              <small>{nextTestText(item.nextTest)}</small>
            </button>
          )}
          {artifact?.legalActions.includes("retire") === true ? (
            <button
              type="button"
              className="secondary"
              onClick={() => onChoose("retire")}
            >
              <strong>Shut it down</strong>
              <small>{shutdownText(item.shutdownWait)}</small>
            </button>
          ) : null}
        </div>

        <footer>
          <small>Every number here is an estimate.</small>
          <button type="button" className="secondary" onClick={() => onChoose("later")}>
            Decide later
          </button>
        </footer>
      </section>
    </div>
  );
}
