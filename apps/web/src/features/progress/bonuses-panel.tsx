import type { ReactElement } from "react";

import type { GameView } from "@neolab/sim/public";

import { MechanicHelp } from "../help/mechanic-help.tsx";

type ActiveModifier = GameView["activeModifiers"][number];

interface ModifierGroup {
  readonly modifier: ActiveModifier;
  readonly count: number;
}

interface BonusSection {
  readonly id: string;
  readonly title: string;
  readonly note: string;
  readonly groups: readonly ModifierGroup[];
}

const FADING_SECTION = {
  id: "fading",
  title: "Wearing off",
  note: "Decisions and deals with an end date, soonest first.",
};

/** Lasting effects by where they come from, in the order they are listed. */
const SOURCE_SECTIONS: readonly {
  readonly id: string;
  readonly title: string;
  readonly note: string;
  readonly sources: readonly string[];
}[] = [
  {
    id: "founding",
    title: "Leader and founding mandate",
    note: "Chosen on day one, and permanent.",
    sources: ["leader", "founding mandate"],
  },
  {
    id: "people",
    title: "Star researchers",
    note: "Yours for as long as they are.",
    sources: ["researcher"],
  },
  {
    id: "campus",
    title: "Facilities",
    note: "Working for as long as the building stands.",
    sources: ["facility"],
  },
  {
    id: "papers",
    title: "Landmark papers",
    note: "A published paper helps the whole field, rivals included. A secret one helps only you.",
    sources: ["landmark paper"],
  },
  {
    id: "specialisations",
    title: "Research specialisations",
    note: "Picked at each breakthrough. Only you have them.",
    sources: ["specialisation"],
  },
  {
    id: "government",
    title: "Government programmes",
    note: "Yours while you stay signed up.",
    sources: ["government programme"],
  },
  {
    id: "investors",
    title: "Investor terms",
    note: "What the money came with.",
    sources: ["investor terms"],
  },
  {
    id: "decisions",
    title: "Lasting decisions",
    note: "No end date, for better or worse.",
    sources: ["event"],
  },
];

const OTHER_SECTION = {
  id: "other",
  title: "Everything else",
  note: "The machinery of the lab itself.",
};

/** Source names that a section heading already says once. */
const REPEATED_PREFIX =
  /^(?:Landmark paper|Research specialisation|Government programme|Founding mandate|System) · /u;

function sourceName(modifier: ActiveModifier): string {
  return modifier.sourceLabel.replace(REPEATED_PREFIX, "");
}

function groupIdentical(modifiers: readonly ActiveModifier[]): readonly ModifierGroup[] {
  const groups = new Map<string, { readonly modifier: ActiveModifier; count: number }>();
  for (const modifier of modifiers) {
    const key = JSON.stringify([
      modifier.sourceLabel,
      modifier.targetLabel,
      modifier.effectLabel,
      modifier.remainingWeeks ?? null,
    ]);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { modifier, count: 1 });
    else group.count += 1;
  }
  return [...groups.values()];
}

export function bonusSections(
  modifiers: readonly ActiveModifier[],
): readonly BonusSection[] {
  const lasting = modifiers.filter((modifier) => !modifier.temporary);
  const known = new Set(SOURCE_SECTIONS.flatMap((section) => section.sources));
  return [
    {
      ...FADING_SECTION,
      groups: groupIdentical(
        modifiers
          .filter((modifier) => modifier.temporary)
          .sort(
            (left, right) => (left.remainingWeeks ?? 0) - (right.remainingWeeks ?? 0),
          ),
      ),
    },
    ...SOURCE_SECTIONS.map(({ sources, ...section }) => ({
      ...section,
      groups: groupIdentical(
        lasting.filter((modifier) => sources.includes(modifier.sourceKind)),
      ),
    })),
    {
      ...OTHER_SECTION,
      groups: groupIdentical(
        lasting.filter((modifier) => !known.has(modifier.sourceKind)),
      ),
    },
  ].filter((section) => section.groups.length > 0);
}

/** The first few sources, so a closed section still says what is in it. */
function sectionPreview(groups: readonly ModifierGroup[]): string {
  const names = [
    ...new Set(
      // A researcher's bonuses read "Name · ability"; the name is enough here.
      groups.map(({ modifier }) => sourceName(modifier).split(" · ")[0] ?? ""),
    ),
  ];
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} and ${String(names.length - 3)} more` : shown;
}

function weeksLeft(weeks: number): string {
  return weeks === 1 ? "1 week left" : `${String(weeks)} weeks left`;
}

export function BonusesPanel({
  modifiers,
}: {
  readonly modifiers: readonly ActiveModifier[];
}): ReactElement {
  const sections = bonusSections(modifiers);
  const total = sections.reduce((sum, section) => sum + section.groups.length, 0);
  return (
    <section
      className="console-panel modifier-breakdown"
      aria-labelledby="modifier-breakdown-title"
    >
      <header className="panel-heading">
        <div>
          <p className="eyebrow">WHAT IS HELPING // WHAT IS NOT</p>
          <h2 id="modifier-breakdown-title">Bonuses and penalties</h2>
        </div>
        <div className="panel-heading-tools">
          <span className="modifier-total">
            {total} {total === 1 ? "effect" : "effects"}
          </span>
          <MechanicHelp label="Bonuses and penalties">
            Everything now changing your lab&apos;s numbers, grouped by where it came
            from. Percentages multiply together. Open a line to see exactly how it
            applies.
          </MechanicHelp>
        </div>
      </header>
      {sections.length === 0 ? (
        <p>Nothing is helping or hurting. Enjoy the quiet.</p>
      ) : (
        <div className="modifier-section-list">
          {sections.map((section) => (
            <details
              className="modifier-section"
              key={section.id}
              open={section.id === "fading" || section.id === "founding"}
            >
              <summary>
                <span className="modifier-section-name">
                  <strong>{section.title}</strong>
                  <small>{section.note}</small>
                </span>
                <span className="modifier-section-preview">
                  {sectionPreview(section.groups)}
                </span>
                <b>{section.groups.length}</b>
              </summary>
              <ul className="modifier-list">
                {section.groups.map(({ modifier, count }) => (
                  <li key={modifier.modifierId}>
                    <details>
                      <summary>
                        <span className="modifier-source">
                          <strong>{sourceName(modifier)}</strong>
                          {modifier.remainingWeeks === undefined ? null : (
                            <small>{weeksLeft(modifier.remainingWeeks)}</small>
                          )}
                        </span>
                        <span className="modifier-target">{modifier.targetLabel}</span>
                        <b className={modifier.tone}>
                          {modifier.effectLabel}
                          {count === 1 ? "" : ` · ${String(count)} times`}
                        </b>
                      </summary>
                      <p>{modifier.explanation}</p>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
