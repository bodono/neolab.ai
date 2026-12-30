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
import { withBaselineModels, withTwoLeads } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { ResearcherDossierDialog } from "./people-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

describe("two leads who change places", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    const first = (record: Readonly<Record<string, unknown>>): string =>
      Object.keys(record)[0] ?? "";
    runtime = new BrowserGameRuntime(
      withTwoLeads(
        withBaselineModels(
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
        ),
      ),
      content,
      {
        scheduler: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined },
      },
    );
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    mount.remove();
  });

  const show = (change: (view: GameView) => GameView = (view) => view): void => {
    const view = change(runtime.getView());
    const [star] = view.people.roster;
    act(() =>
      root.render(
        <ResearcherDossierDialog
          key={view.meta.tick}
          runtime={runtime}
          view={view}
          researcher={star!}
          onClose={vi.fn()}
          onDismissed={vi.fn()}
        />,
      ),
    );
  };
  const panel = (): HTMLElement =>
    mount.querySelector<HTMLElement>(".dossier-assignment-panel")!;
  const choose = (label: string): void => {
    const select = panel().querySelector("select")!;
    const option = [...select.options].find((entry) => entry.text.includes(label))!;
    act(() => {
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("says who has the field now and where they go, and does it in one press", () => {
    show();
    const [one, two] = runtime.getView().people.roster;
    if (one?.assignment === undefined || two?.assignment === undefined) {
      throw new Error("Two leads are needed");
    }
    choose(`${two.displayName} leads it`);
    expect(panel().textContent).toContain(`${two.displayName} leads it now.`);
    expect(panel().textContent).toContain(
      `The two change places: ${two.displayName} gets ${one.assignment.label.replace("Lead · ", "")} (skill `,
    );
    const button = [...panel().querySelectorAll("button")].find(
      ({ textContent }) => textContent === "Change places",
    );
    act(() => button?.click());
    const after = runtime.getView().people.roster;
    const fieldOf = (id: string): string | undefined =>
      after.find(({ researcherId }) => researcherId === id)?.assignment?.label;
    expect(fieldOf(one.researcherId)).toBe(two.assignment.label);
    expect(fieldOf(two.researcherId)).toBe(one.assignment.label);
    expect(mount.querySelector(".dossier-notice")?.textContent).toBe(
      `${one.displayName} and ${two.displayName} have changed places.`,
    );
  });

  it("marks the fields that have nothing left to find", () => {
    show((view) => ({
      ...view,
      research: {
        ...view.research,
        capabilityDomains: view.research.capabilityDomains.map((field, index) =>
          index === 0 ? { ...field, level: 100 } : field,
        ),
      },
    }));
    const texts = [...panel().querySelectorAll("option")].map(({ text }) => text);
    expect(texts.filter((text) => text.includes("finished"))).toHaveLength(1);
  });
});
