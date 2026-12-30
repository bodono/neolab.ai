import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { applyCommand, CommandRejectedError } from "../../commands/apply.ts";
import {
  createProgressiveNewGame,
  LAB_MATURITY_STAGES,
  LAB_MATURITY_STAGE_ENTERED_AT_FLAG,
  LAB_MATURITY_STAGE_FLAG,
  OPPORTUNITY_EVENTS_FROM_STAGE,
  OPPORTUNITY_EVENTS_OPENED_AT_FLAG,
} from "../../campaign/lab-maturity.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { CommandId, EventInstanceId } from "../../model/ids.ts";
import { cashMillions, rating, tick } from "../../model/units.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { projectEventQueueView } from "../../selectors/event-view.ts";
import { projectPostRunAudit } from "../../selectors/post-run-audit.ts";
import { readMetric } from "../../engine/predicates.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
} from "../../safety/effective-safety.ts";
import { createSaveEnvelope, loadSaveEnvelope } from "../../persistence/envelope.ts";
import { stableStringify, stateHash } from "../../persistence/hash.ts";
import { seed128 } from "../../random/seed.ts";
import {
  advanceEventGeneration,
  calculateOpportunityChance,
  collectMandatoryTriggers,
  expireDueEvents,
  instantiateEvent,
  listEligibleEventDefinitions,
  resolveEventOption,
} from "../event-engine.ts";

const compiled: CompiledContent = validateCompiledContent(rawBundle);

function newState(): GameState {
  return addBaselineModelsForTest(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.sam-altmann"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      compiled,
    ),
    compiled,
  );
}

function mutable(state: GameState): DeepMutable<GameState> {
  return structuredClone(state) as DeepMutable<GameState>;
}

function option(
  id: string,
  overrides: Partial<EventDefinition["options"][number]> = {},
): EventDefinition["options"][number] {
  return {
    id,
    labelKey: `event.test.${id}.label`,
    requirements: { type: "always" },
    knownCosts: [],
    previewKey: `event.test.${id}.preview`,
    immediateEffects: [],
    checks: [],
    memories: [],
    confirmationRequired: false,
    ...overrides,
  };
}

function eventDefinition(
  id: string,
  overrides: Partial<EventDefinition> = {},
): EventDefinition {
  return {
    id: contentId(`base:event.${id}`),
    version: 1,
    category: "research",
    severity: "decision",
    phase: "any",
    trigger: { kind: "opportunity" },
    prerequisites: { type: "always" },
    baseWeight: 1,
    weightModifiers: [],
    cooldown: { group: id, weeks: 0 },
    unique: false,
    expiryWeeks: 4,
    defaultOptionId: "decline",
    titleKey: `event.test.${id}.title`,
    bodyKey: `event.test.${id}.body`,
    evidence: [],
    tokenBindings: [
      { token: "LAB_NAME", source: "player-lab-name" },
      { token: "AI_NAME", source: "player-ai-name" },
    ],
    options: [option("accept"), option("decline")],
    followUps: [],
    telemetryTags: ["test"],
    ...overrides,
  };
}

function withEvents(definitions: readonly EventDefinition[]): CompiledContent {
  return {
    ...compiled,
    events: {
      definitions: Object.fromEntries(
        definitions.map((definition) => [definition.id, definition]),
      ),
      orderedIds: definitions.map((definition) => definition.id),
    },
  };
}

function instantiate(
  state: GameState,
  content: CompiledContent,
  definitionId: EventDefinition["id"],
): { readonly state: GameState; readonly instanceId: EventInstanceId } {
  const tx = createTransaction(state);
  const instanceId = instantiateEvent(tx, content, definitionId, {
    source: "opportunity",
  });
  return {
    instanceId,
    state: tx.commit({ description: "instantiate test event" }).state,
  };
}

describe("event eligibility and opportunity selection", () => {
  it("holds random events to the institution chapter and the rest to the frontier", () => {
    const opportunity = eventDefinition("opening-protection");
    const mandatory = eventDefinition("opening-mandatory-protection", {
      trigger: {
        kind: "mandatory",
        detector: "three-severe-anomalies",
        priority: 40,
      },
    });
    const content = withEvents([opportunity, mandatory]);
    const protectedState = mutable(
      addBaselineModelsForTest(
        createProgressiveNewGame(
          {
            seed: seed128("fedcba9876543210fedcba9876543210"),
            difficultyId: contentId("base:difficulty.standard"),
            leaderId: contentId("base:leader.sam-altmann"),
            mandateId: contentId("base:mandate.build-the-science"),
          },
          content,
        ),
        content,
      ),
    );
    const lab = protectedState.labs[protectedState.run.playerLabId];
    if (lab === undefined) throw new Error("progressive player lab missing");
    const playerModel = Object.values(protectedState.models).find(
      (model) => model.ownerLabId === protectedState.run.playerLabId,
    );
    if (playerModel === undefined) throw new Error("progressive player model missing");
    playerModel.flags["mandatory-event:three-severe-anomalies"] = true;
    protectedState.run.tick = tick(100);
    protectedState.run.calendar = calendarFromTick(protectedState.run.tick);

    const opensAt = LAB_MATURITY_STAGES.indexOf(OPPORTUNITY_EVENTS_FROM_STAGE);
    for (const [index, stage] of LAB_MATURITY_STAGES.entries()) {
      if (stage === "frontier") continue;
      lab.flags[LAB_MATURITY_STAGE_FLAG] = stage;
      // Mandatory decisions wait for the full game in every opening chapter.
      expect(collectMandatoryTriggers(protectedState, content)).toEqual([]);
      if (index < opensAt) {
        expect(listEligibleEventDefinitions(protectedState, content)).toEqual([]);
        const protectedTx = createTransaction(protectedState);
        advanceEventGeneration(protectedTx, content);
        expect(Object.values(protectedTx.read().eventInstances)).toEqual([]);
      } else {
        // Random offers open from the institution chapter.
        expect(listEligibleEventDefinitions(protectedState, content)).toEqual([
          expect.objectContaining({ definitionId: opportunity.id }),
        ]);
      }
    }

    // The cadence counts from the week random events opened, not week 0.
    const openedFiveWeeksAgo = tick(protectedState.run.tick - 5);
    lab.flags[LAB_MATURITY_STAGE_FLAG] = OPPORTUNITY_EVENTS_FROM_STAGE;
    lab.flags[OPPORTUNITY_EVENTS_OPENED_AT_FLAG] = openedFiveWeeksAgo;
    expect(calculateOpportunityChance(protectedState)).toBe(0.015);

    lab.flags[LAB_MATURITY_STAGE_FLAG] = "frontier";
    lab.flags[LAB_MATURITY_STAGE_ENTERED_AT_FLAG] = openedFiveWeeksAgo;
    expect(listEligibleEventDefinitions(protectedState, content)).toEqual([
      expect.objectContaining({ definitionId: opportunity.id }),
    ]);
    expect(collectMandatoryTriggers(protectedState, content)).toEqual([
      expect.objectContaining({ definitionId: mandatory.id }),
    ]);
    expect(calculateOpportunityChance(protectedState)).toBe(0.015);
  });

  it("makes each rival-warning response a material strategic tradeoff", () => {
    const definition =
      compiled.events.definitions[contentId("base:event.rival.candidate-sighting")];
    if (definition === undefined) throw new Error("rival candidate warning missing");
    const hold = definition.options.find((candidate) => candidate.id === "hold-course");
    const match = definition.options.find((candidate) => candidate.id === "match-pace");
    const standards = definition.options.find(
      (candidate) => candidate.id === "call-for-standards",
    );
    if (hold === undefined || match === undefined || standards === undefined) {
      throw new Error("rival candidate warning options missing");
    }

    expect(hold.immediateEffects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "add-rating",
          rating: "safetyCulture",
          amount: 5,
        }),
        expect.objectContaining({
          kind: "add-rating",
          rating: "evalQuality",
          amount: 4,
        }),
      ]),
    );
    expect(match.immediateEffects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "add-rating",
          rating: "safetyCulture",
          amount: -10,
        }),
        expect.objectContaining({
          kind: "add-modifier",
          target: "lab.research.capability.output",
          value: 1.2,
          durationWeeks: 26,
        }),
        expect.objectContaining({
          kind: "add-modifier",
          target: "lab.incident.hazard",
          value: 1.3,
          durationWeeks: 26,
        }),
      ]),
    );
    expect(standards.knownCosts).toContainEqual(
      expect.objectContaining({
        kind: "add-resource",
        resource: "aura-spendable",
        amount: -10,
      }),
    );
    expect(standards.immediateEffects).toContainEqual(
      expect.objectContaining({
        kind: "add-rating",
        rating: "governmentTrust",
        amount: 5,
      }),
    );
    const standardsMemory = standards.memories.find(
      (memory) => memory.key === "rival.candidate.standards-called",
    );
    expect(standardsMemory?.tags).toContain("long-pause-groundwork");
  });

  it("makes a revealed model-weight escape a major, explicit crisis", () => {
    const definition =
      compiled.events.definitions[contentId("base:event.autonomy.egress-postmortem")];
    if (definition === undefined) throw new Error("egress postmortem missing");
    const disclose = definition.options.find((option) => option.id === "disclose");
    const silence = definition.options.find((option) => option.id === "say-nothing");
    if (disclose === undefined || silence === undefined) {
      throw new Error("egress response options missing");
    }

    expect(definition.evidence.map((item) => item.metric)).toEqual([
      "player.politics.governmentTrust",
      "player.politics.governmentAttention",
    ]);
    expect(compiled.copy.messages["event.autonomy.egress.body"]).toContain(
      "government attention cannot fall below 45",
    );
    expect(disclose.immediateEffects).toEqual([
      expect.objectContaining({
        kind: "add-resource",
        resource: "aura-spendable",
        amount: -30,
        auraChangeKind: "loss",
        auraCategory: "incident",
        auraSignalImpact: -30,
      }),
      expect.objectContaining({
        kind: "add-rating",
        rating: "internalCandour",
        amount: 5,
      }),
      expect.objectContaining({
        kind: "add-modifier",
        target: "lab.market.demandCeiling",
        value: 0.65,
        durationWeeks: 52,
      }),
    ]);
    expect(silence.immediateEffects).toEqual([
      expect.objectContaining({
        kind: "add-rating",
        rating: "governmentTrust",
        amount: -30,
      }),
      expect.objectContaining({
        kind: "add-rating",
        rating: "governmentAttention",
        amount: 25,
      }),
      expect.objectContaining({
        kind: "add-rating",
        rating: "internalCandour",
        amount: -10,
      }),
    ]);
    // Disclosure pays in public standing and demand; silence keeps both and
    // pays on every institutional axis instead. Neither option dominates.
    const has = (option: typeof disclose, kind: string, key: string): boolean =>
      option.immediateEffects.some(
        (effect) =>
          effect.kind === kind &&
          ((effect.kind === "add-resource" && effect.resource === key) ||
            (effect.kind === "add-modifier" && effect.target === key)),
      );
    expect(has(disclose, "add-resource", "aura-spendable")).toBe(true);
    expect(has(silence, "add-resource", "aura-spendable")).toBe(false);
    expect(has(disclose, "add-modifier", "lab.market.demandCeiling")).toBe(true);
    expect(has(silence, "add-modifier", "lab.market.demandCeiling")).toBe(false);
    expect(silence.confirmationRequired).toBe(true);

    const penniless = mutable(newState());
    const lab = penniless.labs[penniless.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.aura.spendable = 0;
    const opened = instantiate(penniless, compiled, definition.id);
    const view = projectEventQueueView(opened.state, compiled);
    expect(view.items[0]?.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ optionId: "disclose", blockers: [] }),
        expect.objectContaining({ optionId: "say-nothing", blockers: [] }),
      ]),
    );
  });

  it("describes legacy no-expiry decisions as deferrable Lab feed items", () => {
    const definition = structuredClone(
      eventDefinition("legacy-no-expiry"),
    ) as DeepMutable<EventDefinition>;
    delete definition.expiryWeeks;
    const content = withEvents([definition]);
    const opened = instantiate(newState(), content, definition.id);
    const view = projectEventQueueView(opened.state, content);

    expect(opened.state.eventInstances[opened.instanceId]?.expiresAt).toBeUndefined();
    expect(view.items[0]).toMatchObject({
      severity: "decision",
      deadlineLabel: "No expiry · remains in Lab feed",
    });
  });

  it("fills quiet stretches, and keeps out of the way when a lab is busy", () => {
    const ordinary = eventDefinition("ordinary");
    const alarm = eventDefinition("alarm", {
      trigger: { kind: "mandatory", detector: "three-severe-anomalies", priority: 40 },
    });
    const content = withEvents([ordinary, alarm]);
    const goTo = (state: DeepMutable<GameState>, week: number) => {
      state.run.tick = tick(week);
      state.run.calendar = calendarFromTick(week);
      return state;
    };
    const settle = (
      state: DeepMutable<GameState>,
      week: number,
      source: "opportunity" | "mandatory",
    ) => {
      const tx = createTransaction(goTo(state, week));
      const id = instantiateEvent(
        tx,
        content,
        source === "opportunity" ? ordinary.id : alarm.id,
        { source },
      );
      resolveEventOption(tx, content, id, "decline");
      return mutable(tx.commit({ description: "settle test event" }).state);
    };
    const chanceAt = (state: DeepMutable<GameState>, week: number): number =>
      calculateOpportunityChance(goTo(state, week));

    // A breather first, then a small chance that rises fast, and at last a promise.
    const quiet = settle(mutable(newState()), 0, "opportunity");
    expect(chanceAt(quiet, 2)).toBe(0);
    expect(chanceAt(quiet, 3)).toBe(0.015);
    expect(chanceAt(quiet, 8)).toBe(0.015);
    expect(chanceAt(quiet, 12)).toBeCloseTo(0.135, 10);
    expect(chanceAt(quiet, 15)).toBeLessThan(0.25);
    expect(chanceAt(quiet, 16)).toBe(1);

    // Any other window starts the quiet again, and so does a warning.
    const interrupted = settle(quiet, 14, "mandatory");
    expect(chanceAt(interrupted, 16)).toBe(0);
    expect(chanceAt(interrupted, 20)).toBe(0.015);
    expect(chanceAt(interrupted, 30)).toBe(1);

    // A new model needs a few weeks to itself, but it doesn't end a quiet stretch.
    const model = Object.values(quiet.models).find(
      (candidate) => candidate.ownerLabId === quiet.run.playerLabId,
    );
    if (model === undefined) throw new Error("player model missing");
    model.trainedAt = tick(15);
    expect(chanceAt(quiet, 17)).toBe(0);
    expect(chanceAt(quiet, 18)).toBe(1);

    // However busy the lab is, an ordinary event comes in the end.
    const busy = settle(interrupted, 36, "mandatory");
    expect(chanceAt(busy, 39)).toBe(0.015);
    expect(chanceAt(busy, 40)).toBe(1);
  });

  it("asks only a lab with more than it needs what its money is for", () => {
    const spare = eventDefinition("spare", { cashScaling: "savings" });
    const content = withEvents([spare]);
    const state = mutable(newState());
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.finance.cash = cashMillions(5);
    expect(listEligibleEventDefinitions(state, content)).toEqual([]);
    lab.finance.cash = cashMillions(50_000);
    expect(listEligibleEventDefinitions(state, content)).toHaveLength(1);
  });

  it("uses predicate boundaries, suppression, and a threefold override", () => {
    const base = eventDefinition("base", {
      prerequisites: {
        type: "compare",
        metric: "player.cash",
        op: "gte",
        value: newState().labs[newState().run.playerLabId]?.finance.cash ?? 0,
      },
    });
    const suppressed = eventDefinition("same-category", {
      cooldown: { group: "same-category", weeks: 0 },
    });
    const urgent = eventDefinition("same-category-urgent", {
      weightModifiers: [{ predicate: { type: "always" }, multiplier: 3 }],
      cooldown: { group: "same-category-urgent", weeks: 0 },
    });
    const other = eventDefinition("other-category", {
      category: "people",
      cooldown: { group: "other-category", weeks: 0 },
    });
    const content = withEvents([base, suppressed, urgent, other]);
    const opened = instantiate(newState(), content, base.id);
    const resolutionTx = createTransaction(opened.state);
    resolveEventOption(resolutionTx, content, opened.instanceId, "decline");
    const resolved = resolutionTx.commit({ description: "resolve category seed" }).state;
    const atWeek17 = mutable(resolved);
    atWeek17.run.tick = tick(17);
    atWeek17.run.calendar = calendarFromTick(17);
    const ids = listEligibleEventDefinitions(atWeek17, content).map(
      (candidate) => candidate.definitionId,
    );

    expect(ids).not.toContain(suppressed.id);
    expect(ids).toContain(urgent.id);
    expect(ids).toContain(other.id);
  });

  it("falls back to suppressed categories instead of starving the pool", () => {
    const seed = eventDefinition("seed-safety", { category: "safety" });
    const sameCategory = eventDefinition("second-safety", {
      category: "safety",
      cooldown: { group: "second-safety", weeks: 0 },
    });
    const content = withEvents([seed, sameCategory]);
    const opened = instantiate(newState(), content, seed.id);
    const resolutionTx = createTransaction(opened.state);
    resolveEventOption(resolutionTx, content, opened.instanceId, "decline");
    const resolved = mutable(
      resolutionTx.commit({ description: "resolve safety seed" }).state,
    );
    resolved.run.tick = tick(40);
    resolved.run.calendar = calendarFromTick(40);

    // Every eligible event is in the suppressed category, so the pool falls
    // back to them and the guarantee still produces an event.
    expect(
      listEligibleEventDefinitions(resolved, content).map(
        (candidate) => candidate.definitionId,
      ),
    ).toContain(sameCategory.id);
    const tx = createTransaction(resolved);
    advanceEventGeneration(tx, content);
    const generated = tx.commit({ description: "fallback opportunity" }).state;
    expect(
      Object.values(generated.eventInstances).filter(
        (instance) => instance.source === "opportunity",
      ),
    ).toHaveLength(2);
  });

  it("weights late events so they are not lost among those that fit any era", () => {
    // An event that needs a very capable AI has only the last few opportunities
    // of a game to appear in, against more than a hundred that could open at
    // any time. Written with an everyday weight it would almost never be seen.
    const neededCapability = (value: unknown): number => {
      if (Array.isArray(value)) return Math.max(0, ...value.map(neededCapability));
      if (typeof value !== "object" || value === null) return 0;
      if (
        "metric" in value &&
        value.metric === "player.ai.frontierCapability" &&
        "op" in value &&
        value.op === "gte" &&
        "value" in value &&
        typeof value.value === "number"
      ) {
        return value.value;
      }
      return Math.max(0, ...Object.values(value).map(neededCapability));
    };
    const underweight = Object.values(compiled.events.definitions)
      .filter((definition) => definition.trigger.kind === "opportunity")
      .filter((definition) => {
        const needed = neededCapability(definition.prerequisites);
        const minimum = needed >= 80 ? 50 : needed >= 65 ? 20 : needed >= 50 ? 10 : 0;
        return definition.baseWeight < minimum;
      })
      .map((definition) => definition.id);
    expect(underweight).toEqual([]);
  });

  it("sends no light letters in the weeks when a rival is launching", () => {
    const content = withEvents([eventDefinition("guaranteed")]);
    const lettersWith = (startedAt: number) => {
      const state = mutable(newState());
      state.run.tick = tick(100);
      state.run.calendar = calendarFromTick(100);
      const rival = Object.values(state.world.rivals)[0];
      if (rival === undefined) throw new Error("Rival fixture missing");
      rival.candidateCountdown = {
        status: "active",
        startedAt: tick(startedAt),
        completesAt: tick(102),
        estimateNoiseUnit: 0,
      } as unknown as NonNullable<typeof rival.candidateCountdown>;
      const tx = createTransaction(state);
      advanceEventGeneration(tx, content);
      return Object.values(tx.read().eventInstances).length;
    };
    expect(lettersWith(50)).toBe(0);
    // The same week, but early in a rival's countdown.
    expect(lettersWith(99)).toBe(1);
  });

  it("guarantees one stable opportunity after forty quiet weeks", () => {
    const definition = eventDefinition("guaranteed");
    const content = withEvents([definition]);
    const state = mutable(newState());
    state.run.tick = tick(40);
    state.run.calendar = calendarFromTick(40);
    const firstTx = createTransaction(state);
    advanceEventGeneration(firstTx, content);
    const first = firstTx.commit({ description: "guaranteed opportunity" });
    const replayTx = createTransaction(state);
    advanceEventGeneration(replayTx, content);
    const replay = replayTx.commit({ description: "guaranteed opportunity" });

    expect(Object.values(first.state.eventInstances)).toHaveLength(1);
    expect(stableStringify(replay.state)).toBe(stableStringify(first.state));
    expect(replay.domainEvents).toEqual(first.domainEvents);
  });
});

describe("runway episodes and the Deployment Crisis", () => {
  const RUNWAY_EVENT = "base:event.finance.critical-runway";
  const withCash = (state: GameState, cash: number, weeks = 1): GameState => {
    const draft = structuredClone(state) as DeepMutable<GameState>;
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.finance.cash = cash as typeof lab.finance.cash;
    draft.run.tick = tick(state.run.tick + weeks);
    draft.run.calendar = calendarFromTick(draft.run.tick);
    return draft;
  };
  const generate = (state: GameState): GameState => {
    const tx = createTransaction(state);
    advanceEventGeneration(tx, compiled);
    return tx.commit({ description: "events" }).state;
  };
  const runwayEvents = (state: GameState) =>
    Object.values(state.eventInstances).filter(
      (instance) => instance.definitionId === RUNWAY_EVENT,
    );

  it("opens one runway event per episode, not one per run", () => {
    let state = generate(withCash(newState(), 0));
    expect(runwayEvents(state)).toHaveLength(1);
    // Still critical next week: the same episode, no second event.
    state = generate(withCash(state, 0));
    expect(runwayEvents(state)).toHaveLength(1);
    // Recovered to healthy, then critical again after the 26-week cooldown:
    // a new episode, where the old constant key never fired again.
    state = generate(withCash(state, 1_000_000));
    state = generate(withCash(state, 0, 30));
    expect(runwayEvents(state)).toHaveLength(2);
  });

  it("closes the question about money once the shortage is over", () => {
    const asked = generate(withCash(newState(), 0));
    const statusAfter = (cash: number, weeks: number): string | undefined =>
      runwayEvents(generate(withCash(asked, cash, weeks)))[0]?.status;
    expect(statusAfter(1_000_000, 1)).toBe("invalidated");
    // Four weeks on it would have answered itself, with cuts that nobody needed.
    expect(statusAfter(1_000_000, 4)).toBe("invalidated");
    expect(statusAfter(0, 1)).toBe("unresolved");
    expect(statusAfter(0, 4)).toBe("expired");
  });

  it("waits for a contract that pays before the week is over", () => {
    const inWeek = (week: number, contract: boolean): number => {
      const state = structuredClone(newState()) as DeepMutable<GameState>;
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("player lab missing");
      lab.politics.programmes = contract ? ["public-sector-contract"] : [];
      return runwayEvents(generate(withCash(state, 0, week))).length;
    };
    // The quarter's last week: the money is on its way, and arrives after this check.
    expect(inWeek(12, true)).toBe(0);
    expect(inWeek(12, false)).toBe(1);
    expect(inWeek(11, true)).toBe(1);
    expect(inWeek(13, true)).toBe(1);
  });

  it("holds random opportunities during the Deployment Crisis", () => {
    // A launched frontier-era model, so ordinary events are eligible at all:
    // they gate on what the player's own AI can do.
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    const model = lab?.models.currentModelId;
    if (lab === undefined || model === undefined) throw new Error("model fixture");
    const measured = state.models[model];
    if (measured === undefined) throw new Error("model fixture");
    measured.measuredCapability = {
      values: structuredClone(measured.trueCapability),
      frontierCapability: rating(70),
      confidence: "high",
      evidenceFlags: [],
    };
    lab.models.commercialModelId = model;
    const ordinary = listEligibleEventDefinitions(state, compiled).filter(
      (definition) => definition.category !== "endgame",
    );
    expect(ordinary.length).toBeGreaterThan(0);
    const crisis = structuredClone(state);
    crisis.endgame = {
      stage: "candidate-activation",
      enteredAt: crisis.run.tick,
      eligibleModelIds: [],
    } as unknown as DeepMutable<GameState>["endgame"];
    expect(
      listEligibleEventDefinitions(crisis, compiled).filter(
        (definition) => definition.category !== "endgame",
      ),
    ).toEqual([]);
  });
});

describe("era-scaled event cash", () => {
  const cash = (amount: number) =>
    ({
      kind: "add-resource",
      subject: { type: "player-lab" },
      resource: "cash",
      amount,
    }) as const;
  const scaledEvent = (id: string, overrides: Partial<EventDefinition> = {}) =>
    eventDefinition(id, {
      options: [
        option("accept", {
          knownCosts: [cash(-4)],
          immediateEffects: [cash(30)],
          checks: [
            {
              id: "result",
              outcomes: [
                {
                  id: "only",
                  minimumInclusive: 0,
                  maximumExclusive: 1,
                  effects: [cash(14)],
                  memories: [],
                },
              ],
            },
          ],
        }),
        option("decline"),
      ],
      ...overrides,
    });
  const inEra = (generationId: string): GameState => {
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    state.world.currentGpuGenerationId = contentId(generationId);
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.finance.cash = 1_000 as typeof lab.finance.cash;
    return state;
  };
  const accept = (state: GameState, instanceId: EventInstanceId) =>
    applyCommand(state, content, {
      kind: "respond-to-decision-event",
      meta: {
        commandId: "command:era-cash" as CommandId,
        expectedTick: state.run.tick,
        issuedBy: "player",
      },
      instanceId,
      optionId: "accept",
    }).state;
  const content = withEvents([
    scaledEvent("era-cash"),
    scaledEvent("fixed-cash", { cashScaling: "fixed" }),
    scaledEvent("emergency-cash", { cashScaling: "emergency" }),
  ]);

  it("shows and charges opening-era amounts in the first GPU era", () => {
    const opened = instantiate(
      inEra("base:gpu.kepler"),
      content,
      contentId("base:event.era-cash"),
    );
    const option = projectEventQueueView(opened.state, content).items[0]?.options[0];
    expect(option?.knownCosts).toEqual([expect.objectContaining({ amount: -4 })]);
    const resolved = accept(opened.state, opened.instanceId);
    expect(resolved.labs[resolved.run.playerLabId]?.finance.cash).toBe(
      1_000 - 4 + 30 + 14,
    );
  });

  it("scales costs, rewards and outcomes by the current GPU price, rounded", () => {
    // Ampere GPUs cost 11.5 against Kepler's 0.9: about 12.8x.
    const opened = instantiate(
      inEra("base:gpu.ampere"),
      content,
      contentId("base:event.era-cash"),
    );
    const option = projectEventQueueView(opened.state, content).items[0]?.options[0];
    expect(option?.knownCosts).toEqual([expect.objectContaining({ amount: -51 })]);
    expect(option?.immediateEffects).toEqual([expect.objectContaining({ amount: 380 })]);
    const resolved = accept(opened.state, opened.instanceId);
    expect(resolved.labs[resolved.run.playerLabId]?.finance.cash).toBe(
      1_000 - 51 + 380 + 180,
    );
  });

  it("blocks an option the lab cannot afford at the scaled price", () => {
    const state = inEra("base:gpu.ampere") as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.finance.cash = 20 as typeof lab.finance.cash;
    const opened = instantiate(state, content, contentId("base:event.era-cash"));
    const option = projectEventQueueView(opened.state, content).items[0]?.options[0];
    expect(option?.enabled).toBe(false);
  });

  describe("for a lab in debt", () => {
    const inDebt = () => {
      const state = inEra("base:gpu.ampere") as DeepMutable<GameState>;
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("player lab missing");
      lab.finance.cash = -20_800 as typeof lab.finance.cash;
      return state;
    };

    it("closes the choices that cost cash and no others", () => {
      const opened = instantiate(inDebt(), content, contentId("base:event.era-cash"));
      const options = projectEventQueueView(opened.state, content).items[0]?.options;
      expect(options?.map((entry) => [entry.optionId, entry.enabled])).toEqual([
        ["accept", false],
        ["decline", true],
      ]);
    });

    it("keeps every answer to an emergency open, at no charge", () => {
      const opened = instantiate(
        inDebt(),
        content,
        contentId("base:event.emergency-cash"),
      );
      const options = projectEventQueueView(opened.state, content).items[0]?.options;
      expect(options?.every((entry) => entry.enabled)).toBe(true);
      expect(options?.[0]?.knownCosts).toEqual([]);
    });
  });

  it("asks a lab for at most three quarters of its cash in an emergency", () => {
    const costWith = (cash: number) => {
      const state = inEra("base:gpu.kolmogorov") as DeepMutable<GameState>;
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("player lab missing");
      lab.finance.cash = cash as typeof lab.finance.cash;
      const opened = instantiate(state, content, contentId("base:event.emergency-cash"));
      const option = projectEventQueueView(opened.state, content).items[0]?.options[0];
      expect(option?.enabled).toBe(true);
      return option?.knownCosts;
    };
    expect(costWith(1_000)).toEqual([expect.objectContaining({ amount: -4 })]);
    expect(costWith(4)).toEqual([expect.objectContaining({ amount: -3 })]);
  });

  it("leaves events authored at their intended scale fixed", () => {
    const opened = instantiate(
      inEra("base:gpu.ampere"),
      content,
      contentId("base:event.fixed-cash"),
    );
    const option = projectEventQueueView(opened.state, content).items[0]?.options[0];
    expect(option?.knownCosts).toEqual([expect.objectContaining({ amount: -4 })]);
  });
});

describe("patching the anomaly cluster", () => {
  /** The lab after the patch lands on the given result, and the lab before it. */
  function patchedLab(outcomeId: "clean" | "cosmetic") {
    const start = mutable(newState());
    const lab = start.labs[start.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.finance.cash = 1_000 as typeof lab.finance.cash;
    const tx = createTransaction(start);
    const instanceId = instantiateEvent(
      tx,
      compiled,
      contentId("base:event.safety.anomaly-cluster"),
      { source: "mandatory", tokens: { MODEL_NAME: "Test Model" } },
    );
    const before = mutable(tx.commit({ description: "open" }).state);
    const instance = before.eventInstances[instanceId];
    const commitment = instance?.randomRoot.outcomes.find(
      ({ optionId }) => optionId === "targeted-patch",
    );
    if (commitment === undefined) throw new Error("patch result was not committed");
    commitment.outcomeId = outcomeId;
    const resolution = createTransaction(before);
    resolveEventOption(resolution, compiled, instanceId, "targeted-patch");
    return { before, after: resolution.commit({ description: "patch" }).state };
  }

  const safety = (state: GameState) => state.labs[state.run.playerLabId]?.safety;
  const cash = (state: GameState) => state.labs[state.run.playerLabId]?.finance.cash;

  it("changes nothing but the bill and the memory when the patch is cosmetic", () => {
    const { before, after } = patchedLab("cosmetic");
    expect(cash(after)).toBeLessThan(cash(before) ?? 0);
    expect(safety(after)).toEqual(safety(before));
    expect(after.modifiers).toEqual(before.modifiers);
    expect(JSON.stringify(after)).toContain("safety.anomaly.cosmetic");
  });

  it("improves evaluations and incident risk when the patch is real", () => {
    const { before, after } = patchedLab("clean");
    expect(safety(after)?.evalQuality).toBe((safety(before)?.evalQuality ?? 0) + 2);
    expect(Object.keys(after.modifiers).length).toBe(
      Object.keys(before.modifiers).length + 1,
    );
  });
});

describe("event option precommitment and resolution", () => {
  it("survives save/load, keeps hidden draws out of views, applies one outcome, and cannot pay twice", () => {
    const definition = eventDefinition("precommit", {
      evidence: [{ textKey: "event.test.cash", metric: "player.cash" }],
      options: [
        option("accept", {
          knownCosts: [
            {
              kind: "add-resource",
              subject: { type: "player-lab" },
              resource: "cash",
              amount: -4,
            },
          ],
          immediateEffects: [
            {
              kind: "add-rating",
              subject: { type: "player-lab" },
              rating: "evalQuality",
              amount: 3,
            },
          ],
          checks: [
            {
              id: "result",
              likelihoodPromise: {
                label: "uncertain",
                successOutcomeIds: ["excellent"],
              },
              outcomes: [
                {
                  id: "awkward",
                  minimumInclusive: 0,
                  maximumExclusive: 0.5,
                  effects: [
                    {
                      kind: "set-flag",
                      subject: { type: "player-lab" },
                      flag: "event:test-outcome",
                      value: "awkward",
                    },
                  ],
                  memories: [],
                },
                {
                  id: "excellent",
                  minimumInclusive: 0.5,
                  maximumExclusive: 1,
                  effects: [
                    {
                      kind: "set-flag",
                      subject: { type: "player-lab" },
                      flag: "event:test-outcome",
                      value: "excellent",
                    },
                  ],
                  memories: [],
                },
              ],
            },
          ],
          memories: [
            {
              key: "accepted-test-event",
              subjects: [{ type: "player-lab" }],
              tags: ["accepted-test"],
            },
          ],
        }),
        option("decline"),
      ],
    });
    const content = withEvents([definition]);
    const opened = instantiate(newState(), content, definition.id);
    const instance = opened.state.eventInstances[opened.instanceId];
    const commitment = instance?.randomRoot.outcomes.find(
      (candidate) => candidate.optionId === "accept",
    );
    if (commitment === undefined) throw new Error("missing event commitment");
    const view = projectEventQueueView(opened.state, content);
    expect(JSON.stringify(view)).not.toMatch(/draw|outcomeId|randomRoot|semanticRoot/);
    expect(JSON.stringify(view)).not.toContain("successOutcomeIds");
    expect(view.items[0]?.options[0]?.likelihoodPromises).toEqual([
      { checkId: "result", label: "uncertain" },
    ]);
    expect(view.items[0]?.options[0]?.knownCosts).toEqual([
      expect.objectContaining({ kind: "add-resource", amount: -4 }),
    ]);
    expect(view.items[0]?.options[0]?.immediateEffects).toEqual([
      expect.objectContaining({ kind: "add-rating", amount: 3 }),
    ]);
    expect(view.items[0]?.tokens).toMatchObject({
      LAB_NAME: "ClopenAI",
      AI_NAME: "GBT",
    });
    expect(view.items[0]?.evidence[0]?.value).toBe(
      opened.state.labs[opened.state.run.playerLabId]?.finance.cash,
    );

    const envelope = createSaveEnvelope(opened.state, {
      saveId: "event-precommit",
      slotType: "manual",
      displayName: "Event precommitment",
      contentHash: content.manifest.bundleHash,
      nowIso: "2026-07-22T12:00:00.000Z",
    });
    const loaded = loadSaveEnvelope(JSON.parse(JSON.stringify(envelope))).state;
    const command = {
      kind: "respond-to-decision-event" as const,
      meta: {
        commandId: "command:event-accept" as CommandId,
        expectedTick: opened.state.run.tick,
        issuedBy: "player" as const,
      },
      instanceId: opened.instanceId,
      optionId: "accept",
    };
    const beforeCash = opened.state.labs[opened.state.run.playerLabId]?.finance.cash ?? 0;
    const resolved = applyCommand(opened.state, content, command).state;
    const replay = applyCommand(loaded, content, command).state;

    expect(stateHash(replay)).toBe(stateHash(resolved));
    expect(resolved.labs[resolved.run.playerLabId]?.finance.cash).toBe(beforeCash - 4);
    expect(resolved.labs[resolved.run.playerLabId]?.flags["event:test-outcome"]).toBe(
      commitment.outcomeId,
    );
    expect(resolved.decisionMemories).toContainEqual(
      expect.objectContaining({
        key: "accepted-test-event",
        sourceEventInstanceId: opened.instanceId,
        tags: ["accepted-test"],
      }),
    );
    expect(() => applyCommand(resolved, content, command)).toThrow(CommandRejectedError);
  });

  it("interpolates event names in logs and uses grammatical audit reasons", () => {
    const ultimatum = eventDefinition("ultimatum-log", {
      severity: "urgent",
      titleKey: "event.test.ultimatum-log.title",
      tokenBindings: [{ token: "RESEARCHER", source: "trigger-text" }],
      options: [
        option("decline", {
          labelKey: "event.test.ultimatum-log.decline",
        }),
      ],
    });
    const review = eventDefinition("review-log", {
      severity: "decision",
      titleKey: "event.test.review-log.title",
      defaultOptionId: "commission",
      options: [
        option("commission", {
          labelKey: "event.test.review-log.commission",
        }),
      ],
    });
    const eventContent = withEvents([ultimatum, review]);
    const content: CompiledContent = {
      ...eventContent,
      copy: {
        ...eventContent.copy,
        messages: {
          ...eventContent.copy.messages,
          "event.test.ultimatum-log.title": "{RESEARCHER} has put it in writing",
          "event.test.ultimatum-log.decline": "Decline the ultimatum",
          "event.test.review-log.title": "An offer to audit the control stack",
          "event.test.review-log.commission": "Commission the external review",
        },
      },
    };

    const ultimatumTx = createTransaction(newState());
    const ultimatumId = instantiateEvent(ultimatumTx, content, ultimatum.id, {
      source: "mandatory",
      tokens: { RESEARCHER: "Daphne Kohler" },
    });
    let state = ultimatumTx.commit({ description: "open ultimatum" }).state;
    const resolveUltimatum = createTransaction(state);
    resolveEventOption(resolveUltimatum, content, ultimatumId, "decline");
    state = resolveUltimatum.commit({ description: "resolve ultimatum" }).state;

    const reviewTx = createTransaction(state);
    const reviewId = instantiateEvent(reviewTx, content, review.id, {
      source: "opportunity",
    });
    state = reviewTx.commit({ description: "open review" }).state;
    const resolveReview = createTransaction(state);
    resolveEventOption(resolveReview, content, reviewId, "commission");
    state = resolveReview.commit({ description: "resolve review" }).state;

    expect(
      state.decisionLog.find(
        (entry) =>
          entry.source?.id === ultimatumId && entry.category === "event-resolved",
      )?.summary,
    ).toBe(
      "Event decision: Daphne Kohler has put it in writing / Decline the ultimatum.",
    );

    const ended = mutable(state);
    const legacyUltimatumLog = ended.decisionLog.find(
      (entry) => entry.source?.id === ultimatumId && entry.category === "event-resolved",
    );
    if (legacyUltimatumLog === undefined) {
      throw new Error("Missing ultimatum decision log");
    }
    legacyUltimatumLog.summary =
      "Event expired to: {RESEARCHER} has put it in writing / Decline the ultimatum.";
    ended.run.status = "lost";
    ended.run.endingId = contentId("base:ending.the-worlds-most-expensive-insolvency");

    const audit = projectPostRunAudit(ended, content);
    expect(audit.causalDecisions).toContainEqual(
      expect.objectContaining({
        summary:
          "Daphne Kohler has put it in writing. Nobody answered in time, so: Decline the ultimatum.",
        impactReason: "This settled an urgent question.",
      }),
    );
    expect(audit.causalDecisions).toContainEqual(
      expect.objectContaining({
        summary:
          "An offer to audit the control stack. You chose: Commission the external review.",
        impactReason: "This settled a question that needed an answer.",
      }),
    );
  });

  it("shows a gain in alignment science as the practical control it brings", () => {
    const learn = option("learn", {
      immediateEffects: [
        {
          kind: "add-rating",
          subject: { type: "player-lab" },
          rating: "alignmentScience",
          amount: 4,
        },
      ],
    });
    const definition = eventDefinition("learning", {
      defaultOptionId: "learn",
      options: [learn],
    });
    const content = withEvents([definition]);
    const { state: opened, instanceId } = instantiate(newState(), content, definition.id);
    const shown = projectEventQueueView(opened, content).items[0]?.options[0];
    expect(shown?.immediateEffects).toEqual([
      expect.objectContaining({ rating: "practicalControlStrength", amount: 2 }),
    ]);

    const tx = createTransaction(opened);
    resolveEventOption(tx, content, instanceId, "learn");
    const after = tx.commit({ description: "learn" }).state;
    expect(
      effectivePracticalControlStrength(after) -
        effectivePracticalControlStrength(opened),
    ).toBeCloseTo(2, 5);
  });

  it("shows evaluation quality as every other page does, and tests the same number", () => {
    const improve = option("improve", {
      immediateEffects: [
        {
          kind: "add-rating",
          subject: { type: "player-lab" },
          rating: "evalQuality",
          amount: 4,
        },
      ],
    });
    const definition = eventDefinition("quality", {
      defaultOptionId: "improve",
      options: [improve],
      evidence: [{ textKey: "event.test.quality", metric: "player.safety.evalQuality" }],
    });
    const content = withEvents([definition]);
    const state = mutable(newState());
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("player lab missing");
    lab.safety.evalQuality = rating(60);
    const { state: opened, instanceId } = instantiate(state, content, definition.id);

    expect(effectiveEvaluationQuality(opened)).not.toBe(60);
    expect(readMetric(opened, "player.safety.evalQuality")).toBe(
      effectiveEvaluationQuality(opened),
    );
    expect(opened.eventInstances[instanceId]?.evidenceSnapshot[0]?.value).toBe(
      effectiveEvaluationQuality(opened),
    );
    const shown = projectEventQueueView(opened, content).items[0]?.options[0];
    expect(shown?.immediateEffects).toEqual([
      expect.objectContaining({ rating: "evalQuality", amount: 0 }),
    ]);
  });

  it("resolves an expiring event through its declared default option", () => {
    const definition = eventDefinition("expiry", {
      expiryWeeks: 2,
      defaultOptionId: "decline",
      options: [
        option("accept"),
        option("decline", {
          immediateEffects: [
            {
              kind: "set-flag",
              subject: { type: "player-lab" },
              flag: "event:default-applied",
              value: true,
            },
          ],
        }),
      ],
    });
    const content = withEvents([definition]);
    const opened = instantiate(newState(), content, definition.id);
    // The player is told which option expiry will choose (GDD 43.5).
    const shown = projectEventQueueView(opened.state, content).items[0]?.options;
    expect(
      shown?.map((candidate) => [candidate.optionId, candidate.isExpiryDefault]),
    ).toEqual([
      ["accept", false],
      ["decline", true],
    ]);
    const due = mutable(opened.state);
    due.run.tick = tick(2);
    due.run.calendar = calendarFromTick(2);
    const tx = createTransaction(due);
    expireDueEvents(tx, content);
    const expired = tx.commit({ description: "expire test event" }).state;

    expect(expired.eventInstances[opened.instanceId]).toMatchObject({
      status: "expired",
      expiresAt: 2,
      resolution: { optionId: "decline", kind: "default", resolvedAt: 2 },
    });
    expect(expired.labs[expired.run.playerLabId]?.flags["event:default-applied"]).toBe(
      true,
    );
  });
});

describe("mandatory event detectors", () => {
  it("ignores retired candidate flags and never projects a rival declaration", () => {
    const definition = eventDefinition("endgame.candidate-declaration", {
      severity: "critical",
      trigger: {
        kind: "mandatory",
        detector: "agi-candidate",
        priority: 90,
      },
      unique: false,
    });
    const content = withEvents([definition]);
    const state = mutable(newState());
    const playerModel = Object.values(state.models).find(
      (model) => model.ownerLabId === state.run.playerLabId,
    );
    const rivalModels = Object.values(state.models).filter(
      (model) => model.ownerLabId !== state.run.playerLabId,
    );
    if (playerModel === undefined || rivalModels.length < 2) {
      throw new Error("missing player or rival model fixtures");
    }

    playerModel.flags["agi-candidate"] = true;
    for (const rivalModel of rivalModels) {
      rivalModel.flags["agi-candidate"] = true;
    }

    expect(collectMandatoryTriggers(state, content)).toEqual([]);

    const staleTx = createTransaction(state);
    const staleInstanceId = instantiateEvent(staleTx, content, definition.id, {
      source: "mandatory",
      triggerKey: `agi-candidate:${rivalModels[0]?.id ?? "missing"}`,
      tokens: {
        MODEL_NAME: rivalModels[0]?.displayName ?? "Rival model",
        MODEL_ID: rivalModels[0]?.id ?? "missing",
      },
    });
    const stale = staleTx.commit({ description: "instantiate stale rival event" }).state;
    expect(stale.eventInstances[staleInstanceId]?.status).toBe("unresolved");
    expect(projectEventQueueView(stale, content).items).toEqual([]);
  });

  it("queues a specific occurrence once and bypasses the opportunity roll", () => {
    const definition = eventDefinition("safety-review", {
      severity: "critical",
      trigger: {
        kind: "mandatory",
        detector: "three-severe-anomalies",
        priority: 40,
      },
      unique: false,
    });
    const content = withEvents([definition]);
    const state = mutable(newState());
    const model = Object.values(state.models)[0];
    if (model === undefined) throw new Error("missing model fixture");
    model.flags["mandatory-event:three-severe-anomalies"] = true;
    const candidates = collectMandatoryTriggers(state, content);
    expect(candidates).toEqual([
      expect.objectContaining({
        definitionId: definition.id,
        triggerKey: `three-severe-anomalies:${model.id}`,
      }),
    ]);
    const tx = createTransaction(state);
    advanceEventGeneration(tx, content);
    const opened = tx.commit({ description: "mandatory event" }).state;
    const instance = Object.values(opened.eventInstances)[0];
    expect(instance).toMatchObject({
      source: "mandatory",
      status: "unresolved",
      priority: 140,
    });
    expect(instance?.expiresAt).toBeUndefined();
    expect(opened.run.autoPauseReasons).toContain("critical-event");
    expect(collectMandatoryTriggers(opened, content)).toEqual([]);
  });
});
