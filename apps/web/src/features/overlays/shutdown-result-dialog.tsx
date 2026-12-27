import type { ReactElement } from "react";

import type { GameView } from "../../runtime/index.ts";

type FinishedShutdown = NonNullable<
  GameView["models"]["candidateCustody"]["finishedShutdown"]
>;

/** The last scene of a shutdown. Without it the window that gave the order just closed. */
export function ShutdownResultDialog({
  shutdown,
  onContinue,
  onOpenRecovery,
}: {
  readonly shutdown: FinishedShutdown;
  readonly onContinue: () => void;
  readonly onOpenRecovery: () => void;
}): ReactElement {
  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog rival-crisis-stage-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shutdown-result-title"
      >
        <p className="eyebrow">SHUTDOWN // CONFIRMED</p>
        <h2 id="shutdown-result-title">{shutdown.displayName} is off</h2>
        <p>
          {shutdown.resisted
            ? "It didn't want to go. The room is very quiet now, and somebody has put the kettle on."
            : "It went without a fuss. Nobody in the room wanted to be the first to speak, so somebody put the kettle on."}
        </p>
        <p>{shutdown.report}</p>
        <div className="exit-dialog-actions">
          {shutdown.recovering ? (
            <button className="secondary" type="button" onClick={onOpenRecovery}>
              See the recovery
            </button>
          ) : null}
          <button className="primary" type="button" autoFocus onClick={onContinue}>
            Back to work
          </button>
        </div>
      </section>
    </div>
  );
}
