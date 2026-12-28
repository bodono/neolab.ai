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
