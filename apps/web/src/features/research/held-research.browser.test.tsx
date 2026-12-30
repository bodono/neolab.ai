import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import {
  createNewGame,
  seed128,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import { ResearchReviewDialog, ResearchWorkspace } from "./research-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

const direction = {
  programId: "base:domain.architectures",
  programName: "Architectures",
  threshold: 25,
  options: [],
} as unknown as GameView["research"]["pendingGenericAdvances"][number];

const paper = {
  paperId: "base:paper.backpropagation",
  title: "Learning by blaming the previous layer",
  historicity: "real",
  authors: [],
  playerSummary: "",
  archiveExplanation: "",
  insideBaseball: "",
  discoveredAtTick: 0,
  discovererLabName: "DeepBrain",
  worldFirst: true,
  playerHasDiscovered: true,
  playerKnowsPaper: true,
  knowledgeSource: "world-first",
  unlockLabels: [],
  realWorldResearcherCredits: [],
} as unknown as GameView["research"]["papers"][number];

describe("research decisions that wait", () => {
  let root: Root;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    const mount = document.querySelector<HTMLDivElement>("#mount");
    if (mount === null) throw new Error("Mount missing");
    root = createRoot(mount);
    runtime = new BrowserGameRuntime(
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
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    document.body.replaceChildren();
  });

  type Directions = GameView["research"]["pendingGenericAdvances"];

  function heldView(
    labBusinessHeld: boolean,
    pendingGenericAdvances: Directions = [direction],
  ): GameView {
    const view = runtime.getSnapshot().gameView;
    return {
      ...view,
      meta: { ...view.meta, labBusinessHeld },
      research: {
        ...view.research,
        papers: [paper],
        directionReview: { due: false, weeksAway: 9, first: false },
        pendingGenericAdvances,
        pendingPublicationPaperIds: [paper.paperId],
      },
    };
  }

  function show(labBusinessHeld: boolean): ReturnType<typeof vi.fn> {
    const onOpenDirections = vi.fn();
    act(() =>
      root.render(
        <ResearchWorkspace
          runtime={runtime}
          view={heldView(labBusinessHeld)}
          onInspectResearcher={() => undefined}
          onInspectProgrammeLead={() => undefined}
          onOpenPeople={() => undefined}
          onOpenCompute={() => undefined}
          onOpenDirections={onOpenDirections}
        />,
      ),
    );
    return onOpenDirections;
  }

  const buttons = (label: string): HTMLButtonElement[] =>
    [...document.querySelectorAll("button")].filter(
      (button) => button.textContent === label,
    );

  it("lists them on the Research page during a crisis, where each can be settled", () => {
    const onOpenDirections = show(true);
    const panel = document.querySelector(".held-research");
    expect(panel?.querySelectorAll("li")).toHaveLength(2);
    expect(panel?.textContent).toContain("Architectures: choose a path");
    expect(panel?.textContent).toContain(paper.title);
    act(() => buttons("Choose now")[0]?.click());
    expect(onOpenDirections).toHaveBeenCalledOnce();
  });

  it("lists waiting paths in ordinary weeks and says when the review comes", () => {
    show(false);
    const panel = document.querySelector(".held-research");
    expect(panel?.querySelectorAll("li")).toHaveLength(1);
    expect(panel?.textContent).toContain("in 9 weeks");
    expect(panel?.textContent).not.toContain(paper.title);
  });

  const option = (
    name: string,
    laterLabel?: string,
  ): Directions[number]["options"][0] => ({
    optionId: `base:advance.test.${name.toLowerCase()}`,
    name,
    description: "",
    effectLabels: ["Architectures research speed +25%"],
    ...(laterLabel === undefined ? {} : { laterLabel }),
  });

  function review(view: GameView, onLater?: () => void): void {
    act(() =>
      root.render(
        <ResearchReviewDialog
          runtime={runtime}
          view={view}
          {...(onLater === undefined ? {} : { onLater })}
        />,
      ),
    );
  }

  it("offers to stop asking while the programme has more branches to come", () => {
    const dispatch = vi.spyOn(runtime, "dispatch").mockReturnValue(undefined as never);
    vi.spyOn(runtime, "validate").mockReturnValue({ ok: true } as never);
    const parts = { ...direction, options: [option("Parts", "level 40 +35%")] };
    review(heldView(false, [parts]));
    expect(document.body.textContent).toContain("Later on this path: level 40 +35%");
    const tick = document.querySelector<HTMLInputElement>("input[type=checkbox]");
    const choose = buttons("Choose Parts")[0];
    // On a phone the first button came before the tick that it also answers for.
    expect(tick?.compareDocumentPosition(choose as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    act(() => tick?.click());
    act(() => choose?.click());
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "choose-generic-advance", keepToPath: true }),
    );

    act(() => root.render(null));
    review(heldView(false, [{ ...direction, options: [option("Last")] }]));
    expect(document.querySelector("input[type=checkbox]")).toBeNull();
    act(() => buttons("Choose Last")[0]?.click());
    expect(dispatch.mock.lastCall?.[0]).not.toHaveProperty("keepToPath");
  });

  it("settles every waiting programme in one window, and nothing moves", () => {
    const dispatch = vi.spyOn(runtime, "dispatch").mockReturnValue(undefined as never);
    vi.spyOn(runtime, "validate").mockReturnValue({ ok: true } as never);
    const robots = {
      ...direction,
      programId: "base:domain.robotics-embodiment",
      programName: "Robotics",
      options: [option("Yard"), option("Range")],
    };
    const parts = { ...direction, options: [option("Parts"), option("Wild")] };
    review(heldView(false, [parts, robots]));
    expect(document.querySelectorAll(".research-direction-choice")).toHaveLength(2);
    act(() => buttons("Choose Wild")[0]?.click());
    // The settled branch has left the view by now, but not the window.
    review(heldView(false, [robots]));
    expect(document.querySelectorAll(".research-direction-choice")).toHaveLength(2);
    expect(buttons("Chosen")[0]?.disabled).toBe(true);
    expect(buttons("Not taken")[0]?.disabled).toBe(true);
    expect(document.body.textContent).toContain("1 LEFT TO CHOOSE");
    act(() => buttons("Choose Yard")[0]?.click());
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("can be closed when opened early, but not when the review is due", () => {
    const onLater = vi.fn();
    review(heldView(true), onLater);
    act(() => buttons("Decide later")[0]?.click());
    expect(onLater).toHaveBeenCalledOnce();

    review(heldView(false));
    expect(buttons("Decide later")).toHaveLength(0);
    expect(document.body.textContent).toContain("before time goes on");
  });
});
