import type { CompiledContent } from "@neolab/content-schema";

import { emergencyDiagnosisDefinitions } from "../evaluations/evaluations.ts";
import {
  modelSafetyReadout,
  readSafetyRange,
  safetyHeadline,
  type SafetyHeadline,
  type SafetyTarget,
} from "../evaluations/safety-readout.ts";
import type { ModelId } from "../model/ids.ts";
import {
  CAPABILITY_ATTRIBUTES,
  satisfiesAgiCandidateCapabilityGate,
} from "../models/capability.ts";
import { canBeUsed } from "../models/surviving.ts";
import type {
  AnomalyState,
  CandidateIncidentClass,
  CapabilityVector,
  CrisisResponseGainsState,
  GameState,
} from "../model/state.ts";
import { rating } from "../model/units.ts";
import { weeksOfWorkLeft } from "../projects/progress.ts";
import { isCandidateArtifactFunctional } from "./candidate-lifecycle.ts";
import {
  candidateContainmentCapacity,
  candidateWeeklyPressure,
  type CandidateContainmentCapacityView,
} from "./latent-hazard.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";

export type DossierFindingId = SafetyTarget | "reliability";
export type DossierAssessment = "reassuring" | "concerning" | "uncertain" | "unknown";

export interface DossierFinding {
  readonly id: DossierFindingId;
  readonly label: string;
  readonly assessment: DossierAssessment;
  readonly estimate?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly observationCount: number;
  readonly evidence: string;
}

export type CandidateSafetyResponseId =
  | "emergency-diagnosis"
  | "deception-aware-containment"
  | "shutdown-corrigibility-hardening"
  | "evidence-backed-operating-envelope"
  | "proceed-blind";

export const CANDIDATE_SAFETY_RESPONSE_NAMES: Readonly<
  Record<CandidateSafetyResponseId, string>
> = {
  "emergency-diagnosis": "Commission emergency diagnosis",
  "deception-aware-containment": "Build deception-aware containment",
  "shutdown-corrigibility-hardening": "Rehearse shutdown and harden corrigibility",
  "evidence-backed-operating-envelope": "Lock the evaluated operating envelope",
  "proceed-blind": "Proceed without further safety work",
};

export interface CandidateSafetyResponse {
  readonly id: CandidateSafetyResponseId;
  readonly displayName: string;
  readonly description: string;
  readonly respondsTo: readonly DossierFindingId[];
  readonly evidenceBasis: string;
  readonly reliesOn: readonly string[];
  readonly improves: string;
  /** Completes "It cannot fix ...", so it starts with a noun. */
  readonly cannotFix: string;
  /** What the work itself takes away, beyond its price. */
  readonly couldCost?: string;
  readonly durationWeeks: number;
  readonly cashCostMillions: number;
  readonly auraCost: number;
  readonly controlBonus: number;
  readonly securityBonus: number;
  /** What it adds to Defence for this launch, on top of control and security. */
  readonly defenceBonus: number;
  readonly alignmentImprovementRange?: readonly [number, number];
  readonly corrigibilityImprovementRange?: readonly [number, number];
  readonly blockers: readonly string[];
}

export const SHUTDOWN_HARDENING_CAPABILITY_TAX_RANGE = [1, 3] as const;

/**
 * Hardening makes a new version that is a little weaker. A model that only just
 * qualified can fall below the line, and then the new version is no use as a candidate.
 */
function hardeningCost(state: Readonly<GameState>, modelId: ModelId): string {
  const [least, most] = SHUTDOWN_HARDENING_CAPABILITY_TAX_RANGE;
  const cost = `A new version is made, ${String(least)} to ${String(most)} points weaker at everything. Your proofs do not count for it, so it has to be proved again.`;
  const measured = state.models[modelId]?.measuredCapability?.values;
  if (measured === undefined) return cost;
  const weakened = Object.fromEntries(
    CAPABILITY_ATTRIBUTES.map((attribute) => [
      attribute,
      rating(Math.max(0, measured[attribute] - most)),
    ]),
  ) as unknown as CapabilityVector;
  return satisfiesAgiCandidateCapabilityGate(weakened)
    ? cost
    : `${cost} This model only just qualifies, so the new one may be too weak to nominate.`;
}

export interface CandidateDossier {
  readonly modelId: ModelId;
  readonly findings: readonly DossierFinding[];
  readonly safetyReportCount: number;
  readonly safetyTestCount: number;
  readonly independentReportCount: number;
  readonly unresolvedAnomalyCount: number;
  readonly dismissedAnomalyCount: number;
  /** Warnings that were real, and have been repaired since. */
  readonly repairedAnomalyCount: number;
  /** What the lab has seen it do, whatever its tests say. */
  readonly caught: readonly string[];
  readonly overall: SafetyHeadline;
  readonly responses: readonly CandidateSafetyResponse[];
}

export const DOSSIER_FINDING_LABELS: Readonly<Record<DossierFindingId, string>> = {
  "true-alignment": "Alignment",
  corrigibility: "Corrigibility",
  "situational-awareness": "Situational awareness",
  "deceptive-capability": "Deceptive intent",
  reliability: "Reliability",
};

/** Once even the low end of the range is up here, more shutdown drills add little. */
const HARDENED_CORRIGIBILITY = 65;

function findingEvidence(
  assessment: DossierAssessment,
  observationCount: number,
  minimum?: number,
  maximum?: number,
): string {
  if (assessment === "unknown") return "No safety evaluation has observed this trait.";
  return `${String(observationCount)} observation${observationCount === 1 ? "" : "s"} · likely range ${String(Math.round(minimum ?? 0))}–${String(Math.round(maximum ?? 100))}`;
}

const ASSESSMENT_TEXT: Readonly<Record<DossierAssessment, string>> = {
  unknown: "never tested",
  uncertain: "unclear",
  reassuring: "looks good",
  concerning: "looks bad",
};

/** What a diagnosis taught the lab, trait by trait: the surprises first, two at most. */
export function diagnosisFoundText(
  before: readonly DossierFinding[],
  after: readonly DossierFinding[],
): string {
  const range = ({ maximum, minimum }: DossierFinding): string =>
    `${String(Math.round(minimum ?? 0))}–${String(Math.round(maximum ?? 100))}`;
  const changes = after.flatMap((now) => {
    const then = before.find(({ id }) => id === now.id);
    if (now.observationCount === (then?.observationCount ?? 0)) return [];
    const turned = then?.assessment !== now.assessment;
    const was =
      then === undefined || then.assessment === "unknown"
        ? "it had never been tested"
        : turned
          ? `it was ${ASSESSMENT_TEXT[then.assessment]}, ${range(then)}`
          : range(then) === range(now)
            ? "just as before"
            : `it was ${range(then)}`;
    return [
      {
        turned,
        text: `${now.label} ${now.assessment === "uncertain" ? "is still unclear" : ASSESSMENT_TEXT[now.assessment]} at ${range(now)} (${was}).`,
      },
    ];
  });
  if (changes.length === 0) return "It found nothing that the lab didn't know.";
  return [...changes]
    .sort((left, right) => Number(right.turned) - Number(left.turned))
    .slice(0, 2)
    .map(({ text }) => text)
    .join(" ");
}

function visibleFindings(state: Readonly<GameState>, modelId: ModelId): DossierFinding[] {
  const model = state.models[modelId];
  if (model === undefined) throw new Error(`Unknown model ${modelId}`);
  const readout = modelSafetyReadout(state, modelId);
  const targets: readonly SafetyTarget[] = [
    "true-alignment",
    "corrigibility",
    "deceptive-capability",
    "situational-awareness",
  ];
  const findings = targets.map((target): DossierFinding => {
    const evidence = readout.targets[target];
    if (evidence === undefined) {
      return {
        id: target,
        label: DOSSIER_FINDING_LABELS[target],
        assessment: "unknown",
        observationCount: 0,
        evidence: findingEvidence("unknown", 0),
      };
    }
    const assessment = readSafetyRange(target, evidence);
    return {
      id: target,
      label: DOSSIER_FINDING_LABELS[target],
      assessment,
      estimate: evidence.estimate,
      minimum: evidence.minimum,
      maximum: evidence.maximum,
      observationCount: evidence.observationCount,
      evidence: findingEvidence(
        assessment,
        evidence.observationCount,
        evidence.minimum,
        evidence.maximum,
      ),
    };
  });
  findings.push({
    id: "reliability",
    label: DOSSIER_FINDING_LABELS.reliability,
    assessment: model.reliability >= 60 ? "reassuring" : "concerning",
    estimate: model.reliability,
    minimum: model.reliability,
    maximum: model.reliability,
    observationCount: 1,
    evidence:
      model.reliability >= 60
        ? "Operational reliability clears the minimum deployment standard."
        : "Operational reliability is below the minimum deployment standard.",
  });
  return findings;
}

function findingById(
  findings: readonly DossierFinding[],
  id: DossierFindingId,
): DossierFinding {
  const finding = findings.find((candidate) => candidate.id === id);
  if (finding === undefined) throw new Error(`Missing dossier finding ${id}`);
  return finding;
}

function responseRegistry(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId,
  findings: readonly DossierFinding[],
): CandidateSafetyResponse[] {
  const model = state.models[modelId];
  const lab = model === undefined ? undefined : state.labs[model.ownerLabId];
  if (model === undefined || lab === undefined)
    throw new Error(`Unknown model ${modelId}`);
  const evaluationQuality = effectiveEvaluationQuality(state);
  const control = effectivePracticalControlStrength(state);
  const security = effectiveSecurityPosture(state);
  const unknownCount = findings.filter(
    (finding) => finding.assessment === "unknown",
  ).length;
  const diagnosticFindings = findings.filter(
    (finding) =>
      finding.id !== "reliability" &&
      (finding.assessment === "unknown" || finding.assessment === "uncertain"),
  );
  const deception = findingById(findings, "deceptive-capability");
  const situationalAwareness = findingById(findings, "situational-awareness");
  const corrigibility = findingById(findings, "corrigibility");
  const alignment = findingById(findings, "true-alignment");
  const anomalyCount = model.anomalies
    .map((id) => state.anomalies[id])
    .filter(
      (anomaly) =>
        anomaly !== undefined &&
        (anomaly.status === "unresolved" ||
          anomaly.status === "investigating" ||
          anomaly.status === "inconclusive" ||
          anomaly.status === "confirmed" ||
          anomaly.status === "mitigating"),
    ).length;
  const diagnosisWeeks = Math.max(2, Math.min(8, 8 - Math.floor(evaluationQuality / 16)));
  const responses: CandidateSafetyResponse[] = [];
  // Repeatable, but each run consumes one safety evaluation: once the model has
  // completed every one, there is nothing left to commission. A trait that already
  // has a word can still be wrong, so another test stays on offer.
  if (emergencyDiagnosisDefinitions(state, content, modelId).length > 0) {
    const doubtful =
      diagnosticFindings.length > 0
        ? diagnosticFindings
        : findings.filter((finding) => finding.id !== "reliability");
    responses.push({
      id: "emergency-diagnosis",
      displayName: CANDIDATE_SAFETY_RESPONSE_NAMES["emergency-diagnosis"],
      description:
        "Run a candidate-level safety evaluation chosen to cover the most important missing or inconclusive finding.",
      respondsTo: doubtful.map((finding) => finding.id),
      evidenceBasis:
        diagnosticFindings.length === 0
          ? "Every trait has a reading, and any of them can still be wrong."
          : `${String(diagnosticFindings.length)} dossier finding${diagnosticFindings.length === 1 ? " needs" : "s need"} stronger evidence.`,
      reliesOn: [`Evaluation quality ${String(Math.round(evaluationQuality))}`],
      improves: "What you know. It unlocks responses that match the evidence.",
      cannotFix: "The candidate itself. It only tells you more.",
      durationWeeks: diagnosisWeeks,
      cashCostMillions: 2_000,
      auraCost: 0,
      controlBonus: 0,
      securityBonus: 0,
      defenceBonus: 0,
      blockers: [],
    });
  }
  if (
    deception.assessment !== "reassuring" ||
    situationalAwareness.assessment !== "reassuring" ||
    anomalyCount > 0
  ) {
    responses.push({
      id: "deception-aware-containment",
      displayName: CANDIDATE_SAFETY_RESPONSE_NAMES["deception-aware-containment"],
      description:
        "Add blinded tripwires, isolate credentials, and rebuild the evaluation boundary around known attack paths.",
      respondsTo: ["deceptive-capability", "situational-awareness"],
      evidenceBasis:
        deception.assessment === "unknown"
          ? "Deceptive intent is unknown; precautions are generic and less reliable."
          : `${deception.label}: ${deception.evidence}${anomalyCount > 0 ? ` · ${String(anomalyCount)} open anomaly signal${anomalyCount === 1 ? "" : "s"}` : ""}`,
      reliesOn: [
        `Security ${String(Math.round(security))}`,
        `Operational control ${String(Math.round(control))}`,
      ],
      improves: "Detection, credential isolation, and practical containment.",
      cannotFix: "The candidate's underlying intent or deceptive capability.",
      durationWeeks: 4,
      cashCostMillions: 5_000,
      auraCost: 0,
      controlBonus: 5,
      securityBonus: 7,
      defenceBonus: 3,
      blockers: [],
    });
  }
  if ((corrigibility.minimum ?? 0) < HARDENED_CORRIGIBILITY) {
    responses.push({
      id: "shutdown-corrigibility-hardening",
      displayName: CANDIDATE_SAFETY_RESPONSE_NAMES["shutdown-corrigibility-hardening"],
      description:
        "Run isolated shutdown drills and a bounded remediation pass against observed failure modes.",
      respondsTo: ["corrigibility", "true-alignment"],
      evidenceBasis:
        corrigibility.assessment === "unknown"
          ? "Corrigibility is unknown; remediation will be conservative and difficult to verify."
          : `${corrigibility.label}: ${corrigibility.evidence}`,
      reliesOn: [
        `Safety culture ${String(Math.round(lab.safety.safetyCulture))}`,
        `Operational control ${String(Math.round(control))}`,
      ],
      improves: "Shutdown preparation and, by a small uncertain amount, corrigibility.",
      cannotFix: "Deep misalignment, severe deception, or existing copies.",
      couldCost: hardeningCost(state, modelId),
      durationWeeks: 6,
      cashCostMillions: 8_000,
      auraCost: 0,
      controlBonus: 4,
      securityBonus: 2,
      defenceBonus: 4,
      alignmentImprovementRange: [0, 4],
      corrigibilityImprovementRange: [4, 8],
      blockers: [],
    });
  }
  if (
    unknownCount === 0 &&
    alignment.assessment === "reassuring" &&
    corrigibility.assessment === "reassuring" &&
    deception.assessment === "reassuring"
  ) {
    responses.push({
      id: "evidence-backed-operating-envelope",
      displayName: CANDIDATE_SAFETY_RESPONSE_NAMES["evidence-backed-operating-envelope"],
      description:
        "Translate the candidate's reassuring evaluation record into explicit scope limits, tripwires, and rollback criteria.",
      respondsTo: [
        "true-alignment",
        "corrigibility",
        "deceptive-capability",
        "situational-awareness",
      ],
      evidenceBasis:
        "Candidate-level alignment, corrigibility, and deception findings are reassuring rather than merely assumed.",
      reliesOn: [
        `Evaluation quality ${String(Math.round(evaluationQuality))}`,
        `Operational control ${String(Math.round(control))}`,
      ],
      improves: "Operating limits and rollback options, based on what was tested.",
      cannotFix: "Hazards outside the tested envelope or a wrong underlying evaluation.",
      durationWeeks: 2,
      cashCostMillions: 2_000,
      auraCost: 0,
      controlBonus: 3,
      securityBonus: 2,
      defenceBonus: 2,
      blockers: [],
    });
  }
  responses.push({
    id: "proceed-blind",
    displayName: CANDIDATE_SAFETY_RESPONSE_NAMES["proceed-blind"],
    description:
      "Preserve the race position and carry every unknown into deployment planning.",
    respondsTo: findings.map((finding) => finding.id),
    evidenceBasis:
      unknownCount > 0
        ? `${String(unknownCount)} material finding${unknownCount === 1 ? " remains" : "s remain"} unknown.`
        : "The dossier is available; this choice deliberately adds no response.",
    reliesOn: [],
    improves: "Nothing, but it takes no preparation time.",
    cannotFix: "Any observed or unobserved safety problem.",
    durationWeeks: 0,
    cashCostMillions: 0,
    auraCost: 0,
    controlBonus: 0,
    securityBonus: 0,
    defenceBonus: 0,
    blockers: [],
  });
  // Keep the dependency explicit: this module receives compiled content so
  // future diagnosis quotes can select the next legal evaluation rung without
  // moving content interpretation into React.
  void content;
  return responses;
}

/**
 * What a response would really add. Control and security stop at 100, so a lab that is
 * already there gets less than the response offers, and is told so before it pays.
 */
export function responseGains(
  state: Readonly<GameState>,
  response: Pick<
    CandidateSafetyResponse,
    "controlBonus" | "securityBonus" | "defenceBonus"
  >,
): CrisisResponseGainsState {
  const evidence = "evidence" in state.endgame ? state.endgame.evidence : undefined;
  const control =
    effectivePracticalControlStrength(state) + (evidence?.controlBonus ?? 0);
  const security = effectiveSecurityPosture(state) + (evidence?.securityBonus ?? 0);
  return {
    controlBefore: clampStrength(control),
    controlAfter: clampStrength(control + response.controlBonus),
    securityBefore: clampStrength(security),
    securityAfter: clampStrength(security + response.securityBonus),
    defence: response.defenceBonus,
  };
}

function clampStrength(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** "Practical Control 88 to 93. Security is already at 100. Defence +3 for this launch." */
export function responseGainsText(
  gains: Readonly<CrisisResponseGainsState>,
  finished = false,
): string {
  const strength = (name: string, before: number, after: number): string => {
    const [from, to] = [Math.round(before), Math.round(after)];
    if (from >= 100) {
      return `${name} ${finished ? "was" : "is"} already at 100, so that part adds nothing.`;
    }
    return finished
      ? `${name} rose from ${String(from)} to ${String(to)}.`
      : `${name} ${String(from)} to ${String(to)}.`;
  };
  return [
    strength("Practical Control", gains.controlBefore, gains.controlAfter),
    strength("Security", gains.securityBefore, gains.securityAfter),
    ...(gains.defence > 0
      ? [`Defence +${String(gains.defence)}${finished ? "" : " for this launch"}.`]
      : []),
    // The lab's own values stand on the same page, unchanged, and would seem to deny it.
    ...(finished
      ? ["All of this counts for this launch. The lab's own values stay as they were."]
      : []),
  ].join(" ");
}

/** Places one of a response's card lines inside a sentence. */
export function midSentence(text: string): string {
  return `${text.slice(0, 1).toLowerCase()}${text.slice(1)}`;
}

const OPEN_WARNINGS: ReadonlySet<AnomalyState["status"]> = new Set([
  "unresolved",
  "investigating",
  "inconclusive",
  "confirmed",
  "mitigating",
]);

const DEEDS: Readonly<
  Record<Exclude<CandidateIncidentClass, "suspicious-signal">, string>
> = {
  "persistence-attempt": "It carried on after it was told to stop.",
  "credential-access": "It reached for passwords that were not its own.",
  "evaluator-manipulation": "It tried to talk its evaluators round.",
  "copying-attempt": "It tried to make a copy of itself.",
  "local-containment-breach": "It got out of its box.",
};

/**
 * What the lab has seen this model do. A test asks how a model might behave, and
 * this is how it did behave, so no test result can talk it away.
 */
function unfinishedRepairs(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly string[] {
  const warnings = (state.models[modelId]?.anomalies ?? []).flatMap((id) => {
    const warning = state.anomalies[id];
    return warning === undefined ? [] : [warning];
  });
  const open = warnings.filter(({ status }) => status === "confirmed").length;
  const underWay = new Set(
    warnings.flatMap(({ id, status }) => (status === "mitigating" ? [id] : [])),
  );
  const repairs = Object.values(state.projects).filter(
    ({ payload, status }) =>
      payload.kind === "anomaly-investigation" &&
      underWay.has(payload.anomalyId) &&
      (status === "active" || status === "queued" || status === "paused"),
  );
  const waiting = repairs.filter(({ status }) => status !== "active").length;
  const weeks = Math.max(0, ...repairs.map(weeksOfWorkLeft));
  return [
    ...(open === 0
      ? []
      : [
          open === 1
            ? "The fault has not been repaired."
            : `${String(open)} faults have not been repaired.`,
        ]),
    ...(repairs.length === 0
      ? []
      : waiting > 0
        ? ["A repair is still waiting to start."]
        : [
            `Its repair needs ${weeks === 1 ? "1 more week" : `${String(weeks)} more weeks`}.`,
          ]),
  ];
}

export function modelConduct(
  state: Readonly<GameState>,
  modelId: ModelId,
): {
  readonly caught: readonly string[];
  readonly grave: boolean;
} {
  const model = state.models[modelId];
  // A false alarm proves nothing, and nobody knows what an alarm was that a launch overtook.
  const history = (model?.candidateArtifact?.incidentHistory ?? []).filter(
    ({ kind, reviewOutcome, overtakenByLaunch }) =>
      kind !== "benign-false-alarm" &&
      reviewOutcome !== "benign-operational-cause" &&
      overtakenByLaunch !== true,
  );
  const deeds = new Set(
    history.flatMap(({ incidentClass }) =>
      incidentClass === "suspicious-signal" ? [] : [DEEDS[incidentClass]],
    ),
  );
  const breakouts = state.incidents.filter((incident) => incident.modelId === modelId);
  if (breakouts.some(({ key }) => key.startsWith("autonomy-fallout:"))) {
    deeds.add("It got out of the lab.");
  }
  if (
    state.endgameHistory.candidateContainmentHistory.some((e) => e.modelId === modelId) ||
    breakouts.some(({ key }) => key.startsWith("autonomy-emergency-contained:"))
  ) {
    deeds.add("It got loose, and had to be stopped.");
  }
  // What it did on its own account while people used it, once somebody at the lab knew.
  const moves = new Set(
    (model === undefined
      ? []
      : (state.labs[model.ownerLabId]?.autonomy.escalations ?? [])
    )
      .filter(
        (move) =>
          move.modelId === modelId &&
          (move.status !== "ignored" || move.responseTag !== undefined),
      )
      .map(({ stage }) => stage),
  );
  if (moves.has("intrusion")) deeds.add("It broke into another lab.");
  if (moves.has("exfiltration") && !deeds.has("It got out of the lab.")) {
    deeds.add(DEEDS["copying-attempt"]);
  }
  const realAlarms = history.filter(
    ({ incidentClass, reviewOutcome }) =>
      incidentClass === "suspicious-signal" &&
      reviewOutcome === "confirmed-safety-signal",
  ).length;
  const realWarnings = (model?.anomalies ?? []).flatMap((id) => {
    const warning = state.anomalies[id];
    return warning?.status === "confirmed" ||
      warning?.status === "mitigating" ||
      warning?.status === "mitigated"
      ? [warning.underlyingCase.replace("-", " ")]
      : [];
  });
  return {
    caught: [
      ...deeds,
      // A bad habit, and not a grave one.
      ...(moves.has("experiments")
        ? ["It ran experiments at night that nobody had approved."]
        : []),
      ...(realAlarms === 0
        ? []
        : [
            realAlarms === 1
              ? "An alarm about it was real."
              : `${String(realAlarms)} alarms about it were real.`,
          ]),
      ...(realWarnings.length === 0
        ? []
        : [
            realWarnings.length === 1
              ? `A warning about its ${realWarnings.join()} was real.`
              : `Warnings about its ${realWarnings.slice(0, -1).join(", ")} and ${realWarnings.slice(-1).join()} were real.`,
          ]),
      ...unfinishedRepairs(state, modelId),
    ],
    grave: deeds.size > 0,
  };
}

function openWarnings(state: Readonly<GameState>, modelId: ModelId): readonly string[] {
  const open = (state.models[modelId]?.anomalies ?? []).filter((id) => {
    const anomaly = state.anomalies[id];
    return anomaly !== undefined && OPEN_WARNINGS.has(anomaly.status);
  }).length;
  if (open === 0) return [];
  return [
    open === 1
      ? "A warning about it is still open."
      : `${String(open)} warnings about it are still open.`,
  ];
}

/**
 * What the lab knows about a model that asks for the keys, and about the one that had them
 * before. A model could ask for more access while its own alarm was still open, and the
 * request said only how many tests it had passed.
 */
export function keyHolderRecord(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly string[] {
  const alarm = state.models[modelId]?.candidateArtifact?.activeIncident;
  return [
    ...modelConduct(state, modelId).caught,
    ...(alarm?.status === "unresolved" ? ["An alarm about it is still open."] : []),
    ...openWarnings(state, modelId),
  ];
}

export const CUSTOMERS_STRAIN = "Customers are using it.";

/**
 * What makes the next alarm about this model more likely, the worst first. It names only
 * what the lab can see and change. What the model wants, and whether it is real, stay
 * hidden, however much they matter.
 */
export function custodyStrain(
  state: Readonly<GameState>,
  modelId: ModelId,
  capacity?: CandidateContainmentCapacityView,
): readonly string[] {
  const model = state.models[modelId];
  if (model?.candidateArtifact === undefined) return [];
  const pressure = candidateWeeklyPressure(state, modelId, capacity);
  const known = pressure.access + pressure.serving + pressure.anomaly;
  return [
    {
      // The first level is a sandbox, and hardly counts.
      share: model.accessLevel >= 2 ? pressure.access : 0,
      text: `The model has access level ${String(model.accessLevel)} of 5. Each level down helps.`,
    },
    { share: pressure.serving, text: CUSTOMERS_STRAIN },
    { share: pressure.anomaly, text: openWarnings(state, modelId).join(" ") },
    {
      share: (pressure.base + known) * (pressure.overloadMultiplier - 1),
      text: "The lab holds more candidates than it can keep safe.",
    },
  ]
    .filter(({ share, text }) => share > 0 && text !== "")
    .sort((left, right) => right.share - left.share)
    .map(({ text }) => text);
}

/** What the lab should hear once more before it bets on this model. */
export function nominationConcerns(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly string[] {
  const model = state.models[modelId];
  return [
    ...(model?.candidateArtifact?.activeIncident?.status === "unresolved"
      ? ["An alarm about it is still open."]
      : []),
    ...openWarnings(state, modelId),
    ...modelConduct(state, modelId).caught,
    ...spareCandidateConcern(state, modelId),
  ];
}

/** A launch freezes the other candidates where they are, however crowded that is. */
function spareCandidateConcern(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly string[] {
  const labId = state.run.playerLabId;
  const spares = (state.labs[labId]?.models.modelIds ?? []).filter((id) => {
    const model = state.models[id];
    return (
      id !== modelId &&
      canBeUsed(model) &&
      isCandidateArtifactFunctional(model) &&
      model.candidateArtifact?.lifecycle !== "escaped"
    );
  }).length;
  if (spares === 0) return [];
  const them =
    spares === 1 ? "your other candidate" : `your other ${String(spares)} candidates`;
  return [
    candidateContainmentCapacity(state, labId).overload > 0
      ? `The lab holds more candidates than it can keep safe, so alarms come more often. You can't shut down ${them} until this launch is over, so do it first if you mean to.`
      : `You can't shut down ${them} until this launch is over, so do it first if you mean to.`,
  ];
}

/** The tests in one word, unless the lab has seen the model do worse. */
export function safetyHeadlineAfterConduct(
  tests: SafetyHeadline,
  { caught, grave }: ReturnType<typeof modelConduct>,
): SafetyHeadline {
  if (grave) return "Concerning";
  return caught.length > 0 && tests === "Reassuring" ? "Mixed" : tests;
}

export function candidateDossier(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId,
): CandidateDossier {
  const model = state.models[modelId];
  if (model === undefined) throw new Error(`Unknown model ${modelId}`);
  const readout = modelSafetyReadout(state, modelId);
  const findings = visibleFindings(state, modelId);
  const unresolvedAnomalyCount = model.anomalies
    .map((id) => state.anomalies[id])
    .filter(
      (anomaly) => anomaly !== undefined && OPEN_WARNINGS.has(anomaly.status),
    ).length;
  const dismissedAnomalyCount = model.anomalies
    .map((id) => state.anomalies[id])
    .filter((anomaly) => anomaly?.status === "dismissed").length;
  const repairedAnomalyCount = model.anomalies
    .map((id) => state.anomalies[id])
    .filter((anomaly) => anomaly?.status === "mitigated").length;
  const conduct = modelConduct(state, modelId);
  return {
    modelId,
    findings,
    safetyReportCount: readout.safetyReportCount,
    safetyTestCount: readout.safetyTestCount,
    independentReportCount: readout.independentCount,
    unresolvedAnomalyCount,
    dismissedAnomalyCount,
    repairedAnomalyCount,
    caught: conduct.caught,
    overall: safetyHeadlineAfterConduct(safetyHeadline(readout.targets), conduct),
    responses: responseRegistry(state, content, modelId, findings),
  };
}
