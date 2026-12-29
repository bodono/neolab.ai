import type { GameView } from "../../runtime/index.ts";

/** For an alarm that was dealt with and not reviewed. The week picks one. */
const NO_MISTAKE = [
  "It was no mistake, so remember it when you decide.",
  "Nobody thinks that it was an accident, so keep it in mind before a launch.",
  "The logs are clear about what it tried. They can't say why.",
] as const;

/** What the review of an alarm found, said the moment the lab has paid for it. */
export function alarmVerdict(view: GameView, modelId: string): string {
  const artifact = view.models.candidateCustody.artifacts.find(
    (entry) => entry.modelId === modelId,
  );
  const name = artifact?.displayName ?? "The model";
  const review = artifact?.lastReviewedSignal;
  // An older verdict belongs to an older alarm.
  if (review?.resolvedAtTick === view.meta.tick) {
    return review.outcome === "benign-operational-cause"
      ? `It was a false alarm. Something ordinary set it off, and ${name} is back where it was. That does not prove that ${name} is safe.`
      : `The alarm was real. The way out that ${name} tried is closed now. Whatever made it try is still in there.`;
  }
  const lasting = NO_MISTAKE[view.meta.tick % NO_MISTAKE.length] ?? NO_MISTAKE[0];
  return `The alarm is closed, and ${name} is back where it was. ${lasting}`;
}
