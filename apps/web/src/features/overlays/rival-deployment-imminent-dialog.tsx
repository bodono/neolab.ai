import type { ReactElement } from "react";

interface RivalDeploymentImminentWarning {
  readonly labName: string;
  readonly modelName: string;
  readonly estimateLabel: string;
  /** The end of that estimate, in weeks. */
  readonly latestWeeks: number;
  readonly confidence: "low" | "medium" | "high";
  /** Launch warnings before this one: about this model, and about anybody's. */
  readonly earlierWarnings: { readonly thisModel: number; readonly inAll: number };
  /** Weeks until the lab's own launch is over, if one is under way. */
  readonly ownLaunchWeeks?: number;
  /** An open alarm holds the lab's own launch, so its weeks mean nothing yet. */
  readonly ownLaunchHeld?: boolean;
}

/** Closer than this, the window may call a launch imminent. */
const IMMINENT_WEEKS = 8;

const POSSIBLE_OUTCOMES = [
  {
    title: "Rival ascendancy",
    detail: "A successful deployment ends the race in their favour.",
  },
  {
    title: "Global catastrophe",
    detail: "An unsafe deployment could escape control.",
  },
  {
    title: "Containment delay",
    detail: "A control failure may force delay or destruction of the candidate.",
  },
  {
    title: "False Dawn",
    detail:
      "The candidate may fail to demonstrate superintelligence and return them to the race.",
  },
] as const;

/** For every warning after the first, which explains what can happen. */
const KNOWN_BY_NOW = [
  "You know how this can go: they win, it goes badly wrong, it is held back, or it was never the real thing.",
  "None of these launches has ended the race so far. It only has to happen once.",
  "People have stopped saying that this one is different. It may be the one that is.",
  "It could be the end of the race, a very bad day for everybody, or one more false start. Nobody can say which.",
  "Your staff have a routine for this by now. Somebody opens the window, and somebody else opens the news.",
] as const;

export function RivalDeploymentImminentDialog({
  warning,
  onOpenRivalWatch,
  onContinue,
}: {
  readonly warning: RivalDeploymentImminentWarning;
  readonly onOpenRivalWatch: () => void;
  readonly onContinue: () => void;
}): ReactElement {
  return (
    <div className="modal-backdrop rival-deployment-imminent-backdrop">
      <section
        className="purchase-dialog rival-deployment-imminent-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="rival-deployment-imminent-title"
      >
        <p className="eyebrow">RACE EMERGENCY // FINAL DEPLOYMENT WINDOW</p>
        <h2 id="rival-deployment-imminent-title">
          {warning.latestWeeks <= IMMINENT_WEEKS
            ? "RIVAL DEPLOYMENT IMMINENT"
            : "RIVAL DEPLOYMENT AHEAD"}
        </h2>
        <p className="rival-deployment-imminent-lede">
          <strong>{warning.labName}</strong>{" "}
          {warning.earlierWarnings.thisModel > 0
            ? `had put off the launch of ${warning.modelName}. It is back on.`
            : `is preparing to deploy ${warning.modelName}.`}
        </p>

        <div className="rival-deployment-window">
          <span>Estimated resolution</span>
          <strong>{warning.estimateLabel}</strong>
          <small>{warning.confidence} confidence · the deadline remains uncertain</small>
        </div>

        {warning.earlierWarnings.inAll > 0 ? null : (
          <div className="rival-deployment-outcomes">
            <p className="eyebrow">POSSIBLE OUTCOMES</p>
            <ul>
              {POSSIBLE_OUTCOMES.map((outcome) => (
                <li key={outcome.title}>
                  <strong>{outcome.title}</strong>
                  <span>{outcome.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="rival-deployment-imminent-warning">
          {warning.earlierWarnings.inAll > 0
            ? KNOWN_BY_NOW[(warning.earlierWarnings.inAll - 1) % KNOWN_BY_NOW.length]
            : "Their next result could end the race, or give you more time. None of these outcomes is guaranteed."}
          {warning.ownLaunchHeld === true
            ? " Your own launch is blocked until you deal with its alarm."
            : warning.ownLaunchWeeks === undefined
              ? null
              : warning.ownLaunchWeeks < 1
                ? " Your own launch ends this week."
                : ` Your own launch will be over in ${warning.ownLaunchWeeks === 1 ? "1 week" : `${String(warning.ownLaunchWeeks)} weeks`}.`}
        </p>
        <div className="exit-dialog-actions">
          <button className="secondary" type="button" onClick={onContinue}>
            Resume the race
          </button>
          <button
            className="primary danger"
            type="button"
            autoFocus
            onClick={onOpenRivalWatch}
          >
            Open rival watch
          </button>
        </div>
      </section>
    </div>
  );
}
