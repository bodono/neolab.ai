import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { CandidateRoadList } from "./candidate-road.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Component = GameView["models"]["candidateProgramme"]["components"][number];

const worldEngine = {
  componentType: "world-engine",
  displayName: "The World Engine",
  status: "locked",
  road: {
    buildings: [
      { facilityId: "fusion", displayName: "Fusion Reactor Array" },
      { facilityId: "collider", displayName: "Extra-Large Hadron Collider" },
    ].map((building) => ({ ...building, weeksLeft: 52, status: "to-build" })),
    orderNow: {
      facilityIds: ["fusion", "collider"],
      cashCostMillions: 98_500,
      slotsEach: 2,
      slotsInAll: 4,
    },
    workWeeksLeft: 26,
    weeksAtLeast: 130,
  },
} as unknown as Component;

describe("the buildings a great work still needs", () => {
  let root: Root;
  let mount: HTMLDivElement;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
  });

  it("orders them all with one press, and names the price first", () => {
    const onOrder = vi.fn();
    act(() => {
      root.render(
        <CandidateRoadList
          balanceMillions={100_000}
          component={worldEngine}
          onOrder={onOrder}
        />,
      );
    });
    const button = mount.querySelector("button");
    expect(button?.textContent).toBe("Order all 2 · $98.5B");
    expect(mount.textContent).toContain(
      "Each holds 2 of the lab's 4 project slots until it is finished.",
    );
    act(() => button?.click());
    expect(onOrder).toHaveBeenCalledWith(["fusion", "collider"]);
  });

  it("only says what they cost when the lab can't pay for them", () => {
    act(() => {
      root.render(
        <CandidateRoadList
          balanceMillions={40_000}
          component={worldEngine}
          onOrder={vi.fn()}
        />,
      );
    });
    expect(mount.querySelector("button")).toBeNull();
    expect(mount.textContent).toContain(
      "The 2 to order now cost $98.5B. The lab has $40B.",
    );
  });
});
