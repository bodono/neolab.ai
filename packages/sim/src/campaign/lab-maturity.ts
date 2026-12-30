import type { CompiledContent } from "@neolab/content-schema";

import {
  createNewGame,
  FIRST_MODEL_BOOTSTRAP_RUNWAY_MILLIONS,
  FULL_GAME_CASH_GRANT_CLAIMED_FLAG,
  FULL_GAME_CASH_GRANT_TARGET,
  type NewGameConfig,
} from "../engine/create-new-game.ts";
import { applyEffect } from "../engine/effect-executor.ts";
import type { DeepMutable } from "../engine/draft.ts";
import { assertInvariants } from "../engine/invariants.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { deepFreeze } from "../engine/transaction.ts";
import type { GameCommand } from "../commands/types.ts";
import type { GameState } from "../model/state.ts";
import { cashMillions, tick } from "../model/units.ts";
import { formatValuation } from "../finance/valuation.ts";
import {
  AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE,
  AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
} from "../models/capability.ts";
import {
  PROGRESSIVE_AUTONOMY_CAPABILITY,
  PROGRESSIVE_PRODUCT_CAPABILITY,
  PROGRESSIVE_SAFETY_CAPABILITY,
} from "./lab-maturity-constants.ts";
import {
  LAB_MATURITY_STAGES,
  LAB_MATURITY_STAGE_FLAG,
  OPPORTUNITY_EVENTS_FROM_STAGE,
  OPPORTUNITY_EVENTS_OPENED_AT_FLAG,
  opportunityEventsOpen,
  PROGRESSIVE_CAMPAIGN_FLAG,
  type LabMaturityStage,
} from "./progressive-opening.ts";

export {
  FOUNDATION_SUCCESSOR_CHECKPOINT_DIFFICULTY_REDUCTION,
  PROGRESSIVE_AUTONOMY_CAPABILITY,
  PROGRESSIVE_PRODUCT_CAPABILITY,
  PROGRESSIVE_SAFETY_CAPABILITY,
} from "./lab-maturity-constants.ts";
export {
  isProgressiveOpeningProtected,
  LAB_MATURITY_STAGES,
  LAB_MATURITY_STAGE_FLAG,
  OPPORTUNITY_EVENTS_FROM_STAGE,
  OPPORTUNITY_EVENTS_OPENED_AT_FLAG,
  opportunityEventsOpen,
  PROGRESSIVE_CAMPAIGN_FLAG,
  type LabMaturityStage,
} from "./progressive-opening.ts";
export const LAB_MATURITY_STAGE_ENTERED_AT_FLAG =
  "campaign:lab-maturity-stage-entered-at";
export const INSTITUTION_WORLD_REVIEWED_FLAG = "campaign:institution-world-reviewed";
/**
 * Chapter 5 asks for most research compute on capability, not all of it:
 * asking for 100% left safety research untouched for the two and a half years
 * until the safety chapter asked for it back.
 */
export const FOUNDATION_MINIMUM_CAPABILITY_BASIS_POINTS = 8_000;
export const FOUNDATION_RESEARCH_COMMITTED_FLAG =
  "campaign:foundation-research-committed";
export const FOUNDATION_RESEARCH_BASELINE_FLAG = "campaign:foundation-research-baseline";
export const TRAINING_AUTHORISED_STAGE_FLAG = "campaign:training-authorised-stage";
const SERVER_RACK_FACILITY_ID = "base:facility.server-rack";
const PRESS_OFFICE_FACILITY_ID = "base:facility.press-office";
const EXPANDED_OPENING_FLEET_GPUS = 4_000;

/**
 * A progressive campaign begins before the lab owns GPUs, but $45m made the
 * garage feel pre-funded rather than precarious. Twelve extra millions above
 * the authored $18m baseline leaves a standard lab with $30m: enough to buy a
 * first cluster, train, and productise once without making the
 * pre-revenue interval toothless.
 * Deferred leader and mandate backing remains recorded for the full-game handoff.
 */
export const PROGRESSIVE_GARAGE_BOOTSTRAP_RUNWAY_MILLIONS = 12;

/** First real customer revenue turns the prototype into fundraising credibility. */
export const PROTOTYPE_TRACTION_AURA_AWARD = 8;

/**
 * The founding team gets one short research sprint before ordinary scaling
 * economics take over. Without it, a single early programme level can consume
 * several dozen pre-revenue weeks even after the Server Rack is built.
 */
export const FOUNDATION_RESEARCH_SPRINT_MULTIPLIER = 4;
export const FOUNDATION_RESEARCH_SPRINT_WEEKS = 12;

export type LabFeature =
  | "compute"
  | "models"
  | "productisation"
  | "evaluations"
  | "fundraising"
  | "finances"
  | "facilities"
  | "people"
  | "research"
  | "world"
  | "bonuses"
  | "autonomy"
  | "agi";

export type LabDashboardSection =
  | "overview"
  | "compute"
  | "facilities"
  | "research"
  | "models"
  | "agi"
  | "evaluations"
  | "people"
  | "world"
  | "finances"
  | "bonuses";

export interface LabMaturityStageDefinition {
  readonly stage: LabMaturityStage;
  readonly chapter: string;
  readonly title: string;
  readonly narrative: string;
  readonly mechanic: string;
  readonly unlocked: readonly string[];
  readonly directive: string;
  readonly features: readonly LabFeature[];
  readonly visibleSections: readonly LabDashboardSection[];
  readonly completionBriefing?: LabMaturityCompletionBriefing;
}

export interface LabMaturityCompletionBriefing {
  readonly eyebrow: string;
  readonly objective: string;
  readonly summary: string;
  readonly requirements: readonly string[];
  readonly note: string;
}

const DEFINITIONS: Readonly<Record<LabMaturityStage, LabMaturityStageDefinition>> = {
  garage: {
    stage: "garage",
    chapter: "CHAPTER 01 // THE GARAGE",
    title: "So, you decided to start a neolab.",
    narrative:
      "Your goal: build safe superintelligence for the benefit of all humanity. Your premises: your parents' garage, which they would like back. First, get some compute.",
    mechanic:
      "GPUs provide the compute used for research and model training. More compute advances research faster and can produce more capable models.",
    unlocked: [
      "GPU procurement",
      "Compute planning",
      "Family & friends credit · required chapter costs may overdraw cash",
    ],
    directive: "Buy the lab's first block of GPUs, then let the delivery arrive.",
    features: ["compute"],
    visibleSections: ["overview", "compute"],
  },
  cluster: {
    stage: "cluster",
    chapter: "CHAPTER 02 // FIRST LIGHT",
    title: "The garage is thinking.",
    narrative:
      "Your first cluster is online. The power meter is spinning; the GPUs are waiting. Train your first-ever model.",
    mechanic:
      "Training turns your research and GPU compute into a model, scored out of 100 for Frontier Capability, or FC. More compute usually means a higher score.",
    unlocked: ["Model training", "GPU allocation"],
    directive: "Authorise your first training run.",
    features: ["compute", "models"],
    visibleSections: ["overview", "compute", "models"],
  },
  model: {
    stage: "model",
    chapter: "CHAPTER 03 // YOU ARE NOT ALONE",
    title: "The race is on.",
    narrative:
      "While you were wiring GPUs in a garage, four other labs were already moving. Find out how fast they're going.",
    mechanic:
      "The goal is to build and safely deploy AGI before a rival does. Rival scores are estimates. Now and then you will see their leaders tease each other, and you.",
    unlocked: ["World and rival intelligence"],
    directive: "Open World and meet the competition.",
    features: ["compute", "models", "world"],
    visibleSections: ["overview", "compute", "models", "world"],
  },
  startup: {
    stage: "startup",
    chapter: "CHAPTER 04 // OUT OF THE GARAGE",
    title: "Your parents have run out of patience.",
    narrative:
      "Your parents have co-signed the lab's opening credit line, partly because a server rack is the fastest way to get their garage back.",
    mechanic:
      "Facilities expand the lab. Compute facilities add GPU capacity; later buildings can add project space, research bonuses and other permanent advantages.",
    unlocked: ["Facilities", "The Server Rack"],
    directive: "Build the Server Rack and bring the expanded cluster online.",
    features: ["compute", "models", "facilities", "world"],
    visibleSections: ["overview", "compute", "facilities", "models", "world"],
  },
  foundation: {
    stage: "foundation",
    chapter: "CHAPTER 05 // BETTER IDEAS",
    title: "Compute alone won't get us to superintelligence.",
    narrative:
      "More GPUs help. Better ideas help more. Point the cluster at a research question, then use what you learn to train a stronger successor.",
    mechanic:
      "GPUs on research raise permanent levels. Capability makes future models stronger; safety makes them safer, easier to test or better guarded. Models already trained do not change.",
    unlocked: [
      "Capability research",
      "Safety research",
      `Founding-team sprint · ×${String(FOUNDATION_RESEARCH_SPRINT_MULTIPLIER)} for ${String(FOUNDATION_RESEARCH_SPRINT_WEEKS)} weeks`,
      "Research breakthrough · FC 5 successor recipe",
    ],
    directive: "Advance one capability programme, then train an FC 5 successor.",
    features: ["compute", "models", "facilities", "research", "world"],
    visibleSections: ["overview", "compute", "facilities", "research", "models", "world"],
  },
  product: {
    stage: "product",
    chapter: "CHAPTER 06 // A PRODUCT",
    title: "People would pay for this.",
    narrative:
      "At FC 5, your model is more than just a demo. Turn it into a product, give customers access, and make the lab's first dollar.",
    mechanic:
      "Internal models earn nothing. Prepare a launch, choose who gets access, then give it GPUs. Serving customers earns revenue and Aura. Wider access brings more risk.",
    unlocked: ["Model launches", "Managed serving"],
    directive: "Prepare and launch the model, allocate serving GPUs, and earn revenue.",
    features: ["compute", "models", "productisation", "facilities", "research", "world"],
    visibleSections: ["overview", "compute", "facilities", "research", "models", "world"],
  },
  funding: {
    stage: "funding",
    chapter: "CHAPTER 07 // THE PITCH",
    title: "Turns out, neolabs need a lot of money.",
    narrative:
      "Customers make the lab credible. Now turn that credibility into runway, if you survive the pitch.",
    mechanic:
      "A campaign spends Aura and time to find offers. Compare cash, valuation and conditions before you accept. The first round turns any family overdraft into your parents' stake.",
    unlocked: [
      "Fundraising",
      "Valuation and financial detail",
      "+8 Aura · Prototype traction",
    ],
    directive: "Raise a round and accept one offer.",
    features: [
      "compute",
      "models",
      "productisation",
      "fundraising",
      "finances",
      "facilities",
      "research",
      "world",
    ],
    visibleSections: [
      "overview",
      "compute",
      "facilities",
      "research",
      "models",
      "world",
      "finances",
    ],
  },
  lab: {
    stage: "lab",
    chapter: "CHAPTER 08 // THE TEAM",
    title: "Time to hire someone smarter than you.",
    narrative:
      "The lab is becoming an institution, which is founder language for hiring someone who knows what they are doing.",
    mechanic:
      "Researchers speed up the workstreams they lead and bring abilities of their own. They cost cash, Aura and a salary. Once they settle in, expect a knock at your door and an idea.",
    unlocked: ["Researcher recruitment", "Workstream leadership", "More facilities"],
    directive: "Recruit one researcher and assign them to lead a workstream.",
    features: [
      "compute",
      "models",
      "productisation",
      "fundraising",
      "finances",
      "facilities",
      "research",
      "people",
      "world",
    ],
    visibleSections: [
      "overview",
      "compute",
      "facilities",
      "research",
      "models",
      "people",
      "world",
      "finances",
    ],
  },
  institution: {
    stage: "institution",
    chapter: "CHAPTER 09 // BUILD DELIBERATELY",
    title: "Every breakthrough needs a press release.",
    narrative:
      "Build a Press Office for steady Aura. Then grow however the next model demands: GPUs, people, buildings, funding or research. You are training towards FC 10.",
    mechanic:
      "From here the world writes to you: decisions, offers from rival leaders, and Hester Tarn, a civil servant who remembers favours, promises and any question you dodged.",
    unlocked: [
      "Decisions, offers and government letters",
      "Bonuses and penalties",
      "Press Office · +1 Aura every 4 weeks",
    ],
    directive: "Build the Press Office, then scale the lab and train an FC 10 model.",
    features: [
      "compute",
      "models",
      "productisation",
      "fundraising",
      "finances",
      "facilities",
      "people",
      "research",
      "world",
      "bonuses",
    ],
    visibleSections: [
      "overview",
      "compute",
      "facilities",
      "research",
      "models",
      "people",
      "world",
      "finances",
      "bonuses",
    ],
  },
  safety: {
    stage: "safety",
    chapter: "CHAPTER 10 // THE MODEL MAY BE DANGEROUS",
    title: "Do we really know what our model is thinking?",
    narrative:
      "At FC 10, a lab that spends everything on capability is building something it cannot inspect. Find out what this model wants, what it notices, and whether it can be stopped.",
    mechanic:
      "Evaluations estimate a model's hidden safety; they do not change it. Each one builds Safety Practice, so later tests see more. Safety research is what makes the next model safer.",
    unlocked: [
      "Safety and evaluations",
      "Model safety case",
      "Safety research target · 30% of R&D compute",
    ],
    directive:
      "Give safety research at least 30% of R&D compute, evaluate the model, then scale as needed and train an FC 20 successor.",
    features: [
      "compute",
      "models",
      "productisation",
      "evaluations",
      "fundraising",
      "finances",
      "facilities",
      "people",
      "research",
      "world",
      "bonuses",
    ],
    visibleSections: [
      "overview",
      "compute",
      "facilities",
      "research",
      "models",
      "evaluations",
      "people",
      "world",
      "finances",
      "bonuses",
    ],
  },
  autonomy: {
    stage: "autonomy",
    chapter: "CHAPTER 11 // THE MODEL JOINS THE LAB",
    title: "The model has some ideas about how to make things go faster.",
    narrative:
      "At FC 20, it can accelerate the research that creates its successor. Every permission makes it more useful, and harder to contain.",
    mechanic:
      "Recursive self-improvement: the model helps build its successor. Level 1 is a sandbox. Higher levels speed up research and add risk, and lowering them later does not undo exposure.",
    unlocked: ["The Autonomy Programme", "Recursive self-improvement"],
    directive: "In AGI & RSI, grant it Access Level 1 · Fixed evaluation sandbox.",
    features: [
      "compute",
      "models",
      "productisation",
      "evaluations",
      "fundraising",
      "finances",
      "facilities",
      "people",
      "research",
      "world",
      "bonuses",
      "autonomy",
    ],
    visibleSections: [
      "overview",
      "compute",
      "facilities",
      "research",
      "models",
      "agi",
      "evaluations",
      "people",
      "world",
      "finances",
      "bonuses",
    ],
  },
  frontier: {
    stage: "frontier",
    chapter: "CHAPTER 12 // THE FRONTIER",
    title: "Now build the future.",
    narrative:
      "Everything so far was preparation. Build an AGI, prove it is safe enough to deploy, and reach the finish line before someone less careful does.",
    mechanic:
      "The full game is open, and so is everything that can go wrong in it. Test models early, finish the four Candidate Programme works, and safely deploy AGI before a rival does. The works need buildings that take years: the AGI page shows the whole road.",
    unlocked: [
      "AGI Candidate Programme",
      "Incidents and other complications",
      "The full game",
    ],
    directive: "Train and deploy a safe AGI.",
    features: [
      "compute",
      "models",
      "productisation",
      "evaluations",
      "fundraising",
      "finances",
      "facilities",
      "people",
      "research",
      "world",
      "bonuses",
      "autonomy",
      "agi",
    ],
    visibleSections: [
      "overview",
      "compute",
      "facilities",
      "research",
      "models",
      "agi",
      "evaluations",
      "people",
      "world",
      "finances",
      "bonuses",
    ],
    completionBriefing: {
      eyebrow: "FINAL OBJECTIVE // THE SINGULARITY",
      objective: "Train and deploy a safe AGI.",
      summary: "Prove capability, assess safety, retain control, and decide deployment.",
      requirements: [
        `FC ${String(AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY)}+; every capability ${String(AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE)}+.`,
        "Complete all four Candidate Programme works.",
        "Nominate one exact model.",
        "Build evidence, choose a route, and retain control.",
      ],
      note: "Training FLOP is not a gate. Evaluations reveal risk; they do not change the model.",
    },
  },
};

const FEATURE_STAGE: Readonly<Record<LabFeature, LabMaturityStage>> = {
  compute: "garage",
  models: "cluster",
  productisation: "product",
  evaluations: "safety",
  fundraising: "funding",
  finances: "funding",
  facilities: "startup",
  people: "lab",
  research: "foundation",
  world: "model",
  bonuses: "institution",
  autonomy: "autonomy",
  agi: "frontier",
};

function stageIndex(stage: LabMaturityStage): number {
  return LAB_MATURITY_STAGES.indexOf(stage);
}

/** Safety's minimum share of R&D compute from the safety chapter on. */
export const SAFETY_RESEARCH_SHARE_BASIS_POINTS = 3000;

/**
 * The campaign opens at 7500 basis points of capability, so clearing this is a
 * deliberate move rather than one the player drifts into.
 */
export function hasSafetyResearchShare(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return false;
  return (
    lab.compute.allocation.capabilityBasisPoints <=
    10_000 - SAFETY_RESEARCH_SHARE_BASIS_POINTS
  );
}

export function labMaturityDefinition(
  stage: LabMaturityStage,
): LabMaturityStageDefinition {
  return DEFINITIONS[stage];
}

export function isProgressiveCampaign(state: Readonly<GameState>): boolean {
  return state.labs[state.run.playerLabId]?.flags[PROGRESSIVE_CAMPAIGN_FLAG] === true;
}

export function labMaturityStage(state: Readonly<GameState>): LabMaturityStage {
  const stored = state.labs[state.run.playerLabId]?.flags[LAB_MATURITY_STAGE_FLAG];
  return typeof stored === "string" &&
    LAB_MATURITY_STAGES.includes(stored as LabMaturityStage)
    ? (stored as LabMaturityStage)
    : "frontier";
}

export function labFeatureUnlocked(
  state: Readonly<GameState>,
  feature: LabFeature,
): boolean {
  if (!isProgressiveCampaign(state)) return true;
  return stageIndex(labMaturityStage(state)) >= stageIndex(FEATURE_STAGE[feature]);
}

export function shouldHoldAmbientSimulation(state: Readonly<GameState>): boolean {
  return isProgressiveCampaign(state) && !labFeatureUnlocked(state, "world");
}

function hasOnlineGpus(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  return lab?.compute.lots.some((lot) => lot.physicalCount > 0) === true;
}

function onlineGpuCount(state: Readonly<GameState>): number {
  const lab = state.labs[state.run.playerLabId];
  return lab?.compute.lots.reduce((total, lot) => total + lot.physicalCount, 0) ?? 0;
}

function hasExpandedOpeningFleet(state: Readonly<GameState>): boolean {
  return onlineGpuCount(state) >= EXPANDED_OPENING_FLEET_GPUS;
}

function hasModel(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  return (lab?.models.modelIds.length ?? 0) > 0;
}

function hasCommercialProof(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return false;
  const earnedRevenue = Object.values(lab.market.segments).some(
    (segment) =>
      segment.accruedRevenueMillions > 0 || segment.lastCycleRevenueMillions > 0,
  );
  return lab.models.modelIds.some((modelId) => {
    const model = state.models[modelId];
    if (model === undefined) return false;
    const productised = Object.values(model.deployment.productisationRuns).some(
      (count) => count > 0,
    );
    const managedProductEarnedRevenue =
      lab.models.commercialModelId === model.id && earnedRevenue;
    return productised && managedProductEarnedRevenue;
  });
}

function hasCompletedSafetyEvaluation(state: Readonly<GameState>): boolean {
  return Object.values(state.evaluations).some(
    (evaluation) =>
      evaluation.ownerLabId === state.run.playerLabId && evaluation.method !== "baseline",
  );
}

function hasEarnedProductRevenue(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  return (
    lab !== undefined &&
    Object.values(lab.market.segments).some(
      (segment) =>
        segment.accruedRevenueMillions > 0 || segment.lastCycleRevenueMillions > 0,
    )
  );
}

/** Has the player raised money before, and let every offer run out? */
function everyOfferLapsed(state: Readonly<GameState>): boolean {
  const offers = Object.values(state.fundraising.offers).filter(
    ({ labId }) => labId === state.run.playerLabId,
  );
  return offers.length > 0 && offers.every(({ status }) => status === "expired");
}

function hasAcceptedFunding(state: Readonly<GameState>): boolean {
  return Object.values(state.fundraising.offers).some(
    (offer) => offer.labId === state.run.playerLabId && offer.status === "accepted",
  );
}

function hasServerRack(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  return (
    lab?.facilities.instances.some(
      (facility) => facility.definitionId === SERVER_RACK_FACILITY_ID,
    ) === true
  );
}

function hasPressOffice(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  return (
    lab?.facilities.instances.some(
      (facility) => facility.definitionId === PRESS_OFFICE_FACILITY_ID,
    ) === true
  );
}

function hasAppointedResearcher(state: Readonly<GameState>): boolean {
  return Object.values(state.researchers).some(
    (researcher) =>
      researcher.employerLabId === state.run.playerLabId &&
      researcher.status === "employed" &&
      researcher.assignment !== undefined,
  );
}

function capabilityResearchLevelTotal(state: Readonly<GameState>): number {
  const lab = state.labs[state.run.playerLabId];
  return Object.values(lab?.research.domains ?? {}).reduce(
    (total, programme) => total + programme.level,
    0,
  );
}

function foundationResearchCommitted(state: Readonly<GameState>): boolean {
  return (
    state.labs[state.run.playerLabId]?.flags[FOUNDATION_RESEARCH_COMMITTED_FLAG] === true
  );
}

function foundationResearchAdvanced(state: Readonly<GameState>): boolean {
  const baseline =
    state.labs[state.run.playerLabId]?.flags[FOUNDATION_RESEARCH_BASELINE_FLAG];
  return typeof baseline === "number" && capabilityResearchLevelTotal(state) > baseline;
}

function institutionWorldReviewed(state: Readonly<GameState>): boolean {
  const lab = state.labs[state.run.playerLabId];
  return lab?.flags[INSTITUTION_WORLD_REVIEWED_FLAG] === true;
}

function milestoneCurrentModel(
  state: Readonly<GameState>,
  authorisedStage: LabMaturityStage,
  minimumFrontierCapability: number,
): Readonly<GameState["models"][keyof GameState["models"]]> | undefined {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return undefined;
  const currentModelId = lab.models.currentModelId;
  if (currentModelId === undefined) return undefined;
  const model = state.models[currentModelId];
  return model !== undefined &&
    model.flags[TRAINING_AUTHORISED_STAGE_FLAG] === authorisedStage &&
    (model.measuredCapability?.frontierCapability ?? 0) >= minimumFrontierCapability
    ? model
    : undefined;
}

function productMilestoneModel(state: Readonly<GameState>) {
  return milestoneCurrentModel(state, "foundation", PROGRESSIVE_PRODUCT_CAPABILITY);
}

function safetyMilestoneModel(state: Readonly<GameState>) {
  return milestoneCurrentModel(state, "institution", PROGRESSIVE_SAFETY_CAPABILITY);
}

function autonomyMilestoneModel(state: Readonly<GameState>) {
  return (
    milestoneCurrentModel(state, "autonomy", PROGRESSIVE_AUTONOMY_CAPABILITY) ??
    milestoneCurrentModel(state, "safety", PROGRESSIVE_AUTONOMY_CAPABILITY)
  );
}

function stageComplete(state: Readonly<GameState>, stage: LabMaturityStage): boolean {
  switch (stage) {
    case "garage":
      return hasOnlineGpus(state);
    case "cluster":
      return hasModel(state);
    case "model":
      return institutionWorldReviewed(state);
    case "startup":
      return hasServerRack(state) && hasExpandedOpeningFleet(state);
    case "foundation":
      return (
        foundationResearchCommitted(state) &&
        foundationResearchAdvanced(state) &&
        productMilestoneModel(state) !== undefined
      );
    case "product":
      return hasCommercialProof(state);
    case "funding":
      return hasAcceptedFunding(state);
    case "lab":
      return hasAppointedResearcher(state);
    case "institution":
      return hasPressOffice(state) && safetyMilestoneModel(state) !== undefined;
    case "safety":
      return (
        hasSafetyResearchShare(state) &&
        hasCompletedSafetyEvaluation(state) &&
        autonomyMilestoneModel(state) !== undefined
      );
    case "autonomy":
      return (autonomyMilestoneModel(state)?.accessLevel ?? 0) >= 1;
    case "frontier":
      return false;
  }
}

/** Record deliberate opening-chapter interactions in canonical save state. */
export function recordPlayerLabMaturityCommand(
  tx: SimulationTransaction,
  command: GameCommand,
): void {
  const state = tx.read();
  if (
    isProgressiveCampaign(state) &&
    labMaturityStage(state) === "model" &&
    command.kind === "review-rival-race" &&
    command.meta.issuedBy !== "rival" &&
    command.labId === state.run.playerLabId
  ) {
    tx.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab === undefined)
        throw new Error("Progressive campaign player lab is missing");
      if (lab.flags[INSTITUTION_WORLD_REVIEWED_FLAG] === true) return;
      lab.flags[INSTITUTION_WORLD_REVIEWED_FLAG] = true;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: "Chapter 3 rival race reviewed",
        category: "narrative",
        source: { kind: "system", id: "campaign.lab-maturity" },
        relatedIds: ["model", "world"],
      });
    });
    return;
  }
  if (
    isProgressiveCampaign(state) &&
    labMaturityStage(state) === "foundation" &&
    command.kind === "set-gpu-allocation" &&
    command.meta.issuedBy !== "rival" &&
    command.labId === state.run.playerLabId &&
    command.allocation.capabilityBasisPoints >= FOUNDATION_MINIMUM_CAPABILITY_BASIS_POINTS
  ) {
    tx.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab === undefined)
        throw new Error("Progressive campaign player lab is missing");
      if (lab.flags[FOUNDATION_RESEARCH_COMMITTED_FLAG] === true) return;
      lab.flags[FOUNDATION_RESEARCH_COMMITTED_FLAG] = true;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: "Chapter 5 compute committed to capability research",
        category: "narrative",
        source: { kind: "system", id: "campaign.lab-maturity" },
        relatedIds: ["foundation", "research"],
      });
    });
    return;
  }
}

function nextStage(stage: LabMaturityStage): LabMaturityStage | undefined {
  return LAB_MATURITY_STAGES[stageIndex(stage) + 1];
}

function releaseFullGameCashGrant(tx: SimulationTransaction): void {
  const state = tx.read();
  const lab = state.labs[state.run.playerLabId];
  const amount = lab?.flags[FULL_GAME_CASH_GRANT_TARGET];
  if (
    typeof amount !== "number" ||
    amount <= 0 ||
    lab?.flags[FULL_GAME_CASH_GRANT_CLAIMED_FLAG] === true
  ) {
    return;
  }
  applyEffect(
    tx,
    {
      kind: "add-resource",
      subject: { type: "lab", labId: state.run.playerLabId },
      resource: "cash",
      amount,
      financeCategory: "grant",
    },
    { kind: "system", id: "campaign:full-game-backing" },
  );
  tx.update((draft) => {
    const playerLab = draft.labs[draft.run.playerLabId];
    if (playerLab === undefined) {
      throw new Error("Progressive campaign player lab is missing");
    }
    playerLab.flags[FULL_GAME_CASH_GRANT_CLAIMED_FLAG] = true;
  });
}

function objectivesDoneFlag(stage: LabMaturityStage): string {
  return `campaign:lab-maturity:${stage}:objectives-done`;
}

/**
 * Finishing a chapter objective pauses the clock, as finishing the chapter
 * does, so a lab running at 4x is not left burning cash with nothing queued.
 * Objectives already complete when the chapter opens do not pause again.
 */
function pauseOnNewlyCompletedObjectives(
  tx: SimulationTransaction,
  stage: LabMaturityStage,
): void {
  const state = tx.read();
  const checklist = projectLabMaturity(state)?.checklist ?? [];
  const done = checklist.map((item) => (item.complete ? "1" : "0")).join("");
  const recorded = state.labs[state.run.playerLabId]?.flags[objectivesDoneFlag(stage)];
  if (recorded === done) return;
  const newlyComplete =
    typeof recorded === "string"
      ? checklist.filter((item, index) => item.complete && recorded[index] !== "1")
      : [];
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) throw new Error("Progressive campaign player lab is missing");
    lab.flags[objectivesDoneFlag(stage)] = done;
    for (const item of newlyComplete) {
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: `Objective complete: ${item.label}`,
        category: "narrative",
        source: { kind: "system", id: "campaign.lab-maturity" },
        relatedIds: [stage],
      });
    }
  });
  if (newlyComplete.length > 0) tx.requestAutoPause("manual");
}

export function synchronisePlayerLabMaturity(tx: SimulationTransaction): void {
  let state = tx.read();
  if (!isProgressiveCampaign(state)) return;
  const current = labMaturityStage(state);
  if (
    current === "foundation" &&
    typeof state.labs[state.run.playerLabId]?.flags[FOUNDATION_RESEARCH_BASELINE_FLAG] !==
      "number"
  ) {
    tx.update((draft) => {
      const playerLab = draft.labs[draft.run.playerLabId];
      if (playerLab === undefined)
        throw new Error("Progressive campaign player lab is missing");
      playerLab.flags[FOUNDATION_RESEARCH_BASELINE_FLAG] = Object.values(
        playerLab.research.domains,
      ).reduce((total, programme) => total + programme.level, 0);
    });
    state = tx.read();
  }
  // Saves from before random events opened at the institution chapter lack
  // the week they opened; stamp it once rather than count the event cadence
  // from the chapter's start, which fired a guaranteed event on loading.
  if (
    current !== "frontier" &&
    opportunityEventsOpen(state) &&
    typeof state.labs[state.run.playerLabId]?.flags[OPPORTUNITY_EVENTS_OPENED_AT_FLAG] !==
      "number"
  ) {
    tx.update((draft) => {
      const playerLab = draft.labs[draft.run.playerLabId];
      if (playerLab === undefined)
        throw new Error("Progressive campaign player lab is missing");
      playerLab.flags[OPPORTUNITY_EVENTS_OPENED_AT_FLAG] = draft.run.tick;
    });
    state = tx.read();
  }
  pauseOnNewlyCompletedObjectives(tx, current);
  state = tx.read();
  if (!stageComplete(state, current)) return;
  const next = nextStage(current);
  if (next === undefined) return;
  const definition = labMaturityDefinition(next);
  if (current === "startup" && next === "foundation") {
    applyEffect(
      tx,
      {
        kind: "add-modifier",
        subject: { type: "lab", labId: state.run.playerLabId },
        target: "lab.research.capability.output",
        operation: "multiply",
        value: FOUNDATION_RESEARCH_SPRINT_MULTIPLIER,
        durationWeeks: FOUNDATION_RESEARCH_SPRINT_WEEKS,
        tags: ["founding-team-sprint"],
      },
      { kind: "system", id: "campaign:founding-team-research-sprint" },
    );
    // The chapter turns over at the end of a week, after that week's research
    // has already run, so the sprint starts with the next one.
    tx.update((draft) => {
      for (const modifier of Object.values(draft.modifiers)) {
        if (
          modifier.tags?.includes("founding-team-sprint") !== true ||
          modifier.startsAt !== draft.run.tick
        ) {
          continue;
        }
        modifier.startsAt = tick(modifier.startsAt + 1);
        if (modifier.endsAt !== undefined) modifier.endsAt = tick(modifier.endsAt + 1);
      }
    });
  }
  if (current === "product" && hasEarnedProductRevenue(state)) {
    applyEffect(
      tx,
      {
        kind: "add-resource",
        subject: { type: "lab", labId: state.run.playerLabId },
        resource: "aura-spendable",
        amount: PROTOTYPE_TRACTION_AURA_AWARD,
        auraChangeKind: "gain",
        auraCategory: "customer-satisfaction",
      },
      { kind: "system", id: "campaign:prototype-traction" },
    );
  }
  if (next === "frontier") {
    releaseFullGameCashGrant(tx);
  }
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) throw new Error("Progressive campaign player lab is missing");
    lab.flags[LAB_MATURITY_STAGE_FLAG] = next;
    lab.flags[LAB_MATURITY_STAGE_ENTERED_AT_FLAG] = draft.run.tick;
    if (next === OPPORTUNITY_EVENTS_FROM_STAGE) {
      lab.flags[OPPORTUNITY_EVENTS_OPENED_AT_FLAG] = draft.run.tick;
    }
    if (next === "foundation") {
      lab.flags[FOUNDATION_RESEARCH_BASELINE_FLAG] = Object.values(
        lab.research.domains,
      ).reduce((total, programme) => total + programme.level, 0);
    }
    const key = `lab-maturity:${next}`;
    if (!draft.presentationQueue.some((item) => item.key === key)) {
      draft.presentationQueue.push({
        key,
        kind: "lab-maturity-unlock",
        attention: "modal",
        stage: next,
        createdAt: draft.run.tick,
      });
    }
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `${definition.chapter}: ${definition.title}`,
      category: "narrative",
      source: { kind: "system", id: "campaign.lab-maturity" },
      relatedIds: [next],
    });
  });
  tx.requestAutoPause("manual");
}

/**
 * New browser campaigns begin as a literal garage lab. Scenario fixtures,
 * bots, and existing saves remain fully unlocked unless they opt in.
 */
export function createProgressiveNewGame(
  config: NewGameConfig,
  content: CompiledContent,
): GameState {
  const state = structuredClone(createNewGame(config, content)) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Progressive campaign player lab is missing");
  const parentsGarage = content.facilities["base:facility.parents-garage"];
  if (parentsGarage === undefined) {
    throw new Error("Progressive campaign requires Your Parents' Garage");
  }
  lab.finance.cash = cashMillions(
    lab.finance.cash -
      FIRST_MODEL_BOOTSTRAP_RUNWAY_MILLIONS +
      PROGRESSIVE_GARAGE_BOOTSTRAP_RUNWAY_MILLIONS -
      (typeof lab.flags[FULL_GAME_CASH_GRANT_TARGET] === "number"
        ? lab.flags[FULL_GAME_CASH_GRANT_TARGET]
        : 0),
  );
  if (typeof lab.flags[FULL_GAME_CASH_GRANT_TARGET] === "number") {
    lab.flags[FULL_GAME_CASH_GRANT_CLAIMED_FLAG] = false;
  }
  lab.compute.lots = [];
  lab.compute.deliveries = [];
  // The founding location is a literal garage. It is not constructible and is
  // not counted as the later permanent-campus milestone.
  lab.facilities.instances = lab.facilities.instances.filter(
    (facility) => facility.definitionId === "base:facility.parents-garage",
  );
  if (lab.facilities.instances.length === 0) {
    lab.facilities.instances.push({
      definitionId: parentsGarage.id,
      completedAt: state.run.tick,
      modifierIds: [],
    });
  }
  lab.flags[PROGRESSIVE_CAMPAIGN_FLAG] = true;
  lab.flags[LAB_MATURITY_STAGE_FLAG] = "garage";
  lab.flags[LAB_MATURITY_STAGE_ENTERED_AT_FLAG] = state.run.tick;
  state.presentationQueue.push({
    key: "lab-maturity:garage",
    kind: "lab-maturity-unlock",
    attention: "modal",
    stage: "garage",
    createdAt: state.run.tick,
  });
  assertInvariants(state);
  return deepFreeze(state);
}

function requiredFeatureForCommand(kind: GameCommand["kind"]): LabFeature | undefined {
  switch (kind) {
    case "set-gpu-allocation":
    case "buy-gpus":
    case "sell-gpus":
      return "compute";
    case "start-training-run":
      return "models";
    case "start-productisation":
    case "set-model-deployment-policy":
      return "productisation";
    case "start-evaluation":
      return "evaluations";
    // The simulation can surface anomalies, papers, and research branches before
    // their workspaces unlock. Their mandatory modals require a response, so these
    // reactive commands must remain available throughout the progressive campaign.
    case "dismiss-anomaly":
    case "defer-anomaly":
    case "investigate-anomaly":
    case "set-paper-order":
    case "set-warning-order":
    case "choose-generic-advance":
    case "clear-standing-path":
    case "choose-publication-policy":
    // Managing work already ordered belongs to no single workspace.
    case "cancel-project":
    case "move-queued-project":
    case "build-round-the-clock":
      return undefined;
    case "start-fundraising-campaign":
    case "accept-funding-offer":
      return "fundraising";
    case "start-facility-construction":
      return "facilities";
    case "assign-researcher":
    case "recruit-researcher":
    case "submit-retention-offer":
    case "resolve-researcher-ultimatum":
    case "dismiss-researcher":
      return "people";
    case "join-government-programme":
    case "leave-government-programme":
    case "own-up-to-secret":
    case "start-public-works":
    case "start-lobbying-project":
    case "conduct-rival-diplomacy":
    case "review-rival-race":
    case "propose-coalition":
    case "start-coalition-project":
    case "ratify-coalition":
      return "world";
    case "start-agi-component":
    case "set-candidate-access":
    case "isolate-candidate-artifact":
    case "resolve-candidate-incident":
    case "nominate-candidate":
    case "commit-capability-proof":
    case "commit-candidate-safety-response":
    case "configure-candidate-retirement":
    case "transmit-candidate-retirement":
    case "choose-post-retirement-path":
    case "choose-false-dawn-path":
    case "transmit-deployment":
    case "advance-world-waiting":
    case "resolve-pressure-collision":
    case "enter-final-review":
    case "choose-deployment-mode":
    case "resolve-rollout-decision":
    case "resolve-containment-failure":
      return "agi";
    case "set-model-autonomy":
      return "autonomy";
    case "respond-to-decision-event":
      return undefined;
  }
}

export function labMaturityCommandBlocker(
  state: Readonly<GameState>,
  command: GameCommand,
): string | undefined {
  // Rival labs are not on the player's campaign ladder. Trust the target lab's
  // control, never the command's self-declared issuer.
  if (
    !isProgressiveCampaign(state) ||
    ("labId" in command && state.labs[command.labId]?.control === "rival")
  ) {
    return undefined;
  }
  if (
    labMaturityStage(state) === "foundation" &&
    command.kind === "start-training-run" &&
    !foundationResearchAdvanced(state)
  ) {
    return "Advance one capability research programme before training the FC 5 successor.";
  }
  if (
    stageIndex(labMaturityStage(state)) < stageIndex("lab") &&
    command.kind === "start-facility-construction" &&
    command.definitionId !== SERVER_RACK_FACILITY_ID
  ) {
    return "Optional facilities unlock after the first funding round. Build the Server Rack first.";
  }
  if (
    command.kind === "set-gpu-allocation" &&
    command.allocation.servingFleetShareBasisPoints > 0 &&
    !labFeatureUnlocked(state, "productisation")
  ) {
    return "Serving becomes relevant when a Frontier Capability 5 model unlocks productisation.";
  }
  if (labMaturityStage(state) === "product") {
    if (
      command.kind === "set-model-deployment-policy" &&
      (command.policy === "internal-only" || command.policy === "weights-release")
    ) {
      return "The opening launch must use managed access so the lab can earn its first revenue. Choose Guarded API or Open API; internal and weights-only releases become available afterwards.";
    }
  }
  const feature = requiredFeatureForCommand(command.kind);
  if (feature === undefined || labFeatureUnlocked(state, feature)) return undefined;
  const current = labMaturityDefinition(labMaturityStage(state));
  return `This system is not available yet. Current objective: ${current.directive}`;
}

export interface LabMaturityChecklistItem {
  readonly label: string;
  readonly complete: boolean;
  /** The page where it is done. Absent when there is nothing to do but wait. */
  readonly where?: LabDashboardSection | "fundraising";
}

export interface LabMaturityViewData extends LabMaturityStageDefinition {
  readonly ordinal: number;
  readonly total: number;
  readonly checklist: readonly LabMaturityChecklistItem[];
  readonly complete: boolean;
  readonly safetyResearchUnlocked: boolean;
  /**
   * Random decision events can fire (from the institution chapter), so the
   * Lab feed, where a deferred decision waits, must be on screen.
   */
  readonly decisionEventsOpen: boolean;
  /**
   * The Overview reminder persists throughout onboarding, then leaves the
   * dashboard two weeks after the full game opens. The maturity projection
   * itself remains available because it also drives department visibility.
   */
  readonly showOverviewPanel: boolean;
  /**
   * The opening family credit line lets required chapter actions take cash
   * below zero. Say so, and say that the first round converts the overdraft.
   */
  readonly openingCreditNote?: string;
}

export function projectLabMaturity(
  state: Readonly<GameState>,
): LabMaturityViewData | undefined {
  if (!isProgressiveCampaign(state)) return undefined;
  const stage = labMaturityStage(state);
  const definition = labMaturityDefinition(stage);
  const lab = state.labs[state.run.playerLabId];
  const enteredAt = lab?.flags[LAB_MATURITY_STAGE_ENTERED_AT_FLAG];
  const showOverviewPanel =
    stage !== "frontier" ||
    (typeof enteredAt === "number" && state.run.tick - enteredAt < 2);
  const currentModelIds = lab?.models.modelIds ?? [];
  const evaluated = hasCompletedSafetyEvaluation(state);
  const productised = currentModelIds.some((modelId) =>
    Object.values(state.models[modelId]?.deployment.productisationRuns ?? {}).some(
      (count) => count > 0,
    ),
  );
  const serving = Object.values(lab?.market.segments ?? {}).some(
    (segment) =>
      segment.accruedRevenueMillions > 0 || segment.lastCycleRevenueMillions > 0,
  );
  const employed = Object.values(state.researchers).some(
    (researcher) =>
      researcher.employerLabId === state.run.playerLabId &&
      researcher.status === "employed",
  );
  const appointed = hasAppointedResearcher(state);
  const checklist: readonly LabMaturityChecklistItem[] = (() => {
    switch (stage) {
      case "garage":
        return [
          {
            label:
              (lab?.compute.deliveries.length ?? 0) > 0
                ? "First GPU delivery is in transit"
                : "Order the first GPU block",
            complete: (lab?.compute.deliveries.length ?? 0) > 0 || hasOnlineGpus(state),
            where: "compute",
          },
          { label: "Bring the first cluster online", complete: hasOnlineGpus(state) },
        ];
      case "cluster":
        return [
          {
            label: "Complete the first prototype training run (FC below 5)",
            complete: hasModel(state),
            where: "models",
          },
        ];
      case "model":
        return [
          {
            label: "Open World and inspect the rival race",
            complete: institutionWorldReviewed(state),
            where: "world",
          },
        ];
      case "startup":
        return [
          {
            label: "Build the Server Rack",
            complete: hasServerRack(state),
            where: "facilities",
          },
          {
            label:
              onlineGpuCount(state) >= EXPANDED_OPENING_FLEET_GPUS
                ? "Expanded GPU fleet is online"
                : "Fill the Server Rack to 4,000 GPUs and let them arrive",
            complete: hasExpandedOpeningFleet(state),
            where: "compute",
          },
        ];
      case "foundation":
        return [
          {
            label: `On Research, give Broad Capability Research at least ${String(FOUNDATION_MINIMUM_CAPABILITY_BASIS_POINTS / 100)}%`,
            complete: foundationResearchCommitted(state),
            where: "research",
          },
          {
            label: "Advance one capability research programme by a level",
            complete: foundationResearchAdvanced(state),
            where: "research",
          },
          {
            label: `Train a newly authorised successor with Frontier Capability ${String(PROGRESSIVE_PRODUCT_CAPABILITY)}+`,
            complete: productMilestoneModel(state) !== undefined,
            where: "models",
          },
        ];
      case "product":
        return [
          { label: "Prepare and launch a model", complete: productised, where: "models" },
          {
            label: "Allocate GPUs to serving and earn product revenue",
            complete: serving,
            where: "compute",
          },
        ];
      case "funding":
        return [
          {
            label: everyOfferLapsed(state)
              ? "Raise money again: nobody answered the last offers in time"
              : "Complete a fundraising campaign",
            complete: Object.values(state.fundraising.offers).some(
              ({ labId, status }) =>
                labId === state.run.playerLabId && status !== "expired",
            ),
            // A window of its own. The page with the accounts has no button for it.
            where: "fundraising",
          },
          {
            label: "Accept an investment offer",
            complete: hasAcceptedFunding(state),
            where: "fundraising",
          },
        ];
      case "lab":
        return [
          { label: "Recruit a star researcher", complete: employed, where: "people" },
          { label: "Appoint a workstream lead", complete: appointed, where: "people" },
        ];
      case "institution":
        return [
          {
            label: "Build the Press Office for +1 Aura every 4 weeks",
            complete: hasPressOffice(state),
            where: "facilities",
          },
          {
            label: `Scale the lab as needed, then train a newly authorised successor with Frontier Capability ${String(PROGRESSIVE_SAFETY_CAPABILITY)}+`,
            complete: safetyMilestoneModel(state) !== undefined,
            where: "models",
          },
        ];
      case "safety":
        return [
          {
            label: "Give safety research at least 30% of R&D compute",
            complete: hasSafetyResearchShare(state),
            where: "research",
          },
          {
            label: "Complete a safety evaluation",
            complete: evaluated,
            where: "evaluations",
          },
          {
            label: `Scale as needed, then train a newly authorised successor with Frontier Capability ${String(PROGRESSIVE_AUTONOMY_CAPABILITY)}+`,
            complete: autonomyMilestoneModel(state) !== undefined,
            where: "models",
          },
        ];
      case "autonomy": {
        const successor = autonomyMilestoneModel(state);
        return [
          {
            label:
              "In AGI & RSI, grant the successor Access Level 1 · Fixed evaluation sandbox",
            complete: (successor?.accessLevel ?? 0) >= 1,
            where: "agi",
          },
        ];
      }
      case "frontier":
        return [{ label: "The full strategic game is open", complete: true }];
    }
  })();
  const overdraft = lab === undefined ? 0 : Math.max(0, 0 - Number(lab.finance.cash));
  return {
    ...definition,
    ordinal: stageIndex(stage) + 1,
    total: LAB_MATURITY_STAGES.length,
    checklist,
    complete: stage === "frontier",
    safetyResearchUnlocked: stageIndex(stage) >= stageIndex("foundation"),
    decisionEventsOpen: opportunityEventsOpen(state),
    showOverviewPanel,
    ...(overdraft > 0 && !hasAcceptedFunding(state)
      ? {
          openingCreditNote: `Family credit line drawn: ${formatValuation(overdraft)}. It converts into your parents' stake when your first funding round closes in Chapter 7.`,
        }
      : {}),
  };
}
