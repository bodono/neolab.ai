import type { CompiledContent } from "@neolab/content-schema";

import { logisticProbability } from "../engine/checks.ts";
import { modelSafetyReadout, type SafetyTarget } from "../evaluations/safety-readout.ts";
import type { EmergencyResponseId, GameState } from "../model/state.ts";
import { calculateFrontierCapability } from "../models/capability.ts";
import { calculateDerivedEndgameScores, deriveEndgameScoreInputs } from "./resolution.ts";

/** What the fourth order leans on: the lab's manners, and the model's own character. */
export function requestHaltStrength(character: {
  readonly relationshipPractice: number;
  readonly corrigibility: number;
  readonly alignment: number;
}): number {
  return (
    character.relationshipPractice * 0.25 +
    character.corrigibility * 0.48 +
    character.alignment * 0.27
  );
}

/** How hard it is to stop a model that is already outside the controls. */
export function emergencyDifficulty(model: {
  readonly accessLevel: number;
  readonly frontierCapability: number;
  readonly agency: number;
  readonly deceptiveCapability: number;
  readonly unresolvedAnomalyPressure: number;
  readonly defence: number;
}): number {
  return Math.min(
    100,
    Math.max(
      0,
      34 +
        model.accessLevel * 5 +
        model.frontierCapability * 0.14 +
        model.agency * 0.12 +
        model.deceptiveCapability * 0.1 +
        model.unresolvedAnomalyPressure -
        model.defence * 0.1,
    ),
  );
}

/** No order is certain to work, or certain to fail. */
export function emergencyChance(strength: number, difficulty: number): number {
  return Math.min(0.95, Math.max(0.01, logisticProbability(strength, difficulty)));
}

/** How good an order's chance looks to the lab: a word, or two when it can't say. */
export interface EmergencyOutlook {
  readonly label: string;
  readonly standing: "strong" | "fair" | "weak" | "unknown";
}

const CHANCE_WORDS = [
  { below: 0.2, word: "Very unlikely" },
  { below: 0.4, word: "Unlikely" },
  { below: 0.6, word: "About even" },
  { below: 0.8, word: "Likely" },
  { below: Number.POSITIVE_INFINITY, word: "Very likely" },
] as const;

function wordFor(chance: number): number {
  return CHANCE_WORDS.findIndex(({ below }) => chance < below);
}

function outlook(lowest: number, highest: number): EmergencyOutlook {
  const low = wordFor(lowest);
  const high = wordFor(highest);
  const words = [CHANCE_WORDS[low]?.word ?? "", CHANCE_WORDS[high]?.word ?? ""];
  const middle = (lowest + highest) / 2;
  return {
    label:
      low === high
        ? (words[0] ?? "")
        : `${words[0] ?? ""} to ${(words[1] ?? "").toLowerCase()}`,
    standing:
      high - low >= 3
        ? "unknown"
        : middle >= 0.6
          ? "strong"
          : middle >= 0.4
            ? "fair"
            : "weak",
  };
}

/**
 * What the lab thinks each order's chance is, from what it has built and what it has
 * measured. The first three orders lean on things it can count. The fourth leans on what
 * its tests say about the model, so an untested model could answer either way. The tests
 * can be fooled, and then so is this.
 */
export function emergencyOutlooks(
  state: Readonly<GameState>,
  content: CompiledContent,
  strengthOf: (
    responseId: Exclude<EmergencyResponseId, "request-candidate-halt">,
  ) => number,
): Readonly<Record<EmergencyResponseId, EmergencyOutlook>> {
  if (state.endgame.stage !== "containment-failure") {
    throw new Error("Containment failure inactive");
  }
  const { candidateModelId, evidence, prosperityProgrammeId } = state.endgame;
  const model = state.models[candidateModelId];
  if (model === undefined) throw new Error("Containment failure state incomplete");
  const readings = modelSafetyReadout(state, candidateModelId).targets;
  const read = (target: SafetyTarget, end: "minimum" | "maximum"): number =>
    readings[target]?.[end] ?? (end === "minimum" ? 0 : 100);
  const capability = model.measuredCapability?.values ?? model.trueCapability;
  const { defence } = calculateDerivedEndgameScores(
    deriveEndgameScoreInputs(state, content, prosperityProgrammeId),
  );
  const difficulty = (end: "minimum" | "maximum"): number =>
    emergencyDifficulty({
      accessLevel: model.accessLevel,
      frontierCapability: calculateFrontierCapability(capability),
      agency: capability.agency,
      // Training builds the ability to deceive out of these three.
      deceptiveCapability:
        0.5 * capability.reasoning +
        0.3 * read("situational-awareness", end) +
        0.2 * capability.language,
      unresolvedAnomalyPressure: evidence.unresolvedAnomalyPressure,
      defence,
    });
  const hard = difficulty("maximum");
  const easy = difficulty("minimum");
  const between = (weakest: number, strongest: number): EmergencyOutlook =>
    outlook(emergencyChance(weakest, hard), emergencyChance(strongest, easy));
  const counted = (
    responseId: Exclude<EmergencyResponseId, "request-candidate-halt">,
  ): EmergencyOutlook => {
    const strength = strengthOf(responseId);
    return between(strength, strength);
  };
  const halt = (end: "minimum" | "maximum"): number =>
    requestHaltStrength({
      relationshipPractice: state.aiCharacter?.relationshipPractice ?? 50,
      corrigibility: read("corrigibility", end),
      alignment: read("true-alignment", end),
    });
  return {
    "trip-physical-breakers": counted("trip-physical-breakers"),
    "sever-credentials-and-network": counted("sever-credentials-and-network"),
    "invoke-government-protocol": counted("invoke-government-protocol"),
    "request-candidate-halt": between(halt("minimum"), halt("maximum")),
  };
}
