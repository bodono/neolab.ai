import type { ReactElement } from "react";

import { formatGameWeek } from "@neolab/sim/public";
import type { RivalCandidateSetbackPresentationQueueItemView } from "@neolab/sim/public";

interface SetbackCopy {
  readonly verdict: string;
  readonly status: string;
  readonly title: string;
  readonly deck: string;
  readonly resultLabel: string;
  readonly result: string;
  readonly raceEffect: string;
  readonly survivingCapacity: string;
}

function possessive(name: string): string {
  return `${name}${name.endsWith("s") ? "’" : "’s"}`;
}

function setbackCopy(item: RivalCandidateSetbackPresentationQueueItemView): SetbackCopy {
  const elapsed = `${String(item.elapsedWeeks)}-week`;
  switch (item.outcome) {
    case "false-dawn":
      return {
        verdict: "RIVAL FALSE DAWN",
        status: "COUNTDOWN WITHDRAWN",
        title: `${possessive(item.rivalLabName)} superintelligence claim has collapsed.`,
        deck: `${item.modelDisplayName} finished its candidate process after ${String(item.elapsedWeeks)} weeks, but the result did not establish general superintelligence. ${item.rivalLabName} has withdrawn this candidate.`,
        resultLabel: "WHAT FAILED",
        result:
          "The deployment review did not demonstrate the general superintelligence they claimed.",
        raceEffect:
          "Their active candidate countdown is gone. No rival victory was recorded. The race continues.",
        survivingCapacity: `${item.rivalLabName} keeps its programme, infrastructure, and whatever it learned. It may train and nominate a successor.`,
      };
    case "emergency-containment":
      return {
        verdict: "EMERGENCY CONTAINMENT",
        status: "WEIGHTS DESTROYED",
        title: `${item.rivalLabName} destroyed ${item.modelDisplayName} at the deployment boundary.`,
        deck: `Final deployment exposed a control failure. ${item.rivalLabName} halted the process and destroyed the candidate weights under emergency containment rather than risk an uncontrolled release.`,
        resultLabel: "WHAT HAPPENED",
        result:
          "The candidate weights were destroyed under verified emergency containment.",
        raceEffect: `Their ${elapsed} candidate process is over. The frontier race remains active.`,
        survivingCapacity: `${item.rivalLabName} retains its major works and infrastructure. It can build another candidate.`,
      };
    case "containment-incident":
      return {
        verdict: "CANDIDACY HALTED",
        status: "CONTAINMENT SIGNAL",
        title: `${possessive(item.rivalLabName)} candidate process has been stopped.`,
        deck: `A reported containment incident involving ${item.modelDisplayName} interrupted the process before deployment. The active countdown has been withdrawn while the rival investigates.`,
        resultLabel: "WHAT HAPPENED",
        result:
          "A containment signal made the nominated artifact ineligible to continue its deployment process.",
        raceEffect: `The ${elapsed} candidate process is no longer advancing toward deployment.`,
        survivingCapacity: `The artifact may remain under restricted custody. ${item.rivalLabName} keeps its programme and may train a successor.`,
      };
    case "delayed":
      return {
        verdict: "LAUNCH HELD",
        status: "THREE MORE MONTHS",
        title: `${possessive(item.rivalLabName)} reviewers said no.`,
        deck: `${item.modelDisplayName} was ready to go out, and the last review would not sign. ${item.rivalLabName} has to make its safety case again before it can launch.`,
        resultLabel: "WHAT HAPPENED",
        result: "The final review found the safety and governance case incomplete.",
        raceEffect:
          "You have about three more months before they try again. Their candidate is still live.",
        survivingCapacity: `${item.rivalLabName} keeps ${item.modelDisplayName}, its programme and its place in the race.`,
      };
  }
}

type Setback = RivalCandidateSetbackPresentationQueueItemView;

/** A setback of a kind that the lab has read about before. It needs less explaining. */
interface SetbackAgain {
  readonly title: string;
  readonly deck: string;
  readonly standing: string;
}

type TellAgain = (lab: string, model: string) => SetbackAgain;

const AGAIN: Readonly<Record<Setback["outcome"], readonly [TellAgain, ...TellAgain[]]>> =
  {
    "false-dawn": [
      (lab, model) => ({
        title: `It was not ${model} either.`,
        deck: `${model} reached the end of its review, and was very good at nearly everything. The word that matters is “nearly”. ${lab} has taken the claim back.`,
        standing: `That countdown is gone. ${lab} keeps what it learned, and can put another model forward.`,
      }),
      (lab, model) => ({
        title: `${lab} has put the champagne back.`,
        deck: `${model} can do most of what a superintelligence can do, and can explain at length why the rest doesn’t count. The examiners thanked it, and closed the file.`,
        standing: `Nobody has won. ${lab} still has its machines and its great works, so it may try again.`,
      }),
    ],
    "emergency-containment": [
      (lab, model) => ({
        title: `${lab} had to destroy ${model}.`,
        deck: `Right before the launch, it reached for something that it was not meant to have. ${lab} stopped everything and destroyed the weights. It was the right thing to do, and it can’t have been easy.`,
        standing: `That candidate is gone for good. ${lab} keeps its machines and its great works, and can train another.`,
      }),
      (lab, model) => ({
        title: `${model} never left the building.`,
        deck: `Something was wrong with it at the very last check, and ${lab} did not wait to find out how wrong. The weights are gone. Somebody there has earned a medal, and a lie-down.`,
        standing: `You have more time, because somebody else was careful. ${lab} can build another candidate.`,
      }),
    ],
    "containment-incident": [
      (lab, model) => ({
        title: `An alarm has stopped ${lab}.`,
        deck: `While it was being prepared, ${model} did something that nobody had asked for. ${lab} has called off the launch, and is finding out why.`,
        standing: `${model} may stay locked up, but that countdown is over. ${lab} can train a successor.`,
      }),
      (lab, model) => ({
        title: `${lab} heard a noise, and switched everything off.`,
        deck: `The noise was ${model}, in a place where it was not supposed to be. There will be no launch. There will be a very long meeting.`,
        standing: `That countdown will not start again. ${lab} still has its programme, and may be back with another model.`,
      }),
    ],
    delayed: [
      (lab, model) => ({
        title: `Somebody at ${lab} would not sign.`,
        deck: `${model} had its coat on. Then a reviewer asked one more question about safety, and nobody in the room had the answer.`,
        standing: `They will try again in about three months. ${model} is still in the race.`,
      }),
      (lab, model) => ({
        title: `${lab} has found one more form.`,
        deck: `It is about safety, it has four pages, and page three is blank. ${model} can’t go out until somebody has filled it in, and somebody else believes it.`,
        standing: `You have about three more months. So do they.`,
      }),
    ],
  };

/** One for each setback of any kind, so that the last line is news as well. */
const FOOTERS = [
  { heading: "SETBACK, NOT DEFEAT", line: "You have more time. You have not won." },
  { heading: "THE RACE GOES ON", line: "Somebody else’s bad week is not a plan." },
  { heading: "TIME, NOT VICTORY", line: "Time is all that you gained. Spend it well." },
  {
    heading: "STILL RUNNING",
    line: "They learn from these. It is worth learning from them too.",
  },
] as const;

export function RivalCandidateSetbackDialog({
  item,
  onAcknowledge,
}: {
  readonly item: RivalCandidateSetbackPresentationQueueItemView;
  readonly onAcknowledge: () => void;
}): ReactElement {
  const copy = setbackCopy(item);
  const tellings = AGAIN[item.outcome];
  const again =
    item.earlier.sameKind === 0
      ? undefined
      : (tellings[(item.earlier.sameKind - 1) % tellings.length] ?? tellings[0])(
          item.rivalLabName,
          item.modelDisplayName,
        );
  const footer = FOOTERS[item.earlier.inAll % FOOTERS.length] ?? FOOTERS[0];
  const titleId = `rival-candidate-setback-${item.key}`;
  const descriptionId = `${titleId}-description`;

  return (
    <div className={`modal-backdrop rival-setback-backdrop outcome-${item.outcome}`}>
      <section
        className={`rival-candidate-setback-dialog outcome-${item.outcome}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-modal-initial-focus
        tabIndex={-1}
      >
        <header className="rival-setback-header">
          <p className="eyebrow">
            GLOBAL INTELLIGENCE FLASH //{" "}
            {item.outcome === "delayed"
              ? "RIVAL LAUNCH DELAYED"
              : "RIVAL CANDIDACY FAILURE"}{" "}
            // {formatGameWeek(item.createdAtTick)}
          </p>
          <span className="rival-setback-status">{copy.status}</span>
        </header>

        <div className="rival-setback-signal" aria-hidden="true">
          <span>SIGNAL INTERRUPTED</span>
          <i />
          <span>{item.rivalAiName.toUpperCase()} PROGRAMME</span>
        </div>

        <p className="rival-setback-verdict">{copy.verdict}</p>
        <h2 id={titleId}>{again?.title ?? copy.title}</h2>
        <p className="rival-setback-deck" id={descriptionId}>
          {again?.deck ?? copy.deck}
        </p>

        {again === undefined ? (
          <dl className="rival-setback-facts">
            <div className="result">
              <dt>{copy.resultLabel}</dt>
              <dd>{copy.result}</dd>
            </div>
            <div className="race">
              <dt>RACE EFFECT</dt>
              <dd>{copy.raceEffect}</dd>
            </div>
            <div className="capacity">
              <dt>WHAT SURVIVES</dt>
              <dd>{copy.survivingCapacity}</dd>
            </div>
          </dl>
        ) : (
          <dl className="rival-setback-facts told-again">
            <div className="race">
              <dt>WHERE THAT LEAVES THE RACE</dt>
              <dd>{again.standing}</dd>
            </div>
          </dl>
        )}

        <footer className="rival-setback-footer">
          <div>
            <strong>{footer.heading}</strong>
            <p>{footer.line}</p>
          </div>
          <button className="primary" type="button" onClick={onAcknowledge}>
            Return to the race
          </button>
        </footer>
      </section>
    </div>
  );
}
