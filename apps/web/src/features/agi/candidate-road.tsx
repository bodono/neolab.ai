import { type ReactElement } from "react";

import { formatValuation, type GameView } from "@neolab/sim/public";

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
  balanceMillions,
  component,
  onOrder,
}: {
  readonly balanceMillions: number;
  readonly component: Component;
  readonly onOrder: (facilityIds: readonly string[]) => void;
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
      <OrderBuildings balanceMillions={balanceMillions} road={road} onOrder={onOrder} />
    </div>
  );
}

/** One press for every building on this road that the lab may order today. */
function OrderBuildings({
  balanceMillions,
  onOrder,
  road,
}: {
  readonly balanceMillions: number;
  readonly onOrder: (facilityIds: readonly string[]) => void;
  readonly road: Road;
}): ReactElement | null {
  const { orderNow } = road;
  if (orderNow === undefined) return null;
  const [only] = orderNow.facilityIds;
  const name = road.buildings.find(({ facilityId }) => facilityId === only)?.displayName;
  const count = orderNow.facilityIds.length;
  const price = formatValuation(orderNow.cashCostMillions);
  if (orderNow.cashCostMillions > balanceMillions) {
    return (
      <small className="agi-component-road-total">
        {count === 1 ? "It costs" : `The ${String(count)} to order now cost`} {price}. The
        lab has {formatValuation(balanceMillions)}.
      </small>
    );
  }
  return (
    <>
      <button
        type="button"
        className="secondary compact"
        onClick={() => onOrder(orderNow.facilityIds)}
      >
        Order {count === 1 ? (name ?? "it") : `all ${String(count)}`} · {price}
      </button>
      {orderNow.slotsEach > 1 ? (
        <small className="agi-component-road-total">
          {count === 1 ? "It holds" : "Each holds"} {orderNow.slotsEach} of the lab's{" "}
          {orderNow.slotsInAll} project slots until it is finished.
        </small>
      ) : null}
    </>
  );
}
