import type { CompiledContent, ContentId } from "@neolab/content-schema";

import { cannotPay } from "../finance/affordability.ts";
import { awardScore } from "../engine/score.ts";
import type { DeepMutable } from "../engine/draft.ts";
import {
  FRONTIER_PHASE_FRONTIER_CAPABILITY,
  SCALING_PHASE_FRONTIER_CAPABILITY,
} from "../engine/world-progression.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { FacilityId, LabId, ModifierId, ProjectId } from "../model/ids.ts";
import type {
  FacilityInstanceState,
  GameState,
  ModifierState,
  ProjectState,
} from "../model/state.ts";
import { cashMillions, tick, type CashMillions, type Tick } from "../model/units.ts";
import { reconcileResearcherHousing } from "../researchers/talent-market.ts";
import { isProgressiveOpeningCreditAvailable } from "../campaign/progressive-opening.ts";
import { rivalFacilityCompleteFlag } from "./rival-facility-flags.ts";

function requireLab(state: Readonly<GameState>, labId: LabId) {
  const lab = state.labs[labId];
  if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
  return lab;
}

function requireDefinition(content: CompiledContent, definitionId: ContentId) {
  const definition = content.facilities[definitionId];
  if (definition === undefined) throw new Error(`Unknown facility ${definitionId}`);
  return definition;
}

function baselineOwnedGpuCapacity(content: CompiledContent): number {
  const legacyCompatibleBalance = content.balance as typeof content.balance & {
    readonly facilities?: { readonly baselineOwnedGpuCapacity?: number };
  };
  return legacyCompatibleBalance.facilities?.baselineOwnedGpuCapacity ?? 15_000;
}

function reconcileFacilityStarSlots(
  tx: SimulationTransaction,
  content: CompiledContent,
  labId: LabId,
): void {
  tx.update((draft) => {
    const lab = draft.labs[labId];
    if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
    const enabledSlotFacilities = lab.facilities.instances.filter(
      (instance) =>
        content.facilities[instance.definitionId]?.tags.includes("star-slot") === true,
    ).length;
    lab.roster.starSlots = Math.min(
      content.researchers.rules.ability.hardMaximumSlots,
      content.researchers.rules.ability.initialSlots + enabledSlotFacilities,
    );
  });
  reconcileResearcherHousing(tx, labId);
}

export interface FacilityCapacityView {
  readonly supportedOwnedGpuCount: number;
  readonly installedOwnedGpuCount: number;
  readonly pendingOwnedGpuCount: number;
  readonly ownedGpuHeadroom: number;
}

/**
 * Every building houses its own GPUs, as its card says. Capacity used to be
 * the largest building in each family, so a new data centre wrote off the
 * racks, halls and centres before it while they kept charging upkeep: about
 * $9.4M a cycle by Data Centre IV.
 */
function supportedOwnedGpuCount(
  baselineOwnedGpuCapacity: number,
  definitions: readonly CompiledContent["facilities"][string][],
): number {
  return Math.max(
    baselineOwnedGpuCapacity,
    definitions.reduce((sum, definition) => sum + definition.supportedOwnedGpuCount, 0),
  );
}

/**
 * Rival campuses are not rendered, but their infrastructure is no longer
 * free. These flags record the same authored facilities after their normal
 * prerequisite chains and construction times have elapsed.
 */
export { rivalFacilityCompleteFlag } from "./rival-facility-flags.ts";

export function hasOperationalFacility(
  state: Readonly<GameState>,
  labId: LabId,
  definitionId: ContentId,
): boolean {
  const lab = requireLab(state, labId);
  return (
    lab.facilities.instances.some((instance) => instance.definitionId === definitionId) ||
    lab.flags[rivalFacilityCompleteFlag(definitionId)] === true
  );
}

export function calculateFacilityCapacity(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): FacilityCapacityView {
  const lab = requireLab(state, labId);
  const enabledDefinitionIds = new Set(
    lab.facilities.instances.map((instance) => instance.definitionId),
  );
  if (lab.control === "rival") {
    for (const definition of Object.values(content.facilities)) {
      if (lab.flags[rivalFacilityCompleteFlag(definition.id)] === true) {
        enabledDefinitionIds.add(definition.id);
      }
    }
  }
  const enabledDefinitions = [...enabledDefinitionIds]
    .map((definitionId) => content.facilities[definitionId])
    .filter((definition) => definition !== undefined);
  const installedOwnedGpuCount = lab.compute.lots
    .filter((lot) => lot.ownership === "owned")
    .reduce((sum, lot) => sum + lot.physicalCount, 0);
  const pendingOwnedGpuCount = lab.compute.deliveries
    .filter((delivery) => delivery.ownership === "owned")
    .reduce((sum, delivery) => sum + delivery.physicalCount, 0);
  const ownedGpuCapacity = supportedOwnedGpuCount(
    baselineOwnedGpuCapacity(content),
    enabledDefinitions,
  );
  return {
    supportedOwnedGpuCount: ownedGpuCapacity,
    installedOwnedGpuCount,
    pendingOwnedGpuCount,
    ownedGpuHeadroom: Math.max(
      0,
      ownedGpuCapacity - installedOwnedGpuCount - pendingOwnedGpuCount,
    ),
  };
}

export interface ConstructionQuote {
  readonly definitionId: ContentId;
  readonly displayName: string;
  readonly upfrontCostMillions: CashMillions;
  readonly operatingCostMillionsPerCycle: CashMillions;
  readonly durationWeeks: number;
  readonly majorProjectSlotsRequired: number;
  readonly prerequisiteFacilityIds: readonly ContentId[];
  /** Prerequisites still on their way. The building queues behind them. */
  readonly waitsForFacilityIds: readonly ContentId[];
  readonly blockers: readonly string[];
}

const RUBIN_GENERATION_ID = "base:gpu.rubin";
const MARKOV_GENERATION_ID = "base:gpu.markov";

export function facilityTierLimit(
  state: Readonly<GameState>,
  content: CompiledContent,
): number {
  if (state.run.phase === "foundation") return 1;
  if (state.run.phase === "scaling") return 2;
  const current = content.gpuGenerations[state.world.currentGpuGenerationId];
  const rubin = content.gpuGenerations[RUBIN_GENERATION_ID];
  const markov = content.gpuGenerations[MARKOV_GENERATION_ID];
  if (current === undefined || rubin === undefined || markov === undefined) return 3;
  if (current.nominalYear >= markov.nominalYear) return 5;
  if (current.nominalYear >= rubin.nominalYear) return 4;
  return 3;
}

/** The hardware generation that opens a facility tier, for the tiers that wait for one. */
export function facilityHardwareEra(
  content: CompiledContent,
  tier: number,
): string | undefined {
  if (tier >= 5) return content.gpuGenerations[MARKOV_GENERATION_ID]?.displayName;
  if (tier >= 4) return content.gpuGenerations[RUBIN_GENERATION_ID]?.displayName;
  return undefined;
}

/**
 * Whether the world has come far enough for anybody to build this. Most
 * buildings wait for their tier. Tier 3 used to open all at once, about five
 * years after tier 2, which left a rich lab with an empty catalogue in between.
 * Two of its buildings now arrive early, each with a hardware generation.
 */
export function facilityIsOpen(
  state: Readonly<GameState>,
  content: CompiledContent,
  definition: CompiledContent["facilities"][string],
): boolean {
  if (definition.tier <= facilityTierLimit(state, content)) return true;
  if (definition.opensWithGpuGenerationId === undefined) return false;
  const current = content.gpuGenerations[state.world.currentGpuGenerationId];
  const opener = content.gpuGenerations[definition.opensWithGpuGenerationId];
  return (
    current !== undefined &&
    opener !== undefined &&
    current.nominalYear >= opener.nominalYear
  );
}

/** What opens a building: a capability that some lab reaches, or the hardware that comes with it. */
export interface FacilityOpener {
  readonly atCapability: number;
  readonly hardware?: string;
}

export function hardwareOpener(
  content: CompiledContent,
  generationId: ContentId,
): FacilityOpener {
  const generation = content.gpuGenerations[generationId];
  if (generation === undefined) throw new Error(`Unknown hardware ${generationId}`);
  return {
    atCapability: generation.unlockAtWorldFrontierCapability,
    hardware: generation.displayName,
  };
}

/** What opens the rest of a tier. */
export function facilityTierOpener(
  content: CompiledContent,
  tier: number,
): FacilityOpener {
  if (tier >= 5) return hardwareOpener(content, MARKOV_GENERATION_ID as ContentId);
  if (tier >= 4) return hardwareOpener(content, RUBIN_GENERATION_ID as ContentId);
  return {
    atCapability:
      tier >= 3 ? FRONTIER_PHASE_FRONTIER_CAPABILITY : SCALING_PHASE_FRONTIER_CAPABILITY,
  };
}

function facilityTierBlocker(
  content: CompiledContent,
  { tier, opensWithGpuGenerationId }: CompiledContent["facilities"][string],
): string {
  if (opensWithGpuGenerationId !== undefined) {
    const opener = content.gpuGenerations[opensWithGpuGenerationId]?.displayName;
    return `Requires ${opener ?? "newer"}-era hardware`;
  }
  if (tier >= 5) return "Requires Markov-era hardware";
  if (tier >= 4) return "Requires Rubin-era hardware";
  if (tier >= 3)
    return `Opens at world capability ${String(FRONTIER_PHASE_FRONTIER_CAPABILITY)}`;
  if (tier >= 2)
    return `Opens at world capability ${String(SCALING_PHASE_FRONTIER_CAPABILITY)}`;
  return "Facility is not yet available";
}

export function facilityConstructionMajorProjectSlots(
  definition: CompiledContent["facilities"][string],
): number {
  return definition.tier >= 4 ? 2 : 1;
}

export function facilityScoreMilestoneKey(definitionId: ContentId): string {
  return `facility/completion/${definitionId}`;
}

/** The buildings this one needs that don't stand yet. */
export function missingPrerequisites(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  definitionId: ContentId,
): readonly ContentId[] {
  const { instances } = requireLab(state, labId).facilities;
  return requireDefinition(content, definitionId).prerequisiteFacilityIds.filter(
    (prerequisiteId) =>
      !instances.some((instance) => instance.definitionId === prerequisiteId),
  );
}

/** The lab's order for this building, whether it is being built or still waits. */
export function constructionUnderWay(
  state: Readonly<GameState>,
  labId: LabId,
  definitionId: ContentId,
): ProjectState | undefined {
  return requireLab(state, labId)
    .projects.projectIds.map((projectId) => state.projects[projectId])
    .find(
      (project) =>
        project !== undefined &&
        project.status !== "cancelled" &&
        project.status !== "failed" &&
        project.payload.kind === "construction" &&
        project.payload.facilityDefinitionId === definitionId,
    );
}

export function quoteFacilityConstruction(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  definitionId: ContentId,
): ConstructionQuote {
  const lab = requireLab(state, labId);
  const definition = requireDefinition(content, definitionId);
  const openingCreditAvailable = isProgressiveOpeningCreditAvailable(
    state,
    labId,
    "facility-construction",
    definitionId,
  );
  const upfrontCostMillions = cashMillions(definition.cashCostMillions);
  const blockers: string[] = [];
  if (definition.tags.includes("campaign-start-only")) {
    blockers.push("Starting location is not available for construction");
  }
  if (!facilityIsOpen(state, content, definition)) {
    blockers.push(facilityTierBlocker(content, definition));
  }
  if (cannotPay(lab.finance.cash, upfrontCostMillions) && !openingCreditAvailable) {
    blockers.push("Insufficient cash");
  }
  if (
    lab.facilities.instances.some((instance) => instance.definitionId === definitionId)
  ) {
    blockers.push("Facility already completed");
  }
  if (constructionUnderWay(state, labId, definitionId) !== undefined) {
    blockers.push("Facility already under construction");
  }
  const waitsForFacilityIds: ContentId[] = [];
  for (const prerequisiteId of missingPrerequisites(
    state,
    content,
    labId,
    definitionId,
  )) {
    if (constructionUnderWay(state, labId, prerequisiteId) !== undefined) {
      waitsForFacilityIds.push(prerequisiteId);
    } else {
      blockers.push(`Requires ${requireDefinition(content, prerequisiteId).displayName}`);
    }
  }
  return {
    definitionId,
    displayName: definition.displayName,
    upfrontCostMillions,
    operatingCostMillionsPerCycle: cashMillions(definition.operatingCostMillionsPerCycle),
    durationWeeks: definition.durationWeeks,
    majorProjectSlotsRequired: facilityConstructionMajorProjectSlots(definition),
    prerequisiteFacilityIds: definition.prerequisiteFacilityIds,
    waitsForFacilityIds,
    blockers,
  };
}

function facilityCompletionPoints(content: CompiledContent, scoreTag: string): number {
  const raw = content.scoreRules.awardTables.institutionAwards["facilityFirstCompletion"];
  if (raw === null || typeof raw !== "object") {
    throw new Error("Missing facilityFirstCompletion scoring rule");
  }
  const points = (raw as { pointsByDefinitionTag?: unknown }).pointsByDefinitionTag;
  if (points === null || typeof points !== "object") {
    throw new Error("Facility scoring rule lacks pointsByDefinitionTag");
  }
  const amount = (points as Readonly<Record<string, unknown>>)[scoreTag];
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new Error(`No facility score for definition tag ${scoreTag}`);
  }
  return amount;
}

function createFacilityModifiers(
  tx: SimulationTransaction,
  definition: CompiledContent["facilities"][string],
  facilityId: FacilityId,
  ownerLabId: LabId,
  startsAt: Tick,
): readonly ModifierId[] {
  const modifierIds: ModifierId[] = [];
  for (const authored of definition.modifiers) {
    const modifierId = tx.allocateId("modifier", "world") as ModifierId;
    const modifier: ModifierState = {
      id: modifierId,
      source: { kind: "facility", id: facilityId },
      labId: ownerLabId,
      target: authored.target,
      operation: authored.operation,
      value: authored.value,
      startsAt,
      ...(authored.activation === undefined ? {} : { activation: authored.activation }),
      tags: ["facility", ...definition.tags],
    };
    tx.update((draft) => {
      draft.modifiers[modifierId] = structuredClone(
        modifier,
      ) as DeepMutable<ModifierState>;
    });
    modifierIds.push(modifierId);
  }
  return modifierIds;
}

/**
 * Facility benefits are authored content, so balance corrections must also
 * reach modifiers a save already holds, as paper benefits do: each facility
 * modifier takes its value from the authored modifier it was created from,
 * matched by position and checked by target and operation.
 */
export function reconcileFacilityModifierValues(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const state = tx.read();
  const updates: [ModifierId, number][] = [];
  for (const labId of Object.keys(state.labs).sort() as LabId[]) {
    for (const instance of state.labs[labId]?.facilities.instances ?? []) {
      const definition = content.facilities[instance.definitionId];
      if (definition === undefined) continue;
      instance.modifierIds.forEach((modifierId, index) => {
        const authored = definition.modifiers[index];
        const modifier = state.modifiers[modifierId];
        if (
          authored === undefined ||
          modifier === undefined ||
          modifier.target !== authored.target ||
          modifier.operation !== authored.operation ||
          modifier.value === authored.value
        ) {
          return;
        }
        updates.push([modifierId, authored.value]);
      });
    }
  }
  if (updates.length === 0) return;
  tx.update((draft) => {
    for (const [modifierId, value] of updates) {
      const modifier = draft.modifiers[modifierId];
      if (modifier !== undefined) modifier.value = value;
    }
  });
}

export function completeFacilityConstruction(
  tx: SimulationTransaction,
  content: CompiledContent,
  labId: LabId,
  projectId: ProjectId,
): FacilityInstanceState {
  const project = tx.read().projects[projectId];
  if (
    project === undefined ||
    project.ownerLabId !== labId ||
    project.payload.kind !== "construction"
  ) {
    throw new Error(`Project ${projectId} is not a construction project for ${labId}`);
  }
  const definition = requireDefinition(content, project.payload.facilityDefinitionId);
  const facilityId = tx.allocateId("facility", labId) as FacilityId;
  const completedAt = tick(tx.read().run.tick + 1);
  const modifierIds = createFacilityModifiers(
    tx,
    definition,
    facilityId,
    labId,
    completedAt,
  );
  const instance: FacilityInstanceState = {
    id: facilityId,
    definitionId: definition.id,
    completedAt,
    majorProjectSlotBonus: definition.bonusMajorProjectSlots,
    modifierIds,
  };
  tx.update((draft) => {
    const lab = draft.labs[labId];
    if (lab === undefined) throw new Error(`Unknown lab ${labId}`);
    lab.facilities.instances.push(
      structuredClone(instance) as DeepMutable<FacilityInstanceState>,
    );
  });
  if (definition.tags.includes("star-slot")) {
    reconcileFacilityStarSlots(tx, content, labId);
  }

  const scoreKey = facilityScoreMilestoneKey(definition.id);
  if (
    labId === tx.read().run.playerLabId &&
    tx.read().score.awardedKeys[scoreKey] !== true
  ) {
    awardScore(tx, {
      key: scoreKey,
      categoryId: "score.institution-building",
      amount: facilityCompletionPoints(content, definition.scoreTag),
      source: { kind: "facility", id: facilityId },
      explanationKey: "score.facility.first",
    });
  }
  return instance;
}
