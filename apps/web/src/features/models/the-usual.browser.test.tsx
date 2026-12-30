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
import { withBaselineModels } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { TheUsual } from "./the-usual.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

type Card = GameView["models"]["cards"][number];
type Projects = GameView["facilities"]["projects"];

/** What the lab did last time. */
interface Past {
  readonly tested?: boolean;
  /** How many rungs of the ladder of tests it had. */
  readonly rungs?: number;
  readonly posture?: "conservative" | "normal" | "yolo";
  readonly share?: number;
  readonly weeks?: number;
  readonly promise?: Promised;
  /** A later model that went without tests. */
  readonly skipped?: string;
}

const LADDER = [
  "base:evaluation.alignment-interview",
  "base:evaluation.behavioural-red-team",
  "base:evaluation.sandboxed-autonomy-trial",
];

type Promised = NonNullable<GameView["politics"]["office"]["promise"]>;

function promised(kind: Promised["kind"], warnings: Promised["warnings"] = {}): Promised {
  return { kind, text: "to do it", weeksLeft: 10, weeksTotal: 20, warnings };
}

describe("the usual, for a new model", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let runtime: BrowserGameRuntime;
  const onDone = vi.fn();

  beforeEach(() => {
    onDone.mockClear();
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
    begin(500);
  });

  /** A lab with one model that isn't on sale yet, and this much money in millions. */
  function begin(cash: number): void {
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
        {
          models: { currentModelId?: string; commercialModelId?: string };
          finance: { cash: number };
        }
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
    lab.finance.cash = cash;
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
  }

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    mount.remove();
  });

  /** The real view, plus an earlier model with its test, its launch and its run. */
  function withPast(
    view: GameView,
    change: (card: Card) => Card = (card) => card,
    {
      tested = true,
      rungs = 1,
      posture = "normal",
      share = 0.2,
      weeks = 16,
      promise,
      skipped,
    }: Past = {},
  ): GameView {
    const found = view.models.cards.find(
      (card) => card.modelId === view.models.currentModelId,
    );
    if (found === undefined) throw new Error("fixture missing");
    // Weak enough for even a small run to beat it.
    const current = { ...found, frontierCapabilityEstimate: 0.1 };
    const earlier = {
      ...current,
      modelId: "model:earlier",
      displayName: "Earlier-1",
      isCurrentModel: false,
      trainedAtTick: -1,
      trainingParentEligible: false,
      evaluations: tested
        ? LADDER.slice(0, rungs).map((definitionId) => ({ definitionId }))
        : [],
      deployment: { ...current.deployment, policy: "open-api" as const },
    } as unknown as Card;
    const past = { status: "completed", createdAtTick: 0, majorProjectSlotsReserved: 1 };
    const projects = [
      {
        ...past,
        projectId: "p:1",
        kind: "training",
        training: {
          choice: { posture, durationWeeks: weeks, shareOfFreeCompute: share },
          committedTeraflops: view.compute.trainableTeraflops * share,
        },
      },
      {
        ...past,
        projectId: "p:2",
        kind: "productisation",
        productisation: { modelId: "model:earlier", mode: "hardened" },
      },
    ] as unknown as Projects;
    return {
      ...view,
      politics: {
        ...view.politics,
        office: {
          ...view.politics.office,
          ...(promise === undefined ? {} : { promise }),
        },
      },
      facilities: {
        ...view.facilities,
        projects: [...projects, ...view.facilities.projects],
      },
      models: {
        ...view.models,
        cards: [
          ...view.models.cards.map((card) =>
            card.modelId === current.modelId ? change(current) : card,
          ),
          earlier,
          ...(skipped === undefined
            ? []
            : [
                {
                  ...earlier,
                  modelId: "model:skipped",
                  displayName: skipped,
                  trainedAtTick: -0.5,
                  evaluations: [],
                },
              ]),
        ],
      },
    };
  }

  function render(labBest = true, change?: (card: Card) => Card, past?: Past): void {
    const shown = (): GameView => withPast(runtime.getSnapshot().gameView, change, past);
    const seen = new Proxy(runtime, {
      get: (target, key) => {
        if (key === "getSnapshot") {
          return () => ({ ...target.getSnapshot(), gameView: shown() });
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function"
          ? (value as (...input: unknown[]) => unknown).bind(target)
          : value;
      },
    });
    const view = shown();
    act(() =>
      root.render(
        <TheUsual
          view={view}
          runtime={seen}
          modelId={view.models.currentModelId!}
          labBest={labBest}
          onDone={onDone}
        />,
      ),
    );
  }

  const text = (): string => mount.textContent;
  const boxes = (): HTMLInputElement[] => [
    ...mount.querySelectorAll<HTMLInputElement>("input"),
  ];
  const go = (): HTMLButtonElement => mount.querySelector("button")!;
  const started = (): string[] =>
    runtime
      .getSnapshot()
      .gameView.facilities.projects.map(({ kind }) => kind)
      .toSorted();

  it("tests, launches and trains as last time, with one press", () => {
    const before = started();
    render();
    expect(text()).toContain("Test it like Earlier-1");
    expect(text()).toContain("Launch it like the last one");
    expect(text()).toContain("Open API · Hardened productisation");
    expect(text()).toContain("Train the next one the same way");
    expect(text()).toContain("Normal run · 16 weeks");
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true, true]);
    act(() => go().click());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(started()).toEqual(
      [...before, "evaluation", "productisation", "training"].toSorted(),
    );
  });

  it("plans every test the last model had, not only the first", () => {
    begin(50_000);
    const before = started();
    render(true, undefined, { rungs: 3 });
    expect(text()).toContain(
      "Alignment Interview, Behavioural Red Team, Sandboxed Autonomy Trial",
    );
    act(() => boxes()[1]!.click());
    act(() => boxes()[2]!.click());
    act(() => go().click());
    expect(started()).toEqual(
      [...before, "evaluation", "evaluation", "evaluation"].toSorted(),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("says which of the tests the lab can't pay for this time", () => {
    const { evaluationCommitments } = runtime.getSnapshot().gameView.models.cards[0]!;
    begin((evaluationCommitments[LADDER[0]!]?.cashCostMillions ?? 0) + 0.01);
    render(true, undefined, { rungs: 2 });
    expect(text()).toContain("Alignment Interview ·");
    expect(text()).toContain(
      "There isn't enough money or Aura for the Behavioural Red Team as well.",
    );
  });

  /** What the lab expects of the run in the box: the range, and the likeliest result. */
  function usualForecast(): readonly [low: number, high: number, expected: number] {
    const validate = vi.spyOn(runtime, "validate");
    act(() => root.render(null));
    render(true);
    const quote = validate.mock.results
      .flatMap(({ value }) => {
        const answer = value as ReturnType<typeof runtime.validate>;
        return answer.ok && answer.preview.trainingQuote !== undefined
          ? [answer.preview.trainingQuote]
          : [];
      })
      .at(-1);
    validate.mockRestore();
    if (quote === undefined) throw new Error("No training run was priced");
    return [...quote.estimatedFrontierCapabilityRange, quote.estimatedFrontierCapability];
  }

  it("leaves a run unticked when it would fall behind the best model", () => {
    render(true, (card) => ({ ...card, frontierCapabilityEstimate: 60 }));
    expect(text()).toContain("It probably won't beat your best model, at FC 60.");
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true, false]);
    expect(text()).toContain("Untick anything you'd rather think about.");

    // A forecast is lopsided. What counts is the likeliest result, not the middle.
    const [low, high, expected] = usualForecast();
    const middle = (low + high) / 2;
    expect(Math.abs(expected - middle)).toBeGreaterThan(1);
    act(() => root.render(null));
    render(true, (card) => ({
      ...card,
      frontierCapabilityEstimate: (expected + middle) / 2,
    }));
    expect(text().includes("It probably won't beat your best model")).toBe(
      expected < middle,
    );

    // With a reason against every one of them, there is nothing to untick.
    act(() => root.render(null));
    render(false, (card) => ({ ...card, frontierCapabilityEstimate: 60 }));
    expect(boxes().map(({ checked }) => checked)).toEqual([false, false, false]);
    expect(text()).toContain("Nothing is ticked, for the reasons below.");
  });

  it("does only what is ticked", () => {
    const before = started();
    render();
    act(() => boxes()[0]!.click());
    act(() => boxes()[1]!.click());
    act(() => go().click());
    expect(started()).toEqual([...before, "training"].toSorted());
    render();
    expect(text()).not.toContain("Train the next one the same way");
  });

  it("leaves a launch unticked when it breaks a promise or is a step back", () => {
    render(false);
    expect(text()).toContain("It scores below your best model.");
    expect(boxes().map(({ checked }) => checked)).toEqual([false, false, true]);
    const promise = "You promised to test every model before it launches.";
    act(() => root.render(null));
    render(true, (card) => ({
      ...card,
      deployment: { ...card.deployment, launchPromiseWarning: promise },
    }));
    expect(text()).toContain(promise);
    expect(boxes()[1]!.checked).toBe(false);
  });

  it("offers the promised test when the last model had none", () => {
    const promise = "You promised to test every model before it launches.";
    render(
      true,
      (card) => ({
        ...card,
        deployment: { ...card.deployment, launchPromiseWarning: promise },
      }),
      { tested: false, promise: promised("evaluate-first") },
    );
    expect(text()).toContain("Test it first, as you promised");
    expect(boxes().map(({ checked }) => checked)).toEqual([true, false, true]);
    const before = started();
    act(() => boxes()[2]!.click());
    act(() => go().click());
    expect(started()).toEqual([...before, "evaluation"].toSorted());
  });

  it("still offers the usual tests after a weak model that had none", () => {
    render(true, undefined, { skipped: "Weak-2" });
    expect(text()).toContain("Test it like Earlier-1");
    expect(text()).toContain("Weak-2 went without.");
    expect(boxes().map(({ checked }) => checked)).toEqual([false, true, true]);
  });

  it("leaves a run unticked when the lab promised not to start one", () => {
    const training = "Starting this run breaks your promise.";
    render(true, undefined, { promise: promised("no-new-training", { training }) });
    expect(text()).toContain(training);
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true, false]);
  });

  it("leaves a run unticked when it takes the GPUs from everything else", () => {
    render(true, undefined, { share: 1 });
    expect(text()).toContain("This takes every GPU.");
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true, false]);
  });

  it("says so when the money for the same run isn't there", () => {
    runtime.dispose();
    begin(6);
    render(true, undefined, { share: 1, weeks: 48 });
    expect(text()).toContain("There isn't enough money for it.");
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true, false]);
    expect(boxes()[2]!.disabled).toBe(true);
  });

  it("never treats a model that might be superintelligence as routine", () => {
    render(true, (card) => ({
      ...card,
      deployment: { ...card.deployment, launchCandidateWarning: "This may be it." },
    }));
    expect(text()).not.toContain("Launch it like the last one");
  });

  it("can be left alone by unticking everything", () => {
    render();
    for (const box of boxes()) act(() => box.click());
    expect(go().disabled).toBe(true);
  });
});
