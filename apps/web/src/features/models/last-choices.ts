import { TRAINING_MIN_ERA_GPUS, type GameView } from "@neolab/sim/public";

type ProjectView = GameView["facilities"]["projects"][number];
type TrainingChoice = NonNullable<ProjectView["training"]>["choice"];
type LaunchMode = NonNullable<ProjectView["productisation"]>["mode"];
type AccessPolicy = GameView["models"]["cards"][number]["deployment"]["policy"];

function latest(
  view: GameView,
  matches: (project: ProjectView) => boolean,
): ProjectView | undefined {
  return view.facilities.projects.reduce<ProjectView | undefined>(
    (newest, project) =>
      project.status === "cancelled" ||
      !matches(project) ||
      (newest !== undefined && newest.createdAtTick > project.createdAtTick)
        ? newest
        : project,
    undefined,
  );
}

/** How the lab set up its last training run, or undefined before the first. */
export function lastTrainingChoice(view: GameView): TrainingChoice | undefined {
  return latest(view, (project) => project.training !== undefined)?.training?.choice;
}

/** The compute the last run's share of the free fleet comes to now. */
export function computeLikeLastTime(view: GameView, share: number): number {
  const most = Math.max(0, view.compute.trainableTeraflops);
  const least = Math.min(TRAINING_MIN_ERA_GPUS * view.compute.eraGpuTeraflops, most);
  return Math.min(most, Math.max(least, share * most));
}

/** Below this, a run is more likely to go wrong than not. */
export const EVEN_CHANCE = 0.5;

/**
 * The same share of the fleet as last time, unless the fleet has grown so much since
 * that the same share is a far bigger run, and would probably go wrong. Then it is the
 * biggest step up from the last run that has an even chance or better.
 */
export function runLikeLastTime(
  view: GameView,
  cleanChanceAt: (teraflops: number) => number | undefined,
): { readonly teraflops: number; readonly calmer: boolean } | undefined {
  const last = latest(view, (project) => project.training !== undefined)?.training;
  if (last?.choice.shareOfFreeCompute === undefined) return undefined;
  const teraflops = computeLikeLastTime(view, last.choice.shareOfFreeCompute);
  const same = { teraflops, calmer: false };
  const growth = teraflops - last.committedTeraflops;
  const chance = cleanChanceAt(teraflops);
  if (growth < last.committedTeraflops / 2 || (chance ?? 1) >= EVEN_CHANCE) return same;
  const least = computeLikeLastTime(view, 0);
  const smaller = [0.8, 0.6, 0.45, 0.3, 0.2, 0.1, 0]
    .map((share) => Math.max(least, last.committedTeraflops + growth * share))
    .find((size) => (cleanChanceAt(size) ?? 0) >= EVEN_CHANCE);
  return smaller === undefined || smaller >= teraflops
    ? same
    : { teraflops: smaller, calmer: true };
}

/**
 * How the lab launched its last model. A permanent release of the weights is never
 * offered as the usual thing to do, and nor is keeping a model to yourself.
 */
export function lastLaunchChoice(view: GameView): {
  readonly policy?: AccessPolicy;
  readonly mode?: LaunchMode;
} {
  const launch = latest(
    view,
    (project) => project.productisation !== undefined,
  )?.productisation;
  if (launch === undefined) return {};
  const deployment = view.models.cards.find(
    (card) => card.modelId === launch.modelId,
  )?.deployment;
  const policy = deployment?.plannedPolicy ?? deployment?.policy;
  return {
    mode: launch.mode,
    ...(policy === "guarded-api" || policy === "open-api" ? { policy } : {}),
  };
}
