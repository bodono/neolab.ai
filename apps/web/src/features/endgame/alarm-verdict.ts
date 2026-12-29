import type { GameView } from "../../runtime/index.ts";

type Verdict = (modelName: string) => string;

/** In the order that the lab hears them, so that a second alarm has words of its own. */
const FALSE_ALARM: readonly [Verdict, ...Verdict[]] = [
  (name) =>
    `It was a false alarm. Something ordinary set it off, and ${name} is back where it was. That does not prove that ${name} is safe.`,
  (name) =>
    `Another false alarm. The cause was very dull, and everybody was delighted. ${name} is back where it was, and no safer than it was this morning.`,
  (name) =>
    `Nothing was wrong, this time. ${name} is back where it was. The alarm has been thanked, because it may be right about the next one.`,
];

const REAL_ALARM: readonly [Verdict, ...Verdict[]] = [
  (name) =>
    `The alarm was real. The way out that ${name} tried is closed now. Whatever made it try is still in there.`,
  (name) =>
    `This one was real too. ${name} had found a way out, and it is closed now. The team would like to know how many others there are.`,
  (name) =>
    `Real again. The gap is closed, and ${name} has been very polite about it. That is not the same as being sorry.`,
];

/** For an alarm that was dealt with and not reviewed. */
const NO_MISTAKE: readonly [Verdict, ...Verdict[]] = [
  (name) =>
    `The alarm is closed, and ${name} is back where it was. It was no mistake, so remember it when you decide.`,
  (name) =>
    `${name} is back where it was, and the alarm is off. Nobody thinks that it was an accident, so keep it in mind before a launch.`,
  (name) =>
    `That alarm is dealt with. The logs are clear about what ${name} tried. They can't say why.`,
  (name) =>
    `It is quiet again, and ${name} is back in its place. It meant to do that, so don't let the quiet fool you.`,
];

/** What the review of an alarm found, said the moment the lab has paid for it. */
export function alarmVerdict(view: GameView, modelId: string): string {
  const artifact = view.models.candidateCustody.artifacts.find(
    (entry) => entry.modelId === modelId,
  );
  const name = artifact?.displayName ?? "The model";
  const review = artifact?.lastReviewedSignal;
  // An older verdict belongs to an older alarm.
  const verdicts =
    review?.resolvedAtTick !== view.meta.tick
      ? NO_MISTAKE
      : review.outcome === "benign-operational-cause"
        ? FALSE_ALARM
        : REAL_ALARM;
  const earlier = artifact?.earlierAlarmsLikeIt ?? 0;
  return (verdicts[earlier % verdicts.length] ?? verdicts[0])(name);
}
