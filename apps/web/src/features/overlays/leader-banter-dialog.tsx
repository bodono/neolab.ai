import type { ReactElement } from "react";

import type { LeaderBanterPresentationQueueItemView } from "@neolab/sim/public";

import { PixelPortrait } from "../portraits/pixel-portrait.tsx";

type BanterLine = LeaderBanterPresentationQueueItemView["lines"][number];

const TONE_LABELS: Readonly<
  Record<LeaderBanterPresentationQueueItemView["tone"], string>
> = {
  compliment: "KIND WORDS",
  tease: "GENTLE TEASING",
  shade: "LIGHT SHADE",
};

function Line({ line }: { readonly line: BanterLine }): ReactElement {
  const speaker = line.by;
  if (speaker.role !== "leader") {
    return speaker.role === "narrator" ? (
      <li className="leader-banter-narration">{line.text}</li>
    ) : (
      <li className="leader-banter-host">
        <strong>Swarkesh</strong>
        <p>{line.text}</p>
      </li>
    );
  }
  return (
    <li className="leader-banter-line">
      <PixelPortrait
        className="rival-leader-portrait"
        subjectId={speaker.leaderId}
        name={speaker.name}
      />
      <div>
        <strong>
          {speaker.name} <small>{speaker.labName}</small>
        </strong>
        <p>{line.text}</p>
      </div>
    </li>
  );
}

/** Rival leaders talking. There is nothing to choose and nothing changes. */
export function LeaderBanterDialog({
  item,
  onAcknowledge,
}: {
  readonly item: LeaderBanterPresentationQueueItemView;
  readonly onAcknowledge: () => void;
}): ReactElement {
  const titleId = `leader-banter-${item.key}`;

  return (
    <div className="modal-backdrop leader-banter-backdrop">
      <section
        className={`leader-banter-dialog venue-${item.venue}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header>
          <p className="eyebrow">{item.venueLabel}</p>
          <span className={`leader-banter-tone tone-${item.tone}`}>
            {TONE_LABELS[item.tone]}
          </span>
        </header>
        <h2 id={titleId}>{item.headline}</h2>
        <ol className="leader-banter-lines">
          {item.lines.map((line, index) => (
            <Line key={index} line={line} />
          ))}
        </ol>
        {item.note === undefined ? null : (
          <p className="leader-banter-note">{item.note}</p>
        )}
        <footer>
          <small>Just talk. Nothing in the game changes.</small>
          <button className="primary" type="button" onClick={onAcknowledge}>
            Back to work
          </button>
        </footer>
      </section>
    </div>
  );
}
