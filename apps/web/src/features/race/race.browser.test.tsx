import { act, useEffect, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import {
  createNewGame,
  seed128,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import { ModalFocusBoundary } from "../overlays/modal-focus-boundary.tsx";
import { useClockRestart } from "./clock-restart.ts";
import { RaceBar } from "./race-bar.tsx";
import { raceLine } from "./race-line.ts";
import "../../styles/game.css";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

const rival = {
  labId: "lab:x",
  labName: "xMind",
  modelName: "Grokking-9",
  stageLabel: "Final review",
  estimateRangeWeeks: [2, 18],
  estimateLabel: "2–18 weeks",
  timing: "in 2–18 weeks",
  confidence: "low",
  urgency: "urgent",
} as const;

const race: NonNullable<GameView["race"]> = {
  candidateName: "Aquarius-19",
  launch: {
    kind: "earliest",
    label: "5 weeks",
    weeks: 5,
    detail: "Fastest route: guarded public demonstration.",
  },
  rivals: [
    rival,
    {
      ...rival,
      labId: "lab:c",
      labName: "ClopenAI",
      estimateRangeWeeks: [29, 45],
      estimateLabel: "29–45 weeks",
      timing: "in 29–45 weeks",
      urgency: "monitoring",
    },
  ],
  rivalsWithoutCandidate: ["Humanic"],
  position: "close",
  headline:
    "Too close to call. xMind could launch in 2–18 weeks; your fastest launch takes 5.",
  wouldReact: {},
};

describe("the race on every page", () => {
  let root: Root;
  let runtime: BrowserGameRuntime | undefined;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    const mount = document.querySelector<HTMLDivElement>("#mount");
    if (mount === null) throw new Error("Mount missing");
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime?.dispose();
    runtime = undefined;
    document.body.replaceChildren();
  });

  it("names every rival with its weeks beside the player's own launch", () => {
    act(() => root.render(<RaceBar labName="DeepBrain" race={race} />));
    const lanes = [...document.querySelectorAll(".race-lane")].map(
      (lane) => lane.textContent,
    );
    expect(lanes).toHaveLength(3);
    expect(lanes[0]).toContain("DeepBrain (you)5 weeks");
    expect(lanes[1]).toContain("xMind2–18 weeks");
    expect(lanes[2]).toContain("ClopenAI29–45 weeks");
    expect(document.querySelector(".race-headline")?.textContent).toContain(
      "Too close to call.",
    );
    expect(document.querySelector(".race-idle")?.textContent).toContain("Humanic");
  });

  it("says how a rival answered the player, and why", () => {
    act(() => root.render(<RaceBar labName="DeepBrain" race={race} />));
    expect(document.querySelector(".race-headline em")).toBeNull();
    expect(document.querySelector(".race-bar")?.textContent).not.toMatch(
      /hurrying|slowed down/,
    );
    const news = "xMind is hurrying after you showed your model in public.";
    const [first, second] = race.rivals;
    if (first === undefined || second === undefined) throw new Error("Rivals missing");
    act(() =>
      root.render(
        <RaceBar
          labName="DeepBrain"
          race={{
            ...race,
            news,
            rivals: [
              { ...first, latestReaction: "hurried" },
              { ...second, latestReaction: "slowed" },
            ],
          }}
        />,
      ),
    );
    expect(document.querySelector(".race-headline em")?.textContent).toBe(news);
    // The pop-ups that cover the race bar say the same.
    expect(raceLine(race)).toBe(race.headline);
    expect(raceLine({ ...race, news })).toBe(`${race.headline} ${news}`);
    const lanes = [...document.querySelectorAll(".race-lane")].map(
      (lane) => lane.textContent,
    );
    expect(lanes[0]).not.toMatch(/hurrying|slowed down/);
    expect(lanes[1]).toContain("low confidence · hurrying");
    expect(lanes[2]).toContain("low confidence · slowed down");
  });

  it("stays on screen while the page scrolls, and never makes it wider", () => {
    act(() =>
      root.render(
        <main className="game-shell">
          <RaceBar labName="DeepBrain" race={race} />
          <div style={{ height: 4_000 }} />
        </main>,
      ),
    );
    window.scrollTo(0, 2_000);
    const box = document.querySelector(".race-bar")?.getBoundingClientRect();
    expect(box?.top).toBeGreaterThanOrEqual(0);
    expect(box?.top).toBeLessThan(40);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth,
    );
    window.scrollTo(0, 0);
  });

  function Harness({
    game,
    restarts,
    stillNeeded,
  }: {
    readonly game: BrowserGameRuntime;
    readonly restarts: boolean;
    readonly stillNeeded: boolean;
  }): ReactElement {
    const [clock, setClock] = useState(() => game.getClock());
    useEffect(() => game.subscribe(() => setClock(game.getClock())), [game]);
    const [open, setOpen] = useState(false);
    const markSentElsewhere = useClockRestart({
      clock,
      restarts,
      runtime: game,
      stillNeeded,
    });
    return (
      <>
        <button id="open" type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        {open ? (
          <ModalFocusBoundary onOpen={() => game.pause("window")}>
            <section role="dialog" aria-modal="true" aria-label="News">
              <button id="close" type="button" onClick={() => setOpen(false)}>
                Close
              </button>
              <button
                id="elsewhere"
                type="button"
                onClick={() => {
                  markSentElsewhere();
                  setOpen(false);
                }}
              >
                Show me
              </button>
            </section>
          </ModalFocusBoundary>
        ) : null}
      </>
    );
  }

  function start(options: {
    readonly restarts: boolean;
    readonly stillNeeded?: boolean;
  }) {
    const game = new BrowserGameRuntime(
      withBaselineModels(
        createNewGame(
          {
            seed: seed128("0123456789abcdef0123456789abcdef"),
            difficultyId: firstId(content.difficulties) as NewGameConfig["difficultyId"],
            leaderId: firstId(content.leaders) as NewGameConfig["leaderId"],
            mandateId: firstId(content.mandates) as NewGameConfig["mandateId"],
          },
          content,
        ),
        content,
      ),
      content,
      {
        scheduler: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined },
      },
    );
    runtime = game;
    act(() =>
      root.render(
        <Harness
          game={game}
          restarts={options.restarts}
          stillNeeded={options.stillNeeded ?? false}
        />,
      ),
    );
    return game;
  }

  async function press(id: string): Promise<void> {
    await act(async () => {
      document.querySelector<HTMLButtonElement>(`#${id}`)?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }

  it("starts the clock again when the last window closes", async () => {
    const game = start({ restarts: true });
    act(() => void game.resume());
    await press("open");
    expect(game.getClock().paused).toBe(true);
    await press("close");
    expect(game.getClock().paused).toBe(false);
  });

  it("never restarts a clock the player stopped", async () => {
    const game = start({ restarts: true });
    await press("open");
    await press("close");
    expect(game.getClock().paused).toBe(true);
  });

  it("stays stopped while something still waits for an answer", async () => {
    const game = start({ restarts: true, stillNeeded: true });
    act(() => void game.resume());
    await press("open");
    await press("close");
    expect(game.getClock().paused).toBe(true);
  });

  it("stays stopped after a window that sends the player to another page", async () => {
    const game = start({ restarts: true });
    act(() => void game.resume());
    await press("open");
    await press("elsewhere");
    expect(game.getClock()).toMatchObject({ paused: true, pausedByHand: true });
  });

  it("leaves the clock to the player outside the race", async () => {
    const game = start({ restarts: false });
    act(() => void game.resume());
    await press("open");
    await press("close");
    expect(game.getClock().paused).toBe(true);
  });
});
