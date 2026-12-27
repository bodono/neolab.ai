import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import "../../styles/game.css";
import { ResearchProgrammeCard } from "./research-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Programme = Parameters<typeof ResearchProgrammeCard>[0]["programme"];

function programme(name: string, index: number): Programme {
  return {
    programId: `programme:${String(index)}`,
    kind: "capability",
    name,
    shortName: name,
    description: `${name} research`,
    colour: ["#ff7b42", "#3699f6", "#ef72ae", "#f5c242"][index % 4]!,
    level: 96,
    momentumLabel: "Speculative",
    levelProgressBand: [0, 20],
    allocationLabel: "342 EFLOP/s",
    researchOutputMultiplier: 1.15,
    outputLedger: {
      totalMultiplier: 1.15,
      leadPercentagePoints: 0,
      diffusionPercentagePoints: 0,
      otherEffectCount: 1,
      lines: [],
    },
    assignedResearcherPercentagePoints: 0,
    diffusion: {
      percentagePoints: 0,
      ratePerSkillPoint: 0,
      label: "No knowledge diffusion",
      contributors: [],
    },
    paperFocus: false,
    milestones: [],
  };
}

/** The widest figures a card shows. */
const funded = { level: 100, allocationLabel: "11.5 PFLOP/s" };
const unfunded = {
  level: 99,
  allocationLabel: "0.00 TFLOP/s",
  momentumLabel: "Unfunded",
} as const;

/** The longest researcher name in the game. */
const longNamedLead: NonNullable<Parameters<typeof ResearchProgrammeCard>[0]["lead"]> = {
  researcherId: "researcher:1",
  displayName: "Christopher Mannering",
  portraitAssetId: "portrait:1",
  portraitBrief: "A researcher at a desk",
  portraitAltText: "Portrait of Christopher Mannering",
};

/** The box each line of an element's text, or part of it, is drawn in. */
function textBoxes(element: Element, start = 0, length?: number): DOMRect[] {
  const text = document.createRange();
  if (length === undefined) {
    text.selectNodeContents(element);
  } else {
    text.setStart(element.firstChild!, start);
    text.setEnd(element.firstChild!, start + length);
  }
  return [...text.getClientRects()];
}

/** Boxes are taller than the letters in them, so neighbouring lines share a few pixels. */
function overlaps(one: DOMRect, other: DOMRect): boolean {
  return (
    one.left < other.right &&
    other.left < one.right &&
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 4
  );
}

describe("research programme grid in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("gives each programme a full row, and its whole name, at the narrow breakpoint", () => {
    const names = [
      "Architectures",
      "Multimodality",
      "Optimisation",
      "Reasoning",
      "RL and Agency",
      "Robotics",
      "Scientific AI",
    ];
    act(() =>
      root.render(
        <section className="research-domain-picker">
          <section className="research-domain-picker-capability">
            <div data-programme-count={names.length}>
              {names.map((name, index) => (
                <ResearchProgrammeCard
                  key={name}
                  programme={programme(name, index)}
                  allocationSharePercent={14}
                  paperFocusLevelDiscount={4}
                  selected={false}
                  onSelect={() => undefined}
                  onInspectLead={() => undefined}
                  onOpenPeople={() => undefined}
                />
              ))}
            </div>
          </section>
        </section>,
      ),
    );

    const grid = mount.querySelector<HTMLElement>("[data-programme-count='7']")!;
    const cards = [...grid.querySelectorAll<HTMLElement>(".research-programme-card")];
    const rows = Map.groupBy(cards, (card) =>
      Math.round(card.getBoundingClientRect().top),
    );
    expect([...rows.values()].map((row) => row.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(cards.every((card) => card.scrollWidth === card.clientWidth)).toBe(true);

    const longTitle = cards[0]!.querySelector<HTMLElement>(
      ".research-programme-heading > strong",
    )!;
    expect(longTitle.title).toBe("Architectures");
    expect(longTitle.scrollWidth).toBeLessThanOrEqual(longTitle.clientWidth);
  });

  it("keeps every card's text whole, apart and inside its box at any width", async () => {
    await page.viewport(1300, 900);
    const capability = [
      "Architectures",
      "Multimodality",
      "Optimisation",
      "Reasoning",
      "RL and Agency",
      "Robotics",
      "Scientific AI",
    ];
    // Safety names are longer, but there are never more than three of them.
    const safety = [
      "Interpretability and Evals",
      "Alignment and Control",
      "Security and Containment",
    ];
    const layouts: Record<string, number[]> = {};
    for (let count = 1; count <= capability.length; count += 1) {
      const names = count <= safety.length ? safety : capability;
      act(() =>
        root.render(
          <section className="research-domain-picker">
            <section>
              <div data-programme-count={count}>
                {names.slice(0, count).map((name, index) => (
                  <ResearchProgrammeCard
                    key={name}
                    programme={{
                      ...programme(name, index),
                      ...(index % 2 === 0 ? funded : unfunded),
                      researchOutputMultiplier: 30.07,
                    }}
                    poolFinished={index % 4 === 0}
                    lead={longNamedLead}
                    allocationSharePercent={14}
                    paperFocusLevelDiscount={4}
                    selected={false}
                    onSelect={() => undefined}
                    onInspectLead={() => undefined}
                    onOpenPeople={() => undefined}
                  />
                ))}
              </div>
            </section>
          </section>,
        ),
      );
      // Both sides of every point where the number of cards in a row changes.
      for (const width of [
        274, 459, 460, 465, 585, 692, 693, 740, 862, 863, 910, 989, 1204,
      ]) {
        mount.style.width = `${String(width)}px`;
        const cards = [...mount.querySelectorAll(".research-programme-card")];
        for (const card of cards) {
          const where = `${String(count)} programmes at ${String(width)}: ${card.textContent.slice(0, 30)}`;
          const name = card.querySelector(".research-programme-heading > strong")!;
          for (const word of name.textContent.matchAll(/\S+/g)) {
            expect(textBoxes(name, word.index, word[0].length), where).toHaveLength(1);
          }
          const figure = textBoxes(
            card.querySelector(".programme-level-input > strong")!,
          );
          const note = textBoxes(card.querySelector(".programme-level-input > span")!);
          expect(
            figure.some((box) => note.some((other) => overlaps(box, other))),
            `${where}, compute under its note`,
          ).toBe(false);
          const slot = card
            .querySelector(".programme-lead-slot")!
            .getBoundingClientRect();
          for (const line of card.querySelectorAll(".programme-lead-summary > *")) {
            for (const box of textBoxes(line)) {
              expect(box.right, `${where}, lead`).toBeLessThanOrEqual(slot.right);
            }
          }
        }
        layouts[`${String(count)} at ${String(width)}`] = [
          ...Map.groupBy(cards, (card) =>
            Math.round(card.getBoundingClientRect().top),
          ).values(),
        ].map((row) => row.length);
      }
    }
    expect(layouts).toMatchObject({
      "7 at 459": [1, 1, 1, 1, 1, 1, 1],
      "7 at 460": [2, 2, 2, 1],
      "7 at 692": [2, 2, 2, 1],
      "7 at 693": [3, 2, 2],
      "7 at 862": [3, 2, 2],
      "7 at 863": [4, 3],
      "5 at 693": [3, 2],
      "4 at 862": [2, 2],
      "4 at 863": [4],
      "3 at 692": [2, 1],
      "3 at 693": [3],
      "1 at 1204": [1],
    });
  });
});
