import type { ReactElement } from "react";

import {
  formatValuation,
  type GameView,
  type ProsperityProgrammeView,
} from "@neolab/sim/public";

import { startPublicWorksCommand } from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";

function weeks(count: number): string {
  return `${String(count)} week${count === 1 ? "" : "s"}`;
}

function Programme({
  programme,
  onPay,
}: {
  readonly programme: ProsperityProgrammeView;
  readonly onPay: () => void;
}): ReactElement {
  const { steps, blocker } = programme.publicWorks;
  const current = steps.find(
    (step) => step.status === "running" || step.status === "next",
  );
  const done = steps.filter((step) => step.status === "done");
  return (
    <article>
      <header>
        <h3>{programme.displayName}</h3>
        <strong>{Math.round(programme.readiness)} / 100</strong>
      </header>
      <div
        className="prosperity-readiness-track"
        role="meter"
        aria-label={`${programme.displayName} readiness`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={programme.readiness}
      >
        <span style={{ width: `${String(programme.readiness)}%` }} />
        <i style={{ left: "45%" }} aria-hidden="true" />
        <i style={{ left: "60%" }} aria-hidden="true" />
      </div>
      {done.length === 0 ? null : (
        <small>Finished: {done.map((step) => step.name).join(", ")}</small>
      )}
      {current === undefined ? (
        <p>All three steps are finished. The rest is up to your AGI.</p>
      ) : (
        <>
          <h4>{current.name}</h4>
          <p>{current.line}</p>
          {current.status === "running" ? (
            <p className="public-programme-running">
              Finished in {weeks(current.weeksLeft ?? 0)}, for +{current.readiness}{" "}
              readiness.
            </p>
          ) : (
            <>
              <button
                type="button"
                className="secondary"
                disabled={blocker !== undefined}
                onClick={onPay}
              >
                Pay {formatValuation(current.costMillions)} · +{current.readiness}{" "}
                readiness
              </button>
              {current.readinessWasted === undefined || blocker !== undefined ? null : (
                <small>
                  It would add {current.readiness + current.readinessWasted}, but no
                  programme goes above 100.
                </small>
              )}
              {blocker === undefined ? null : <small>{blocker}.</small>}
            </>
          )}
        </>
      )}
    </article>
  );
}

/** What a rich lab can do for everybody else, once it can afford to. */
export function PublicProgrammesPanel({
  view,
  runtime,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
}): ReactElement | null {
  const { prosperity } = view;
  if (!prosperity.publicWorksOpen) return null;
  return (
    <section
      className="console-panel public-programmes"
      aria-labelledby="public-programmes-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">PUBLIC PROGRAMMES</p>
          <h2 id="public-programmes-title">Spend it on everybody else</h2>
        </div>
        <MechanicHelp label="Readiness">
          Readiness counts when you deploy an AGI. Some ways to deploy one need 45 or 60,
          and more of it makes a lasting benefit likelier.
        </MechanicHelp>
      </header>
      <p>
        An AGI does the most good in a world that is ready to use it. Each step takes{" "}
        {weeks(prosperity.publicWorksWeeks)}. None of this makes your AGI come sooner, or
        makes it safer.
      </p>
      <div className="public-programme-grid">
        {prosperity.programmes.map((programme) => (
          <Programme
            key={programme.id}
            programme={programme}
            onPay={() => runtime.dispatch(startPublicWorksCommand(view, programme.id))}
          />
        ))}
      </div>
    </section>
  );
}
