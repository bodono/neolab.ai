import type { CompiledContent } from "@neolab/content-schema";
import {
  advanceOneTick,
  endgameClockStopReason,
  projectGameView,
  type GameCommand,
  type GameState,
  type GameView,
} from "@neolab/sim";

import { EXPERT_POLICY } from "../policies.ts";
import {
  guidedOpeningProgress,
  newGame,
  playerContext,
  policyDecisionDue,
  policyDecisions,
} from "../runner.ts";
import type {
  AvailableCommandView,
  BalanceRunSpecification,
  SimulationPolicy,
} from "../types.ts";
import { GameChecker, type Finding } from "./rules.ts";

/** Numbers that look random and are the same every time for the same game and week. */
function dice(seed: string, week: number): () => number {
  let state = week + 1;
  for (const letter of seed) state = Math.imul(state ^ letter.charCodeAt(0), 0x01000193);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((state ^ (state >>> 13)) >>> 0) / 0x1_0000_0000;
  };
}

/** How often the restless player presses something that no plan asked for. */
const WHIM_CHANCE = 0.12;

/**
 * Runs the lab as well as the expert does, but answers every event at random and
 * now and then presses a button to see what it does. The expert alone always
 * picks its favourite, and half of the game would never be looked at.
 */
export const RESTLESS_POLICY: SimulationPolicy = {
  id: "expert",
  decide(view, available, preview) {
    const roll = dice(view.seed, view.game.meta.tick);
    const pick = <T>(from: readonly T[]): T | undefined =>
      from[Math.floor(roll() * from.length)];
    const answers = new Map<string, AvailableCommandView[]>();
    for (const candidate of available) {
      if (candidate.command.kind !== "respond-to-decision-event") continue;
      const { instanceId } = candidate.command;
      answers.set(instanceId, [...(answers.get(instanceId) ?? []), candidate]);
    }
    const planned: GameCommand[] = EXPERT_POLICY.decide(view, available, preview).filter(
      ({ kind }) => kind !== "respond-to-decision-event",
    );
    for (const options of answers.values()) {
      const answer = pick(options);
      if (answer !== undefined) planned.unshift(answer.command);
    }
    if (roll() < WHIM_CHANCE) {
      const whim = pick(
        available.filter(
          ({ category }) => category !== "event" && category !== "allocation",
        ),
      );
      if (whim !== undefined) planned.push(whim.command);
    }
    return planned;
  },
};

export interface CheckedGame {
  readonly weeks: number;
  readonly endingId: string | undefined;
  readonly findings: readonly Finding[];
}

/** Plays one whole game and looks at every week of it. */
export function playCheckedGame(
  setup: Pick<
    BalanceRunSpecification,
    "seed" | "difficultyId" | "leaderId" | "mandateId" | "opening"
  >,
  policy: SimulationPolicy,
  content: CompiledContent,
  maxWeeks: number,
  onWeek: (state: Readonly<GameState>, view: Readonly<GameView>) => void = () =>
    undefined,
): CheckedGame {
  const checker = new GameChecker(content);
  let state = newGame(setup, content);
  const look = (): void => {
    const view = projectGameView(state, content, playerContext(state));
    checker.look(state, view);
    onWeek(state, view);
  };
  try {
    look();
    let decidedOpening = guidedOpeningProgress(state);
    let stoppedFor = 0;
    while (state.run.status === "active" && state.run.tick < maxWeeks) {
      let acted = false;
      const opening = guidedOpeningProgress(state);
      if (policyDecisionDue(state) || opening !== decidedOpening) {
        decidedOpening = opening;
        for (const step of policyDecisions(state, content, policy)) {
          if (step.errors !== undefined) continue;
          checker.command(step.command, state, step.state);
          state = step.state;
          acted = true;
        }
      }
      if (acted) look();
      if (state.run.status !== "active") break;
      const stopped = endgameClockStopReason(state);
      if (stopped !== undefined) {
        stoppedFor += 1;
        if (!acted || stoppedFor > 16) {
          checker.report(
            "stuck",
            `the clock waits for an answer: ${stopped}`,
            state.run.tick,
          );
          break;
        }
        continue;
      }
      stoppedFor = 0;
      state = advanceOneTick(state, content).state;
      look();
    }
  } catch (error) {
    // The game stops here for a player too, so what came before still counts.
    const { message, stack = message } =
      error instanceof Error ? error : new Error(String(error));
    checker.report("crash", message.slice(0, 200), state.run.tick, stack);
  }
  return {
    weeks: state.run.tick,
    endingId: state.run.endingId,
    findings: checker.findings,
  };
}
