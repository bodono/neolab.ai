import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import { createNewGame, seed128, type NewGameConfig } from "@neolab/sim/public";
import {
  withApproachAndNewGpu,
  withBaselineModels,
  withOpenDecision,
} from "@neolab/testkit/baseline";
import { stateUnderPressure, stateWithCandidateWarning } from "@neolab/testkit/endgame";

import { createRuntimeStoreBridge, type RuntimeStoreBridge } from "../app/game-store.ts";
import { RuntimeProvider } from "../app/runtime-provider.tsx";
import { AudioProvider } from "../audio/audio-provider.tsx";
import { DEFAULT_AUDIO_SETTINGS } from "../audio/audio-settings.ts";
import { WebAudioManager } from "../audio/web-audio-manager.ts";
import { rivalCardId } from "../features/world/world-workspace.tsx";
import { BrowserGameRuntime } from "../runtime/index.ts";
import "../styles/game.css";
import { GameShell } from "./game-shell.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

describe("windows on the whole game screen", () => {
  let root: Root;
  let runtime: BrowserGameRuntime;
  let bridge: RuntimeStoreBridge;

  const open = (state: ReturnType<typeof stateUnderPressure>): void => {
    document.body.innerHTML = "<div id='mount'></div>";
    root = createRoot(document.querySelector<HTMLDivElement>("#mount")!);
    runtime = new BrowserGameRuntime(state, content, {
      scheduler: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined },
    });
    bridge = createRuntimeStoreBridge(runtime);
    act(() =>
      root.render(
        <RuntimeProvider session={{ runtime, bridge, content }}>
          <AudioProvider
            manager={new WebAudioManager()}
            repository={{ load: () => DEFAULT_AUDIO_SETTINGS, save: vi.fn() }}
          >
            <GameShell
              onRestart={() => Promise.resolve(undefined)}
              onHighScores={vi.fn()}
              highScoreBoards={{ "all-finished-runs": [], "winning-runs": [] }}
              highScoreBusy={false}
              highScoreError={undefined}
              onDeleteHighScore={vi.fn()}
            />
          </AudioProvider>
        </RuntimeProvider>,
      ),
    );
  };
  const close = (): void => {
    act(() => root.unmount());
    bridge.dispose();
    runtime.dispose();
    document.body.replaceChildren();
  };

  beforeEach(() => open(stateUnderPressure(content)));

  afterEach(() => {
    vi.restoreAllMocks();
    close();
  });

  const dialog = (): HTMLElement | null =>
    document.querySelector<HTMLElement>("[role='dialog']");
  const press = (name: string, within: ParentNode = document): void => {
    const button = [...within.querySelectorAll("button")].find((candidate) =>
      candidate.textContent?.includes(name),
    );
    if (button === undefined) throw new Error(`No button called ${name}`);
    act(() => button.click());
  };

  const QUESTION = "A verification pact, with reciprocal footnotes";
  /** Put off whatever else is waiting, until the outside pressure is asked about. */
  const reachQuestion = (): HTMLElement => {
    for (let waiting = 0; waiting < 5; waiting += 1) {
      const open = dialog();
      if (open === null) break;
      if (open.textContent?.includes(QUESTION)) return open;
      press("Decide later", open);
    }
    throw new Error("The outside pressure never opened a window");
  };

  /** Scroll at once: smooth scrolling takes as long as the machine is busy. */
  const scrollAtOnce = (): void => {
    const scroll = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView")
      ?.value as (this: Element, options: ScrollIntoViewOptions) => void;
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
      this: Element,
      options,
    ) {
      scroll.call(this, { ...(options as ScrollIntoViewOptions), behavior: "instant" });
    });
  };

  it("asks about outside pressure in one window, on the crisis page too", () => {
    const question = reachQuestion();
    expect(question.querySelector(".crisis-board")).toBeNull();

    press("Decide later", question);
    expect(dialog()).toBeNull();
    press("Deployment Crisis");
    expect(dialog()).toBeNull();
    act(() => void runtime.resume());
    act(() => void runtime.pause());
    expect(document.querySelector(".crisis-wait-banner")?.textContent).toContain(
      `${QUESTION}: no answer yet`,
    );

    press("Go to the decision");
    press("Join the verification pact", reachQuestion());
    const { endgame } = runtime.getView();
    if (!endgame.active || endgame.stageActions.kind !== "pressure-collision") {
      throw new Error("The pressure stage is over");
    }
    expect(endgame.stageActions.selectedOptionId).toBe("comply");
    expect(dialog()?.textContent ?? "").not.toContain(QUESTION);
  });

  it("tells what a warning about the candidate means before asking for a decision", () => {
    close();
    open(stateWithCandidateWarning(content));
    // Whatever else has happened this week can wait.
    while (/^(DECISION|OFFICIAL)/.test(dialog()?.textContent ?? "")) {
      press("Decide later", dialog() ?? document);
    }
    const warning = dialog();
    expect(warning?.textContent).toContain("the warning was real");
    press("Not now", warning ?? document);
    expect(dialog()?.textContent).toContain("The crisis has reached your desk");
  });

  it.each([
    ["the race", ".race-bar"],
    ["the lab's own numbers", ".command-status-strip"],
  ])("lands on the lab a rival's window names, below %s", async (_bar, selector) => {
    scrollAtOnce();
    press("Decide later", reachQuestion());
    const { race, ...calm } = runtime.getView();
    if (race === undefined) throw new Error("No race");
    const view = selector === ".race-bar" ? { ...calm, race } : calm;
    const rival = view.world.rivals[0];
    if (rival === undefined) throw new Error("No rival");
    const signal = {
      key: "capability-tier:test",
      kind: "capability-tier" as const,
      attention: "modal" as const,
      definitionId: "base:capability-tier.7",
      modelId: "model:rival:test",
      createdAtTick: view.meta.tick,
      title: "A tier",
      summary: "It is rather good.",
      tierLevel: 7,
      modelDisplayName: "Test-7",
      ownerLabId: rival.labId,
      ownerLabName: rival.labName,
      ownerAiName: rival.aiName,
      isPlayerModel: false,
      unlockLabels: [],
    };
    act(() =>
      bridge.store.setState({ gameView: { ...view, presentationQueue: [signal] } }),
    );
    press(`Inspect ${rival.labName}`, dialog()!);
    // The made-up notice is not the runtime's to take away, so the test does it.
    act(() => bridge.store.setState({ gameView: { ...view, presentationQueue: [] } }));
    expect(dialog()).toBeNull();

    const card = document.getElementById(rivalCardId(rival.labId));
    if (card === null) throw new Error("The rival has no card");
    expect(card.textContent).toContain("Rival · from notice");
    await vi.waitFor(() => {
      expect(window.scrollY).toBeGreaterThan(0);
      const { top } = card.getBoundingClientRect();
      const bar = document.querySelector(selector)!.getBoundingClientRect();
      expect(bar.top).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThan(bar.bottom);
      expect(top).toBeLessThan(window.innerHeight / 2);
    });
  });

  const newLab = (): ReturnType<typeof stateUnderPressure> => {
    const first = (record: Readonly<Record<string, unknown>>): string =>
      Object.keys(record)[0] ?? "";
    return withBaselineModels(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: first(content.difficulties) as NewGameConfig["difficultyId"],
          leaderId: first(content.leaders) as NewGameConfig["leaderId"],
          mandateId: first(content.mandates) as NewGameConfig["mandateId"],
        },
        content,
      ),
      content,
    );
  };

  it("opens the dossier that was asked for before the news that waits", () => {
    const { state, star } = withApproachAndNewGpu(newLab(), content);
    close();
    open(state);

    press("Review rival approach", dialog()!);
    expect(dialog()?.textContent).toContain(star);
    expect(dialog()?.className).toContain("dossier");
    act(() =>
      dialog()!.querySelector<HTMLButtonElement>("[aria-label^='Close']")!.click(),
    );
    // Then the keynote, which was waiting for its turn.
    expect(dialog()?.className).toContain("generation");
  });

  it("shows the building plans when a window offers to open Facilities", async () => {
    close();
    const lab = newLab();
    const { tick } = lab.run;
    open({
      ...lab,
      run: { ...lab.run, phase: "scaling" },
      domainLog: [...lab.domainLog, { tick, code: "world-phase:scaling" }],
    });
    scrollAtOnce();
    expect(dialog()?.className).toContain("phase-transition");
    press("Open facilities", dialog()!);
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    const plans = document.getElementById("facilities-title")!.getBoundingClientRect();
    expect(plans.top).toBeGreaterThanOrEqual(0);
    expect(plans.top).toBeLessThan(window.innerHeight / 2);
  });

  it("lets the player start the clock from anywhere, and not have to again", async () => {
    localStorage.removeItem("neolab.ai.carry-on.v1");
    close();
    open(newLab());
    const bar = (): HTMLElement | null => document.querySelector(".stopped-bar");
    const lookAtTheShop = async (): Promise<void> => {
      press("Buy", document.querySelector(".command-status-strip")!);
      expect(runtime.getClock().paused).toBe(true);
      expect(bar()).toBeNull();
      await act(async () => {
        dialog()!.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(dialog()).toBeNull();
    };

    // On a phone the race and the lab's numbers reach down to this bar.
    const layer = (selector: string): number =>
      Number(getComputedStyle(document.querySelector(selector)!).zIndex);
    expect(layer(".stopped-bar")).toBeGreaterThan(layer(".command-status-strip"));

    press("Start the clock at 1x", bar()!);
    expect(runtime.getClock().paused).toBe(false);
    expect(bar()).toBeNull();
    await lookAtTheShop();
    expect(runtime.getClock().paused).toBe(true);

    // The tick is about the windows to come. It doesn't start the clock.
    act(() => bar()!.querySelector("input")!.click());
    expect(runtime.getClock().paused).toBe(true);
    press("at 1x", bar()!);
    await lookAtTheShop();
    expect(runtime.getClock().paused).toBe(false);

    // A stop by hand stands, and the browser remembers the tick.
    act(() => runtime.pause());
    expect(bar()!.querySelector("input")!.checked).toBe(true);
    expect(localStorage.getItem("neolab.ai.carry-on.v1")).toBe("yes");
    localStorage.removeItem("neolab.ai.carry-on.v1");
  });

  it("counts the decisions that wait beside the clock, and leads back to them", () => {
    close();
    open(withOpenDecision(newLab(), content, "base:event.facility.squirrel"));
    const title = dialog()?.querySelector("h2")?.textContent ?? "";
    expect(title).not.toBe("");
    expect(document.querySelector(".stopped-bar")).toBeNull();
    press("Decide later", dialog()!);
    expect(dialog()).toBeNull();
    const waits = document.querySelector<HTMLButtonElement>(".stopped-bar-waiting");
    expect(waits?.textContent).toBe("1 decision waits for youCloses in 10 weeks");
    act(() => waits?.click());
    expect(dialog()?.textContent).toContain(title);
  });

  it("opens the next page at its top from half-way down this one", async () => {
    press("Decide later", reachQuestion());
    const top = (): number =>
      document.getElementById("game-workspace-top")!.getBoundingClientRect().top;
    document.documentElement.scrollTop = document.documentElement.scrollHeight;
    expect(top()).toBeLessThan(0);
    press("Deployment Crisis", document.querySelector("nav")!);
    await vi.waitFor(() => {
      expect(top()).toBeGreaterThan(0);
      expect(top()).toBeLessThan(window.innerHeight / 2);
    });
  });
});
