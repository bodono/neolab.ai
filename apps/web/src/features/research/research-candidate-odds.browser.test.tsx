import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import {
  createNewGame,
  seed128,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit/baseline";

import "../../styles/game.css";
import { BrowserGameRuntime } from "../../runtime/index.ts";
import { ResearchWorkspace } from "./research-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

describe("superintelligence odds on the research page", () => {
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

  function show(candidateOdds?: GameView["research"]["candidateOdds"]): void {
    const { candidateOdds: _projected, ...research } =
      runtime.getSnapshot().gameView.research;
    const view: GameView = {
      ...runtime.getSnapshot().gameView,
      research: {
        ...research,
        ...(candidateOdds === undefined ? {} : { candidateOdds }),
      },
    };
    act(() =>
      root.render(
        <ResearchWorkspace
          runtime={runtime}
          view={view}
          onInspectResearcher={() => undefined}
          onInspectProgrammeLead={() => undefined}
          onOpenPeople={() => undefined}
          onOpenCompute={() => undefined}
          onOpenDirection={() => undefined}
        />,
      ),
    );
  }

  it("shows nothing until the lab is close to a candidate", () => {
    show();
    expect(document.querySelector(".research-posture-control.capability")).not.toBeNull();
    expect(document.querySelector(".research-candidate-odds")).toBeNull();
  });

  it.each([1280, 390, 320])("fits the capability panel at %i pixels", async (width) => {
    await page.viewport(width, 800);
    show({ runWeeks: 26, topResearchPercent: 61 });

    const note = document.querySelector<HTMLElement>(".research-candidate-odds");
    const panel = note?.closest<HTMLElement>(".research-posture-control.capability");
    expect(note?.textContent).toContain(
      "Too weak to qualify today, about 61% at level 100",
    );
    expect(note?.textContent).toContain("26-week normal run on your whole fleet");
    expect(note?.scrollWidth).toBeLessThanOrEqual(note?.clientWidth ?? 0);
    expect(note?.getBoundingClientRect().right).toBeLessThanOrEqual(
      panel?.getBoundingClientRect().right ?? 0,
    );
  });
});
