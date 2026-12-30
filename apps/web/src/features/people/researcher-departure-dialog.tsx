import type { ReactElement } from "react";

import type { StarLossView } from "@neolab/sim/public";

import {
  describeResearcherDeparture,
  type ResearcherDepartureCauseView,
  type ResearcherDepartureReason,
} from "./researcher-departure-copy.ts";
import { starLossText } from "./star-loss.ts";

/** How they turned the counter-offer down. One for each star that a lab may lose. */
const GOODBYES = [
  "They thanked you for it, twice.",
  "They said it was the nicest offer they had ever turned down.",
  "They took two days to decide, and brought in cake on both of them.",
  "They said your offer had made it much harder, and they meant it kindly.",
  "They have promised to visit. The team is holding them to it.",
  "They left their best chair to the newest person in the lab.",
  "They have written down where everything is, including the good biscuits.",
  "They asked whether they could still come to the summer party. They can.",
  "They shook everybody's hand, and then went round again for the ones they had missed.",
  "They asked to keep your offer, because nobody had ever written them a nicer letter.",
  "They cleaned the whiteboard, all but one line. It's rather a good line.",
  "They said that it was the work and not the people, and then had lunch with the people.",
] as const;

export function ResearcherDepartureDialog({
  researcherName,
  reason,
  cause,
  rivalLabName,
  leftAgainstOddsPercent,
  earlierDepartures = 0,
  loss,
  onReviewPeople,
  onResume,
}: {
  readonly researcherName: string;
  readonly reason: ResearcherDepartureReason | undefined;
  readonly cause?: ResearcherDepartureCauseView;
  readonly rivalLabName?: string;
  readonly leftAgainstOddsPercent?: number;
  readonly earlierDepartures?: number;
  readonly loss: StarLossView;
  readonly onReviewPeople: () => void;
  readonly onResume: () => void;
}): ReactElement {
  const cost = starLossText(loss, "now");
  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog exit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="researcher-departure-title"
      >
        <p className="eyebrow">PEOPLE ALERT // STAR RESEARCHER DEPARTED</p>
        <h2 id="researcher-departure-title">{researcherName} has left the lab</h2>
        <p>
          {reason === "poached" && rivalLabName !== undefined
            ? `They accepted an offer from ${rivalLabName}.`
            : describeResearcherDeparture(reason, cause)}
          {leftAgainstOddsPercent === undefined
            ? null
            : ` After your counter-offer there was a ${String(leftAgainstOddsPercent)}% chance of this. ${GOODBYES[earlierDepartures % GOODBYES.length] ?? GOODBYES[0]}`}
        </p>
        <p className="confirmation-warning">
          Their bonuses no longer apply.{cost === undefined ? null : ` ${cost}`}
        </p>
        <div className="exit-dialog-actions">
          <button className="secondary" type="button" onClick={onResume}>
            Acknowledge &amp; resume
          </button>
          <button className="primary" type="button" autoFocus onClick={onReviewPeople}>
            Review People
          </button>
        </div>
      </section>
    </div>
  );
}
