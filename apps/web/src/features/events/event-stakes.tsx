import type { ReactElement } from "react";

import type { EventGambleStakes } from "@neolab/sim/public";

import { describeEventEffect } from "./decision-event-formatters.ts";

function changes(
  effects: EventGambleStakes["well"],
  researcherName: string | undefined,
): string {
  return effects.length === 0
    ? "Nothing else changes"
    : effects.map((effect) => describeEventEffect(effect, researcherName)).join(" · ");
}

/** What the player bets on: what a gamble changes if it goes well, and if it doesn't. */
export function EventStakes({
  researcherName,
  stakes,
}: {
  readonly researcherName: string | undefined;
  readonly stakes: EventGambleStakes;
}): ReactElement {
  if (!stakes.settled) {
    return (
      <dl className="event-stakes">
        <div>
          <dt>How it went</dt>
          <dd>You will only find out later</dd>
        </div>
      </dl>
    );
  }
  return (
    <dl className="event-stakes">
      <div>
        <dt>If it goes well</dt>
        <dd>{changes(stakes.well, researcherName)}</dd>
      </div>
      <div>
        <dt>If it doesn&apos;t</dt>
        <dd>{changes(stakes.badly, researcherName)}</dd>
      </div>
    </dl>
  );
}
