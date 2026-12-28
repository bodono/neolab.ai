import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { AgiWorkspace } from "./agi-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function rung(level: number, safetyTone: string, currentLevel: number): object {
  return {
    level,
    displayName: `Rung ${String(level)}`,
    safetyTone,
    unlockCapability: 10,
    unlocked: true,
    available: true,
    current: level === currentLevel,
    blockers: [],
    exposedSystems: ["Laptops"],
    safetyLabel: "Something could go wrong.",
    costLabel: "No cost",
    maximumResearchMultiplier: 1.2,
    currentResearchMultiplier: 1.1,
    evidenceQualityBonus: 0,
    fullAccelerationCapability: 90,
  };
}

function viewAt(currentLevel: number, promisedLevel?: number): GameView {
  const access = { level: promisedLevel, text: "That breaks your promise." };
  return {
    politics: {
      office: promisedLevel === undefined ? {} : { promise: { warnings: { access } } },
    },
    meta: { tick: 12, labMaturity: { features: ["autonomy"] } },
    identity: { labId: "run:lab:player" },
    facilities: { projects: [] },
    models: {
      candidateProgramme: { components: [], capabilityFloorLabel: "88+" },
      autonomy: {
        currentLevel,
        currentLevelName: `Rung ${String(currentLevel)}`,
        currentModelDisplayName: "Maude-12",
        benefitLabel: "Some",
        riskLabel: "Some",
        detectionLabel: "High",
        costLabel: "None",
        ignoredEscalations: 0,
        escapedWeights: false,
        levels: ["contained", "watchful", "elevated", "high"].map((tone, level) =>
          rung(level, tone, currentLevel),
        ),
        incidents: [],
      },
    },
  } as unknown as GameView;
}

describe("the access ladder", () => {
  let root: Root;
  let mount: HTMLDivElement;
  const dispatch = vi.fn();
  const runtime = {
    dispatch,
    validate: () => ({ ok: true, errors: [] }),
  } as unknown as BrowserGameRuntime;

  beforeEach(() => {
    dispatch.mockClear();
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
  });

  function show(currentLevel: number, promisedLevel?: number): void {
    act(() => {
      root.render(
        <AgiWorkspace runtime={runtime} view={viewAt(currentLevel, promisedLevel)} />,
      );
    });
  }
  function press(label: string): void {
    const button = [...mount.querySelectorAll("button")].find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    if (button === undefined) throw new Error(`No button: ${label}`);
    act(() => button.click());
  }

  it("asks once before it hands over the higher levels", () => {
    show(1);
    press("Grant level 3 access");
    expect(dispatch).not.toHaveBeenCalled();
    expect(mount.textContent).toContain("Maude-12 gets this at once.");
    press("Not yet");
    expect(dispatch).not.toHaveBeenCalled();
    expect(mount.textContent).not.toContain("Maude-12 gets this at once.");

    press("Grant level 2 access");
    press("Hand over the keys");
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0]?.[0]).toMatchObject({
      kind: "set-model-autonomy",
      level: 2,
    });
  });

  it("says which levels would break a promise to give no more", () => {
    show(1);
    expect(mount.textContent).not.toContain("That breaks your promise.");
    show(1, 1);
    const warned = [...mount.querySelectorAll(".autonomy-rung")].map((shown) =>
      shown.textContent?.includes("That breaks your promise."),
    );
    expect(warned).toEqual([false, false, true, true]);
  });

  it("does not ask about the first level, or about taking access away", () => {
    show(0);
    press("Grant level 1 access");
    expect(dispatch).toHaveBeenCalledOnce();
    show(3);
    press("Reduce to this level");
    expect(dispatch).toHaveBeenCalledTimes(2);
  });
});
