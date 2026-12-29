/**
 * What an answer in the endgame changes, in one table that the rules apply and the
 * windows print. A choice whose price is hidden is not a choice.
 */
import type { DeepMutable } from "../engine/draft.ts";
import type { CrisisEvidenceLedgerState, LabState } from "../model/state.ts";
import { rating } from "../model/units.ts";

export interface AnswerEffects {
  readonly evidence?: number;
  readonly control?: number;
  readonly security?: number;
  readonly defence?: number;
  readonly legitimacy?: number;
  readonly benefit?: number;
  readonly prosperity?: number;
  /** Safety questions that nobody has answered. More of them is worse. */
  readonly openQuestions?: number;
  readonly governmentTrust?: number;
  /** How close to the government the lab looks. More of it is worse. */
  readonly captureConcern?: number;
}

export interface AnswerEffectLine {
  readonly text: string;
  readonly good: boolean;
}

const LABELS: Readonly<
  Record<keyof AnswerEffects, { readonly label: string; readonly lowerIsBetter?: true }>
> = {
  evidence: { label: "evidence" },
  control: { label: "control" },
  security: { label: "security" },
  defence: { label: "emergency defence" },
  legitimacy: { label: "legitimacy" },
  benefit: { label: "proof that it helps" },
  prosperity: { label: "shared prosperity" },
  openQuestions: { label: "open safety questions", lowerIsBetter: true },
  governmentTrust: { label: "government trust" },
  captureConcern: { label: "government capture concern", lowerIsBetter: true },
};

const ORDER = Object.keys(LABELS) as (keyof AnswerEffects)[];

export function combineAnswerEffects(
  ...parts: readonly (AnswerEffects | undefined)[]
): AnswerEffects {
  const total: Partial<Record<keyof AnswerEffects, number>> = {};
  for (const part of parts) {
    for (const key of ORDER) {
      const change = part?.[key];
      if (change !== undefined) total[key] = (total[key] ?? 0) + change;
    }
  }
  return total;
}

/** The gains first, then what they cost. */
export function answerEffectLines(effects: AnswerEffects): readonly AnswerEffectLine[] {
  const lines = ORDER.flatMap((key) => {
    const change = effects[key] ?? 0;
    if (change === 0) return [];
    const { label, lowerIsBetter } = LABELS[key];
    return [
      {
        text: `${change > 0 ? "+" : "−"}${String(Math.abs(change))} ${label}`,
        good: change > 0 !== (lowerIsBetter === true),
      },
    ];
  });
  return [...lines.filter(({ good }) => good), ...lines.filter(({ good }) => !good)];
}

function moved(value: number, change: number | undefined): ReturnType<typeof rating> {
  return rating(Math.max(0, Math.min(100, value + (change ?? 0))));
}

export function applyAnswerEffects(
  evidence: DeepMutable<CrisisEvidenceLedgerState>,
  lab: DeepMutable<LabState>,
  effects: AnswerEffects,
): void {
  evidence.evidenceBonus += effects.evidence ?? 0;
  evidence.controlBonus += effects.control ?? 0;
  evidence.securityBonus += effects.security ?? 0;
  evidence.defenceBonus += effects.defence ?? 0;
  evidence.legitimacyBonus += effects.legitimacy ?? 0;
  evidence.benefitBonus += effects.benefit ?? 0;
  evidence.prosperityReadinessBonus += effects.prosperity ?? 0;
  evidence.unresolvedAnomalyPressure += effects.openQuestions ?? 0;
  const { politics } = lab;
  politics.governmentTrust = moved(politics.governmentTrust, effects.governmentTrust);
  politics.captureConcern = moved(politics.captureConcern, effects.captureConcern);
}
