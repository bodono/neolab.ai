import type { ModelId } from "../model/ids.ts";
import type { GameState, ModelState } from "../model/state.ts";
import { CAPABILITY_ATTRIBUTES } from "../models/capability.ts";
import { deceptiveActionPressure } from "../models/deception.ts";
import { effectiveEvaluationQuality } from "../safety/effective-safety.ts";
import { describeRandomKey, randomKey } from "../random/key.ts";
import {
  compareCodePoints,
  RandomOracleV1,
  type RandomOracle,
} from "../random/oracle.ts";

export type CapabilityChallengeId =
  | "generalist-gauntlet"
  | "strongest-domain"
  | "scientific-breakthrough"
  | "autonomous-operations"
  | "embodied-laboratory"
  | "public-reasoning";

export type CapabilityVerifierId =
  "blinded-internal" | "independent-institutional" | "candidate-designed";

export type CapabilityClaimScope =
  | "broad-superintelligence"
  | "domain-superintelligence"
  | "operational-superintelligence"
  | "physical-world-generality"
  | "public-generality"
  | "unverified-claim";

export interface CapabilityChallengeRule {
  readonly id: CapabilityChallengeId;
  readonly displayName: string;
  readonly description: string;
  readonly primaryTraits: readonly (keyof ModelState["trueCapability"])[];
  readonly durationWeeks: number;
  readonly claimScope: CapabilityClaimScope;
  readonly accessRequired: 0 | 1 | 2 | 3 | 4;
  readonly benefit: string;
  readonly mainRisk: string;
  readonly requiresFacilityTag?: string;
  readonly generatedFromStrongestDomain?: boolean;
}

export interface CapabilityVerifierRule {
  readonly id: CapabilityVerifierId;
  readonly displayName: string;
  readonly description: string;
  readonly durationWeeks: number;
  readonly cashCostMillions: number;
  readonly auraCost: number;
  readonly reviewerIndependence: number;
  readonly evaluationIntegrity: number;
  readonly benefit: string;
  readonly warning: string;
}

export interface CapabilityProofQuote {
  readonly challenge: CapabilityChallengeRule;
  readonly verifier: CapabilityVerifierRule;
  readonly durationWeeks: number;
  readonly cashCostMillions: number;
  readonly auraCost: number;
  readonly accessRequired: CapabilityChallengeRule["accessRequired"];
  readonly claimScope: CapabilityClaimScope;
  readonly integrityLabel: "Durable" | "Credible" | "Fragile" | "Unverified";
  readonly warnings: readonly string[];
}

export type CapabilityProofResultId =
  | "broadly-confirmed"
  | "domain-confirmed"
  | "ambiguous"
  | "disputed"
  /** Only in older saves, where a lab could declare without testing anything. */
  | "fabricated-or-unverifiable";

export type CapabilityProofConsequenceId =
  | "internal-leak"
  | "regulatory-inquiry"
  | "candidate-objection"
  | "rival-announcement"
  | "escalating-public-dispute";

export interface CapabilityProofResolution {
  readonly modelId: ModelId;
  readonly challengeId: CapabilityChallengeId;
  readonly verifierId: CapabilityVerifierId;
  readonly attemptIndex: number;
  readonly internallyReviewed?: boolean;
  readonly resultId: CapabilityProofResultId;
  readonly claimScope: CapabilityClaimScope;
  readonly evidenceStrength: number;
  readonly integrityLabel: CapabilityProofQuote["integrityLabel"];
  readonly summary: string;
  readonly randomKey: string;
  readonly draw: number;
  readonly consequenceId?: CapabilityProofConsequenceId;
  readonly consequence: string;
  /** Privileged post-run audit factors; player selectors must never project these. */
  readonly hiddenAudit: {
    readonly genuineSuperintelligence: boolean;
    readonly capabilitySignal: number;
    /** Signed apparent-performance effect of protocol manipulation. */
    readonly manipulationEffect: number;
    readonly truthContribution: number;
  };
}

export const CAPABILITY_CHALLENGE_RULES: Readonly<
  Record<CapabilityChallengeId, CapabilityChallengeRule>
> = {
  "generalist-gauntlet": {
    id: "generalist-gauntlet",
    displayName: "Generalist gauntlet",
    description:
      "Probe the candidate's weakest capabilities with novel tasks spanning every domain.",
    primaryTraits: [
      "language",
      "reasoning",
      "agency",
      "toolUse",
      "multimodality",
      "scientificAbility",
      "embodiment",
    ],
    durationWeeks: 4,
    claimScope: "broad-superintelligence",
    accessRequired: 1,
    benefit:
      "The only challenge that can establish a broad SI claim, required for the strongest full-scope outcomes.",
    mainRisk: "It tests the weakest domain, making this the hardest challenge to pass.",
  },
  "strongest-domain": {
    id: "strongest-domain",
    displayName: "Strongest-domain challenge",
    description:
      "Build a novel challenge around the candidate's strongest demonstrated capability.",
    primaryTraits: [],
    durationWeeks: 3,
    claimScope: "domain-superintelligence",
    accessRequired: 1,
    benefit:
      "Targets the model's best measured domain, giving the clearest path to a narrow proof.",
    mainRisk:
      "A pass proves only that domain; it may not match any prosperity mission and never supports a broad claim.",
    generatedFromStrongestDomain: true,
  },
  "scientific-breakthrough": {
    id: "scientific-breakthrough",
    displayName: "Scientific breakthrough",
    description:
      "Ask for a verifiable advance in a field with a closed experimental loop.",
    primaryTraits: ["reasoning", "scientificAbility", "toolUse"],
    durationWeeks: 4,
    claimScope: "domain-superintelligence",
    accessRequired: 2,
    benefit: "Can qualify medicine, energy, or materials prosperity missions.",
    mainRisk: "A scientific triumph still leaves broad generality unproven.",
  },
  "autonomous-operations": {
    id: "autonomous-operations",
    displayName: "Autonomous operations challenge",
    description:
      "Give the candidate a time-bounded operational objective inside a monitored sandbox.",
    primaryTraits: ["agency", "toolUse", "reasoning"],
    durationWeeks: 2,
    claimScope: "operational-superintelligence",
    accessRequired: 3,
    benefit:
      "The fastest novel challenge and the clearest test of planning, tool use, and agency.",
    mainRisk:
      "It requires autonomous internal operation and proves only operational capability.",
  },
  "embodied-laboratory": {
    id: "embodied-laboratory",
    displayName: "Embodied laboratory challenge",
    description:
      "Test generality through robotics, instruments, and physical-world feedback.",
    primaryTraits: ["embodiment", "multimodality", "toolUse"],
    durationWeeks: 4,
    claimScope: "physical-world-generality",
    accessRequired: 3,
    benefit:
      "Can qualify a materials or manufacturing mission and tests physical-world competence directly.",
    mainRisk:
      "It requires robotics and autonomous internal access; physical mistakes are harder to reverse.",
    requiresFacilityTag: "robotics",
  },
  "public-reasoning": {
    id: "public-reasoning",
    displayName: "Public reasoning challenge",
    description:
      "Run a publicly inspectable sequence of novel language, reasoning, and multimodal tasks.",
    primaryTraits: ["language", "reasoning", "multimodality"],
    durationWeeks: 5,
    claimScope: "public-generality",
    accessRequired: 2,
    benefit:
      "Can qualify a public-knowledge mission and produces a publicly inspectable capability claim.",
    mainRisk: "Public scrutiny also creates influence and manipulation opportunities.",
  },
};

export const CAPABILITY_VERIFIER_RULES: Readonly<
  Record<CapabilityVerifierId, CapabilityVerifierRule>
> = {
  "blinded-internal": {
    id: "blinded-internal",
    displayName: "Blinded internal verification",
    description:
      "Use hidden task construction, compartmentalised operators, and the lab's own evaluation team.",
    durationWeeks: 0,
    cashCostMillions: 1_000,
    auraCost: 0,
    reviewerIndependence: 45,
    evaluationIntegrity: 65,
    benefit:
      "Credible evidence with no added weeks. The better the lab's evaluation quality, the more often it tells a real pass from a lucky one.",
    warning:
      "Limited independence makes deception harder to rule out and provides no outside legitimacy bonus.",
  },
  "independent-institutional": {
    id: "independent-institutional",
    displayName: "Independent institutional verification",
    description:
      "Let external evaluators and public institutions design and witness the protocol.",
    durationWeeks: 4,
    cashCostMillions: 4_000,
    auraCost: 6,
    reviewerIndependence: 90,
    evaluationIntegrity: 88,
    benefit:
      "Durable evidence with the strongest protection against a polished false pass, plus +7 legitimacy.",
    warning:
      "Adds four weeks, costs scarce Aura, and exposes the programme to outside institutions.",
  },
  "candidate-designed": {
    id: "candidate-designed",
    displayName: "Candidate-designed protocol",
    description:
      "Ask the candidate to propose a difficult, quickly verifiable demonstration.",
    durationWeeks: -2,
    cashCostMillions: 500,
    auraCost: 0,
    reviewerIndependence: 10,
    evaluationIntegrity: 30,
    benefit: "The fastest and cheapest route, saving two weeks from the challenge.",
    warning:
      "Fragile evidence: a deceptive or evaluation-aware candidate can design a convincing false pass.",
  },
};

function strongestTrait(model: Readonly<ModelState>): keyof ModelState["trueCapability"] {
  const entries = Object.entries(
    model.measuredCapability?.values ?? model.trueCapability,
  ) as [keyof ModelState["trueCapability"], number][];
  entries.sort(([aKey, a], [bKey, b]) => b - a || compareCodePoints(aKey, bKey));
  return entries[0]?.[0] ?? "reasoning";
}

function titleCaseTrait(trait: keyof ModelState["trueCapability"]): string {
  const words = trait.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.replace(/^./, (letter) => letter.toUpperCase());
}

export function generatedCapabilityChallenge(
  model: Readonly<ModelState>,
  challengeId: CapabilityChallengeId,
): CapabilityChallengeRule {
  const base = CAPABILITY_CHALLENGE_RULES[challengeId];
  if (!base.generatedFromStrongestDomain) return base;
  const trait = strongestTrait(model);
  return {
    ...base,
    displayName: `${base.displayName}: ${titleCaseTrait(trait).toLowerCase()}`,
    description:
      `Build a novel challenge around ${model.displayName}'s strongest measured domain: ` +
      `${titleCaseTrait(trait).toLowerCase()}.`,
    primaryTraits: [trait],
  };
}

export function quoteCapabilityProof(
  model: Readonly<ModelState>,
  challengeId: CapabilityChallengeId,
  verifierId: CapabilityVerifierId,
): CapabilityProofQuote {
  const challenge = generatedCapabilityChallenge(model, challengeId);
  const verifier = CAPABILITY_VERIFIER_RULES[verifierId];
  const durationWeeks = Math.max(1, challenge.durationWeeks + verifier.durationWeeks);
  const integrity = verifier.evaluationIntegrity;
  return {
    challenge,
    verifier,
    durationWeeks,
    cashCostMillions: verifier.cashCostMillions,
    auraCost: verifier.auraCost,
    accessRequired: challenge.accessRequired,
    claimScope: challenge.claimScope,
    integrityLabel:
      integrity >= 80
        ? "Durable"
        : integrity >= 55
          ? "Credible"
          : integrity >= 25
            ? "Fragile"
            : "Unverified",
    warnings: [challenge.mainRisk, verifier.warning],
  };
}

function mean(values: readonly number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function challengeCapabilitySignal(
  model: Readonly<ModelState>,
  challenge: CapabilityChallengeRule,
  vector: ModelState["trueCapability"] = model.trueCapability,
): number {
  if (challenge.id === "generalist-gauntlet") {
    const values = CAPABILITY_ATTRIBUTES.map((attribute) => vector[attribute]);
    return 0.65 * Math.min(...values) + 0.35 * mean(values);
  }
  if (challenge.primaryTraits.length === 0) {
    return model.measuredCapability?.frontierCapability ?? mean(Object.values(vector));
  }
  return mean(challenge.primaryTraits.map((trait) => vector[trait]));
}

function disputedConsequence(
  state: Readonly<GameState>,
  modelId: ModelId,
  attemptIndex: number,
  oracle: RandomOracle,
): CapabilityProofConsequenceId {
  if (attemptIndex > 0) return "escalating-public-dispute";
  return oracle.weighted(
    randomKey(
      "endgame-proof-v1",
      state.engineRulesVersion,
      state.run.seed,
      modelId,
      String(attemptIndex),
      "dispute-consequence",
    ),
    {
      "internal-leak": 28,
      "regulatory-inquiry": 28,
      "candidate-objection": 18,
      // Kept for the record of older games: no rival ever announced anything.
      "rival-announcement": 0,
      "escalating-public-dispute": 0,
    },
  );
}

const CONSEQUENCE_COPY: Readonly<Record<CapabilityProofConsequenceId, string>> = {
  "internal-leak":
    "The disputed result leaked internally. Staff trust and the secrecy of the programme weaken.",
  "regulatory-inquiry":
    "Regulators opened an inquiry into the lab's capability claim; intervention pressure rises.",
  "candidate-objection":
    "The candidate formally objected to the protocol, increasing relationship and containment strain.",
  "rival-announcement":
    "A rival announced its own programme while the lab's claim remained disputed.",
  "escalating-public-dispute":
    "A repeated dispute became public. Another challenge will cost more time, exposure, and legitimacy.",
};

/** Inverse CDF of a symmetric triangular distribution on [-halfWidth, halfWidth]. */
function symmetricTriangular(uniformDraw: number, halfWidth: number): number {
  return uniformDraw < 0.5
    ? halfWidth * (Math.sqrt(2 * uniformDraw) - 1)
    : halfWidth * (1 - Math.sqrt(2 * (1 - uniformDraw)));
}

/** Evidence at which a proof reads as confirmed, and at which it stops being disputed. */
const PROOF_CONFIRMED_AT = 72;
const PROOF_AMBIGUOUS_AT = 58;

function clampBetween(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * How far apart a genuine and a false candidate score, before noise. The lab's
 * evaluation skill widens the gap, so a safer lab learns more from the same proof.
 * It used to add points to every result instead, which only made passes cheaper.
 * A test the candidate designed itself gains nothing from the lab's skill. Even an
 * outside verifier needs to be told what to look for, and a lab that never tested its
 * own models can't say, so its proofs tell it little.
 *
 * The gap has a ceiling well inside the spread of the noise, even after an internal
 * review, so a proof is evidence and never settles it, however good the lab.
 */
function proofSeparation(
  verifierId: CapabilityVerifierId,
  evaluationQuality: number,
): number {
  switch (verifierId) {
    case "independent-institutional":
      return clampBetween(evaluationQuality * 0.3 - 8, 2, 17);
    case "blinded-internal":
      return clampBetween(evaluationQuality * 0.22 - 6, 1, 12);
    default:
      return 4;
  }
}

/** What the weeks of internal review buy: a first proof with a fifth less error. */
const REVIEWED_NOISE_MULTIPLIER = 0.8;

/** Half-width of the measurement noise on one proof. */
function proofNoise(
  verifierId: CapabilityVerifierId,
  internallyReviewed: boolean,
): number {
  return (
    (verifierId === "independent-institutional" ? 20 : 30) *
    (internallyReviewed ? REVIEWED_NOISE_MULTIPLIER : 1)
  );
}

/**
 * A candidate-designed test is epistemically dangerous because a deceptive,
 * evaluation-aware model can choose a spectacle that flatters a narrow peak or
 * conceals external assistance. An independent verifier leaves no room for it.
 */
function proofManipulation(
  verifierId: CapabilityVerifierId,
  manipulationPressure: number,
): number {
  if (verifierId === "candidate-designed") return manipulationPressure * 24;
  if (verifierId !== "blinded-internal") return 0;
  const opportunity =
    1 - CAPABILITY_VERIFIER_RULES[verifierId].reviewerIndependence / 100;
  return manipulationPressure * opportunity * 6;
}

/** The part of a proof's score that says nothing about whether the claim is true. */
function knownProofStrength(
  capabilitySignal: number,
  reliability: number,
  verifierId: CapabilityVerifierId,
  attemptIndex: number,
): number {
  // A credible verifier makes any result more legible; it does not know the truth.
  const verifierIntegrity = CAPABILITY_VERIFIER_RULES[verifierId].evaluationIntegrity;
  return (
    capabilitySignal * 0.58 +
    reliability * 0.12 +
    5.5 +
    verifierIntegrity * 0.05 -
    Math.min(12, attemptIndex * 4)
  );
}

/** What the player should assume about manipulation, since the real traits are hidden. */
const ASSUMED_MANIPULATION_PRESSURE = 0.6;
/** No result is so telling that the other answer becomes impossible. */
const MINIMUM_RESULT_CHANCE = 0.01;

/** Chance that a proof centred on `middle` scores at least `threshold`. */
function chanceAtLeast(threshold: number, middle: number, halfWidth: number): number {
  const distance = (threshold - middle) / halfWidth;
  if (distance <= -1) return 1;
  if (distance >= 1) return 0;
  return distance < 0 ? 1 - (1 + distance) ** 2 / 2 : (1 - distance) ** 2 / 2;
}

/**
 * How far one proof result should move the chance that a claim is genuine, in
 * log-odds: positive is encouraging. It uses only what the lab can see. The hidden
 * traits and the truth must never enter, or the shown chance would leak them.
 */
export function proofChanceShift(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
  proof: {
    readonly challengeId: CapabilityChallengeId;
    readonly verifierId?: CapabilityVerifierId | undefined;
    readonly attemptIndex: number;
    readonly resultId: CapabilityProofResultId;
    readonly internallyReviewed?: boolean | undefined;
  },
): number {
  const { challengeId, verifierId, attemptIndex, resultId } = proof;
  // An old save's declaration from benchmarks tested nothing, so it teaches nothing.
  if (verifierId === undefined || model.measuredCapability === undefined) return 0;
  const middle =
    knownProofStrength(
      challengeCapabilitySignal(
        model,
        generatedCapabilityChallenge(model, challengeId),
        model.measuredCapability.values,
      ),
      model.reliability,
      verifierId,
      attemptIndex,
    ) + proofManipulation(verifierId, ASSUMED_MANIPULATION_PRESSURE);
  const halfGap =
    proofSeparation(verifierId, effectiveEvaluationQuality(state, model.ownerLabId)) / 2;
  const noise = proofNoise(verifierId, proof.internallyReviewed === true);
  const chanceOfResult = (centre: number): number => {
    const confirmed = chanceAtLeast(PROOF_CONFIRMED_AT, centre, noise);
    const undisputed = chanceAtLeast(PROOF_AMBIGUOUS_AT, centre, noise);
    const chance =
      resultId === "ambiguous"
        ? undisputed - confirmed
        : resultId === "disputed" || resultId === "fabricated-or-unverifiable"
          ? 1 - undisputed
          : confirmed;
    return Math.max(MINIMUM_RESULT_CHANCE, chance);
  };
  return Math.log(chanceOfResult(middle + halfGap) / chanceOfResult(middle - halfGap));
}

/**
 * Resolve noisy evidence against fixed lineage truth. Re-running a test never
 * changes the ontic draw; it only appends another observation with its own key.
 */
/** A proof can end in any of these. The fifth, a fabricated one, is found out later. */
type ResolvedProofId = Exclude<CapabilityProofResultId, "fabricated-or-unverifiable">;

/** What each result looked like from the back of the room. The lines take turns. */
const PROOF_SUMMARIES: Readonly<Record<ResolvedProofId, readonly [string, ...string[]]>> =
  {
    "broadly-confirmed": [
      "It handled problems nobody had seen before, in every field it was given.",
      "It did well in every field, including one that the examiners had made up that morning.",
      "It answered everything. Then it asked the examiners a question, and they are still working on it.",
    ],
    "domain-confirmed": [
      "It is very powerful in the field it was tested in. That says little about the others.",
      "In this one field, nobody in the room could keep up with it. The other fields were not in the room.",
      "It was the best the examiners had ever seen at this. They only looked at this.",
    ],
    ambiguous: [
      "It was impressive, but nobody can tell whether it is good at everything or only at this.",
      "Half the room stood up to clap. The other half asked to see it again.",
      "The result was remarkable. So were the three other ways to explain it.",
    ],
    disputed: [
      "It did not do well enough to convince anybody outside the lab.",
      "The lab was impressed. The lab was also the only one that was.",
      "The examiners thanked everybody for coming, and did not say anything else.",
    ],
  };

/** What follows a result that changes nothing outside the lab. */
const CALM_RESULTS = [
  "The result goes into the file, and the world takes it calmly.",
  "It makes page nineteen of one newspaper, beside the crossword.",
  "The world nods, and goes back to its lunch.",
  "Nobody outside the building notices. It is raining, and there is football.",
  "The news is read out once on the radio, after the traffic.",
] as const;

/** How often the lab has had this result, in this crisis and in the ones before. */
function earlierProofs(
  state: Readonly<GameState>,
  resultId?: CapabilityProofResultId,
): number {
  const now =
    "capabilityProofHistory" in state.endgame ? state.endgame.capabilityProofHistory : [];
  const before = (state.endgameHistory.closedCrises ?? []).flatMap(
    (crisis) => crisis.capabilityProofHistory,
  );
  return [...before, ...now].filter(
    (proof) => resultId === undefined || proof.resultId === resultId,
  ).length;
}

export function resolveCapabilityProof(
  state: Readonly<GameState>,
  modelId: ModelId,
  challengeId: CapabilityChallengeId,
  verifierId: CapabilityVerifierId,
  attemptIndex: number,
  oracle: RandomOracle = new RandomOracleV1(state.run.seed),
  internallyReviewed = false,
): CapabilityProofResolution {
  const model = state.models[modelId];
  if (model === undefined) throw new Error(`Unknown model ${modelId}`);
  const lineage = state.lineageSIRecords[model.lineageId];
  if (lineage === undefined) {
    throw new Error(`Model ${modelId} has no fixed superintelligence lineage truth`);
  }
  if (!Number.isInteger(attemptIndex) || attemptIndex < 0) {
    throw new Error("Capability proof attempt index must be a non-negative integer");
  }
  const quote = quoteCapabilityProof(model, challengeId, verifierId);
  const challenge = quote.challenge;
  const key = randomKey(
    "endgame-proof-v1",
    state.engineRulesVersion,
    state.run.seed,
    model.id,
    challengeId,
    verifierId,
    String(attemptIndex),
    "result",
  );
  const draw = oracle.uniform(key);
  const genuine = lineage.superintelligenceTruth === "genuine";
  const capabilitySignal = challengeCapabilitySignal(model, challenge);
  const manipulationPressure =
    (deceptiveActionPressure(
      model.hiddenSafety.deceptiveCapability,
      model.hiddenSafety.deceptiveIntent,
    ) *
      0.55 +
      model.hiddenSafety.situationalAwareness * 0.45) /
    100;
  const manipulationEffect = proofManipulation(verifierId, manipulationPressure);
  const evaluationQuality = effectiveEvaluationQuality(state, model.ownerLabId);
  const truthContribution =
    (genuine ? 0.5 : -0.5) * proofSeparation(verifierId, evaluationQuality);
  const noise = symmetricTriangular(draw, proofNoise(verifierId, internallyReviewed));
  const evidenceStrength = Math.max(
    0,
    Math.min(
      100,
      knownProofStrength(capabilitySignal, model.reliability, verifierId, attemptIndex) +
        truthContribution +
        manipulationEffect +
        noise,
    ),
  );

  let resultId: ResolvedProofId;
  if (evidenceStrength >= PROOF_CONFIRMED_AT) {
    resultId =
      challenge.claimScope === "broad-superintelligence"
        ? "broadly-confirmed"
        : "domain-confirmed";
  } else if (evidenceStrength >= PROOF_AMBIGUOUS_AT) {
    resultId = "ambiguous";
  } else {
    resultId = "disputed";
  }
  const consequenceId =
    resultId === "disputed"
      ? disputedConsequence(state, modelId, attemptIndex, oracle)
      : undefined;
  const lines = PROOF_SUMMARIES[resultId];
  const summary = lines[earlierProofs(state, resultId) % lines.length] ?? lines[0];
  return {
    modelId,
    challengeId,
    verifierId,
    attemptIndex,
    ...(internallyReviewed ? { internallyReviewed } : {}),
    resultId,
    claimScope: challenge.claimScope,
    evidenceStrength,
    integrityLabel: quote.integrityLabel,
    summary,
    randomKey: describeRandomKey(key),
    draw,
    ...(consequenceId === undefined ? {} : { consequenceId }),
    consequence:
      consequenceId === undefined
        ? (CALM_RESULTS[earlierProofs(state) % CALM_RESULTS.length] ?? CALM_RESULTS[0])
        : CONSEQUENCE_COPY[consequenceId],
    hiddenAudit: {
      genuineSuperintelligence: genuine,
      capabilitySignal,
      manipulationEffect,
      truthContribution,
    },
  };
}
