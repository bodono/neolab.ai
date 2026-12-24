import type { CompiledContent, ContentId } from "@neolab/content-schema";
import {
  advanceOneTick,
  endgameClockStopReason,
  hashJson,
  nominatedCrises,
  projectGameView,
  seed128,
  type GameState,
  type Seed128,
} from "@neolab/sim";
import { rerollHiddenDice } from "@neolab/sim/debug";

import {
  guidedOpeningProgress,
  lossFamily,
  newGame,
  playerContext,
  policyDecisionDue,
  policyDecisions,
  rivalResponseWindow,
} from "./runner.ts";
import type {
  BalanceOpening,
  BalanceRunResult,
  EndgameCrisisOutcome,
  LossFamily,
  SimulationPolicy,
} from "./types.ts";

/**
 * The endgame check. A whole game gives one endgame, so twenty games say little
 * about it. This plays each game once up to the week its first candidate waits for
 * nomination, then plays the crisis from there several times on fresh dice.
 */

export interface PlayOnResult {
  readonly state: GameState;
  /** The clock was stopped for the player and the policy had nothing to do. */
  readonly stalled: boolean;
  /** Commands the policy built that the simulation refused. */
  readonly refusedCommands: number;
}

/** Lets a policy play until the run ends, `untilTick` arrives or `stop` says so. */
export function playOn(
  start: GameState,
  content: CompiledContent,
  policy: SimulationPolicy,
  untilTick: number,
  stop: (state: Readonly<GameState>) => boolean = () => false,
): PlayOnResult {
  let state = start;
  let refusedCommands = 0;
  let stepsAtStoppedClock = 0;
  let decidedOpeningProgress = guidedOpeningProgress(state);
  while (state.run.status === "active" && state.run.tick < untilTick && !stop(state)) {
    let applied = 0;
    const openingProgress = guidedOpeningProgress(state);
    if (policyDecisionDue(state) || openingProgress !== decidedOpeningProgress) {
      decidedOpeningProgress = openingProgress;
      for (const step of policyDecisions(state, content, policy)) {
        if (step.errors !== undefined) {
          refusedCommands += 1;
          continue;
        }
        state = step.state;
        applied += 1;
      }
    }
    if (state.run.status !== "active") break;
    if (endgameClockStopReason(state) !== undefined) {
      stepsAtStoppedClock += 1;
      // Sixteen decisions in one week is far past any real sequence of them.
      if (applied === 0 || stepsAtStoppedClock > 16) {
        return { state, stalled: true, refusedCommands };
      }
      continue;
    }
    stepsAtStoppedClock = 0;
    state = advanceOneTick(state, content).state;
  }
  return { state, stalled: false, refusedCommands };
}

export interface CrisisSetup {
  readonly seed: Seed128;
  readonly difficultyId: ContentId;
  readonly leaderId: ContentId;
  readonly mandateId: ContentId;
  readonly opening: BalanceOpening;
}

/** A game played up to its first candidate, or to the end if none ever came. */
export interface CrisisStart {
  readonly setup: CrisisSetup;
  readonly state: GameState;
  readonly reachedCandidate: boolean;
}

export function playToFirstCandidate(
  setup: CrisisSetup,
  content: CompiledContent,
  policy: SimulationPolicy,
  maxTicks: number,
): CrisisStart {
  const { opening, ...run } = setup;
  const { state } = playOn(
    newGame({ ...run, ...(opening === "guided" ? { opening } : {}) }, content),
    content,
    policy,
    maxTicks,
    (current) => current.endgame.stage === "candidate-activation",
  );
  return {
    setup,
    state,
    reachedCandidate: state.endgame.stage === "candidate-activation",
  };
}

/** Roll 0 keeps the game's own dice, so it is the endgame that game really had. */
export function crisisRollSeed(seed: Seed128, roll: number): Seed128 {
  return roll === 0 ? seed : seed128(hashJson({ seed, roll }).slice(0, 32));
}

export interface CrisisStartSummary {
  readonly difficultyId: string;
  readonly seed: string;
  readonly reachedCandidate: boolean;
  /** The week the candidate appeared, or the week the game ended without one. */
  readonly tick: number;
  readonly endingId: string;
  /** Best chance, as the player is told it, that a waiting model is genuine. */
  readonly statedChancePercent?: number;
  /** Weeks the leading rival has left; absent when none is counting down yet. */
  readonly rivalWeeksLeft?: number;
}

export function summariseStart(
  start: CrisisStart,
  content: CompiledContent,
): CrisisStartSummary {
  const { state, setup, reachedCandidate } = start;
  const base = {
    difficultyId: setup.difficultyId,
    seed: setup.seed,
    reachedCandidate,
    tick: state.run.tick,
    endingId: state.run.endingId ?? (reachedCandidate ? "candidate" : "max-ticks"),
  };
  if (state.endgame.stage !== "candidate-activation") return base;
  const { eligibleModelIds } = state.endgame;
  const chances = projectGameView(
    state,
    content,
    playerContext(state),
  ).models.candidateCustody.artifacts.flatMap((artifact) =>
    eligibleModelIds.some((modelId) => modelId === artifact.modelId)
      ? [artifact.firstCrossingPriorPercent]
      : [],
  );
  const rivalWeeksLeft = rivalResponseWindow(state)?.leadingRivalCandidateWeeksRemaining;
  return {
    ...base,
    ...(chances.length === 0
      ? {}
      : { statedChancePercent: Math.round(Math.max(...chances)) }),
    ...(rivalWeeksLeft === undefined ? {} : { rivalWeeksLeft }),
  };
}

export type CrisisResult =
  "won" | "rival-first" | "lost-control" | "other-loss" | "still-playing";

export interface CrisisPlay {
  readonly difficultyId: string;
  readonly seed: string;
  readonly roll: number;
  readonly result: CrisisResult;
  readonly endingId: string;
  readonly weeks: number;
  /** How each nominated candidate's crisis ended, oldest first. */
  readonly attempts: readonly EndgameCrisisOutcome[];
  readonly stalled: boolean;
  readonly refusedCommands: number;
}

function crisisResult(
  status: BalanceRunResult["status"],
  family: LossFamily,
): CrisisResult {
  if (status === "won") return "won";
  if (status === "incomplete") return "still-playing";
  if (family === "rival-ascendance") return "rival-first";
  return family === "loss-of-control" ? "lost-control" : "other-loss";
}

/** One endgame from a saved start, on the dice `roll` names. */
export function playCrisis(
  start: CrisisStart,
  roll: number,
  content: CompiledContent,
  policy: SimulationPolicy,
  maxWeeks: number,
): CrisisPlay {
  if (!start.reachedCandidate) throw new Error("This game never reached a candidate");
  const { seed, difficultyId } = start.setup;
  const from = start.state.run.tick;
  const played = playOn(
    roll === 0 ? start.state : rerollHiddenDice(start.state, crisisRollSeed(seed, roll)),
    content,
    policy,
    from + maxWeeks,
  );
  const { run } = played.state;
  const status = run.status === "active" ? "incomplete" : run.status;
  const endingId = run.endingId ?? "max-ticks";
  return {
    difficultyId,
    seed,
    roll,
    result: crisisResult(status, lossFamily(endingId, status)),
    endingId,
    weeks: run.tick - from,
    attempts: nominatedCrises(played.state).map((crisis) => crisis.outcome ?? "open"),
    stalled: played.stalled,
    refusedCommands: played.refusedCommands,
  };
}

export interface CrisisDifficultySummary {
  readonly games: number;
  readonly reachedCandidate: number;
  readonly medianCandidateWeek: number | null;
  readonly medianStatedChancePercent: number | null;
  /** Median over the games where a rival was already counting down. */
  readonly medianRivalWeeksLeft: number | null;
  readonly plays: number;
  readonly results: Readonly<Record<CrisisResult, number>>;
  /** Wins that came after an earlier candidate had already failed. */
  readonly wonAfterSetback: number;
  readonly triedAgain: number;
  readonly stalled: number;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const present = (value: number | undefined): value is number => value !== undefined;

export function summariseCrises(
  starts: readonly CrisisStartSummary[],
  plays: readonly CrisisPlay[],
): Readonly<Record<string, CrisisDifficultySummary>> {
  const summaries: Record<string, CrisisDifficultySummary> = {};
  for (const difficultyId of new Set(starts.map((start) => start.difficultyId))) {
    const own = starts.filter((start) => start.difficultyId === difficultyId);
    const reached = own.filter((start) => start.reachedCandidate);
    const played = plays.filter((play) => play.difficultyId === difficultyId);
    const count = (result: CrisisResult) =>
      played.filter((play) => play.result === result).length;
    summaries[difficultyId.split(".").pop() ?? difficultyId] = {
      games: own.length,
      reachedCandidate: reached.length,
      medianCandidateWeek: median(reached.map((start) => start.tick)),
      medianStatedChancePercent: median(
        reached.map((start) => start.statedChancePercent).filter(present),
      ),
      medianRivalWeeksLeft: median(
        reached.map((start) => start.rivalWeeksLeft).filter(present),
      ),
      plays: played.length,
      results: {
        won: count("won"),
        "rival-first": count("rival-first"),
        "lost-control": count("lost-control"),
        "other-loss": count("other-loss"),
        "still-playing": count("still-playing"),
      },
      wonAfterSetback: played.filter(
        (play) => play.result === "won" && play.attempts.length > 1,
      ).length,
      triedAgain: played.filter((play) => play.attempts.length > 1).length,
      stalled: played.filter((play) => play.stalled).length,
    };
  }
  return summaries;
}

/** The table the command prints: one row per difficulty. */
export function crisisTable(
  summaries: Readonly<Record<string, CrisisDifficultySummary>>,
): string {
  const cell = (value: number | null, suffix = "") =>
    value === null ? "-" : `${String(value)}${suffix}`;
  const rows = Object.entries(summaries).map(([difficulty, summary]) => [
    difficulty,
    `${String(summary.reachedCandidate)} of ${String(summary.games)}`,
    cell(summary.medianCandidateWeek),
    cell(summary.medianStatedChancePercent, "%"),
    cell(summary.medianRivalWeeksLeft),
    cell(summary.plays),
    cell(summary.results.won),
    cell(summary.results["rival-first"]),
    cell(summary.results["lost-control"]),
    cell(summary.results["other-loss"]),
    cell(summary.results["still-playing"]),
    cell(summary.triedAgain),
    cell(summary.wonAfterSetback),
  ]);
  const header = [
    "Difficulty",
    "Games with a candidate",
    "Its week",
    "Stated chance",
    "Rival's weeks left",
    "Endgames",
    "Won",
    "Rival first",
    "Lost control",
    "Other loss",
    "Still playing",
    "Tried again",
    "Won after a setback",
  ];
  return [header, header.map(() => "---"), ...rows]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}
