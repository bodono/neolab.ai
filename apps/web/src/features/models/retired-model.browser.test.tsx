import { act } from "react";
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

/** "released" is a destroyed model whose weights were already public. */
type Retirement =
  NonNullable<GameView["models"]["cards"][number]["retiredAs"]> | "released";

/** The lab's only model, plus the same card again as an older one if wanted. */
function withRetiredModel(view: GameView, keepOlder: boolean, how: Retirement): GameView {
  const { currentModelId: _gone, ...models } = view.models;
  const only = models.cards[0];
  if (only === undefined) throw new Error("Baseline model missing");
  const retired = {
    ...only,
    displayName: "Gone-9",
    isCurrentModel: false,
    retiredAs: how === "released" ? ("destroyed" as const) : how,
    deployment: { ...only.deployment, irreversible: how === "released" },
    trainingParentEligible: false,
  };
  if (!keepOlder) return { ...view, models: { ...models, cards: [retired] } };
  const older = { ...only, modelId: "model:older", displayName: "Kept-8" };
  return {
    ...view,
    models: { ...models, currentModelId: older.modelId, cards: [older, retired] },
  };
}

const LABELS: Readonly<Record<Retirement, string>> = {
  destroyed: "weights destroyed",
  sealed: "sealed in an archive",
  released: "lab copies destroyed, weights still public",
};

describe.each(["destroyed", "sealed", "released"] as const)(
  "Models page after a model is %s",
  (how) => {
    let root: Root;
    let runtime: BrowserGameRuntime | undefined;

    beforeEach(() => {
      document.body.innerHTML = "<div id='mount'></div>";
      root = createRoot(document.querySelector<HTMLDivElement>("#mount")!);
    });

    afterEach(() => {
      act(() => root.unmount());
      runtime?.dispose();
      document.body.replaceChildren();
    });

    function open(
      keepOlder: boolean,
      workspaceMode: "models" | "evaluations" = "models",
    ): string {
      runtime = new BrowserGameRuntime(
        withBaselineModels(
          createNewGame(
            {
              seed: seed128("0123456789abcdef0123456789abcdef"),
              difficultyId: firstId(
                content.difficulties,
              ) as NewGameConfig["difficultyId"],
              leaderId: firstId(content.leaders) as NewGameConfig["leaderId"],
              mandateId: firstId(content.mandates) as NewGameConfig["mandateId"],
            },
            content,
          ),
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
      const opened = runtime;
      const view = withRetiredModel(opened.getSnapshot().gameView, keepOlder, how);
      const retired = view.models.cards.at(-1);
      if (retired === undefined) throw new Error("Retired card missing");
      act(() =>
        root.render(
          <ModelsWorkspace
            content={content}
            runtime={opened}
            view={view}
            onOpenAnomaly={() => undefined}
            requestedModelId={retired.modelId}
            workspaceMode={workspaceMode}
          />,
        ),
      );
      return document.querySelector<HTMLDivElement>("#mount")!.innerText;
    }

    it("offers a fresh start, not a launch, when no other model is left", () => {
      const text = open(false);
      expect(text).toContain("NO MODEL IN SERVICE");
      expect(text).toContain("Train a new model");
      expect(text).toContain(`${LABELS[how]}, records kept`);
      expect(text).not.toContain("Train a successor");
      expect(text).not.toContain("Prepare & launch");
      expect(text).not.toContain("launch path");
    });

    it("works on the current model even when asked to open the retired one", () => {
      const text = open(true);
      expect(text).toContain("WORKING ON · Kept-8");
      expect(text).toContain("Train a successor while keeping Kept-8.");
      expect(text).toContain("Parent: Kept-8 · retained after training");
      expect(text).toContain("Kept-8 launch path");
      expect(text).not.toContain("Gone-9 launch path");
    });

    it("keeps the dossier readable but offers no tests on it", () => {
      const text = open(true, "evaluations");
      expect(text).toContain("WORKING ON · Gone-9 · RECORDS ONLY");
      expect(text).toContain(`${LABELS[how].toUpperCase()} // RECORDS ONLY`);
      expect(text).toContain(
        how === "released" ? "· LAB COPIES DESTROYED" : `· ${how.toUpperCase()}`,
      );
      expect(text).not.toContain("Run evaluations");
    });
  },
);
