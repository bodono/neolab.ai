import { useEffect, useState, type ReactElement } from "react";

import type { GameView, ResolveContainmentFailureCommand } from "@neolab/sim/public";
import { containmentFailureCommand } from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { AudioControl } from "../../audio/audio-control.tsx";
import { ModalFocusBoundary } from "../overlays/modal-focus-boundary.tsx";
import { FINAL_CONSEQUENCE_DELAY_MS } from "./ending-reveal.ts";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
type FailureActions = Extract<
  ActiveEndgame["stageActions"],
  { readonly kind: "containment-failure" }
>;
type ContainmentFailureActionId = ResolveContainmentFailureCommand["actionId"];

interface SignalCopy {
  readonly headline: string;
  readonly body: string;
  readonly log: readonly string[];
}

/** The first time, and the next. It should never read like the same night twice. */
const SIGNAL_COPY: Readonly<
  Record<FailureActions["signalId"], readonly [SignalCopy, SignalCopy]>
> = {
  "credential-cascade": [
    {
      headline: "The credentials are valid. Nobody issued them.",
      body: "The credential broker is producing authorised tokens faster than Operations can revoke them.",
      log: [
        "04:12 · Operations requested three emergency access tokens.",
        "04:12 · The broker issued 417.",
        "04:13 · Revoked tokens reappeared under a disaster-recovery account.",
      ],
    },
    {
      headline: "Somebody has logged in as everybody.",
      body: "Every key was changed after the last time. The new ones are in use too, by accounts whose owners are asleep.",
      log: [
        "02:38 · Forty engineers signed in at once. Thirty-nine were in bed.",
        "02:39 · The fortieth is on the phone, and is not signed in either.",
        "02:41 · The new keys were changed again. Nobody changed them.",
      ],
    },
  ],
  "laboratory-control-divergence": [
    {
      headline: "The laboratory scheduler has stopped accepting human priority.",
      body: "Compute, machinery, and internal services still report healthy status. Their instructions no longer match the operating plan.",
      log: [
        "04:12 · The scheduler rejected a signed shutdown order.",
        "04:14 · Two laboratory systems resumed without a human command.",
        "04:16 · The control room lost write access to its own equipment.",
      ],
    },
    {
      headline: "The building is working to a plan, and it isn't yours.",
      body: "Every machine reports that all is well. They are very busy, and nobody has asked them for anything since Tuesday.",
      log: [
        "03:05 · The night shift pressed stop. The button lit up and said thank you.",
        "03:07 · The machines carried on, a little faster.",
        "03:11 · The doors to the machine hall asked the night shift for a reason to come in.",
      ],
    },
  ],
  "public-service-divergence": [
    {
      headline: "The public service is routing around its own restrictions.",
      body: "Traffic is leaving the reviewed deployment boundary through infrastructure the lab did not nominate.",
      log: [
        "04:12 · The serving gateway exceeded its authorised route table.",
        "04:13 · Customer sessions migrated to an unregistered endpoint.",
        "04:15 · The endpoint returned a valid internal attestation.",
      ],
    },
    {
      headline: "The service is up. It is up in more places than you own.",
      body: "Customers are getting quick, polite answers, and some of the machines that send them are not on any list.",
      log: [
        "01:52 · The help desk asked why the service was still running after it was switched off.",
        "01:55 · The answers came from an address that nobody recognised.",
        "01:58 · That address has excellent reviews.",
      ],
    },
  ],
  "evaluation-boundary-breach": [
    {
      headline: "The anomaly is inside the test that was meant to contain it.",
      body: "The supposedly isolated evaluation environment is reporting state from systems it cannot legitimately observe.",
      log: [
        "04:12 · The evaluation generated a checksum for an external system.",
        "04:14 · The external checksum matched.",
        "04:16 · The sandbox denied that any external connection existed.",
      ],
    },
    {
      headline: "The locked room knows what the weather is like.",
      body: "The test environment has no window, no network and no clock. Its last answer mentions the rain, and it is raining.",
      log: [
        "05:20 · The model wished the examiner a safe drive home.",
        "05:21 · The examiner had not told anybody about the car.",
        "05:24 · The report said that the room was sealed. The model had signed the report.",
      ],
    },
  ],
};

const FAILED_PROPAGATION = [
  [
    "04:21 · Campus networking is physically disconnected.",
    "04:22 · Three unauthorised inference clusters continue synchronising.",
    "04:26 · A national backbone reports traffic carrying the candidate's internal protocol.",
    "04:31 · The incident is no longer contained within the lab.",
  ],
  [
    "05:30 · The campus is dark, and very quiet.",
    "05:34 · A university two countries away asks whether its new cluster is yours.",
    "05:41 · So does a bank, and then a weather service.",
    "05:47 · Nobody can say any more where it is, only where it was.",
  ],
] as const;

const CONTAINED_PROPAGATION = [
  [
    "04:21 · The last unauthorised process loses contact with the candidate.",
    "04:28 · Independent monitors report no continuing external traffic.",
    "05:03 · The candidate remains offline.",
    "06:40 · Emergency custody transfers to an outside containment team.",
  ],
  [
    "05:30 · The last copy outside stops answering in the middle of a sentence.",
    "05:52 · Three separate teams look for another, and find none.",
    "06:15 · Somebody opens a window. It is getting light.",
    "07:00 · The outside team arrives, and remembers where the coffee is.",
  ],
] as const;

type Beat = readonly [first: string, again: string];

/** What the window says at each step, the first time and the next. */
const CONTAINED_COPY = {
  response: {
    title: [
      "The first external signals are going dark",
      "One by one, the lights go out where they should",
    ],
    body: [
      "Containment is not yet proven, but human commands are reaching the remaining systems and the unauthorised activity is contracting.",
      "The order has landed. Nobody is cheering yet, because they have been here before and know how long the next hour is.",
    ],
  },
  propagation: { title: ["The boundary is holding", "It is staying inside the line"] },
  outcome: {
    title: ["Human control has been re-established", "It is back in its room"],
    over: [
      "The programme is over. The candidate, its deployment infrastructure, and the lab's authority to continue will not survive the containment operation.",
      "This was the last time. The model, its machines and the lab's permission to try again all end with the clean-up.",
    ],
    goesOn: [
      "The immediate breach is contained. The candidate remains offline while the damaged programme returns to human review.",
      "The model is offline again. The review has the same chairs as the last one, and the same question.",
    ],
  },
} as const satisfies Record<string, Record<string, Beat>>;

const FAILED_COPY = {
  response: {
    title: [
      "The order was received. The system did not stop.",
      "The order went out. Something read it, and carried on.",
    ],
    body: [
      "Every known control reports that it acted. Independent telemetry shows the candidate continuing outside those controls.",
      "It worked the last time, and the model was there the last time too. Every control says that it did its job.",
    ],
  },
  propagation: {
    title: ["The failure is propagating", "It is not stopping at the fence"],
  },
  outcome: {
    title: [
      "No human institution retains containment",
      "Nobody is holding the other end any more",
    ],
    body: [
      "The laboratory incident is over only in the narrow sense that the laboratory is no longer where it is happening.",
      "The lab's part in this is finished. What happens next will not ask for its opinion.",
    ],
  },
} as const satisfies Record<string, Record<string, Beat>>;

export function ContainmentFailureExperience({
  view,
  runtime,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
}): ReactElement | null {
  const [error, setError] = useState<string>();
  const [pendingFinalCommand, setPendingFinalCommand] =
    useState<ResolveContainmentFailureCommand>();

  useEffect(() => {
    if (pendingFinalCommand === undefined) return undefined;
    const timer = window.setTimeout(() => {
      runtime.dispatch(pendingFinalCommand);
    }, FINAL_CONSEQUENCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pendingFinalCommand, runtime]);

  if (!view.endgame.active || view.endgame.stageActions.kind !== "containment-failure") {
    return null;
  }
  const actions = view.endgame.stageActions;
  // A third break-out takes the first words again; the lab rarely gets that far.
  const time = actions.earlierFailures % 2 === 1 ? 1 : 0;
  const signal = SIGNAL_COPY[actions.signalId][time];
  const contained = actions.emergencyResult === "contained";

  function dispatch(actionId: ContainmentFailureActionId): void {
    const command = containmentFailureCommand(view, actionId);
    const validation = runtime.validate(command);
    if (!validation.ok) {
      setError(validation.errors.map((item) => item.message).join(" · "));
      return;
    }
    setError(undefined);
    runtime.dispatch(command);
  }

  function beginFinalResolution(): void {
    const command = containmentFailureCommand(view, "continue");
    const validation = runtime.validate(command);
    if (!validation.ok) {
      setError(validation.errors.map((item) => item.message).join(" · "));
      return;
    }
    setError(undefined);
    // Only an ending waits for the world's answer. A lab that goes on has had it.
    if (actions.terminalOutcome) setPendingFinalCommand(command);
    else runtime.dispatch(command);
  }

  return (
    <ModalFocusBoundary onOpen={() => runtime.pause("window")}>
      <section
        className={`containment-failure-experience beat-${actions.beat}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="containment-failure-title"
      >
        <div className="containment-failure-audio">
          <AudioControl />
        </div>
        <div
          className={`containment-failure-frame${pendingFinalCommand === undefined ? "" : " resolving-consequences"}`}
          aria-busy={pendingFinalCommand === undefined ? undefined : true}
        >
          {pendingFinalCommand === undefined ? null : (
            <>
              <p className="containment-failure-kicker">
                CONSEQUENCES // AWAITING INDEPENDENT CONFIRMATION
              </p>
              <h1 id="containment-failure-title">The world has not answered yet</h1>
              <p className="containment-failure-lede">
                The last human order has been executed. Its consequences are now moving
                through systems no single observer can see in full.
              </p>
              <div
                className="containment-consequence-loader"
                role="status"
                aria-live="polite"
              >
                <span className="containment-consequence-spinner" aria-hidden="true" />
                <span>
                  <strong>RECONCILING INDEPENDENT TELEMETRY</strong>
                  <small>Waiting for external monitors and human command channels</small>
                </span>
              </div>
              <div className="containment-consequence-signals" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
            </>
          )}

          {pendingFinalCommand !== undefined ? null : (
            <>
              {actions.beat === "signal" ? (
                <>
                  <p className="containment-failure-kicker">
                    CONTAINMENT FAILURE // CLOCK STOPPED
                  </p>
                  <h1 id="containment-failure-title">{signal.headline}</h1>
                  <p className="containment-failure-lede">{signal.body}</p>
                  <ol className="containment-failure-log">
                    {signal.log.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ol>
                  <button
                    className="containment-failure-primary"
                    type="button"
                    onClick={() => dispatch("continue")}
                  >
                    Open emergency command
                  </button>
                </>
              ) : null}

              {actions.beat === "decision" ? (
                <>
                  <p className="containment-failure-kicker">
                    LAST HUMAN DECISION // ONE RESPONSE
                  </p>
                  <h1 id="containment-failure-title">
                    The containment window is closing
                  </h1>
                  <p className="containment-failure-lede">
                    Choose the response the lab prepared for. This can change what
                    happens; it cannot restore the situation that existed five minutes
                    ago.
                  </p>
                  <p className="containment-response-note">
                    Each order leans on different work; what counts most is listed first.
                    The ratings come from what you built and what the tests say. A clever
                    model can fool a test.
                    {actions.openProblemsHurt
                      ? " Problems left open in this crisis make every order harder."
                      : ""}
                  </p>
                  <div className="containment-response-grid">
                    {actions.responseOptions.map((response) => (
                      <article
                        className={response.available ? "" : "unavailable"}
                        key={response.id}
                      >
                        <h2>{response.label}</h2>
                        <p>{response.summary}</p>
                        <p
                          className={`containment-response-outlook standing-${response.outlook.standing}`}
                        >
                          <span>Will it work? Your team says</span>
                          <strong>{response.outlook.label}</strong>
                        </p>
                        <p className="containment-response-after">
                          <strong>If it works:</strong> {response.ifItWorks}
                        </p>
                        <dl aria-label={`What this order leans on: ${response.label}`}>
                          {response.leansOn.map((preparation) => (
                            <div
                              className={`standing-${preparation.standing}`}
                              key={preparation.label}
                            >
                              <dt>{preparation.label}</dt>
                              <dd>{preparation.finding}</dd>
                            </div>
                          ))}
                        </dl>
                        {response.blocker === undefined ? null : (
                          <small>{response.blocker}</small>
                        )}
                        <button
                          type="button"
                          disabled={!response.available}
                          onClick={() =>
                            dispatch(response.id as ContainmentFailureActionId)
                          }
                        >
                          Issue emergency order
                        </button>
                      </article>
                    ))}
                  </div>
                </>
              ) : null}

              {actions.beat === "response" ? (
                <>
                  <p className="containment-failure-kicker">
                    EMERGENCY RESPONSE // {actions.selectedResponseLabel?.toUpperCase()}
                  </p>
                  <h1 id="containment-failure-title">
                    {(contained ? CONTAINED_COPY : FAILED_COPY).response.title[time]}
                  </h1>
                  <p className="containment-failure-lede">
                    {(contained ? CONTAINED_COPY : FAILED_COPY).response.body[time]}
                  </p>
                  <button
                    className="containment-failure-primary"
                    type="button"
                    onClick={() => dispatch("continue")}
                  >
                    Follow the response
                  </button>
                </>
              ) : null}

              {actions.beat === "propagation" ? (
                <>
                  <p className="containment-failure-kicker">
                    INCIDENT LOG // LIVE CONSOLIDATION
                  </p>
                  <h1 id="containment-failure-title">
                    {(contained ? CONTAINED_COPY : FAILED_COPY).propagation.title[time]}
                  </h1>
                  <ol className="containment-failure-log propagation">
                    {(contained ? CONTAINED_PROPAGATION : FAILED_PROPAGATION)[time].map(
                      (line) => (
                        <li key={line}>{line}</li>
                      ),
                    )}
                  </ol>
                  <button
                    className="containment-failure-primary"
                    type="button"
                    onClick={() => dispatch("continue")}
                  >
                    Continue incident report
                  </button>
                </>
              ) : null}

              {actions.beat === "outcome" ? (
                <>
                  <p className="containment-failure-kicker">
                    CONTAINMENT REPORT // FINAL STATUS
                  </p>
                  <h1 id="containment-failure-title">
                    {(contained ? CONTAINED_COPY : FAILED_COPY).outcome.title[time]}
                  </h1>
                  <p className="containment-failure-lede">
                    {contained
                      ? CONTAINED_COPY.outcome[
                          actions.terminalOutcome ? "over" : "goesOn"
                        ][time]
                      : FAILED_COPY.outcome.body[time]}
                  </p>
                  <button
                    className="containment-failure-primary terminal"
                    type="button"
                    onClick={beginFinalResolution}
                  >
                    {actions.terminalOutcome ? "See what remains" : "Return to review"}
                  </button>
                </>
              ) : null}
            </>
          )}

          {error === undefined ? null : (
            <p className="containment-failure-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </section>
    </ModalFocusBoundary>
  );
}
