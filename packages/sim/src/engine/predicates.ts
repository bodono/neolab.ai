import type { EventMetricKey, EventPredicateDefinition } from "@neolab/content-schema";

import { incidentFineMillions } from "../incidents/incident-kinds.ts";
import type { GameState } from "../model/state.ts";
import { lateFindCount } from "../models/autonomy-late-finds.ts";
import { calculateFrontierCapability } from "../models/capability.ts";
import { bestMeasuredCapability } from "../models/surviving.ts";
import { calculateInterventionPressure } from "../politics/politics.ts";
import {
  effectiveEvaluationQuality,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";

/**
 * Content prerequisites as a closed AST (TDD section 11.3). Authored data can
 * only reference registered metrics — never arbitrary state paths.
 */

export type ComparisonOp = "lt" | "lte" | "gt" | "gte" | "eq";
export type Predicate = EventPredicateDefinition;
export type MetricKey = EventMetricKey;

interface MetricDefinition {
  /** Whether the metric may appear in player-visible preview copy (TDD 11.3). */
  readonly playerVisible: boolean;
  read(state: GameState): number;
}

function playerLab(state: GameState) {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) {
    throw new Error("Metric evaluation: player lab missing");
  }
  return lab;
}

const RECENT_INCIDENT_WEEKS = 13;

function recentPlayerIncidents(state: GameState) {
  return state.incidents.filter(
    (incident) =>
      state.models[incident.modelId]?.ownerLabId === state.run.playerLabId &&
      state.run.tick - incident.occurredAt <= RECENT_INCIDENT_WEEKS,
  );
}

/** The player's best model as the lab has measured it; 0 before the first. */
function playerBestMeasuredCapability(state: GameState): number {
  return bestMeasuredCapability(state, playerLab(state).id) ?? 0;
}

export const METRIC_REGISTRY: Readonly<Record<MetricKey, MetricDefinition>> = {
  "run.tick": { playerVisible: true, read: (state) => state.run.tick },
  // 1 to 52, for events tied to a time of year, such as a conference.
  "run.weekOfYear": { playerVisible: true, read: (state) => state.run.calendar.week },
  "player.cash": { playerVisible: true, read: (state) => playerLab(state).finance.cash },
  "player.aura.spendable": {
    playerVisible: true,
    read: (state) => playerLab(state).aura.spendable,
  },
  "player.safety.safetyCulture": {
    playerVisible: true,
    read: (state) => playerLab(state).safety.safetyCulture,
  },
  "player.safety.evalQuality": {
    playerVisible: true,
    // The number on screen, not the lab's own record, which stops at 30.
    read: (state) => effectiveEvaluationQuality(state),
  },
  "player.safety.practicalControl": {
    playerVisible: true,
    read: (state) => playerLab(state).safety.practicalControlStrength,
  },
  "player.safety.securityPosture": {
    playerVisible: true,
    read: (state) => playerLab(state).safety.securityPosture,
  },
  // Security as every page shows it, with what buildings and research add.
  "player.safety.shownSecurity": {
    playerVisible: true,
    read: (state) => effectiveSecurityPosture(state),
  },
  "player.safety.unseenMoves": {
    playerVisible: true,
    // Found in the logs afterwards, once the model has been caught at something.
    read: (state) => {
      const lab = playerLab(state);
      return lab.autonomy.escalations.filter(
        (move) =>
          move.modelId === lab.models.currentModelId &&
          move.status === "ignored" &&
          move.responseTag === undefined,
      ).length;
    },
  },
  "player.safety.lateFinds": {
    playerVisible: true,
    // Everything that came to light in the same week, in one number.
    read: (state) => lateFindCount(state),
  },
  "player.people.freeStarPlaces": {
    playerVisible: true,
    read: (state) => {
      const { roster } = playerLab(state);
      return Math.max(0, roster.starSlots - roster.researcherIds.length);
    },
  },
  "player.organisation.boardPatience": {
    playerVisible: true,
    read: (state) => playerLab(state).organisation.boardPatience,
  },
  "player.politics.governmentTrust": {
    playerVisible: true,
    read: (state) => playerLab(state).politics.governmentTrust,
  },
  "player.politics.governmentAttention": {
    playerVisible: true,
    read: (state) => playerLab(state).politics.governmentAttention,
  },
  "player.politics.strategicDependence": {
    playerVisible: true,
    read: (state) => playerLab(state).politics.strategicDependence,
  },
  "player.politics.captureConcern": {
    playerVisible: true,
    read: (state) => playerLab(state).politics.captureConcern,
  },
  "player.politics.interventionPressure": {
    playerVisible: true,
    read: (state) => calculateInterventionPressure(state, state.run.playerLabId).final,
  },
  "player.gpus.total": {
    playerVisible: true,
    read: (state) =>
      playerLab(state).compute.lots.reduce((sum, lot) => sum + lot.physicalCount, 0),
  },
  // Incidents the player has already been told about, within the last quarter.
  // Reading the incident log is player-visible: incidents are the sanctioned
  // reveal channel, unlike hidden model truth.
  "player.incidents.recentCount": {
    playerVisible: true,
    read: (state) => recentPlayerIncidents(state).length,
  },
  "player.incidents.recentWorstSeverity": {
    playerVisible: true,
    read: (state) =>
      recentPlayerIncidents(state).reduce(
        (worst, incident) => Math.max(worst, incident.observedSeverity),
        0,
      ),
  },
  // Era gates for authored events: what the player's own AI can do, whether
  // it has customers, and how far the world frontier has moved. Events about
  // a model's behaviour must not fire before the lab has a model that could
  // plausibly behave that way.
  // What regulators and repairs would cost after a critical accident, in $m.
  "player.incidents.criticalFine": {
    playerVisible: true,
    read: (state) => incidentFineMillions("critical", playerLab(state), state.run.tick),
  },
  "player.ai.frontierCapability": {
    playerVisible: true,
    read: playerBestMeasuredCapability,
  },
  "player.ai.launched": {
    playerVisible: true,
    read: (state) => (playerLab(state).models.commercialModelId === undefined ? 0 : 1),
  },
  // 1 once anybody may download the lab's current model.
  "player.ai.weightsPublic": {
    playerVisible: true,
    read: (state) => {
      const modelId = playerLab(state).models.currentModelId;
      const model = modelId === undefined ? undefined : state.models[modelId];
      return model?.deployment.policy === "weights-release" ? 1 : 0;
    },
  },
  "world.frontierCapability": {
    // The true world maximum, which also paces hardware eras; never shown.
    playerVisible: false,
    read: (state) =>
      Object.values(state.models).reduce(
        (maximum, model) =>
          Math.max(maximum, calculateFrontierCapability(model.trueCapability)),
        0,
      ),
  },
};

export function readMetric(state: GameState, metric: MetricKey): number {
  const definition: MetricDefinition | undefined = METRIC_REGISTRY[metric];
  if (definition === undefined) {
    throw new Error(`Unknown metric "${String(metric)}"`);
  }
  return definition.read(state);
}

export function evaluatePredicate(state: GameState, predicate: Predicate): boolean {
  switch (predicate.type) {
    case "always":
      return true;
    case "all":
      return predicate.items.every((item) => evaluatePredicate(state, item));
    case "any":
      return predicate.items.some((item) => evaluatePredicate(state, item));
    case "not":
      return !evaluatePredicate(state, predicate.item);
    case "compare": {
      const actual = readMetric(state, predicate.metric);
      switch (predicate.op) {
        case "lt":
          return actual < predicate.value;
        case "lte":
          return actual <= predicate.value;
        case "gt":
          return actual > predicate.value;
        case "gte":
          return actual >= predicate.value;
        case "eq":
          return actual === predicate.value;
      }
      break;
    }
    case "has-flag": {
      const lab = state.labs[state.run.playerLabId];
      const present = lab !== undefined && predicate.flag in lab.flags;
      return predicate.value === undefined || predicate.value ? present : !present;
    }
  }
  throw new Error("Unreachable predicate branch");
}
