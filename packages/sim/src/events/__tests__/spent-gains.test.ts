import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
  type EventEffectDefinition,
  type EventOptionDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import type { GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { listEligibleEventDefinitions } from "../event-engine.ts";
import { effectAsItLands } from "../finished-research.ts";
import { withAuraGainsTogether } from "../full-scores.ts";
import { eventHasSpentOption, spentGainNotes } from "../spent-gains.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const SUBJECT = { type: "player-lab" } as const;
const ORDINARY_AND_STORY = ["base:event.test.ordinary", "base:event.test.story"].map(
  contentId,
);

const moreResearch = (target: string, value = 1.05): EventEffectDefinition => ({
  kind: "add-modifier",
  target,
  operation: "multiply",
  value,
  durationWeeks: 26,
});
const cash = (amount: number): EventEffectDefinition => ({
  kind: "add-resource",
  subject: SUBJECT,
  resource: "cash",
  amount,
});
const change = (
  name:
    | "governmentTrust"
    | "governmentAttention"
    | "internalCandour"
    | "safetyCulture"
    | "evalQuality",
  amount: number,
): EventEffectDefinition => ({
  kind: "add-rating",
  subject: SUBJECT,
  rating: name,
  amount,
});

const option = (
  ...immediateEffects: readonly EventEffectDefinition[]
): EventOptionDefinition => ({
  id: "option",
  labelKey: "Do it",
  requirements: { type: "always" },
  knownCosts: [],
  previewKey: "",
  immediateEffects,
  checks: [],
  memories: [],
  confirmationRequired: false,
});

const event = (...options: readonly EventOptionDefinition[]): EventDefinition => {
  const template = Object.values(content.events.definitions)[0];
  if (template === undefined) throw new Error("no event to copy");
  return { ...template, options };
};

function lateGame(): DeepMutable<GameState> {
  const state = structuredClone(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.thomas-hassabi"),
        mandateId: contentId("base:mandate.build-it-right"),
      },
      content,
    ),
  ) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("player lab missing");
  for (const domain of Object.values(lab.research.domains)) domain.level = rating(100);
  return state;
}

const VISION = "base:domain.multimodality";
const VISION_OUTPUT = `lab.research.program.${VISION}.output`;

/** One programme is finished, and the others still have work to do. */
function visionFinished(): DeepMutable<GameState> {
  const state = lateGame();
  const domains = state.labs[state.run.playerLabId]?.research.domains ?? {};
  for (const [id, domain] of Object.entries(domains)) {
    if (id !== VISION) domain.level = rating(60);
  }
  return state;
}

describe("rewards that are used up", () => {
  it("spots a choice whose only gain is research that is already complete", () => {
    const state = visionFinished();
    const spent = option(moreResearch(VISION_OUTPUT));
    expect(eventHasSpentOption(state, content, event(spent, option(cash(-5))))).toBe(
      true,
    );
    expect(spentGainNotes(state, content, spent)).toHaveLength(1);
  });

  it("keeps a choice that still gives something else, and says what doesn't count", () => {
    const state = visionFinished();
    const mixed = option(moreResearch(VISION_OUTPUT), cash(100));
    expect(eventHasSpentOption(state, content, event(mixed))).toBe(false);
    expect(spentGainNotes(state, content, mixed)[0]).toMatch(/adds nothing\.$/);
    expect(spentGainNotes(state, content, option(cash(100)))).toEqual([]);
  });

  it("says when a price is paid in research that is already complete", () => {
    const state = visionFinished();
    const free = option(moreResearch(VISION_OUTPUT, 0.9), cash(100));
    expect(spentGainNotes(state, content, free)).toEqual([
      expect.stringMatching(/so this costs nothing\.$/),
    ]);
    const real = option(moreResearch("lab.research.capability.output", 0.9));
    expect(spentGainNotes(state, content, real)).toEqual([]);
  });

  it("counts all research as open while any of it is", () => {
    const state = lateGame();
    // Safety research is still at its starting level.
    const all = option(moreResearch("lab.research.all.output"));
    expect(eventHasSpentOption(state, content, event(all))).toBe(false);
    const safety = option(moreResearch("lab.research.safety.output"));
    expect(eventHasSpentOption(state, content, event(safety))).toBe(false);
  });

  it("looks at the one programme that a bonus names", () => {
    const state = visionFinished();
    const vision = state.labs[state.run.playerLabId]?.research.domains[VISION];
    if (vision === undefined) throw new Error("programme missing");
    const bonus = option(moreResearch(VISION_OUTPUT));
    expect(eventHasSpentOption(state, content, event(bonus))).toBe(true);
    vision.level = rating(99);
    expect(eventHasSpentOption(state, content, event(bonus))).toBe(false);
  });

  it("does not mistake a price for a used-up reward", () => {
    const state = visionFinished();
    for (const priced of [
      option(moreResearch("lab.research.capability.output", 0.95)),
      option(cash(-100)),
      option(change("governmentAttention", 5)),
      option(),
    ]) {
      expect(eventHasSpentOption(state, content, event(priced))).toBe(false);
      expect(spentGainNotes(state, content, priced)).toEqual([]);
    }
  });

  it("pays Aura for a gain in a score that is full, and says so", () => {
    const state = lateGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.politics.governmentTrust = rating(94);
    const gain = change("governmentTrust", 5);
    expect(effectAsItLands(state, content, gain)).toBe(gain);
    // It reads 100 on the page, so the page and the rule both treat it as full.
    for (const full of [99.6, 100]) {
      lab.politics.governmentTrust = rating(full);
      expect(effectAsItLands(state, content, gain)).toMatchObject({
        kind: "add-resource",
        resource: "aura-spendable",
        amount: 3,
      });
      expect(spentGainNotes(state, content, option(gain))).toEqual([
        "Government trust is already at 100, so this earns Aura instead.",
      ]);
    }
    // A loss is still a loss, and the test record is only full for some weeks.
    const loss = change("governmentTrust", -5);
    expect(effectAsItLands(state, content, loss)).toBe(loss);
    const quality = change("evalQuality", 5);
    expect(effectAsItLands(state, content, quality)).toBe(quality);
  });

  it("adds up the Aura of several full scores, and explains them in one sentence", () => {
    const state = lateGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.politics.governmentTrust = rating(100);
    lab.safety.safetyCulture = rating(100);
    const both = option(
      change("governmentTrust", 5),
      cash(3),
      change("safetyCulture", 3),
    );
    expect(spentGainNotes(state, content, both)).toEqual([
      "Government trust and safety culture are already at 100, so this earns Aura instead.",
    ]);
    const shown = withAuraGainsTogether(
      both.immediateEffects.map((effect) => effectAsItLands(state, content, effect)),
    );
    expect(shown).toHaveLength(2);
    expect(shown[0]).toMatchObject({ resource: "aura-spendable", amount: 5 });
    expect(shown[1]).toEqual(cash(3));
    // A loss of Aura stays a line of its own.
    const loss = { ...cash(-4), resource: "aura-spendable" } as EventEffectDefinition;
    expect(withAuraGainsTogether([loss, ...shown])).toEqual([loss, ...shown]);
  });

  it("does not draw an event whose answer only buys its own Aura back", () => {
    const state = lateGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.politics.governmentTrust = rating(100);
    const paid = (aura: number, ...more: readonly EventEffectDefinition[]) => ({
      ...option(change("governmentTrust", 10), ...more),
      knownCosts: [
        {
          kind: "add-resource",
          subject: { type: "player-lab" },
          resource: "aura-spendable",
          amount: -aura,
        } as const,
      ],
    });
    const spent = (choice: EventOptionDefinition): boolean =>
      eventHasSpentOption(state, content, event(choice));
    expect(spent(paid(5))).toBe(true);
    expect(spent(paid(4))).toBe(false);
    expect(spent(paid(5, cash(100)))).toBe(false);
  });

  it("never reveals hidden candour", () => {
    const state = lateGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.organisation.hiddenInternalCandour = rating(100);
    const candour = option(change("internalCandour", 5));
    expect(eventHasSpentOption(state, content, event(candour))).toBe(false);
    expect(spentGainNotes(state, content, candour)).toEqual([]);
  });

  it("says when a rating has room for only part of a gain", () => {
    const state = lateGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    const culture = option(change("safetyCulture", 6));
    lab.safety.safetyCulture = rating(90);
    expect(spentGainNotes(state, content, culture)).toEqual([]);
    lab.safety.safetyCulture = rating(98);
    expect(spentGainNotes(state, content, culture)).toEqual([
      "Safety culture stops at 100, so only +2 of this counts.",
    ]);
  });

  it("drops such an event from the draw, but tells every story to its end", () => {
    const state = visionFinished();
    const spent = event(option(moreResearch(VISION_OUTPUT)));
    const drawn = (id: string, telemetryTags: readonly string[]): EventDefinition => ({
      ...spent,
      id: contentId(id),
      phase: "any",
      trigger: { kind: "opportunity" },
      prerequisites: { type: "always" },
      baseWeight: 1,
      weightModifiers: [],
      telemetryTags,
    });
    const both: CompiledContent = {
      ...content,
      events: {
        ...content.events,
        orderedIds: ORDINARY_AND_STORY,
        definitions: {
          "base:event.test.ordinary": drawn("base:event.test.ordinary", []),
          "base:event.test.story": drawn("base:event.test.story", ["storyline"]),
        },
      },
    };
    expect(
      listEligibleEventDefinitions(state, both).map((entry) => entry.definitionId),
    ).toEqual(["base:event.test.story"]);
  });

  it("holds no event back from a lab whose capability research is complete", () => {
    const optional = Object.values(content.events.definitions).filter(
      (definition) => definition.trigger.kind === "opportunity",
    );
    const heldBack = (state: GameState) =>
      optional.filter((definition) => eventHasSpentOption(state, content, definition))
        .length;
    expect(heldBack(lateGame())).toBe(0);
    expect(heldBack(visionFinished())).toBeLessThan(optional.length / 10);
  });
});

describe("what investors think of a lab that lives on its sales", () => {
  const OFFERS = "lab.fundraising.offerCash";
  const mood = (value: number) => moreResearch(OFFERS, value);

  function richLab(): DeepMutable<GameState> {
    const state = lateGame();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("no lab");
    state.run.tick = 400 as typeof state.run.tick;
    lab.finance.settlements = [
      {
        id: "month",
        settledAt: 400 as typeof state.run.tick,
        openingCashMillions: 5_000 as typeof lab.finance.cash,
        closingCashMillions: 5_400 as typeof lab.finance.cash,
      },
    ];
    return state;
  }

  it.each([
    [1.1, 1.05],
    [1.05, 1.03],
    [0.95, 0.97],
    [0.9, 0.95],
  ])("turns offers ×%s into sales ×%s, and says so", (value, landed) => {
    expect(effectAsItLands(richLab(), content, mood(value))).toMatchObject({
      target: "lab.revenue.all",
      value: landed,
      durationWeeks: 26,
    });
    const lately = richLab();
    lately.run.tick = 130 as typeof lately.run.tick;
    expect(spentGainNotes(lately, content, option(mood(value)))).toEqual([
      expect.stringContaining("reaches your customers instead"),
    ]);
    // A year on, the player knows, and the effect says for itself what it touches.
    expect(spentGainNotes(richLab(), content, option(mood(value)))).toEqual([]);
  });

  it("leaves offers alone while the lab may still need a round", () => {
    const losing = richLab();
    const month = losing.labs[losing.run.playerLabId]?.finance.settlements[0];
    if (month === undefined) throw new Error("no month");
    month.closingCashMillions = 4_900 as typeof month.closingCashMillions;

    const justRaised = richLab();
    const finance = justRaised.labs[justRaised.run.playerLabId]?.finance;
    if (finance === undefined) throw new Error("no lab");
    finance.valuation = {
      markMillions: 9_000,
      previousMarkMillions: 9_000,
      peakMarkMillions: 9_000,
      announcedMilestones: [],
      lastRoundTick: 300 as typeof justRaised.run.tick,
    };

    const newLab = richLab();
    newLab.run.tick = 60 as typeof newLab.run.tick;

    for (const state of [losing, justRaised, newLab]) {
      const effect = mood(1.1);
      expect(effectAsItLands(state, content, effect)).toBe(effect);
      expect(spentGainNotes(state, content, option(effect))).toEqual([]);
    }
  });
});

describe("research effects once every capability programme is finished", () => {
  const throughput = "lab.compute.workloadThroughput";

  it.each([
    ["lab.research.capability.output", 1.2, 1.1],
    ["lab.research.capability.output", 0.9, 0.95],
    [VISION_OUTPUT, 1.2, 1.04],
    [VISION_OUTPUT, 0.98, 0.99],
  ])("turns %s ×%s into GPU throughput ×%s", (target, value, landed) => {
    expect(
      effectAsItLands(lateGame(), content, moreResearch(target, value)),
    ).toMatchObject({ target: throughput, value: landed, durationWeeks: 26 });
    const note = spentGainNotes(lateGame(), content, option(moreResearch(target, value)));
    expect(note).toEqual([expect.stringContaining("what your GPUs get done")]);
  });

  it("leaves research alone while there is any left to do", () => {
    for (const effect of [
      moreResearch("lab.research.capability.output"),
      moreResearch(VISION_OUTPUT),
    ]) {
      expect(effectAsItLands(visionFinished(), content, effect)).toBe(effect);
    }
    // Safety research goes on after capability research has ended.
    const all = moreResearch("lab.research.all.output");
    expect(effectAsItLands(lateGame(), content, all)).toBe(all);
  });

  it("reaches effects that come later", () => {
    expect(
      effectAsItLands(lateGame(), content, {
        kind: "schedule-effects",
        dueInWeeks: 8,
        effects: [moreResearch("lab.research.capability.output", 0.8), cash(5)],
      }),
    ).toMatchObject({ effects: [{ target: throughput, value: 0.9 }, cash(5)] });
  });
});
