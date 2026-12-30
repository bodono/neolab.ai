import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { LAB_MATURITY_STAGE_FLAG } from "../../campaign/progressive-opening.ts";
import { createProgressiveNewGame } from "../../campaign/lab-maturity.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import {
  advanceEventGeneration,
  previewEventOption,
  resolveEventOption,
} from "../../events/event-engine.ts";
import { calculateValuationTarget } from "../../finance/valuation.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { CommandId } from "../../model/ids.ts";
import { gameStateSchema } from "../../model/schema.ts";
import {
  calendarFromTick,
  type EventInstanceState,
  type GameState,
  type OfficePromiseKind,
} from "../../model/state.ts";
import { basisPoints, cashMillions, rating, tick } from "../../model/units.ts";
import type { RandomKey } from "../../random/key.ts";
import { RandomOracleV1, type RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import {
  OFFICE_CALL_TICK,
  OFFICE_OPENING_TICK,
  OFFICE_LETTERS_APART_WEEKS,
  OFFICE_VISIT_GAP,
  OPEN_QUESTION_PRESSURE,
  QUESTION_RETURNS_AFTER_WEEKS,
  officeEndgameStanding,
  updateOfficeWeekly,
} from "../office.ts";
import {
  officePromiseWarnings,
  quoteOfficePromise,
  untestedLaunchWarning,
} from "../office-promises.ts";
import {
  calculateInterventionPressure,
  governmentTrustFloor,
  synchroniseGovernmentEventResponses,
  updateGovernmentQuarter,
} from "../politics.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
type Mutable = DeepMutable<GameState>;

const SETUP = {
  seed: seed128("0123456789abcdef0123456789abcdef"),
  difficultyId: contentId("base:difficulty.standard"),
  leaderId: contentId("base:leader.sam-altmann"),
  mandateId: contentId("base:mandate.build-the-science"),
};

function atWeek(state: Mutable, week: number): Mutable {
  state.run.tick = tick(week);
  state.run.calendar = calendarFromTick(week);
  return state;
}

function classicGame(week = 60): Mutable {
  const state = addBaselineModelsForTest(createNewGame(SETUP, content), content);
  return atWeek(structuredClone(state) as Mutable, week);
}

function playerLab(state: Mutable) {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("player lab missing");
  return lab;
}

/** An office that is open and not due to visit. */
function withOffice(state: Mutable, visits = 1): Mutable {
  playerLab(state).politics.office = {
    stage: 0,
    visits,
    nextVisitAt: tick(state.run.tick + 40),
    promisesMade: 0,
    promisesKept: 0,
    promisesBroken: 0,
  };
  return state;
}

function setSafetyShare(state: Mutable, share: number): void {
  playerLab(state).compute.allocation.capabilityBasisPoints = basisPoints(10_000 - share);
}

function office(state: Mutable) {
  const record = playerLab(state).politics.office;
  if (record === undefined) throw new Error("office missing");
  return record;
}

/** One of her weeks, without the rest of the simulation. */
function officeWeek(
  state: Mutable,
  random: RandomOracle = new RandomOracleV1(state.run.seed),
): Mutable {
  const tx = createTransaction(state);
  updateOfficeWeekly(tx, random);
  const next = structuredClone(tx.commit({ description: "office" }).state) as Mutable;
  return atWeek(next, next.run.tick + 1);
}

function generateEvents(state: Mutable): Mutable {
  const tx = createTransaction(state);
  advanceEventGeneration(tx, content, new RandomOracleV1(state.run.seed));
  return structuredClone(tx.commit({ description: "events" }).state) as Mutable;
}

function openOfficeEvents(state: Mutable): EventInstanceState[] {
  return Object.values(state.eventInstances).filter(
    (instance) =>
      instance.status === "unresolved" &&
      instance.definitionId.startsWith("base:event.office."),
  );
}

/** Opens the named office event by making her visit now. */
function visit(state: Mutable, eventId: string): Mutable {
  office(state).nextVisitAt = tick(state.run.tick);
  const next = generateEvents(state);
  expect(openOfficeEvents(next).map((instance) => instance.definitionId)).toEqual([
    `base:event.office.${eventId}`,
  ]);
  return next;
}

/** Everything she would rather ask about first has already been asked. */
function alreadyAsked(state: Mutable, ...eventIds: string[]): Mutable {
  for (const id of eventIds) {
    const definition = content.events.definitions[contentId(`base:event.office.${id}`)];
    if (definition === undefined) throw new Error(`missing ${id}`);
    const instanceId = `event:past:${id}` as EventInstanceState["id"];
    state.eventInstances[instanceId] = {
      id: instanceId,
      definitionId: definition.id,
      definitionVersion: definition.version,
      createdAt: tick(1),
      status: "resolved",
      source: "mandatory",
      triggerKey: `office-visit:past-${id}`,
      priority: 1,
      tokens: {},
      evidenceSnapshot: [],
      enabledOptionIds: definition.options.map((option) => option.id),
      randomRoot: { version: 1, semanticRoot: "past", outcomes: [] },
      resolution: {
        optionId: definition.options[0]?.id ?? "",
        resolvedAt: tick(2),
        commandId: `command:past:${id}` as CommandId,
        expired: false,
        checks: [],
      } as unknown as NonNullable<EventInstanceState["resolution"]>,
    } as unknown as Mutable["eventInstances"][typeof instanceId];
  }
  return state;
}

function choose(state: Mutable, optionId: string): Mutable {
  const instance = openOfficeEvents(state)[0];
  if (instance === undefined) throw new Error("no office event open");
  const tx = createTransaction(state);
  resolveEventOption(tx, content, instance.id, optionId);
  return structuredClone(tx.commit({ description: "choose" }).state) as Mutable;
}

/** The named government letter, just arrived and unanswered. */
function letter(state: Mutable, kind: "reporting-request" | "licensing-action"): Mutable {
  playerLab(state).politics.interventions.push({
    id: `government-action:${kind}`,
    kind,
    trigger: "quarterly-pressure",
    createdAt: tick(state.run.tick),
    quarterIndex: 4,
    pressureAtTrigger: rating(55),
    status: "pending-event",
  });
  const next = generateEvents(state);
  expect(openLetter(next).definitionId).toBe(`base:event.government.${kind}`);
  return next;
}

function openLetter(state: Mutable): EventInstanceState {
  const instance = Object.values(state.eventInstances).find(
    (candidate) =>
      candidate.status === "unresolved" &&
      candidate.definitionId.startsWith("base:event.government."),
  );
  if (instance === undefined) throw new Error("no government letter open");
  return instance;
}

function optionBlockers(
  state: Mutable,
  optionId: string,
  instance: EventInstanceState = openLetter(state),
): readonly string[] {
  return previewEventOption(state, content, instance.id, optionId).blockers;
}

function view(state: Mutable) {
  return projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: {},
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
}

function playerModelId(state: Mutable) {
  const modelId = playerLab(state).models.currentModelId;
  if (modelId === undefined) throw new Error("player model missing");
  return modelId;
}

function addEvaluation(state: Mutable, method: string, completedAt: number): void {
  const id = `evaluation:test:${method}:${String(completedAt)}`;
  const existing = Object.values(state.evaluations)[0];
  const evaluations = state.evaluations as Record<string, unknown>;
  evaluations[id] = {
    ...(existing ?? {}),
    id,
    modelId: playerModelId(state),
    method,
    completedAt: tick(completedAt),
  };
}

/** A launch of the player's model, far enough along for a promise to notice. */
function addLaunch(state: Mutable, quotedAt: number): void {
  const id = `project:test-launch:${String(quotedAt)}`;
  const projects = state.projects as unknown as Record<string, unknown>;
  projects[id] = {
    id,
    ownerLabId: state.run.playerLabId,
    status: "active",
    payload: {
      kind: "productisation",
      modelId: playerModelId(state),
      mode: "standard",
      quotedAt: tick(quotedAt),
    },
  };
}

/** Her week on a state too partial to commit: read the promise's fate only. */
function promiseFate(state: Mutable): {
  readonly kept: number;
  readonly broken: number;
  readonly running: boolean;
} {
  const tx = createTransaction(state);
  updateOfficeWeekly(tx, new RandomOracleV1(state.run.seed));
  const record = tx.read().labs[state.run.playerLabId]?.politics.office;
  return {
    kept: record?.promisesKept ?? 0,
    broken: record?.promisesBroken ?? 0,
    running: record?.promise !== undefined,
  };
}

describe("Hester Tarn's office", () => {
  it("rings in week 12 and opens in week 40 of a classic game", () => {
    let state = classicGame(1);
    while (state.run.tick < OFFICE_OPENING_TICK) {
      expect(playerLab(state).politics.office).toBeUndefined();
      state = officeWeek(state);
    }
    const calls = state.decisionLog.filter(
      (entry) => entry.source?.id === "ambient:office",
    );
    expect(calls.map((entry) => [entry.tick, entry.summary])).toEqual([
      [OFFICE_CALL_TICK, expect.stringContaining("what a GPU is")],
    ]);
    state = officeWeek(state);
    expect(office(state)).toMatchObject({ visits: 0, nextVisitAt: 42 });
  });

  it("waits for the institution chapter in a guided game", () => {
    const state = structuredClone(createProgressiveNewGame(SETUP, content)) as Mutable;
    atWeek(state, 80);
    playerLab(state).flags[LAB_MATURITY_STAGE_FLAG] = "lab";
    expect(playerLab(officeWeek(state)).politics.office).toBeUndefined();
    playerLab(state).flags[LAB_MATURITY_STAGE_FLAG] = "institution";
    const opened = officeWeek(state);
    expect(playerLab(opened).politics.office).toBeDefined();

    // Neither promise can be kept before safety research and evaluations open.
    const flag = "office:promises-possible";
    expect(playerLab(officeWeek(opened)).flags[flag]).toBeUndefined();
    playerLab(opened).flags[LAB_MATURITY_STAGE_FLAG] = "safety";
    expect(playerLab(officeWeek(opened)).flags[flag]).toBe(true);
  });

  it("draws only the gap to her next visit, from the seed", () => {
    const keys: string[] = [];
    const real = new RandomOracleV1(SETUP.seed);
    const listening = {
      uniform: (key: RandomKey) => {
        keys.push(JSON.stringify(key));
        return real.uniform(key);
      },
      integer: () => {
        throw new Error("the office draws no integers");
      },
    } as unknown as RandomOracle;
    const gapAfterVisit = (): number => {
      let state = visit(withOffice(classicGame(), 0), "first-letter");
      state = choose(state, "brochure");
      const now = state.run.tick;
      return office(officeWeek(state, listening)).nextVisitAt - now;
    };
    const gap = gapAfterVisit();
    expect(gap).toBeGreaterThanOrEqual(OFFICE_VISIT_GAP.minimum);
    expect(gap).toBeLessThan(OFFICE_VISIT_GAP.minimum + OFFICE_VISIT_GAP.spread);
    expect(gapAfterVisit()).toBe(gap);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(key).toContain("visit-gap");
  });

  it("opens one event at a time, and never beside a government letter", () => {
    let state = visit(withOffice(classicGame(), 0), "first-letter");
    office(state).nextVisitAt = tick(state.run.tick);
    state = generateEvents(state);
    expect(openOfficeEvents(state)).toHaveLength(1);

    const busy = withOffice(classicGame(), 0);
    office(busy).nextVisitAt = tick(busy.run.tick);
    playerLab(busy).politics.interventions.push({
      id: "government-action:pending",
      kind: "reporting-request",
      trigger: "quarterly-pressure",
      createdAt: tick(busy.run.tick),
      quarterIndex: 4,
      pressureAtTrigger: rating(40),
      status: "pending-event",
    });
    expect(openOfficeEvents(generateEvents(busy))).toHaveLength(0);
  });

  it("grows with the best model anybody knows about, and never shrinks", () => {
    const state = withOffice(classicGame());
    for (const model of Object.values(state.models)) {
      for (const key of Object.keys(model.trueCapability)) {
        (model.trueCapability as unknown as Record<string, number>)[key] = 40;
      }
    }
    const modelId = playerLab(state).models.modelIds[0];
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (model?.measuredCapability === undefined) throw new Error("fixture");
    const measured: { frontierCapability: number } = model.measuredCapability;
    measured.frontierCapability = 5;
    state.world.rivalSignals = [];
    // What the models can really do is a secret, and the name must keep it.
    expect(office(officeWeek(state)).stage).toBe(0);

    measured.frontierCapability = 40;
    const grown = officeWeek(state);
    expect(office(grown).stage).toBe(2);
    expect(grown.decisionLog.at(-1)?.summary).toContain("Large Models Office");
    const later = structuredClone(grown);
    for (const known of Object.values(later.models)) delete known.measuredCapability;
    expect(office(officeWeek(later)).stage).toBe(2);
  });
});

describe("a promise to Hester Tarn", () => {
  function promiseDue(week = 60): Mutable {
    const state = alreadyAsked(
      withOffice(classicGame(week)),
      "first-letter",
      "paragraph",
    );
    playerLab(state).flags["office:promises-possible"] = true;
    for (const model of Object.values(state.models)) {
      for (const key of Object.keys(model.trueCapability)) {
        (model.trueCapability as unknown as Record<string, number>)[key] = 15;
      }
    }
    return state;
  }

  it.each([
    [2_000, 3_000],
    [2_990, 3_500],
    [3_000, 3_500],
    [5_800, 6_000],
    [6_500, 6_000],
  ])("signs what the button says: %i now, %i promised", (current, promised) => {
    const state = promiseDue();
    setSafetyShare(state, current);
    const open = visit(state, "promise");
    const quote = quoteOfficePromise(open, "safety-share");
    expect(quote.safetyShareBasisPoints).toBe(promised);
    const option = view(open)
      .eventQueue.items.flatMap((item) => item.options)
      .find(({ optionId }) => optionId === "safety-share");
    expect(option?.notes).toEqual([quote.terms, quote.stakes]);
    expect(quote.terms).toContain(`${String(promised / 100)}%`);

    const signed = choose(open, "safety-share");
    expect(office(signed)).toMatchObject({
      promisesMade: 1,
      promise: {
        kind: "safety-share",
        safetyShareBasisPoints: promised,
        madeAt: signed.run.tick,
        dueAt: signed.run.tick + 52,
        weeksBelow: 0,
      },
    });
  });

  it("forgives the first four weeks and four more, then counts it broken", () => {
    const state = promiseDue();
    setSafetyShare(state, 2_000);
    let signed = choose(visit(state, "promise"), "safety-share");
    // Weeks 0 to 4 are not counted at all.
    for (let week = 0; week <= 4; week += 1) signed = officeWeek(signed);
    expect(office(signed).promise?.weeksBelow).toBe(0);
    for (let week = 1; week <= 4; week += 1) {
      signed = officeWeek(signed);
      expect(office(signed).promise?.weeksBelow).toBe(week);
    }
    expect(view(signed).politics.office.promise?.share).toMatchObject({
      currentPercent: 20,
      promisedPercent: 30,
      failing: true,
      weeksBelow: 4,
      weeksForgiven: 4,
    });
    const broken = officeWeek(signed);
    expect(office(broken)).toMatchObject({ promisesKept: 0, promisesBroken: 1 });
    expect(office(broken).promise).toBeUndefined();
    expect(governmentTrustFloor(broken, broken.run.playerLabId)).toBe(45);

    const visited = generateEvents(broken);
    expect(openOfficeEvents(visited)[0]).toMatchObject({
      definitionId: "base:event.office.promise-broken",
      tokens: { PROMISE: "to keep at least 30% of research compute on safety" },
    });
  });

  it("notices a promise kept, comes back early and trusts more for good", () => {
    const state = promiseDue();
    setSafetyShare(state, 2_000);
    let signed = choose(visit(state, "promise"), "safety-share");
    setSafetyShare(signed, 3_000);
    for (let week = 0; week < 52; week += 1) signed = officeWeek(signed);
    expect(office(signed).promise?.weeksBelow).toBe(0);
    const kept = officeWeek(signed);
    expect(office(kept)).toMatchObject({ promisesKept: 1, promisesBroken: 0 });
    expect(office(kept).nextVisitAt).toBeLessThanOrEqual(kept.run.tick);
    expect(governmentTrustFloor(kept, kept.run.playerLabId)).toBe(53);

    const visited = generateEvents(kept);
    expect(openOfficeEvents(visited)[0]?.definitionId).toBe(
      "base:event.office.promise-kept",
    );
    const answered = officeWeek(choose(visited, "owe-me"));
    expect(playerLab(answered).flags["office:favour"]).toBe(true);
    expect(playerLab(answered).flags["office:just-kept"]).toBeUndefined();
  });

  it("counts only real evaluations finished before the launch", () => {
    const signed = (): Mutable => {
      const state = choose(visit(promiseDue(), "promise"), "evaluate-first");
      // Forget anything the fixture had already tested.
      for (const [id, evaluation] of Object.entries(state.evaluations)) {
        if (evaluation.method !== "baseline") {
          delete (state.evaluations as Record<string, unknown>)[id];
        }
      }
      return atWeek(state, 70);
    };

    const untested = signed();
    addEvaluation(untested, "baseline", 65);
    expect(untestedLaunchWarning(untested, playerModelId(untested))).toContain(
      "breaks your promise",
    );
    addLaunch(untested, 69);
    expect(promiseFate(untested)).toEqual({ kept: 0, broken: 1, running: false });

    const tested = signed();
    addEvaluation(tested, "standard", 69);
    addLaunch(tested, 69);
    expect(untestedLaunchWarning(tested, playerModelId(tested))).toBeUndefined();
    expect(promiseFate(tested)).toEqual({ kept: 0, broken: 0, running: true });
    atWeek(tested, 60 + 78);
    expect(promiseFate(tested)).toEqual({ kept: 1, broken: 0, running: false });

    const already = signed();
    addLaunch(already, 60);
    expect(promiseFate(already)).toEqual({ kept: 0, broken: 0, running: true });

    const nothingLaunched = atWeek(signed(), 60 + 78);
    expect(promiseFate(nothingLaunched)).toEqual({ kept: 0, broken: 0, running: false });
  });

  it("asks three times at most, for something new each time", () => {
    let state = promiseDue();
    for (const model of Object.values(state.models)) {
      for (const key of Object.keys(model.trueCapability)) {
        (model.trueCapability as unknown as Record<string, number>)[key] = 50;
      }
    }
    alreadyAsked(state, "needs-a-hand", "rising-rivers");
    const offered: string[] = [];
    const folders: unknown[] = [];
    const letters: [string, string][] = [
      ["promise", "nothing-in-writing"],
      ["promise-again", "that-will-do"],
      ["promise-last", "your-turn"],
    ];
    for (const [eventId, refusal] of letters) {
      state = visit(state, eventId);
      const [open] = openOfficeEvents(state);
      folders.push(open?.tokens["FOLDER"]);
      offered.push(...(open?.enabledOptionIds ?? []));
      state = choose(state, refusal);
      office(state).visits += 1;
      atWeek(state, state.run.tick + 130);
    }
    expect(new Set(offered).size).toBe(9);
    expect(new Set(folders).size).toBe(3);
    office(state).nextVisitAt = tick(state.run.tick);
    expect(openOfficeEvents(generateEvents(state))).toEqual([]);
  });

  /** A game in which the lab has just promised this, in week 60. */
  function promised(kind: OfficePromiseKind, accessCeiling?: 0 | 1 | 2): Mutable {
    const state = promiseDue();
    const { weeks } = quoteOfficePromise(state, kind);
    playerLab(state).flags["office:promise"] = kind;
    office(state).promise = {
      kind,
      ...(accessCeiling === undefined ? {} : { accessCeiling }),
      madeAt: tick(60),
      dueAt: tick(60 + weeks),
      weeksBelow: 0,
    };
    return atWeek(state, 70);
  }

  it("doesn't forget the last promise when it made a new one", () => {
    const state = promised("open-papers");
    expect(view(state).politics.office.note).toContain("stopped bringing the red pen");
    office(state).promisesBroken = 1;
    expect(view(state).politics.office.note).toBe(
      "So far, so good. I still bring the red pen, because of last time.",
    );
  });

  const RUNNING = { kept: 0, broken: 0, running: true };
  const KEPT = { kept: 1, broken: 0, running: false };
  const BROKEN = { kept: 0, broken: 1, running: false };

  it("counts a discovery kept secret after the promise, not before", () => {
    const state = promised("open-papers");
    const keep = (paper: string, week: number, policy: string): void => {
      const { paperRace } = state.world;
      (paperRace.discoveries as Record<string, unknown>)[paper] = {
        paperId: paper,
        discovererLabId: state.run.playerLabId,
        discoveredAt: tick(week),
        publicationPolicy: policy,
        policyChosenAt: tick(week),
      };
    };
    keep("base:paper.old-secret", 59, "keep-secret");
    keep("base:paper.shared", 65, "publish-openly");
    expect(promiseFate(state)).toEqual(RUNNING);
    expect(promiseFate(atWeek(structuredClone(state), 112))).toEqual(KEPT);
    expect(officePromiseWarnings(state).secret).toContain("breaks your promise");
    keep("base:paper.new-secret", 66, "keep-secret");
    expect(promiseFate(state)).toEqual(BROKEN);
  });

  it("allows one launch, and warns before the second", () => {
    const state = promised("single-launch");
    expect(officePromiseWarnings(state)).toEqual({});
    addLaunch(state, 59);
    addLaunch(state, 65);
    expect(promiseFate(state)).toEqual(RUNNING);
    expect(officePromiseWarnings(state).launch).toContain("breaks your promise");
    expect(promiseFate(atWeek(structuredClone(state), 112))).toEqual(KEPT);
    addLaunch(state, 68);
    expect(promiseFate(state)).toEqual(BROKEN);
  });

  it("freezes access at the most any model has on the day", () => {
    const today = promiseDue();
    const model = today.models[playerModelId(today)];
    if (model === undefined) throw new Error("player model missing");
    model.accessLevel = 1;
    expect(quoteOfficePromise(today, "access-freeze").accessCeiling).toBe(1);
    // A standing order is part of today's access: the next model is not a breach.
    playerLab(today).autonomy.standingAccessLevel = 2;
    expect(quoteOfficePromise(today, "access-freeze").accessCeiling).toBe(2);

    const state = promised("access-freeze", 1);
    const current = state.models[playerModelId(state)];
    if (current === undefined) throw new Error("player model missing");
    current.accessLevel = 1;
    expect(promiseFate(state)).toEqual(RUNNING);
    expect(officePromiseWarnings(state).access).toMatchObject({ level: 1 });
    expect(promiseFate(atWeek(structuredClone(state), 112))).toEqual(KEPT);
    current.accessLevel = 2;
    expect(promiseFate(state)).toEqual(BROKEN);
  });

  it("lets a run that has started finish, and counts a new one", () => {
    const state = promised("no-new-training");
    const train = (quotedAt: number, status: string): void => {
      (state.projects as unknown as Record<string, unknown>)[
        `project:test-run:${String(quotedAt)}`
      ] = {
        id: `project:test-run:${String(quotedAt)}`,
        ownerLabId: state.run.playerLabId,
        status,
        payload: { kind: "training", quotedAt: tick(quotedAt) },
      };
    };
    train(60, "active");
    train(63, "cancelled");
    expect(promiseFate(state)).toEqual(RUNNING);
    expect(officePromiseWarnings(state).training).toContain("breaks your promise");
    expect(promiseFate(atWeek(structuredClone(state), 86))).toEqual(KEPT);
    train(69, "queued");
    expect(promiseFate(state)).toEqual(BROKEN);
  });

  it("is let go when the Deployment Crisis starts", () => {
    const state = promiseDue();
    setSafetyShare(state, 4_000);
    const signed = choose(visit(state, "promise"), "safety-share");
    signed.endgame.stage = "confirmation";
    expect(promiseFate(signed)).toEqual({ kept: 0, broken: 0, running: false });
  });

  it("cannot be signed once the Deployment Crisis has started", () => {
    const state = visit(promiseDue(), "promise");
    const asked = openOfficeEvents(state)[0];
    expect(optionBlockers(state, "safety-share", asked)).toEqual([]);
    state.endgame.stage = "confirmation";
    for (const optionId of ["safety-share", "evaluate-first"]) {
      expect(optionBlockers(state, optionId, asked)).toHaveLength(1);
    }
    expect(optionBlockers(state, "nothing-in-writing", asked)).toEqual([]);
  });
});

describe("her letters", () => {
  const letters = Object.values(content.events.definitions).filter(({ id }) =>
    id.startsWith("base:event.office."),
  );

  it("come once a game, and never say the same thing twice", () => {
    expect(letters.filter(({ unique }) => !unique).map(({ id }) => id)).toEqual([]);
    const words = letters.flatMap((letterDefinition) => [
      letterDefinition.titleKey,
      letterDefinition.bodyKey,
      ...letterDefinition.options.flatMap(({ labelKey, previewKey }) => [
        labelKey,
        previewKey,
      ]),
    ]);
    const said = words.map((key) => content.copy.messages[key]);
    expect(said.filter((text, index) => said.indexOf(text) !== index)).toEqual([]);
  });

  it("can always do what they say happens if nobody answers", () => {
    for (const { id, defaultOptionId, options } of letters) {
      const fallback = options.find((option) => option.id === defaultOptionId);
      expect(fallback?.requirements, id).toEqual({ type: "always" });
      expect(fallback?.knownCosts, id).toEqual([]);
    }
  });

  it("offer every kind of promise, and each one once", () => {
    const kinds = letters.flatMap(({ options }) =>
      options.flatMap(({ immediateEffects }) =>
        immediateEffects.flatMap((effect) =>
          effect.kind === "set-flag" && effect.flag === "office:promise"
            ? [effect.value]
            : [],
        ),
      ),
    );
    expect(kinds.toSorted()).toEqual([
      "access-freeze",
      "evaluate-first",
      "no-new-training",
      "open-papers",
      "safety-share",
      "single-launch",
    ]);
  });
});

describe("questions and favours", () => {
  it("adds pressure for exactly as long as a question stays open", () => {
    const calm = withOffice(classicGame(), 0);
    playerLab(calm).politics.governmentAttention = rating(60);
    const pressure = (state: Mutable): number =>
      calculateInterventionPressure(state, state.run.playerLabId).final;
    const before = pressure(calm);

    let state = choose(visit(calm, "first-letter"), "small-company");
    expect(playerLab(state).flags["office:question"]).toBe("first-letter");
    expect(pressure(state) - before).toBeCloseTo(OPEN_QUESTION_PRESSURE, 5);
    expect(view(state).politics.pressureTerms).toContainEqual({
      label: "Open question",
      amount: OPEN_QUESTION_PRESSURE,
    });
    expect(officeEndgameStanding(state)).toBe(-4);

    // It comes back after half a year, and again a year after an extension.
    const asksAt = state.run.tick + 26;
    expect(office(state).questionAsksAt).toBe(asksAt);
    state = officeWeek(atWeek(state, asksAt));
    expect(playerLab(state).flags["office:question-due"]).toBe(true);
    state = generateEvents(state);
    expect(openOfficeEvents(state)[0]).toMatchObject({
      definitionId: "base:event.office.old-question",
      tokens: { ABOUT: "what a small software company needs all those GPUs for" },
    });

    const putOff = choose(state, "extension");
    expect(playerLab(putOff).flags).not.toHaveProperty("office:question-due");
    expect(office(putOff).questionAsksAt).toBe(putOff.run.tick + 52);
    expect(playerLab(putOff).flags["office:question"]).toBe("first-letter");

    // Each extension brings a new letter about the same question, never the old words.
    let later = putOff;
    const waitAndOpen = (letterId: string): void => {
      later = generateEvents(officeWeek(atWeek(later, later.run.tick + 52)));
      expect(openOfficeEvents(later)[0]).toMatchObject({
        definitionId: `base:event.office.old-question-${letterId}`,
        tokens: { ABOUT: "what a small software company needs all those GPUs for" },
      });
    };
    for (const letterId of ["again", "cake"]) {
      waitAndOpen(letterId);
      later = choose(later, "extension");
    }
    // The fourth letter is the last, so it cannot be put off.
    waitAndOpen("last");
    expect(openOfficeEvents(later)[0]?.enabledOptionIds).not.toContain("extension");
    const settled = choose(later, "let-it-retire");
    expect(Object.keys(playerLab(settled).flags).join()).not.toContain("office:question");

    // A question dodged after that is closed for the lab, for a little trust.
    playerLab(settled).flags["office:question"] = "reporting";
    let dodged = officeWeek(settled);
    const trust = playerLab(dodged).politics.governmentTrust;
    dodged = officeWeek(atWeek(dodged, dodged.run.tick + 26));
    expect(playerLab(dodged).flags).not.toHaveProperty("office:question");
    expect(playerLab(dodged).flags).not.toHaveProperty("office:question-due");
    expect(playerLab(dodged).politics.governmentTrust).toBe(trust - 5);
    expect(dodged.decisionLog.at(-1)?.summary).toContain("'no answer'");

    const answered = choose(state, "consultants");
    expect(playerLab(answered).flags).not.toHaveProperty("office:question");
    expect(playerLab(answered).flags).not.toHaveProperty("office:question-due");
    expect(office(answered).questionAsksAt).toBeUndefined();
    expect(pressure(answered)).toBeCloseTo(before, 5);
  });

  it("never sends two letters in a row", () => {
    let state = choose(
      visit(withOffice(classicGame(), 0), "first-letter"),
      "small-company",
    );
    state = officeWeek(state);
    // Her question comes back early. Answering it does not bring the next letter with it.
    const asksAt = office(state).questionAsksAt ?? 0;
    office(state).nextVisitAt = tick(asksAt + 40);
    state = generateEvents(officeWeek(atWeek(state, asksAt)));
    expect(openOfficeEvents(state)[0]?.definitionId).toBe(
      "base:event.office.old-question",
    );
    const asked = state.run.tick;
    const unanswered = officeWeek(state);
    expect(office(unanswered).nextVisitAt).toBeGreaterThanOrEqual(
      asked + OFFICE_VISIT_GAP.minimum,
    );
    // News still brings her back early, but not in the same month.
    const answered = choose(unanswered, "answer");
    playerLab(answered).flags["office:just-kept"] = "to do as it said";
    expect(office(officeWeek(answered)).nextVisitAt).toBe(
      asked + OFFICE_LETTERS_APART_WEEKS,
    );
  });

  it("lets no lab dodge twice, and never dodges by default", () => {
    const dodges = Object.values(content.events.definitions).flatMap((definition) =>
      definition.options
        .filter((option) =>
          option.immediateEffects.some(
            (effect) =>
              effect.kind === "set-flag" &&
              effect.flag === "office:question" &&
              effect.value !== false,
          ),
        )
        .map((option) => ({ definition, option })),
    );
    expect(dodges).toHaveLength(6);
    for (const { definition, option } of dodges) {
      expect(option.requirements, option.id).toEqual({
        type: "not",
        item: { type: "has-flag", flag: "office:question" },
      });
      expect(definition.defaultOptionId, definition.id).not.toBe(option.id);
    }
  });

  it("opens every favour option with a favour, and spends it", () => {
    const spends = Object.values(content.events.definitions).flatMap((definition) =>
      definition.options.filter((option) =>
        option.immediateEffects.some(
          (effect) =>
            effect.kind === "set-flag" &&
            effect.flag === "office:favour" &&
            effect.value === false,
        ),
      ),
    );
    // Five letters, the runway crisis, and two ways to spend it on each of her lists.
    expect(spends).toHaveLength(14);

    const state = alreadyAsked(
      withOffice(classicGame()),
      "first-letter",
      "paragraph",
      "needs-a-hand",
    );
    playerLab(state).flags["office:favour"] = true;
    expect(officeEndgameStanding(state)).toBe(4);
    const open = visit(state, "favour-list");
    const kept = choose(open, "keep-it");
    expect(playerLab(kept).flags["office:favour"]).toBe(true);
    const spent = choose(open, "visas");
    expect(playerLab(spent).flags).not.toHaveProperty("office:favour");
    expect(officeEndgameStanding(spent)).toBe(0);
  });

  it("spends one favour once, whatever else was waiting", () => {
    const state = withOffice(classicGame());
    playerLab(state).flags["office:favour"] = true;
    alreadyAsked(state, "first-letter", "paragraph");
    const waiting = visit(state, "favour-list");
    const list = openOfficeEvents(waiting)[0];
    for (const optionId of ["customs", "visas"]) {
      expect(optionBlockers(waiting, optionId, list)).toEqual([]);
    }
    // The favour goes on something else while her list sits unanswered.
    delete playerLab(waiting).flags["office:favour"];
    for (const optionId of ["customs", "visas"]) {
      expect(optionBlockers(waiting, optionId, list)).toEqual([
        "event.office.disabled.nofavour",
      ]);
    }
    expect(optionBlockers(waiting, "keep-it", list)).toEqual([]);
  });

  it("judges a letter's options by today's favour and question", () => {
    const state = withOffice(classicGame());
    playerLab(state).flags["office:question"] = "reporting";
    const waiting = letter(state, "reporting-request");
    expect(optionBlockers(waiting, "ask-hester")).toHaveLength(1);
    expect(optionBlockers(waiting, "stall")).toHaveLength(1);

    delete playerLab(waiting).flags["office:question"];
    playerLab(waiting).flags["office:favour"] = true;
    expect(optionBlockers(waiting, "ask-hester")).toEqual([]);
    expect(optionBlockers(waiting, "stall")).toEqual([]);
  });

  it("keeps an option closed when an older save never drew its outcome", () => {
    const waiting = letter(withOffice(classicGame()), "licensing-action");
    expect(optionBlockers(waiting, "negotiate")).toEqual([]);
    const instance = openLetter(waiting);
    const stored = waiting.eventInstances[instance.id];
    if (stored === undefined) throw new Error("letter missing");
    stored.randomRoot.outcomes = [];
    expect(optionBlockers(waiting, "negotiate")).toEqual([
      "Option was unavailable when opened",
    ]);
  });

  it("settles a hearing the lab could not afford to answer, and keeps visiting", () => {
    let state = letter(withOffice(classicGame()), "licensing-action");
    playerLab(state).finance.cash = cashMillions(3);
    const expiresAt = openLetter(state).expiresAt;
    if (expiresAt === undefined) throw new Error("a hearing should lapse");
    state = generateEvents(atWeek(state, expiresAt));
    const tx = createTransaction(state);
    synchroniseGovernmentEventResponses(tx);
    state = structuredClone(tx.commit({ description: "settle" }).state) as Mutable;
    expect(playerLab(state).politics.interventions[0]).toMatchObject({
      status: "failed",
      response: "failed",
    });
    office(state).nextVisitAt = tick(state.run.tick);
    expect(openOfficeEvents(generateEvents(state))).toHaveLength(1);
  });

  it("names the office in a letter an older save left open", () => {
    const state = letter(withOffice(classicGame()), "reporting-request");
    const instance = openLetter(state);
    const stored = state.eventInstances[instance.id];
    if (stored === undefined) throw new Error("letter missing");
    delete stored.tokens["OFFICE"];
    const shown = view(state).eventQueue.items.find(
      (item) => item.instanceId === instance.id,
    );
    expect(shown?.tokens["OFFICE"]).toBe("Large Models Desk");
  });

  it("sets a return date for a question dodged before she had a desk", () => {
    const state = withOffice(classicGame());
    playerLab(state).flags["office:question"] = "reporting";
    const next = officeWeek(state);
    expect(office(next).questionAsksAt).toBe(
      state.run.tick + QUESTION_RETURNS_AFTER_WEEKS,
    );
  });

  it("never leaves an office flag switched to false", () => {
    for (const definition of Object.values(content.events.definitions)) {
      if (!definition.id.startsWith("base:event.office.")) continue;
      for (const option of definition.options) {
        const state = withOffice(classicGame());
        Object.assign(playerLab(state).flags, {
          "office:favour": true,
          "office:question": "reporting",
          "office:question-due": true,
        });
        const written = option.immediateEffects.filter(
          (effect) => effect.kind === "set-flag" && effect.value === false,
        );
        if (written.length === 0) continue;
        const instanceId = "event:test" as EventInstanceState["id"];
        state.eventInstances[instanceId] = {
          id: instanceId,
          definitionId: definition.id,
          definitionVersion: definition.version,
          createdAt: tick(state.run.tick),
          status: "unresolved",
          source: "mandatory",
          triggerKey: "office-visit:1",
          priority: 1,
          tokens: {},
          evidenceSnapshot: [],
          enabledOptionIds: [option.id],
          randomRoot: { version: 1, semanticRoot: "test", outcomes: [] },
        } as unknown as Mutable["eventInstances"][typeof instanceId];
        const flags = playerLab(choose(state, option.id)).flags;
        for (const [flag, value] of Object.entries(flags)) {
          if (flag.startsWith("office:"))
            expect(value, `${option.id} ${flag}`).not.toBe(false);
        }
      }
    }
  });
});

describe("the forecast on the government panel", () => {
  function pressured(attention: number, trust: number, capture = 0): Mutable {
    const state = withOffice(classicGame(65));
    const { politics } = playerLab(state);
    politics.governmentAttention = rating(attention);
    politics.governmentTrust = rating(trust);
    politics.captureConcern = rating(capture);
    politics.strategicDependence = rating(0);
    return state;
  }

  it("says what the quarter then does", () => {
    const outcomes = new Set<string>();
    for (const attention of [0, 40, 60, 80, 100]) {
      for (const trust of [0, 30, 60, 90]) {
        for (const capture of [0, 50, 100]) {
          const state = pressured(attention, trust, capture);
          const { outcome, quietWeeks } = view(state).politics.nextReading;
          expect(quietWeeks).toBeUndefined();
          const tx = createTransaction(state);
          updateGovernmentQuarter(tx);
          const opened =
            tx.read().labs[state.run.playerLabId]?.politics.interventions[0]?.kind ??
            "nothing";
          expect(outcome).toBe(opened);
          outcomes.add(outcome);
        }
      }
    }
    expect(outcomes.size).toBeGreaterThanOrEqual(4);
  });

  it("says how long the last letter keeps her quiet", () => {
    const state = pressured(80, 40);
    playerLab(state).politics.interventions.push({
      id: "government-action:recent",
      kind: "reporting-request",
      trigger: "quarterly-pressure",
      createdAt: tick(52),
      quarterIndex: 4,
      pressureAtTrigger: rating(40),
      status: "resolved",
      response: "negotiated",
      resolvedAt: tick(54),
    });
    const { nextReading } = view(state).politics;
    expect(nextReading).toEqual({ running: true, outcome: "nothing", quietWeeks: 39 });

    // The reading at the end of the quiet acts, and the one before it does not.
    const readAt = (week: number): number => {
      const tx = createTransaction(atWeek(structuredClone(state), week));
      updateGovernmentQuarter(tx);
      return tx.read().labs[state.run.playerLabId]?.politics.interventions.length ?? 0;
    };
    expect(readAt(65 + 39 - 13 - 1)).toBe(1);
    expect(readAt(65 + 39 - 1)).toBe(2);
  });

  it("stops discounting the lab a year after a failed answer", () => {
    const valuation = (week: number): number => {
      const state = atWeek(classicGame(), week);
      playerLab(state).politics.interventions.push({
        id: "government-action:failed",
        kind: "reporting-request",
        trigger: "quarterly-pressure",
        createdAt: tick(60),
        quarterIndex: 4,
        pressureAtTrigger: rating(40),
        status: "failed",
        response: "failed",
        resolvedAt: tick(62),
      });
      const withFailure = calculateValuationTarget(state, content, state.run.playerLabId);
      playerLab(state).politics.interventions = [];
      const without = calculateValuationTarget(state, content, state.run.playerLabId);
      return withFailure.targetMillions / without.targetMillions;
    };
    expect(valuation(62 + 51)).toBeLessThan(1);
    expect(valuation(62 + 52)).toBe(1);
  });
});

describe("a save from before the office existed", () => {
  it("loads, and she arrives within weeks", () => {
    const state = classicGame(300);
    expect(playerLab(state).politics).not.toHaveProperty("office");
    expect(() => gameStateSchema.parse(state)).not.toThrow();
    // Until that first week is played, the panel already says she has a desk.
    expect(view(state).politics.office.open).toBe(true);
    expect(view(state).politics.office.note).not.toContain("no desk");
    let next = state as GameState;
    for (let week = 0; week < 4; week += 1) next = advanceOneTick(next, content).state;
    const saved = JSON.parse(JSON.stringify(next)) as unknown;
    expect(() => gameStateSchema.parse(saved)).not.toThrow();
    expect(openOfficeEvents(next as Mutable)).toHaveLength(1);
  });
});
