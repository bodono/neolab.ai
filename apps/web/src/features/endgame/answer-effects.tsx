import type { ReactElement } from "react";

interface AnswerEffectLine {
  readonly text: string;
  readonly good: boolean;
}

/** What an answer changes besides the weeks: the gains, then the price. */
export function AnswerEffects({
  effects,
}: {
  readonly effects: readonly AnswerEffectLine[];
}): ReactElement | null {
  if (effects.length === 0) return null;
  return (
    <span className="choice-effects">
      {effects.map(({ text, good }) => (
        <span key={text} className={good ? "gain" : "cost"}>
          {text}
        </span>
      ))}
    </span>
  );
}
