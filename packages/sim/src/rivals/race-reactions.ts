import type { DeepMutable } from "../engine/draft.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { LabId } from "../model/ids.ts";
import type {
  GameState,
  RivalCandidateCountdownState,
  RivalRaceReactionCause,
  RivalRaceReactionState,
} from "../model/state.ts";
import { tick } from "../model/units.ts";
import { compareCodePoints } from "../random/oracle.ts";
import {
  perceivedCompletesAt,
  RIVAL_LAUNCH_WARNING_WEEKS,
  rivalLaunchesByDistance,
} from "./candidate-forecast.ts";
import { rivalIntelligenceRatings } from "./intelligence.ts";

/**
 * The two ways rivals answer what the player does in public. A claim the world
 * believes makes the nearest rival hurry; a claim that fails or is withdrawn lets
 * every rival with a candidate slow down and check its own. Each rival does each of
 * them once per candidate, and both follow from its character, never from a draw.
 */

/** A rival this close is already launching: it can neither hurry nor stop. */
const LAUNCH_COMMITTED_WEEKS = 4;
/** However keen a rival is, haste saves no more than this share of what is left. */
const HURRY_LARGEST_SHARE = 0.25;

const HURRYING_CAUSES: ReadonlySet<RivalRaceReactionCause> = new Set([
  "confirmed-claim",
  "public-trial",
]);

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function rivalRaceReactionKind(
  cause: RivalRaceReactionCause,
): RivalRaceReactionState["kind"] {
  return HURRYING_CAUSES.has(cause) ? "hurried" : "slowed";
}

function liveCountdown(
  state: Readonly<GameState>,
  labId: LabId,
): RivalCandidateCountdownState | undefined {
  const countdown = state.world.rivals[labId]?.candidateCountdown;
  return countdown?.status === "active" ? countdown : undefined;
}

export function rivalReaction(
  countdown: Readonly<RivalCandidateCountdownState>,
  kind: RivalRaceReactionState["kind"],
): RivalRaceReactionState | undefined {
  return countdown.reactions?.find((reaction) => reaction.kind === kind);
}

/** Moves a launch by whole weeks, never to before this week. */
export function moveRivalLaunch(
  countdown: DeepMutable<RivalCandidateCountdownState>,
  weeks: number,
  now: number,
): void {
  const completesAt = tick(Math.max(now, countdown.completesAt + weeks));
  countdown.movedWeeks =
    (countdown.movedWeeks ?? 0) + (completesAt - countdown.completesAt);
  countdown.completesAt = completesAt;
}

/** The most this rival would hurry or slow by, from its character alone. */
function reactionLimitWeeks(
  state: Readonly<GameState>,
  labId: LabId,
  kind: RivalRaceReactionState["kind"],
): number {
  const personality = state.world.rivals[labId]?.personality;
  if (personality === undefined) return 0;
  return Math.round(
    kind === "slowed"
      ? clamp(4 + (personality.safetyCommitment - 30) * 0.12, 3, 12)
      : clamp(2 + (personality.raceUrgency - 60) * 0.15, 2, 8),
  );
}

/** Weeks this rival really moves its launch by, or 0 when it is too late to. */
function reactionWeeks(
  state: Readonly<GameState>,
  labId: LabId,
  kind: RivalRaceReactionState["kind"],
): number {
  const countdown = liveCountdown(state, labId);
  if (countdown === undefined) return 0;
  const weeksLeft = countdown.completesAt - state.run.tick;
  if (weeksLeft <= LAUNCH_COMMITTED_WEEKS) return 0;
  const limit = reactionLimitWeeks(state, labId, kind);
  return kind === "slowed"
    ? limit
    : Math.min(limit, Math.floor(weeksLeft * HURRY_LARGEST_SHARE));
}

/**
 * The most a rival could move by, from what the player can see. Its character alone
 * would promise eight weeks to a rival with ten weeks left, which can save two.
 */
function visibleLimitWeeks(
  state: Readonly<GameState>,
  labId: LabId,
  kind: RivalRaceReactionState["kind"],
  latestLaunchWeeks: number,
): number {
  const limit = reactionLimitWeeks(state, labId, kind);
  return kind === "slowed"
    ? limit
    : Math.max(1, Math.min(limit, Math.floor(latestLaunchWeeks * HURRY_LARGEST_SHARE)));
}

export interface ExpectedRivalReaction {
  readonly labId: LabId;
  readonly kind: RivalRaceReactionState["kind"];
  /** The most it would move by. The real figure would give away the launch date. */
  readonly limitWeeks: number;
}

/**
 * Who would react, as far as the player can tell. Only the nearest rival hurries, as
 * the race bar orders them, so the name a player is warned about is the name that acts.
 */
export function expectedRivalReactions(
  state: Readonly<GameState>,
  cause: RivalRaceReactionCause,
): readonly ExpectedRivalReaction[] {
  const kind = rivalRaceReactionKind(cause);
  const launches = rivalLaunchesByDistance(state, rivalIntelligenceRatings(state));
  return (kind === "hurried" ? launches.slice(0, 1) : launches).flatMap(
    ({ labId, estimateRangeWeeks: [, latest] }) => {
      const countdown = liveCountdown(state, labId);
      return countdown === undefined ||
        latest <= LAUNCH_COMMITTED_WEEKS ||
        rivalReaction(countdown, kind) !== undefined
        ? []
        : [{ labId, kind, limitWeeks: visibleLimitWeeks(state, labId, kind, latest) }];
    },
  );
}

const CAUSE_COPY: Readonly<Record<RivalRaceReactionCause, string>> = {
  "confirmed-claim": "after outside examiners confirmed your model",
  "public-trial": "after you showed your model in public",
  withdrawal: "after you withdrew your model",
  "failed-launch": "after your launch fell short",
};

/** What a hurrying rival does, without its date: follows its name and "is" or "will be". */
function hurryCopy(limitWeeks: number): string {
  const weeks = limitWeeks === 1 ? "a week" : `up to ${String(limitWeeks)} weeks`;
  return `it could launch ${weeks} sooner, with fewer safety checks`;
}

function slowCopy(
  reactions: readonly { readonly name: string; readonly limitWeeks: number }[],
): string {
  return reactions
    .map(({ name, limitWeeks }) => `${name} by about ${String(limitWeeks)} weeks`)
    .join(", ");
}

/** A warning to read before the choice that would cause it. */
export function describeExpectedReactions(
  state: Readonly<GameState>,
  cause: RivalRaceReactionCause,
  nameOf: (labId: LabId) => string,
): string | undefined {
  const reactions = expectedRivalReactions(state, cause).map((reaction) => ({
    ...reaction,
    name: nameOf(reaction.labId),
  }));
  const [first] = reactions;
  if (first === undefined) return undefined;
  if (first.kind === "hurried") {
    const when = cause === "confirmed-claim" ? "If they confirm it, " : "";
    return `${when}${first.name} will hurry: ${hurryCopy(first.limitWeeks)}.`;
  }
  return `Your rivals would slow down to check their own models: ${slowCopy(reactions)}.`;
}

/** For the record of a finished game, where nothing is hidden any more. */
export function describePastReaction(reaction: Readonly<RivalRaceReactionState>): string {
  const change = reaction.kind === "hurried" ? "sooner" : "later";
  const unit = reaction.weeks === 1 ? "week" : "weeks";
  return `${String(reaction.weeks)} ${unit} ${change} ${CAUSE_COPY[reaction.cause]}`;
}

/** What the player did that made this rival launch sooner, for a race that was lost. */
export function describeHurriedLaunch(
  countdown: Readonly<Pick<RivalCandidateCountdownState, "reactions">>,
): string | undefined {
  const hurried = countdown.reactions?.find(({ kind }) => kind === "hurried");
  return hurried === undefined
    ? undefined
    : `It hurried its launch by ${hurried.weeks === 1 ? "1 week" : `${String(hurried.weeks)} weeks`} ${CAUSE_COPY[hurried.cause]}.`;
}

/** How long a reaction stays news on the race bar. */
const NEWS_WEEKS = 4;

/** The latest reaction, while it is news. */
export function describeRecentReactions(
  state: Readonly<GameState>,
  nameOf: (labId: LabId) => string,
): string | undefined {
  const recent = (Object.keys(state.world.rivals).sort(compareCodePoints) as LabId[])
    .flatMap((labId) => {
      const latest = liveCountdown(state, labId)?.reactions?.at(-1);
      return latest === undefined || state.run.tick - latest.at > NEWS_WEEKS
        ? []
        : [
            {
              ...latest,
              name: nameOf(labId),
              limitWeeks:
                latest.limitWeeks ?? reactionLimitWeeks(state, labId, latest.kind),
            },
          ];
    })
    .sort((left, right) => right.at - left.at);
  const [first] = recent;
  if (first === undefined) return undefined;
  const cause = CAUSE_COPY[first.cause];
  return first.kind === "hurried"
    ? `${first.name} is hurrying ${cause}: ${hurryCopy(first.limitWeeks)}.`
    : `Rivals are checking their own models ${cause}. Later launches: ${slowCopy(
        recent.filter(({ at, kind }) => at === first.at && kind === first.kind),
      )}.`;
}

/** Moves the rivals that answer `cause`, and says so in the lab's own record. */
export function reactToPublicNews(
  tx: SimulationTransaction,
  cause: RivalRaceReactionCause,
): void {
  for (const { labId, kind, limitWeeks } of expectedRivalReactions(tx.read(), cause)) {
    const weeks = reactionWeeks(tx.read(), labId, kind);
    if (weeks === 0) continue;
    tx.update((draft) => {
      const countdown = draft.world.rivals[labId]?.candidateCountdown;
      if (countdown === undefined) throw new Error(`Missing countdown for ${labId}`);
      moveRivalLaunch(countdown, kind === "hurried" ? -weeks : weeks, draft.run.tick);
      // A rival that has stepped back from its launch warns the player again later.
      if (perceivedCompletesAt(countdown) - draft.run.tick > RIVAL_LAUNCH_WARNING_WEEKS) {
        countdown.finalYearWarningIssued = false;
      }
      countdown.reactions = [
        ...(countdown.reactions ?? []),
        { kind, cause, weeks, at: draft.run.tick, limitWeeks },
      ];
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary:
          kind === "hurried"
            ? `${labId} hurried ${CAUSE_COPY[cause]}: ${hurryCopy(limitWeeks)}.`
            : `${labId} put its launch back by about ${String(weeks)} weeks ${CAUSE_COPY[cause]}, to check its own model.`,
        category: "narrative",
        source: { kind: "system", id: `rival-reaction:${kind}:${labId}` },
        relatedIds: [labId, countdown.modelId],
      });
    });
    tx.emit({ kind: "rival-race-reaction", labId, reaction: kind, cause, weeks });
  }
}
