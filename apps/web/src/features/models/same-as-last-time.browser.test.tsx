import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import {
  createNewGame,
  formatGameWeekInText,
  seed128,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { ModelsWorkspace } from "./models-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

describe("forms that open on the last answers", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
    const state = structuredClone(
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
    ) as unknown as {
      run: { playerLabId: string };
      labs: Record<
        string,
        { models: { currentModelId?: string; commercialModelId?: string } }
      >;
      models: Record<
        string,
        { deployment: { policy: string; exposure: number; productisationRuns: object } }
      >;
    };
    const lab = state.labs[state.run.playerLabId];
    const model = state.models[lab?.models.currentModelId ?? ""];
    if (lab === undefined || model === undefined) throw new Error("fixture missing");
    delete lab.models.commercialModelId;
    model.deployment.policy = "internal-only";
    model.deployment.exposure = 0;
    model.deployment.productisationRuns = {};
    runtime = new BrowserGameRuntime(
      state as unknown as ConstructorParameters<typeof BrowserGameRuntime>[0],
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

  /** The real view, plus the record of an earlier run and an earlier launch. */
  function render(
    earlierIsBetterAndOnSale = false,
    models: (currentModelId: string) => Partial<GameView["models"]> = () => ({}),
  ): GameView {
    const view = runtime.getSnapshot().gameView;
    const current = view.models.cards.find(
      (card) => card.modelId === view.models.currentModelId,
    );
    if (current === undefined) throw new Error("fixture missing");
    const earlier = {
      ...current,
      modelId: "model:earlier",
      displayName: "Earlier-1",
      isCurrentModel: false,
      deployment: { ...current.deployment, policy: "open-api" as const },
    };
    const past = { status: "completed", createdAtTick: 0, majorProjectSlotsReserved: 1 };
    const projects = [
      {
        ...past,
        projectId: "p:1",
        kind: "training",
        training: {
          choice: { posture: "yolo", durationWeeks: 16, shareOfFreeCompute: 0.5 },
          committedTeraflops: view.compute.trainableTeraflops * 0.5,
        },
      },
      {
        ...past,
        projectId: "p:2",
        kind: "productisation",
        productisation: { modelId: "model:earlier", mode: "hardened" },
      },
    ] as unknown as GameView["facilities"]["projects"];
    const shown: GameView = {
      ...view,
      facilities: { ...view.facilities, projects },
      models: {
        ...view.models,
        cards: [
          ...view.models.cards,
          earlierIsBetterAndOnSale
            ? {
                ...earlier,
                frontierCapabilityEstimate: current.frontierCapabilityEstimate + 5,
              }
            : earlier,
        ],
        ...(earlierIsBetterAndOnSale ? { commercialModelId: "model:earlier" } : {}),
        ...models(current.modelId),
      },
    };
    act(() =>
      root.render(
        <ModelsWorkspace
          content={content}
          runtime={runtime}
          view={shown}
          onOpenAnomaly={() => undefined}
        />,
      ),
    );
    return shown;
  }

  function button(label: string): HTMLButtonElement {
    const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) => candidate.textContent.includes(label) && !candidate.disabled,
    );
    if (found === undefined) throw new Error(`No enabled button "${label}"`);
    return found;
  }

  it("sets up a new run like the last one", () => {
    const view = render();
    act(() => button("Configure training").click());
    expect(document.body.textContent).toContain("Set up like your last run.");
    expect(document.querySelector<HTMLSelectElement>("select")?.value).toBe("16");
    expect(
      document.querySelector<HTMLInputElement>("input[type=radio]:checked")?.value,
    ).toBe("yolo");
    const slider = document.querySelector<HTMLInputElement>("input[type=range]");
    expect(Number(slider?.value) / view.compute.trainableTeraflops).toBeCloseTo(0.5, 2);
  });

  it("says beside the button how the run is likely to go", () => {
    render();
    act(() => button("Configure training").click());
    const line = document.querySelector(".training-odds-line")?.textContent ?? "";
    expect(line).toMatch(/^Likely FC \S+–\S+ · /);
    expect(line).toMatch(/\d+% chance of a clean run · .+% chance of losing it$/);
  });

  it("doesn't press the player to launch a model that is worse than the one on sale", () => {
    render();
    expect(document.body.textContent).toContain("ACTION REQUIRED");
    render(true);
    expect(document.body.textContent).not.toContain("ACTION REQUIRED");
    expect(document.body.textContent).toContain(
      "scores below Earlier-1, which is on sale. You can leave it internal.",
    );
  });

  it("doesn't press for a launch that has to wait, or for one of a candidate", () => {
    render(false, () => ({ launchesReopenAtTick: 763 }));
    expect(document.body.textContent).not.toContain("ACTION REQUIRED");
    expect(document.body.textContent).toContain(
      `Launches open again in ${formatGameWeekInText(763)}.`,
    );
    const custody = runtime.getSnapshot().gameView.models.candidateCustody;
    const candidate = (gone: boolean) => (modelId: string) => ({
      candidateCustody: {
        ...custody,
        artifacts: [
          {
            modelId,
            gone,
            displayName: "GBT-1",
            lifecycle: "capability-qualified-latent-candidate",
            lifecycleLabel: "Held under guard",
            custodyLabel: "Held under guard",
            lineageLabel: "First of its line",
            firstCrossingFrontierCapability: 91,
            firstCrossingPriorPercent: 40,
            currentFrontierCapability: 91,
            containmentLoad: 4,
            isolated: true,
            maximumAccessEver: 1,
            currentAccess: 0,
            unresolvedAnomalyCount: 0,
            dismissedAnomalyCount: 0,
            record: [],
            strain: [],
            legalActions: [],
          },
        ] as unknown as typeof custody.artifacts,
      },
    });
    render(false, candidate(false));
    expect(document.body.textContent).not.toContain("ACTION REQUIRED");
    expect(document.body.textContent).toContain(
      "may be superintelligence. Every customer",
    );
  });

  it("says what a run leaves for research", () => {
    render();
    act(() => button("Configure training").click());
    const slider = document.querySelector<HTMLInputElement>("input[type=range]");
    if (slider === null) throw new Error("No slider");
    const commit = (share: number): void => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          slider,
          String(share * Number(slider.max)),
        );
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    commit(0.5);
    expect(document.body.textContent).toContain("% of the GPUs that it has now.");
    commit(1);
    expect(document.querySelector(".training-takes-gpus")?.textContent).toContain(
      "This takes every GPU.",
    );
  });

  it("offers the last launch plan, ready to authorise", () => {
    render();
    act(() => button("Configure launch").click());
    expect(document.body.textContent).toContain("The same plan as last time.");
    expect(document.body.textContent).toContain("Hardened productisation + Open API");
    expect(document.body.textContent).not.toContain("not chosen");
    expect(button("complete launch plan").disabled).toBe(false);
  });
});
