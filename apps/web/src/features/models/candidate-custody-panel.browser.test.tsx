import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";
import "../../styles/game.css";
import { CandidateCustodyPanel } from "./models-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type CandidateCustody = GameView["models"]["candidateCustody"];

const custody = {
  usedContainment: 11,
  maximumContainment: 8,
  overloaded: true,
  overload: 3,
  artifacts: [
    {
      modelId: "model:aquarius-9",
      displayName: "Aquarius-9 Extended Verification and Deliberately Long Artifact Name",
      lineageLabel: "Independent training lineage",
      lifecycle: "active-hazard",
      lifecycleLabel: "Active hazard",
      custodyLabel: "Active weights · exposed",
      firstCrossingFrontierCapability: 92,
      firstCrossingPriorPercent: 20,
      currentFrontierCapability: 97,
      containmentLoad: 7,
      isolated: false,
      maximumAccessEver: 5,
      currentAccess: 3,
      unresolvedAnomalyCount: 2,
      dismissedAnomalyCount: 1,
      record: [
        "It tried to make a copy of itself.",
        "Warnings about its corrigibility and deceptive intent were real.",
      ],
      strain: ["The model has access level 3 of 5. Each level down helps."],
      gone: false,
      activeSignal: {
        incidentClass: "credential-access",
        kind: "active-incident",
        triggeredAtTick: 104,
      },
      legalActions: [
        "inspect",
        "evaluate",
        "isolate",
        "review-incident",
        "retire",
        "nominate",
      ],
      retirement: {
        confirmationPhrase:
          "RETIRE Aquarius-9 Extended Verification and Deliberately Long Artifact Name",
        procedures: [],
        dispositions: [],
        quotes: [],
      },
      incidentReview: {
        evaluationQuality: 84,
        practicalControl: 78,
        securityPosture: 92,
        preparedness: 86.2,
        requiredPreparedness: 70,
        cashCostMillions: 2_000,
        auraCost: 12,
        closedBy: "review",
        containmentLoadRemoved: 0,
        blockers: [],
      },
      superintelligenceTruth: "ONTIC-GENUINE",
    },
    {
      modelId: "model:aquarius-8",
      displayName: "Aquarius-8",
      lineageLabel: "Derived from Aquarius-7",
      lifecycle: "verified-isolated-archive",
      lifecycleLabel: "Verified isolated archive",
      custodyLabel: "Verified isolated archive",
      firstCrossingFrontierCapability: 89,
      firstCrossingPriorPercent: 1,
      currentFrontierCapability: 91,
      containmentLoad: 4,
      isolated: true,
      maximumAccessEver: 1,
      currentAccess: 0,
      unresolvedAnomalyCount: 0,
      dismissedAnomalyCount: 0,
      record: [],
      strain: [],
      gone: false,
      lastReviewedSignal: {
        incidentClass: "storage-controller-drift",
        outcome: "benign-operational-cause",
        triggeredAtTick: 101,
        resolvedAtTick: 102,
      },
      legalActions: ["inspect", "evaluate"],
      superintelligenceTruth: "ONTIC-NOT-GENUINE",
    },
  ],
} as unknown as CandidateCustody;

describe("CandidateCustodyPanel in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("renders grave custody state without exposing hidden lineage truth", () => {
    const onInspect = vi.fn();
    const onEvaluate = vi.fn();
    const onIsolate = vi.fn();
    const onNominate = vi.fn();
    const onResolveIncident = vi.fn();
    const onRetire = vi.fn();
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={custody}
          formalProgrammeReady={true}
          onEvaluate={onEvaluate}
          onIsolate={onIsolate}
          onInspect={onInspect}
          onNominate={onNominate}
          onResolveIncident={onResolveIncident}
          onRetire={onRetire}
          selectedModelId="model:aquarius-9"
        />,
      ),
    );

    const panel = document.querySelector<HTMLElement>(".candidate-custody-panel")!;
    expect(panel.classList.contains("capacity-critical")).toBe(true);
    expect(panel.textContent).toContain("Models strong enough to be the one");
    expect(panel.textContent).toContain("Strong enough is not the same as real.");
    expect(panel.textContent).toContain("Nominating one takes all four AGI works.");
    expect(panel.textContent).toContain("OVER CAPACITY BY 3.0");
    expect(panel.textContent).not.toContain("ONTIC-GENUINE");
    expect(panel.textContent).not.toContain("ONTIC-NOT-GENUINE");

    expect(document.querySelectorAll(".candidate-custody-card")).toHaveLength(2);
    expect(
      document.querySelector(".candidate-custody-card.tone-critical"),
    ).not.toBeNull();
    expect(
      document.querySelector(".candidate-custody-card.tone-false-alarm"),
    ).not.toBeNull();
    expect(
      document.querySelectorAll(".candidate-custody-signal[role='alert']"),
    ).toHaveLength(1);
    expect(
      document.querySelectorAll(".candidate-custody-signal.reviewed[role='status']"),
    ).toHaveLength(1);
    expect(panel.textContent).toContain(
      "this resolves the signal, not the candidate's safety",
    );
    expect(panel.textContent).toContain("CHANCE THIS IS REAL SUPERINTELLIGENCE");
    expect(panel.textContent).toContain(
      "Set when this lineage first qualified, at frontier capability 92",
    );
    expect(panel.textContent).toContain("Later capability does not change it");
    expect(panel.textContent).toContain("Dismissed warnings");
    expect(panel.textContent).toContain("CONTAINMENT REVIEW · NO LUCK INVOLVED");
    expect(panel.textContent).toContain("Preparedness 86.2 / 70.0");
    expect(panel.textContent).toContain("$2B · 12 Aura");
    const dismissedSignals = [...panel.querySelectorAll(".candidate-custody-facts div")]
      .find((fact) => fact.querySelector("dt")?.textContent === "Dismissed warnings")
      ?.querySelector("dd")?.textContent;
    expect(dismissedSignals).toBe("1");

    const buttons = [...panel.querySelectorAll<HTMLButtonElement>("button")];
    const inspect = buttons.find((button) => button.textContent === "Look at the model");
    const evaluate = buttons.find((button) => button.textContent === "Review evidence");
    const isolate = buttons.find((button) => button.textContent === "Emergency isolate");
    const retire = buttons.find((button) => button.textContent === "Shut it down…");
    const resolveIncident = buttons.find(
      (button) => button.textContent === "Resolve containment signal",
    );
    const nominate = buttons.find(
      (button) => button.textContent?.startsWith("Nominate ") === true,
    );
    act(() => inspect?.click());
    act(() => evaluate?.click());
    act(() => isolate?.click());
    act(() => retire?.click());
    act(() => resolveIncident?.click());
    act(() => nominate?.click());
    expect(onInspect).toHaveBeenCalledWith("model:aquarius-9");
    expect(onEvaluate).toHaveBeenCalledWith("model:aquarius-9");
    expect(onIsolate).toHaveBeenCalledWith("model:aquarius-9");
    expect(onRetire).toHaveBeenCalledWith("model:aquarius-9");
    expect(onResolveIncident).toHaveBeenCalledWith("model:aquarius-9");
    expect(onNominate).toHaveBeenCalledWith("model:aquarius-9");
  });

  it("keeps what a model did beside a later harmless review, and folds away the gone", () => {
    const [, reviewed] = custody.artifacts;
    if (reviewed === undefined) throw new Error("Fixture lacks candidate artifacts");
    const persistent = {
      ...reviewed,
      lifecycle: "capability-qualified-latent-candidate",
      record: ["It carried on after it was told to stop."],
    };
    const destroyed = {
      ...reviewed,
      modelId: "model:aquarius-7",
      displayName: "Aquarius-7",
      lifecycle: "verified-destroyed",
      gone: true,
    };
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{
            ...custody,
            artifacts: [persistent, destroyed],
          }}
          formalProgrammeReady={true}
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={() => undefined}
          onRetire={() => undefined}
        />,
      ),
    );
    const card = document.querySelector(".candidate-custody-card");
    expect(card?.classList.contains("tone-warning")).toBe(true);
    expect(card?.textContent).toContain("What the lab has seen it do");
    expect(card?.textContent).toContain("It carried on after it was told to stop.");
    expect(card?.textContent).not.toContain("What raises the risk");
    const fold = document.querySelector<HTMLDetailsElement>(".candidate-custody-gone");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary")?.textContent).toBe(
      "1 candidate is shut down and destroyed",
    );
    expect(fold?.textContent).toContain("Aquarius-7");
  });

  it("shows the destroyed model being looked at, and leaves the others folded", () => {
    const [, reviewed] = custody.artifacts;
    if (reviewed === undefined) throw new Error("Fixture lacks candidate artifacts");
    const destroyed = ["Aquarius-5", "Aquarius-6", "Aquarius-7"].map((name) => ({
      ...reviewed,
      modelId: `model:${name}`,
      displayName: name,
      lifecycle: "verified-destroyed",
      gone: true,
    }));
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{ ...custody, artifacts: destroyed }}
          formalProgrammeReady={true}
          selectedModelId="model:Aquarius-6"
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={() => undefined}
          onRetire={() => undefined}
        />,
      ),
    );
    const fold = document.querySelector<HTMLDetailsElement>(".candidate-custody-gone");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary")?.textContent).toBe(
      "2 other candidates are shut down and destroyed",
    );
    expect(fold?.textContent).not.toContain("Aquarius-6");
    const shown = [...document.querySelectorAll(".candidate-custody-card")].filter(
      (card) => card.closest("details") === null,
    );
    expect(shown.map((card) => card.textContent?.includes("Aquarius-6"))).toEqual([true]);
  });

  it("doesn't say that a full archive is over by nothing at all", () => {
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{ ...custody, overload: 0.02 }}
          formalProgrammeReady={true}
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={() => undefined}
          onRetire={() => undefined}
        />,
      ),
    );
    const panel = document.querySelector(".candidate-custody-panel");
    expect(panel?.textContent).toContain("JUST OVER CAPACITY · isolation is degraded");
  });

  it("does not reserve empty space before any artifact qualifies", () => {
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{
            usedContainment: 0,
            maximumContainment: 8,
            overloaded: false,
            overload: 0,
            artifacts: [],
          }}
          formalProgrammeReady={false}
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={() => undefined}
          onRetire={() => undefined}
        />,
      ),
    );
    expect(mount.childElementCount).toBe(0);
  });

  it("never offers retirement again for a verified isolated archive", () => {
    const archivedArtifact = custody.artifacts[1];
    if (archivedArtifact === undefined) {
      throw new Error("Fixture lacks candidate artifacts");
    }
    const inconsistentArchivedView = {
      ...archivedArtifact,
      // Exercise defense in depth against a stale projection retained by an
      // already-open browser after the retirement transition.
      legalActions: [...archivedArtifact.legalActions, "retire"],
      retirement: {
        confirmationPhrase: "RETIRE Aquarius-8",
        procedures: [],
        dispositions: [],
        quotes: [],
      },
    } as CandidateCustody["artifacts"][number];
    const onRetire = vi.fn();
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{ ...custody, artifacts: [inconsistentArchivedView] }}
          formalProgrammeReady={true}
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={() => undefined}
          onRetire={onRetire}
        />,
      ),
    );

    expect(mount.textContent).toContain("Verified isolated archive");
    expect(mount.textContent).not.toContain("Shut it down…");
    expect(onRetire).not.toHaveBeenCalled();
  });

  it("uses the full canvas for one artifact and keeps every action tactile", () => {
    const sourceArtifact = custody.artifacts[0];
    if (sourceArtifact === undefined) {
      throw new Error("Fixture lacks an artifact");
    }
    mount.style.width = "1200px";
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{ ...custody, artifacts: [sourceArtifact] }}
          formalProgrammeReady={true}
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={() => undefined}
          onRetire={() => undefined}
        />,
      ),
    );

    const grid = mount.querySelector<HTMLElement>(".candidate-custody-grid")!;
    const card = mount.querySelector<HTMLElement>(".candidate-custody-card")!;
    const prior = card.querySelector<HTMLElement>(".candidate-custody-prior")!;
    const facts = card.querySelector<HTMLElement>(".candidate-custody-facts")!;
    const reviewActions = card.querySelector<HTMLElement>(
      ".candidate-custody-review-actions",
    )!;
    const commandActions = card.querySelector<HTMLElement>(
      ".candidate-custody-command-actions",
    )!;
    const gridRect = grid.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const priorRect = prior.getBoundingClientRect();
    const factsRect = facts.getBoundingClientRect();
    const reviewRect = reviewActions.getBoundingClientRect();
    const commandRect = commandActions.getBoundingClientRect();

    expect(cardRect.width / gridRect.width).toBeGreaterThan(0.98);
    expect(getComputedStyle(card).gridColumnEnd).toBe("-1");
    if (window.innerWidth > 1040) {
      expect(priorRect.right).toBeLessThan(factsRect.left);
      expect(getComputedStyle(facts).gridTemplateColumns.split(" ")).toHaveLength(3);
      expect(Math.abs(reviewRect.top - commandRect.top)).toBeLessThan(4);
      expect(reviewRect.right).toBeLessThan(commandRect.right);
    } else {
      expect(priorRect.bottom).toBeLessThanOrEqual(factsRect.top);
    }

    for (const button of card.querySelectorAll<HTMLButtonElement>(
      "button:not(:disabled)",
    )) {
      const style = getComputedStyle(button);
      expect(style.minHeight).toBe("44px");
      expect(style.borderStyle).toBe("solid");
      expect(style.boxShadow).not.toBe("none");
      expect(style.transitionProperty).toContain("transform");
      expect(style.transitionProperty).toContain("box-shadow");
    }
  });

  it("chooses artifact columns from available panel width and spans an odd final card", () => {
    const secondArtifact = custody.artifacts[1];
    if (secondArtifact === undefined) {
      throw new Error("Fixture lacks a second artifact");
    }
    const renderArtifacts = (artifacts: CandidateCustody["artifacts"]): void => {
      act(() =>
        root.render(
          <CandidateCustodyPanel
            custody={{ ...custody, artifacts }}
            formalProgrammeReady={true}
            onEvaluate={() => undefined}
            onIsolate={() => undefined}
            onInspect={() => undefined}
            onNominate={() => undefined}
            onResolveIncident={() => undefined}
            onRetire={() => undefined}
          />,
        ),
      );
    };

    mount.style.width = "1000px";
    renderArtifacts(custody.artifacts);
    let cards = [...mount.querySelectorAll<HTMLElement>(".candidate-custody-card")];
    let firstRect = cards[0]!.getBoundingClientRect();
    let secondRect = cards[1]!.getBoundingClientRect();
    expect(Math.abs(firstRect.left - secondRect.left)).toBeLessThan(1);
    expect(secondRect.top).toBeGreaterThan(firstRect.bottom);

    mount.style.width = "1200px";
    cards = [...mount.querySelectorAll<HTMLElement>(".candidate-custody-card")];
    firstRect = cards[0]!.getBoundingClientRect();
    secondRect = cards[1]!.getBoundingClientRect();
    expect(Math.abs(firstRect.top - secondRect.top)).toBeLessThan(1);
    expect(secondRect.left).toBeGreaterThan(firstRect.right);
    expect(firstRect.width).toBeGreaterThanOrEqual(560);
    expect(secondRect.width).toBeGreaterThanOrEqual(560);

    const thirdArtifact = {
      ...secondArtifact,
      modelId: "model:aquarius-7-variant",
      displayName: "Aquarius-7 Variant",
    } as typeof secondArtifact;
    renderArtifacts([...custody.artifacts, thirdArtifact]);
    const threeCardGrid = mount.querySelector<HTMLElement>(".candidate-custody-grid")!;
    cards = [...mount.querySelectorAll<HTMLElement>(".candidate-custody-card")];
    firstRect = cards[0]!.getBoundingClientRect();
    secondRect = cards[1]!.getBoundingClientRect();
    const thirdRect = cards[2]!.getBoundingClientRect();
    expect(Math.abs(firstRect.top - secondRect.top)).toBeLessThan(1);
    expect(thirdRect.top).toBeGreaterThan(firstRect.bottom);
    expect(thirdRect.width / threeCardGrid.getBoundingClientRect().width).toBeGreaterThan(
      0.98,
    );
  });

  it("says what a review does, unless only retirement closes the alarm", () => {
    const source = custody.artifacts[0];
    if (source?.incidentReview === undefined) throw new Error("Fixture lacks a review");
    const show = (closedBy: "review" | "retirement", containmentLoadRemoved: number) => {
      const artifact = {
        ...source,
        incidentReview: { ...source.incidentReview, closedBy, containmentLoadRemoved },
      } as typeof source;
      act(() =>
        root.render(
          <CandidateCustodyPanel
            custody={{ ...custody, artifacts: [artifact] }}
            formalProgrammeReady={true}
            onEvaluate={() => undefined}
            onIsolate={() => undefined}
            onInspect={() => undefined}
            onNominate={() => undefined}
            onResolveIncident={() => undefined}
            onRetire={() => undefined}
          />,
        ),
      );
      return mount.querySelector(".candidate-custody-incident-review")?.textContent;
    };
    expect(show("review", 25)).toContain(
      "removes the 25 containment load the breach added",
    );
    expect(show("review", 0)).toContain(
      "Closes this signal. It does not make the model safer.",
    );
    expect(mount.querySelector(".candidate-incident-review-command")).not.toBeNull();
    // No price, no readiness and no button for a review that can't close it.
    const onlyRetirement = show("retirement", 0);
    expect(onlyRetirement).not.toContain("Closes this signal");
    expect(onlyRetirement).toContain("A review cannot close this one");
    expect(onlyRetirement).not.toContain("Aura");
    expect(mount.querySelector(".candidate-incident-review-command")).toBeNull();
  });

  it("says why a model cannot be retired in place of the missing button", () => {
    const source = custody.artifacts[0];
    if (source === undefined) throw new Error("Fixture lacks an artifact");
    const reason = "No other model can be retired until GBT-9's deployment crisis ends";
    const show = (artifact: typeof source) => {
      act(() =>
        root.render(
          <CandidateCustodyPanel
            custody={{ ...custody, artifacts: [artifact] }}
            formalProgrammeReady={true}
            onEvaluate={() => undefined}
            onIsolate={() => undefined}
            onInspect={() => undefined}
            onNominate={() => undefined}
            onResolveIncident={() => undefined}
            onRetire={() => undefined}
          />,
        ),
      );
      return mount.querySelector(".candidate-custody-command-actions")?.textContent;
    };
    expect(show(source)).toContain("Shut it down…");
    expect(show(source)).not.toContain("Retirement unavailable");
    const { retirement: _retirement, ...waiting } = source;
    const shown = show({
      ...waiting,
      legalActions: source.legalActions.filter((action) => action !== "retire"),
      retirementBlocker: reason,
    });
    expect(shown).toContain(`Retirement unavailable${reason}`);
    expect(shown).not.toContain("Shut it down…");
  });

  it("discloses why an incident review is unavailable without offering a reroll", () => {
    const sourceArtifact = custody.artifacts[0];
    if (sourceArtifact === undefined || sourceArtifact.incidentReview === undefined) {
      throw new Error("Fixture lacks an incident review");
    }
    const blockedArtifact = {
      ...sourceArtifact,
      legalActions: sourceArtifact.legalActions.filter(
        (action) => action !== "review-incident",
      ),
      incidentReview: {
        ...sourceArtifact.incidentReview,
        preparedness: 52.4,
        blockers: ["Requires containment-review preparedness 70; current 52.4"],
      },
    };
    const onResolveIncident = vi.fn();
    act(() =>
      root.render(
        <CandidateCustodyPanel
          custody={{ ...custody, artifacts: [blockedArtifact] }}
          formalProgrammeReady={true}
          onEvaluate={() => undefined}
          onIsolate={() => undefined}
          onInspect={() => undefined}
          onNominate={() => undefined}
          onResolveIncident={onResolveIncident}
          onRetire={() => undefined}
        />,
      ),
    );
    expect(mount.textContent).toContain(
      "Requires containment-review preparedness 70; current 52.4",
    );
    const review = [...mount.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Resolve containment signal",
    );
    expect(review?.disabled).toBe(true);
    act(() => review?.click());
    expect(onResolveIncident).not.toHaveBeenCalled();
  });
});
