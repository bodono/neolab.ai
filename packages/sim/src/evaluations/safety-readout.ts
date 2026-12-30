import type { EvaluationTarget } from "@neolab/content-schema";

import type { ModelId } from "../model/ids.ts";
import type { EvaluationState, GameState } from "../model/state.ts";
import {
  CANDOUR_BIAS_MAX,
  DECEPTIVE_MASKING_MAX,
  DISMISSED_ANOMALY_BIAS_MAX,
  DISMISSED_ANOMALY_BIAS_STEP,
  DISMISSED_ANOMALY_COUNT_FLAG,
  MASKING_INDEPENDENCE_RELIEF,
} from "./evaluations.ts";

/**
 * The player-facing rollup of what is known about a model's safety.
 *
 * Capability is exact from the moment training ends; these four targets are
 * the only numbers in the game the player must buy evidence for, and the only
 * ones that evidence can misreport. Every systematic error in evaluation is a
 * reassuring one -- institutional bias and deceptive masking both push
 * alignment and corrigibility up and push situational awareness and deceptive
 * capability down. The player sees one likely range that combines a share of
 * that one-sided allowance with a share of the symmetric measurement noise.
 * Additional reports narrow the noise; independent reports begin with a much
 * smaller systematic allowance.
 *
 * The range is right about nine times in ten, not always. When it covered the
 * largest possible error it could never be wrong, so a word earned from it was a
 * certainty, and it stayed too wide to say anything about most candidates.
 */

export const SAFETY_TARGETS = [
  "true-alignment",
  "corrigibility",
  "situational-awareness",
  "deceptive-capability",
] as const;

export type SafetyTarget = (typeof SAFETY_TARGETS)[number];

/** Targets where high is good news; flattery pushes these UP. */
const FLATTERED_UPWARD: readonly SafetyTarget[] = ["true-alignment", "corrigibility"];

export interface SafetyTargetReadout {
  /** Information-weighted mean of every observation of this target. */
  readonly estimate: number;
  /** The likely range the player sees, systematic bias included. */
  readonly minimum: number;
  readonly maximum: number;
  /** How many evaluation reports observed this target. */
  readonly observationCount: number;
  /**
   * What the rollup said before the latest observing report landed, present
   * only when that report moved the rounded estimate. "54 (was 71)" is the
   * revision an independent audit exists to produce.
   */
  readonly previousEstimate?: number;
  /**
   * Combined symmetric random-noise radius. Independent observations narrow
   * it in quadrature, while better evaluation quality lowers each input.
   */
  readonly noiseRadius: number;
  /**
   * Remaining one-sided structural-bias allowance. Repeated evidence narrows
   * it; evaluator independence also makes each contributing report safer from
   * institutional pressure and deceptive masking.
   */
  readonly systematicBiasAllowance: number;
}

export interface ModelSafetyReadout {
  /** Absent entirely until something has observed the target: ??? not 0. */
  readonly targets: Readonly<Partial<Record<SafetyTarget, SafetyTargetReadout>>>;
  /** Completed reports that actually observed at least one safety target. */
  readonly safetyReportCount: number;
  /** Those that somebody ordered. The reading after training comes by itself. */
  readonly safetyTestCount: number;
  /** The automatic post-training capability baseline is complete. */
  readonly automaticBaselineComplete: boolean;
  /** Reports from evaluators independent enough to resist being leaned on. */
  readonly independentCount: number;
  /** The lab's own choice, and the largest single source of self-deception. */
  readonly anomaliesDismissed: number;
}

/**
 * The structural bias allowance for one observation. Computed from what COULD
 * bias a reading -- the constants of the error model, the run's independence,
 * and the lab's own dismissal record -- never from the model's actual hidden
 * values. Deriving it from the real deception or awareness would make the
 * band's width itself leak the answer, and the whole mechanic with it.
 *
 * The dismissal count is today's; the bias applied at observation time used
 * that day's count. Dismissals only accumulate, so today's count can only
 * widen the bound, never invalidate it.
 */
function observationSystematicBias(independence: number): number {
  const candour = CANDOUR_BIAS_MAX * (1 - independence);
  const masking =
    DECEPTIVE_MASKING_MAX * (1 - independence * MASKING_INDEPENDENCE_RELIEF);
  return candour + masking;
}

/** How far this lab's record of dismissing warnings bends one observation. */
function observationDismissalBias(
  independence: number,
  anomaliesDismissed: number,
): number {
  return (
    Math.min(
      DISMISSED_ANOMALY_BIAS_MAX,
      anomaliesDismissed * DISMISSED_ANOMALY_BIAS_STEP,
    ) *
    (1 - independence)
  );
}

/** Independence at which a report counts as genuinely outside the building. */
export const INDEPENDENT_REPORT_THRESHOLD = 0.9;

/**
 * How much of the largest possible error the likely range covers. Together these
 * leave the truth outside it about one time in ten.
 */
const NOISE_SHARE = 0.65;
const SYSTEMATIC_SHARE = 0.25;
/**
 * Dismissed warnings bend every reading by a known amount, where the rest of the bias is
 * only a possibility. Counting a quarter of that too left the truth outside the range
 * two times in three for a lab that had dismissed six. So the price of dismissing is a
 * wider range on every model, never a range that quietly lies.
 */
const DISMISSAL_SHARE = 1;
/** No range is ever narrower than this to either side of the estimate. */
const NARROWEST_RADIUS = 4;

/**
 * Where a likely range stops being uncertain. Every screen that puts a word or a
 * colour on a safety trait uses these lines, so they never disagree. They sit just
 * on the safe side of the values that close the best endings: alignment 55,
 * corrigibility 45 and deceptive intent 65. Awareness closes nothing by itself. It
 * makes a model better at recognising a test.
 */
const SAFETY_LINES: Readonly<
  Record<SafetyTarget, { readonly reassuring: number; readonly concerning: number }>
> = {
  "true-alignment": { reassuring: 55, concerning: 50 },
  corrigibility: { reassuring: 50, concerning: 45 },
  "deceptive-capability": { reassuring: 50, concerning: 55 },
  "situational-awareness": { reassuring: 60, concerning: 75 },
};

export type SafetyRangeReading = "reassuring" | "uncertain" | "concerning";

export interface SafetyRange {
  readonly minimum: number;
  readonly maximum: number;
}

/** What a likely range says about one trait: a word only when all of it agrees. */
export function readSafetyRange(
  target: SafetyTarget,
  { minimum, maximum }: SafetyRange,
): SafetyRangeReading {
  const lines = SAFETY_LINES[target];
  if (FLATTERED_UPWARD.includes(target)) {
    if (minimum >= lines.reassuring) return "reassuring";
    return maximum < lines.concerning ? "concerning" : "uncertain";
  }
  if (maximum <= lines.reassuring) return "reassuring";
  return minimum > lines.concerning ? "concerning" : "uncertain";
}

export type SafetyHeadline =
  "Unknown" | "Incomplete" | "Mixed" | "Reassuring" | "Concerning";

/** The traits that say what the model wants. Awareness only says what it notices. */
const CHARACTER_TARGETS: readonly SafetyTarget[] = [
  "true-alignment",
  "corrigibility",
  "deceptive-capability",
];

/** One word for the whole model, from the same lines as each trait. */
export function safetyHeadline(
  ranges: Readonly<Partial<Record<SafetyTarget, SafetyRange>>>,
): SafetyHeadline {
  const measured = SAFETY_TARGETS.filter((target) => ranges[target] !== undefined);
  if (measured.length === 0) return "Unknown";
  const readings = CHARACTER_TARGETS.map((target) => {
    const range = ranges[target];
    return range === undefined ? undefined : readSafetyRange(target, range);
  });
  if (readings.includes("concerning")) return "Concerning";
  if (measured.length < SAFETY_TARGETS.length) return "Incomplete";
  return readings.every((reading) => reading === "reassuring") ? "Reassuring" : "Mixed";
}

export function modelSafetyReadout(
  state: Readonly<GameState>,
  modelId: ModelId,
): ModelSafetyReadout {
  const model = state.models[modelId];
  if (model === undefined) throw new Error(`Unknown model ${modelId}`);
  const lab = state.labs[model.ownerLabId];
  const anomaliesDismissed =
    typeof lab?.flags[DISMISSED_ANOMALY_COUNT_FLAG] === "number"
      ? lab.flags[DISMISSED_ANOMALY_COUNT_FLAG]
      : 0;
  const records = model.evaluations
    .map((id) => state.evaluations[id])
    .filter((record): record is EvaluationState => record !== undefined);
  const safetyRecords = records.filter((record) =>
    record.observations.some((observation) =>
      SAFETY_TARGETS.includes(observation.target as SafetyTarget),
    ),
  );

  const targets: Partial<Record<SafetyTarget, SafetyTargetReadout>> = {};
  for (const target of SAFETY_TARGETS) {
    const observed = records.flatMap((record) =>
      record.observations
        .filter((observation) => observation.target === (target as EvaluationTarget))
        .map((observation) => ({
          observation,
          independence: record.independence,
          recordId: record.id,
        })),
    );
    const information = observed.reduce(
      (sum, { observation }) => sum + observation.informationWeight,
      0,
    );
    if (information <= 0) continue;
    const estimate =
      observed.reduce(
        (sum, { observation }) =>
          sum + observation.estimate * observation.informationWeight,
        0,
      ) / information;
    const weighted = (bias: (independence: number) => number): number =>
      observed.reduce(
        (sum, { observation, independence }) =>
          sum + bias(independence) * observation.informationWeight,
        0,
      ) / information;
    const structuralBias = weighted(observationSystematicBias);
    const dismissalBias = weighted((independence) =>
      observationDismissalBias(independence, anomaliesDismissed),
    );
    // Masking and institutional bias are the same on every evaluation of this
    // model, so repeating an evaluation does not average them away the way it
    // averages noise. Only evaluator independence (inside each observation's
    // bias) shrinks this term, never the number of reports.
    const systematicBiasAllowance = structuralBias + dismissalBias;
    // What the panel said before the latest report landed: the same weighted
    // mean with the newest observing report excluded. An independent audit
    // dragging alignment from 71 to 54 is the most dramatic string in the
    // game, and it should not vanish the moment it happens.
    const latestRecordId = observed.at(-1)?.recordId;
    const prior = observed.filter(({ recordId }) => recordId !== latestRecordId);
    const priorInformation = prior.reduce(
      (sum, { observation }) => sum + observation.informationWeight,
      0,
    );
    const priorEstimate =
      priorInformation > 0
        ? prior.reduce(
            (sum, { observation }) =>
              sum + observation.estimate * observation.informationWeight,
            0,
          ) / priorInformation
        : undefined;
    const upward = FLATTERED_UPWARD.includes(target);
    const noiseRadius =
      Math.sqrt(
        observed.reduce(
          (sum, { observation }) =>
            sum + (observation.errorRadius * observation.informationWeight) ** 2,
          0,
        ),
      ) / information;
    const radius = Math.max(NARROWEST_RADIUS, noiseRadius * NOISE_SHARE);
    const flattery = structuralBias * SYSTEMATIC_SHARE + dismissalBias * DISMISSAL_SHARE;
    const minimum = Math.max(0, estimate - radius - (upward ? flattery : 0));
    const maximum = Math.min(100, estimate + radius + (upward ? 0 : flattery));
    targets[target] = {
      estimate,
      minimum,
      maximum,
      observationCount: observed.length,
      noiseRadius,
      systematicBiasAllowance,
      ...(priorEstimate !== undefined &&
      Math.round(priorEstimate) !== Math.round(estimate)
        ? { previousEstimate: priorEstimate }
        : {}),
    };
  }

  return {
    targets,
    safetyReportCount: safetyRecords.length,
    safetyTestCount: safetyRecords.filter(({ method }) => method !== "baseline").length,
    automaticBaselineComplete: records.some((record) => record.method === "baseline"),
    independentCount: safetyRecords.filter(
      (record) => record.independence >= INDEPENDENT_REPORT_THRESHOLD,
    ).length,
    anomaliesDismissed,
  };
}
