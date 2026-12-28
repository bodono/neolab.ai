import type { ModelId } from "../model/ids.ts";
import type {
  AutonomyAccessLevel,
  GameState,
  GovernmentOfficeState,
  LabState,
  OfficePromiseKind,
} from "../model/state.ts";
import { basisPoints, type BasisPoints } from "../model/units.ts";

/**
 * What a lab can promise Hester Tarn, and what counts as keeping it. She asks three
 * times at most and never for the same thing twice, so there are two kinds for each of
 * her letters. Whatever was already on its way in the week of the promise is allowed.
 */

type RunningPromise = NonNullable<GovernmentOfficeState["promise"]>;

export const PROMISE_KEPT_TRUST_FLOOR = 3;
export const PROMISE_BROKEN_TRUST_FLOOR = 5;
/** Weeks after signing before the safety share is checked at all. */
export const PROMISE_GRACE_WEEKS = 4;
/** Weeks below the promised share that are forgiven, in total. */
export const PROMISE_FORGIVEN_WEEKS = 4;
const PROMISE_WEEKS: Readonly<Record<OfficePromiseKind, number>> = {
  "safety-share": 52,
  "evaluate-first": 78,
  "open-papers": 52,
  "single-launch": 52,
  "access-freeze": 52,
  "no-new-training": 26,
};
const SAFETY_SHARE_STEP = 500;
const SAFETY_SHARE_MINIMUM = 3_000;
const SAFETY_SHARE_MAXIMUM = 6_000;

export function isOfficePromiseKind(value: unknown): value is OfficePromiseKind {
  return typeof value === "string" && Object.hasOwn(PROMISE_WEEKS, value);
}

function playerLab(state: Readonly<GameState>): LabState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Player lab is missing");
  return lab;
}

function percent(share: number): string {
  return `${String(Math.round(share / 100))}%`;
}

/** Safety's share of research compute, in basis points. */
function safetyShare(lab: LabState): number {
  return 10_000 - lab.compute.allocation.capabilityBasisPoints;
}

/** The most Autonomy Programme access any of the lab's models has, or will be handed. */
function highestAccess(state: Readonly<GameState>): AutonomyAccessLevel {
  const lab = playerLab(state);
  return lab.models.modelIds.reduce<AutonomyAccessLevel>((highest, id) => {
    const level = state.models[id]?.accessLevel ?? 0;
    return level > highest ? level : highest;
  }, lab.autonomy.standingAccessLevel ?? 0);
}

export interface OfficePromiseQuote {
  readonly safetyShareBasisPoints?: BasisPoints;
  readonly accessCeiling?: AutonomyAccessLevel;
  readonly weeks: number;
  /** What the player is signing, with today's figure beside the promised one. */
  readonly terms: string;
  readonly stakes: string;
}

/** One source for the button's chip and the stored promise, so they always agree. */
export function quoteOfficePromise(
  state: Readonly<GameState>,
  kind: OfficePromiseKind,
): OfficePromiseQuote {
  const weeks = PROMISE_WEEKS[kind];
  const span = `${String(weeks)} weeks`;
  const stakes = `Kept: trust settles ${String(PROMISE_KEPT_TRUST_FLOOR)} higher for good. Broken: ${String(PROMISE_BROKEN_TRUST_FLOOR)} lower for good`;
  switch (kind) {
    case "safety-share": {
      const current = safetyShare(playerLab(state));
      const promised = Math.min(
        SAFETY_SHARE_MAXIMUM,
        Math.max(
          SAFETY_SHARE_MINIMUM,
          Math.ceil((current + SAFETY_SHARE_STEP) / SAFETY_SHARE_STEP) *
            SAFETY_SHARE_STEP,
        ),
      );
      return {
        safetyShareBasisPoints: basisPoints(promised),
        weeks,
        terms: `Safety gets ${percent(promised)} or more of research compute for ${span}. It gets ${percent(current)} now. ${String(PROMISE_FORGIVEN_WEEKS)} weeks below are forgiven`,
        stakes,
      };
    }
    case "evaluate-first":
      return {
        weeks,
        terms: `For ${span}, every new model finishes a real evaluation, not just the baseline, before its launch starts`,
        stakes,
      };
    case "open-papers":
      return {
        weeks,
        terms: `For ${span}, you keep no discovery secret. Every other lab can read what you find`,
        stakes,
      };
    case "single-launch":
      return {
        weeks,
        terms: `For ${span}, you start one launch at most`,
        stakes,
      };
    case "access-freeze": {
      const accessCeiling = highestAccess(state);
      return {
        accessCeiling,
        weeks,
        terms: `For ${span}, no model of yours gets more than level ${String(accessCeiling)} access, the most any has today`,
        stakes,
      };
    }
    case "no-new-training":
      return {
        weeks,
        terms: `For ${span}, you start no new training run. One that has already started may finish`,
        stakes,
      };
  }
}

/** The promise in Hester Tarn's words: "{LAB} promised ...". */
export function promiseText(promise: {
  readonly kind: OfficePromiseKind;
  readonly safetyShareBasisPoints?: number;
}): string {
  switch (promise.kind) {
    case "safety-share":
      return `to keep at least ${percent(promise.safetyShareBasisPoints ?? SAFETY_SHARE_MINIMUM)} of research compute on safety`;
    case "evaluate-first":
      return "to test every new model before launching it";
    case "open-papers":
      return "to keep no discovery secret for a year";
    case "single-launch":
      return "to launch no more than once in a year";
    case "access-freeze":
      return "to give its models no more access for a year";
    case "no-new-training":
      return "to start no new training run for half a year";
  }
}

function evaluatedBefore(
  state: Readonly<GameState>,
  modelId: ModelId,
  week: number,
): boolean {
  return Object.values(state.evaluations).some(
    (evaluation) =>
      evaluation.modelId === modelId &&
      evaluation.method !== "baseline" &&
      evaluation.completedAt <= week,
  );
}

/** The player's launches started after the promise was made. */
function launchesSince(state: Readonly<GameState>, week: number) {
  return Object.values(state.projects).flatMap(({ ownerLabId, payload, status }) =>
    ownerLabId === state.run.playerLabId &&
    payload.kind === "productisation" &&
    status !== "cancelled" &&
    payload.quotedAt > week
      ? [payload]
      : [],
  );
}

export type PromiseReading = "running" | "kept" | "broken" | "lapsed";

function isBroken(
  state: Readonly<GameState>,
  promise: RunningPromise,
  weeksBelow: number,
): boolean {
  const playerLabId = state.run.playerLabId;
  switch (promise.kind) {
    case "safety-share":
      return weeksBelow > PROMISE_FORGIVEN_WEEKS;
    case "evaluate-first":
      return launchesSince(state, promise.madeAt).some(
        ({ modelId, quotedAt }) => !evaluatedBefore(state, modelId, quotedAt),
      );
    case "open-papers":
      return Object.values(state.world.paperRace.discoveries).some(
        (discovery) =>
          discovery.discovererLabId === playerLabId &&
          discovery.publicationPolicy === "keep-secret" &&
          (discovery.policyChosenAt ?? 0) > promise.madeAt,
      );
    case "single-launch":
      return launchesSince(state, promise.madeAt).length > 1;
    case "access-freeze":
      return highestAccess(state) > (promise.accessCeiling ?? 5);
    case "no-new-training":
      return Object.values(state.projects).some(
        ({ ownerLabId, payload, status }) =>
          ownerLabId === playerLabId &&
          payload.kind === "training" &&
          status !== "cancelled" &&
          payload.quotedAt > promise.madeAt,
      );
  }
}

/** What today does to the running promise, without changing anything. */
export function readPromise(
  state: Readonly<GameState>,
  promise: RunningPromise,
  weeksBelow: number,
): PromiseReading {
  if (isBroken(state, promise, weeksBelow)) return "broken";
  if (state.run.tick < promise.dueAt) return "running";
  // Nothing was launched, so nothing was tested first, or last.
  return promise.kind === "evaluate-first" &&
    launchesSince(state, promise.madeAt).length === 0
    ? "lapsed"
    : "kept";
}

/** True while the lab is falling short of the share it promised. */
export function belowPromisedShare(state: Readonly<GameState>): boolean {
  const lab = playerLab(state);
  const promise = lab.politics.office?.promise;
  return (
    promise?.safetyShareBasisPoints !== undefined &&
    safetyShare(lab) < promise.safetyShareBasisPoints
  );
}

/** Said beside the slider while it sits below the promise. It never blocks. */
export function safetyShareWarning(promisedPercent: number): string {
  return `You promised Hester Tarn at least ${String(promisedPercent)}% for safety. She counts the weeks below it.`;
}

/** Said beside the launch controls before the player commits. It never blocks. */
export function untestedLaunchWarning(
  state: Readonly<GameState>,
  modelId: ModelId,
): string | undefined {
  const promise = playerLab(state).politics.office?.promise;
  return promise?.kind === "evaluate-first" &&
    state.run.tick > promise.madeAt &&
    !evaluatedBefore(state, modelId, state.run.tick)
    ? "Launching now breaks your promise to Hester Tarn: this model has not finished a real evaluation."
    : undefined;
}

export interface OfficePromiseWarnings {
  /** Beside every launch, once the one launch the lab promised itself is used. */
  readonly launch?: string;
  /** Beside the button that keeps a discovery secret. */
  readonly secret?: string;
  /** Beside the button that starts a training run. */
  readonly training?: string;
  /** Beside any access above `level`. */
  readonly access?: { readonly level: AutonomyAccessLevel; readonly text: string };
}

/** Said beside the buttons that would break the running promise. They never block. */
export function officePromiseWarnings(state: Readonly<GameState>): OfficePromiseWarnings {
  const promise = playerLab(state).politics.office?.promise;
  switch (promise?.kind) {
    case "open-papers":
      return {
        secret:
          "Keeping it breaks your promise to Hester Tarn, who was told there would be no secrets.",
      };
    case "single-launch":
      return launchesSince(state, promise.madeAt).length === 0
        ? {}
        : {
            launch:
              "Launching now breaks your promise to Hester Tarn: you have had your one launch.",
          };
    case "access-freeze": {
      const level = promise.accessCeiling ?? 5;
      return {
        access: {
          level,
          text: `More than level ${String(level)} breaks your promise to Hester Tarn.`,
        },
      };
    }
    case "no-new-training":
      return {
        training:
          "Starting this run breaks your promise to Hester Tarn, who was told there would be no new ones yet.",
      };
    default:
      return {};
  }
}
