import type { SimulationTransaction } from "../engine/transaction.ts";
import type {
  AutonomyEscalationStage,
  AutonomyEscalationState,
  GameState,
  LabState,
} from "../model/state.ts";
import { tick } from "../model/units.ts";
import { formatGameWeekInText } from "../presentation/calendar-copy.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";

/**
 * What the lab missed comes to light later, and somebody else finds it: the
 * accounts, a rival, a library. Until then an unseen move cost nothing, so a lab
 * that never looked paid less than a lab that did.
 *
 * It matters because each new model learns from the lab's old logs. What an
 * earlier model got away with is where the next one starts, until the logs are
 * read, published, or cleared by a rollback.
 */

/** Which moves a window tells about. The infrastructure bid is never missed. */
export type LateFindStage = Exclude<AutonomyEscalationStage, "infrastructure">;

const SEVERITY: readonly LateFindStage[] = ["experiments", "intrusion", "exfiltration"];

/** Nobody asks about anything this recent. */
export const LATE_FIND_AFTER_WEEKS = 10;
export const LATE_FIND_WEEKLY_CHANCE = 0.06;
/** Quiet weeks after one find before the next one. */
export const LATE_FIND_GAP_WEEKS = 20;

export const LATE_FIND_TOKEN = "LATE_FIND_ID";
export const EGRESS_EVENT_ID = "base:event.autonomy.egress-postmortem";

/** What the player did about it, as the event's memory tags say it. */
export const LATE_FIND_ANSWERS = {
  "autonomy-late:read": "read",
  "autonomy-late:published": "published",
  "autonomy-late:filed": "filed",
} as const;
type LateFindAnswer = (typeof LATE_FIND_ANSWERS)[keyof typeof LATE_FIND_ANSWERS];

function playerLab(state: Readonly<GameState>): LabState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Player lab is missing");
  return lab;
}

/** The model did it, and nobody at the lab has said a word about it. */
function unanswered(move: AutonomyEscalationState): boolean {
  return move.status === "ignored" && move.responseTag === undefined;
}

/** The last week in which the lab went through everything its models had done. */
function slateClearedAt(moves: readonly AutonomyEscalationState[]): number {
  return Math.max(
    -1,
    ...moves
      .filter(
        ({ stage, responseTag }) =>
          responseTag === "rolled-back" ||
          responseTag === "read" ||
          responseTag === "published" ||
          // An emergency in the power grid is gone through line by line, however it ends.
          (stage === "infrastructure" && responseTag !== undefined),
      )
      .map(({ resolvedAt }) => resolvedAt ?? -1),
  );
}

/** Moves nobody dealt with since then: missed, waved through or filed. */
export function carriedMoves(
  moves: readonly AutonomyEscalationState[],
): readonly AutonomyEscalationState[] {
  const clearedAt = slateClearedAt(moves);
  return moves.filter(
    (move) =>
      move.status === "ignored" && (move.resolvedAt ?? move.detectedAt) > clearedAt,
  );
}

/** The first escape has its own window, a few weeks later. */
function toldByPostmortem(
  state: Readonly<GameState>,
  move: AutonomyEscalationState,
): boolean {
  return (
    move.stage === "exfiltration" &&
    !Object.values(state.eventInstances).some(
      (event) =>
        event.definitionId === EGRESS_EVENT_ID && event.createdAt < move.detectedAt,
    )
  );
}

/** Once a week: has somebody outside noticed what the lab didn't? */
export function advanceLateFinds(tx: SimulationTransaction, random: RandomOracle): void {
  const state = tx.read();
  if (state.run.status !== "active" || state.endgame.stage !== "inactive") return;
  const moves = playerLab(state).autonomy.escalations;
  if (moves.some((move) => move.foundAt !== undefined && unanswered(move))) return;
  const now = state.run.tick;
  const lastFoundAt = Math.max(
    -LATE_FIND_GAP_WEEKS,
    ...moves.map((m) => m.foundAt ?? -LATE_FIND_GAP_WEEKS),
  );
  if (now - lastFoundAt < LATE_FIND_GAP_WEEKS) return;
  const missed = carriedMoves(moves).filter(
    (move) => unanswered(move) && !toldByPostmortem(state, move),
  );
  if (
    !missed.some((move) => now - move.detectedAt >= LATE_FIND_AFTER_WEEKS) ||
    random.uniform(randomKey("autonomy-late-find", String(now))) >=
      LATE_FIND_WEEKLY_CHANCE
  ) {
    return;
  }
  // Whoever pulls one thread gets the lot, so it is one window and not five.
  const found = new Set(missed.map(({ id }) => id));
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    for (const move of lab?.autonomy.escalations ?? []) {
      if (found.has(move.id)) move.foundAt = tick(now);
    }
  });
}

function foundMoves(state: Readonly<GameState>): readonly AutonomyEscalationState[] {
  return playerLab(state).autonomy.escalations.filter(
    (move) => move.foundAt !== undefined && unanswered(move),
  );
}

/** The window about them, told as the worst of what was found. */
export function lateFindOccurrence(
  state: Readonly<GameState>,
  stage: LateFindStage,
):
  | { readonly triggerKey: string; readonly tokens: Readonly<Record<string, string>> }
  | undefined {
  if (state.endgame.stage !== "inactive") return undefined;
  const found = foundMoves(state);
  const worst = SEVERITY.findLast((candidate) =>
    found.some((move) => move.stage === candidate),
  );
  const move = found.find((candidate) => candidate.stage === stage);
  if (worst !== stage || move?.foundAt === undefined) return undefined;
  return {
    triggerKey: `autonomy-late-find:${String(move.foundAt)}`,
    tokens: {
      [LATE_FIND_TOKEN]: String(move.foundAt),
      MODEL_NAME: state.models[move.modelId]?.displayName ?? "One of your models",
      WHEN: formatGameWeekInText(move.detectedAt),
    },
  };
}

/** How many moves came to light at once, for the window's own evidence. */
export function lateFindCount(state: Readonly<GameState>): number {
  return foundMoves(state).length;
}

/** Turns the answer into what the next model learns from it. */
export function settleLateFind(tx: SimulationTransaction): void {
  const state = tx.read();
  const [first] = foundMoves(state);
  if (first === undefined) return;
  const event = Object.values(state.eventInstances).find(
    (candidate) =>
      candidate.tokens[LATE_FIND_TOKEN] === String(first.foundAt) &&
      (candidate.status === "resolved" || candidate.status === "expired"),
  );
  if (event === undefined) return;
  const tags = state.decisionMemories
    .filter((memory) => memory.sourceEventInstanceId === event.id)
    .flatMap((memory) => memory.tags);
  const answer: LateFindAnswer =
    Object.entries(LATE_FIND_ANSWERS).find(([tag]) => tags.includes(tag))?.[1] ?? "filed";
  const answered = new Set(foundMoves(state).map(({ id }) => id));
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) return;
    for (const move of lab.autonomy.escalations) {
      if (!answered.has(move.id)) continue;
      move.responseTag = answer;
      move.resolvedAt = tick(draft.run.tick);
      if (answer !== "filed") move.status = "resolved";
    }
    // Filing it is one more warning let pass, and the models can count.
    lab.autonomy.undetectedPressure =
      answer === "filed" ? lab.autonomy.undetectedPressure + 1 : 0;
  });
}
