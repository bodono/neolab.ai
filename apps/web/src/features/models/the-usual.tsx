import { useState, type ReactElement } from "react";

import {
  AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
  formatValuation,
  trainingPostureDefinition,
  type GameCommand,
  type GameView,
} from "@neolab/sim/public";

import {
  deploymentCommand,
  evaluationCommand,
  productisationCommand,
  trainingCommand,
} from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { whatARunLeaves } from "../compute/research-gpus.ts";
import {
  computeLikeLastTime,
  lastLaunchChoice,
  lastTrainingChoice,
} from "./last-choices.ts";
import { trainingParentOptions } from "./training-parent-options.ts";

type StepId = "tests" | "launch" | "training";

interface UsualStep {
  readonly id: StepId;
  readonly title: string;
  readonly detail: string;
  /** Why the player may not want it this time. It then starts unticked. */
  readonly caution?: string;
  /** Why it can't be done this time. It is shown, so that nobody looks for it. */
  readonly blocked?: string;
  /** Each is one project, or one setting that goes with it. */
  readonly commands: readonly GameCommand[];
  readonly projects: number;
}

const WORSE_THAN_THE_BEST = "It scores below your best model.";

const weeks = (count: number): string => `${String(count)} week${count === 1 ? "" : "s"}`;

/**
 * The tests that the model before this one had, as far as this one can have them. If it
 * had none, but the lab has promised to test every model first, then the cheapest one.
 */
function testsStep(
  view: GameView,
  runtime: BrowserGameRuntime,
  modelId: string,
  labBest: boolean,
): UsualStep | undefined {
  const card = view.models.cards.find((model) => model.modelId === modelId);
  const before = view.models.cards
    .filter(
      (model) =>
        model.modelId !== modelId && model.trainedAtTick < (card?.trainedAtTick ?? 0),
    )
    .toSorted((left, right) => right.trainedAtTick - left.trainedAtTick)[0];
  if (card === undefined || before === undefined) return undefined;
  const wanted = new Set(before.evaluations.map(({ definitionId }) => definitionId));
  const possible = Object.entries(card.evaluationCommitments).flatMap(
    ([definitionId, commitment]) => {
      const command = evaluationCommand(
        view,
        modelId,
        definitionId,
        commitment.suggestedDurationWeeks,
      );
      const validation = runtime.validate(command);
      const quote = validation.ok ? validation.preview.evaluationQuote : undefined;
      return quote === undefined ? [] : [{ definitionId, command, quote }];
    },
  );
  const sameAgain = possible.filter(({ definitionId }) => wanted.has(definitionId));
  const promised =
    sameAgain.length === 0 &&
    view.politics.office.promise?.kind === "evaluate-first" &&
    card.deployment.launchPromiseWarning !== undefined;
  const tests = promised
    ? possible
        .toSorted(
          (left, right) => left.quote.cashCostMillions - right.quote.cashCostMillions,
        )
        .slice(0, 1)
    : sameAgain;
  if (tests.length === 0) return undefined;
  const cost = tests.reduce((sum, { quote }) => sum + quote.cashCostMillions, 0);
  return {
    id: "tests",
    title: promised
      ? "Test it first, as you promised"
      : `Test it like ${before.displayName}`,
    detail: `${tests.map(({ quote }) => quote.displayName).join(", ")} · ${formatValuation(cost)}`,
    ...(labBest ? {} : { caution: WORSE_THAN_THE_BEST }),
    commands: tests.map(({ command }) => command),
    projects: tests.length,
  };
}

function launchStep(
  view: GameView,
  runtime: BrowserGameRuntime,
  modelId: string,
  labBest: boolean,
): UsualStep | undefined {
  const { policy, mode } = lastLaunchChoice(view);
  const card = view.models.cards.find((model) => model.modelId === modelId);
  if (policy === undefined || mode === undefined || card === undefined) return undefined;
  if (card.deployment.launchCandidateWarning !== undefined) return undefined;
  const access = deploymentCommand(view, modelId, policy);
  const prepare = productisationCommand(view, modelId, mode);
  const chosen = card.deployment.plannedPolicy ?? card.deployment.policy;
  const audience = runtime.validate(access);
  const preparation = runtime.validate(prepare);
  const quote = preparation.ok ? preparation.preview.productisationQuote : undefined;
  if (quote === undefined || (chosen !== policy && !audience.ok)) return undefined;
  const audienceName = audience.ok
    ? audience.preview.deploymentPolicy?.displayName
    : undefined;
  const caution =
    card.deployment.launchPromiseWarning ?? (labBest ? undefined : WORSE_THAN_THE_BEST);
  return {
    id: "launch",
    title: "Launch it like the last one",
    detail: [
      ...(audienceName === undefined ? [] : [audienceName]),
      quote.displayName,
      weeks(quote.durationWeeks),
      formatValuation(quote.cashCostMillions),
    ].join(" · "),
    ...(caution === undefined ? {} : { caution }),
    commands: [...(chosen === policy ? [] : [access]), prepare],
    projects: 1,
  };
}

function trainingStep(
  view: GameView,
  runtime: BrowserGameRuntime,
): UsualStep | undefined {
  const last = lastTrainingChoice(view);
  const underWay = view.facilities.projects.some(
    ({ kind, status }) =>
      kind === "training" &&
      (status === "queued" || status === "active" || status === "paused"),
  );
  if (last?.shareOfFreeCompute === undefined || underWay) return undefined;
  const { initialParentModelId } = trainingParentOptions(
    view.models.cards,
    view.models.currentModelId,
  );
  const committedTeraflops = computeLikeLastTime(view, last.shareOfFreeCompute);
  const command = trainingCommand(view, {
    ...(initialParentModelId === ""
      ? {}
      : {
          parentModelId: initialParentModelId as NonNullable<
            Parameters<typeof trainingCommand>[1]["parentModelId"]
          >,
        }),
    posture: last.posture,
    durationWeeks: last.durationWeeks,
    ...(committedTeraflops <= 0 ? {} : { committedTeraflops }),
  });
  const validation = runtime.validate(command);
  const quote = validation.ok ? validation.preview.trainingQuote : undefined;
  if (quote === undefined) {
    return !validation.ok &&
      validation.errors.every(({ code }) => code === "insufficient-cash")
      ? {
          id: "training",
          title: "Train the next one the same way",
          detail: [
            trainingPostureDefinition(last.posture).displayName,
            weeks(last.durationWeeks),
          ].join(" · "),
          blocked: "There isn't enough money for it. A smaller run may still fit.",
          commands: [],
          projects: 0,
        }
      : undefined;
  }
  const [low, high] = quote.estimatedFrontierCapabilityRange;
  // A run that could make a candidate for superintelligence is never routine.
  if (high >= AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY) return undefined;
  const { cleanRun, totalLoss } = quote.reliability;
  const leaves = whatARunLeaves(view, quote.reservedPhysicalGpus);
  const promiseWarning = view.politics.office.promise?.warnings.training;
  const cautions = [
    ...(promiseWarning === undefined ? [] : [promiseWarning]),
    ...(cleanRun < 0.5
      ? [
          `It will probably run into trouble. The chance of losing it for good is ${String(Math.round(totalLoss * 100))}%.`,
        ]
      : []),
    ...(quote.cashCostMillions > view.finance.balanceMillions / 2
      ? ["It costs more than half of your money."]
      : []),
    ...(leaves?.stopsSomething === true ? [leaves.text] : []),
  ];
  return {
    id: "training",
    title: "Train the next one the same way",
    detail: [
      trainingPostureDefinition(last.posture).displayName,
      weeks(quote.durationWeeks),
      formatValuation(quote.cashCostMillions),
      `${quote.reservedPhysicalGpus.toLocaleString("en-US")} GPUs`,
      `about FC ${low.toFixed(0)}–${high.toFixed(0)}`,
      `${String(Math.round(cleanRun * 100))}% clean`,
    ].join(" · "),
    ...(cautions.length === 0 ? {} : { caution: cautions.join(" ") }),
    commands: [command],
    projects: 1,
  };
}

/** What the lab did with its last model, ready to be done again with this one. */
export function usualSteps(
  view: GameView,
  runtime: BrowserGameRuntime,
  modelId: string,
  labBest: boolean,
): readonly UsualStep[] {
  return [
    testsStep(view, runtime, modelId, labBest),
    launchStep(view, runtime, modelId, labBest),
    trainingStep(view, runtime),
  ].filter((step) => step !== undefined);
}

/**
 * Start the ticked steps, one project at a time. Every project changes what is left for
 * the next, so each is worked out afresh. Returns the titles that no longer fitted.
 */
function start(
  runtime: BrowserGameRuntime,
  modelId: string,
  labBest: boolean,
  chosen: readonly UsualStep[],
): readonly string[] {
  return chosen.flatMap(({ id, title, commands }) => {
    for (const _ of commands) {
      const [next] =
        usualSteps(runtime.getSnapshot().gameView, runtime, modelId, labBest).find(
          (step) => step.id === id,
        )?.commands ?? [];
      if (next === undefined) return [title];
      runtime.dispatch(next);
    }
    return [];
  });
}

export function TheUsual({
  view,
  runtime,
  modelId,
  labBest,
  onDone,
}: {
  readonly view: GameView;
  readonly runtime: BrowserGameRuntime;
  readonly modelId: string;
  readonly labBest: boolean;
  readonly onDone: () => void;
}): ReactElement | null {
  const [changed, setChanged] = useState<Readonly<Partial<Record<StepId, boolean>>>>({});
  const [leftOut, setLeftOut] = useState<readonly string[]>([]);
  const steps = usualSteps(view, runtime, modelId, labBest);
  if (steps.every(({ blocked }) => blocked !== undefined) && leftOut.length === 0) {
    return null;
  }
  const ticked = (step: UsualStep): boolean =>
    step.blocked === undefined && (changed[step.id] ?? step.caution === undefined);
  const chosen = steps.filter(ticked);
  const needed = chosen.reduce((sum, step) => sum + step.projects, 0);
  const free = Math.max(0, view.facilities.capacity.slotsForNewWork);
  return (
    <section className="the-usual" aria-label="The usual">
      <header>
        <strong>THE USUAL?</strong>
        <span>Same again, as last time. Untick anything you'd rather think about.</span>
      </header>
      {steps.map((step) => (
        <label key={step.id}>
          <input
            type="checkbox"
            checked={ticked(step)}
            disabled={step.blocked !== undefined}
            onChange={(event) =>
              setChanged({ ...changed, [step.id]: event.target.checked })
            }
          />
          <span>
            <strong>{step.title}</strong>
            <small>{step.detail}</small>
            {(step.blocked ?? step.caution) === undefined ? null : (
              <small className="the-usual-caution">{step.blocked ?? step.caution}</small>
            )}
          </span>
        </label>
      ))}
      {needed > free ? (
        <p>
          {free === 0
            ? "Every project slot is busy, so this waits its turn in the queue."
            : `${String(free)} of these ${String(needed)} start now. The rest wait for a free slot.`}
        </p>
      ) : null}
      {leftOut.length === 0 ? null : (
        <p className="the-usual-caution" role="alert">
          There wasn't enough money or compute left for this: {leftOut.join("; ")}.
          Everything else has begun.
        </p>
      )}
      <button
        className="primary"
        type="button"
        disabled={chosen.length === 0}
        onClick={() => {
          const missed = start(runtime, modelId, labBest, chosen);
          setLeftOut(missed);
          if (missed.length === 0) onDone();
        }}
      >
        Do that, and carry on
      </button>
    </section>
  );
}
