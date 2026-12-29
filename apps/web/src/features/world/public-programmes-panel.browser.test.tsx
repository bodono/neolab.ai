import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView, ProsperityProgrammeView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { PublicProgrammesPanel } from "./public-programmes-panel.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Steps = ProsperityProgrammeView["publicWorks"]["steps"];

const steps: Steps = [
  {
    step: 1,
    name: "Pilot clinics",
    line: "Twelve clinics try it.",
    costMillions: 25_000,
    readiness: 4,
    status: "next",
  },
  {
    step: 2,
    name: "A national service",
    line: "Every hospital joins.",
    costMillions: 100_000,
    readiness: 5,
    status: "later",
  },
];

function medicine(
  publicWorks: ProsperityProgrammeView["publicWorks"],
): ProsperityProgrammeView {
  return {
    id: "medicine-biological-discovery",
    displayName: "Medicine and biological discovery",
    shortName: "Medicine",
    description: "",
    unlocked: true,
    readiness: 41.5,
    readinessLabel: "41.5 / 100",
    status: "early-preparation",
    statusLabel: "Early preparation",
    contributions: [],
    publicWorks,
  };
}

describe("PublicProgrammesPanel in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;
  const dispatch = vi.fn();

  function show(
    publicWorks: ProsperityProgrammeView["publicWorks"],
    publicWorksOpen = true,
  ): void {
    act(() =>
      root.render(
        <PublicProgrammesPanel
          view={
            {
              meta: { revision: 7, tick: 620 },
              identity: { labId: "lab.player" },
              prosperity: {
                programmes: [medicine(publicWorks)],
                publicWorksOpen,
                publicWorksWeeks: 26,
              },
            } as unknown as GameView
          }
          runtime={{ dispatch } as unknown as BrowserGameRuntime}
        />,
      ),
    );
  }

  beforeEach(() => {
    dispatch.mockClear();
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
  });

  it("stays away until the lab can afford a first step", () => {
    show({ steps }, false);
    expect(mount.textContent).toBe("");
  });

  it("offers the next step at its price and pays for it", () => {
    show({ steps });
    const button = mount.querySelector("button.secondary");
    expect(button?.textContent).toBe("Pay $25B · +4 readiness");
    act(() => (button as HTMLButtonElement).click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "start-public-works",
        programmeId: "medicine-biological-discovery",
      }),
    );
  });

  it("says why a step can't be paid for", () => {
    show({ steps, blocker: "Not enough cash" });
    expect(mount.querySelector<HTMLButtonElement>("button.secondary")?.disabled).toBe(
      true,
    );
    expect(mount.textContent).toContain("Not enough cash.");
  });

  it("sells only the points that still fit below 100", () => {
    const [first, ...rest] = steps;
    if (first === undefined) throw new Error("steps missing");
    show({ steps: [{ ...first, readiness: 1, readinessWasted: 3 }, ...rest] });
    expect(mount.querySelector("button.secondary")?.textContent).toBe(
      "Pay $25B · +1 readiness",
    );
    expect(mount.textContent).toContain(
      "It would add 4, but no programme goes above 100.",
    );
  });

  it("counts down a running step instead of offering another", () => {
    const [first, second] = steps;
    if (first === undefined || second === undefined) throw new Error("steps missing");
    show({
      steps: [{ ...first, status: "running", weeksLeft: 1 }, second],
      blocker: "The step before it is still running",
    });
    expect(mount.querySelector("button.secondary")).toBeNull();
    expect(mount.textContent).toContain("Finished in 1 week, for +4 readiness.");
  });

  it("closes a programme when its steps are finished", () => {
    show({ steps: steps.map((step) => ({ ...step, status: "done" as const })) });
    expect(mount.textContent).toContain("Finished: Pilot clinics, A national service");
    expect(mount.textContent).toContain("The rest is up to your AGI.");
  });
});
