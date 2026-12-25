import type { ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

import { ownUpToSecretCommand } from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";

type Pact = NonNullable<GameView["pact"]>;
type Secrets = GameView["secrets"];

function weeks(count: number): string {
  return `${String(count)} week${count === 1 ? "" : "s"}`;
}

function signed(amount: number): string {
  return `${amount < 0 ? "−" : "+"}${String(Math.abs(amount))}`;
}

function listed(names: readonly string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

const ROUTES: Readonly<Record<Secrets["route"], string>> = {
  inside: "You think they would come to you first.",
  either: "You can't tell whether they would come to you first.",
  outside: "You think they would go straight to a newspaper.",
};

const RULES: Readonly<Record<Secrets["rule"], string | undefined>> = {
  protected: "There is a safe way to speak up here, so more people use it.",
  silenced: "People here have been told to keep quiet, so fewer speak up at all.",
  none: undefined,
};

function PactSection({ pact }: { readonly pact: Pact }): ReactElement {
  const done = pact.weeksTotal - pact.weeksLeft;
  return (
    <section
      className={`pact-status ${pact.player === "pretending" ? "failing" : "running"}`}
      aria-labelledby="pact-title"
    >
      <h3 id="pact-title">The pact</h3>
      <p>
        {pact.player === "keeping"
          ? "Every lab said it would slow down. You did."
          : "Every lab said it would slow down. You said it too, and carried on."}{" "}
        Rivals that keep their word research {pact.slowdownPercent}% slower.
      </p>
      <div
        className="office-promise-bar"
        role="progressbar"
        aria-label={`${weeks(pact.weeksLeft)} left in the pact`}
        aria-valuemin={0}
        aria-valuemax={pact.weeksTotal}
        aria-valuenow={done}
      >
        <i style={{ width: `${String(Math.round((100 * done) / pact.weeksTotal))}%` }} />
      </div>
      <small>
        {weeks(pact.weeksLeft)} left. It ends early if any lab has a candidate. Signed by{" "}
        {listed(["you", ...pact.signatories])}. The paper doesn't say who means it.
      </small>
    </section>
  );
}

function SecretsSection({
  view,
  runtime,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
}): ReactElement {
  const { secrets } = view;
  const rule = RULES[secrets.rule];
  return (
    <section className="lab-secrets" aria-labelledby="lab-secrets-title">
      <header>
        <h3 id="lab-secrets-title">What the lab isn't saying</h3>
        <MechanicHelp label="Secrets">
          Somebody always knows. The more you hide, the sooner they speak up. It costs far
          less if they come to you first.
        </MechanicHelp>
      </header>
      {secrets.items.length === 0 ? (
        <p>Nothing. It's a good feeling, and rare in this industry.</p>
      ) : (
        <>
          <p>
            Chance that somebody speaks up within a year: about{" "}
            <strong>{secrets.yearlyChancePercent}%</strong>. {ROUTES[secrets.route]}
            {rule === undefined ? "" : ` ${rule}`}
          </p>
          <ul>
            {secrets.items.map((secret) => (
              <li key={secret.id}>
                <div>
                  <p>Nobody outside knows that {secret.text}.</p>
                  <small>
                    {secret.blocker ??
                      (secret.weeksKept === 0
                        ? "Since this week"
                        : `Kept for ${weeks(secret.weeksKept)}`)}
                  </small>
                </div>
                <button
                  type="button"
                  className="secondary"
                  disabled={secret.blocker !== undefined}
                  onClick={() => runtime.dispatch(ownUpToSecretCommand(view, secret.id))}
                >
                  {secret.livePact ? "Own up and leave the pact" : "Own up"} · Aura −
                  {secret.auraCost} · trust {signed(secret.trustChange)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The labs' agreement to slow down, and everything this lab would rather not discuss. */
export function PactAndSecretsPanel({
  view,
  runtime,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
}): ReactElement | null {
  const { pact, secrets } = view;
  if (pact === undefined && secrets.items.length === 0 && secrets.heard === 0) {
    return null;
  }
  return (
    <section
      className="console-panel pact-and-secrets"
      aria-labelledby="pact-and-secrets-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">PROMISES AND SECRETS</p>
          <h2 id="pact-and-secrets-title">Your word</h2>
        </div>
      </header>
      {pact === undefined ? null : <PactSection pact={pact} />}
      <SecretsSection view={view} runtime={runtime} />
    </section>
  );
}
