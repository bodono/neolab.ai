import type { ReactElement } from "react";

import {
  formatValuation,
  type GameView,
  type RetentionPackage,
  type RosterResearcherView,
} from "@neolab/sim/public";

import { retentionOfferCommand } from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { starLossText } from "./star-loss.ts";

type RivalApproach = NonNullable<RosterResearcherView["rivalApproach"]>;

const OFFER_COPY: Readonly<
  Record<RetentionPackage, { readonly title: string; readonly body: string }>
> = {
  reassurance: {
    title: "Immediate reassurance",
    body: "Half of a cycle's salary and a kind word.",
  },
  serious: {
    title: "Serious retention package",
    body: "One and a half cycles' salary, and your name behind it.",
  },
  match: {
    title: "Match the rival's offer",
    body: "Eight cycles' salary at once. Word gets round.",
  },
};

function weeksText(weeks: number): string {
  return `${String(weeks)} week${weeks === 1 ? "" : "s"}`;
}

export function RivalApproachPanel({
  approach,
  researcher,
  runtime,
  view,
  onOffered,
}: {
  readonly approach: RivalApproach;
  readonly researcher: RosterResearcherView;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
  readonly onOffered: (message: string) => void;
}): ReactElement {
  const answered = approach.retentionResponseKind !== "none";
  const cost = starLossText(approach.ifTheyLeave, "if");
  return (
    <section
      className="researcher-ultimatum-panel researcher-poaching-panel"
      role="alert"
    >
      <div>
        <div className="researcher-poaching-heading">
          <p className="eyebrow">
            RIVAL APPROACH ·{" "}
            {approach.stage === "counteroffer"
              ? "FORMAL OFFER REPORTED"
              : "EARLY CONTACT"}
          </p>
          <span
            className={`condition-chip researcher-morale-chip ${researcher.morale.band}`}
          >
            Morale: {researcher.morale.label}
          </span>
        </div>
        <h3>
          {approach.rivalLabName} is recruiting {researcher.displayName}
        </h3>
        <p>
          You hear their answer in {weeksText(approach.resolvesInWeeks)}. Happy, loyal
          stars are harder to hire away, and a better offer helps. Nothing makes it
          certain.
        </p>
        {cost === undefined ? null : <p>{cost}</p>}
        <div
          className={`retention-response-status ${approach.retentionResponseKind}`}
          role="status"
        >
          <span>{answered ? "RESPONSE RECORDED" : "RESPONSE REQUIRED"}</span>
          <strong>
            {answered
              ? `${approach.retentionResponseLabel}: about ${String(approach.leavePercent)}% chance that they leave`
              : `With no offer: about ${String(approach.leavePercent)}% chance that they leave`}
          </strong>
          <small>
            {answered
              ? "This response is locked in."
              : "You can make one offer. It cannot be replaced or submitted twice."}
          </small>
        </div>
      </div>
      <div className="researcher-ultimatum-options retention-offers">
        {approach.offers.map((offer) => {
          const command = retentionOfferCommand(view, researcher.researcherId, {
            package: offer.package,
          });
          const validation = runtime.validate(command);
          const chosen = approach.retentionResponseKind === offer.package;
          return (
            <article className={chosen ? "selected" : undefined} key={offer.package}>
              <strong>{OFFER_COPY[offer.package].title}</strong>
              <p>
                {OFFER_COPY[offer.package].body}
                {offer.colleagueMorale > 0
                  ? ` Your other stars each lose ${String(offer.colleagueMorale)} morale.`
                  : ""}
              </p>
              {answered ? null : (
                <p className="retention-offer-odds">
                  About {String(offer.leavePercent)}% chance that they leave
                </p>
              )}
              <button
                className={offer.package === "serious" ? "primary" : "secondary"}
                type="button"
                disabled={!validation.ok}
                title={
                  validation.ok
                    ? undefined
                    : validation.errors.map((error) => error.message).join(" · ")
                }
                onClick={() => {
                  if (!validation.ok) return;
                  runtime.dispatch(command);
                  onOffered(validation.preview.summary);
                }}
              >
                {chosen
                  ? "Offer recorded ✓"
                  : `Offer ${formatValuation(offer.cashMillions)}${offer.aura > 0 ? ` + ${String(offer.aura)} Aura` : ""}`}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
