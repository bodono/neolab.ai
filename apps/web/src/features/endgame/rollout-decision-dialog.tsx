import type { ReactElement } from "react";

import type { GameView } from "../../runtime/index.ts";
import { AnswerEffects } from "./answer-effects.tsx";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
type RolloutAction = Extract<ActiveEndgame["stageActions"], { readonly kind: "rollout" }>;

const HAZARDOUS_OPTIONS = new Set([
  "defy-restriction",
  "allow-full-archive",
  "cancel-shutdown",
  "delegate-operation",
  "push-through",
]);

function humanLabel(value: string): string {
  return value.replaceAll("-", " ");
}

function weeksChangeText(weeks: number): string {
  if (weeks === 0) return "No change to the timetable";
  const amount = `${String(Math.abs(weeks))} ${Math.abs(weeks) === 1 ? "week" : "weeks"}`;
  return weeks > 0 ? `Adds ${amount}` : `Saves ${amount}`;
}

export function RolloutDecisionDialog({
  actions,
  raceLine,
  onChoose,
  onDefer,
}: {
  readonly actions: RolloutAction;
  readonly raceLine?: string | undefined;
  readonly onChoose: (id: string) => void;
  readonly onDefer: () => void;
}): ReactElement {
  const context = actions.decisionContext;
  const tone = context?.tone ?? "operational";

  return (
    <div className={`modal-backdrop rollout-decision-backdrop tone-${tone}`}>
      <section
        className={`rollout-decision-dialog rollout-decision-dialog-${tone}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rollout-decision-dialog-title"
      >
        <header>
          <div>
            <p className="eyebrow">
              {context?.eyebrow ?? "MID-ROLLOUT TWIST // DECISION REQUIRED"}
            </p>
            <h2 id="rollout-decision-dialog-title">
              {context?.title ?? "The route has met the world."}
            </h2>
            <p>
              {context?.body ??
                "Commitment did not remove human judgement. Time stands still until you answer."}
            </p>
          </div>
          <span>ROUTE DECISION OPEN</span>
        </header>

        <div className="rollout-decision-clock-warning">
          <span>{humanLabel(actions.currentBeat)} · route held</span>
          <strong>{raceLine ?? "Time stands still until you answer."}</strong>
        </div>

        <div className="rollout-decision-options">
          {actions.options.map((option, index) => (
            <button
              className={HAZARDOUS_OPTIONS.has(option.id) ? "hazardous" : undefined}
              key={option.id}
              type="button"
              disabled={option.blocker !== undefined}
              onClick={() => onChoose(option.id)}
            >
              <span className="rollout-option-number">
                OPTION {String(index + 1).padStart(2, "0")}
              </span>
              <strong>{option.label}</strong>
              <small>{option.consequence}</small>
              <b className="choice-weeks">
                {option.blocker ?? weeksChangeText(option.weeksChange)}
              </b>
              <AnswerEffects effects={option.effects} />
              <span className="rollout-option-action">
                {option.blocker === undefined ? "Commit response →" : "Not available"}
              </span>
            </button>
          ))}
        </div>

        <footer>
          <p>
            The clock stays stopped until you answer. The question also waits in the
            crisis command room.
          </p>
          <button
            className="secondary rollout-decision-defer"
            type="button"
            onClick={onDefer}
          >
            Decide later
          </button>
        </footer>
      </section>
    </div>
  );
}
