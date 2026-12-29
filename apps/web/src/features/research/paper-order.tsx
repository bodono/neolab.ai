import type { ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

import { paperOrderCommand } from "../../app/command-builders.ts";
import type { BrowserGameRuntime } from "../../runtime/index.ts";

/** A new player should meet a few papers before being offered to stop meeting them. */
const PAPERS_BEFORE_ORDER = 3;

type PaperOrder = NonNullable<GameView["research"]["paperOrder"]>;

/** Whether the lab has settled enough papers by hand to be offered one answer for all. */
export function knowsPapers(view: GameView): boolean {
  return (
    view.research.paperOrder !== undefined ||
    view.research.papers.filter(
      (paper) =>
        paper.worldFirst &&
        paper.playerHasDiscovered &&
        paper.publicationPolicy !== undefined,
    ).length >= PAPERS_BEFORE_ORDER
  );
}

/** In a paper's window: the button pressed next also answers for every later paper. */
export function SameForEveryPaper({
  checked,
  onChange,
}: {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}): ReactElement {
  return (
    <label className="research-direction-standing">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        Do the same with every new paper from now on, without asking me
        <small>
          New papers then go straight to the Lab feed. You can change this on the Research
          page.
        </small>
      </span>
    </label>
  );
}

/** On the Research page: what happens to new papers, and the way back to being asked. */
export function PaperOrderSetting({
  runtime,
  view,
}: {
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
}): ReactElement | null {
  if (!knowsPapers(view)) return null;
  const order = view.research.paperOrder ?? "ask";
  const promised =
    order === "keep-secret" &&
    view.politics.office.promise?.warnings.secret !== undefined;
  return (
    <label className="paper-order-setting">
      <span>New papers</span>
      <select
        value={order}
        onChange={(event) =>
          runtime.dispatch(
            paperOrderCommand(view, event.target.value as PaperOrder | "ask"),
          )
        }
      >
        <option value="ask">Ask me about each one</option>
        <option value="publish-openly">Publish every one</option>
        <option value="keep-secret">Keep every one secret</option>
      </select>
      {promised ? (
        <small>
          You promised Hester Tarn there would be no secrets, so new papers ask you first
          while that lasts.
        </small>
      ) : null}
    </label>
  );
}
