import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EventQueueItemView, GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { DecisionEventDialog } from "./decision-event-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../app/runtime-provider.tsx", () => ({
  useGameSession: () => ({
    content: {
      copy: {
        messages: {
          "event.example.title": "Ada has a plan",
          "event.example.body": "Ada would like a word.",
          "event.example.agree.label": "Agree",
          "event.example.agree.preview": "Ada is pleased.",
          "event.endgame.candidate.arrival.title": "The first time",
          "event.endgame.candidate.arrival.again.title": "The second time",
          "event.endgame.candidate.arrival.again-2.title": "The third time",
          "event.endgame.candidate.arrival.again-3.title": "Every time after that",
        },
      },
    },
  }),
}));

const item = {
  instanceId: "event:1",
  definitionId: "base:event.researcher.example",
  severity: "decision",
  category: "people",
  source: "opportunity",
  priority: 1,
  titleKey: "event.example.title",
  bodyKey: "event.example.body",
  tokens: {},
  evidence: [],
  createdAtTick: 40,
  deadlineLabel: "13 weeks",
  options: [
    {
      optionId: "agree",
      labelKey: "event.example.agree.label",
      previewKey: "event.example.agree.preview",
      enabled: true,
      blockers: [],
      knownCosts: [],
      immediateEffects: [{ kind: "add-researcher-rating", rating: "morale", amount: 10 }],
      notes: [],
      uncertainty: "none",
      likelihoodPromises: [],
      stakes: [],
      confirmationRequired: false,
      isExpiryDefault: true,
    },
  ],
} as const satisfies EventQueueItemView;

describe("DecisionEventDialog", () => {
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

  function render(
    shown: EventQueueItemView,
    endgame: Readonly<Record<string, unknown>> = { active: false },
  ): void {
    act(() =>
      root.render(
        <DecisionEventDialog
          item={shown}
          view={{ meta: { tick: 40 }, endgame } as unknown as GameView}
          runtime={{ dispatch: vi.fn() } as unknown as BrowserGameRuntime}
          closable
          onClose={vi.fn()}
          onResolved={vi.fn()}
        />,
      ),
    );
  }

  it("says why the regulator acts now, when it is more than the pressure", () => {
    const order = { ...item, tokens: { INTERVENTION_ID: "order:1" } };
    const whyNow = (trigger: string): string | null | undefined => {
      act(() =>
        root.render(
          <DecisionEventDialog
            item={order}
            view={
              {
                meta: { tick: 40 },
                endgame: { active: false },
                identity: { aiName: "Aquarius" },
                politics: {
                  pendingInterventions: [{ interventionId: "order:1", trigger }],
                },
              } as unknown as GameView
            }
            runtime={{ dispatch: vi.fn() } as unknown as BrowserGameRuntime}
            closable
            onClose={vi.fn()}
            onResolved={vi.fn()}
          />,
        ),
      );
      return document.querySelector(".event-why-now")?.textContent;
    };
    expect(whyNow("escaped-weights")).toBe(
      "Why now: A copy of Aquarius is loose in the world.",
    );
    expect(whyNow("quarterly-pressure")).toBeUndefined();
  });

  it("greets each nomination in its own words, and says when an answer's gain won't all count", () => {
    const nomination = {
      ...item,
      definitionId: "base:event.endgame.candidate-declaration",
      options: item.options.map((option) => ({
        ...option,
        optionId: "notify-regulators",
        notes: ["Government trust stops at 100, so only +1 of this counts."],
      })),
    };
    const greeting = (earlierCrises: number): string | null | undefined => {
      render(nomination, {
        active: true,
        earlierCrises,
        stageActions: { kind: "confirmation", combinations: [] },
      });
      return mount.querySelector(".candidate-endgame-arrival h3")?.textContent;
    };
    expect([0, 1, 2, 3, 4].map(greeting)).toEqual([
      "The first time",
      "The second time",
      "The third time",
      "Every time after that",
      "Every time after that",
    ]);
    const effects = mount.querySelector(".guaranteed-effects")?.textContent;
    expect(effects).toContain("so only +1 of this counts");
    expect(effects).toContain("Candidate access unchanged");
  });

  it("shows whose personal event it is and what it does for them", () => {
    render({
      ...item,
      researcher: {
        displayName: "Ada Example",
        portraitAssetId: "portrait:ada-example",
        portraitAltText: "Pixel portrait of Ada Example",
      },
    });
    expect(mount.textContent).toContain("PERSONAL // ADA EXAMPLE");
    expect(mount.textContent).toContain("+10 morale for a year (Ada Example)");
    expect(mount.querySelector(".event-researcher .researcher-pixel-portrait")).not.toBe(
      null,
    );
  });

  it("shows which rival leader an incoming offer is from", () => {
    render({
      ...item,
      category: "rival",
      leader: {
        leaderId: "base:leader.sam-altmann",
        displayName: "Stan Altmann",
        labName: "ClopenAI",
      },
    });
    expect(mount.textContent).toContain("INCOMING OFFER // STAN ALTMANN, CLOPENAI");
    expect(mount.querySelector(".event-researcher .researcher-pixel-portrait")).not.toBe(
      null,
    );
  });

  it("says when only the player's own lab ever sees an event", () => {
    render({ ...item, category: "facility", ownLabName: "xMind" });
    expect(mount.textContent).toContain("ONLY AT XMIND // FACILITY");
    expect(mount.querySelector(".event-researcher")).toBe(null);
  });

  it("says what a gamble would change if it goes well, and if it doesn't", () => {
    const [option] = item.options;
    const gamble = {
      ...option,
      immediateEffects: [],
      uncertainty: "precommitted-checks" as const,
      likelihoodPromises: [{ checkId: "result", label: "uncertain" as const }],
    };
    const trust = {
      kind: "add-rating",
      subject: { type: "player-lab" },
      rating: "governmentTrust",
      amount: 5,
    } as const;
    const stakes = { checkId: "result", settled: true, well: [trust], badly: [] };
    render({ ...item, options: [{ ...gamble, stakes: [stakes] }] });
    const shown = mount.querySelector(".event-stakes")?.textContent;
    expect(shown).toContain("If it goes well+5 Government trust");
    expect(shown).toContain("If it doesn'tNothing else changes");
    // A hidden note says nothing, unless it changes something the player would notice.
    const note = { kind: "set-flag", subject: { type: "player-lab" } } as const;
    const rivals = { ...note, flag: "pact:answer", value: "rivals-behave" } as const;
    render({
      ...item,
      options: [{ ...gamble, stakes: [{ ...stakes, well: [rivals] }] }],
    });
    expect(mount.querySelector(".event-stakes")?.textContent).toContain(
      "If it goes wellEvery rival slows down until the pact ends",
    );
    // The notes of a sure answer say it already.
    const ends = "The pact ends, and every lab goes back to full speed";
    render({
      ...item,
      options: [
        {
          ...gamble,
          immediateEffects: [{ ...rivals, value: "leave" }],
          likelihoodPromises: [],
          notes: [ends],
        },
      ],
    });
    expect(mount.textContent.split(ends)).toHaveLength(2);
    render({ ...item, options: [{ ...gamble, stakes: [stakes] }] });
    // An empty list of certain effects beside the stakes would read like a promise.
    expect(mount.textContent).not.toContain("No immediate stat change");

    const later = { checkId: "result", settled: false, well: [], badly: [] };
    render({ ...item, options: [{ ...gamble, stakes: [later] }] });
    expect(mount.querySelector(".event-stakes")?.textContent).toBe(
      "How it wentYou will only find out later",
    );
  });

  it("shows no portrait for an ordinary event", () => {
    render(item);
    expect(mount.textContent).toContain("DECISION // PEOPLE");
    expect(mount.querySelector(".event-researcher")).toBe(null);
  });
});
