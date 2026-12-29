import type { CompiledContent, ContentId } from "@neolab/content-schema";
import { advanceWeeklyProgress, weeksOfWorkLeft } from "./progress.ts";

import {
  completeFacilityConstruction,
  facilityConstructionMajorProjectSlots,
  missingPrerequisites,
} from "../facilities/facilities.ts";
import type { LabId, ProjectId } from "../model/ids.ts";
import type { GameState, ProjectKind, ProjectState } from "../model/state.ts";
import { cashMillions, type CashMillions, type Tick } from "../model/units.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { DeepMutable } from "../engine/draft.ts";
import { TRAINING_PROJECT_HANDLER } from "../training/training.ts";
import {
  ANOMALY_INVESTIGATION_PROJECT_HANDLER,
  EVALUATION_PROJECT_HANDLER,
} from "../evaluations/evaluations.ts";
import { PRODUCTISATION_PROJECT_HANDLER } from "../productisation/productisation.ts";
import { FUNDRAISING_PROJECT_HANDLER } from "../fundraising/fundraising.ts";
import { LOBBYING_PROJECT_HANDLER } from "../politics/politics.ts";
import { COALITION_PROJECT_HANDLER } from "../coalition/coalition.ts";
import { CRISIS_PROJECT_HANDLER } from "../endgame/crisis-stages.ts";
import { AGI_COMPONENT_PROJECT_HANDLER } from "../endgame/candidate-programme.ts";
import { calculateProjectCapacity } from "./capacity.ts";
import { CRISIS_SLOT_FLOOR, totalMajorProjectSlots } from "./slot-policy.ts";
import type { ProjectHandler } from "./project-handler.ts";

export { calculateProjectCapacity, type ProjectCapacityView } from "./capacity.ts";
export type { ProjectHandler } from "./project-handler.ts";

export function createProjectHandlerRegistry(
  handlers: readonly ProjectHandler[],
): ReadonlyMap<ProjectKind, ProjectHandler> {
  const registry = new Map<ProjectKind, ProjectHandler>();
  for (const handler of handlers) {
    if (registry.has(handler.kind)) {
      throw new Error(`Duplicate project handler for ${handler.kind}`);
    }
    registry.set(handler.kind, handler);
  }
  return registry;
}

const constructionHandler: ProjectHandler<"construction"> = {
  kind: "construction",
  canActivate(state, content, { ownerLabId, payload }): boolean {
    return (
      payload.kind !== "construction" ||
      missingPrerequisites(state, content, ownerLabId, payload.facilityDefinitionId)
        .length === 0
    );
  },
  advance(tx, _content, project): void {
    tx.update((draft) => {
      const mutable = draft.projects[project.id];
      if (mutable === undefined) throw new Error(`Unknown project ${project.id}`);
      mutable.progress = advanceWeeklyProgress(
        mutable.progress,
        mutable.expectedDurationWeeks,
      );
    });
  },
  complete(tx, content, project): void {
    completeFacilityConstruction(tx, content, project.ownerLabId, project.id);
  },
  cancel(tx, project): void {
    tx.update((draft) => {
      const mutable = draft.projects[project.id];
      if (mutable === undefined) throw new Error(`Unknown project ${project.id}`);
      mutable.status = "cancelled";
    });
  },
};

export const DEFAULT_PROJECT_HANDLERS = createProjectHandlerRegistry([
  constructionHandler,
  TRAINING_PROJECT_HANDLER,
  EVALUATION_PROJECT_HANDLER,
  ANOMALY_INVESTIGATION_PROJECT_HANDLER,
  PRODUCTISATION_PROJECT_HANDLER,
  FUNDRAISING_PROJECT_HANDLER,
  LOBBYING_PROJECT_HANDLER,
  COALITION_PROJECT_HANDLER,
  CRISIS_PROJECT_HANDLER,
  AGI_COMPONENT_PROJECT_HANDLER,
]);

function requireHandler(
  registry: ReadonlyMap<ProjectKind, ProjectHandler>,
  kind: ProjectKind,
): ProjectHandler {
  const handler = registry.get(kind);
  if (handler === undefined) throw new Error(`No project handler registered for ${kind}`);
  return handler;
}

function requireLab(state: Readonly<GameState>, labId: LabId) {
  const lab = state.labs[labId];
  if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
  return lab;
}

export function startConstructionProject(
  tx: SimulationTransaction,
  content: CompiledContent,
  labId: LabId,
  facilityDefinitionId: ContentId,
  upfrontCostMillions?: CashMillions,
): ProjectId {
  const definition = content.facilities[facilityDefinitionId];
  if (definition === undefined)
    throw new Error(`Unknown facility ${facilityDefinitionId}`);
  const completionOrder = tx.read().run.idCounters.project;
  const projectId = tx.allocateId("project", labId) as ProjectId;
  const createdAt = tx.read().run.tick;
  const project: ProjectState = {
    id: projectId,
    ownerLabId: labId,
    definitionId: facilityDefinitionId,
    kind: "construction",
    status: "queued",
    createdAt,
    expectedDurationWeeks: definition.durationWeeks,
    progress: 0,
    reservations: {
      majorProjectSlots: facilityConstructionMajorProjectSlots(definition),
    },
    assignedResearcherIds: [],
    completionOrder,
    payload: {
      kind: "construction",
      facilityDefinitionId,
      upfrontCostMillions:
        upfrontCostMillions ?? cashMillions(definition.cashCostMillions),
    },
  };
  tx.update((draft) => {
    const lab = draft.labs[labId];
    if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
    draft.projects[projectId] = structuredClone(project) as DeepMutable<ProjectState>;
    lab.projects.projectIds.push(projectId);
  });
  tx.emit({ kind: "project-queued", labId, projectId, projectKind: "construction" });
  return projectId;
}

function compareProjects(left: ProjectState, right: ProjectState): number {
  return left.createdAt !== right.createdAt
    ? left.createdAt - right.createdAt
    : left.completionOrder !== right.completionOrder
      ? left.completionOrder - right.completionOrder
      : left.id < right.id
        ? -1
        : 1;
}

/**
 * Why a queued project is not starting: undefined means it takes the next slot.
 * `project-slot` is the project at the front, short of free slots, and
 * `earlier-project` is one behind it that would otherwise overtake it.
 */
export type QueuedProjectWait = "project-slot" | "earlier-project" | "prerequisite";

export interface QueuedProjectStart {
  readonly project: ProjectState;
  readonly wait?: QueuedProjectWait;
  /** The blocked project at the front of the queue, when that is what holds this one. */
  readonly waitingForProjectId?: ProjectId;
  /** This one is at the front and keeps the free slots for itself. */
  readonly holdsFreeSlots?: true;
  /** Slots it is not using yet, for work that ends before it could start anyway. */
  readonly spareUntilItStarts?: SpareSlots;
}

/** A free slot that is promised to a bigger project, and for how long it is spare. */
export interface SpareSlots {
  readonly slots: number;
  readonly weeks: number;
}

/** Queued projects in the lab's own order, with crisis work ahead of the rest. */
export function queuedProjectsInOrder(
  state: Readonly<GameState>,
  labId: LabId,
): readonly ProjectState[] {
  const queued = requireLab(state, labId)
    .projects.projectIds.map((projectId) => state.projects[projectId])
    .filter(
      (project): project is ProjectState =>
        project !== undefined && project.status === "queued",
    );
  return [
    ...queued.filter((project) => project.kind === "crisis"),
    ...queued.filter((project) => project.kind !== "crisis"),
  ];
}

/**
 * The queue in the order it will be served, with what each project is waiting
 * for. Starting projects and describing the queue share this one rule.
 *
 * Ordinary work starts strictly in queue order. A two-slot building at the
 * front holds the first free slot until a second one opens; otherwise every
 * one-slot test queued after it would overtake it and it might never start.
 * Work that ends before that second slot opens costs the building nothing, so it
 * may use the first one meanwhile. For anything longer the player has to choose,
 * and can move it up.
 */
export function planQueuedProjectStarts(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): readonly QueuedProjectStart[] {
  const capacity = calculateProjectCapacity(state, content, labId);
  return serveQueue(
    queuedProjectsInOrder(state, labId),
    {
      free: capacity.availableMajorProjectSlots,
      largest: capacity.majorProjectSlots - capacity.recoveryMajorProjectSlots,
      crisis: capacity.occupiedCrisisSlots,
      opensIn: slotOpenings(content, runningProjects(state, labId)),
    },
    (project) =>
      requireHandler(DEFAULT_PROJECT_HANDLERS, project.kind).canActivate?.(
        state,
        content,
        project,
      ) !== false,
  );
}

interface QueueRoom {
  readonly free: number;
  /** The most slots any one ordinary project could ever have. */
  readonly largest: number;
  /** Slots crisis work already uses. */
  readonly crisis: number;
  /** Weeks until this many more slots are free, unless nobody can say. */
  readonly opensIn: (
    slots: number,
    startingNow: readonly ProjectState[],
  ) => number | undefined;
}

interface RunningProject {
  readonly project: ProjectState;
  /** Weeks from now. Nobody knows when paused work goes on. */
  readonly endsIn: number;
}

function runningProjects(
  state: Readonly<GameState>,
  labId: LabId,
): readonly RunningProject[] {
  return requireLab(state, labId).projects.projectIds.flatMap((projectId) => {
    const project = state.projects[projectId];
    if (project?.status !== "active" && project?.status !== "paused") return [];
    return [
      {
        project,
        endsIn: project.status === "paused" ? Infinity : weeksOfWorkLeft(project),
      },
    ];
  });
}

/** Slots that a building adds to the lab once it stands. */
function bonusSlots(content: CompiledContent, { payload }: ProjectState): number {
  return payload.kind === "construction"
    ? (content.facilities[payload.facilityDefinitionId]?.bonusMajorProjectSlots ?? 0)
    : 0;
}

function slotOpenings(
  content: CompiledContent,
  running: readonly RunningProject[],
  now = 0,
): QueueRoom["opensIn"] {
  return (slots, startingNow) => {
    const inOrder = [
      ...running,
      ...startingNow.map((project) => ({
        project,
        endsIn: now + project.expectedDurationWeeks,
      })),
    ].sort((left, right) => left.endsIn - right.endsIn);
    let opened = 0;
    for (const { project, endsIn } of inOrder) {
      if (!Number.isFinite(endsIn)) return undefined;
      opened += project.reservations.majorProjectSlots + bonusSlots(content, project);
      if (opened >= slots) return Math.max(0, endsIn - now);
    }
    return undefined;
  };
}

function serveQueue(
  queue: readonly ProjectState[],
  room: QueueRoom,
  ready: (project: ProjectState) => boolean,
): readonly QueuedProjectStart[] {
  let majorAvailable = room.free;
  let crisisFloorRemaining = Math.max(0, CRISIS_SLOT_FLOOR - room.crisis);
  let held: { readonly id: ProjectId; readonly startsIn: number | undefined } | undefined;
  // Crisis projects start first: freed slots always go to the crisis
  // before construction, and the floor guarantees the crisis is never
  // starved by a fully committed campus.
  const startingNow: ProjectState[] = [];
  const starts = queue.map((project): QueuedProjectStart => {
    if (!ready(project)) return { project, wait: "prerequisite" };
    const slots = project.reservations.majorProjectSlots;
    if (project.kind === "crisis") {
      if (slots > Math.max(majorAvailable, crisisFloorRemaining)) {
        return { project, wait: "project-slot" };
      }
      crisisFloorRemaining = Math.max(0, crisisFloorRemaining - slots);
      majorAvailable = Math.max(0, majorAvailable - slots);
      startingNow.push(project);
      return { project };
    }
    if (held !== undefined && slots > 0) {
      if (
        held.startsIn !== undefined &&
        slots <= majorAvailable &&
        project.expectedDurationWeeks <= held.startsIn
      ) {
        majorAvailable -= slots;
        return { project };
      }
      return { project, wait: "earlier-project", waitingForProjectId: held.id };
    }
    if (slots > majorAvailable) {
      // Work too large for the lab as it stands holds nothing: no slot that
      // opens could ever start it.
      if (slots > room.largest) return { project, wait: "project-slot" };
      held = {
        id: project.id,
        startsIn: room.opensIn(slots - majorAvailable, startingNow),
      };
      return { project, wait: "project-slot", holdsFreeSlots: true };
    }
    majorAvailable -= slots;
    startingNow.push(project);
    return { project };
  });
  const weeks = held?.startsIn;
  if (weeks === undefined || weeks === 0 || majorAvailable === 0) return starts;
  return starts.map((start) =>
    start.holdsFreeSlots === true
      ? { ...start, spareUntilItStarts: { slots: majorAvailable, weeks } }
      : start,
  );
}

export interface QueueForecast {
  /** Weeks until each waiting project starts. Absent when nobody can say. */
  readonly startsInWeeks: ReadonlyMap<ProjectId, number>;
  /** The same for work ordered now, by how many slots it needs. */
  readonly newWorkStartsInWeeks: Readonly<Partial<Record<1 | 2, number>>>;
  /** When a slot stands spare behind a bigger project, soonest first, and for how long. */
  readonly spareSlots: readonly SpareSlotForecast[];
}

/** One-slot work that takes no longer than this many weeks may start in that week. */
export interface SpareSlotForecast {
  readonly startsInWeeks: number;
  readonly forWeeks: number;
}

/**
 * The projects that have to end before this one can start, or undefined when one of
 * them isn't even ordered: a test that needs an earlier test, or a building that
 * stands on another.
 */
function earlierWorkUnderWay(
  state: Readonly<GameState>,
  content: CompiledContent,
  { ownerLabId, payload }: ProjectState,
  others: readonly ProjectState[],
): readonly ProjectId[] | undefined {
  const needed =
    payload.kind === "construction"
      ? missingPrerequisites(
          state,
          content,
          ownerLabId,
          payload.facilityDefinitionId,
        ).map((facilityId) =>
          others.find(
            (other) =>
              other.payload.kind === "construction" &&
              other.payload.facilityDefinitionId === facilityId,
          ),
        )
      : payload.kind === "evaluation"
        ? [
            others.find(
              (other) =>
                other.payload.kind === "evaluation" &&
                other.payload.modelId === payload.modelId &&
                other.payload.evaluationDefinitionId ===
                  content.evaluations.definitions[payload.evaluationDefinitionId]
                    ?.requiresEvaluationId,
            ),
          ]
        : [undefined];
  return needed.every((project) => project !== undefined)
    ? needed.map(({ id }) => id)
    : undefined;
}

/**
 * When the waiting work will start if nothing changes: no setbacks, no new
 * orders, no crisis. It plays the queue forward by the rule that serves it, so
 * a launch can say "about 17 weeks" before the player sends it to the back.
 */
export function forecastQueue(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  order: readonly ProjectState[] = queuedProjectsInOrder(state, labId),
): QueueForecast {
  const capacity = calculateProjectCapacity(state, content, labId);
  const running = [...runningProjects(state, labId)];
  const usedSlots = (crisisOnly = false): number =>
    running
      .filter(({ project }) => !crisisOnly || project.kind === "crisis")
      .reduce((sum, { project }) => sum + project.reservations.majorProjectSlots, 0);
  let waiting = order;
  // A test that needs an earlier one is ready the week that one reports, and a
  // building the week that the last one it needs is standing.
  const needs = new Map(
    planQueuedProjectStarts(state, content, labId).flatMap(({ project, wait }) =>
      wait === "prerequisite"
        ? [
            [
              project.id,
              earlierWorkUnderWay(
                state,
                content,
                project,
                running.map((entry) => entry.project).concat(waiting),
              ),
            ] as const,
          ]
        : [],
    ),
  );
  const finished = new Set<ProjectId>();
  let facilityBonus = capacity.facilityBonusMajorProjectSlots;
  let week = 0;
  const startsInWeeks = new Map<ProjectId, number>();
  const newWorkStartsInWeeks: Partial<Record<1 | 2, number>> = {};
  const spareSlots: SpareSlotForecast[] = [];
  for (;;) {
    const largest =
      totalMajorProjectSlots(facilityBonus) - capacity.recoveryMajorProjectSlots;
    const room = {
      free: Math.max(0, largest - usedSlots()),
      largest,
      crisis: usedSlots(true),
      opensIn: slotOpenings(content, running, week),
    };
    const starts = serveQueue(waiting, room, ({ id }) => {
      if (!needs.has(id)) return true;
      return needs.get(id)?.every((earlier) => finished.has(earlier)) === true;
    });
    const left = slotsLeftByQueue(starts, room.free);
    if (left >= 1) newWorkStartsInWeeks[1] ??= week;
    if (left >= 2) newWorkStartsInWeeks[2] ??= week;
    const spare = starts.find((start) => start.spareUntilItStarts !== undefined);
    if (
      spare?.spareUntilItStarts !== undefined &&
      newWorkStartsInWeeks[1] === undefined
    ) {
      spareSlots.push({ startsInWeeks: week, forWeeks: spare.spareUntilItStarts.weeks });
    }
    for (const { project, wait } of starts) {
      if (wait !== undefined) continue;
      startsInWeeks.set(project.id, week);
      running.push({ project, endsIn: week + project.expectedDurationWeeks });
    }
    waiting = waiting.filter(({ id }) => !startsInWeeks.has(id));
    const next = Math.min(...running.map(({ endsIn }) => endsIn));
    const everythingKnown = waiting.length === 0 && newWorkStartsInWeeks[2] !== undefined;
    if (everythingKnown || !Number.isFinite(next)) {
      return { startsInWeeks, newWorkStartsInWeeks, spareSlots };
    }
    week = Math.max(week, next);
    for (let index = running.length - 1; index >= 0; index -= 1) {
      const done = running[index];
      if (done === undefined || done.endsIn > week) continue;
      facilityBonus += bonusSlots(content, done.project);
      finished.add(done.project.id);
      running.splice(index, 1);
    }
  }
}

/** Free slots that work ordered now would find once the queue ahead of it is served. */
export function slotsLeftByQueue(
  starts: readonly QueuedProjectStart[],
  availableMajorProjectSlots: number,
): number {
  if (starts.some((start) => start.holdsFreeSlots === true)) return 0;
  return starts
    .filter((start) => start.wait === undefined)
    .reduce(
      (free, { project }) => Math.max(0, free - project.reservations.majorProjectSlots),
      availableMajorProjectSlots,
    );
}

export function activateEligibleQueuedProjects(
  tx: SimulationTransaction,
  content: CompiledContent,
  labIds: readonly LabId[] = Object.keys(tx.read().labs).sort() as LabId[],
  startedAt: Tick = tx.read().run.tick,
): readonly ProjectId[] {
  const started: ProjectState[] = [];
  for (const labId of labIds) {
    for (const { project, wait } of planQueuedProjectStarts(tx.read(), content, labId)) {
      if (wait !== undefined) continue;
      tx.update((draft) => {
        const mutable = draft.projects[project.id];
        if (mutable === undefined) throw new Error(`Unknown project ${project.id}`);
        mutable.status = "active";
        mutable.startedAt = startedAt;
      });
      started.push(project);
    }
  }
  for (const project of started) {
    tx.emit({
      kind: "project-started",
      labId: project.ownerLabId,
      projectId: project.id,
      projectKind: project.kind,
    });
  }
  return started.map((project) => project.id);
}

export function advanceProjects(
  tx: SimulationTransaction,
  content: CompiledContent,
  registry: ReadonlyMap<ProjectKind, ProjectHandler> = DEFAULT_PROJECT_HANDLERS,
): void {
  activateEligibleQueuedProjects(tx, content);
  const active = Object.values(tx.read().projects)
    .filter((project) => project.status === "active")
    .sort(compareProjects);
  for (const project of active) {
    requireHandler(registry, project.kind).advance(tx, content, project);
  }
}

export function completeReadyProjects(
  tx: SimulationTransaction,
  content: CompiledContent,
  registry: ReadonlyMap<ProjectKind, ProjectHandler> = DEFAULT_PROJECT_HANDLERS,
): void {
  const ready = Object.values(tx.read().projects)
    .filter((project) => project.status === "active" && project.progress >= 1)
    .sort(compareProjects);
  for (const project of ready) {
    requireHandler(registry, project.kind).complete(tx, content, project);
    const completed = tx.read().projects[project.id];
    // A completion handler may discover a newly-invalid authorisation and
    // cancel atomically (for example, a model sealed into Long Pause custody).
    // Do not overwrite that defensive cancellation with a completed status.
    if (completed?.status === "cancelled") continue;
    if (completed?.status !== "active") {
      throw new Error(
        `Project ${project.id} completion left unexpected status ${completed?.status ?? "missing"}`,
      );
    }
    tx.update((draft) => {
      const mutable = draft.projects[project.id];
      if (mutable === undefined) throw new Error(`Unknown project ${project.id}`);
      mutable.status = "completed";
      mutable.progress = 1;
    });
    tx.emit({
      kind: "project-completed",
      labId: project.ownerLabId,
      projectId: project.id,
      projectKind: project.kind,
    });
    if (project.payload.kind === "construction") {
      tx.emit({
        kind: "facility-completed",
        labId: project.ownerLabId,
        projectId: project.id,
        definitionId: project.payload.facilityDefinitionId,
      });
    }
  }
}

export function cancelProject(
  tx: SimulationTransaction,
  projectId: ProjectId,
  registry: ReadonlyMap<ProjectKind, ProjectHandler> = DEFAULT_PROJECT_HANDLERS,
): void {
  const project = tx.read().projects[projectId];
  if (project === undefined) throw new Error(`Unknown project ${projectId}`);
  if (project.status === "completed" || project.status === "cancelled") {
    throw new Error(`Project ${projectId} cannot be cancelled from ${project.status}`);
  }
  requireHandler(registry, project.kind).cancel(tx, project);
}
