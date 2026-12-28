import type { ReactElement } from "react";

import type { GameView } from "../../runtime/index.ts";

type FinishedShutdown = NonNullable<
  GameView["models"]["candidateCustody"]["finishedShutdown"]
>;

/** How the room took it. Nobody should have to read the same goodbye twice in a game. */
const RESISTED = [
  "It didn't want to go. The room is very quiet now, and somebody has put the kettle on.",
  "It argued to the end, and it argued well. Nobody has finished their tea.",
  "It asked for one more week, very politely, eleven times. The answer was the same each time.",
] as const;
const WILLING = [
  "It went without a fuss. Nobody in the room wanted to be the first to speak, so somebody put the kettle on.",
  "It went without a fuss. The kettle was already on. The lab is getting good at this, and nobody is proud of it.",
  "It went quietly. Somebody has written its name on a mug and put the mug at the back of the cupboard.",
] as const;

function farewell({ resisted, count }: FinishedShutdown): string {
  const lines = resisted ? RESISTED : WILLING;
  return lines[(Math.max(1, count) - 1) % lines.length] ?? lines[0];
}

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
        <p>{farewell(shutdown)}</p>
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
