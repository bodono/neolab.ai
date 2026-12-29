import type { ReactElement } from "react";

import type { GameView } from "../../runtime/index.ts";
import { AnswerEffects } from "./answer-effects.tsx";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
type PressureAction = Extract<
  ActiveEndgame["stageActions"],
  { readonly kind: "pressure-collision" }
>;
type PressureOption = PressureAction["options"][number];

function weeksText(weeks: number): string {
  return `${String(weeks)} ${weeks === 1 ? "week" : "weeks"}`;
}

/** What an answer to outside pressure does to the launch date. */
export function pressureWeeksText(
  option: Pick<PressureOption, "waitsWeeks" | "savesWeeks">,
): string {
  if (option.waitsWeeks > 0) return `The launch waits ${weeksText(option.waitsWeeks)}`;
  if (option.savesWeeks > 0) return `Up to ${weeksText(option.savesWeeks)} off the trial`;
  return "No change to the timetable";
}

/** Outside pressure on the lab, asked once in a window of its own on every page. */
export function PressureDecisionDialog({
  actions,
  raceLine,
  onChoose,
  onDefer,
}: {
  readonly actions: PressureAction;
  readonly raceLine?: string | undefined;
  readonly onChoose: (id: PressureOption["id"]) => void;
  readonly onDefer: () => void;
}): ReactElement {
  const tone = actions.category === "political" ? "institutional" : "operational";
  return (
    <div className={`modal-backdrop rollout-decision-backdrop tone-${tone}`}>
      <section
        className={`rollout-decision-dialog rollout-decision-dialog-${tone}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pressure-decision-dialog-title"
      >
        <header>
          <div>
            <p className="eyebrow">
              {actions.category.toUpperCase()} PRESSURE // DECISION REQUIRED
            </p>
            <h2 id="pressure-decision-dialog-title">{actions.title}</h2>
            <p>{actions.body}</p>
          </div>
          <span>ANSWER NEEDED</span>
        </header>

        {raceLine === undefined ? null : (
          <div className="rollout-decision-clock-warning">
            <span>The race</span>
            <strong>{raceLine}</strong>
          </div>
        )}

        <div className="rollout-decision-options">
          {actions.options.map((option, index) => (
            <button key={option.id} type="button" onClick={() => onChoose(option.id)}>
              <span className="rollout-option-number">
                OPTION {String(index + 1).padStart(2, "0")}
              </span>
              <strong>{option.label}</strong>
              <small>{option.consequence}</small>
              <b className="choice-weeks">{pressureWeeksText(option)}</b>
              <AnswerEffects effects={option.effects} />
              <span className="rollout-option-action">Choose response →</span>
            </button>
          ))}
        </div>

        <footer>
          <p>
            You can decide later, but your launch cannot move on without an answer, and
            the other labs will not wait for you.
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
