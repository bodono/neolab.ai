import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { applyCommand } from "../../commands/apply.ts";
import { validateCommand } from "../../commands/validate.ts";
import type { GameCommand } from "../../commands/types.ts";
import { agiComponentFlag } from "../../endgame/candidate-programme.ts";
import { roadToAgiComponent } from "../../endgame/candidate-road.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { collectInvariantViolations } from "../../engine/invariants.ts";
import type {
  CommandId,
  FacilityId,
  LabId,
  ModelId,
  ProjectId,
} from "../../model/ids.ts";
import type { GameState, LabState, ProjectState } from "../../model/state.ts";
import { cashMillions, gpuCount, rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { putOrderedWarningsFirst } from "../../evaluations/warning-order.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { calculateProjectCapacity } from "../capacity.ts";
import {
  forecastQueue,
  planQueuedProjectStarts,
  queuedProjectsInOrder,
} from "../project-framework.ts";
import { quoteProjectCancellation } from "../project-control.ts";
import { queueAdvice } from "../queue-advice.ts";
import { quoteRoundTheClock } from "../round-the-clock.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

type Mutable = DeepMutable<GameState>;

function newState(cash = 100_000): Mutable {
  const draft = structuredClone(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.thomas-hassabi"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      content,
    ),
  ) as Mutable;
  playerLab(draft).finance.cash = cashMillions(cash);
  return draft;
}

function playerLab<S extends GameState | Mutable>(
  state: S,
): S extends Mutable ? DeepMutable<LabState> : LabState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("player lab missing");
  return lab as never;
}

/** Puts a project straight into the queue, so each test controls its slots exactly. */
function addProject(
  state: Mutable,
  name: string,
  slots: number,
  status: ProjectState["status"] = "queued",
  facility = "base:facility.power-and-cooling-1",
  weeks = 20,
): ProjectId {
  const id = `run:project:${name}` as ProjectId;
  state.projects[id] = {
    id,
    ownerLabId: state.run.playerLabId,
    definitionId: contentId(facility),
    kind: "construction",
    status,
    createdAt: tick(0),
    ...(status === "active" ? { startedAt: tick(0) } : {}),
    expectedDurationWeeks: weeks,
    progress: 0,
    reservations: { majorProjectSlots: slots },
    assignedResearcherIds: [],
    completionOrder: playerLab(state).projects.projectIds.length,
    payload: {
      kind: "construction",
      facilityDefinitionId: contentId(facility),
      upfrontCostMillions: cashMillions(12),
    },
  };
  playerLab(state).projects.projectIds.push(id);
  return id;
}

type Unsent<C> = C extends GameCommand ? Omit<C, "meta" | "labId"> : never;

function order(state: Readonly<GameState>, command: Unsent<GameCommand>): GameCommand {
  return {
    ...command,
    labId: state.run.playerLabId,
    meta: {
      commandId: `command:${command.kind}:${String(state.run.tick)}` as CommandId,
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
  } as unknown as GameCommand;
}

function run(
  state: Readonly<GameState>,
  command: Unsent<GameCommand>,
): Readonly<GameState> {
  const next = applyCommand(state, content, order(state, command)).state;
  expect(collectInvariantViolations(next)).toEqual([]);
  return next;
}

function waits(state: Readonly<GameState>): Record<string, string> {
  return Object.fromEntries(
    planQueuedProjectStarts(state, content, state.run.playerLabId).map((start) => [
      start.project.id.replace("run:project:", ""),
      start.wait ?? "starts",
    ]),
  );
}

describe("the project queue", () => {
  it("does not let one-slot work hold up a two-slot building", () => {
    const state = newState();
    addProject(state, "running", 1, "active");
    addProject(state, "fusion", 2);
    addProject(state, "audit", 1, "queued", undefined, 21);
    expect(waits(state)).toEqual({ fusion: "project-slot", audit: "earlier-project" });

    // The free slot goes to the building once the other one opens.
    const running = state.projects["run:project:running" as ProjectId];
    if (running === undefined) throw new Error("running project missing");
    running.status = "completed";
    running.progress = 1;
    expect(waits(state)).toEqual({ fusion: "starts", audit: "project-slot" });
  });

  it("lends the waiting slot to work that ends before the building could start", () => {
    let state: Readonly<GameState> = newState();
    const mutable = state as Mutable;
    const running = addProject(mutable, "running", 1, "active");
    const fusion = addProject(mutable, "fusion", 2);
    addProject(mutable, "long", 1, "queued", undefined, 21);
    const short = addProject(mutable, "short", 1, "queued", undefined, 20);
    addProject(mutable, "late", 1, "queued", undefined, 4);
    // One slot is spare for the 20 weeks that the running work has left.
    expect(waits(state)).toEqual({
      fusion: "project-slot",
      long: "earlier-project",
      short: "starts",
      late: "earlier-project",
    });
    const forecast = forecastQueue(state, content, state.run.playerLabId);
    expect(forecast.startsInWeeks.get(short)).toBe(0);
    expect(forecast.startsInWeeks.get(fusion)).toBe(20);

    let began: number | undefined;
    for (let week = 1; week <= 22 && began === undefined; week += 1) {
      state = advanceOneTick(state, content).state;
      if (state.projects[fusion]?.status === "active") began = week;
    }
    expect(began).toBe(20);
    expect(state.projects[running]?.status).toBe("completed");
    expect(state.projects[short]?.status).toBe("completed");
  });

  it("says how long a slot is spare, and for nothing once it is lent", () => {
    const state = newState();
    const labId = state.run.playerLabId;
    addProject(state, "running", 1, "active");
    addProject(state, "fusion", 2);
    expect(forecastQueue(state, content, labId).spareSlots).toEqual([
      { startsInWeeks: 0, forWeeks: 20 },
    ]);
    addProject(state, "short", 1, "queued", undefined, 6);
    expect(forecastQueue(state, content, labId).spareSlots).toEqual([
      { startsInWeeks: 6, forWeeks: 14 },
    ]);
  });

  it("lends nothing when nobody knows how long the wait is", () => {
    const state = newState();
    addProject(state, "running", 1, "paused");
    addProject(state, "fusion", 2);
    addProject(state, "short", 1, "queued", undefined, 1);
    expect(waits(state)).toEqual({ fusion: "project-slot", short: "earlier-project" });
  });

  it("holds no slot for work the lab is too small to start at all", () => {
    const state = newState();
    addProject(state, "enormous", 3);
    addProject(state, "audit", 1);
    expect(waits(state)).toEqual({ enormous: "project-slot", audit: "starts" });
  });

  it("starts work the player moves ahead of a building that is still waiting", () => {
    const state = newState();
    addProject(state, "running", 1, "active");
    const fusion = addProject(state, "fusion", 2);
    const audit = addProject(state, "audit", 1);
    const moved = run(state, {
      kind: "move-queued-project",
      projectId: audit,
      direction: "earlier",
    });
    expect(moved.projects[audit]?.status).toBe("active");
    expect(moved.projects[fusion]?.status).toBe("queued");
  });

  it("moves work to the front in one press and keeps the rest in order", () => {
    const state = newState();
    addProject(state, "running", 2, "active");
    const ids = ["one", "two", "three", "four"].map((name) => addProject(state, name, 1));
    const third = ids[2];
    if (third === undefined) throw new Error("project missing");
    const moved = run(state, {
      kind: "move-queued-project",
      projectId: third,
      direction: "first",
    });
    expect(Object.keys(waits(moved))).toEqual(["three", "one", "two", "four"]);
    expect(
      validateCommand(
        moved,
        content,
        order(moved, {
          kind: "move-queued-project",
          projectId: third,
          direction: "first",
        }),
      ).ok,
    ).toBe(false);
  });

  it("says when each waiting project will start, and then it does", () => {
    const state = newState();
    const labId = state.run.playerLabId;
    const names = ["fusion", "audit", "launch", "commons"];
    // Eleven and seventeen of twenty weeks are left on the work under way.
    for (const [name, progress] of [
      ["running-a", 9 / 20],
      ["running-b", 3 / 20],
    ] as const) {
      const project = state.projects[addProject(state, name, 1, "active")];
      if (project === undefined) throw new Error("project missing");
      project.progress = progress;
    }
    const ids = names.map((name, index) => addProject(state, name, index === 0 ? 2 : 1));
    const forecast = forecastQueue(state, content, labId);
    const expected = ids.map((id) => forecast.startsInWeeks.get(id));
    expect(expected).toEqual([17, 37, 37, 57]);
    expect(forecast.newWorkStartsInWeeks).toEqual({ 1: 57, 2: 77 });

    let current: Readonly<GameState> = state;
    const began = new Map<ProjectId, number>();
    for (let week = 1; week <= 60; week += 1) {
      current = advanceOneTick(current, content).state;
      for (const id of ids) {
        if (current.projects[id]?.status !== "queued" && !began.has(id)) {
          began.set(id, week);
        }
      }
    }
    expect(ids.map((id) => began.get(id))).toEqual(expected);
  });

  it("offers a new order the front of the queue, and says who would wait for it", () => {
    const state = newState();
    const labId = state.run.playerLabId;
    addProject(state, "running", 1, "active", undefined, 6);
    addProject(state, "also-running", 1, "active", undefined, 40);
    addProject(state, "first", 1, "queued", undefined, 30);
    // Buildings are planned on a page of their own.
    expect(queueAdvice(state, content, labId)).toBeUndefined();
    const launch = addProject(state, "launch", 1, "queued", undefined, 4);
    const project = state.projects[launch];
    if (project === undefined) throw new Error("The launch is missing");
    project.kind = "productisation";
    project.payload = {
      kind: "productisation",
      mode: "rush",
      cashCostMillions: cashMillions(1),
    } as never;
    expect(queueAdvice(state, content, labId)).toMatchObject({
      projectId: launch,
      startsInWeeks: 36,
      firstStartsInWeeks: 6,
      delayed: { weeks: 4 },
    });

    // Nothing to ask once it is first, soon, or old news.
    const ids = playerLab(state).projects.projectIds;
    playerLab(state).projects.projectIds = [launch, ...ids.filter((id) => id !== launch)];
    expect(queueAdvice(state, content, labId)).toBeUndefined();
    playerLab(state).projects.projectIds = ids;
    state.run.tick = tick(4);
    expect(queueAdvice(state, content, labId)).toBeUndefined();
  });

  it("sends the work of a standing order to the front, and says what that delays", () => {
    const queueWith = (createdAt: number, standingOrder?: "sent") => {
      const state = newState();
      addProject(state, "running", 1, "active", undefined, 6);
      addProject(state, "also-running", 1, "active", undefined, 40);
      addProject(state, "first", 1, "queued", undefined, 30);
      const look = addProject(state, "look", 1, "queued", undefined, 8);
      const project = state.projects[look];
      const modelId =
        playerLab(state).models.currentModelId ?? ("run:model:x" as ModelId);
      if (project === undefined) throw new Error("The investigation is missing");
      const anomalyId = "run:anomaly:look" as never;
      project.kind = "anomaly-investigation";
      project.createdAt = tick(createdAt);
      project.payload = { kind: "anomaly-investigation", anomalyId } as never;
      state.anomalies[anomalyId] = {
        id: anomalyId,
        modelId,
        status: "investigating",
        ...(standingOrder === undefined ? {} : { standingOrder }),
      } as never;
      state.run.tick = tick(5);
      const tx = createTransaction(state);
      putOrderedWarningsFirst(tx, content);
      const queue = queuedProjectsInOrder(tx.read(), state.run.playerLabId);
      return {
        first: queue[0]?.id,
        look,
        note: tx.read().decisionLog.at(-1)?.summary ?? "",
      };
    };
    const sent = queueWith(4, "sent");
    expect(sent.first).toBe(sent.look);
    expect(sent.note).toMatch(/goes to the front of the queue\. .+ starts 8 weeks later/);
    // What the player ordered by hand, or has moved since, stays where it is.
    const byHand = queueWith(4);
    expect(byHand.first).not.toBe(byHand.look);
    const older = queueWith(3, "sent");
    expect(older.first).not.toBe(older.look);
  });

  it("does not say that short work waits for a building it will overtake", () => {
    const state = newState();
    const labId = state.run.playerLabId;
    addProject(state, "running", 1, "active", undefined, 10);
    addProject(state, "also-running", 1, "active", undefined, 30);
    const building = addProject(state, "building", 2);
    const short = addProject(state, "short", 1, "queued", undefined, 4);
    const starts = forecastQueue(state, content, labId).startsInWeeks;
    expect(starts.get(short)).toBe(10);
    expect(starts.get(building)).toBe(30);
    const { projects } = projectGameView(state, content, {
      viewerLabId: labId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    }).facilities;
    expect(projects.find(({ projectId }) => projectId === short)?.progressLabel).toBe(
      "Queued · waiting for a free project slot; starts in about 10 weeks",
    );
  });

  it("does not guess when work waits for a paused project", () => {
    const state = newState();
    addProject(state, "running", 2, "paused");
    const waiting = addProject(state, "audit", 1);
    const forecast = forecastQueue(state, content, state.run.playerLabId);
    expect(forecast.startsInWeeks.has(waiting)).toBe(false);
    expect(forecast.newWorkStartsInWeeks).toEqual({});
  });

  it("refuses moves past either end and moves of work that has started", () => {
    const state = newState();
    const running = addProject(state, "running", 2, "active");
    const first = addProject(state, "first", 1);
    const last = addProject(state, "last", 1);
    const attempt = (projectId: ProjectId, direction: "earlier" | "later") =>
      validateCommand(
        state,
        content,
        order(state, { kind: "move-queued-project", projectId, direction }),
      ).ok;
    expect(attempt(first, "earlier")).toBe(false);
    expect(attempt(last, "later")).toBe(false);
    expect(attempt(running, "later")).toBe(false);
    expect(attempt(first, "later")).toBe(true);
  });
});

describe("calling work off", () => {
  it("returns the whole price of work that has not begun, and frees the queue", () => {
    const state = newState();
    addProject(state, "running", 1, "active");
    const fusion = addProject(state, "fusion", 2);
    const audit = addProject(state, "audit", 1);
    const cash = playerLab(state).finance.cash;
    const after = run(state, { kind: "cancel-project", projectId: fusion });
    expect(playerLab(after).finance.cash).toBe(cash + 12);
    expect(after.projects[fusion]?.status).toBe("cancelled");
    expect(after.projects[audit]?.status).toBe("active");
    expect(after.decisionLog.at(-1)?.summary).toBe(
      "Power and Cooling I called off before it began; $12M returned.",
    );
  });

  it("refunds nothing once a week of work has been done", () => {
    let state: Readonly<GameState> = newState();
    const building = addProject(state as Mutable, "building", 1);
    state = advanceOneTick(state, content).state;
    expect(state.projects[building]?.progress).toBeGreaterThan(0);
    expect(
      quoteProjectCancellation(state, state.run.playerLabId, building),
    ).toMatchObject({ mode: "stop", refundCashMillions: 0, blockers: [] });
    const cash = playerLab(state).finance.cash;
    const after = run(state, { kind: "cancel-project", projectId: building });
    expect(playerLab(after).finance.cash).toBe(cash);
    expect(after.projects[building]?.status).toBe("cancelled");
  });

  it("gives back a fundraising round's Aura and its place, but no Lifetime Aura", () => {
    const state = newState();
    playerLab(state).aura.spendable = 60;
    playerLab(state).aura.lifetime = Math.max(60, playerLab(state).aura.lifetime);
    const lifetime = playerLab(state).aura.lifetime;
    const started = run(state, {
      kind: "start-fundraising-campaign",
      campaign: "quiet-bridge",
    });
    const project = Object.values(started.projects).find(
      (candidate) => candidate.kind === "fundraising",
    );
    if (project === undefined) throw new Error("round missing");
    const after = run(started, { kind: "cancel-project", projectId: project.id });
    expect(playerLab(after).aura.spendable).toBe(60);
    expect(playerLab(after).aura.lifetime).toBe(lifetime);
    expect(
      validateCommand(
        after,
        content,
        order(after, { kind: "start-fundraising-campaign", campaign: "quiet-bridge" }),
      ).ok,
    ).toBe(true);
  });

  it("frees a stopped run's GPUs and keeps the successor saving of one never begun", () => {
    const state = newState();
    const labId = state.run.playerLabId;
    state.endgameHistory.verifiedCandidateRetirementCount = 1;
    state.endgameHistory.successorEfficiencyGrantConsumed = true;
    const training = addProject(state, "training", 1);
    const project = state.projects[training];
    if (project === undefined) throw new Error("training missing");
    project.kind = "training";
    project.definitionId = contentId("base:project.training");
    project.payload = {
      kind: "training",
      futureModelId: "run:model:future" as ModelId,
      posture: "normal",
      architectureId: content.training.baselineArchitectureId,
      scale: "product",
      recipeVersion: content.training.recipeVersion,
      quotedAt: tick(0),
      cashCostMillions: cashMillions(30),
      committedTeraflops: 10,
      reservedPhysicalGpus: gpuCount(1),
      reservationGenerationCounts: {},
      eraReferenceTeraflops: 10,
      weeksElapsed: 0,
      accumulatedTeraflopWeeks: 0,
      successorEfficiencyApplied: true,
      successorEfficiencyRate: 0.15,
      failureChecks: [],
      capabilityPenalty: 0,
    };
    playerLab(state).compute.reservations.push({
      projectId: training,
      gpus: gpuCount(1),
      generationCounts: {},
    });

    const calledOff = structuredClone(state);
    const kept = applyCommand(
      calledOff,
      content,
      order(calledOff, { kind: "cancel-project", projectId: training }),
    ).state;
    expect(kept.labs[labId]?.compute.reservations).toEqual([]);
    expect(kept.endgameHistory.successorEfficiencyGrantConsumed).toBe(false);
    expect(kept.labs[labId]?.flags["endgame:successor-efficiency-rate"]).toBe(0.15);

    project.status = "active";
    project.startedAt = tick(0);
    project.progress = 0.3;
    const stopped = applyCommand(
      state,
      content,
      order(state, { kind: "cancel-project", projectId: training }),
    ).state;
    expect(stopped.labs[labId]?.compute.reservations).toEqual([]);
    expect(stopped.endgameHistory.successorEfficiencyGrantConsumed).toBe(true);
  });

  it("never touches crisis or coalition work, or another lab's", () => {
    const state = newState();
    const crisis = addProject(state, "crisis", 1);
    const coalition = addProject(state, "coalition", 1);
    const project = (id: ProjectId) => {
      const found = state.projects[id];
      if (found === undefined) throw new Error("project missing");
      return found;
    };
    project(crisis).kind = "crisis";
    project(coalition).kind = "coalition";
    const own = addProject(state, "own", 1);
    const labId = state.run.playerLabId;
    expect(quoteProjectCancellation(state, labId, crisis).blockers).toHaveLength(1);
    expect(quoteProjectCancellation(state, labId, coalition).blockers).toHaveLength(1);
    expect(quoteProjectCancellation(state, labId, own).blockers).toEqual([]);
    const rival = Object.keys(state.labs).find((id) => id !== labId) as LabId;
    expect(quoteProjectCancellation(state, rival, own).blockers).toHaveLength(1);
  });
});

describe("building day and night", () => {
  /** One big building, twenty weeks long, that costs $4B. */
  function bigBuilding(): { readonly state: Mutable; readonly id: ProjectId } {
    const state = newState();
    playerLab(state).safety.practicalControlStrength = rating(12);
    const id = addProject(state, "sphere", 1, "active");
    const project = state.projects[id];
    if (project?.payload.kind !== "construction") throw new Error("building missing");
    project.payload.upfrontCostMillions = cashMillions(4_000);
    return { state, id };
  }
  function weeksUntilDone(from: Readonly<GameState>, id: ProjectId): number {
    let state = from;
    for (let week = 1; week <= 40; week += 1) {
      state = advanceOneTick(state, content).state;
      if (state.projects[id]?.status === "completed") return week;
    }
    throw new Error("never finished");
  }
  const quote = (state: Readonly<GameState>, id: ProjectId) =>
    quoteRoundTheClock(state, state.run.playerLabId, id);

  it("finishes in exactly the weeks it promised, for ten times the job", () => {
    const { state, id } = bigBuilding();
    const terms = quote(state, id);
    expect(terms).toMatchObject({
      costMillions: 40_000,
      weeksSaved: 5,
      weeksLeftAfter: 15,
      controlCost: 3,
      blockers: [],
    });
    const before = playerLab(state);
    const after = run(state, { kind: "build-round-the-clock", projectId: id });
    expect(playerLab(after).finance.cash).toBe(before.finance.cash - 40_000);
    expect(playerLab(after).safety.practicalControlStrength).toBe(9);
    expect(weeksUntilDone(state, id)).toBe(20);
    expect(weeksUntilDone(after, id)).toBe(15);
  });

  it("keeps the weeks already worked and charges only for the weeks it saves", () => {
    const { state, id } = bigBuilding();
    let later: Readonly<GameState> = state;
    for (let week = 0; week < 8; week += 1) later = advanceOneTick(later, content).state;
    expect(quote(later, id)).toMatchObject({
      costMillions: 24_000,
      weeksSaved: 3,
      weeksLeftAfter: 9,
    });
    const after = run(later, { kind: "build-round-the-clock", projectId: id });
    expect(weeksUntilDone(after, id)).toBe(9);
  });

  it("works once for each job, and never on small work", () => {
    const { state, id } = bigBuilding();
    const after = run(state, { kind: "build-round-the-clock", projectId: id });
    expect(quote(after, id)?.blockers).toEqual([
      "This is already being built day and night",
    ]);
    expect(
      validateCommand(
        after,
        content,
        order(after, { kind: "build-round-the-clock", projectId: id }),
      ).ok,
    ).toBe(false);
    const small = addProject(state, "commons", 1, "active");
    expect(quote(state, small)).toBeUndefined();
  });

  it("needs the money, and some checks left to skip", () => {
    const { state, id } = bigBuilding();
    playerLab(state).finance.cash = cashMillions(39_999);
    expect(quote(state, id)?.blockers).toEqual(["Not enough cash"]);
    playerLab(state).finance.cash = cashMillions(100_000);
    playerLab(state).safety.practicalControlStrength = rating(2);
    expect(quote(state, id)?.blockers).toEqual([
      expect.stringContaining("no careful habits of its own left to skip"),
    ]);
  });

  it("does not give the money back if the work is then called off", () => {
    const { state, id } = bigBuilding();
    const after = run(state, { kind: "build-round-the-clock", projectId: id });
    const terms = quoteProjectCancellation(after, after.run.playerLabId, id);
    expect(terms.refundCashMillions).toBe(4_000);
    expect(terms.notes).toContain(
      "The money for building day and night is not returned.",
    );
  });
});

describe("the road to an AGI", () => {
  function withBuildings(...facilities: readonly string[]): Mutable {
    const state = newState();
    playerLab(state).facilities.instances.push(
      ...facilities.map((facility, index) => ({
        id: `run:facility:road-${String(index)}` as FacilityId,
        definitionId: contentId(facility),
        completedAt: tick(0),
        majorProjectSlotBonus: 0,
        modifierIds: [],
      })),
    );
    return state;
  }
  const road = (state: Readonly<GameState>) =>
    roadToAgiComponent(state, content, state.run.playerLabId, "world-engine");

  it("names every missing building in order, and adds up the longest line", () => {
    const state = withBuildings(
      "base:facility.scientific-laboratory-1",
      "base:facility.power-and-cooling-2",
      "base:facility.data-centre-1",
    );
    const found = road(state);
    expect(found?.buildings.map((building) => building.displayName)).toEqual([
      "Fusion Reactor Array",
      "Extra-Large Hadron Collider",
      "Time Sphere",
    ]);
    expect(found?.buildings.map((building) => building.weeksLeft)).toEqual([52, 52, 52]);
    expect(found?.buildings.map((building) => building.needsHardware)).toEqual([
      "Rubin",
      "Markov",
      "Markov",
    ]);
    expect(found?.weeksAtLeast).toBe(52 * 3 + 26);
  });

  it("adds up what could be ordered today, one behind the other", () => {
    const state = withBuildings(
      "base:facility.scientific-laboratory-1",
      "base:facility.power-and-cooling-2",
      "base:facility.data-centre-1",
    );
    // All three need hardware that hasn't arrived.
    expect(road(state)?.orderNow).toBeUndefined();
    state.run.phase = "frontier";
    state.world.currentGpuGenerationId = contentId("base:gpu.rubin");
    expect(road(state)?.orderNow?.facilityIds).toEqual([
      "base:facility.fusion-reactor-array-1",
    ]);
    state.world.currentGpuGenerationId = contentId("base:gpu.markov");
    const cost = (id: string) => content.facilities[id]?.cashCostMillions ?? 0;
    const ids = road(state)?.buildings.map(({ facilityId }) => facilityId) ?? [];
    expect(ids).toHaveLength(3);
    expect(road(state)?.orderNow).toEqual({
      facilityIds: ids,
      cashCostMillions: ids.reduce((sum, id) => sum + cost(id), 0),
      slotsEach: 2,
      slotsInAll: calculateProjectCapacity(state, content, state.run.playerLabId)
        .majorProjectSlots,
    });
  });

  it("counts down as the first building goes up, and ends with the work", () => {
    const state = withBuildings(
      "base:facility.scientific-laboratory-1",
      "base:facility.power-and-cooling-2",
      "base:facility.data-centre-1",
    );
    const id = addProject(
      state,
      "fusion",
      2,
      "active",
      "base:facility.fusion-reactor-array-1",
    );
    const project = state.projects[id];
    if (project === undefined) throw new Error("fusion missing");
    project.expectedDurationWeeks = 52;
    project.progress = 0.5;
    expect(road(state)?.buildings[0]).toMatchObject({
      status: "building",
      weeksLeft: 26,
    });
    expect(road(state)?.weeksAtLeast).toBe(26 + 52 * 2 + 26);

    playerLab(state).flags[agiComponentFlag("world-engine")] = true;
    expect(road(state)).toBeUndefined();
  });
});
