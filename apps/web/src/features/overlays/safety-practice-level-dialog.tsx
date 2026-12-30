import type { ReactElement } from "react";

import type { SafetyPracticeLevelPresentationQueueItemView } from "@neolab/sim/public";
import { lessBy, moreBy } from "../models/signed-benefit.ts";

interface Improvement {
  readonly label: string;
  readonly value: string;
}

function improvementRows(
  item: SafetyPracticeLevelPresentationQueueItemView,
): readonly Improvement[] {
  const previous = item.previousBenefits;
  const current = item.currentBenefits;
  const rows: Improvement[] = [];
  const auditGain =
    current.auditTimeReductionPercent - previous.auditTimeReductionPercent;
  if (auditGain > 0) {
    rows.push({ label: "Faster independent audits", value: `+${String(auditGain)}%` });
  }
  const cashGain =
    current.evaluationCashReductionPercent - previous.evaluationCashReductionPercent;
  if (cashGain > 0) {
    rows.push({ label: "Lower evaluation cash cost", value: `+${String(cashGain)}%` });
  }
  const uncertaintyGain =
    current.estimateUncertaintyReduction - previous.estimateUncertaintyReduction;
  if (uncertaintyGain > 0) {
    rows.push({
      label: "Narrower estimate uncertainty",
      value: `−${String(uncertaintyGain)}`,
    });
  }
  const detectionGain =
    current.anomalyDetectionBonusPercent - previous.anomalyDetectionBonusPercent;
  if (detectionGain > 0) {
    rows.push({
      label: "Better anomaly detection",
      value: `+${detectionGain.toFixed(1)}%`,
    });
  }
  const traitGain = current.automaticSafetyTraits - previous.automaticSafetyTraits;
  if (traitGain > 0) {
    rows.push({
      label: "Safety traits read on every new model",
      value: `+${String(traitGain)}`,
    });
  }
  if (
    current.readingAccuracyPercent !== undefined &&
    current.readingAccuracyPercent !== previous.readingAccuracyPercent
  ) {
    rows.push({
      label:
        previous.readingAccuracyPercent === undefined
          ? "Your team can now judge whether a candidate is real"
          : `Better judgement of candidates, from ${String(previous.readingAccuracyPercent)}%`,
      value: `${String(current.readingAccuracyPercent)}%`,
    });
  }
  return rows;
}

/** What the better team now makes of one candidate. The number beside it is the chance. */
function secondLookText(
  look: SafetyPracticeLevelPresentationQueueItemView["secondLooks"][number],
): string {
  const view = look.saysGenuine ? "it is real" : "it isn't real";
  const verdict = {
    "first-view": `The team now has a view of its own: ${view}.`,
    "same-view": `The team still thinks ${look.saysGenuine ? "so" : "not"}.`,
    "changed-mind": `The team has changed its mind: it now thinks ${view}.`,
  }[look.outcome];
  return `chance that ${look.modelDisplayName} is real. ${verdict}`;
}

/** Said once under the list, however many candidates were looked at again. */
function secondLookNotes(
  looks: SafetyPracticeLevelPresentationQueueItemView["secondLooks"],
): readonly string[] {
  return [
    ...(looks.some(({ outcome }) => outcome === "same-view")
      ? [
          "A better team is right a little more often, so the same view counts for more now.",
        ]
      : []),
    ...(looks.some(({ unlikelyAllTheSame }) => unlikelyAllTheSame)
      ? [
          "Most models this strong aren't real, so a chance can stay under half even when the team says yes.",
        ]
      : []),
  ];
}

export function SafetyPracticeLevelDialog({
  item,
  onContinue,
  onReview,
}: {
  readonly item: SafetyPracticeLevelPresentationQueueItemView;
  readonly onContinue: () => void;
  readonly onReview: () => void;
}): ReactElement {
  const improvements = improvementRows(item);
  const levelsGained = item.toLevel - item.fromLevel;
  return (
    <div className="modal-backdrop safety-practice-level-backdrop">
      <section
        className="safety-practice-level-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`safety-practice-level-${String(item.toLevel)}`}
        data-modal-initial-focus
        tabIndex={-1}
      >
        <header className="safety-practice-level-hero">
          <div>
            <p className="eyebrow">INSTITUTIONAL MILESTONE // SAFETY PRACTICE</p>
            <h2 id={`safety-practice-level-${String(item.toLevel)}`}>
              Safety Practice reaches Level {item.toLevel}.
            </h2>
            <p className="safety-practice-level-name">{item.toLabel}</p>
          </div>
          <div className="safety-practice-level-badge" aria-label="Level up">
            <span>LEVEL UP</span>
            <strong>{item.toLevel}</strong>
            <small>/ 10</small>
          </div>
        </header>

        <p className="safety-practice-level-summary">
          <strong>{item.evaluationDisplayName}</strong> on {item.modelDisplayName} added +
          {item.practiceXpGained} permanent practice XP. The lab advanced from Level{" "}
          {item.fromLevel} · {item.fromLabel}
          {levelsGained > 1 ? `, crossing ${String(levelsGained)} levels at once` : ""}.
        </p>

        <div
          className="safety-practice-level-track"
          aria-label="Safety Practice progress"
        >
          <span>LEVEL {item.fromLevel}</span>
          <div>
            <i style={{ width: `${String(Math.min(100, item.newPracticeXp))}%` }} />
          </div>
          <strong>LEVEL {item.toLevel}</strong>
          <small>{item.newPracticeXp} / 100 XP</small>
        </div>

        <section
          className="safety-practice-level-benefits"
          aria-labelledby="benefits-now-active"
        >
          <header>
            <p className="eyebrow" id="benefits-now-active">
              PERMANENT LAB MUSCLE // BENEFITS NOW ACTIVE
            </p>
            <p>Permanent, for every model you build from now on.</p>
          </header>
          <div className="safety-practice-benefit-grid">
            <article>
              <strong>{lessBy(item.currentBenefits.auditTimeReductionPercent)}%</strong>
              <span>evaluation FLOPs / audit time</span>
            </article>
            <article>
              <strong>
                {lessBy(item.currentBenefits.evaluationCashReductionPercent)}%
              </strong>
              <span>evaluation cash cost</span>
            </article>
            <article>
              <strong>{lessBy(item.currentBenefits.estimateUncertaintyReduction)}</strong>
              <span>estimate uncertainty</span>
            </article>
            <article>
              <strong>
                {moreBy(item.currentBenefits.anomalyDetectionBonusPercent, 1)}%
              </strong>
              <span>anomaly detection</span>
            </article>
            <article>
              <strong>{item.currentBenefits.automaticSafetyTraits} of 4</strong>
              <span>safety traits roughly read on every new model</span>
            </article>
            <article>
              <strong>
                {item.currentBenefits.readingAccuracyPercent === undefined
                  ? "None"
                  : `${String(item.currentBenefits.readingAccuracyPercent)}%`}
              </strong>
              <span>
                {item.currentBenefits.readingAccuracyPercent === undefined
                  ? "view yet on whether a candidate is real"
                  : "of the time, your team is right about whether a candidate is real"}
              </span>
            </article>
          </div>
        </section>

        {item.secondLooks.length === 0 ? null : (
          <section className="safety-practice-improvements">
            <p className="eyebrow">YOUR TEAM LOOKED AGAIN</p>
            <ul>
              {item.secondLooks.map((look) => (
                <li key={look.modelId}>
                  <strong>{look.chanceLabel}</strong>
                  <span>{secondLookText(look)}</span>
                </li>
              ))}
            </ul>
            {secondLookNotes(item.secondLooks).map((note) => (
              <p key={note}>{note}</p>
            ))}
          </section>
        )}

        {improvements.length === 0 ? null : (
          <section className="safety-practice-improvements">
            <p className="eyebrow">WHAT IMPROVED THIS TIME</p>
            <ul>
              {improvements.map((improvement) => (
                <li key={improvement.label}>
                  <strong>{improvement.value}</strong>
                  <span>{improvement.label}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="safety-practice-next">
          {item.nextLevel === undefined ? (
            <>
              <span>HIGHEST PRACTICE LEVEL REACHED</span>
              <strong>Safety has become an institutional reflex.</strong>
            </>
          ) : (
            <>
              <span>NEXT MILESTONE // LEVEL {item.nextLevel}</span>
              <strong>
                {item.pointsToNextLevel} more permanent practice XP required
                {item.nextThreshold === undefined
                  ? "."
                  : ` · ${String(item.nextThreshold)} XP total.`}
              </strong>
            </>
          )}
        </div>

        <footer>
          <p>The evaluation team marks the milestone.</p>
          <div>
            <button className="secondary" type="button" onClick={onReview}>
              Review Safety Practice
            </button>
            <button className="primary" type="button" onClick={onContinue}>
              Celebrate, then continue
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
