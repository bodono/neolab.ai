import type { LabId, ModelId } from "../model/ids.ts";
import type {
  FlagValue,
  RivalCandidateCountdownState,
  GameState,
  RivalDeploymentCrisisStage,
} from "../model/state.ts";
import { compareCodePoints } from "../random/oracle.ts";
import { weeksUntilRivalLaunch } from "./pacing.ts";
import { DEFAULT_RIVAL_INTELLIGENCE } from "./signals.ts";

export interface RivalCandidateCountdownView {
  readonly labId: LabId;
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly estimateRangeWeeks: readonly [number, number];
  readonly estimateLabel: string;
  readonly confidence: "low" | "medium" | "high";
  readonly urgency: "monitoring" | "urgent" | "imminent";
  readonly finalDeploymentWarningActive: boolean;
  readonly finalDeploymentWarningAtTick?: number;
  /** Launch warnings before the latest one: about this model, and about anybody's. */
  readonly earlierWarnings: { readonly thisModel: number; readonly inAll: number };
  readonly stage: RivalDeploymentCrisisStage;
  readonly stageLabel: string;
  /** How it last answered the player. */
  readonly latestReaction?: "hurried" | "slowed";
}

/** The last quarter before a launch, when the player is warned it is close. */
export const RIVAL_LAUNCH_WARNING_WEEKS = 13;

/** On a rival's model and on the player's lab: how many such warnings there have been. */
export const LAUNCH_WARNINGS_FLAG = "race:launch-warnings";

export function launchWarnings(owner: {
  readonly flags: Readonly<Record<string, FlagValue>>;
}): number {
  const count = owner.flags[LAUNCH_WARNINGS_FLAG];
  return typeof count === "number" ? count : 0;
}

const RIVAL_DEPLOYMENT_CRISIS_STAGES: readonly {
  readonly stage: RivalDeploymentCrisisStage;
  readonly beginsAtFraction: number;
  readonly label: string;
}[] = [
  { stage: "confirmation", beginsAtFraction: 0, label: "Confirmation" },
  {
    stage: "containment-posture",
    beginsAtFraction: 0.15,
    label: "Containment posture",
  },
  { stage: "evidence-sprint", beginsAtFraction: 0.3, label: "Evidence sprint" },
  {
    stage: "pressure-collision",
    beginsAtFraction: 0.6,
    label: "Pressure collision",
  },
  { stage: "final-review", beginsAtFraction: 0.75, label: "Final review" },
  { stage: "rollout", beginsAtFraction: 0.85, label: "Rollout" },
];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Whether `later` comes after `earlier` in a rival's launch. */
export function rivalStageFollows(
  later: RivalDeploymentCrisisStage,
  earlier: RivalDeploymentCrisisStage,
): boolean {
  const order = RIVAL_DEPLOYMENT_CRISIS_STAGES.map(({ stage }) => stage);
  return order.indexOf(later) > order.indexOf(earlier);
}

export function rivalDeploymentCrisisStageLabel(
  stage: RivalDeploymentCrisisStage,
): string {
  return (
    RIVAL_DEPLOYMENT_CRISIS_STAGES.find((candidate) => candidate.stage === stage)
      ?.label ?? stage
  );
}

/** Half-width of the player's countdown estimate at an intelligence rating. */
function countdownEstimateRadius(intelligence: number): number {
  return Math.max(2, Math.round(10 * (1 - clamp(intelligence, 0, 100) * 0.008)));
}

/** How much of the largest possible error a shown range covers: nine times in ten. */
const SHOWN_ERROR_SHARE = 0.9;
/** Signs of a launch are easier to read once it is this close. */
const CLOSING_WEEKS = 13;

/** The largest error of an estimate made this many weeks before the launch. */
function countdownErrorAt(remainingWeeks: number, radius: number): number {
  return Math.max(2, radius * Math.min(1, remainingWeeks / CLOSING_WEEKS));
}

/**
 * Every number of weeks that could have produced this estimate. The range depends
 * on the estimate alone, so its width never gives away the real date.
 */
function countdownRange(estimate: number, radius: number): readonly [number, number] {
  const fits = (weeks: number): boolean =>
    Math.abs(weeks - estimate) <= SHOWN_ERROR_SHARE * countdownErrorAt(weeks, radius);
  const nearest = Math.max(0, Math.round(estimate));
  let minimum = nearest;
  let maximum = nearest;
  while (minimum > 0 && fits(minimum - 1)) minimum -= 1;
  while (fits(maximum + 1)) maximum += 1;
  return [minimum, maximum];
}

/**
 * The completion week the player's default-intelligence estimate implies.
 * Stage announcements and the final-year warning follow this rather than the
 * true date. Timed from the true date, they fired at fixed fractions of the
 * real duration and at exactly 13 weeks left, which pinned the deadline to
 * about a week while the displayed range stayed +/-8.
 */
export function perceivedCompletesAt(
  countdown: Readonly<RivalCandidateCountdownState>,
): number {
  return (
    countdown.completesAt +
    countdown.estimateNoiseUnit * countdownEstimateRadius(DEFAULT_RIVAL_INTELLIGENCE)
  );
}

export function rivalDeploymentCrisisStageAt(
  countdown: Readonly<RivalCandidateCountdownState>,
  atTick: number,
): RivalDeploymentCrisisStage {
  // A delayed rival was already publicly in rollout when its reviewers held it.
  if ((countdown.resolutionAttemptCount ?? 0) > 0) return "rollout";
  const duration = Math.max(1, perceivedCompletesAt(countdown) - countdown.startedAt);
  const progress = clamp((atTick - countdown.startedAt) / duration, 0, 1);
  return (
    [...RIVAL_DEPLOYMENT_CRISIS_STAGES]
      .reverse()
      .find((candidate) => progress >= candidate.beginsAtFraction)?.stage ??
    "confirmation"
  );
}

function rangeLabel(range: readonly [number, number]): string {
  const [minimum, maximum] = range;
  if (maximum <= 2) return "two weeks or less";
  return minimum === maximum
    ? `about ${String(maximum)} weeks`
    : `${String(minimum)}–${String(maximum)} weeks`;
}

/** Places an estimate inside a sentence: "in 12–28 weeks", "in two weeks or less". */
export function rivalLaunchTiming(estimateLabel: string): string {
  return `in ${estimateLabel}`;
}

/** Player-safe countdown projection: exact dates and stored noise never cross this boundary. */
export function projectRivalCandidateCountdowns(
  state: Readonly<GameState>,
  intelligenceRatings: Readonly<Record<string, number>>,
): readonly RivalCandidateCountdownView[] {
  return (Object.keys(state.world.rivals).sort() as LabId[]).flatMap((labId) => {
    const countdown = state.world.rivals[labId]?.candidateCountdown;
    const model = countdown === undefined ? undefined : state.models[countdown.modelId];
    if (countdown === undefined || countdown.status !== "active" || model === undefined) {
      return [];
    }
    const intelligence = clamp(
      intelligenceRatings[labId] ?? DEFAULT_RIVAL_INTELLIGENCE,
      0,
      100,
    );
    const latestReaction = countdown.reactions?.at(-1)?.kind;
    const radius = countdownEstimateRadius(intelligence);
    const actualRemaining = weeksUntilRivalLaunch(state, countdown);
    const range = countdownRange(
      actualRemaining +
        countdown.estimateNoiseUnit * countdownErrorAt(actualRemaining, radius),
      radius,
    );
    return [
      {
        labId,
        modelId: model.id,
        modelName: model.displayName,
        estimateRangeWeeks: range,
        estimateLabel: rangeLabel(range),
        confidence: intelligence >= 75 ? "high" : intelligence >= 45 ? "medium" : "low",
        urgency: range[1] <= 4 ? "imminent" : range[0] <= 13 ? "urgent" : "monitoring",
        finalDeploymentWarningActive: countdown.finalYearWarningIssued,
        ...(countdown.finalYearWarningAt === undefined
          ? {}
          : { finalDeploymentWarningAtTick: countdown.finalYearWarningAt }),
        earlierWarnings: {
          thisModel: Math.max(0, launchWarnings(model) - 1),
          inAll: Math.max(
            0,
            launchWarnings(state.labs[state.run.playerLabId] ?? { flags: {} }) - 1,
          ),
        },
        stage: rivalDeploymentCrisisStageAt(countdown, state.run.tick),
        stageLabel: rivalDeploymentCrisisStageLabel(
          rivalDeploymentCrisisStageAt(countdown, state.run.tick),
        ),
        ...(latestReaction === undefined ? {} : { latestReaction }),
      },
    ];
  });
}

/** The same launches, nearest first as far as the player can tell. */
export function rivalLaunchesByDistance(
  state: Readonly<GameState>,
  intelligenceRatings: Readonly<Record<string, number>>,
): readonly RivalCandidateCountdownView[] {
  const middle = ({
    estimateRangeWeeks: [soonest, latest],
  }: RivalCandidateCountdownView) => soonest + latest;
  return [...projectRivalCandidateCountdowns(state, intelligenceRatings)].sort(
    (left, right) =>
      middle(left) - middle(right) || compareCodePoints(left.labId, right.labId),
  );
}
