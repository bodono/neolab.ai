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
import { ResearchDirectionDialog, ResearchWorkspace } from "./research-workspace.tsx";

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

describe("research decisions held during a crisis", () => {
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

  function heldView(labBusinessHeld: boolean): GameView {
    const view = runtime.getSnapshot().gameView;
    return {
      ...view,
      meta: { ...view.meta, labBusinessHeld },
      research: {
        ...view.research,
        papers: [paper],
        pendingGenericAdvances: [direction],
        pendingPublicationPaperIds: [paper.paperId],
      },
    };
  }

  function show(labBusinessHeld: boolean): ReturnType<typeof vi.fn> {
    const onOpenDirection = vi.fn();
    act(() =>
      root.render(
        <ResearchWorkspace
          runtime={runtime}
          view={heldView(labBusinessHeld)}
          onInspectResearcher={() => undefined}
          onInspectProgrammeLead={() => undefined}
          onOpenPeople={() => undefined}
          onOpenCompute={() => undefined}
          onOpenDirection={onOpenDirection}
        />,
      ),
    );
    return onOpenDirection;
  }

  it("lists them on the Research page, where each can still be settled", () => {
    const onOpenDirection = show(true);
    const panel = document.querySelector(".held-research");
    expect(panel?.querySelectorAll("li")).toHaveLength(2);
    expect(panel?.textContent).toContain("Architectures: choose a direction");
    expect(panel?.textContent).toContain(paper.title);
    act(() => panel?.querySelector("button")?.click());
    expect(onOpenDirection).toHaveBeenCalledWith(direction);
  });

  it("has no such list in ordinary weeks, when they open their own windows", () => {
    show(false);
    expect(document.querySelector(".held-research")).toBeNull();
  });

  it("offers to stop asking while the programme has more branches to come", () => {
    const dispatch = vi.spyOn(runtime, "dispatch").mockReturnValue(undefined as never);
    vi.spyOn(runtime, "validate").mockReturnValue({ ok: true } as never);
    const render = (laterLabel?: string) =>
      act(() =>
        root.render(
          <ResearchDirectionDialog
            advance={{
              ...direction,
              options: [
                {
                  optionId: "base:advance.architectures.20.cleaner-blocks",
                  name: "Component Library",
                  description: "",
                  effectLabels: ["Architectures research speed +25%"],
                  ...(laterLabel === undefined ? {} : { laterLabel }),
                },
              ],
            }}
            pendingCount={1}
            runtime={runtime}
            view={heldView(false)}
          />,
        ),
      );
    render("level 40 +35%");
    expect(document.body.textContent).toContain("Later on this path: level 40 +35%");
    act(() => document.querySelector<HTMLInputElement>("input[type=checkbox]")?.click());
    act(() => document.querySelector<HTMLButtonElement>("button.primary")?.click());
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "choose-generic-advance", keepToPath: true }),
    );

    render();
    expect(document.querySelector("input[type=checkbox]")).toBeNull();
    act(() => document.querySelector<HTMLButtonElement>("button.primary")?.click());
    expect(dispatch.mock.lastCall?.[0]).not.toHaveProperty("keepToPath");
  });

  it("lets a held direction be put off again, but not an ordinary one", () => {
    const onLater = vi.fn();
    const render = (later: boolean) =>
      act(() =>
        root.render(
          <ResearchDirectionDialog
            advance={direction}
            pendingCount={1}
            runtime={runtime}
            view={heldView(later)}
            {...(later ? { onLater } : {})}
          />,
        ),
      );
    render(true);
    const decideLater = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Decide later",
    );
    act(() => decideLater?.click());
    expect(onLater).toHaveBeenCalledOnce();

    render(false);
    expect(document.body.textContent).not.toContain("Decide later");
    expect(document.body.textContent).toContain("before time advances");
  });
});
