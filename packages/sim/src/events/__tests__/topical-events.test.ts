import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type ContentId,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { SECRETS, SECRET_TAG } from "../../politics/whistleblowers.ts";
import { seed128 } from "../../random/seed.ts";
import { effectiveSecurityPosture } from "../../safety/effective-safety.ts";
import {
  collectMandatoryTriggers,
  instantiateEvent,
  listEligibleEventDefinitions,
  resolveEventOption,
} from "../event-engine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const topical = Object.values(content.events.definitions).filter((definition) =>
  definition.telemetryTags.includes("topical"),
);
const event = (id: string): ContentId => contentId(`base:event.${id}`);

const EXAM = event("security.exam-answers");
const LOGS = event("ai.exam-logs");
const TRUCE = event("rival.exam-truce");
const NEOLAB = event("people.neolab-founded");
const FOR_SALE = event("market.neolab-for-sale");
const CLAUSE = event("finance.agi-clause");
const PANEL = event("endgame.agi-clause-panel");
const DESK = event("politics.inspector-desk");
const GRAPH = event("safety.inspector-graph");
const GIFT_SHOP = event("politics.inspector-gift-shop");
const JOB = event("people.inspector-job");
const TORRENT = event("security.torrent");
const TICKET = event("security.support-ticket");

/** A lab whose launched model has reached a frontier capability, watched by the government. */
function stateAt(capability: number): DeepMutable<GameState> {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  draft.run.tick = tick(500);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  const lab = draft.labs[draft.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  const model = modelId === undefined ? undefined : draft.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("Player lab missing");
  for (const key of Object.keys(
    model.trueCapability,
  ) as (keyof typeof model.trueCapability)[])
    model.trueCapability[key] = rating(capability);
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(capability),
    confidence: "high",
    evidenceFlags: [],
  };
  lab.politics.governmentAttention = rating(40);
  lab.safety.evalQuality = rating(30);
  return draft;
}

function answer(
  state: GameState,
  id: ContentId,
  optionId: string,
): DeepMutable<GameState> {
  const tx = createTransaction(state);
  resolveEventOption(
    tx,
    content,
    instantiateEvent(tx, content, id, { source: "opportunity" }),
    optionId,
  );
  return structuredClone(
    tx.commit({ description: "answered" }).state,
  ) as DeepMutable<GameState>;
}

function later(state: GameState, weeks: number): DeepMutable<GameState> {
  const draft = structuredClone(state) as DeepMutable<GameState>;
  draft.run.tick = tick(state.run.tick + weeks);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  return draft;
}

const ours = (ids: readonly ContentId[]): ContentId[] =>
  ids.filter((id) => topical.some((definition) => definition.id === id)).sort();

/** The openers that chance may bring `weeks` later. */
const possible = (state: GameState, weeks = 0): readonly ContentId[] =>
  ours(
    listEligibleEventDefinitions(later(state, weeks), content).map(
      ({ definitionId }) => definitionId,
    ),
  );

/** The later parts that open `weeks` later for certain. */
const due = (state: GameState, weeks: number): readonly ContentId[] =>
  ours(
    collectMandatoryTriggers(later(state, weeks), content).map(
      ({ definitionId }) => definitionId,
    ),
  );

const definitionOf = (id: ContentId): EventDefinition => {
  const definition = content.events.definitions[id];
  if (definition === undefined) throw new Error(`Event ${id} missing`);
  return definition;
};

describe("five storylines from the news", () => {
  it("opens each by chance, once the player's AI is good enough", () => {
    expect(topical).toHaveLength(13);
    expect(possible(stateAt(40))).toEqual([]);
    expect(possible(stateAt(46))).toEqual([NEOLAB]);
    expect(possible(stateAt(52))).toEqual([CLAUSE, NEOLAB, TORRENT].sort());
    expect(possible(stateAt(70))).toEqual([CLAUSE, DESK, EXAM, NEOLAB, TORRENT].sort());
    expect(possible(stateAt(90))).toEqual([]);
    expect(due(stateAt(70), 0)).toEqual([]);
  });

  it("never brings a later part during the Deployment Crisis", () => {
    const crisis = answer(stateAt(70), EXAM, "ring-first");
    expect(due(crisis, 3)).toEqual([LOGS]);
    crisis.endgame.stage = "final-review";
    expect(due(crisis, 3)).toEqual([]);
  });

  it("gives every event three choices that each do something", () => {
    for (const { id, options } of topical) {
      expect(options, id).toHaveLength(3);
      for (const option of options)
        expect(
          [...option.knownCosts, ...option.immediateEffects].some(
            (effect) => effect.kind !== "set-flag",
          ),
          `${id} ${option.id}`,
        ).toBe(true);
    }
  });

  it("never pays in the lab's own evaluation record, which can be full by then", () => {
    for (const { id, options } of topical)
      for (const option of options)
        for (const effect of option.immediateEffects)
          if (effect.kind === "add-rating" && effect.rating === "evalQuality")
            expect(effect.amount, `${id} ${option.id}`).toBeLessThan(0);
  });

  it("gives whistleblowers the words for everything that the lab keeps quiet", () => {
    const secrets = topical.flatMap(({ options }) =>
      options.flatMap((option) => [
        ...option.memories,
        ...option.checks.flatMap((check) =>
          check.outcomes.flatMap((outcome) => outcome.memories),
        ),
      ]),
    );
    const kept = secrets.filter((memory) => memory.tags.includes(SECRET_TAG));
    expect(kept).toHaveLength(6);
    for (const memory of kept) expect(SECRETS[memory.key], memory.key).toBeDefined();
  });
});

describe("the exam answers next door", () => {
  it("brings the logs in three weeks and the truce half a year after them", () => {
    const rung = answer(stateAt(70), EXAM, "ring-first");
    expect(due(rung, 2)).toEqual([]);
    expect(due(rung, 3)).toEqual([LOGS]);
    const read = answer(later(rung, 3), LOGS, "lend-engineers");
    expect(due(read, 25)).toEqual([]);
    expect(due(read, 26)).toEqual([TRUCE]);
  });

  it("asks for no truce from a lab that has already stopped", () => {
    const stopped = answer(stateAt(70), EXAM, "stop-tests");
    expect(due(stopped, 3)).toEqual([LOGS]);
    expect(due(answer(later(stopped, 3), LOGS, "lift-filter"), 200)).toEqual([]);
  });
});

describe("a neolab", () => {
  it("comes back more than a year later, but only if it was founded", () => {
    const start = stateAt(52);
    expect(due(answer(start, NEOLAB, "anything-to-stay"), 200)).toEqual([]);
    for (const first of ["invest", "wish-them-well"]) {
      const founded = answer(start, NEOLAB, first);
      expect(due(founded, 59)).toEqual([]);
      expect(due(founded, 60)).toEqual([FOR_SALE]);
    }
  });

  it("lets only an investor sell a share", () => {
    const sell = (first: string): GameState =>
      answer(later(answer(stateAt(52), NEOLAB, first), 60), FOR_SALE, "sell-your-stake");
    expect(() => sell("invest")).not.toThrow();
    expect(() => sell("wish-them-well")).toThrow(/sell-your-stake.disabled/);
  });
});

describe("a desk for the inspector", () => {
  it("lets him find something only where he can see it, and then he gets an offer", () => {
    const inside = answer(stateAt(70), DESK, "real-desk");
    expect(due(inside, 15)).toEqual([]);
    expect(due(inside, 16)).toEqual([GRAPH]);
    const found = answer(later(inside, 16), GRAPH, "test-again");
    expect(due(found, 39)).toEqual([]);
    expect(due(found, 40)).toEqual([JOB]);
  });

  it("shows him the graphs in the end if he is taken upstairs", () => {
    const fudge = answer(stateAt(70), DESK, "visitor-centre");
    expect(due(fudge, 16)).toEqual([GIFT_SHOP]);
    const arrived = later(fudge, 16);
    expect(due(answer(arrived, GIFT_SHOP, "take-him-upstairs"), 26)).toEqual([GRAPH]);
    expect(due(answer(arrived, GIFT_SHOP, "guided-tour"), 200)).toEqual([]);
  });

  it("ends with the letter if he is turned away", () => {
    expect(due(answer(stateAt(70), DESK, "no-spare-desks"), 200)).toEqual([]);
  });
});

describe("who gets to say it's AGI", () => {
  it("keeps the panel for the day of the declaration, whatever was signed", () => {
    expect(definitionOf(PANEL).trigger).toEqual({
      kind: "mandatory",
      detector: "agi-clause",
      priority: 85,
    });
    const signed = answer(stateAt(70), CLAUSE, "sign-page-114");
    expect(possible(signed, 200)).not.toContain(PANEL);
    expect(due(signed, 200)).toEqual([]);
  });

  it("says which day matters before anybody signs", () => {
    const { titleKey } = definitionOf(CLAUSE);
    expect(content.copy.messages[titleKey]).toMatch(/on the day .* builds an AGI/);
  });
});

describe("a model on a torrent site", () => {
  const withSecurity = (level: number): DeepMutable<GameState> => {
    const draft = stateAt(60);
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.safety.securityPosture = rating(0);
    // What the player sees counts what buildings and research add.
    lab.safety.securityPosture = rating(level - effectiveSecurityPosture(draft));
    return draft;
  };

  it("happens only to a lab that doesn't lock its doors", () => {
    expect(possible(withSecurity(40))).toContain(TORRENT);
    expect(possible(withSecurity(69))).toContain(TORRENT);
    expect(possible(withSecurity(70))).not.toContain(TORRENT);
    const weight = (level: number): number | undefined =>
      listEligibleEventDefinitions(withSecurity(level), content).find(
        ({ definitionId }) => definitionId === TORRENT,
      )?.weight;
    expect(weight(59)).toBeGreaterThan(weight(60) ?? Number.NaN);
  });

  it("can't happen to a model that the lab gives away", () => {
    const draft = withSecurity(40);
    const modelId = draft.labs[draft.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : draft.models[modelId];
    if (model === undefined) throw new Error("Player model missing");
    model.deployment.policy = "weights-release";
    expect(possible(draft)).not.toContain(TORRENT);
  });

  it("brings the thief to the support desk nine weeks later, whatever was said", () => {
    for (const said of ["tell-everybody", "testing-environment", "open-release"]) {
      const leaked = answer(withSecurity(40), TORRENT, said);
      expect(due(leaked, 8), said).toEqual([]);
      expect(due(leaked, 9), said).toEqual([TICKET]);
    }
  });
});
