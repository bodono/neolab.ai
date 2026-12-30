import type { CompiledContent } from "@neolab/content-schema";

import type { LabId, ProjectId } from "../model/ids.ts";
import type { GameState, ProjectState } from "../model/state.ts";
import { ownProjectTitle } from "./project-title.ts";
import { forecastQueue, queuedProjectsInOrder } from "./project-framework.ts";

/** An order this fresh is still on the player's mind. */
const FRESH_WEEKS = 4;
/** Fewer weeks than this aren't worth a question. */
const WORTH_ASKING_WEEKS = 4;

/** What work that has just joined the queue would gain by going first, and who would pay. */
export interface QueueAdvice {
  readonly projectId: ProjectId;
  readonly displayName: string;
  /** Absent when nobody can say. */
  readonly startsInWeeks?: number;
  readonly firstStartsInWeeks: number;
  /** The work that would lose the most, and by how much. */
  readonly delayed?: { readonly displayName: string; readonly weeks: number };
}

/**
 * Launches, tests, training runs and investigations are short beside a building, but
 * they queue behind it. Whether they should is the player's call, so the game says
 * what it would cost right after the order. Buildings are left out: their order is
 * planned on a page that shows all of them.
 */
export function queueAdvice(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): QueueAdvice | undefined {
  const queue = queuedProjectsInOrder(state, labId);
  const orders = queue
    .filter(
      ({ kind, createdAt }) =>
        kind !== "crisis" &&
        kind !== "construction" &&
        state.run.tick - createdAt < FRESH_WEEKS,
    )
    .sort((left, right) => right.completionOrder - left.completionOrder);
  if (orders.length === 0) return undefined;
  const now = forecastQueue(state, content, labId).startsInWeeks;
  // The latest order can wait for an earlier one, such as a test for the test before
  // it, and then it is the earlier one that has to move.
  for (const order of orders) {
    const advice = adviceFor(state, content, labId, queue, order, now);
    if (advice !== undefined) return advice;
  }
  return undefined;
}

/** The same advice about one piece of work, however long ago it was ordered. */
export function adviceAboutProject(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  projectId: ProjectId,
): QueueAdvice | undefined {
  const queue = queuedProjectsInOrder(state, labId);
  const order = queue.find(({ id }) => id === projectId);
  return order === undefined
    ? undefined
    : adviceFor(
        state,
        content,
        labId,
        queue,
        order,
        forecastQueue(state, content, labId).startsInWeeks,
      );
}

function adviceFor(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  queue: readonly ProjectState[],
  order: ProjectState,
  now: ReadonlyMap<ProjectId, number>,
): QueueAdvice | undefined {
  const others = queue.filter(({ id }) => id !== order.id);
  const first = forecastQueue(state, content, labId, [
    ...others.filter(({ kind }) => kind === "crisis"),
    order,
    ...others.filter(({ kind }) => kind !== "crisis"),
  ]).startsInWeeks;
  const startsInWeeks = now.get(order.id);
  const firstStartsInWeeks = first.get(order.id);
  if (
    firstStartsInWeeks === undefined ||
    (startsInWeeks !== undefined &&
      startsInWeeks - firstStartsInWeeks < WORTH_ASKING_WEEKS)
  ) {
    return undefined;
  }
  const [delayed] = others
    .flatMap((project) => {
      const before = now.get(project.id);
      const after = first.get(project.id);
      return before === undefined || after === undefined || after <= before
        ? []
        : [{ displayName: ownProjectTitle(content, project), weeks: after - before }];
    })
    .sort((left, right) => right.weeks - left.weeks);
  return {
    projectId: order.id,
    displayName: ownProjectTitle(content, order),
    ...(startsInWeeks === undefined ? {} : { startsInWeeks }),
    firstStartsInWeeks,
    ...(delayed === undefined ? {} : { delayed }),
  };
}
