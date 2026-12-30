import type { CompiledContent, ContentId } from "@neolab/content-schema";

import {
  facilityConstructionMajorProjectSlots,
  facilityHardwareEra,
  facilityIsOpen,
  facilityTierLimit,
} from "../facilities/facilities.ts";
import type { LabId } from "../model/ids.ts";
import type { AgiComponentType, GameState, ProjectState } from "../model/state.ts";
import { calculateProjectCapacity } from "../projects/capacity.ts";
import { weeksOfWorkLeft } from "../projects/progress.ts";
import {
  AGI_COMPONENT_RULES,
  AGI_COMPONENT_TYPES,
  agiComponentFlag,
} from "./candidate-programme.ts";

/**
 * The buildings between the lab as it stands and each Candidate Programme work.
 * The longest of these roads takes more than three years, so the player needs
 * to see the whole of it, not only the next step.
 */
export interface RoadBuilding {
  readonly facilityId: ContentId;
  readonly displayName: string;
  readonly weeksLeft: number;
  readonly status: "to-build" | "queued" | "building";
  /** The hardware that has to arrive before this can be ordered. */
  readonly needsHardware?: string;
}

export interface CandidateRoad {
  /** Buildings still missing, each after everything it depends on. */
  readonly buildings: readonly RoadBuilding[];
  /** Those that could be ordered today, one behind the other, and what they come to. */
  readonly orderNow?: {
    readonly facilityIds: readonly ContentId[];
    readonly cashCostMillions: number;
    /** The project slots that the largest of them holds until it is finished. */
    readonly slotsEach: number;
    readonly slotsInAll: number;
  };
  /** The work's own weeks, or what is left of them once it has begun. */
  readonly workWeeksLeft: number;
  /**
   * Weeks to the finished work if nothing ever waits for a slot, money or
   * hardware. Buildings that can go up side by side are not added together.
   */
  readonly weeksAtLeast: number;
}

const OPEN_STATUSES: readonly ProjectState["status"][] = ["queued", "active", "paused"];

function openProject(
  state: Readonly<GameState>,
  labId: LabId,
  matches: (project: ProjectState) => boolean,
): ProjectState | undefined {
  return state.labs[labId]?.projects.projectIds
    .map((projectId) => state.projects[projectId])
    .find(
      (project): project is ProjectState =>
        project !== undefined &&
        OPEN_STATUSES.includes(project.status) &&
        matches(project),
    );
}

/** Undefined once the work is finished. */
export function roadToAgiComponent(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  componentType: AgiComponentType,
): CandidateRoad | undefined {
  const lab = state.labs[labId];
  if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
  if (lab.flags[agiComponentFlag(componentType)] === true) return undefined;
  const rule = AGI_COMPONENT_RULES[componentType];
  const built = new Set<string>(
    lab.facilities.instances.map((instance) => instance.definitionId),
  );
  const tierLimit = facilityTierLimit(state, content);
  const buildings = new Map<string, RoadBuilding>();
  const finishedAfter = new Map<string, number>();
  const visit = (facilityId: ContentId): number => {
    if (built.has(facilityId)) return 0;
    const known = finishedAfter.get(facilityId);
    if (known !== undefined) return known;
    const definition = content.facilities[facilityId];
    if (definition === undefined) throw new Error(`Unknown facility ${facilityId}`);
    const readyAfter = Math.max(0, ...definition.prerequisiteFacilityIds.map(visit));
    const project = openProject(
      state,
      labId,
      ({ payload }) =>
        payload.kind === "construction" && payload.facilityDefinitionId === facilityId,
    );
    const weeksLeft =
      project === undefined ? definition.durationWeeks : weeksOfWorkLeft(project);
    const hardware =
      definition.tier > tierLimit
        ? facilityHardwareEra(content, definition.tier)
        : undefined;
    buildings.set(facilityId, {
      facilityId,
      displayName: definition.displayName,
      weeksLeft,
      status:
        project === undefined
          ? "to-build"
          : project.status === "queued"
            ? "queued"
            : "building",
      ...(hardware === undefined ? {} : { needsHardware: hardware }),
    });
    finishedAfter.set(facilityId, readyAfter + weeksLeft);
    return readyAfter + weeksLeft;
  };
  const facilityId = rule.requirement.facilityId as ContentId | undefined;
  const readyAfter = facilityId === undefined ? 0 : visit(facilityId);
  const work = openProject(
    state,
    labId,
    ({ payload }) =>
      payload.kind === "agi-component" && payload.componentType === componentType,
  );
  const workWeeksLeft = work === undefined ? rule.durationWeeks : weeksOfWorkLeft(work);
  // Each one comes after everything it depends on, so one pass is enough.
  const underWay = new Set<string>(built);
  const orderNow: ContentId[] = [];
  let cashCostMillions = 0;
  let slotsEach = 0;
  for (const { facilityId: buildingId, status } of buildings.values()) {
    const definition = content.facilities[buildingId];
    if (definition === undefined) continue;
    if (status === "to-build") {
      if (
        !facilityIsOpen(state, content, definition) ||
        definition.prerequisiteFacilityIds.some((id) => !underWay.has(id))
      ) {
        continue;
      }
      orderNow.push(buildingId);
      cashCostMillions += definition.cashCostMillions;
      slotsEach = Math.max(slotsEach, facilityConstructionMajorProjectSlots(definition));
    }
    underWay.add(buildingId);
  }
  return {
    buildings: [...buildings.values()],
    ...(orderNow.length === 0
      ? {}
      : {
          orderNow: {
            facilityIds: orderNow,
            cashCostMillions,
            slotsEach,
            slotsInAll: calculateProjectCapacity(state, content, labId).majorProjectSlots,
          },
        }),
    workWeeksLeft,
    weeksAtLeast: readyAfter + workWeeksLeft,
  };
}

/** The works that cannot start without this building, directly or further on. */
export function agiComponentsBeyondFacility(
  content: Pick<CompiledContent, "facilities">,
  facilityId: string,
): readonly AgiComponentType[] {
  const needs = (candidateId: string): boolean =>
    candidateId === facilityId ||
    (content.facilities[candidateId]?.prerequisiteFacilityIds.some(needs) ?? false);
  return AGI_COMPONENT_TYPES.filter((componentType) => {
    const required = AGI_COMPONENT_RULES[componentType].requirement.facilityId;
    return required !== undefined && needs(required);
  });
}
