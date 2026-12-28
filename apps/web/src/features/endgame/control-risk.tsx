import type { ReactElement, ReactNode } from "react";

import type { ControlRiskEstimate } from "@neolab/sim/public";

/** "Low risk", or "Low to severe risk" while the lab knows too little to say. */
export function controlRiskText(risk: ControlRiskEstimate): string {
  return `${risk.label} risk`;
}

function evidenceText(risk: ControlRiskEstimate, canMeasureMore = true): string {
  const total = String(risk.traitsTotal);
  if (risk.traitsMeasured === 0) {
    const guess = `You have measured none of this model's ${total} safety traits, so the answer is close to a guess.`;
    return canMeasureMore ? `${guess} Evaluating this model narrows it.` : guess;
  }
  const measured =
    risk.traitsMeasured === risk.traitsTotal
      ? `You have measured all ${total} of this model's safety traits.`
      : `You have measured ${String(risk.traitsMeasured)} of this model's ${total} safety traits.`;
  return risk.lowest === risk.highest || !canMeasureMore
    ? measured
    : `${measured} More evaluations of it narrow the answer.`;
}

/** What the risk words mean and what they rest on, said once above the choices. */
export function ControlRiskLegend({
  risk,
  children,
}: {
  readonly risk: ControlRiskEstimate;
  readonly children?: ReactNode;
}): ReactElement {
  return (
    <aside className="control-risk-legend">
      <strong>Can we stop it?</strong>
      <p>
        This is the risk that the lab loses control on each route, if the model really is
        superintelligent. A model that isn&apos;t can get away too, though less often. It
        is never zero.
      </p>
      <p>
        Low is under about 1 in 10, medium is up to about 1 in 3, and severe is worse.
      </p>
      <p>{evidenceText(risk)}</p>
      {children}
    </aside>
  );
}

/** The same answer for one order, inside the window that sends it. */
export function ControlRiskNote({
  risk,
  finalOrder = false,
}: {
  readonly risk: ControlRiskEstimate;
  /** The clock is stopped for the last order, so nothing more can be measured. */
  readonly finalOrder?: boolean;
}): ReactElement {
  return (
    <div className={`control-risk-note stop-${risk.highest}`}>
      <span>Can we stop it?</span>
      <strong>{controlRiskText(risk)}</strong>
      <small>
        If the model really is superintelligent, and less if it isn&apos;t.{" "}
        {evidenceText(risk, !finalOrder)} The risk is never zero.
      </small>
    </div>
  );
}
