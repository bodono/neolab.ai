import type { ReactElement } from "react";

import type { GameView } from "../../runtime/index.ts";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;

/** What a launch puts at stake beyond the four answers, before the order is typed. */
export function LaunchStakes({
  deployNow,
}: {
  readonly deployNow: ActiveEndgame["commandRail"]["deployNow"];
}): ReactElement | null {
  const { falseDawnPauseWeeks, falseDawnPauseIsShortest, underAlarm } = deployNow;
  if (falseDawnPauseWeeks === undefined && !underAlarm) return null;
  return (
    <div className="launch-stakes">
      {underAlarm ? (
        <p className="alarm" role="alert">
          <strong>A safety alarm is still open.</strong> The lab is too weak to review it,
          so it may launch anyway. Losing control becomes much more likely.
        </p>
      ) : null}
      {falseDawnPauseWeeks === undefined ? null : (
        <p>
          <strong>If it is not the real thing,</strong> the lab waits{" "}
          {String(falseDawnPauseWeeks)} weeks before it can nominate again.{" "}
          {falseDawnPauseIsShortest === true
            ? "That is the shortest wait there is."
            : "A tougher examiner shortens that wait, unless they dispute the claim."}{" "}
          It can still get away from you first, though a real one does that more often.
        </p>
      )}
    </div>
  );
}
