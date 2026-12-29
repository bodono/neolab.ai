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

import { trainingCommand } from "../../app/command-builders.ts";
import { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { buildAdvisoryRecommendations } from "../advisory/advisory-board.tsx";
import { ModelsWorkspace } from "./models-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();
// It needs no other building first, so it can hold its place in the queue.
const BUILDING = "base:facility.headquarters-1";

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

describe("a training run stuck behind a big building", () => {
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
      labs: Record<string, { projects: { projectIds: string[] } }>;
      projects: Record<string, object>;
    };
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("fixture missing");
    // One slot is busy, and the building at the front keeps the other for itself.
    for (const [name, slots, status] of [
      ["running", 1, "active"],
      ["fusion", 2, "queued"],
    ] as const) {
      const id = `run:project:${name}`;
      state.projects[id] = {
        id,
        ownerLabId: state.run.playerLabId,
        definitionId: BUILDING,
        kind: "construction",
        status,
        createdAt: 0,
        ...(status === "active" ? { startedAt: 0 } : {}),
        // Too short a wait to fit the run in before the building can start.
        expectedDurationWeeks: 6,
        progress: 0,
        reservations: { majorProjectSlots: slots },
        assignedResearcherIds: [],
        completionOrder: lab.projects.projectIds.length,
        payload: {
          kind: "construction",
          facilityDefinitionId: BUILDING,
          upfrontCostMillions: 12,
        },
      };
      lab.projects.projectIds.push(id);
    }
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

  function show(): void {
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

  const trainingRun = (): GameView["facilities"]["projects"][number] | undefined =>
    runtime
      .getSnapshot()
      .gameView.facilities.projects.find((project) => project.kind === "training");

  it("says what the run waits for, and starts it with one press", () => {
    const view = runtime.getSnapshot().gameView;
    const parentModelId = view.models.currentModelId;
    if (parentModelId === undefined) throw new Error("fixture missing");
    runtime.dispatch(
      trainingCommand(view, {
        parentModelId: parentModelId as NonNullable<
          Parameters<typeof trainingCommand>[1]["parentModelId"]
        >,
        posture: "normal",
        durationWeeks: 8,
        committedTeraflops: view.compute.trainableTeraflops / 2,
      }),
    );
    expect(trainingRun()?.status).toBe("queued");
    const advice = (): readonly string[] =>
      buildAdvisoryRecommendations(runtime.getSnapshot().gameView, true).map(
        (item) => item.id,
      );
    expect(advice()).toContain("stuck-training");
    show();
    const card = mount.querySelector(".model-command-card.training");
    expect(card?.textContent).toContain("is queued, waiting for");
    expect(card?.textContent).toMatch(/to start first; starts in about \d+ weeks?\./);
    const first = card?.querySelector("button");
    expect(first?.textContent).toBe("Let it go first");
    act(() => first?.click());
    expect(trainingRun()?.status).toBe("active");
    expect(advice()).not.toContain("stuck-training");
    show();
    expect(card?.textContent).toContain("is active.");
    expect(first?.textContent).toBe("View active run");
  });
});
