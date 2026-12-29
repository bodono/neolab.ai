import type { ReactElement, Ref } from "react";

import type { GameView } from "@neolab/sim/public";

type RaceView = NonNullable<GameView["race"]>;

/**
 * The race on every page: your next possible launch beside every rival's, each by
 * name and in weeks. It stays on screen while the page scrolls.
 */
export function RaceBar({
  labName,
  race,
  ref,
}: {
  readonly labName: string;
  readonly race: RaceView;
  readonly ref?: Ref<HTMLElement>;
}): ReactElement {
  return (
    <section
      ref={ref}
      className={`race-bar race-${race.position ?? "open"}`}
      aria-label="The race to launch"
    >
      <p className="race-headline" role="status">
        <span>THE RACE</span>
        <strong>{race.headline}</strong>
        {race.news === undefined ? null : <em>{race.news}</em>}
      </p>
      <ol>
        <li className={`race-lane race-lane-own launch-${race.launch.kind}`}>
          <span>{labName} (you)</span>
          <strong>{race.launch.label}</strong>
          <small>{race.launch.detail}</small>
        </li>
        {race.rivals.map((rival) => (
          <li className={`race-lane urgency-${rival.urgency}`} key={rival.labId}>
            <span>{rival.labName}</span>
            <strong>{rival.estimateLabel}</strong>
            <small>
              {rival.stageLabel} · {rival.confidence} confidence
              {rival.latestReaction === undefined
                ? null
                : rival.latestReaction === "hurried"
                  ? " · hurrying"
                  : " · slowed down"}
            </small>
          </li>
        ))}
      </ol>
      {race.rivalsWithoutCandidate.length === 0 ? null : (
        <p className="race-idle">
          No candidate yet: {race.rivalsWithoutCandidate.join(", ")}
        </p>
      )}
    </section>
  );
}
