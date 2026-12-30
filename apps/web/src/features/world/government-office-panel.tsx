import type { ReactElement } from "react";

import { formatValuation, type GameView } from "@neolab/sim/public";

import {
  joinProgrammeCommand,
  leaveProgrammeCommand,
} from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";
import { PixelPortrait } from "../portraits/pixel-portrait.tsx";
import { whyNow } from "./why-now.ts";

type Politics = GameView["politics"];
type Programme = Politics["programmes"][number];
type Intervention = Politics["pendingInterventions"][number];

function weeks(count: number): string {
  return `${String(count)} week${count === 1 ? "" : "s"}`;
}

function signed(amount: number): string {
  return `${amount < 0 ? "−" : "+"}${String(Math.round(Math.abs(amount)))}`;
}

export function nextReadingOutcome(
  reading: Politics["nextReading"],
  aiName: string,
): string {
  if (reading.quietWeeks !== undefined) {
    return `nothing, because the last letter still buys ${weeks(reading.quietWeeks)} of quiet`;
  }
  switch (reading.outcome) {
    case "nothing":
      return "nothing";
    case "reporting-request":
      return "a letter";
    case "licensing-action":
      return "a licence hearing";
    case "deployment-restriction":
      return `limits on ${aiName}`;
    case "nationalisation-crisis":
      return "a takeover proceeding";
  }
}

const INTERVENTION_NAMES: Readonly<Record<string, string>> = {
  "reporting-request": "A letter",
  "licensing-action": "A licence hearing",
  "deployment-restriction": "Limits on your AI",
  "nationalisation-crisis": "A takeover proceeding",
};

const RESPONSE_NAMES: Readonly<Record<string, string>> = {
  satisfied: "Answered in full",
  negotiated: "Settled halfway",
  failed: "Not answered",
  refused: "Refused",
};

function RememberedCards({ politics }: { readonly politics: Politics }): ReactElement {
  const { office } = politics;
  const { promise, openQuestion } = office;
  return (
    <div className="office-memory">
      <article className={office.favourOwed ? "good" : "empty"}>
        <h3>Favour</h3>
        <p>
          {office.favourOwed
            ? "She owes you one. It opens an extra button in some letters."
            : "Nobody owes anybody anything."}
        </p>
      </article>
      <article
        className={
          promise === undefined
            ? "empty"
            : promise.share?.failing === true
              ? "failing"
              : "running"
        }
      >
        <h3>Promise</h3>
        {promise === undefined ? (
          <p>No promise running.</p>
        ) : (
          <>
            <p>You promised {promise.text}.</p>
            <div
              className="office-promise-bar"
              role="progressbar"
              aria-label={`${weeks(promise.weeksLeft)} left on the promise`}
              aria-valuemin={0}
              aria-valuemax={promise.weeksTotal}
              aria-valuenow={promise.weeksTotal - promise.weeksLeft}
            >
              <i
                style={{
                  width: `${String(
                    Math.round(
                      (100 * (promise.weeksTotal - promise.weeksLeft)) /
                        promise.weeksTotal,
                    ),
                  )}%`,
                }}
              />
            </div>
            <small>{weeks(promise.weeksLeft)} left</small>
            {promise.share === undefined ? null : (
              <small className="office-promise-check">
                Safety gets {promise.share.currentPercent}%, you promised{" "}
                {promise.share.promisedPercent}%.
                {promise.share.weeksBelow > 0 || promise.share.failing
                  ? ` Below for ${weeks(promise.share.weeksBelow)} so far. She forgives ${String(promise.share.weeksForgiven)}.`
                  : ""}
              </small>
            )}
          </>
        )}
        {office.promisesKept + office.promisesBroken === 0 ? null : (
          <small>
            {office.promisesKept} kept, {office.promisesBroken} broken so far
          </small>
        )}
      </article>
      <article className={openQuestion === undefined ? "empty" : "failing"}>
        <h3>Question</h3>
        {openQuestion === undefined ? (
          <p>No open questions.</p>
        ) : (
          <>
            <p>She would still like to know {openQuestion.about}.</p>
            <small>Pressure +{openQuestion.pressure} until you answer.</small>
          </>
        )}
      </article>
    </div>
  );
}

function NextReading({
  politics,
  aiName,
}: {
  readonly politics: Politics;
  readonly aiName: string;
}): ReactElement {
  const pressure = Math.round(politics.interventionPressure);
  const readingReason = whyNow(politics.nextReading.trigger, aiName);
  return (
    <section className="office-reading" aria-labelledby="office-reading-title">
      <header>
        <h3 id="office-reading-title">What happens next</h3>
        <MechanicHelp label="Government pressure">
          Attention and risk raise pressure. Trust, and how much the government needs you,
          lower it. She reads the file every 13 weeks and acts on what it says that day.
        </MechanicHelp>
      </header>
      {politics.nextReading.running ? (
        <p>
          If she read the file today:{" "}
          <strong>{nextReadingOutcome(politics.nextReading, aiName)}</strong>.{" "}
          {readingReason === undefined ? "" : `${readingReason} `}Next reading in{" "}
          {weeks(politics.nextQuarterInWeeks)}.
        </p>
      ) : (
        <p>Nobody reads your file until she has a desk to read it at.</p>
      )}
      <div
        className="office-pressure"
        data-band={politics.pressureBand}
        role="img"
        aria-label={`Government pressure ${String(pressure)} out of 100. ${politics.pressureMarks
          .map((mark) => `${mark.label} from ${String(mark.floor)}`)
          .join(", ")}.`}
      >
        <div className="office-pressure-track">
          <i style={{ width: `${String(pressure)}%` }} />
          {politics.pressureMarks.map((mark) => (
            <b key={mark.band} style={{ left: `${String(mark.floor)}%` }} />
          ))}
        </div>
        <ol>
          {politics.pressureMarks.map((mark) => (
            <li
              key={mark.band}
              className={politics.interventionPressure >= mark.floor ? "reached" : ""}
              style={{ left: `${String(mark.floor)}%` }}
            >
              <span>{mark.label}</span>
              <small>{mark.floor}</small>
            </li>
          ))}
        </ol>
      </div>
      <p className="office-readout">
        <span>
          Pressure <strong>{pressure}</strong>
        </span>
        <span>
          Trust <strong>{Math.round(politics.governmentTrust)}</strong>, settles at{" "}
          {Math.round(politics.governmentTrustFloor)}
        </span>
        <span>
          Attention <strong>{Math.round(politics.governmentAttention)}</strong>
        </span>
        <span>
          Dependence <strong>{Math.round(politics.strategicDependence)}</strong>
        </span>
      </p>
      {politics.pressureTerms.length === 0 ? null : (
        <details className="office-terms">
          <summary>What is pushing it</summary>
          <dl>
            {politics.pressureTerms.map((term) => (
              <div key={term.label} className={term.amount < 0 ? "lowers" : "raises"}>
                <dt>{term.label}</dt>
                <dd>{signed(term.amount)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {politics.record.total === 0 ? null : (
        <details className="office-terms office-record">
          <summary>
            What she remembers: trust settles {politics.record.total} lower
          </summary>
          <dl>
            {politics.record.items.map((item) => (
              <div key={item.id} className="raises">
                <dt>{item.label}</dt>
                <dd>{signed(-item.points)}</dd>
              </div>
            ))}
          </dl>
          <p>Each one fades over three years.</p>
        </details>
      )}
    </section>
  );
}

function ProgrammeCard({
  programme,
  runtime,
  view,
}: {
  readonly programme: Programme;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement {
  return (
    <article
      className={`programme-card ${programme.active ? "active" : programme.canJoin ? "available" : "locked"}`}
    >
      <header>
        <strong>{programme.displayName}</strong>
        <span>
          {programme.active ? "ENROLLED" : programme.canJoin ? "AVAILABLE" : "LOCKED"}
        </span>
      </header>
      <p>{programme.summary}</p>
      <small className="programme-benefit">
        <strong>Benefits:</strong>{" "}
        {programme.quarterlyCashMillions > 0
          ? `${formatValuation(programme.quarterlyCashMillions)} per full quarter at today's prices · `
          : ""}
        {programme.benefitLabel}
      </small>
      <small className="programme-cost">
        <strong>Trade-offs:</strong> {programme.costLabel}
      </small>
      <small className="programme-endgame">
        <strong>Endgame:</strong> {programme.endgameLabel}
      </small>
      {programme.active ? (
        <>
          {programme.championRefusalAvailable ? (
            <small className="programme-privilege">
              Standing available: you may refuse the state once.
            </small>
          ) : null}
          {programme.exitProgrammeCount > 1 ? (
            <small className="programme-cascade">
              Leaving this rung also exits every programme above it.
            </small>
          ) : null}
          <button
            type="button"
            className="secondary"
            onClick={() => runtime.dispatch(leaveProgrammeCommand(view, programme.id))}
          >
            {programme.exitProgrammeCount > 1
              ? `Leave ${programme.exitProgrammeCount} programmes · trust −${programme.exitTrustCost}`
              : `Leave · trust −${programme.exitTrustCost}`}
            {programme.exitDependenceCost > 0
              ? ` · dependence −${programme.exitDependenceCost}`
              : ""}
          </button>
        </>
      ) : programme.canJoin ? (
        <button
          type="button"
          className="primary"
          onClick={() => runtime.dispatch(joinProgrammeCommand(view, programme.id))}
        >
          Accept terms &amp; join
        </button>
      ) : (
        <small className="programme-blockers">{programme.blockers.join(" · ")}</small>
      )}
    </article>
  );
}

function PendingLetter({
  intervention,
  view,
  onOpenDecision,
}: {
  readonly intervention: Intervention;
  readonly view: GameView;
  readonly onOpenDecision: (instanceId: string) => void;
}): ReactElement {
  const decision = view.eventQueue.items.find(
    (item) => item.tokens["INTERVENTION_ID"] === intervention.interventionId,
  );
  return (
    <article className="intervention-card intervention-pending-event">
      <div>
        <strong>{INTERVENTION_NAMES[intervention.kind] ?? "A letter"}</strong>
        <span>
          {intervention.decisionState === "scheduled"
            ? "ARRIVES NEXT WEEK"
            : intervention.decisionState === "open"
              ? "WAITING FOR YOU"
              : "ANSWER SENT"}
        </span>
      </div>
      <p>
        {intervention.decisionState === "answered"
          ? "Your answer takes effect next week."
          : [
              `Opened at pressure ${intervention.pressureAtTrigger.toFixed(0)}.`,
              whyNow(intervention.trigger, view.identity.aiName),
            ]
              .filter(Boolean)
              .join(" ")}
      </p>
      {decision === undefined ? null : (
        <button
          className="secondary"
          type="button"
          onClick={() => onOpenDecision(decision.instanceId)}
        >
          Open government decision
        </button>
      )}
    </article>
  );
}

/** The government: one civil servant, what she remembers and what she does next. */
export function GovernmentOfficePanel({
  view,
  runtime,
  onOpenDecision,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
  readonly onOpenDecision: (instanceId: string) => void;
}): ReactElement {
  const { politics } = view;
  const { office } = politics;
  const visit = view.eventQueue.items.find(
    (item) => item.official !== undefined && item.tokens["INTERVENTION_ID"] === undefined,
  );
  const pending = politics.pendingInterventions.filter(
    (intervention) => intervention.status === "pending-event",
  );
  const past = politics.pendingInterventions
    .filter((intervention) => intervention.status !== "pending-event")
    .toReversed();
  const joined = politics.programmes.filter((programme) => programme.active);
  const [next, ...later] = politics.programmes.filter((programme) => !programme.active);
  return (
    <section
      className={`console-panel regulation-board office-panel regulation-${politics.pressureBand}`}
      aria-labelledby="regulation-title"
    >
      <header className="office-who">
        <PixelPortrait
          className="researcher-pixel-portrait"
          subjectId={office.portraitId}
          name={office.officialName}
          altText={office.portraitAltText}
        />
        <div>
          <p className="eyebrow">
            THE GOVERNMENT //{" "}
            {office.open ? office.officeName.toUpperCase() : "NO DESK YET"}
          </p>
          <h2 id="regulation-title">{office.officialName}</h2>
          <blockquote>{office.note}</blockquote>
        </div>
        {visit === undefined ? null : (
          <button
            type="button"
            className="primary"
            onClick={() => onOpenDecision(visit.instanceId)}
          >
            Read her letter
          </button>
        )}
      </header>
      {pending.length === 0 ? null : (
        <div className="intervention-list">
          {pending.map((intervention) => (
            <PendingLetter
              key={intervention.interventionId}
              intervention={intervention}
              view={view}
              onOpenDecision={onOpenDecision}
            />
          ))}
        </div>
      )}
      <RememberedCards politics={politics} />
      <NextReading politics={politics} aiName={view.identity.aiName} />
      <section className="office-programmes" aria-labelledby="office-programmes-title">
        <h3 id="office-programmes-title">Working together</h3>
        <small className="programme-stack-note">
          Programme terms stack. Payments track current accelerator prices and cover only
          the weeks of the quarter you were enrolled.
        </small>
        <div className="programme-grid">
          {[...joined, ...(next === undefined ? [] : [next])].map((programme) => (
            <ProgrammeCard
              key={programme.id}
              programme={programme}
              runtime={runtime}
              view={view}
            />
          ))}
        </div>
        {later.length === 0 ? null : (
          <p>
            After that: {later.map((programme) => programme.displayName).join(", then ")}.
          </p>
        )}
      </section>
      {past.length === 0 ? null : (
        <details className="office-terms">
          <summary>
            {past.length === 1 ? "One old letter" : `${String(past.length)} old letters`}{" "}
            on file
          </summary>
          <dl>
            {past.map((intervention) => (
              <div key={intervention.interventionId}>
                <dt>{INTERVENTION_NAMES[intervention.kind] ?? "A letter"}</dt>
                <dd>{RESPONSE_NAMES[intervention.response ?? "failed"]}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}
