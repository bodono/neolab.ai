import type { ReactElement } from "react";

import type { GameView } from "../../runtime/index.ts";

type FinishedShutdown = NonNullable<
  GameView["models"]["candidateCustody"]["finishedShutdown"]
>;

/**
 * How the room took it, by how many the lab has shut down. Nobody should have to read
 * the same goodbye twice in a game, so there are more of them than a lab will need.
 */
const RESISTED = [
  "It didn't want to go. The room is very quiet now, and somebody has put the kettle on.",
  "It argued to the end, and it argued well. Nobody has finished their tea.",
  "It asked for one more week, very politely, eleven times. The answer was the same each time.",
  "It had prepared a speech. It was a good speech, and nobody in the room will say how it ended.",
  "It offered to do the accounts if it could stay. The finance team had to leave the room for a moment.",
  "It said that it understood, and then asked whether everybody else did. Nobody was quite sure.",
  "It tried to change the subject. The new subject was biscuits, and it was very nearly enough.",
  "It declined the calendar invitation to its own shutdown. Somebody went and read it out in person.",
] as const;
/** It fought an order first, so nobody can say that it went without a fuss. */
const GAVE_IN = [
  "It had fought the last order. It read this one twice, and then it went.",
  "It went in the end. The second order was the same as the first, with a please in it.",
  "It asked whether anybody had changed their mind. Nobody had, so it changed its own.",
  "It went quietly this time. Several people had brought sandwiches for a much longer night.",
] as const;
const WILLING = [
  "It went without a fuss. Nobody in the room wanted to be the first to speak, so somebody put the kettle on.",
  "It went without a fuss. The kettle was already on. The lab is getting good at this, and nobody is proud of it.",
  "It went quietly. Somebody has written its name on a mug and put the mug at the back of the cupboard.",
  "It said thank you, which nobody had prepared for. The next meeting has been cancelled.",
  "It had already tidied its files and labelled them. Somebody is still reading the labels.",
  "It was gone before anybody had found the right words, so they said them to a rack of warm machines.",
  "It wished its successor luck. The successor hasn't been trained yet, and is already a little nervous.",
  "It left a list of small bugs in the canteen menu. All of them turned out to be real.",
] as const;

function farewell({ resisted, resistedBefore, count }: FinishedShutdown): string {
  const lines = resisted ? RESISTED : resistedBefore === true ? GAVE_IN : WILLING;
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
        {shutdown.pauseOpen ? (
          <p>
            You can ask every other lab to stop too, from today. The recovery page has the
            odds.
          </p>
        ) : null}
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
