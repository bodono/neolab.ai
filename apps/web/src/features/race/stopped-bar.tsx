import type { ReactElement } from "react";

import type { ActiveClockSpeed } from "../../runtime/index.ts";
import type { WaitingDecisions } from "../notifications/waiting-decisions.ts";
import { useModalOpen } from "../overlays/modal-focus-boundary.tsx";

/**
 * Says that the clock is stopped, wherever on the page the player is, and starts it
 * again. The clock's own buttons are at the top, which on a phone is a long way up.
 */
export function StoppedBar({
  speed,
  started,
  carriesOn,
  waiting,
  onCarryOn,
  onChange,
  onReviewDecision,
}: {
  readonly speed: ActiveClockSpeed;
  /** False in the first week, when there is nothing to carry on with. */
  readonly started: boolean;
  /** Undefined during the race, when the clock always goes on by itself. */
  readonly carriesOn: boolean | undefined;
  /** Decisions that the player has put off, and the one that closes first. */
  readonly waiting?: WaitingDecisions | undefined;
  readonly onCarryOn: () => void;
  readonly onChange: (carriesOn: boolean) => void;
  readonly onReviewDecision: (instanceId: string) => void;
}): ReactElement | null {
  if (useModalOpen()) return null;
  return (
    <section
      className={`stopped-bar${waiting === undefined ? "" : " with-waiting"}`}
      aria-label="The clock is stopped"
    >
      {waiting === undefined ? null : (
        <button
          type="button"
          className="stopped-bar-waiting"
          onClick={() => onReviewDecision(waiting.firstId)}
        >
          <strong>
            {waiting.count === 1
              ? "1 decision waits for you"
              : `${String(waiting.count)} decisions wait for you`}
          </strong>
          <span>{waiting.deadline}</span>
        </button>
      )}
      <button type="button" className="primary" onClick={onCarryOn}>
        {started ? "Carry on" : "Start the clock"} at {speed}
      </button>
      {carriesOn === undefined ? (
        <span>The clock is stopped.</span>
      ) : (
        <label>
          <input
            type="checkbox"
            checked={carriesOn}
            onChange={(event) => onChange(event.currentTarget.checked)}
          />
          <span>Always, after every window</span>
        </label>
      )}
    </section>
  );
}
