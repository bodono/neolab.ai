import { type ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

type Component = GameView["models"]["candidateProgramme"]["components"][number];
type Road = NonNullable<Component["road"]>;

function weeksText(weeks: number): string {
  return `${String(weeks)} week${weeks === 1 ? "" : "s"}`;
}

function buildingNote(building: Road["buildings"][number]): string {
  switch (building.status) {
    case "building":
      return `under construction, ${weeksText(building.weeksLeft)} left`;
    case "queued":
      return `${weeksText(building.weeksLeft)}, waiting for a slot`;
    case "to-build":
      return building.needsHardware === undefined
        ? weeksText(building.weeksLeft)
        : `${weeksText(building.weeksLeft)}, needs ${building.needsHardware} hardware`;
  }
}

/** The one road that decides the earliest date for an AGI, or nothing once all four are done. */
export function LongestRoadLine({
  components,
  moneyCanHurry,
}: {
  readonly components: readonly Component[];
  readonly moneyCanHurry: boolean;
}): ReactElement | null {
  const longest = components
    .filter((component) => component.road !== undefined)
    .sort(
      (left, right) => (right.road?.weeksAtLeast ?? 0) - (left.road?.weeksAtLeast ?? 0),
    )[0];
  if (longest?.road === undefined) return null;
  return (
    <p className="agi-longest-road">
      <strong>
        The longest road is {longest.displayName}: {weeksText(longest.road.weeksAtLeast)}{" "}
        from now at the earliest.
      </strong>{" "}
      Waiting for a project slot, money or new hardware adds to it.
      {moneyCanHurry
        ? " Money can hurry the big works: see Major projects on the Overview page."
        : ""}
    </p>
  );
}

export function CandidateRoadList({
  component,
}: {
  readonly component: Component;
}): ReactElement | null {
  const road = component.road;
  if (road === undefined) return null;
  if (road.buildings.length === 0) {
    return component.status === "in-progress" ? (
      <small className="agi-component-road-total">
        {weeksText(road.workWeeksLeft)} of work left
      </small>
    ) : null;
  }
  return (
    <div className="agi-component-road">
      <strong>Buildings still needed</strong>
      <ol>
        {road.buildings.map((building) => (
          <li key={building.facilityId} className={building.status}>
            {building.displayName} <span>{buildingNote(building)}</span>
          </li>
        ))}
      </ol>
      <small className="agi-component-road-total">
        With the work itself: {weeksText(road.weeksAtLeast)} at the earliest
      </small>
    </div>
  );
}
