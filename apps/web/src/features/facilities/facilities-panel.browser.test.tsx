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

import { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { FacilitiesPanel, planNames } from "./facilities-panel.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

describe("the buildings still to come", () => {
  let mount: HTMLDivElement;
  let root: Root;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
    runtime = new BrowserGameRuntime(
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
      {
        scheduler: {
          now: () => 0,
          requestFrame: () => 1,
          cancelFrame: () => undefined,
        },
      },
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    mount.remove();
  });

  it("keeps a plan's picture off its words on a phone", async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(390, 844);
    shown({});
    const cards = [...mount.querySelectorAll(".facility-catalogue article")];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      const picture = card.querySelector(".facility-icon")!.getBoundingClientRect();
      const words = card.querySelector("h3")!.getBoundingClientRect();
      expect(words.left).toBeGreaterThan(picture.right);
    }
    await page.viewport(innerWidth, innerHeight);
  });

  function shown(facilities: Partial<GameView["facilities"]>): string {
    const view = runtime.getSnapshot().gameView;
    act(() =>
      root.render(
        <FacilitiesPanel
          view={{ ...view, facilities: { ...view.facilities, ...facilities } }}
          runtime={runtime}
        />,
      ),
    );
    return mount.textContent;
  }

  it("names them and says what opens them", () => {
    const text = shown({
      nextPlans: { opensAtCapability: 30, displayNames: ["Data Centre II", "Annexe"] },
    });
    expect(text).toContain(
      "Bigger buildings open when any lab's model reaches capability 30",
    );
    expect(text).toContain("Data Centre II and Annexe.");
    expect(text).not.toContain("you own everything there is to build");
  });

  it("says so when there is nothing left to build until then", () => {
    const text = shown({
      catalogue: [],
      nextPlans: {
        opensAtCapability: 78,
        opensWithHardware: "Rubin",
        displayNames: ["Data Centre IV"],
      },
    });
    expect(text).toContain(
      "Another building opens when any lab's model reaches capability 78 and Rubin hardware arrives",
    );
    expect(text).toContain("you own everything there is to build");
  });

  it("keeps a long list of names short", () => {
    expect(planNames(["A"])).toBe("A");
    expect(planNames(["A", "B", "C", "D"])).toBe("A, B, C and D");
    expect(planNames(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more");
  });
});
