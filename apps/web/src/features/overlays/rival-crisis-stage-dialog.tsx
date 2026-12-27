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

function summary({ kind, labName, modelName }: RivalCrisisStageAnnouncement): string {
  return kind === "entered"
    ? `${labName} thinks ${modelName} might be the one. It might also be a very good imitation, and ${labName} doesn't know which either.`
    : `${modelName} has left the last stage of its rollout. Whatever it is, it is out there now.`;
}

export function RivalCrisisStageDialog({
  announcement,
  estimateLabel,
  onOpenRivalWatch,
  onContinue,
}: {
  readonly announcement: RivalCrisisStageAnnouncement;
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
        <p>{summary(announcement)}</p>
        {announcement.kind === "entered" ? (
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
