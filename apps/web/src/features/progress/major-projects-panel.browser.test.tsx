import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MajorProjectsPanel } from "./major-projects-panel.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const dispatch = vi.fn();
const runtime = { dispatch } as unknown as BrowserGameRuntime;

function project(
  projectId: string,
  kind: string,
  displayName: string,
): Record<string, unknown> {
  return {
    projectId,
    displayName,
    kind,
    status: "active",
    majorProjectSlotsReserved: 1,
    progressLabel: "3 of 12 weeks",
  };
}

function buildView(
  projects: readonly Record<string, unknown>[],
  recoveryMajorProjectSlots: 0 | 1 = 0,
  majorProjectSlots = 5,
): GameView {
  const occupied = projects.filter(
    (entry) => entry["status"] === "active" || entry["status"] === "paused",
  ).length;
  return {
    meta: { tick: 40 },
    identity: { labId: "run:lab:player" },
    facilities: {
      capacity: {
        baseMajorProjectSlots: 2,
        facilityBonusMajorProjectSlots: majorProjectSlots - 2,
        maximumMajorProjectSlots: 5,
        majorProjectSlots,
        recoveryMajorProjectSlots,
        occupiedMajorProjectSlots: occupied + recoveryMajorProjectSlots,
        availableMajorProjectSlots: Math.max(
          0,
          majorProjectSlots - occupied - recoveryMajorProjectSlots,
        ),
        spareSlots: [],
      },
      projects,
      completed: [],
      catalogue: [],
    },
  } as unknown as GameView;
}

describe("the major projects panel under crisis surge", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    dispatch.mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders plain slots with no surge cards inside the pool", () => {
    const view = buildView([
      project("p1", "construction", "Data Centre III"),
      project("p2", "training", "Aquarius 4"),
      project("p3", "crisis", "Independent replication"),
    ]);
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });
    expect(container.textContent).toContain("3/5 slots in use");
    expect(container.textContent).toContain("from facilities");
    expect(container.textContent).not.toContain("These slots limit how many");
    expect(container.textContent).not.toContain("Review facility expansion");
    expect(container.textContent).not.toContain("crisis surge");
    // Only occupied slots get cards; free capacity is the meter and one line.
    expect(container.querySelectorAll(".major-project-slot-grid > article")).toHaveLength(
      3,
    );
    expect(container.querySelectorAll(".major-project-slot-meter > li")).toHaveLength(5);
    expect(
      container.querySelectorAll(".major-project-slot-meter > li.free"),
    ).toHaveLength(2);
    expect(container.querySelector(".major-project-free-slots")?.textContent).toContain(
      "2 slots free",
    );
    expect(
      container.querySelectorAll(".major-project-slot-grid > article.surge"),
    ).toHaveLength(0);
    // Crisis work is visibly striking even inside the pool.
    const crisisCards = container.querySelectorAll(
      ".major-project-slot-grid > article.crisis",
    );
    expect(crisisCards).toHaveLength(1);
    expect(crisisCards[0]?.textContent).toContain("CRISIS");
    expect(crisisCards[0]?.textContent).toContain("Independent replication");
  });

  it("renders overflow crisis work as explicit surge cards, never 7/5", () => {
    const view = buildView([
      project("p1", "construction", "Data Centre III"),
      project("p2", "construction", "Time Sphere"),
      project("p3", "training", "Aquarius 4"),
      project("p4", "productisation", "Aquarius 4 rollout"),
      project("p5", "fundraising", "Mega-round Roadshow"),
      project("c1", "crisis", "Independent replication"),
      project("c2", "crisis", "External evaluators"),
    ]);
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });
    expect(container.textContent).toContain("5/5 slots in use · +2 crisis surge");
    expect(container.textContent).not.toContain("7/5");
    const cards = container.querySelectorAll(".major-project-slot-grid > article");
    expect(cards).toHaveLength(7);
    const surgeCards = container.querySelectorAll(
      ".major-project-slot-grid > article.surge",
    );
    expect(surgeCards).toHaveLength(2);
    // Crisis work sits on the surge cards, so the overflow is the crisis.
    expect(surgeCards[0]?.textContent).toContain("SURGE 1");
    expect(surgeCards[0]?.textContent).toContain("CRISIS");
    expect(surgeCards[0]?.textContent).toContain("Independent replication");
    expect(surgeCards[1]?.textContent).toContain("External evaluators");
    // Surge cards carry the crisis styling too.
    expect(
      container.querySelectorAll(".major-project-slot-grid > article.crisis.surge"),
    ).toHaveLength(2);
    expect(
      container.querySelectorAll(".major-project-slot-meter > li.crisis.surge"),
    ).toHaveLength(2);
    expect(container.querySelector(".major-project-free-slots")?.textContent).toContain(
      "No free slots",
    );
  });

  it("shows the major-project slot reserved by retirement recovery", () => {
    const view = buildView([project("p1", "training", "Aquarius 4")], 1);
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });

    expect(container.textContent).toContain("2/5 slots in use");
    const recovery = container.querySelector(
      ".major-project-slot-grid > article.recovery",
    );
    expect(recovery?.textContent).toContain("RECOVERY");
    expect(recovery?.textContent).toContain("Post-retirement recovery");
    expect(recovery?.textContent).toContain(
      "Reserved until the recovery obligation is complete",
    );
  });

  it("labels a recovery reservation beyond current capacity as emergency overload", () => {
    const view = buildView(
      [
        project("p1", "training", "Aquarius 4"),
        project("p2", "construction", "Data Centre III"),
        project("p3", "evaluation", "Safety audit"),
        project("p4", "fundraising", "Roadshow"),
        project("p5", "productisation", "Release engineering"),
      ],
      1,
    );
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });

    expect(container.textContent).toContain("5/5 slots in use · +1 emergency overload");
    expect(container.textContent).not.toContain("+1 crisis surge");
    const recovery = container.querySelector(
      ".major-project-slot-grid > article.recovery.surge",
    );
    expect(recovery?.textContent).toContain("OVERFLOW 1");
    expect(recovery?.textContent).toContain("Post-retirement recovery");
  });

  it("summarises an idle lab's free slots in one line instead of empty cards", () => {
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={buildView([], 0, 2)} />);
    });

    expect(container.textContent).toContain("ALL SLOTS FREE");
    expect(container.textContent).toContain("0/2 slots in use");
    expect(container.textContent).toContain("2 to begin with");
    expect(container.textContent).toContain("5 at most");
    expect(container.querySelector(".major-project-slot-grid")).toBeNull();
    expect(container.textContent).not.toContain("Ready for a major project");
    const markers = container.querySelectorAll(".major-project-slot-meter > li");
    expect(markers).toHaveLength(2);
    expect(markers[0]?.textContent).toBe("Slot 1: free");
    expect(container.querySelector(".major-project-free-slots")?.textContent).toContain(
      "2 slots free for training, evaluations, construction or fundraising",
    );
    expect(
      container.querySelector(
        '.mechanic-help summary[aria-label*="Major-project slots"]',
      ),
    ).not.toBeNull();
  });

  it("keeps queued work visible below the active cards", () => {
    const view = buildView(
      [
        project("p1", "training", "Aquarius 4"),
        project("p2", "construction", "Data Centre III"),
        { ...project("q1", "fundraising", "Series B roadshow"), status: "queued" },
      ],
      0,
      2,
    );
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });

    expect(container.textContent).toContain("2/2 slots in use · 1 queued");
    expect(container.querySelectorAll(".major-project-slot-grid > article")).toHaveLength(
      2,
    );
    expect(
      container.querySelector(".major-project-slot-meter > li.occupied")?.textContent,
    ).toBe("Slot 1: in use · Aquarius 4");
    const queue = container.querySelector(".major-project-queue");
    expect(queue?.textContent).toContain("Waiting queue");
    expect(queue?.textContent).toContain("Series B roadshow");
    expect(queue?.textContent).toContain("Fundraising");
  });

  const button = (label: string): HTMLButtonElement => {
    const found = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    );
    if (found === null) throw new Error(`No button called ${label}`);
    return found;
  };

  it("lets waiting work be moved and called off, and says what comes back", () => {
    const view = buildView(
      [
        project("p1", "training", "Aquarius 4"),
        {
          ...project("q1", "construction", "Fusion Reactor Array"),
          status: "queued",
          majorProjectSlotsReserved: 2,
          queue: { canMoveFirst: false, canMoveEarlier: false, canMoveLater: true },
          cancellation: { mode: "refund", refundLabel: "$4B", notes: [] },
        },
        {
          ...project("q2", "evaluation", "Independent Alignment Audit"),
          status: "queued",
          subjectLabel: "Aquarius 4",
          queue: { canMoveFirst: true, canMoveEarlier: true, canMoveLater: false },
        },
        { ...project("q3", "crisis", "Independent replication"), status: "queued" },
      ],
      0,
      2,
    );
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });

    expect(container.textContent).toContain("Construction · 2 slots");
    expect(container.textContent).toContain("Model evaluation · Aquarius 4");
    expect(button("Move Fusion Reactor Array earlier").disabled).toBe(true);
    // Crisis work is always first and is never the player's to move or drop.
    expect(
      container.querySelector('button[aria-label*="Independent replication"]'),
    ).toBeNull();

    act(() => button("Move Independent Alignment Audit earlier").click());
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: "move-queued-project",
        projectId: "q2",
        direction: "earlier",
      }),
    );

    // Only work with two or more ahead of it gets a second, longer jump.
    expect(
      container.querySelector('button[aria-label="Move Fusion Reactor Array first"]'),
    ).toBeNull();
    act(() => button("Move Independent Alignment Audit first").click());
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: "q2", direction: "first" }),
    );

    expect(button("Call off Fusion Reactor Array").textContent).toBe(
      "Call off · $4B back",
    );
    act(() => button("Call off Fusion Reactor Array").click());
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "cancel-project", projectId: "q1" }),
    );
  });

  it("asks once more before stopping work that is under way", () => {
    const view = buildView([
      {
        ...project("p1", "training", "Aquarius 4"),
        cancellation: { mode: "stop", notes: ["The model is abandoned."] },
      },
    ]);
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={view} />);
    });

    act(() => button("Stop Aquarius 4").click());
    expect(dispatch).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Nothing is refunded. The model is abandoned.",
    );
    const confirm = [...container.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === "Stop it",
    );
    act(() => confirm?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "cancel-project", projectId: "p1" }),
    );
  });

  it("does not ask to stop the project that takes over a stopped one's slot", () => {
    const stoppable = { cancellation: { mode: "stop", notes: [] } };
    const [first, second] = [
      { ...project("p1", "training", "Aquarius 4"), ...stoppable },
      { ...project("p2", "agi-component", "The Oracle Grid"), ...stoppable },
    ];
    act(() => {
      root.render(
        <MajorProjectsPanel runtime={runtime} view={buildView([first, second])} />,
      );
    });
    act(() => button("Stop Aquarius 4").click());
    expect(container.textContent).toContain("Stop it");

    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={buildView([second])} />);
    });
    expect(container.textContent).not.toContain("Stop it");
    expect(button("Stop The Oracle Grid").textContent).toBe("Stop");
  });

  it("explains a free slot that is being kept for a larger project", () => {
    const view = buildView([project("p1", "training", "Aquarius 4")], 0, 2);
    const show = (spareSlots: GameView["facilities"]["capacity"]["spareSlots"]) => {
      const held = {
        ...view,
        facilities: {
          ...view.facilities,
          capacity: {
            ...view.facilities.capacity,
            slotsHeldFor: { displayName: "Fusion Reactor Array", slotsNeeded: 2 },
            spareSlots,
          },
        },
      } as GameView;
      act(() => {
        root.render(<MajorProjectsPanel runtime={runtime} view={held} />);
      });
      return container.querySelector(".major-project-free-slots p")?.textContent;
    };
    expect(show([])).toBe(
      "1 slot free, held for Fusion Reactor Array, which needs 2. Move other work ahead of it to use the slot now.",
    );
    expect(show([{ startsInWeeks: 0, forWeeks: 17 }])).toBe(
      "1 slot free, held for Fusion Reactor Array, which needs 2. Work of up to 17 weeks can use the slot meanwhile. To start anything longer, move it ahead.",
    );
  });

  it("offers to build day and night, says the price, and asks once more", () => {
    const sphere = {
      ...project("p1", "construction", "Time Sphere"),
      roundTheClock: {
        on: false,
        costMillions: 65_000,
        weeksSaved: 13,
        weeksLeftAfter: 39,
        controlCost: 3,
      },
    };
    const render = (entry: Record<string, unknown>): void => {
      act(() => {
        root.render(<MajorProjectsPanel runtime={runtime} view={buildView([entry])} />);
      });
    };
    const press = (label: string): void => {
      const button = [...container.querySelectorAll("button")].find((candidate) =>
        candidate.textContent?.includes(label),
      );
      if (button === undefined) throw new Error(`No button: ${label}`);
      act(() => button.click());
    };
    render(sphere);
    press("Build day and night · $65B");
    expect(dispatch).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Ready in 39 weeks, 13 sooner.");
    expect(container.textContent).toContain("Practical Control −3, for good.");
    press("Let them sleep");
    expect(dispatch).not.toHaveBeenCalled();

    press("Build day and night");
    press("Pay $65B");
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0]?.[0]).toMatchObject({
      kind: "build-round-the-clock",
      projectId: "p1",
    });

    render({ ...sphere, roundTheClock: { on: true } });
    expect(container.textContent).toContain("Being built day and night");
    expect(container.textContent).not.toContain("$65B");
  });

  it("says why the crews cannot work nights", () => {
    const entry = {
      ...project("p1", "construction", "Time Sphere"),
      roundTheClock: {
        on: false,
        costMillions: 65_000,
        weeksSaved: 13,
        weeksLeftAfter: 39,
        controlCost: 3,
        blocker: "There are no checks left to skip",
      },
    };
    act(() => {
      root.render(<MajorProjectsPanel runtime={runtime} view={buildView([entry])} />);
    });
    const button = container.querySelector<HTMLButtonElement>(
      "[aria-label='Build Time Sphere day and night']",
    );
    expect(button?.disabled).toBe(true);
    expect(container.textContent).toContain("There are no checks left to skip.");
  });
});
