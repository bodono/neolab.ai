import type { ReactElement } from "react";

import type { PresentationQueueItemView } from "@neolab/sim/public";

type ResearcherPoachingPresentation = Extract<
  PresentationQueueItemView,
  { readonly kind: "researcher-poaching" }
>;

/** How the lab hears about it. They take turns, so a lab with many stars has new gossip. */
const RUMOURS = [
  "A rival has opened a private line to them.",
  "A recruiter took them out for coffee. It was a two-hour coffee.",
  "A recruiter has written to them by hand. Nobody has seen handwriting for years.",
  "A fruit basket has arrived at their desk. The card has a phone number on it.",
  "They have been asked to give a talk. The audience is one person, with a contract.",
  "An old colleague would love to catch up. The old colleague works in recruiting now.",
  "A job advert quotes their last paper. It is hard to think of anyone else who could apply.",
  "A recruiter has read all their papers, and has moved on to the ones they reviewed.",
  "A survey asked what they would change about their work. It also asked for a start date.",
  "Somebody has offered them a desk by the window. Their desk here is by the kettle.",
  "A hoodie has come in the post, in exactly the right size.",
  "A rival has named a meeting room after them. They have never been in it.",
  "A rival has sent a car for them. It's only for lunch, and it's a very long car.",
  "They have a new pen, with the name of another lab on it.",
  "A recruiter has joined their pottery class.",
  "They have been asked to judge a prize. The prize is a job.",
  "A postcard has come from another lab's roof terrace. It says 'Wish you were here', and names a salary.",
  "Somebody has sent them a key card that doesn't open any door in this building.",
  "A rival's chef has written to ask what they like for breakfast.",
  "A recruiter is sitting in the café downstairs, and has been since Tuesday.",
  "A rival has cited them eleven times in one paper. The paper is about something else.",
  "They have been asked what they would do with ten thousand GPUs. It was put as a hypothetical question.",
  "A small plant has arrived from a rival. The card says that it will need more light than it gets here.",
  "A stranger at a conference knew their coffee order, their thesis and their notice period.",
] as const;

const OFFERS = [
  "A formal offer is now on the table.",
  "The offer is in writing now, and it has a second page.",
  "There is a contract now, with a pen on top of it.",
  "The rival has named a number. It takes a moment to read out.",
  "The offer came by courier. The courier is waiting.",
  "There are two copies of the contract now, one to sign and one to keep.",
  "The start date has been filled in already. It's a Monday.",
  "The offer has a ribbon on it, and a deadline.",
] as const;

export function ResearcherPoachingDialog({
  item,
  ifTheyLeave,
  onReview,
  onDefer,
}: {
  readonly item: ResearcherPoachingPresentation;
  /** What the lab would lose and the rival would gain. */
  readonly ifTheyLeave?: string;
  readonly onReview: () => void;
  readonly onDefer: () => void;
}): ReactElement {
  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog exit-dialog researcher-poaching-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="researcher-poaching-title"
      >
        <p className="eyebrow">RIVAL APPROACH // RETENTION DECISION</p>
        <h2 id="researcher-poaching-title">
          {item.rivalLabName} is recruiting {item.researcherDisplayName}
        </h2>
        <p>
          {item.stage === "counteroffer"
            ? (OFFERS[item.earlierApproaches % OFFERS.length] ?? OFFERS[0])
            : (RUMOURS[item.earlierApproaches % RUMOURS.length] ?? RUMOURS[0])}{" "}
          The approach resolves in {item.resolvesInWeeks} week
          {item.resolvesInWeeks === 1 ? "" : "s"}.
        </p>
        <p className="confirmation-warning">
          {item.responseRecorded
            ? "Your retention response is recorded. The outcome is still uncertain."
            : "Review their dossier to submit a retention offer, or accept the risk that they leave."}
          {item.leavePercent === undefined
            ? ""
            : item.responseRecorded
              ? ` The chance that they leave is about ${String(item.leavePercent)}%.`
              : ` With no offer from you, the chance that they leave is about ${String(item.leavePercent)}%.`}
        </p>
        {ifTheyLeave === undefined ? null : <p>{ifTheyLeave}</p>}
        <div className="exit-dialog-actions">
          <button className="secondary" type="button" onClick={onDefer}>
            Decide later
          </button>
          <button className="primary" type="button" autoFocus onClick={onReview}>
            Review rival approach
          </button>
        </div>
      </section>
    </div>
  );
}
