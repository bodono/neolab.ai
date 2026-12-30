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

/** How they went when the lab had made them no offer. */
const GOODBYES_WITHOUT_AN_OFFER = [
  "You had made no offer, so they wrote the goodbye cards themselves, one for each person in the lab.",
  "Nobody had asked them to stay, so they asked everybody to keep in touch.",
  "They said that no offer is also an answer, and then helped the newest person move into their desk.",
  "They waited until Friday in case you had an offer for them. Then they handed in their badge, their keys and a cake.",
  "They left the lab a plant, with a training schedule for the watering.",
  "They spent their last two weeks writing documentation, and people have read it.",
  "They had one condition for the farewell party: no slides. There was one slide.",
  "They left a list of everything they were in the middle of. It's a very good list, and rather long.",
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
  const inTurn = (lines: readonly [string, ...string[]]): string =>
    lines[earlierDepartures % lines.length] ?? lines[0];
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
            ? reason === "poached"
              ? ` ${inTurn(GOODBYES_WITHOUT_AN_OFFER)}`
              : null
            : ` After your counter-offer there was a ${String(leftAgainstOddsPercent)}% chance of this. ${inTurn(GOODBYES)}`}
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
