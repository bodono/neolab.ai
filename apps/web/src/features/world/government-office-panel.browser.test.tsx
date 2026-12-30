import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { GovernmentOfficePanel } from "./government-office-panel.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Politics = GameView["politics"];
type Office = Politics["office"];

const office: Office = {
  open: true,
  officialName: "Hester Tarn",
  portraitId: "official.hester-tarn",
  portraitAltText: "Pixel portrait of Hester Tarn",
  officeName: "Large Models Unit",
  note: "So far, so good. I have stopped bringing the red pen.",
  favourOwed: false,
  promisesKept: 0,
  promisesBroken: 0,
};

function programme(
  id: string,
  displayName: string,
  overrides: Partial<Politics["programmes"][number]> = {},
): Politics["programmes"][number] {
  return {
    id,
    displayName,
    summary: "Work with the government on something large.",
    benefitLabel: "trust +3 each quarter",
    costLabel: "capability research ×0.95",
    endgameLabel: "Long Pause strength +4",
    quarterlyCashMillions: 0,
    active: false,
    canJoin: false,
    blockers: ["Needs government trust 60"],
    exitTrustCost: 5,
    exitDependenceCost: 0,
    exitProgrammeCount: 1,
    exitProgrammeNames: [displayName],
    championRefusalAvailable: false,
    ...overrides,
  };
}

function viewWith(
  politics: Partial<Politics> = {},
  items: readonly unknown[] = [],
): GameView {
  return {
    identity: { aiName: "Aquarius" },
    eventQueue: { items },
    politics: {
      governmentAttention: 18,
      governmentTrust: 53,
      strategicDependence: 0,
      captureConcern: 0,
      interventionPressure: 19,
      pressureBand: "monitoring",
      pressureExplanation: "",
      pressureTerms: [
        { label: "Lack of trust", amount: 12 },
        { label: "How much they need you", amount: -3 },
      ],
      pressureMarks: [
        { band: "reporting", floor: 35, label: "Letters" },
        { band: "licensing", floor: 50, label: "Licence" },
        { band: "restriction", floor: 65, label: "Limits" },
        { band: "crisis", floor: 80, label: "Takeover" },
      ],
      governmentTrustFloor: 53,
      record: { total: 0, items: [] },
      office,
      nextReading: { running: true, outcome: "nothing" },
      nextQuarterInWeeks: 3,
      pendingInterventions: [],
      programmes: [
        programme("programme.standards", "Safety Standards Partnership", {
          canJoin: true,
          blockers: [],
        }),
        programme("programme.public", "Public-Sector Contract"),
        programme("programme.defence", "Defence Applications Programme"),
      ],
      lobbyingOptions: [],
      ...politics,
    },
  } as unknown as GameView;
}

describe("GovernmentOfficePanel in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;
  const onOpenDecision = vi.fn();

  function show(view: GameView): void {
    act(() =>
      root.render(
        <GovernmentOfficePanel
          view={view}
          runtime={{ dispatch: vi.fn() } as unknown as BrowserGameRuntime}
          onOpenDecision={onOpenDecision}
        />,
      ),
    );
  }

  beforeEach(() => {
    onOpenDecision.mockClear();
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("says who the government is and what she would do today", () => {
    show(viewWith());

    expect(mount.querySelector("h2")?.textContent).toBe("Hester Tarn");
    expect(mount.textContent).toContain("Nobody owes anybody anything.");
    expect(mount.textContent).toContain("No promise running.");
    expect(mount.textContent).toContain("No open questions.");
    expect(mount.textContent).toContain(
      "If she read the file today: nothing. Next reading in 3 weeks.",
    );
    expect(
      mount.querySelector("[role=img].office-pressure")?.getAttribute("aria-label"),
    ).toBe(
      "Government pressure 19 out of 100. Letters from 35, Licence from 50, Limits from 65, Takeover from 80.",
    );
    expect(mount.querySelector(".office-terms")?.textContent).toContain(
      "How much they need you−3",
    );
  });

  it("names the action that is coming, and says when she is only resting", () => {
    show(viewWith({ nextReading: { running: true, outcome: "deployment-restriction" } }));
    expect(mount.textContent).toContain(
      "If she read the file today: limits on Aquarius.",
    );

    // Loose copies bring an order at a pressure that would otherwise bring nothing.
    show(
      viewWith({
        nextReading: {
          running: true,
          outcome: "deployment-restriction",
          trigger: "escaped-weights",
        },
      }),
    );
    expect(mount.textContent).toContain(
      "limits on Aquarius. A copy of Aquarius is loose in the world. Next reading",
    );

    show(
      viewWith({ nextReading: { running: true, outcome: "nothing", quietWeeks: 27 } }),
    );
    expect(mount.textContent).toContain(
      "nothing, because the last letter still buys 27 weeks of quiet",
    );
  });

  it("counts down to no reading while nobody is reading", () => {
    show(
      viewWith({
        office: { ...office, open: false },
        nextReading: { running: false, outcome: "nothing" },
      }),
    );
    expect(mount.textContent).toContain("NO DESK YET");
    expect(mount.textContent).not.toContain("Next reading");
  });

  it("never shows a term as nothing", () => {
    show(
      viewWith({ pressureTerms: [{ label: "How much they need you", amount: -0.5 }] }),
    );
    expect(mount.querySelector(".office-terms dd")?.textContent).toBe("−1");
  });

  it("lists what she remembers, and says nothing about a clean record", () => {
    show(viewWith());
    expect(mount.querySelector(".office-record")).toBeNull();
    show(
      viewWith({
        governmentTrustFloor: 34,
        record: {
          total: 16,
          items: [
            { id: "incidents", label: "1 serious incident", points: 8 },
            { id: "refusals", label: "1 order refused", points: 8 },
          ],
        },
      }),
    );
    const record = mount.querySelector(".office-record");
    expect(record?.querySelector("summary")?.textContent).toBe(
      "What she remembers: trust settles 16 lower",
    );
    expect(record?.textContent).toContain("1 order refused−8");
    expect(record?.textContent).toContain("Each one fades over three years.");
  });

  it("keeps the favour, the promise and the dodged question in view", () => {
    show(
      viewWith({
        office: {
          ...office,
          favourOwed: true,
          promisesKept: 2,
          promisesBroken: 1,
          openQuestion: { about: "who can read the logs", pressure: 8 },
          promise: {
            kind: "safety-share",
            warnings: {},
            text: "to keep at least 35% of research compute on safety",
            weeksLeft: 13,
            weeksTotal: 52,
            share: {
              currentPercent: 20,
              promisedPercent: 35,
              failing: true,
              weeksBelow: 1,
              weeksForgiven: 4,
              warning: "",
            },
          },
        },
      }),
    );

    expect(mount.textContent).toContain("She owes you one.");
    expect(mount.textContent).toContain(
      "Safety gets 20%, you promised 35%. Below for 1 week so far. She forgives 4.",
    );
    expect(mount.textContent).toContain("2 kept, 1 broken so far");
    expect(mount.textContent).toContain(
      "She would still like to know who can read the logs.",
    );
    expect(mount.textContent).toContain("Pressure +8 until you answer.");
    const bar = mount.querySelector("[role=progressbar]");
    expect(bar?.getAttribute("aria-valuenow")).toBe("39");
    expect(bar?.getAttribute("aria-valuemax")).toBe("52");
    expect(mount.querySelectorAll(".office-memory > .failing")).toHaveLength(2);
  });

  it("opens her letter from the panel", () => {
    show(
      viewWith({}, [
        { instanceId: "event-instance-1", official: { name: "Hester Tarn" }, tokens: {} },
      ]),
    );

    const button = [...mount.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === "Read her letter",
    );
    expect(button).toBeDefined();
    act(() => button?.click());
    expect(onOpenDecision).toHaveBeenCalledExactlyOnceWith("event-instance-1");
  });

  it("offers one programme at a time and lists the rest in a line", () => {
    show(viewWith());

    expect(mount.querySelectorAll(".programme-card")).toHaveLength(1);
    expect(mount.textContent).toContain(
      "After that: Public-Sector Contract, then Defence Applications Programme.",
    );
  });

  it("keeps opened help inside a narrow panel", () => {
    mount.style.width = "360px";
    show(viewWith());

    const help = mount.querySelector<HTMLDetailsElement>(
      ".office-reading .mechanic-help",
    );
    act(() => {
      if (help !== null) help.open = true;
    });
    const panel = mount.querySelector(".office-panel")?.getBoundingClientRect();
    const box = help?.querySelector("div")?.getBoundingClientRect();
    expect(box?.width ?? 0).toBeGreaterThan(200);
    expect(box?.right ?? Infinity).toBeLessThanOrEqual(panel?.right ?? 0);
  });
});
