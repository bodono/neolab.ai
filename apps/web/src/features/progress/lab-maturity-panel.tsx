import type { ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

type Maturity = NonNullable<GameView["meta"]["labMaturity"]>;
export type ObjectivePage = NonNullable<Maturity["checklist"][number]["where"]>;

const PAGE_NAMES: Readonly<Record<ObjectivePage, string>> = {
  overview: "Overview",
  compute: "GPUs & compute",
  facilities: "Facilities & campus",
  research: "Research",
  models: "Models & deployment",
  agi: "AGI & RSI",
  evaluations: "Safety & evaluations",
  people: "People",
  world: "World & rivals",
  finances: "Finances & score",
  fundraising: "Fundraising",
  bonuses: "Bonuses & penalties",
};

/** During the opening chapters, every other page says in one line what comes next. */
export function NextObjectiveStrip({
  view,
  section,
  onGo,
}: {
  readonly view: GameView;
  readonly section: string;
  readonly onGo: (page: ObjectivePage) => void;
}): ReactElement | null {
  const maturity = view.meta.labMaturity;
  if (
    maturity === undefined ||
    maturity.stage === "frontier" ||
    section === "overview" ||
    view.meta.guidedTutorial
  ) {
    return null;
  }
  const open = maturity.checklist.filter((item) => !item.complete);
  const next = open[0];
  const page = next?.where;
  return (
    <section className="next-objective-strip" aria-label="Next objective">
      <strong>NEXT</strong>
      <span>
        {next === undefined
          ? "Chapter complete. The next one opens when the week ends."
          : next.label}
        {open.length < 2 ? null : (
          <small> Then {String(open.length - 1)} more to finish the chapter.</small>
        )}
      </span>
      {page === undefined || page === section ? null : (
        <button className="secondary" type="button" onClick={() => onGo(page)}>
          Go to {PAGE_NAMES[page]}
        </button>
      )}
    </section>
  );
}

export function LabMaturityPanel({
  view,
  onGo,
}: {
  readonly view: GameView;
  readonly onGo?: (page: ObjectivePage) => void;
}): ReactElement | null {
  const maturity = view.meta.labMaturity;
  if (maturity === undefined || !maturity.showOverviewPanel) return null;
  const completed = maturity.checklist.filter((item) => item.complete).length;
  const awaitingWeekBoundary =
    maturity.stage !== "frontier" && completed === maturity.checklist.length;
  return (
    <section
      className={`lab-maturity-panel stage-${maturity.stage}`}
      aria-labelledby="lab-maturity-title"
    >
      <header>
        <div>
          <p className="eyebrow">{maturity.chapter}</p>
          <h2 id="lab-maturity-title">{maturity.title}</h2>
        </div>
        <span>
          {maturity.ordinal}/{maturity.total} · {completed}/{maturity.checklist.length}{" "}
          objectives
        </span>
      </header>
      <div className="lab-maturity-panel-body">
        <p>
          {awaitingWeekBoundary
            ? "Objective complete. Advance one week to begin the next chapter."
            : maturity.directive}
        </p>
        <ol>
          {maturity.checklist.map((item) => (
            <li className={item.complete ? "complete" : undefined} key={item.label}>
              <span aria-hidden="true">{item.complete ? "✓" : "○"}</span>
              {item.label}
              {item.complete || item.where === undefined || onGo === undefined ? null : (
                <button
                  className="secondary"
                  type="button"
                  aria-label={`Go to ${PAGE_NAMES[item.where]}: ${item.label}`}
                  onClick={() => onGo(item.where!)}
                >
                  Go to {PAGE_NAMES[item.where]}
                </button>
              )}
            </li>
          ))}
        </ol>
        {maturity.openingCreditNote === undefined ? null : (
          <p className="lab-maturity-credit-note">{maturity.openingCreditNote}</p>
        )}
      </div>
    </section>
  );
}
