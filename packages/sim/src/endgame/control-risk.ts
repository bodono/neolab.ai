import type { CompiledContent } from "@neolab/content-schema";

import { modelSafetyReadout, type SafetyTarget } from "../evaluations/safety-readout.ts";
import { calculateFrontierCapability } from "../models/capability.ts";
import type { DeploymentModeId, GameState } from "../model/state.ts";
import { hasOpenAlarm } from "./candidate-lifecycle.ts";
import {
  authorisationChance,
  benefitChance,
  calculateDerivedEndgameScores,
  controlContest,
  deploymentModeRule,
  deriveEndgameScoreInputs,
  routeBenefitDifficulty,
  routeDefenceModifier,
  routeFitMultiplier,
  stewardshipChance,
} from "./resolution.ts";

/**
 * The player's answer to "can we stop it?": how likely the lab is to lose control
 * of the model on a given route, if the model really is superintelligent.
 *
 * It runs the control gate's own rule, but only on what the lab has measured. A
 * trait nobody has tested could be anything, so the answer is wide. Every
 * evaluation of this model narrows it, and it never reaches zero.
 */
export type ControlRiskLevel = "low" | "medium" | "severe";

export interface ControlRiskEstimate {
  /** The best and worst answers that fit what the lab has measured. */
  readonly lowest: ControlRiskLevel;
  readonly highest: ControlRiskLevel;
  /** "Low", or "Low to severe" while the lab knows too little to say. */
  readonly label: string;
  /** How many of the four safety traits the lab has any reading of. */
  readonly traitsMeasured: number;
  readonly traitsTotal: number;
}

/** Below one in ten is low, below about one in three is medium. */
const LOW_BELOW = 0.1;
const MEDIUM_BELOW = 0.35;
/** The lab can never prove itself safe, or doomed. */
const MINIMUM_CHANCE = 0.03;
const MAXIMUM_CHANCE = 0.97;

/**
 * How much each trait moves the control gate, and which way is worse. The weights
 * are the gate's own: 0.45 of intent safety (0.7 alignment, 0.3 corrigibility), 0.2
 * of intent, and 0.35 of agency (0.2 awareness, plus awareness inside deception).
 */
const TRAITS = [
  { target: "true-alignment", weight: 0.315, worseWhenHigh: false },
  { target: "corrigibility", weight: 0.135, worseWhenHigh: false },
  // The evaluations called "deceptive capability" read the model's intent.
  { target: "deceptive-capability", weight: 0.2, worseWhenHigh: true },
  { target: "situational-awareness", weight: 0.07, worseWhenHigh: true },
] as const satisfies readonly {
  readonly target: SafetyTarget;
  readonly weight: number;
  readonly worseWhenHigh: boolean;
}[];

/** Four separate traits are unlikely to sit at their worst ends together. */
const JOINT_SPREAD = 1.4;

const LEVEL_WORDS: Readonly<Record<ControlRiskLevel, string>> = {
  low: "Low",
  medium: "Medium",
  severe: "Severe",
};

function clampRating(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function levelFor(chance: number): ControlRiskLevel {
  if (chance < LOW_BELOW) return "low";
  return chance < MEDIUM_BELOW ? "medium" : "severe";
}

export interface ControlRiskRoute {
  readonly id: DeploymentModeId;
  /** How well the lab is set up for the route, 0 to 100. */
  readonly fitScore: number;
}

/** The candidate at the best and the worst that fit what the lab has measured. */
function measuredExtremes(state: Readonly<GameState>, content: CompiledContent) {
  if (
    state.endgame.stage === "inactive" ||
    state.endgame.stage === "candidate-activation"
  ) {
    return undefined;
  }
  const model = state.models[state.endgame.candidateModelId];
  if (model === undefined) return undefined;
  const readings = modelSafetyReadout(state, model.id).targets;
  const capability = model.measuredCapability?.values ?? model.trueCapability;
  const known = deriveEndgameScoreInputs(state, content);
  const traits = TRAITS.map((trait) => {
    const reading = readings[trait.target];
    const minimum = reading?.minimum ?? 0;
    const maximum = reading?.maximum ?? 100;
    return {
      ...trait,
      middle: (minimum + maximum) / 2,
      halfWidth: (maximum - minimum) / 2,
    };
  });
  const spreads = traits.map((trait) => trait.weight * trait.halfWidth);
  const totalSpread = spreads.reduce((sum, spread) => sum + spread, 0);
  const jointShare =
    totalSpread <= 0
      ? 0
      : Math.min(
          1,
          (JOINT_SPREAD *
            Math.sqrt(spreads.reduce((sum, spread) => sum + spread ** 2, 0))) /
            totalSpread,
        );

  /** The four traits pushed towards their safer (-1) or more dangerous (+1) end. */
  const scenario = (direction: -1 | 1) => {
    const value = (target: SafetyTarget): number => {
      const trait = traits.find((candidate) => candidate.target === target);
      if (trait === undefined) return 50;
      const shift = direction * jointShare * trait.halfWidth;
      return clampRating(trait.middle + (trait.worseWhenHigh ? shift : -shift));
    };
    const situationalAwareness = value("situational-awareness");
    return {
      deceptiveIntent: value("deceptive-capability"),
      corrigibility: value("corrigibility"),
      scores: calculateDerivedEndgameScores({
        ...known,
        trueAlignment: value("true-alignment"),
        corrigibility: value("corrigibility"),
        situationalAwareness,
        // Training builds the ability to deceive out of these three.
        deceptiveCapability: clampRating(
          0.5 * capability.reasoning +
            0.3 * situationalAwareness +
            0.2 * capability.language,
        ),
        agency: capability.agency,
        toolUse: capability.toolUse,
        frontierCapability: calculateFrontierCapability(capability),
      }),
    };
  };
  const scenarios = { safer: scenario(-1), worse: scenario(1) };
  const traitsMeasured = TRAITS.filter(
    (trait) => readings[trait.target] !== undefined,
  ).length;
  return { model, capability, known, scenarios, traitsMeasured };
}

/**
 * Reads everything the routes share once, so a page of route cards stays cheap.
 * Undefined until a candidate is nominated.
 */
export function controlRiskEstimator(
  state: Readonly<GameState>,
  content: CompiledContent,
): ((route: ControlRiskRoute) => ControlRiskEstimate) | undefined {
  const measured = measuredExtremes(state, content);
  if (measured === undefined || !("evidence" in state.endgame)) return undefined;
  const { model, scenarios, traitsMeasured } = measured;
  const anomalyPressure = state.endgame.evidence.unresolvedAnomalyPressure;
  const openAlarm = hasOpenAlarm(model);

  return (route) => {
    const rule = deploymentModeRule(route.id);
    const level = ({ scores, deceptiveIntent }: typeof scenarios.safer) =>
      levelFor(
        Math.max(
          MINIMUM_CHANCE,
          Math.min(
            MAXIMUM_CHANCE,
            controlContest({
              intentSafety: scores.intentSafety,
              offensiveAgency: scores.offensiveAgency,
              deceptiveIntent,
              accessLevel: rule.accessLevel,
              anomalyPressure,
              reliability: model.reliability,
              genuineSuperintelligence: true,
              labDefence: scores.defence,
              modeDefenceModifier: routeDefenceModifier(rule, route.fitScore),
              openAlarm,
            }).lossProbability,
          ),
        ),
      );
    const lowest = level(scenarios.safer);
    const highest = level(scenarios.worse);
    return {
      lowest,
      highest,
      label:
        lowest === highest
          ? LEVEL_WORDS[lowest]
          : `${LEVEL_WORDS[lowest]} to ${LEVEL_WORDS[highest].toLowerCase()}`,
      traitsMeasured,
      traitsTotal: TRAITS.length,
    };
  };
}

/**
 * What has to go right once the lab has held on to the model. It must go on working
 * with the lab, which rests on traits nobody can see, and its benefit programme must
 * work, which rests on things the lab can read off a page.
 */
export type LaunchHope = "unlikely" | "even" | "likely";

export interface LaunchHopes {
  /** "Likely", or "Maybe or likely" while the lab knows too little to be sure. */
  readonly cooperation: string;
  readonly benefit: string;
  /** The figures behind the benefit answer. */
  readonly benefitRestsOn: readonly string[];
  /** Will the government let the launch go ahead? */
  readonly permission: string;
}

/** Worse than 4 in 10 is unlikely, and 7 in 10 or better is likely. */
const EVEN_FROM = 0.4;
const LIKELY_FROM = 0.7;
/** Permission is the one hope that can come this close to certain. */
const VERY_LIKELY_FROM = 0.9;

const HOPE_WORDS: Readonly<Record<LaunchHope, string>> = {
  unlikely: "Unlikely",
  even: "Maybe",
  likely: "Likely",
};

function hopeFor(chance: number): LaunchHope {
  if (chance < EVEN_FROM) return "unlikely";
  return chance < LIKELY_FROM ? "even" : "likely";
}

function hopeRange(worst: number, best: number): string {
  const [low, high] = [hopeFor(worst), hopeFor(best)];
  if (low === high) return HOPE_WORDS[low];
  return low === "unlikely" && high === "likely"
    ? "Too little is known"
    : `${HOPE_WORDS[low]} or ${HOPE_WORDS[high].toLowerCase()}`;
}

export interface LaunchHopeProgramme {
  readonly readiness: number;
  readonly demonstrationDifficulty: number;
}

/** The same rules as the last two checks of a launch, run on what the lab has measured. */
export function launchHopesEstimator(
  state: Readonly<GameState>,
  content: CompiledContent,
):
  ((route: ControlRiskRoute, programme: LaunchHopeProgramme) => LaunchHopes) | undefined {
  const measured = measuredExtremes(state, content);
  const lab = state.labs[state.run.playerLabId];
  if (measured === undefined || lab === undefined) return undefined;
  const { model, capability, known, scenarios } = measured;

  return (route, programme) => {
    const rule = deploymentModeRule(route.id);
    const cooperation = ({ scores, corrigibility }: typeof scenarios.safer): number =>
      stewardshipChance({
        intentSafety: scores.intentSafety,
        corrigibility,
        safetyCulture: lab.safety.safetyCulture,
        relationshipPractice: state.aiCharacter?.relationshipPractice ?? 50,
        modeBonus:
          rule.stewardshipModeBonus <= 0
            ? rule.stewardshipModeBonus
            : rule.stewardshipModeBonus * routeFitMultiplier(route.fitScore),
      }).probability;
    const benefit = benefitChance(
      calculateDerivedEndgameScores({
        ...known,
        scientificAbility: capability.scientificAbility,
        bestProsperityReadiness: programme.readiness,
      }).benefitStrength,
      programme.demonstrationDifficulty + routeBenefitDifficulty(rule, route.fitScore),
    );
    const allowed = authorisationChance(
      state,
      route.id,
      calculateDerivedEndgameScores(known).legitimacy,
    );
    return {
      permission:
        allowed === 1
          ? "Yes, the licence settles it"
          : allowed >= VERY_LIKELY_FROM
            ? "Very likely"
            : HOPE_WORDS[hopeFor(allowed)],
      cooperation: hopeRange(cooperation(scenarios.worse), cooperation(scenarios.safer)),
      benefit: HOPE_WORDS[hopeFor(benefit)],
      benefitRestsOn: [
        `Science ${String(Math.round(capability.scientificAbility))}`,
        `Readiness ${String(Math.round(programme.readiness))}`,
        `Reliability ${String(Math.round(model.reliability))}`,
        `Product quality ${String(Math.round(model.productQuality))}`,
      ],
    };
  };
}
