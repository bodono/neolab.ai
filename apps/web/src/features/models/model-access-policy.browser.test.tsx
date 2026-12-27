import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import { createNewGame, seed128, type NewGameConfig } from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import { ModelsWorkspace } from "./models-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type ScenarioState = ReturnType<typeof createNewGame>;

const content = loadBrowserCompiledContent();

function firstId<T>(record: Readonly<Record<string, T>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

/** A lab whose model finished release engineering but was kept internal. */
function preparedInternalState(): ScenarioState {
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
  model.deployment.productisationRuns = { normal: 1 };
  return state as unknown as ScenarioState;
}

describe("access policy of a prepared model in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
    runtime = new BrowserGameRuntime(preparedInternalState(), content, {
      scheduler: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    document.body.replaceChildren();
  });

  function render(): void {
    act(() =>
      root.render(
        <ModelsWorkspace
          content={content}
          runtime={runtime}
          view={runtime.getSnapshot().gameView}
          onOpenAnomaly={() => undefined}
        />,
      ),
    );
  }

  function press(label: string): void {
    const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) =>
        candidate.textContent?.includes(label) === true && !candidate.disabled,
    );
    if (button === undefined) throw new Error(`No enabled button "${label}"`);
    act(() => button.click());
  }

  function policy(): string | undefined {
    const { models } = runtime.getSnapshot().gameView;
    return models.cards.find((card) => card.modelId === models.currentModelId)?.deployment
      .policy;
  }

  it("launches a model that was first kept internal, then withdraws it", () => {
    render();
    press("Choose access policy");
    expect(document.body.textContent).toContain("Release engineering is complete");
    expect(document.body.textContent).not.toContain("Locked with authorised plan");
    expect(document.body.textContent).not.toContain("STEP 2 OF 2");
    press("Launch with this access");
    expect(policy()).toMatch(/-api$/);

    render();
    press("Change access policy");
    press("Withdraw to internal");
    expect(policy()).toBe("internal-only");
  });

  it("shows the launch window at once when another screen asks for it", () => {
    const shown = vi.fn();
    act(() =>
      root.render(
        <ModelsWorkspace
          content={content}
          launchRequested
          onLaunchShown={shown}
          runtime={runtime}
          view={runtime.getSnapshot().gameView}
          onOpenAnomaly={() => undefined}
        />,
      ),
    );
    expect(document.querySelector("[role=dialog]")?.textContent).toContain(
      "LAUNCH CONTROL",
    );
    expect(shown).toHaveBeenCalledOnce();
  });

  it("asks again before releasing the weights for good", () => {
    render();
    press("Choose access policy");
    press("Release the weights…");
    expect(policy()).toBe("internal-only");
    render();
    press("Confirm: release the weights permanently");
    expect(policy()).toBe("weights-release");
  });
});
