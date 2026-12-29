import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { VictoryDeploymentExperience } from "./victory-deployment-experience.tsx";

vi.mock("../../audio/audio-control.tsx", () => ({ AudioControl: () => null }));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function activeBase() {
  return {
    active: true,
    stage: "rollout",
    stageLabel: "EXECUTION · The route is live",
    crisisStartedAtTick: 80,
    weeksInCrisis: 24,
    candidate: {
      modelId: "model:aquarius-9",
      displayName: "Aquarius-9",
      accessLevel: 3,
      accessLabel: "Access 3 of 5",
      genuineChance: {
        minimumPercent: 22,
        maximumPercent: 47,
        label: "22–47%",
        proofCount: 1,
      },
      safety: {
        headline: "Incomplete",
        measured: [],
        untested: ["Deceptive intent"],
        caught: [],
      },
    },
    capacity: { maximumProjects: 2, activeProjects: 0, availableProjects: 2 },
    clocks: [],
    commandRail: {
      deployNow: {
        available: true,
        confirmationPhrase: "DEPLOY Aquarius-9",
        blockers: [],
        warning: "Zero preparation weeks.",
      },
      retirement: {
        available: true,
        blockers: [],
        procedures: [],
        dispositions: [],
        quotes: [],
      },
    },
    maxClockSpeed: "paused",
  } as const;
}

function deploymentView(): GameView {
  return {
    meta: { tick: 104 },
    identity: { labId: "lab:player" },
    race: {
      candidateName: "Aquarius-9",
      launch: { kind: "ready", label: "Ready now", weeks: 0, detail: "" },
      rivals: [
        {
          labId: "lab:x",
          labName: "xMind",
          estimateLabel: "4–9 weeks",
          timing: "in 4–9 weeks",
          urgency: "urgent",
        },
        { labId: "lab:y", labName: "ClopenAI", timing: "in two weeks or less" },
      ],
      rivalsWithoutCandidate: ["Humanic"],
      position: "close",
      headline: "Too close to call.",
      wouldReact: { withdrawal: "Your rivals would slow down." },
    },
    endgame: {
      ...activeBase(),
      clocks: [
        {
          kind: "rival",
          label: "Rival window",
          estimateRangeWeeks: [4, 9],
          estimateLabel: "4–9 weeks",
          urgency: "urgent",
          confidence: "medium",
        },
        {
          kind: "political",
          label: "Political window",
          estimateRangeWeeks: [12, 25],
          estimateLabel: "12–25 weeks",
          urgency: "watch",
          confidence: "low",
        },
        {
          kind: "financial",
          label: "Financial window",
          estimateRangeWeeks: [],
          estimateLabel: "Cashflow currently self-sustaining",
          urgency: "stable",
          confidence: "high",
        },
      ],
      stageActions: {
        kind: "rollout",
        deploymentModeName: "Guarded public demonstration",
        controlRisk: {
          lowest: "low",
          highest: "severe",
          label: "Low to severe",
          traitsMeasured: 1,
          traitsTotal: 4,
        },
        prosperityProgrammeName: "Medicine and biological discovery",
        prosperityReadiness: 84,
        currentBeat: "settlement",
        completedBeats: [
          "authorisation",
          "first-operation",
          "stress-collision",
          "demonstration",
          "settlement",
        ],
        elapsedWeeks: 12,
        remainingWeeks: 0,
        totalWeeks: 12,
        progressPercent: 100,
        awaitingDecision: true,
        options: [],
        gateResults: [
          {
            gate: "settlement",
            result: "durable-settlement",
            resolvedAtTick: 104,
            visibleFactors: [],
          },
        ],
      },
    },
  } as unknown as GameView;
}

function waitingView(revealedCount = 1): GameView {
  const allCallouts = [
    {
      id: "control",
      label: "CONTROL",
      result: "Human authority remains effective.",
      tone: "stable" as const,
    },
    {
      id: "capability",
      label: "CAPABILITY",
      result: "The system is a genuine superintelligence.",
      tone: "stable" as const,
    },
  ];
  return {
    meta: { tick: 104 },
    identity: { labId: "lab:player" },
    endgame: {
      ...activeBase(),
      stage: "world-waiting",
      stageLabel: "THE WORLD IS WAITING",
      stageActions: {
        kind: "world-waiting",
        title: "The world is waiting",
        transmittedAtTick: 104,
        revealedCallouts: allCallouts.slice(0, revealedCount),
        revealedCount,
        totalCalloutCount: 5,
        allCalloutsRevealed: revealedCount === 5,
      },
    },
  } as unknown as GameView;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.bind(input);
  if (setter === undefined) throw new Error("HTML input value setter unavailable");
  act(() => {
    setter(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("VictoryDeploymentExperience in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = "<main id='game'></main><div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({ matches: true })),
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it("requires the exact typed deployment order after the prepared rollout", () => {
    const dispatch = vi.fn();
    const runtime = {
      dispatch,
      pause: vi.fn(),
      validate: vi.fn(() => ({ ok: true, preview: { summary: "ready" } })),
    } as unknown as BrowserGameRuntime;

    act(() =>
      root.render(
        <VictoryDeploymentExperience view={deploymentView()} runtime={runtime} />,
      ),
    );
    expect(document.body.textContent).toContain("The last decision is still yours");
    const answers = document.querySelector(".four-answers")?.textContent;
    expect(answers).toContain("Is it real?22–47%");
    expect(answers).toContain("Never tested: deceptive intent.");
    expect(answers).toContain("Can we stop it?");
    expect(answers).toContain("How close are the rivals?4–9 weeksxMind's next launch.");

    const open = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Open final deployment command",
    );
    const orderWindow = document.querySelector<HTMLElement>(
      ".victory-deployment-experience",
    );
    if (orderWindow === null) throw new Error("No order window");
    orderWindow.style.cssText = "height: 200px; overflow: auto;";
    orderWindow.scrollTop = 9999;
    expect(orderWindow.scrollTop).toBeGreaterThan(0);
    act(() => open?.click());
    expect(orderWindow.scrollTop).toBe(0);
    expect(document.body.textContent).toContain("Deploy Aquarius-9.");
    expect(document.body.textContent).not.toContain("Deploy the superintelligence.");
    expect(document.body.textContent).toContain("FINAL ORDER STATUS");
    expect(document.body.textContent).toContain("Clocks held for transmission");
    expect(document.body.textContent).toContain(
      "No incremental time, cash, or Aura cost",
    );
    expect(
      document.querySelectorAll(".victory-deployment-context dl > div"),
    ).toHaveLength(5);
    expect(document.body.textContent).toContain("Cashflow currently self-sustaining");
    // Every rival by name, in place of one nameless window.
    expect(document.body.textContent).toContain("xMind could launchin 4–9 weeks");
    expect(document.body.textContent).toContain(
      "ClopenAI could launchin two weeks or less",
    );
    expect(document.body.textContent).not.toContain("Rival window");
    expect(document.querySelector(".control-risk-note")?.textContent).toContain(
      "Low to severe risk",
    );

    const deploy = document.querySelector<HTMLButtonElement>(
      "[data-testid='deploy-superintelligence']",
    )!;
    expect(deploy.disabled).toBe(true);
    setInputValue(
      document.querySelector<HTMLInputElement>(".victory-command-input input")!,
      "DEPLOY Aquarius-9",
    );
    expect(deploy.disabled).toBe(false);
    act(() => deploy.click());

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "transmit-deployment",
        modelId: "model:aquarius-9",
        confirmationText: "DEPLOY Aquarius-9",
      }),
    );
  });

  it("renders only the revealed callout prefix and advances it mechanically", async () => {
    vi.useFakeTimers();
    const dispatch = vi.fn();
    const runtime = {
      dispatch,
      pause: vi.fn(),
      validate: vi.fn(() => ({ ok: true, preview: { summary: "advance" } })),
    } as unknown as BrowserGameRuntime;

    act(() =>
      root.render(
        <VictoryDeploymentExperience view={waitingView(1)} runtime={runtime} />,
      ),
    );

    expect(document.body.textContent).toContain("Human authority remains effective");
    expect(document.body.textContent).not.toContain("genuine superintelligence");
    expect(document.body.textContent).not.toContain("selectedEndingId");

    await act(async () => vi.advanceTimersByTimeAsync(301));
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "advance-world-waiting" }),
    );
  });

  it("still lets the player retire the candidate at the last decision", () => {
    const dispatch = vi.fn();
    const runtime = {
      dispatch,
      pause: vi.fn(),
      validate: vi.fn(() => ({ ok: true, preview: { summary: "ready" } })),
    } as unknown as BrowserGameRuntime;
    const view = structuredClone(deploymentView()) as unknown as {
      endgame: { commandRail: { retirement: Record<string, unknown> } };
    };
    view.endgame.commandRail.retirement = {
      available: true,
      blockers: [],
      confirmationPhrase: "RETIRE Aquarius-9",
      procedures: [
        {
          id: "staged-isolated-shutdown",
          displayName: "Staged isolated shutdown",
          description: "Withdraw access in stages.",
        },
      ],
      dispositions: [
        {
          id: "destroy-all-weights",
          displayName: "Destroy all weights",
          description: "Keep nothing of the model.",
        },
      ],
      quotes: [
        {
          procedureId: "staged-isolated-shutdown",
          archiveDisposition: "destroy-all-weights",
          cooperationRisk: "Moderate",
          containmentRisk: "Low",
          persistenceRisk: "Low",
          warnings: [],
          blockers: [],
        },
      ],
    };
    act(() =>
      root.render(
        <VictoryDeploymentExperience
          view={view as unknown as GameView}
          runtime={runtime}
        />,
      ),
    );
    const press = (label: string): void => {
      const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
        (candidate) => candidate.textContent?.trim() === label,
      );
      if (button === undefined) throw new Error(`Missing button ${label}`);
      act(() => button.click());
    };

    press("Retire the candidate instead");
    expect(document.body.textContent).toContain("Retire Aquarius-9");
    expect(document.body.textContent).toContain("THE RACE Your rivals would slow down.");
    press("Close");
    expect(document.body.textContent).toContain("The last decision is still yours");
    expect(dispatch).not.toHaveBeenCalled();

    press("Retire the candidate instead");
    press("Review irreversible command");
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: "configure-candidate-retirement",
        modelId: "model:aquarius-9",
      }),
    );
    setInputValue(
      document.querySelector<HTMLInputElement>(
        ".candidate-retirement-transmission input",
      )!,
      "RETIRE Aquarius-9",
    );
    press("Transmit RETIRE order");
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: "transmit-candidate-retirement",
        modelId: "model:aquarius-9",
        confirmationText: "RETIRE Aquarius-9",
      }),
    );
  });
});
