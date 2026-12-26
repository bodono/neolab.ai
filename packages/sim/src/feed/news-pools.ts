/**
 * Which news lines are true of the lab this week.
 *
 * Every subject is a pool with a weight. The feed picks a subject first and a
 * line second, so a long list of general jokes cannot drown out the three that
 * fit this week. A pool is offered only while the thing it talks about exists:
 * a building that stands, a run that is under way, a pact that is in force.
 *
 * Read only what the player can see. Hidden model truth, a rival's plans and
 * who is really keeping the pact must never reach a joke.
 */
import type { CompiledContent } from "@neolab/content-schema";

import { resolveCommercialModelId } from "../market/market.ts";
import type {
  EffectSource,
  GameState,
  LabState,
  ModelState,
  ProjectKind,
} from "../model/state.ts";
import { OFFICE_NAMES, officeName, officeOpen } from "../politics/office.ts";
import { isPublicPaperDiscovery } from "../research/papers.ts";
import { effectiveEvaluationQuality } from "../safety/effective-safety.ts";
import {
  BIG_LAB_LINES,
  CAMPUS_LINES,
  PREMISES_LINES,
  SEASON_LINES,
  SMALL_LAB_LINES,
} from "./lines/campus.ts";
import {
  CONSUMER_LINES,
  CUSTOMER_LINES,
  ENTERPRISE_LINES,
  HAPPY_LINES,
  LAUNCH_LINES,
  OPEN_WEIGHTS_LINES,
  PUBLIC_SECTOR_LINES,
  UNHAPPY_LINES,
} from "./lines/customers.ts";
import {
  BUILDING_LINES,
  BUILDING_SITE_LINES,
  DELIVERY_LINES,
  MACHINE_HALL_LINES,
  MACHINE_LINES,
} from "./lines/machines.ts";
import {
  AI_ASCENDANT_LINES,
  AI_FRONTIER_LINES,
  AI_LINES,
  AI_NASCENT_LINES,
  AI_NERVOUS_LINES,
  AI_ORACULAR_LINES,
} from "./lines/model-voice.ts";
import {
  CAREFUL_LAB_LINES,
  FUNDRAISING_LINES,
  NERVOUS_LINES,
  PLENTY_OF_MONEY_LINES,
  TIGHT_MONEY_LINES,
} from "./lines/mood.ts";
import {
  COALITION_LINES,
  GOVERNMENT_LINES,
  OFFICE_LINES,
  PACT_LINES,
  RIVAL_LINES,
} from "./lines/outside.ts";
import {
  EVALUATION_LINES,
  PAPER_LINES,
  PROGRAMME_LINES,
  RESEARCH_LINES,
  TRAINING_LINES,
} from "./lines/research.ts";

export interface NewsLine {
  readonly template: string;
  readonly source: EffectSource;
}

export interface NewsPool {
  readonly weight: number;
  readonly lines: readonly NewsLine[];
}

/** A name that a line can leave open, in braces. */
export type NewsToken = "model" | "product" | "lab" | "office" | "paper" | "chip";

export interface NewsNames {
  /** What the name is this week; several when any of them will do. */
  readonly now: readonly string[];
  /** Everything it has been called, so an old joke is recognised under a new name. */
  readonly ever: readonly string[];
}

const LOW_CASH_MILLIONS = 15;
const PLENTY_OF_CASH_MILLIONS = 1_000;
const STRONG_SAFETY_CULTURE = 65;
const FED_UP_SATISFACTION = 35;
const CONTENT_SATISFACTION = 80;
const GOVERNMENT_NOTICES_AT = 20;
const PAPER_NEWS_WEEKS = 26;
/** Some fictional titles are a whole joke on their own and leave no room for another. */
const LONGEST_PAPER_TITLE = 95;
/** Share of a team's compute, in basis points, that counts as working on a programme. */
const WORKING_ON_IT = 1_000;
const FIRST_ROOMS: ReadonlySet<string> = new Set([
  "parents-garage",
  "rented-office-1",
  "server-rack",
]);
/** Set up inside a room that is already there, so there are no builders to joke about. */
const NO_BUILDERS: ReadonlySet<string> = new Set([
  "server-rack",
  "press-office",
  "policy-office",
]);

function readsLikeARealGameEffect(summary: string): boolean {
  return /\bAura\b|\bscore\b|[+-]\d|\d+%|\$\d/i.test(summary);
}

function lastPart(id: string): string {
  return id.slice(id.lastIndexOf(".") + 1);
}

/**
 * Player-visible nervousness only: weak safety culture, poor evals, logged
 * anomalies or high access on an owned model. Hidden safety/capability truth
 * must never reach the flavour ticker.
 */
function isVisiblyNervous(state: Readonly<GameState>, lab: LabState): boolean {
  const ownedModels = lab.models.modelIds
    .map((modelId) => state.models[modelId])
    .filter((model) => model !== undefined);
  return (
    ownedModels.length > 0 &&
    (lab.safety.safetyCulture < 45 ||
      effectiveEvaluationQuality(state) < 35 ||
      ownedModels.some((model) => model.anomalies.length > 0 || model.accessLevel >= 4))
  );
}

/**
 * "Close to AGI" as the player can see it: measured Frontier Capability nearing
 * the candidacy threshold (88). This reads player-visible evidence only.
 */
export function isNearAgi(model: ModelState): boolean {
  return (model.measuredCapability?.frontierCapability ?? 0) >= 80;
}

function seasonOf(week: number): keyof typeof SEASON_LINES | undefined {
  if (week <= 4) return "newYear";
  if (week >= 10 && week <= 22) return "spring";
  if (week >= 23 && week <= 35) return "summer";
  if (week >= 36 && week <= 47) return "autumn";
  return week >= 48 ? "december" : undefined;
}

/** The lab's newest paper that the world can read, while it is still news. */
function latestPaperTitle(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: string,
): string | undefined {
  const latest = Object.values(state.world.paperRace.discoveries)
    .filter(
      (discovery) =>
        discovery.discovererLabId === labId && isPublicPaperDiscovery(discovery),
    )
    .toSorted(
      (left, right) =>
        right.discoveredAt - left.discoveredAt || (left.paperId < right.paperId ? -1 : 1),
    )[0];
  if (latest === undefined) return undefined;
  if (state.run.tick - latest.discoveredAt > PAPER_NEWS_WEEKS) return undefined;
  const title = content.papers.definitions[latest.paperId]?.title;
  return title !== undefined && title.length <= LONGEST_PAPER_TITLE ? title : undefined;
}

function pool(
  about: string,
  weight: number,
  templates: readonly string[] | undefined,
): NewsPool {
  const source: EffectSource = { kind: "system", id: `ambient:${about}` };
  return { weight, lines: (templates ?? []).map((template) => ({ template, source })) };
}

function peoplePool(
  state: Readonly<GameState>,
  content: CompiledContent,
  lab: LabState,
): NewsPool {
  const lines = lab.roster.researcherIds.flatMap((researcherId): NewsLine[] => {
    const researcher = state.researchers[researcherId];
    if (researcher?.status !== "employed") return [];
    const definition = content.researchers.definitions[researcher.definitionId];
    return (definition?.feedLines ?? [])
      .filter((line) => !readsLikeARealGameEffect(line))
      .map((template) => ({
        template,
        source: { kind: "researcher", id: researcher.definitionId },
      }));
  });
  return { weight: 4, lines };
}

function campusPools(state: Readonly<GameState>, built: ReadonlySet<string>): NewsPool[] {
  const season = seasonOf(state.run.calendar.week);
  return [
    pool("campus", 3, CAMPUS_LINES),
    pool("campus", 2, season === undefined ? [] : SEASON_LINES[season]),
    pool("campus", 2, built.has("server-hall") ? [] : SMALL_LAB_LINES),
    pool("campus", 1.5, built.has("headquarters-1") ? PREMISES_LINES : []),
    pool("campus", 1, built.has("headquarters-2") ? BIG_LAB_LINES : []),
  ];
}

function researchPools(
  lab: LabState,
  working: ReadonlySet<ProjectKind>,
  hasPaper: boolean,
): NewsPool[] {
  const { capabilityBasisPoints, capabilityDomainWeights, safetyProgramWeights } =
    lab.compute.allocation;
  const underWay = [
    ...Object.entries(capabilityBasisPoints > 0 ? capabilityDomainWeights : {}).filter(
      ([id]) => (lab.research.domains[id]?.level ?? 0) >= 1,
    ),
    ...Object.entries(capabilityBasisPoints < 10_000 ? safetyProgramWeights : {}).filter(
      ([id]) => (lab.research.safetyPrograms[id]?.level ?? 0) >= 1,
    ),
  ].filter(([, share]) => share >= WORKING_ON_IT);
  return [
    pool("research", 2, RESEARCH_LINES),
    pool(
      "research",
      3,
      underWay.flatMap(([id]) => PROGRAMME_LINES[lastPart(id)] ?? []),
    ),
    pool("research", 1, working.has("training") ? TRAINING_LINES : []),
    pool("research", 1.5, working.has("evaluation") ? EVALUATION_LINES : []),
    pool("research", 1.5, hasPaper ? PAPER_LINES : []),
  ];
}

function customerPools(
  state: Readonly<GameState>,
  lab: LabState,
  product: ModelState | undefined,
  working: ReadonlySet<ProjectKind>,
): NewsPool[] {
  const launch = pool("customers", 1, working.has("productisation") ? LAUNCH_LINES : []);
  if (product === undefined || product.deployment.policy === "internal-only") {
    return [launch];
  }
  const asking = Object.entries(lab.market.segments).filter(
    ([, segment]) => segment.lastCycleRequestedUsage > 0,
  );
  const served = new Set(
    asking
      .filter(([, segment]) => segment.lastCycleDeliveredUsage > 0)
      .map(([id]) => lastPart(id)),
  );
  const fedUp = asking.some(([, segment]) => segment.satisfaction < FED_UP_SATISFACTION);
  const content =
    asking.length > 0 &&
    asking.every(([, segment]) => segment.satisfaction >= CONTENT_SATISFACTION);
  return [
    launch,
    pool("customers", 2, CUSTOMER_LINES),
    pool("customers", 1, served.has("researchers") ? CONSUMER_LINES : []),
    pool("customers", 1, served.has("start-ups") ? ENTERPRISE_LINES : []),
    pool("customers", 1, served.has("government") ? PUBLIC_SECTOR_LINES : []),
    pool("customers", 1.5, fedUp ? UNHAPPY_LINES : []),
    pool("customers", 0.5, content ? HAPPY_LINES : []),
    pool(
      "customers",
      1,
      product.deployment.policy === "weights-release" ? OPEN_WEIGHTS_LINES : [],
    ),
  ];
}

function machinePools(
  lab: LabState,
  built: ReadonlySet<string>,
  hasBuildingSite: boolean,
): NewsPool[] {
  // The first rooms stop being news once there is a real building.
  const outgrown = built.has("headquarters-1");
  const buildings = [...built].filter((id) => !outgrown || !FIRST_ROOMS.has(id));
  return [
    pool("machines", 1, MACHINE_LINES),
    pool("machines", 1, built.has("server-hall") ? MACHINE_HALL_LINES : []),
    pool("machines", 1, lab.compute.deliveries.length > 0 ? DELIVERY_LINES : []),
    pool("machines", 1, hasBuildingSite ? BUILDING_SITE_LINES : []),
    pool(
      "machines",
      2.5,
      buildings.flatMap((id) => BUILDING_LINES[id] ?? []),
    ),
  ];
}

function outsidePools(state: Readonly<GameState>, lab: LabState): NewsPool[] {
  const office = officeOpen(state);
  const coalition = Object.values(state.world.coalitions).some(
    ({ status, memberLabIds }) => status === "active" && memberLabIds.includes(lab.id),
  );
  return [
    pool("rival", 3, RIVAL_LINES),
    pool(
      "government",
      1,
      office || lab.politics.governmentAttention >= GOVERNMENT_NOTICES_AT
        ? GOVERNMENT_LINES
        : [],
    ),
    pool("government", 0.75, office ? OFFICE_LINES : []),
    pool("world", 3, state.world.pacingPact?.active === undefined ? [] : PACT_LINES),
    pool("world", 2, coalition ? COALITION_LINES : []),
  ];
}

function moodPools(
  state: Readonly<GameState>,
  lab: LabState,
  working: ReadonlySet<ProjectKind>,
): NewsPool[] {
  const nervous = isVisiblyNervous(state, lab);
  const careful = !nervous && lab.safety.safetyCulture >= STRONG_SAFETY_CULTURE;
  const { cash } = lab.finance;
  return [
    pool("nerves", 2, nervous ? NERVOUS_LINES : []),
    pool("campus", 2, careful ? CAREFUL_LAB_LINES : []),
    pool("money", 3, cash < LOW_CASH_MILLIONS ? TIGHT_MONEY_LINES : []),
    pool("money", 0.5, cash >= PLENTY_OF_CASH_MILLIONS ? PLENTY_OF_MONEY_LINES : []),
    pool("money", 1.5, working.has("fundraising") ? FUNDRAISING_LINES : []),
  ];
}

/** Everything the lab feed could joke about this week, apart from the model's own voice. */
export function newsPools(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly NewsPool[] {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return [];
  const built = new Set(
    lab.facilities.instances.map(({ definitionId }) => lastPart(definitionId)),
  );
  const projects = Object.values(state.projects).filter(
    ({ ownerLabId, status }) => ownerLabId === lab.id && status === "active",
  );
  const working = new Set(projects.map(({ kind }) => kind));
  const hasBuildingSite = projects.some(
    ({ payload }) =>
      payload.kind === "construction" &&
      !NO_BUILDERS.has(lastPart(payload.facilityDefinitionId)),
  );
  const productId = resolveCommercialModelId(state, lab.id);
  const product = productId === undefined ? undefined : state.models[productId];
  const hasPaper = latestPaperTitle(state, content, lab.id) !== undefined;
  return [
    peoplePool(state, content, lab),
    ...campusPools(state, built),
    ...researchPools(lab, working, hasPaper),
    ...customerPools(state, lab, product, working),
    ...machinePools(lab, built, hasBuildingSite),
    ...outsidePools(state, lab),
    ...moodPools(state, lab, working),
  ];
}

/**
 * What the current model could say. A register that fits only now outweighs the
 * one that always fits. Near AGI the office humour retires and the voice turns
 * oracular.
 */
export function modelVoicePools(
  state: Readonly<GameState>,
  model: ModelState,
): readonly NewsPool[] {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return [];
  const capability = model.measuredCapability?.frontierCapability ?? 0;
  const nearAgi = isNearAgi(model);
  return [
    pool("ai", 2, nearAgi ? [] : AI_LINES),
    pool("ai", 3, capability < 30 ? AI_NASCENT_LINES : []),
    pool("ai", 2, capability >= 55 ? AI_ASCENDANT_LINES : []),
    pool("ai", 3, capability >= 75 ? AI_FRONTIER_LINES : []),
    pool("ai", 5, nearAgi ? AI_ORACULAR_LINES : []),
    pool("ai", 1, isVisiblyNervous(state, lab) ? AI_NERVOUS_LINES : []),
  ];
}

/** The names that can fill a gap in a line, now and at any earlier time in the run. */
export function newsNames(
  state: Readonly<GameState>,
  content: CompiledContent,
): Readonly<Record<NewsToken, NewsNames>> {
  const lab = state.labs[state.run.playerLabId];
  const modelName = (id: ModelState["id"] | undefined): string[] => {
    const name = id === undefined ? undefined : state.models[id]?.displayName;
    return name === undefined ? [] : [name];
  };
  const models = lab?.models.modelIds.flatMap(modelName) ?? [];
  const rivals = Object.values(state.labs)
    .filter(({ control }) => control === "rival")
    .map(({ definitionId }) => content.labs[definitionId]?.displayName ?? "A rival lab");
  const paper = lab === undefined ? undefined : latestPaperTitle(state, content, lab.id);
  const chipId = lab?.compute.lots.at(-1)?.generationId;
  const chip =
    chipId === undefined ? undefined : content.gpuGenerations[chipId]?.displayName;
  return {
    model: { now: modelName(lab?.models.currentModelId), ever: models },
    product: {
      now: lab === undefined ? [] : modelName(resolveCommercialModelId(state, lab.id)),
      ever: models,
    },
    lab: { now: rivals, ever: rivals },
    office: { now: lab === undefined ? [] : [officeName(state)], ever: OFFICE_NAMES },
    paper: {
      now: paper === undefined ? [] : [paper],
      ever: Object.values(state.world.paperRace.discoveries)
        .filter(({ discovererLabId }) => discovererLabId === lab?.id)
        .flatMap(({ paperId }) => content.papers.definitions[paperId]?.title ?? []),
    },
    chip: {
      now: chip === undefined ? [] : [chip],
      ever: Object.values(content.gpuGenerations).map(({ displayName }) => displayName),
    },
  };
}
