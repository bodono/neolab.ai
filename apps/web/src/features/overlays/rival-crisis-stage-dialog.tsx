import type { ReactElement } from "react";

interface RivalCrisisStageAnnouncement {
  readonly labName: string;
  readonly modelName: string;
  readonly kind: "entered" | "completed";
}

function headline({ kind, labName }: RivalCrisisStageAnnouncement): string {
  return kind === "entered"
    ? `${labName} has a candidate`
    : `${labName} has completed rollout`;
}

type Line = (labName: string, modelName: string) => string;

/** One for each time a rival gets this far. Nobody outside knows if the model is real. */
const ENTERED: readonly [Line, ...Line[]] = [
  (lab, model) =>
    `${lab} thinks ${model} might be the one. It might also be a very good imitation, and ${lab} doesn't know which either.`,
  (lab, model) =>
    `${lab} has stopped answering questions about ${model}, which is an answer. What ${model} really is, ${lab} can't tell yet.`,
  (lab, model) =>
    `${lab} is showing ${model} to its board this week, with the blinds down. Nobody in the room can say for certain what they are looking at.`,
  (lab, model) =>
    `${model} meets every requirement that ${lab} could think of. ${lab} would love to know whether it is the real thing. So would you.`,
  (lab, model) =>
    `${lab} has given ${model} a room of its own, with a guard. It is either history or a very expensive room.`,
  (lab, model) =>
    `${lab} has asked three professors whether ${model} is the real thing. It got four answers, and one of them was from ${model}.`,
  (lab, model) =>
    `The lights at ${lab} have been on since Tuesday. ${model} passed every test that anybody could find, so they are writing harder ones.`,
  (lab, model) =>
    `${lab} has ordered a cake with ${model} on it, and has asked the bakery to leave room for a question mark.`,
];

const COMPLETED: readonly [Line, ...Line[]] = [
  (_lab, model) =>
    `${model} has left the last stage of its rollout. Whatever it is, it is out there now.`,
  (lab, model) =>
    `${model} is out in the world, and ${lab} is holding its breath like everybody else.`,
];

function summary(
  { kind, labName, modelName }: RivalCrisisStageAnnouncement,
  earlier: number,
): string {
  const lines = kind === "entered" ? ENTERED : COMPLETED;
  return (lines[earlier % lines.length] ?? lines[0])(labName, modelName);
}

export function RivalCrisisStageDialog({
  announcement,
  earlier = 0,
  estimateLabel,
  onOpenRivalWatch,
  onContinue,
}: {
  readonly announcement: RivalCrisisStageAnnouncement;
  /** How often news like this has come before. */
  readonly earlier?: number;
  /** Our own guess at the weeks left. */
  readonly estimateLabel: string | undefined;
  readonly onOpenRivalWatch: () => void;
  readonly onContinue: () => void;
}): ReactElement {
  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog rival-crisis-stage-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rival-crisis-stage-title"
      >
        <p className="eyebrow">THE RACE // A RIVAL CANDIDATE</p>
        <h2 id="rival-crisis-stage-title">{headline(announcement)}</h2>
        {announcement.kind === "entered" && estimateLabel !== undefined ? (
          <div className="rival-crisis-stage-transition">
            <span>Our guess at their launch</span>
            <strong>{estimateLabel}</strong>
          </div>
        ) : null}
        <p>{summary(announcement, earlier)}</p>
        {announcement.kind === "entered" && earlier === 0 ? (
          <p>
            If it is real and it works, the race is over. If it is not, they lose months,
            and you will hear about it.
          </p>
        ) : null}
        <div className="exit-dialog-actions">
          <button className="secondary" type="button" onClick={onContinue}>
            Continue
          </button>
          <button className="primary" type="button" autoFocus onClick={onOpenRivalWatch}>
            Open rival watch
          </button>
        </div>
      </section>
    </div>
  );
}
