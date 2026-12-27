import type { ReactElement } from "react";

import {
  formatGameWeek,
  type AgiWorkCompletePresentationQueueItemView,
} from "@neolab/sim/public";

type Item = AgiWorkCompletePresentationQueueItemView;

/** What the lab's own people say about the thing they have just finished. */
const OPENING_DAY: Readonly<Record<Item["componentType"], string>> = {
  "project-panopticon":
    "The models now watch the models that watch the models. The nervous human at the end of the chain has asked for a more comfortable chair, and got it.",
  "world-engine":
    "It has a view on physics, markets, the weather and why the third data centre hums in B-flat. It was right about the weather. Facilities are looking into the hum.",
  "oracle-grid":
    "When a model finally has something important to say, everyone on Earth can hear it at once. The first test message was “hello”. The second was “sorry, wrong channel”.",
  "mirror-test":
    "The model predicted its own mistakes, explained its own reasoning and knew its own reflection in the logs. Then it asked who had been writing the logs.",
};

/** Where this leaves the lab on the road to a candidate. */
export function agiWorkRoadLine(worksComplete: number, worksTotal: number): string {
  const left = worksTotal - worksComplete;
  if (left <= 0) {
    return "All four works stand. From now on, a model of yours that is strong enough is a candidate. Whether it is real is a question no building can answer.";
  }
  if (left === 1) {
    return "Three of the four works stand. After one more, a model that is strong enough can be nominated.";
  }
  return left === 2
    ? "Two of the four works stand. That is half of a road nobody has walked to the end."
    : "One of the four works stands. Three to go, and nobody has turned round yet.";
}

export function AgiWorkCompleteDialog({
  item,
  onInspect,
  onContinue,
}: {
  readonly item: Item;
  readonly onInspect: () => void;
  readonly onContinue: () => void;
}): ReactElement {
  const titleId = `agi-work-${item.componentType}`;
  const allDone = item.worksComplete >= item.worksTotal;
  return (
    <div className="modal-backdrop discovery-backdrop">
      <section
        className="discovery-dialog player-milestone agi-work-complete-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-modal-initial-focus
        tabIndex={-1}
      >
        <p className="eyebrow">AGI PROGRAMME // {formatGameWeek(item.createdAtTick)}</p>
        <h2 id={titleId}>{item.displayName} is finished</h2>
        <p
          className="agi-work-count"
          role="img"
          aria-label={`${String(item.worksComplete)} of ${String(item.worksTotal)} works finished`}
        >
          {Array.from({ length: item.worksTotal }, (_, index) => (
            <span className={index < item.worksComplete ? "done" : ""} key={index} />
          ))}
        </p>
        <p className="milestone-summary">{OPENING_DAY[item.componentType]}</p>
        <p className="milestone-unlocks">
          <strong>FOR GOOD</strong>
          <span>{item.benefitLabel}</span>
        </p>
        <p className="agi-work-road">
          {agiWorkRoadLine(item.worksComplete, item.worksTotal)}
        </p>
        <div className="milestone-actions">
          <button className="primary" type="button" onClick={onContinue}>
            {allDone ? "On to the hard question" : "Back to work"}
          </button>
          <button className="secondary" type="button" onClick={onInspect}>
            Open the AGI page
          </button>
        </div>
      </section>
    </div>
  );
}
