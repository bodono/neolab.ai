import {
  eventOutcomeTextKey,
  contentId,
  type CompiledContent,
  type ContentId,
  type EventDefinition,
  type EventEffectDefinition,
  type EventLikelihoodLabel,
  type EventMemoryDefinition,
} from "@neolab/content-schema";
import { eventCashMultiplier, scaleEventCash } from "./event-cash.ts";
import { governmentInterventionTriggerKey } from "./government-intervention-lifecycle.ts";
import {
  eventHasRunOutOfWords,
  eventOptionWording,
  eventWording,
} from "./event-wording.ts";
import { gambleSettles, isGamble, type EventGambleResult } from "./gamble-results.ts";
import { isShownEffect, shownEventEffect } from "./shown-effect.ts";
import { effectAsItLands } from "./finished-research.ts";
import { withAuraGainsTogether } from "./full-scores.ts";
import { eventHasSpentOption } from "./spent-gains.ts";

import { cannotPay } from "../finance/affordability.ts";
import { applyEffects } from "../engine/effect-executor.ts";
import type { DeepMutable } from "../engine/draft.ts";
import { evaluatePredicate, readMetric } from "../engine/predicates.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { forecastFinance } from "../finance/finance.ts";
import { savingsCover } from "../finance/savings.ts";
import type { Effect } from "../model/effects.ts";
import type { CommandId, EventInstanceId, ModelId, ResearcherId } from "../model/ids.ts";
import type {
  DecisionMemory,
  DecisionMemorySubject,
  EventInstanceState,
  EventOutcomeCommitmentState,
  EventTokenValue,
  GameState,
} from "../model/state.ts";
import { fraction, tick } from "../model/units.ts";
import { rivalDeploymentCrisisStageAt } from "../rivals/candidate-forecast.ts";
import { randomKey } from "../random/key.ts";
import { RandomOracleV1, type RandomOracle } from "../random/oracle.ts";
import {
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";
import { setCandidateAccess } from "../endgame/access.ts";
import { waitDecisionKey } from "../endgame/nomination-wait.ts";
import { pauseTalksKey } from "../endgame/pause-talks.ts";
import {
  isProgressiveCampaign,
  isProgressiveOpeningProtected,
  LAB_MATURITY_STAGE_ENTERED_AT_FLAG,
  OPPORTUNITY_EVENTS_OPENED_AT_FLAG,
  opportunityEventsOpen,
} from "../campaign/lab-maturity.ts";
import {
  CANDIDATE_DECLARATION_OPTION_IDS,
  AGI_CLAUSE_CONVENE_OPTION_ID,
  AGI_CLAUSE_EVENT_ID,
  CANDIDATE_PANEL_REVIEW_FLAG,
  CANDIDATE_PROOF_OPENING_DURATION_FLAG,
  PANEL_REVIEW_WEEKS,
  firstProofStillToCome,
} from "../endgame/opening-posture.ts";
import {
  officeName,
  officeOptionBlockers,
  officeVisitOccurrence,
  settleOfficeFlags,
} from "../politics/office.ts";
import { pactOccurrence, settlePact } from "../politics/pact.ts";
import { contractPaysThisWeek } from "../politics/politics.ts";
import {
  SECRET_TAG,
  discoveryBehindSecret,
  settleWhistleblowing,
  whistleblowerOccurrence,
} from "../politics/whistleblowers.ts";
import { lateFindOccurrence } from "../models/autonomy-late-finds.ts";
import { releaseKeptDiscovery } from "../research/papers.ts";
import {
  HOMECOMING_EVENT_ID,
  HOMECOMING_WELCOME_OPTION_ID,
  homecomingOccurrences,
  homecomingResearcherId,
} from "../researchers/coming-home.ts";
import { acceptUltimatumSettlement } from "../researchers/people.ts";
import { rejoinLab } from "../researchers/talent-market.ts";
import { formatEventMessage } from "./message-format.ts";
import {
  eventResearcherId,
  researcherEventEligible,
} from "./researcher-event-lifecycle.ts";
import {
  RESEARCHER_ULTIMATUM_EVENT_ID,
  researcherUltimatumEventBlockers,
} from "./researcher-ultimatum-lifecycle.ts";

/*
 * Ordinary decision events fill the quiet. The chance used to follow only the
 * last ordinary event, at a rate set when there were 38 of them. With ten times
 * as many written, half of all weeks fell in stretches of five months or more
 * without one decision, and then two or three windows could open in one week.
 *
 * So the chance follows the last decision or warning of any kind: none for a
 * few weeks, a small one after that, and a fast rise once a season has nearly
 * gone by. That gives about fifty ordinary events in a 900-week run.
 */
/** Nothing ordinary comes this soon after a decision, a warning or a new model. */
const BREATHER_WEEKS = 3;
const BASE_OPPORTUNITY_CHANCE = 0.015;
const QUIET_START_WEEKS = 8;
const QUIET_WEEKLY_STEP = 0.03;
/** After this many quiet weeks the next event is certain. */
export const LONGEST_QUIET_WEEKS = 16;
/** A busy lab still gets an ordinary event within this many weeks of the last. */
const LONGEST_WAIT_WEEKS = 40;
/**
 * How often an opportunity goes to a researcher's personal event when one is
 * waiting. A fixed share, rather than large weights, keeps it steady however
 * many researchers or other events there are. The variety rule still applies,
 * so personal events are at most one opportunity in three.
 */
const RESEARCHER_EVENT_SHARE = 0.75;
/**
 * How often an opportunity that is not personal goes to a rival leader's offer
 * when one is waiting. Offers share a year-long cooldown, so this gives a
 * normal game two or three of them.
 */
const LEADER_OFFER_SHARE = 0.2;
/**
 * How often an opportunity that is not personal goes to an event that only the
 * player's own lab has, when one is waiting. Each lab has just a few, and a
 * pool this size would bury them. They share a year-long cooldown.
 */
const OWN_LAB_EVENT_SHARE = 0.3;
/**
 * How often an opportunity that is not personal goes to an event about spare money,
 * when the lab has more than it needs. They share a year-long cooldown, so a rich
 * lab decides what its money is for about once a year.
 */
const SPARE_MONEY_EVENT_SHARE = 0.5;
/**
 * How often a storyline takes an opportunity when it has something waiting: the
 * due follow-up of an answered event, or an eligible event tagged as the
 * opener of a storyline, which a pool this size would otherwise bury. Kept low
 * enough that the ordinary late-game events still get most opportunities.
 */
const STORYLINE_SHARE = 1 / 3;
const STORYLINE_TAG = "storyline";
/** How long a rival's new candidate still counts as news for the warning event. */
const RIVAL_CANDIDATE_NEWS_WEEKS = 4;
const STORYLINE_OPENER_TAG = "storyline-opener";
const CANDIDATE_DECLARATION_EVENT_ID = contentId(
  "base:event.endgame.candidate-declaration",
);
const SEVERITY_PRIORITY: Readonly<Record<EventDefinition["severity"], number>> = {
  feed: 0,
  decision: 10,
  urgent: 50,
  critical: 100,
};

export interface TriggerCandidate {
  readonly definitionId: ContentId;
  readonly priority: number;
  readonly triggerKey: string;
  readonly tokens: Readonly<Record<string, EventTokenValue>>;
}

export interface WeightedEventCandidate {
  readonly definitionId: ContentId;
  readonly category: EventDefinition["category"];
  readonly weight: number;
  readonly stateMultiplier: number;
}

export interface EventOptionPreview {
  readonly instanceId: EventInstanceId;
  readonly optionId: string;
  readonly labelKey: string;
  readonly previewKey: string;
  readonly enabled: boolean;
  readonly blockers: readonly string[];
  readonly knownCosts: readonly EventEffectDefinition[];
  /** Deterministic effects applied immediately after the option is chosen. */
  readonly immediateEffects: readonly EventEffectDefinition[];
  readonly uncertainty: "none" | "precommitted-checks";
  readonly checkCount: number;
  /** The authored odds in words. The exact chances and the rolled result stay hidden. */
  readonly likelihoodPromises: readonly {
    readonly checkId: string;
    readonly label: EventLikelihoodLabel;
  }[];
  readonly stakes: readonly EventGambleStakes[];
  readonly confirmationRequired: boolean;
}

/** What each way a gamble can go would change, so that the player knows what they bet. */
export interface EventGambleStakes {
  readonly checkId: string;
  /** False when the consequences come later, and keep to themselves until then. */
  readonly settled: boolean;
  readonly well: readonly EventEffectDefinition[];
  readonly badly: readonly EventEffectDefinition[];
}

export interface EventResolution {
  readonly instanceId: EventInstanceId;
  readonly optionId: string;
  readonly kind: "player" | "default";
  readonly outcomeIds: readonly string[];
}

interface InstantiateOptions {
  readonly source: "opportunity" | "mandatory";
  readonly triggerKey?: string;
  readonly priorityBonus?: number;
  readonly tokens?: Readonly<Record<string, EventTokenValue>>;
}

function definitionIds(content: CompiledContent): readonly ContentId[] {
  return content.events.orderedIds.length > 0
    ? content.events.orderedIds
    : (Object.keys(content.events.definitions).sort() as ContentId[]);
}

function requireDefinition(
  content: CompiledContent,
  definitionId: ContentId,
): EventDefinition {
  const definition = content.events.definitions[definitionId];
  if (definition === undefined)
    throw new Error(`Unknown event definition ${definitionId}`);
  return definition;
}

/** Log summaries read and interpolate authored copy so later views remain readable. */
function eventCopy(
  content: CompiledContent,
  key: string,
  tokens: Readonly<Record<string, EventTokenValue>>,
): string {
  return formatEventMessage(
    content.copy.messages[key] ?? key,
    tokens,
    content.copy.locale,
  );
}

function phaseMatches(state: Readonly<GameState>, definition: EventDefinition): boolean {
  return definition.phase === "any" || definition.phase === state.run.phase;
}

/**
 * The progressive chapters are a protected opening, not a second event
 * economy. Mandatory authored decisions stay dormant until the player reaches
 * the fully unlocked frontier. Random offers open earlier, at the institution
 * chapter, once the onboarding's own costs are behind the lab; held to the
 * frontier they left a guided player only a handful of early-era events.
 */
function authoredEventsUnlocked(
  state: Readonly<GameState>,
  definition: EventDefinition,
): boolean {
  // The government's office opens with the institution chapter, like random
  // decisions; every other mandatory event waits for the full game.
  return definition.trigger.kind === "opportunity" ||
    definition.trigger.detector.startsWith("government-")
    ? opportunityEventsOpen(state)
    : !isProgressiveOpeningProtected(state);
}

function hasUnresolvedDefinition(
  state: Readonly<GameState>,
  definitionId: ContentId,
): boolean {
  return Object.values(state.eventInstances).some(
    (instance) =>
      instance.definitionId === definitionId && instance.status === "unresolved",
  );
}

function commonEligibility(
  state: Readonly<GameState>,
  definition: EventDefinition,
  allowParallelDefinition = false,
  ignoreCooldown = false,
): boolean {
  if (!authoredEventsUnlocked(state, definition)) return false;
  if (!phaseMatches(state, definition)) return false;
  if (!researcherEventEligible(state, definition)) return false;
  // The Deployment Crisis owns the player's attention. Random opportunities
  // wait until it ends; mandatory events (runway, government, autonomy) and
  // the crisis's own endgame events still fire.
  if (
    definition.trigger.kind === "opportunity" &&
    definition.category !== "endgame" &&
    state.endgame.stage !== "inactive"
  ) {
    return false;
  }
  if (!evaluatePredicate(state, definition.prerequisites)) return false;
  if (
    definition.exclusions !== undefined &&
    evaluatePredicate(state, definition.exclusions)
  ) {
    return false;
  }
  if (
    !ignoreCooldown &&
    (state.world.eventCooldowns[definition.cooldown.group] ?? 0) > state.run.tick
  ) {
    return false;
  }
  if (
    definition.unique &&
    Object.values(state.eventInstances).some(
      (instance) => instance.definitionId === definition.id,
    )
  ) {
    return false;
  }
  if (eventHasRunOutOfWords(state, definition)) return false;
  if (!allowParallelDefinition && hasUnresolvedDefinition(state, definition.id)) {
    return false;
  }
  return definition.options.some((option) =>
    evaluatePredicate(state, option.requirements),
  );
}

/**
 * What the variety rule counts as "the same kind of event". Personal events
 * are filed under people but count apart from it: otherwise, being frequent,
 * they would keep the ordinary people events from ever appearing. Each
 * storyline event is a kind of its own: it neither waits for the rule nor
 * pushes out ordinary events of its category.
 */
function varietyGroup(definition: EventDefinition): string {
  if (eventResearcherId(definition) !== undefined) return "personal";
  if (definition.telemetryTags.includes(STORYLINE_TAG)) return definition.id;
  if (definition.labId !== undefined) return "own-lab";
  return definition.leaderId === undefined ? definition.category : "leader-offer";
}

/** Whether the player runs the lab that this event belongs to. True for any other event. */
function ownLabEventEligible(
  state: Readonly<GameState>,
  definition: EventDefinition,
): boolean {
  return (
    definition.labId === undefined ||
    state.labs[state.run.playerLabId]?.definitionId === definition.labId
  );
}

/** Whether an incoming offer's leader runs a rival lab. True for any other event. */
function leaderOfferEligible(
  content: CompiledContent,
  rivalLabDefinitionIds: ReadonlySet<ContentId>,
  definition: EventDefinition,
): boolean {
  if (definition.leaderId === undefined) return true;
  const labId = content.leaders[definition.leaderId]?.labId;
  return labId !== undefined && rivalLabDefinitionIds.has(labId);
}

function recentOpportunityGroups(
  state: Readonly<GameState>,
  content: CompiledContent,
): ReadonlySet<string> {
  const groups = Object.values(state.eventInstances)
    .filter((instance) => instance.source === "opportunity")
    .sort(
      (left, right) => right.createdAt - left.createdAt || (left.id < right.id ? -1 : 1),
    )
    .slice(0, 2)
    .flatMap((instance) => {
      const definition = content.events.definitions[instance.definitionId];
      return definition === undefined ? [] : [varietyGroup(definition)];
    });
  return new Set(groups);
}

/** The week in which each of these last happened to the player; undefined for never. */
function latestWeeks(state: Readonly<GameState>): {
  readonly ordinary: number | undefined;
  /** A decision of any kind or a warning about one of the lab's own models. */
  readonly window: number | undefined;
  readonly model: number | undefined;
} {
  const latest = (weeks: readonly number[]): number | undefined =>
    weeks.length === 0 ? undefined : Math.max(...weeks);
  const playerLabId = state.run.playerLabId;
  const instances = Object.values(state.eventInstances);
  return {
    ordinary: latest(
      instances
        .filter((instance) => instance.source === "opportunity")
        .map((instance) => instance.createdAt),
    ),
    window: latest([
      ...instances.map((instance) => instance.createdAt),
      ...Object.values(state.anomalies)
        .filter((anomaly) => anomaly.ownerLabId === playerLabId)
        .map((anomaly) => anomaly.createdAt),
    ]),
    model: latest(
      Object.values(state.models)
        .filter((model) => model.ownerLabId === playerLabId)
        .map((model) => model.trainedAt),
    ),
  };
}

/** GDD 43.3: how likely an ordinary event is this week, from 0 to 1. */
export function calculateOpportunityChance(state: Readonly<GameState>): number {
  const playerLab = state.labs[state.run.playerLabId];
  // A guided game's cadence starts when random events open, not at week 0, so
  // the guarantee does not fire the moment they do. Saves from before the flag
  // fall back to the current chapter's entry week.
  const openedAt = isProgressiveCampaign(state)
    ? (playerLab?.flags[OPPORTUNITY_EVENTS_OPENED_AT_FLAG] ??
      playerLab?.flags[LAB_MATURITY_STAGE_ENTERED_AT_FLAG])
    : undefined;
  const cadenceStart = typeof openedAt === "number" ? openedAt : 0;
  const since = (week: number | undefined): number =>
    state.run.tick - Math.max(week ?? cadenceStart, cadenceStart);
  const latest = latestWeeks(state);
  const quietWeeks = since(latest.window);
  if (Math.min(quietWeeks, since(latest.model)) < BREATHER_WEEKS) return 0;
  if (quietWeeks >= LONGEST_QUIET_WEEKS || since(latest.ordinary) >= LONGEST_WAIT_WEEKS) {
    return 1;
  }
  return (
    BASE_OPPORTUNITY_CHANCE +
    Math.max(0, quietWeeks - QUIET_START_WEEKS) * QUIET_WEEKLY_STEP
  );
}

/** Eligible opportunity events in stable weighted-selection order. */
export function listEligibleEventDefinitions(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly WeightedEventCandidate[] {
  const recentGroups = recentOpportunityGroups(state, content);
  const rivalLabDefinitionIds = new Set(
    Object.values(state.world.rivals).map((rival) => rival.labDefinitionId),
  );
  const hasSpareMoney = savingsCover(state, content, state.run.playerLabId) > 1;
  const candidates: WeightedEventCandidate[] = [];
  const suppressed: WeightedEventCandidate[] = [];
  for (const definitionId of definitionIds(content)) {
    const definition = content.events.definitions[definitionId];
    if (
      definition === undefined ||
      definition.trigger.kind !== "opportunity" ||
      !commonEligibility(state, definition) ||
      (definition.cashScaling === "savings" && !hasSpareMoney) ||
      !ownLabEventEligible(state, definition) ||
      !leaderOfferEligible(content, rivalLabDefinitionIds, definition) ||
      // A story is told to its end, whatever its answers are still worth.
      (!definition.telemetryTags.includes(STORYLINE_TAG) &&
        eventHasSpentOption(state, content, definition))
    ) {
      continue;
    }
    const stateMultiplier = definition.weightModifiers.reduce(
      (product, modifier) =>
        evaluatePredicate(state, modifier.predicate)
          ? product * modifier.multiplier
          : product,
      1,
    );
    const weight = definition.baseWeight * stateMultiplier;
    if (!Number.isFinite(weight) || weight <= 0) continue;
    const candidate = {
      definitionId,
      category: definition.category,
      weight,
      stateMultiplier,
    };
    if (recentGroups.has(varietyGroup(definition)) && stateMultiplier < 3) {
      suppressed.push(candidate);
      continue;
    }
    candidates.push(candidate);
  }
  // Category suppression exists for variety, not to starve the pool. When
  // every eligible event sits in a recent category, fall back to them so the
  // pity timer's guarantee (GDD 43.3) still holds. Without this, a pool whose
  // random events shared one category fell silent after its first event.
  const pool = candidates.length > 0 ? candidates : suppressed;
  return pool.sort((left, right) =>
    left.definitionId < right.definitionId
      ? -1
      : left.definitionId > right.definitionId
        ? 1
        : 0,
  );
}

function baseTokens(
  state: Readonly<GameState>,
  content: CompiledContent,
  definition: EventDefinition,
): Readonly<Record<string, EventTokenValue>> {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Event token binding: player lab missing");
  const labDefinition = content.labs[lab.definitionId];
  const leaderDefinition = Object.values(content.leaders).find(
    (leader) => leader.labId === lab.definitionId,
  );
  const tokens: Record<string, EventTokenValue> = {};
  for (const binding of definition.tokenBindings) {
    switch (binding.source) {
      case "player-lab-name":
        tokens[binding.token] = labDefinition?.displayName ?? lab.definitionId;
        break;
      case "player-leader-name":
        tokens[binding.token] = leaderDefinition?.displayName ?? "Lab leadership";
        break;
      case "player-ai-name":
        tokens[binding.token] = leaderDefinition?.aiFamily ?? "the model";
        break;
      case "calendar-year":
        tokens[binding.token] = state.run.calendar.year;
        break;
      case "trigger-text":
      case "trigger-number":
        // Mandatory detectors inject these values at instantiation. Keeping
        // them in the binding list lets the compiler type-check copy without
        // fabricating a placeholder value here.
        break;
    }
  }
  return tokens;
}

function precommitOutcomes(
  definition: EventDefinition,
  instanceId: EventInstanceId,
  oracle: RandomOracle,
): readonly EventOutcomeCommitmentState[] {
  const commitments: EventOutcomeCommitmentState[] = [];
  for (const option of definition.options) {
    for (const check of option.checks) {
      const draw = oracle.uniform(
        randomKey(
          "event-option",
          instanceId,
          definition.id,
          String(definition.version),
          option.id,
          check.id,
        ),
      );
      const outcome = check.outcomes.find(
        (candidate) =>
          draw >= candidate.minimumInclusive && draw < candidate.maximumExclusive,
      );
      if (outcome === undefined) {
        throw new Error(
          `${definition.id}/${option.id}/${check.id} does not cover draw ${String(draw)}`,
        );
      }
      commitments.push({
        optionId: option.id,
        checkId: check.id,
        draw: fraction(draw),
        outcomeId: outcome.id,
      });
    }
  }
  return commitments;
}

/**
 * Evidence shows the same effective safety numbers as every other screen. The
 * conditions that decide whether an event fires read the lab's own practical
 * control and security, before its buildings and research.
 */
export function readShownMetric(
  state: GameState,
  metric: Parameters<typeof readMetric>[1],
): number {
  switch (metric) {
    case "player.safety.practicalControl":
      return effectivePracticalControlStrength(state);
    case "player.safety.securityPosture":
      return effectiveSecurityPosture(state);
    default:
      return readMetric(state, metric);
  }
}

export function instantiateEvent(
  tx: SimulationTransaction,
  content: CompiledContent,
  definitionId: ContentId,
  options: InstantiateOptions,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): EventInstanceId {
  const state = tx.read();
  const definition = requireDefinition(content, definitionId);
  if (
    !commonEligibility(
      state,
      definition,
      options.source === "mandatory",
      options.source === "mandatory",
    )
  ) {
    throw new Error(`Event ${definitionId} is not currently eligible`);
  }
  if (
    options.triggerKey !== undefined &&
    Object.values(state.eventInstances).some(
      (instance) =>
        instance.definitionId === definitionId &&
        instance.triggerKey === options.triggerKey,
    )
  ) {
    throw new Error(`Mandatory trigger ${options.triggerKey} was already instantiated`);
  }
  const instanceId = tx.allocateId("event", "world") as EventInstanceId;
  const enabledOptionIds = definition.options
    .filter((option) => evaluatePredicate(state, option.requirements))
    .map((option) => option.id);
  if (enabledOptionIds.length === 0) {
    throw new Error(`Event ${definitionId} has no enabled option`);
  }
  const semanticRoot = [
    "event-root-v1",
    instanceId,
    definition.id,
    String(definition.version),
  ].join("/");
  const instance: EventInstanceState = {
    id: instanceId,
    definitionId,
    definitionVersion: definition.version,
    createdAt: state.run.tick,
    ...(definition.severity === "critical" || definition.expiryWeeks === undefined
      ? {}
      : { expiresAt: tick(state.run.tick + definition.expiryWeeks) }),
    status: "unresolved",
    source: options.source,
    ...(options.triggerKey === undefined ? {} : { triggerKey: options.triggerKey }),
    priority: SEVERITY_PRIORITY[definition.severity] + (options.priorityBonus ?? 0),
    tokens: {
      ...baseTokens(state, content, definition),
      ...(options.tokens ?? {}),
    },
    evidenceSnapshot: definition.evidence.map((line) => ({
      textKey: line.textKey,
      ...(line.metric === undefined
        ? {}
        : { metric: line.metric, value: readShownMetric(state, line.metric) }),
    })),
    enabledOptionIds,
    randomRoot: {
      version: 1,
      semanticRoot,
      outcomes: precommitOutcomes(definition, instanceId, oracle),
    },
  };
  tx.update((draft) => {
    draft.eventInstances[instanceId] = structuredClone(
      instance,
    ) as DeepMutable<EventInstanceState>;
    draft.world.eventCooldowns[definition.cooldown.group] = tick(
      draft.run.tick + definition.cooldown.weeks,
    );
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `Event opened: ${eventCopy(content, eventWording(state, definition, instance).titleKey, instance.tokens)}.`,
      category: "event-opened",
      source: { kind: "event", id: instanceId },
      relatedIds: [instanceId, definition.id],
    });
  });
  tx.emit({
    kind: "decision-event-instantiated",
    instanceId,
    definitionId,
    severity: definition.severity,
    source: options.source,
  });
  if (definition.severity === "critical") tx.requestAutoPause("critical-event");
  else if (definition.severity === "urgent") tx.requestAutoPause("urgent-event");
  return instanceId;
}

/**
 * One occurrence opens one event. Several variants can share a detector and
 * occurrence key (the three reporting variants, say, all key on one
 * government intervention), so matching on the definition as well let two
 * variants open for the same letter and both charge their costs.
 */
function triggerHandled(
  state: Readonly<GameState>,
  _definitionId: ContentId,
  triggerKey: string,
): boolean {
  return Object.values(state.eventInstances).some(
    (instance) => instance.triggerKey === triggerKey,
  );
}

function activeFormalPlayerCandidate(state: Readonly<GameState>) {
  if (
    state.endgame.stage === "inactive" ||
    state.endgame.stage === "candidate-activation"
  ) {
    return undefined;
  }
  const model = state.models[state.endgame.candidateModelId];
  return model?.ownerLabId === state.run.playerLabId &&
    model.candidateArtifact?.lifecycle === "formal-candidate"
    ? model
    : undefined;
}

function formalCandidateDeclarationOccurrence(state: Readonly<GameState>) {
  const activeModel = activeFormalPlayerCandidate(state);
  if (
    activeModel === undefined ||
    state.endgame.stage === "inactive" ||
    state.endgame.stage === "candidate-activation"
  ) {
    return undefined;
  }
  const entryCandidate = state.endgame.startSnapshot.candidate;
  return {
    activeModelId: activeModel.id,
    triggerKey: `agi-candidate:${entryCandidate.modelId}:entry:${String(state.endgame.crisisStartedAt)}`,
    tokens: {
      MODEL_NAME: entryCandidate.displayName,
      MODEL_ID: entryCandidate.modelId,
    },
  } as const;
}

function mandatoryOccurrences(
  state: Readonly<GameState>,
  content: CompiledContent,
  definition: EventDefinition,
): readonly Omit<TriggerCandidate, "definitionId" | "priority">[] {
  if (definition.trigger.kind !== "mandatory") return [];
  switch (definition.trigger.detector) {
    case "critical-runway": {
      const runway = forecastFinance(state, content, state.run.playerLabId).runway;
      // One event per runway episode, not one per run: the key carries the
      // week the episode began (see trackCriticalRunwayEpisode).
      const since = state.labs[state.run.playerLabId]?.flags[CRITICAL_RUNWAY_SINCE_FLAG];
      return runway.band === "critical" && !contractPaysThisWeek(state, content)
        ? [
            {
              triggerKey: `critical-runway:${String(typeof since === "number" ? since : state.run.tick)}`,
              tokens: {},
            },
          ]
        : [];
    }
    case "researcher-ultimatum":
      return Object.values(state.researchers)
        .filter((researcher) => researcher.ultimatum?.status === "pending")
        .sort((left, right) => (left.id < right.id ? -1 : 1))
        .map((researcher) => ({
          triggerKey: `researcher-ultimatum:${researcher.ultimatum?.id ?? researcher.id}`,
          tokens: {
            RESEARCHER:
              content.researchers.definitions[researcher.definitionId]?.displayName ??
              researcher.id,
            RESEARCHER_ID: researcher.id,
            ULTIMATUM_ID: researcher.ultimatum?.id ?? researcher.id,
          },
        }));
    case "researcher-homecoming":
      return homecomingOccurrences(state, content);
    case "agi-candidate": {
      const occurrence = formalCandidateDeclarationOccurrence(state);
      return occurrence === undefined
        ? []
        : [
            {
              triggerKey: occurrence.triggerKey,
              tokens: occurrence.tokens,
            },
          ];
    }
    case "agi-clause": {
      const occurrence = formalCandidateDeclarationOccurrence(state);
      return occurrence === undefined
        ? []
        : [
            {
              triggerKey: `agi-clause:${occurrence.triggerKey}`,
              tokens: occurrence.tokens,
            },
          ];
    }
    case "rival-candidate": {
      // One strategic warning per wave of rival candidates, not one per
      // laboratory: rivals often start their countdowns weeks apart, and three
      // urgent warnings in a month each asked the same question. A rival is
      // announced once, and only while its candidate is news. Every candidate also
      // gets its own race window the week it appears, so a warning held back by the
      // cooldown would say "may be close" months after the player was told.
      const announced = new Set<string>();
      for (const instance of Object.values(state.eventInstances)) {
        if (instance.definitionId !== definition.id) continue;
        for (const labId of String(instance.tokens["RIVAL_LAB_ID"] ?? "").split(",")) {
          if (labId !== "") announced.add(labId);
        }
      }
      const rivals = Object.values(state.world.rivals)
        .filter(
          (strategy) =>
            strategy.candidateCountdown?.status === "active" &&
            state.run.tick - strategy.candidateCountdown.startedAt <=
              RIVAL_CANDIDATE_NEWS_WEEKS &&
            !announced.has(strategy.labId),
        )
        .sort((left, right) => (left.labId < right.labId ? -1 : 1))
        .flatMap((strategy) => {
          const countdown = strategy.candidateCountdown;
          const lab = state.labs[strategy.labId];
          const model =
            countdown === undefined ? undefined : state.models[countdown.modelId];
          if (countdown === undefined || lab === undefined || model === undefined) {
            return [];
          }
          const labDefinition = content.labs[lab.definitionId];
          return [
            {
              labId: strategy.labId,
              name: labDefinition?.displayName ?? strategy.labId,
              aiName: labDefinition?.aiFamily ?? model.familyName,
              model,
            },
          ];
        });
      const first = rivals[0];
      if (first === undefined) return [];
      const names = rivals.map((rival) => rival.name);
      return [
        {
          // A lone rival keeps the historical key; a wave names every member.
          triggerKey: `rival-candidate:${rivals.map((rival) => rival.labId).join("+")}`,
          tokens: {
            RIVAL_LAB:
              names.length === 1
                ? (names[0] ?? first.name)
                : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`,
            RIVAL_LAB_ID: rivals.map((rival) => rival.labId).join(","),
            AI_NAME: first.aiName,
            MODEL_NAME: first.model.displayName,
            MODEL_ID: first.model.id,
          },
        },
      ];
    }
    case "three-severe-anomalies":
      return Object.values(state.models)
        .filter((model) => model.flags["mandatory-event:three-severe-anomalies"] === true)
        .sort((left, right) => (left.id < right.id ? -1 : 1))
        .map((model) => ({
          triggerKey: `three-severe-anomalies:${model.id}`,
          tokens: { MODEL_NAME: model.displayName, MODEL_ID: model.id },
        }));
    case "government-reporting":
    case "government-licensing":
    case "government-restriction":
    case "government-nationalisation": {
      const expectedKind =
        definition.trigger.detector === "government-reporting"
          ? "reporting-request"
          : definition.trigger.detector === "government-licensing"
            ? "licensing-action"
            : definition.trigger.detector === "government-restriction"
              ? "deployment-restriction"
              : "nationalisation-crisis";
      const politics = state.labs[state.run.playerLabId]?.politics;
      return (politics?.interventions ?? [])
        .filter(
          (intervention) =>
            intervention.status === "pending-event" && intervention.kind === expectedKind,
        )
        .sort((left, right) =>
          left.createdAt !== right.createdAt
            ? left.createdAt - right.createdAt
            : left.id < right.id
              ? -1
              : 1,
        )
        .map((intervention) => ({
          triggerKey: governmentInterventionTriggerKey(intervention.id),
          tokens: {
            INTERVENTION_ID: intervention.id,
            INTERVENTION_PRESSURE: intervention.pressureAtTrigger,
            INTERVENTION_TRIGGER: intervention.trigger,
            OFFICE: officeName(state),
          },
        }));
    }
    case "government-office": {
      const visit = officeVisitOccurrence(state);
      return visit === undefined ? [] : [visit];
    }
    case "milestone":
      // Certain to follow what its prerequisites describe, but never on top of
      // the Deployment Crisis. Milestones of one cooldown group share a key in
      // any one week, so when two come due together the second waits its turn.
      return state.endgame.stage === "inactive"
        ? [
            {
              triggerKey: `milestone:${definition.cooldown.group}:${String(state.run.tick)}`,
              tokens: {},
            },
          ]
        : [];
    case "nomination-wait":
    case "nomination-wait-false-dawn":
    case "nomination-wait-withdrawal":
    case "nomination-wait-rival-launching": {
      const triggerKey = waitDecisionKey(state, definition.trigger.detector);
      return triggerKey === undefined ? [] : [{ triggerKey, tokens: {} }];
    }
    case "pause-talks-inspectors":
    case "pause-talks-exception":
    case "pause-talks-first-to-stop": {
      const triggerKey = pauseTalksKey(state, definition.trigger.detector);
      return triggerKey === undefined ? [] : [{ triggerKey, tokens: {} }];
    }
    case "pacing-pact": {
      const occurrence = pactOccurrence(state);
      return occurrence === undefined ? [] : [occurrence];
    }
    case "whistleblower": {
      const occurrence = whistleblowerOccurrence(state);
      return occurrence === undefined ? [] : [occurrence];
    }
    case "autonomy-late-experiments":
    case "autonomy-late-intrusion":
    case "autonomy-late-copies": {
      const occurrence = lateFindOccurrence(
        state,
        definition.trigger.detector === "autonomy-late-experiments"
          ? "experiments"
          : definition.trigger.detector === "autonomy-late-intrusion"
            ? "intrusion"
            : "exfiltration",
      );
      return occurrence === undefined ? [] : [occurrence];
    }
    case "autonomy-experiments":
    case "autonomy-intrusion":
    case "autonomy-exfiltration":
    case "autonomy-infrastructure": {
      const expectedStage =
        definition.trigger.detector === "autonomy-experiments"
          ? "experiments"
          : definition.trigger.detector === "autonomy-intrusion"
            ? "intrusion"
            : definition.trigger.detector === "autonomy-exfiltration"
              ? "exfiltration"
              : "infrastructure";
      const autonomy = state.labs[state.run.playerLabId]?.autonomy;
      return (autonomy?.escalations ?? [])
        .filter(
          (escalation) =>
            escalation.status === "pending-event" && escalation.stage === expectedStage,
        )
        .sort((left, right) => (left.id < right.id ? -1 : 1))
        .map((escalation) => ({
          triggerKey: `autonomy-escalation:${escalation.id}`,
          tokens: {
            ESCALATION_ID: escalation.id,
            MODEL_NAME: state.models[escalation.modelId]?.displayName ?? "the model",
            MODEL_ID: escalation.modelId,
          },
        }));
    }
    case "autonomy-egress-postmortem": {
      const autonomy = state.labs[state.run.playerLabId]?.autonomy;
      const lab = state.labs[state.run.playerLabId];
      if (
        autonomy?.escapedWeightsAt === undefined ||
        autonomy.escapeRevealedAt !== undefined ||
        // The reveal waits: escaped weights surface via outside investigators.
        state.run.tick - autonomy.escapedWeightsAt < 6
      ) {
        return [];
      }
      // Name the model that got out. The lab may have moved on to another since.
      const modelId =
        autonomy.escalations.findLast((entry) => entry.stage === "exfiltration")
          ?.modelId ?? lab?.models.currentModelId;
      return [
        {
          triggerKey: `autonomy-egress-postmortem:${String(autonomy.escapedWeightsAt)}`,
          tokens: {
            MODEL_NAME:
              (modelId === undefined ? undefined : state.models[modelId]?.displayName) ??
              "your model",
          },
        },
      ];
    }
  }
}

/** Explicit mandatory detectors; no event receives a fake giant weight. */
export function collectMandatoryTriggers(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly TriggerCandidate[] {
  const candidates: TriggerCandidate[] = [];
  for (const definitionId of definitionIds(content)) {
    const definition = content.events.definitions[definitionId];
    if (
      definition === undefined ||
      definition.trigger.kind !== "mandatory" ||
      !commonEligibility(state, definition, true)
    ) {
      continue;
    }
    for (const occurrence of mandatoryOccurrences(state, content, definition)) {
      if (triggerHandled(state, definitionId, occurrence.triggerKey)) continue;
      candidates.push({
        definitionId,
        priority: definition.trigger.priority,
        ...occurrence,
      });
    }
  }
  const ordered = candidates.sort(
    (left, right) =>
      right.priority - left.priority ||
      (left.definitionId < right.definitionId
        ? -1
        : left.definitionId > right.definitionId
          ? 1
          : left.triggerKey < right.triggerKey
            ? -1
            : 1),
  );
  // When several variants match one occurrence in the same week, only the
  // highest-priority (most specific) variant opens.
  const seen = new Set<string>();
  return ordered.filter((candidate) => {
    if (seen.has(candidate.triggerKey)) return false;
    seen.add(candidate.triggerKey);
    return true;
  });
}

/**
 * Open the declaration decision in the same transaction that formally
 * nominates its exact weight artifact. The mandatory detector uses the same
 * identity and provides an idempotent fallback for any state missing the event.
 */
export function instantiateCandidateDeclarationEvent(
  tx: SimulationTransaction,
  content: CompiledContent,
  modelId: ModelId,
): EventInstanceId | undefined {
  const occurrence = formalCandidateDeclarationOccurrence(tx.read());
  if (occurrence === undefined || occurrence.activeModelId !== modelId) {
    throw new Error(`${modelId} is not the active formal player candidate`);
  }
  const definition = requireDefinition(content, CANDIDATE_DECLARATION_EVENT_ID);
  if (
    definition.trigger.kind !== "mandatory" ||
    definition.trigger.detector !== "agi-candidate"
  ) {
    throw new Error("Candidate declaration event has the wrong mandatory detector");
  }
  if (triggerHandled(tx.read(), definition.id, occurrence.triggerKey)) return undefined;
  const declaration = instantiateEvent(tx, content, definition.id, {
    source: "mandatory",
    triggerKey: occurrence.triggerKey,
    priorityBonus: definition.trigger.priority,
    tokens: occurrence.tokens,
  });
  instantiateAgiClauseEvent(tx, content);
  return declaration;
}

/**
 * An investor's clause comes due with the declaration, before the first proof can
 * start: a panel makes that proof slower, and nobody may start it to dodge the wait.
 */
function instantiateAgiClauseEvent(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const clause = collectMandatoryTriggers(tx.read(), content).find(
    (candidate) => candidate.definitionId === AGI_CLAUSE_EVENT_ID,
  );
  if (clause === undefined) return;
  instantiateEvent(tx, content, clause.definitionId, {
    source: "mandatory",
    triggerKey: clause.triggerKey,
    priorityBonus: clause.priority,
    tokens: clause.tokens,
  });
}

function affordabilityBlockers(
  state: Readonly<GameState>,
  effects: readonly EventEffectDefinition[],
): readonly string[] {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return ["Player lab is missing"];
  const cashCost = effects.reduce(
    (sum, effect) =>
      effect.kind === "add-resource" && effect.resource === "cash" && effect.amount < 0
        ? sum - effect.amount
        : sum,
    0,
  );
  const auraCost = effects.reduce(
    (sum, effect) =>
      effect.kind === "add-resource" &&
      effect.resource === "aura-spendable" &&
      effect.amount < 0 &&
      effect.auraChangeKind !== "loss"
        ? sum - effect.amount
        : sum,
    0,
  );
  return [
    ...(cannotPay(lab.finance.cash, cashCost) ? ["Insufficient cash"] : []),
    ...(lab.aura.spendable < auraCost ? ["Insufficient Aura"] : []),
  ];
}

export function previewEventOption(
  state: Readonly<GameState>,
  content: CompiledContent,
  instanceId: EventInstanceId,
  optionId: string,
): EventOptionPreview {
  const instance = state.eventInstances[instanceId];
  if (instance === undefined) throw new Error(`Unknown event instance ${instanceId}`);
  const definition = requireDefinition(content, instance.definitionId);
  const option = definition.options.find((candidate) => candidate.id === optionId);
  if (option === undefined) throw new Error(`Unknown option ${optionId}`);
  const blockers: string[] = [];
  if (instance.status !== "unresolved") blockers.push("Event is already resolved");
  if (instance.expiresAt !== undefined && state.run.tick >= instance.expiresAt) {
    blockers.push("Event has expired");
  }
  // Requirements are judged as things stand now, not as they stood when the letter
  // arrived: a favour earned since may be spent, and one spent elsewhere may not.
  if (!evaluatePredicate(state, option.requirements)) {
    blockers.push(option.disabledReasonKey ?? "Option requirements are not met");
  } else if (
    // An option added by an update has no draws in an event an older save left open.
    option.checks.some(
      (check) =>
        !instance.randomRoot.outcomes.some(
          (outcome) => outcome.optionId === optionId && outcome.checkId === check.id,
        ),
    )
  ) {
    blockers.push("Option was unavailable when opened");
  }
  blockers.push(
    ...researcherUltimatumEventBlockers(state, instance),
    ...officeOptionBlockers(state, option),
  );
  const cashMultiplier = eventCashMultiplier(state, content, definition);
  const knownCosts = scaleEventCash(option.knownCosts, cashMultiplier);
  blockers.push(...affordabilityBlockers(state, knownCosts));
  return {
    instanceId,
    optionId,
    ...eventOptionWording(state, definition, instance, option),
    enabled: blockers.length === 0,
    blockers,
    knownCosts,
    immediateEffects: withAuraGainsTogether(
      scaleEventCash(option.immediateEffects, cashMultiplier).map((effect) =>
        effectAsItLands(state, content, effect),
      ),
    ),
    uncertainty: option.checks.length === 0 ? "none" : "precommitted-checks",
    checkCount: option.checks.length,
    likelihoodPromises: option.checks.flatMap((check) =>
      check.likelihoodPromise === undefined
        ? []
        : [{ checkId: check.id, label: check.likelihoodPromise.label }],
    ),
    stakes: option.checks.filter(isGamble).map((check) => {
      const settled = gambleSettles(check);
      const good = check.likelihoodPromise?.successOutcomeIds ?? [];
      const changes = (well: boolean) =>
        settled
          ? check.outcomes
              .filter(({ id }) => good.includes(id) === well)
              .flatMap(({ effects }) =>
                withAuraGainsTogether(
                  scaleEventCash(effects, cashMultiplier).map((effect) =>
                    effectAsItLands(state, content, effect),
                  ),
                ).filter(isShownEffect),
              )
          : [];
      return {
        checkId: check.id,
        settled,
        well: changes(true),
        badly: changes(false),
      };
    }),
    confirmationRequired: option.confirmationRequired,
  };
}

function memorySubjects(
  state: Readonly<GameState>,
  instance: EventInstanceState,
  definition: EventMemoryDefinition,
): readonly DecisionMemorySubject[] {
  return definition.subjects.map((subject) => {
    if (subject.type === "player-lab") {
      return { type: "lab", labId: state.run.playerLabId };
    }
    const value = instance.tokens[subject.token];
    if (value === undefined) {
      throw new Error(
        `Memory ${definition.key} references missing token ${subject.token}`,
      );
    }
    return { type: "entity", id: String(value) };
  });
}

function addDecisionMemories(
  tx: SimulationTransaction,
  instance: EventInstanceState,
  definitions: readonly EventMemoryDefinition[],
): void {
  if (definitions.length === 0) return;
  const memories: DecisionMemory[] = definitions.map((definition) => ({
    key: definition.key,
    sourceEventInstanceId: instance.id,
    subjects: memorySubjects(tx.read(), instance, definition),
    // Event-authored memories are neutral by construction; only the runtime
    // candidate-access path scores a memory, and only that score is read.
    valence: 0,
    tags: [...definition.tags],
    createdAt: tx.read().run.tick,
    ...(definition.expiresInWeeks === undefined
      ? {}
      : { expiresAt: tick(tx.read().run.tick + definition.expiresInWeeks) }),
  }));
  tx.update((draft) => {
    for (const memory of memories) {
      const duplicate = draft.decisionMemories.some(
        (candidate) =>
          candidate.sourceEventInstanceId === memory.sourceEventInstanceId &&
          candidate.key === memory.key,
      );
      if (!duplicate) {
        draft.decisionMemories.push(
          structuredClone(memory) as DeepMutable<DecisionMemory>,
        );
      }
    }
  });
}

/** Authored effects as runtime ones: a personal event's name its researcher. */
function eventEffects(
  definition: EventDefinition,
  effects: readonly EventEffectDefinition[],
): readonly Effect[] {
  return effects.map((effect): Effect => {
    if (effect.kind === "schedule-effects") {
      return { ...effect, effects: eventEffects(definition, effect.effects) };
    }
    if (effect.kind !== "add-researcher-rating") return effect;
    const researcherId = eventResearcherId(definition);
    if (researcherId === undefined) {
      throw new Error(`${definition.id} changes a researcher but names none`);
    }
    return { ...effect, researcherId };
  });
}

/** An outside panel checks the lab's work before the first proof, if one is still to come. */
function applyAgiClauseAnswer(
  tx: SimulationTransaction,
  instance: Readonly<EventInstanceState>,
  optionId: string,
): void {
  if (
    instance.definitionId !== AGI_CLAUSE_EVENT_ID ||
    optionId !== AGI_CLAUSE_CONVENE_OPTION_ID ||
    !firstProofStillToCome(tx.read(), instance)
  ) {
    return;
  }
  const modelId = instance.tokens["MODEL_ID"] as ModelId;
  tx.update((draft) => {
    const model = draft.models[modelId];
    if (model === undefined)
      throw new Error("Candidate disappeared before the panel met");
    model.flags[CANDIDATE_PANEL_REVIEW_FLAG] = PANEL_REVIEW_WEEKS;
  });
}

function applyCandidateDeclarationPosture(
  tx: SimulationTransaction,
  instance: Readonly<EventInstanceState>,
  optionId: string,
): void {
  if (instance.definitionId !== CANDIDATE_DECLARATION_EVENT_ID) return;
  const modelId = instance.tokens["MODEL_ID"];
  const state = tx.read();
  if (typeof modelId !== "string") {
    throw new Error("The candidate declaration is missing its model");
  }
  // Launched or withdrawn before anyone answered: no first proof is left to change.
  if (
    state.endgame.stage === "inactive" ||
    state.endgame.stage === "candidate-activation" ||
    state.endgame.candidateModelId !== modelId
  ) {
    return;
  }
  const candidateModelId = modelId as ModelId;
  if (optionId === CANDIDATE_DECLARATION_OPTION_IDS.quietReview) {
    tx.update((draft) => {
      const model = draft.models[candidateModelId];
      if (model === undefined) throw new Error("Candidate disappeared during review");
      model.flags[CANDIDATE_PROOF_OPENING_DURATION_FLAG] = 2;
    });
    return;
  }
  if (optionId !== CANDIDATE_DECLARATION_OPTION_IDS.rapidPush) return;
  tx.update((draft) => {
    const model = draft.models[candidateModelId];
    if (model === undefined)
      throw new Error("Candidate disappeared during rapid opening");
    model.flags[CANDIDATE_PROOF_OPENING_DURATION_FLAG] = -2;
  });
  const currentAccess = tx.read().models[candidateModelId]?.accessLevel ?? 0;
  if (currentAccess < 3) {
    setCandidateAccess(
      tx,
      candidateModelId,
      3,
      `event:${instance.id}:rapid-opening` as CommandId,
    );
  }
}

function applyResearcherUltimatumSettlement(
  tx: SimulationTransaction,
  instance: Readonly<EventInstanceState>,
  optionId: string,
  commitments: readonly EventOutcomeCommitmentState[],
): void {
  if (instance.definitionId !== RESEARCHER_ULTIMATUM_EVENT_ID) return;
  const accepted =
    optionId === "meet-terms" ||
    (optionId === "compromise" &&
      commitments.some((commitment) => commitment.outcomeId === "accepted"));
  if (!accepted) return;
  const researcherId = instance.tokens["RESEARCHER_ID"];
  if (typeof researcherId !== "string") {
    throw new Error("Researcher ultimatum event is missing its researcher id");
  }
  acceptUltimatumSettlement(tx, researcherId as ResearcherId);
}

/** A star who asked to come back, and was told yes. */
function applyHomecoming(
  tx: SimulationTransaction,
  content: CompiledContent,
  instance: Readonly<EventInstanceState>,
  optionId: string,
): void {
  if (
    instance.definitionId === HOMECOMING_EVENT_ID &&
    optionId === HOMECOMING_WELCOME_OPTION_ID
  ) {
    rejoinLab(
      tx,
      content,
      tx.read().run.playerLabId,
      homecomingResearcherId(instance.tokens),
    );
  }
}

export function resolveEventOption(
  tx: SimulationTransaction,
  content: CompiledContent,
  instanceId: EventInstanceId,
  optionId: string,
  kind: "player" | "default" = "player",
): EventResolution {
  const state = tx.read();
  const instance = state.eventInstances[instanceId];
  if (instance === undefined) throw new Error(`Unknown event instance ${instanceId}`);
  const definition = requireDefinition(content, instance.definitionId);
  const option = definition.options.find((candidate) => candidate.id === optionId);
  if (option === undefined) throw new Error(`Unknown option ${optionId}`);
  const preview = previewEventOption(state, content, instanceId, optionId);
  const blockers =
    kind === "default"
      ? preview.blockers.filter((blocker) => blocker !== "Event has expired")
      : preview.blockers;
  if (blockers.length > 0) throw new Error(blockers.join("; "));
  const commitments = instance.randomRoot.outcomes.filter(
    (commitment) => commitment.optionId === optionId,
  );
  // The preview carries the era-scaled amounts the player was shown.
  applyEffects(
    tx,
    eventEffects(definition, [...preview.knownCosts, ...preview.immediateEffects]),
    {
      kind: "event",
      id: instanceId,
    },
  );
  const cashMultiplier = eventCashMultiplier(state, content, definition);
  addDecisionMemories(tx, instance, option.memories);
  applyCandidateDeclarationPosture(tx, instance, optionId);
  applyAgiClauseAnswer(tx, instance, optionId);
  const results: EventGambleResult[] = [];
  const wording = eventOptionWording(state, definition, instance, option);
  for (const commitment of commitments) {
    const check = option.checks.find((candidate) => candidate.id === commitment.checkId);
    const outcome = check?.outcomes.find(
      (candidate) => candidate.id === commitment.outcomeId,
    );
    if (check === undefined || outcome === undefined) {
      throw new Error(
        `Committed event outcome ${commitment.checkId}/${commitment.outcomeId} is missing`,
      );
    }
    const effects = scaleEventCash(outcome.effects, cashMultiplier).map((effect) =>
      effectAsItLands(tx.read(), content, effect),
    );
    if (isGamble(check)) {
      const settled = gambleSettles(check);
      const before = tx.read();
      results.push({
        textKey: eventOutcomeTextKey(wording.labelKey, outcome.id),
        effects: settled
          ? effects
              .filter(isShownEffect)
              .map((effect) => shownEventEffect(before, effect))
          : [],
        settled,
        ...(settled && outcome.memories.some(({ tags }) => tags.includes(SECRET_TAG))
          ? { keptSecret: true as const }
          : {}),
      });
    }
    applyEffects(tx, eventEffects(definition, effects), {
      kind: "event",
      id: instanceId,
    });
    addDecisionMemories(tx, instance, outcome.memories);
  }
  applyResearcherUltimatumSettlement(tx, instance, optionId, commitments);
  applyHomecoming(tx, content, instance, optionId);
  settleOfficeFlags(tx);
  const revealed = settleWhistleblowing(tx);
  const paperId = revealed === undefined ? undefined : discoveryBehindSecret(revealed);
  if (paperId !== undefined) releaseKeptDiscovery(tx, content, paperId);
  settlePact(tx, new RandomOracleV1(tx.read().run.seed), instanceId);
  tx.update((draft) => {
    const mutable = draft.eventInstances[instanceId];
    if (mutable === undefined) throw new Error(`Event ${instanceId} disappeared`);
    mutable.status = kind === "default" ? "expired" : "resolved";
    mutable.resolution = {
      optionId,
      resolvedAt: draft.run.tick,
      kind,
      outcomes: structuredClone(commitments),
    };
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `${kind === "default" ? "Event expired to" : "Event decision"}: ${eventCopy(content, eventWording(state, definition, instance).titleKey, instance.tokens)} / ${eventCopy(content, wording.labelKey, instance.tokens)}.`,
      category: "event-resolved",
      source: { kind: "event", id: instanceId },
      relatedIds: [instanceId, definition.id, option.id],
    });
  });
  tx.emit({
    kind: "decision-event-resolved",
    instanceId,
    definitionId: definition.id,
    optionId,
    resolutionKind: kind,
    results,
  });
  return {
    instanceId,
    optionId,
    kind,
    outcomeIds: commitments.map((commitment) => commitment.outcomeId),
  };
}

function invalidateEvent(
  tx: SimulationTransaction,
  instanceId: EventInstanceId,
  reason: string,
): void {
  tx.update((draft) => {
    const instance = draft.eventInstances[instanceId];
    if (instance === undefined) return;
    instance.status = "invalidated";
    instance.invalidationReason = reason;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `Event invalidated: ${instance.definitionId} (${reason}).`,
      category: "event-invalidated",
      source: { kind: "event", id: instanceId },
      relatedIds: [instanceId, instance.definitionId],
    });
  });
  tx.emit({ kind: "decision-event-invalidated", instanceId, reason });
}

export function expireDueEvents(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const due = Object.values(tx.read().eventInstances)
    .filter(
      (instance) =>
        instance.status === "unresolved" &&
        instance.expiresAt !== undefined &&
        instance.expiresAt <= tx.read().run.tick,
    )
    .sort(
      (left, right) => left.createdAt - right.createdAt || (left.id < right.id ? -1 : 1),
    );
  for (const instance of due) {
    const definition = content.events.definitions[instance.definitionId];
    if (definition?.defaultOptionId === undefined) {
      invalidateEvent(tx, instance.id, "expired without a declared default option");
      continue;
    }
    const preview = previewEventOption(
      tx.read(),
      content,
      instance.id,
      definition.defaultOptionId,
    );
    // Expiry itself is expected, so remove only that blocker before deciding
    // whether the authored default can still resolve lawfully.
    const hardBlockers = preview.blockers.filter(
      (blocker) => blocker !== "Event has expired",
    );
    if (hardBlockers.length > 0) {
      invalidateEvent(tx, instance.id, hardBlockers.join("; "));
      continue;
    }
    resolveEventOption(tx, content, instance.id, definition.defaultOptionId, "default");
  }
}

/** Weekly event-generation phase: expire, enqueue mandatory, then at most one ordinary event. */
const CRITICAL_RUNWAY_SINCE_FLAG = "events:critical-runway-since";

/**
 * A runway episode starts when runway turns critical and ends only once it is
 * healthy again, so a lab hovering between critical and warning is not
 * handed a fresh emergency event every other week. The question about it ends
 * with it: nobody should have to cut costs over a shortage that has passed.
 */
function trackCriticalRunwayEpisode(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const state = tx.read();
  const band = forecastFinance(state, content, state.run.playerLabId).runway.band;
  const since = state.labs[state.run.playerLabId]?.flags[CRITICAL_RUNWAY_SINCE_FLAG];
  if (band === "critical" && typeof since !== "number") {
    tx.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab !== undefined) lab.flags[CRITICAL_RUNWAY_SINCE_FLAG] = draft.run.tick;
    });
  } else if (band === "healthy" && since !== undefined) {
    tx.update((draft) => {
      const lab = draft.labs[draft.run.playerLabId];
      if (lab !== undefined) delete lab.flags[CRITICAL_RUNWAY_SINCE_FLAG];
    });
    for (const { id, status, definitionId } of Object.values(state.eventInstances)) {
      const trigger = content.events.definitions[definitionId]?.trigger;
      if (
        status === "unresolved" &&
        trigger?.kind === "mandatory" &&
        trigger.detector === "critical-runway"
      ) {
        invalidateEvent(tx, id, "The money problem is over");
      }
    }
  }
}

/** Eligible events that carry a storyline on (a due follow-up) or open one. */
function waitingStorylines(
  state: Readonly<GameState>,
  content: CompiledContent,
  eligible: readonly WeightedEventCandidate[],
): readonly WeightedEventCandidate[] {
  const due = new Set<ContentId>();
  for (const instance of Object.values(state.eventInstances)) {
    if (instance.resolution === undefined) continue;
    const followUps = content.events.definitions[instance.definitionId]?.followUps ?? [];
    for (const followUp of followUps) {
      if (
        state.run.tick >= instance.resolution.resolvedAt + followUp.delayWeeks &&
        (followUp.condition === undefined || evaluatePredicate(state, followUp.condition))
      ) {
        due.add(followUp.eventId);
      }
    }
  }
  return eligible.filter(
    ({ definitionId }) =>
      due.has(definitionId) ||
      content.events.definitions[definitionId]?.telemetryTags.includes(
        STORYLINE_OPENER_TAG,
      ) === true,
  );
}

/**
 * The weeks in which a rival is rolling its model out belong to the race. Nobody writes to
 * a lab about its plug sockets then. The lab's own crisis already keeps them away.
 */
function aRivalIsLaunching(state: Readonly<GameState>): boolean {
  return Object.values(state.world.rivals).some(
    ({ candidateCountdown: countdown }) =>
      countdown?.status === "active" &&
      rivalDeploymentCrisisStageAt(countdown, state.run.tick) === "rollout",
  );
}

export function advanceEventGeneration(
  tx: SimulationTransaction,
  content: CompiledContent,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): void {
  // Before anything expires, or the last answer to a finished shortage would still count.
  trackCriticalRunwayEpisode(tx, content);
  expireDueEvents(tx, content);
  for (const candidate of collectMandatoryTriggers(tx.read(), content)) {
    // Two causes in one week can ask for the same event, and the first may use it up.
    const definition = requireDefinition(content, candidate.definitionId);
    if (!commonEligibility(tx.read(), definition, true, true)) continue;
    instantiateEvent(
      tx,
      content,
      candidate.definitionId,
      {
        source: "mandatory",
        triggerKey: candidate.triggerKey,
        priorityBonus: candidate.priority,
        tokens: candidate.tokens,
      },
      oracle,
    );
  }
  const unresolvedOpportunity = Object.values(tx.read().eventInstances).some(
    (instance) => instance.source === "opportunity" && instance.status === "unresolved",
  );
  if (unresolvedOpportunity || aRivalIsLaunching(tx.read())) return;
  const opportunityDraw = oracle.uniform(
    randomKey("event-opportunity", String(tx.read().run.tick), "occurs"),
  );
  if (opportunityDraw >= calculateOpportunityChance(tx.read())) return;
  const candidates = listEligibleEventDefinitions(tx.read(), content);
  if (candidates.length === 0) return;
  /** Split off one kind of event and give it a fixed share of what is left. */
  const share = (
    from: readonly WeightedEventCandidate[],
    isKind: (definition: EventDefinition) => boolean,
    purpose: string,
    chanceOfKind: number,
  ): readonly WeightedEventCandidate[] => {
    const [matching, others] = [true, false].map((wanted) =>
      from.filter((candidate) => {
        const definition = content.events.definitions[candidate.definitionId];
        return (definition !== undefined && isKind(definition)) === wanted;
      }),
    ) as [WeightedEventCandidate[], WeightedEventCandidate[]];
    if (matching.length === 0 || others.length === 0) return from;
    const draw = oracle.uniform(
      randomKey("event-opportunity", String(tx.read().run.tick), purpose),
    );
    return draw < chanceOfKind ? matching : others;
  };
  const storylines = waitingStorylines(tx.read(), content, candidates);
  const pool =
    storylines.length > 0 &&
    oracle.uniform(
      randomKey("event-opportunity", String(tx.read().run.tick), "storyline"),
    ) < STORYLINE_SHARE
      ? storylines
      : (
          [
            ["personal", RESEARCHER_EVENT_SHARE, (d) => d.researcherId !== undefined],
            ["spare-money", SPARE_MONEY_EVENT_SHARE, (d) => d.cashScaling === "savings"],
            ["own-lab", OWN_LAB_EVENT_SHARE, (d) => d.labId !== undefined],
            ["leader-offer", LEADER_OFFER_SHARE, (d) => d.leaderId !== undefined],
          ] satisfies readonly [
            string,
            number,
            (definition: EventDefinition) => boolean,
          ][]
        ).reduce<readonly WeightedEventCandidate[]>(
          (from, [purpose, chanceOfKind, isKind]) =>
            share(from, isKind, purpose, chanceOfKind),
          candidates,
        );
  const selected = oracle.weighted(
    randomKey("event-opportunity", String(tx.read().run.tick), "selection"),
    Object.fromEntries(
      pool.map((candidate) => [candidate.definitionId, candidate.weight]),
    ),
  ) as ContentId;
  instantiateEvent(tx, content, selected, { source: "opportunity" }, oracle);
}
