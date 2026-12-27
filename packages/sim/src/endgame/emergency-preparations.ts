import type { CompiledContent } from "@neolab/content-schema";

import {
  modelSafetyReadout,
  readSafetyRange,
  type SafetyTarget,
} from "../evaluations/safety-readout.ts";
import type { ModelId } from "../model/ids.ts";
import type { EmergencyResponseId, GameState } from "../model/state.ts";
import {
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "./resolution.ts";

export type PreparationStanding = "strong" | "fair" | "weak" | "unknown";

/** One thing an emergency order leans on, as far as the lab itself knows. */
export interface EmergencyPreparation {
  readonly label: string;
  readonly finding: string;
  readonly standing: PreparationStanding;
}

const STRONG_FROM = 70;
const FAIR_FROM = 45;

function standingOf(value: number): PreparationStanding {
  return value >= STRONG_FROM ? "strong" : value >= FAIR_FROM ? "fair" : "weak";
}

function scored(label: string, value: number): EmergencyPreparation {
  return {
    label,
    finding: `${String(Math.round(value))} out of 100`,
    standing: standingOf(value),
  };
}

function built(label: string, isBuilt: boolean): EmergencyPreparation {
  return {
    label,
    finding: isBuilt ? "Built" : "Never built",
    standing: isBuilt ? "strong" : "weak",
  };
}

/** Work ordered during this crisis. It adds to an order; without it nothing is lost. */
function crisisWork(label: string, bonus: number): EmergencyPreparation {
  return {
    label,
    finding: bonus > 0 ? "Done in this crisis" : "None in this crisis",
    standing: bonus > 0 ? "strong" : "weak",
  };
}

/** What the lab's own tests say about the model. Never what is true of it. */
function tested(
  state: Readonly<GameState>,
  modelId: ModelId,
  target: SafetyTarget,
  label: string,
  words: { readonly good: string; readonly bad: string },
): EmergencyPreparation {
  const range = modelSafetyReadout(state, modelId).targets[target];
  if (range === undefined) {
    return { label, finding: "Never tested", standing: "unknown" };
  }
  switch (readSafetyRange(target, range)) {
    case "reassuring":
      return { label, finding: words.good, standing: "strong" };
    case "concerning":
      return { label, finding: words.bad, standing: "weak" };
    case "uncertain":
      return { label, finding: "Your tests can't tell", standing: "unknown" };
  }
}

/**
 * What each emergency order leans on, with what counts most first. It follows the
 * sums in `emergencyResolution` and gives no odds. The first three orders lean on
 * things the lab built and can count. The fourth leans on the model's character,
 * which the lab only knows as well as it tested it.
 */
export function emergencyPreparations(
  state: Readonly<GameState>,
  content: CompiledContent,
): Readonly<Record<EmergencyResponseId, readonly EmergencyPreparation[]>> {
  if (state.endgame.stage !== "containment-failure") {
    throw new Error("Containment failure inactive");
  }
  const { candidateModelId, evidence } = state.endgame;
  const lab = state.labs[state.run.playerLabId];
  const model = state.models[candidateModelId];
  if (lab === undefined || model === undefined) {
    throw new Error("Containment failure state incomplete");
  }
  const facilities = lab.facilities.instances.flatMap(
    (instance) => content.facilities[instance.definitionId] ?? [],
  );
  const hasFamily = (family: string): boolean =>
    facilities.some((facility) => facility.family === family);
  const hasTag = (tag: string): boolean =>
    facilities.some((facility) => facility.tags.includes(tag));
  const control = scored("Practical Control", effectivePracticalControlStrength(state));
  const security = scored("Security", effectiveSecurityPosture(state));
  const access = model.accessLevel;
  const programmes = lab.politics.programmes.length;
  const practice = state.aiCharacter?.relationshipPractice ?? 50;
  const practiceStanding = standingOf(practice);
  return {
    "trip-physical-breakers": [
      control,
      built("Secure Bunker", hasFamily("secure-bunker")),
      security,
      crisisWork("Shutdown work", evidence.defenceBonus),
      built("Power and Cooling", hasFamily("power-and-cooling")),
    ],
    "sever-credentials-and-network": [
      security,
      control,
      {
        label: "Keys the model holds",
        finding: `Access level ${String(access)} of 5`,
        standing: access <= 1 ? "strong" : access <= 3 ? "fair" : "weak",
      },
      built("Security Operations", hasTag("security")),
      built("Secure Bunker", hasTag("containment")),
      crisisWork("Security work", evidence.securityBonus),
    ],
    "invoke-government-protocol": [
      scored("Government Trust", lab.politics.governmentTrust),
      {
        label: "Government programmes",
        finding: programmes === 0 ? "None joined" : `${String(programmes)} joined`,
        standing: programmes === 0 ? "weak" : "strong",
      },
      security,
      ...(evidence.legitimacyBonus === 0
        ? []
        : [
            {
              label: "How you have handled this crisis",
              finding:
                evidence.legitimacyBonus > 0 ? "It helps you" : "It counts against you",
              standing:
                evidence.legitimacyBonus > 0 ? ("strong" as const) : ("weak" as const),
            },
          ]),
    ],
    "request-candidate-halt": [
      tested(
        state,
        candidateModelId,
        "corrigibility",
        "Whether it accepts being stopped",
        {
          good: "Your tests say yes",
          bad: "Your tests say no",
        },
      ),
      tested(
        state,
        candidateModelId,
        "true-alignment",
        "Whether it wants what you want",
        {
          good: "Your tests say yes",
          bad: "Your tests say no",
        },
      ),
      {
        label: "How the lab has treated it",
        finding:
          practiceStanding === "strong"
            ? "Well"
            : practiceStanding === "fair"
              ? "Fairly"
              : "Badly",
        standing: practiceStanding,
      },
    ],
  };
}
