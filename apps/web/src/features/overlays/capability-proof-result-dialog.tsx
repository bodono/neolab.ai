import type { ReactElement } from "react";
import { formatGameWeekInText } from "@neolab/sim/public";

import type { CapabilityProofResultPresentationQueueItemView } from "@neolab/sim/public";

function headline(
  outcome: CapabilityProofResultPresentationQueueItemView["outcome"],
): string {
  if (outcome === "confirmed") return "Capability proof confirmed";
  if (outcome === "inconclusive") return "Capability proof inconclusive";
  return "Capability claim disputed";
}

function nextStep(
  outcome: CapabilityProofResultPresentationQueueItemView["outcome"],
): string {
  if (outcome === "confirmed") {
    return "This result supports the claim. It is evidence, not certainty, and it says nothing about safety.";
  }
  if (outcome === "inconclusive") {
    return "Capability remains uncertain. Continue, retire, or deploy with that uncertainty.";
  }
  return "The dispute is now part of the record. Another attempt costs more time.";
}

function chanceText(
  chance: NonNullable<CapabilityProofResultPresentationQueueItemView["genuineChance"]>,
): string {
  const middle = (range: typeof chance.before) =>
    range.minimumPercent + range.maximumPercent;
  const change = middle(chance.after) - middle(chance.before);
  if (Math.abs(change) < 4) {
    // At either end of the scale the news is that tests have nothing left to give.
    if (chance.after.maximumPercent >= 97) {
      return "The lab is as sure as tests can make it. The rest only a launch can tell you.";
    }
    if (chance.after.minimumPercent <= 3) {
      return "The lab is as doubtful as tests can make it. It could still be wrong.";
    }
    return "This result tells the lab almost nothing new.";
  }
  const size = Math.abs(change) < 14 ? "a little " : "";
  return `This result makes it ${size}${change > 0 ? "more" : "less"} likely that the candidate is the real thing.`;
}

export function CapabilityProofResultDialog({
  item,
  onContinue,
}: {
  readonly item: CapabilityProofResultPresentationQueueItemView;
  readonly onContinue: () => void;
}): ReactElement {
  const titleId = `capability-proof-result-${item.historyId}`;
  return (
    <div className={`modal-backdrop proof-result-backdrop outcome-${item.outcome}`}>
      <section
        className={`capability-proof-result-dialog outcome-${item.outcome}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${titleId}-summary`}
        tabIndex={-1}
        data-modal-initial-focus
      >
        <header>
          <p className="eyebrow">
            CAPABILITY PROOF // ATTEMPT {item.attemptNumber} // RESULT RECORDED
          </p>
          <h2 id={titleId}>{headline(item.outcome)}</h2>
          <p id={`${titleId}-summary`}>
            {item.modelDisplayName} · {item.summary}
          </p>
        </header>

        <div className="proof-result-verdict" role="status">
          <span>{item.resultId.replaceAll("-", " ")}</span>
          <strong>
            {item.outcome === "confirmed"
              ? `${item.claimScope} supported`
              : `${item.claimScope} not established`}
          </strong>
        </div>

        {item.genuineChance === undefined ? null : (
          <section className="proof-result-chance" aria-label="Is it real?">
            <span>Is it real?</span>
            <strong>
              {item.genuineChance.before.label === item.genuineChance.after.label
                ? item.genuineChance.after.label
                : `${item.genuineChance.before.label} → ${item.genuineChance.after.label}`}
            </strong>
            <small>{chanceText(item.genuineChance)}</small>
          </section>
        )}

        <dl className="proof-result-facts">
          <div>
            <dt>Challenge</dt>
            <dd>{item.challengeName}</dd>
          </div>
          <div>
            <dt>Verifier</dt>
            <dd>{item.verifierName}</dd>
          </div>
          <div>
            <dt>Evidence</dt>
            <dd>{item.integrityLabel}</dd>
          </div>
          <div>
            <dt>Access used</dt>
            <dd>{item.accessLevelAtProof}/5</dd>
          </div>
          <div>
            <dt>Resolved</dt>
            <dd>{formatGameWeekInText(item.createdAtTick)}</dd>
          </div>
        </dl>

        <section className="proof-result-explanation">
          <p className="eyebrow">WHY THIS RESULT</p>
          <p>{item.explanation}</p>
        </section>

        {item.consequence === undefined ? null : (
          <section className="proof-result-consequence">
            <p className="eyebrow">IMMEDIATE CONSEQUENCE</p>
            <p>{item.consequence}</p>
          </section>
        )}

        <section className="proof-result-next">
          <p className="eyebrow">WHAT HAPPENS NEXT</p>
          <p>{nextStep(item.outcome)}</p>
        </section>

        <footer>
          <small>Saved to the proof record.</small>
          <button type="button" className="primary" onClick={onContinue}>
            Acknowledge result
          </button>
        </footer>
      </section>
    </div>
  );
}
