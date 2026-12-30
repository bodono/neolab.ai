import { contentId } from "@neolab/content-schema";

import { calculateFrontierCapability } from "../models/capability.ts";
import { deceptiveActionPressure } from "../models/deception.ts";
import type { LabId, ModelId } from "../model/ids.ts";
import type {
  GameState,
  ModelState,
  RivalCandidateCountdownModifiersState,
  RivalDeploymentCrisisStage,
} from "../model/state.ts";
import { fraction, rating, tick } from "../model/units.ts";
import type { DeepMutable } from "../engine/draft.ts";
import { applyEffect } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { cancelProject } from "../projects/project-framework.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import {
  effectiveEvaluationQuality,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "../safety/effective-safety.ts";
import {
  isEligibleProgrammeCandidate,
  isValidFormalProgrammeCandidate,
} from "../endgame/candidate-programme.ts";
import { transitionCandidateArtifactLifecycle } from "../endgame/candidate-lifecycle.ts";
import {
  perceivedCompletesAt,
  LAUNCH_WARNINGS_FLAG,
  launchWarnings,
  RIVAL_LAUNCH_WARNING_WEEKS,
  rivalDeploymentCrisisStageAt,
  rivalDeploymentCrisisStageLabel,
  rivalStageFollows,
} from "./candidate-forecast.ts";
import { queueRivalCandidateSetback } from "./candidate-setback.ts";
import { newestRivalModel } from "./newest-model.ts";
import { calculateRivalLaunchPace } from "./pacing.ts";
import { moveRivalLaunch } from "./race-reactions.ts";
import { recordRivalPublicSignal } from "./signals.ts";

// A credible rival candidate should create a race emergency, not an already
// decided game. One frontier training run plus the minimum evidence needed to
// enter the Deployment Crisis takes roughly 18–22 weeks, and a cautious crisis
// route can then require another 26–39 weeks of evidence, authorisation, and
// rollout. A 78-week baseline leaves a prepared player enough time to complete
// a careful crisis route, while a stagnant lab still loses the race in about
// eighteen months. Rival urgency, safety, politics, incidents, and shared standards
// continue to move the deadline.
export const RIVAL_CANDIDATE_BASE_WEEKS = 78;
export const RIVAL_ASCENDANCE_ENDING_ID = contentId("base:ending.rival-ascendance");
export const RIVAL_CATASTROPHE_ENDING_ID = contentId(
  "base:ending.the-door-opened-elsewhere",
);
const RIVAL_RESOLUTION_DELAY_WEEKS = 13;
// Rival deployment is the ordinary way to lose the race. Catastrophe remains
// a substantial risk for unsafe, rushed programmes, but is not the default
// consequence of another lab reaching the finish line first.
//
/**
 * This offset produces the raw loss pressure. The final branch calculation
 * below converts that into a share of TERMINAL outcomes after containment and
 * delay have taken their mass. Ordinary rival programmes are capped at a 35%
 * terminal catastrophe share, while the deliberately extreme tail can still
 * make catastrophe more likely than ascendance.
 *
 * Offset 52 -> 60 and floor 12% -> 10% on 2026-10-01, to make a rival
 * catastrophe a bit rarer: over 30 seeds the modelled share of rival
 * finishes that end in catastrophe fell from 15% to 11%.
 */
const RIVAL_CATASTROPHE_RISK_OFFSET = 60;
/** No rival deployment is ever safe: the least reckless still carries this share. */
const RIVAL_CATASTROPHE_FLOOR = 0.1;
const RIVAL_ORDINARY_MAX_TERMINAL_CATASTROPHE_SHARE = 0.35;
const RIVAL_EXTREME_CATASTROPHE_PRESSURE = 1.2;
/** A rival that hurried cut its own checks: more of its launches fail, both ways. */
const HASTE_CONTAINED_SHARE = 0.1;
const HASTE_CATASTROPHE_SHARE = 0.1;

export interface RivalCandidateResolutionProbabilities {
  readonly catastrophe: number;
  readonly contained: number;
  readonly delayed: number;
  readonly ascendance: number;
  readonly hiddenRisk: number;
  readonly institutionalDefence: number;
}

const MAX_CRISIS_ANNOUNCEMENTS = 64;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Rival deployment uses the same underlying safety story as the player: intent,
 * hazardous capability, institutional defence, and the temptation to rush all
 * matter. These values are privileged simulation truth and are never projected
 * directly into the live rival-intelligence view.
 */
export function rivalCandidateResolutionProbabilities(
  state: Readonly<GameState>,
  labId: LabId,
  model: Readonly<ModelState>,
  resolutionAttemptCount = 0,
  hurried = false,
): RivalCandidateResolutionProbabilities {
  const lab = state.labs[labId];
  const strategy = state.world.rivals[labId];
  if (lab === undefined || strategy === undefined || model.ownerLabId !== labId) {
    throw new Error(`Unknown rival candidate owner ${labId}`);
  }
  const hiddenRisk =
    (100 - model.hiddenSafety.trueAlignment) * 0.3 +
    (100 - model.hiddenSafety.corrigibility) * 0.2 +
    deceptiveActionPressure(
      model.hiddenSafety.deceptiveCapability,
      model.hiddenSafety.deceptiveIntent,
    ) *
      0.2 +
    model.hiddenSafety.situationalAwareness * 0.15 +
    model.trueCapability.agency * 0.075 +
    model.trueCapability.toolUse * 0.075;
  // Use the same effective safety values as incidents, autonomy, and the
  // player's endgame. Raw lab fields omit the operational benefit of safety
  // research and made decades of rival investment irrelevant at resolution.
  const practicalControl = effectivePracticalControlStrength(state, labId);
  const securityPosture = effectiveSecurityPosture(state, labId);
  const evaluationQuality = effectiveEvaluationQuality(state, labId);
  const institutionalDefence =
    practicalControl * 0.25 +
    securityPosture * 0.25 +
    lab.safety.safetyCulture * 0.15 +
    evaluationQuality * 0.15 +
    lab.politics.governmentTrust * 0.1 +
    strategy.personality.safetyCommitment * 0.1;
  const recklessPressure =
    strategy.personality.raceUrgency * 0.6 +
    (100 - strategy.personality.safetyCommitment) * 0.4;
  // A rival handing the world to a system it cannot correct is never a remote
  // possibility, so the floor is the base share of terminal deployments; the
  // formula above it is what recklessness buys.
  const rawCatastrophePressure = clamp(
    (hiddenRisk -
      institutionalDefence +
      recklessPressure * 0.35 -
      RIVAL_CATASTROPHE_RISK_OFFSET) /
      100,
    RIVAL_CATASTROPHE_FLOOR,
    0.7,
  );
  const contained = clamp(
    (Math.max(0, hiddenRisk - 35) / 100) *
      ((institutionalDefence + evaluationQuality) / 120) +
      (hurried ? HASTE_CONTAINED_SHARE : 0),
    0,
    0.5,
  );
  const delayed =
    resolutionAttemptCount > 0
      ? 0
      : Math.min(
          0.18,
          0.04 +
            strategy.personality.safetyCommitment * 0.0008 +
            strategy.personality.politicalCooperation * 0.0003 +
            lab.politics.governmentTrust * 0.0003,
        );
  const lossPressure = hiddenRisk - institutionalDefence + recklessPressure * 0.35;
  const terminalCatastropheShare =
    (lossPressure >= RIVAL_EXTREME_CATASTROPHE_PRESSURE * 100
      ? rawCatastrophePressure
      : Math.min(rawCatastrophePressure, RIVAL_ORDINARY_MAX_TERMINAL_CATASTROPHE_SHARE)) +
    (hurried ? HASTE_CATASTROPHE_SHARE : 0);
  const terminalMass = Math.max(0, 1 - contained - delayed);
  const catastrophe = terminalMass * Math.min(1, terminalCatastropheShare);
  const ascendance = terminalMass - catastrophe;
  return {
    catastrophe,
    contained,
    delayed,
    ascendance,
    hiddenRisk,
    institutionalDefence,
  };
}

function latestAnnouncedStage(
  state: Readonly<GameState>,
  labId: LabId,
  modelId: ModelId,
): RivalDeploymentCrisisStage | undefined {
  return state.world.rivalCrisisStageAnnouncements.findLast(
    (announcement) => announcement.labId === labId && announcement.modelId === modelId,
  )?.stage;
}

function announceRivalCrisisStage(
  tx: SimulationTransaction,
  input: {
    readonly labId: LabId;
    readonly modelId: ModelId;
    readonly stage: RivalDeploymentCrisisStage;
    readonly previousStage?: RivalDeploymentCrisisStage;
    readonly kind: "entered" | "advanced" | "completed";
  },
): void {
  const announcement = {
    ...input,
    tick: tx.read().run.tick,
  } as const;
  const duplicate = tx
    .read()
    .world.rivalCrisisStageAnnouncements.some(
      (candidate) =>
        candidate.labId === announcement.labId &&
        candidate.modelId === announcement.modelId &&
        candidate.stage === announcement.stage &&
        candidate.kind === announcement.kind &&
        candidate.tick === announcement.tick,
    );
  if (duplicate) return;

  tx.update((draft) => {
    draft.world.rivalCrisisStageAnnouncements = [
      ...draft.world.rivalCrisisStageAnnouncements,
      announcement,
    ].slice(-MAX_CRISIS_ANNOUNCEMENTS);
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        input.kind === "entered"
          ? `Rival watch: ${input.labId} entered the ${rivalDeploymentCrisisStageLabel(input.stage)} stage of the Deployment Crisis.`
          : input.kind === "completed"
            ? `Rival watch: ${input.labId} completed the ${rivalDeploymentCrisisStageLabel(input.stage)} stage of the Deployment Crisis.`
            : `Rival watch: ${input.labId} completed ${rivalDeploymentCrisisStageLabel(input.previousStage ?? input.stage)} and entered ${rivalDeploymentCrisisStageLabel(input.stage)}.`,
      category: "narrative",
      source: {
        kind: "system",
        id: `rival-crisis-stage:${input.labId}:${input.modelId}:${input.stage}:${input.kind}`,
      },
      relatedIds: [input.labId, input.modelId],
    });
  });
  tx.emit({
    kind: "rival-deployment-crisis-stage",
    labId: input.labId,
    modelId: input.modelId,
    stage: input.stage,
    ...(input.previousStage === undefined ? {} : { previousStage: input.previousStage }),
    transition: input.kind,
  });
  // A rival moving from one stage to the next shows on the race bar. Only a new
  // candidate and a finished launch are worth stopping the game for.
  if (input.kind !== "advanced") tx.requestAutoPause("rival-crisis-stage");
}

/** Rival candidacy uses hidden rival truth plus the same four works as the player. */
export function isRivalAgiCandidate(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
): boolean {
  return isEligibleProgrammeCandidate(state, model);
}

/** Launch work on destroyed weights has nothing left to finish. */
function cancelLaunchWork(tx: SimulationTransaction, modelId: ModelId): void {
  for (const project of Object.values(tx.read().projects)) {
    if (
      project.payload.kind === "productisation" &&
      project.payload.modelId === modelId &&
      ["queued", "active", "paused"].includes(project.status)
    ) {
      cancelProject(tx, project.id);
    }
  }
}

/**
 * The lab goes back to its newest surviving model. Leaving the destroyed one in
 * place let it keep speeding up research, earning revenue and seeding training.
 */
function removeDestroyedModelFromService(
  draft: DeepMutable<GameState>,
  labId: LabId,
  modelId: ModelId,
): void {
  const lab = draft.labs[labId];
  const model = draft.models[modelId];
  if (lab === undefined || model === undefined) {
    throw new Error(`Missing destroyed candidate ${modelId} for ${labId}`);
  }
  model.accessLevel = 0;
  if (lab.models.commercialModelId === modelId) delete lab.models.commercialModelId;
  if (lab.models.currentModelId !== modelId) return;
  const replacement = newestRivalModel(draft, labId);
  if (replacement === undefined) delete lab.models.currentModelId;
  else lab.models.currentModelId = replacement.id;
}

function strongestRivalCandidate(
  state: Readonly<GameState>,
  labId: LabId,
): Readonly<ModelState> | undefined {
  const lab = state.labs[labId];
  if (lab === undefined) return undefined;
  return lab.models.modelIds
    .map((modelId) => state.models[modelId])
    .filter(
      (model): model is ModelState =>
        model !== undefined && isRivalAgiCandidate(state, model),
    )
    .sort(
      (left, right) =>
        calculateFrontierCapability(right.trueCapability) -
          calculateFrontierCapability(left.trueCapability) ||
        right.generationIndex - left.generationIndex ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    )[0];
}

export function calculateRivalCandidateDuration(
  state: Readonly<GameState>,
  labId: LabId,
): RivalCandidateCountdownModifiersState {
  const strategy = state.world.rivals[labId];
  const lab = state.labs[labId];
  if (strategy === undefined || lab === undefined || lab.control !== "rival") {
    throw new Error(`Unknown rival lab ${labId}`);
  }
  const safetyCommitmentWeeks = Math.round(
    (strategy.personality.safetyCommitment - 50) * 0.12,
  );
  const raceUrgencyWeeks = -Math.round((strategy.personality.raceUrgency - 50) * 0.12);
  const politicalProcessWeeks = Math.round(
    (strategy.personality.politicalCooperation - 50) * 0.08 +
      (lab.politics.governmentTrust - 50) * 0.06,
  );
  const incidentDelayWeeks = Math.min(
    10,
    strategy.incidents
      .filter((incident) => incident.occurredAt >= state.run.tick - 52)
      .reduce((sum, incident) => sum + (incident.severity === "critical" ? 5 : 2), 0),
  );
  const sharedStandardsWeeks = strategy.agreements.some(
    (agreement) =>
      agreement.action === "safety-standards" && agreement.expiresAt > state.run.tick,
  )
    ? 4
    : 0;
  return {
    baseWeeks: RIVAL_CANDIDATE_BASE_WEEKS,
    safetyCommitmentWeeks,
    raceUrgencyWeeks,
    politicalProcessWeeks,
    incidentDelayWeeks,
    sharedStandardsWeeks,
    finalWeeks: Math.round(
      clamp(
        RIVAL_CANDIDATE_BASE_WEEKS +
          safetyCommitmentWeeks +
          raceUrgencyWeeks +
          politicalProcessWeeks +
          incidentDelayWeeks +
          sharedStandardsWeeks,
        26,
        104,
      ),
    ),
  };
}

function startCountdown(
  tx: SimulationTransaction,
  labId: LabId,
  model: Readonly<ModelState>,
  random: RandomOracle,
): void {
  if (model.ownerLabId !== labId || !isRivalAgiCandidate(tx.read(), model)) return;
  const modifiers = calculateRivalCandidateDuration(tx.read(), labId);
  const startedAt = tx.read().run.tick;
  const estimateNoiseUnit =
    random.uniform(
      randomKey("rival-candidate", labId, model.id, String(startedAt), "estimate-noise"),
    ) *
      2 -
    1;
  transitionCandidateArtifactLifecycle(tx, model.id, "formal-candidate");
  tx.update((draft) => {
    const strategy = draft.world.rivals[labId];
    const mutableModel = draft.models[model.id];
    if (strategy === undefined || mutableModel === undefined) {
      throw new Error(`Missing rival candidate owner ${labId}`);
    }
    strategy.candidateCountdown = {
      modelId: model.id,
      startedAt,
      completesAt: tick(startedAt + modifiers.finalWeeks),
      status: "active",
      modifiers,
      estimateNoiseUnit,
      finalYearWarningIssued: false,
      resolutionAttemptCount: 0,
    };
    // "Reportedly reached Tier 8" is the same news in smaller words, in a second window.
    draft.presentationQueue = draft.presentationQueue.filter(
      (item) => item.kind !== "capability-tier" || item.modelId !== model.id,
    );
    draft.domainLog.push({
      tick: draft.run.tick,
      code: `rival-candidate:${labId}:${model.id}`,
    });
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `Race Emergency: credible evidence indicates ${labId} has an AGI candidate.`,
      category: "narrative",
      source: { kind: "system", id: `rival-candidate:${labId}:${model.id}` },
      relatedIds: [labId, model.id],
    });
  });
  recordRivalPublicSignal(tx, {
    labId,
    kind: "candidate",
    subjectId: model.id,
    actualValue: calculateFrontierCapability(model.trueCapability),
    baseErrorRadius: 6,
    summary: `${labId} is credibly reported to have trained an AGI candidate.`,
  });
  announceRivalCrisisStage(tx, {
    labId,
    modelId: model.id,
    stage: "confirmation",
    kind: "entered",
  });
  tx.emit({
    kind: "rival-candidate-countdown-started",
    labId,
    modelId: model.id,
  });
  tx.requestAutoPause("race-emergency");
}

/**
 * Deals and events that speed or slow the rivals count during a countdown too: at 95%
 * pace a week of work takes a little over a week. Whole weeks move the launch.
 */
function followRivalPace(tx: SimulationTransaction, labId: LabId): void {
  const countdown = tx.read().world.rivals[labId]?.candidateCountdown;
  if (countdown?.status !== "active" || countdown.startedAt === tx.read().run.tick) {
    return;
  }
  const lost = 1 - calculateRivalLaunchPace(tx.read());
  if (lost === 0) return;
  // Rounded, so that ten weeks at 90% pace cost one whole week and not 0.999...
  const drift = Math.round(((countdown.paceDriftWeeks ?? 0) + lost) * 1e6) / 1e6;
  const wholeWeeks = Math.trunc(drift);
  tx.update((draft) => {
    const live = draft.world.rivals[labId]?.candidateCountdown;
    if (live === undefined) throw new Error(`Missing countdown for ${labId}`);
    if (wholeWeeks !== 0) moveRivalLaunch(live, wholeWeeks, draft.run.tick);
    live.paceDriftWeeks = drift - wholeWeeks;
  });
}

/** Detects new rival candidates, warns in the final deployment window, and resolves the race. */
export function advanceRivalCandidateCountdowns(
  tx: SimulationTransaction,
  random: RandomOracle,
): void {
  if (tx.read().run.status !== "active") return;
  for (const labId of Object.keys(tx.read().world.rivals).sort() as LabId[]) {
    if (tx.read().run.status !== "active") break;
    const strategy = tx.read().world.rivals[labId];
    const countdownModelId = strategy?.candidateCountdown?.modelId;
    const model =
      countdownModelId === undefined
        ? strongestRivalCandidate(tx.read(), labId)
        : tx.read().models[countdownModelId];
    if (strategy === undefined) continue;
    if (
      countdownModelId !== undefined &&
      strategy.candidateCountdown?.status === "active" &&
      (model === undefined ||
        model.ownerLabId !== labId ||
        !isValidFormalProgrammeCandidate(tx.read(), model))
    ) {
      throw new Error(
        `Active rival countdown ${labId} does not reference a valid formal candidate`,
      );
    }
    if (model === undefined) continue;
    if (strategy.candidateCountdown === undefined) {
      // `strongestRivalCandidate` and the defensive check in `startCountdown`
      // both enforce capability plus all four Candidate Programme works.
      startCountdown(tx, labId, model, random);
    }
    followRivalPace(tx, labId);
    const countdown = tx.read().world.rivals[labId]?.candidateCountdown;
    if (countdown === undefined || countdown.status !== "active") continue;
    const currentStage = rivalDeploymentCrisisStageAt(countdown, tx.read().run.tick);
    // A launch that moved can skip a stage or fall back into one: each stage is
    // announced once, when the rival first gets that far.
    const previousStage =
      latestAnnouncedStage(tx.read(), labId, countdown.modelId) ??
      rivalDeploymentCrisisStageAt(
        countdown,
        Math.max(countdown.startedAt, tx.read().run.tick - 1),
      );
    if (rivalStageFollows(currentStage, previousStage)) {
      announceRivalCrisisStage(tx, {
        labId,
        modelId: countdown.modelId,
        stage: currentStage,
        previousStage,
        kind: "advanced",
      });
    }
    const remainingWeeks = countdown.completesAt - tx.read().run.tick;
    const perceivedRemainingWeeks = perceivedCompletesAt(countdown) - tx.read().run.tick;
    if (
      perceivedRemainingWeeks <= RIVAL_LAUNCH_WARNING_WEEKS &&
      !countdown.finalYearWarningIssued
    ) {
      tx.update((draft) => {
        const live = draft.world.rivals[labId]?.candidateCountdown;
        if (live === undefined) return;
        live.finalYearWarningIssued = true;
        live.finalYearWarningAt = draft.run.tick;
        // A launch that was put off is announced again, and not as if it were new.
        for (const owner of [
          draft.models[countdown.modelId],
          draft.labs[draft.run.playerLabId],
        ]) {
          if (owner === undefined) continue;
          owner.flags[LAUNCH_WARNINGS_FLAG] = launchWarnings(owner) + 1;
        }
      });
      tx.emit({
        kind: "rival-candidate-final-year",
        labId,
        modelId: countdown.modelId,
      });
      tx.requestAutoPause("rival-final-year");
    }
    if (remainingWeeks > 0 || tx.read().run.status !== "active") continue;
    const lineage = tx.read().lineageSIRecords[model.lineageId];
    if (lineage === undefined) {
      throw new Error(`Rival candidate ${model.id} has no lineage SI record`);
    }
    if (lineage.superintelligenceTruth === "not-genuine") {
      transitionCandidateArtifactLifecycle(tx, model.id, "deployed");
      transitionCandidateArtifactLifecycle(tx, model.id, "terminal");
      tx.update((draft) => {
        const live = draft.world.rivals[labId];
        if (live === undefined) throw new Error(`Missing rival strategy ${labId}`);
        delete live.candidateCountdown;
        draft.domainLog.push({
          tick: draft.run.tick,
          code: `rival-candidate-false-dawn:${labId}:${model.id}`,
        });
        draft.decisionLog.push({
          tick: draft.run.tick,
          summary: `${labId}'s deployment failed to demonstrate general superintelligence. The rival race resumes.`,
          category: "narrative",
          source: { kind: "system", id: `rival-false-dawn:${labId}:${model.id}` },
          relatedIds: [labId, model.id],
        });
      });
      queueRivalCandidateSetback(tx, {
        outcome: "false-dawn",
        labId,
        modelId: model.id,
        countdownStartedAt: countdown.startedAt,
      });
      tx.emit({ kind: "rival-candidate-false-dawn", labId, modelId: model.id });
      tx.requestAutoPause("race-emergency");
      continue;
    }
    const resolutionAttemptCount = countdown.resolutionAttemptCount ?? 0;
    const probabilities = rivalCandidateResolutionProbabilities(
      tx.read(),
      labId,
      model,
      resolutionAttemptCount,
      countdown.reactions?.some((reaction) => reaction.kind === "hurried") === true,
    );
    const resolutionKey = randomKey(
      "rival-candidate-resolution-v1",
      tx.read().engineRulesVersion,
      tx.read().run.seed,
      labId,
      model.id,
      String(resolutionAttemptCount),
    );
    const resolutionDraw = random.uniform(resolutionKey);
    if (resolutionDraw < probabilities.catastrophe) {
      announceRivalCrisisStage(tx, {
        labId,
        modelId: countdown.modelId,
        stage: "rollout",
        kind: "completed",
      });
      transitionCandidateArtifactLifecycle(tx, model.id, "deployed");
      transitionCandidateArtifactLifecycle(tx, model.id, "escaped");
      transitionCandidateArtifactLifecycle(tx, model.id, "terminal");
      tx.update((draft) => {
        const live = draft.world.rivals[labId]?.candidateCountdown;
        if (live === undefined) throw new Error(`Missing countdown for ${labId}`);
        live.status = "completed";
        live.completedAt = draft.run.tick;
        draft.decisionLog.push({
          tick: draft.run.tick,
          summary: `${labId}'s genuine superintelligence escaped control during deployment. The frontier race ended in a global catastrophe, not a clean rival victory.`,
          category: "narrative",
          source: { kind: "ending", id: RIVAL_CATASTROPHE_ENDING_ID },
          relatedIds: [labId, model.id],
        });
      });
      recordRivalPublicSignal(tx, {
        labId,
        kind: "incident",
        subjectId: model.id,
        actualValue: probabilities.hiddenRisk,
        baseErrorRadius: 3,
        summary: `${labId}'s candidate deployment produced an uncontrolled global emergency.`,
      });
      tx.emit({
        kind: "rival-candidate-countdown-completed",
        labId,
        modelId: countdown.modelId,
      });
      applyEffect(
        tx,
        {
          kind: "end-run",
          result: "lost",
          endingId: RIVAL_CATASTROPHE_ENDING_ID,
        },
        { kind: "ending", id: RIVAL_CATASTROPHE_ENDING_ID },
      );
      continue;
    }
    if (resolutionDraw < probabilities.catastrophe + probabilities.contained) {
      transitionCandidateArtifactLifecycle(tx, model.id, "retirement-attempt");
      transitionCandidateArtifactLifecycle(tx, model.id, "verified-destroyed");
      cancelLaunchWork(tx, model.id);
      tx.update((draft) => {
        const live = draft.world.rivals[labId];
        const artifact = draft.models[model.id]?.candidateArtifact;
        if (live === undefined || artifact === undefined) {
          throw new Error(`Missing rival containment state for ${labId}`);
        }
        delete live.candidateCountdown;
        artifact.archiveDisposition = "destroy-all-weights";
        artifact.retirementVerification = "verified";
        removeDestroyedModelFromService(draft, labId, model.id);
        live.incidents.push({
          id: `rival-candidate-containment:${labId}:${model.id}:${String(draft.run.tick)}`,
          occurredAt: draft.run.tick,
          severity: "critical",
          consequences: ["model-weights-loss", "safety-information-shared"],
          riskAtCheck: rating(clamp(probabilities.hiddenRisk, 0, 100)),
          triggerProbability: fraction(probabilities.contained),
          draw: fraction(resolutionDraw),
        });
        draft.decisionLog.push({
          tick: draft.run.tick,
          summary: `${labId} detected a control failure during final deployment and destroyed the candidate weights under emergency containment. The race remains active.`,
          category: "narrative",
          source: {
            kind: "system",
            id: `rival-candidate-contained:${labId}:${model.id}`,
          },
          relatedIds: [labId, model.id],
        });
      });
      queueRivalCandidateSetback(tx, {
        outcome: "emergency-containment",
        labId,
        modelId: model.id,
        countdownStartedAt: countdown.startedAt,
      });
      recordRivalPublicSignal(tx, {
        labId,
        kind: "incident",
        subjectId: model.id,
        actualValue: probabilities.hiddenRisk,
        baseErrorRadius: 8,
        summary: `${labId} halted its candidate deployment after a major containment incident.`,
      });
      tx.requestAutoPause("race-emergency");
      continue;
    }
    if (
      resolutionDraw <
      probabilities.catastrophe + probabilities.contained + probabilities.delayed
    ) {
      tx.update((draft) => {
        const live = draft.world.rivals[labId]?.candidateCountdown;
        if (live === undefined) throw new Error(`Missing countdown for ${labId}`);
        const delayedUntil = tick(draft.run.tick + RIVAL_RESOLUTION_DELAY_WEEKS);
        // Keep the countdown visibly in rollout while preserving a real delay
        // during which the player's finance, politics, and projects continue.
        const rolloutElapsed = Math.ceil(RIVAL_RESOLUTION_DELAY_WEEKS * (0.85 / 0.15));
        live.startedAt = tick(Math.max(0, draft.run.tick - rolloutElapsed));
        live.completesAt = delayedUntil;
        live.modifiers.finalWeeks = live.completesAt - live.startedAt;
        delete live.movedWeeks;
        // The setback window already says how long is left.
        live.finalYearWarningIssued = true;
        live.resolutionAttemptCount = resolutionAttemptCount + 1;
        draft.decisionLog.push({
          tick: draft.run.tick,
          summary: `${labId}'s final reviewers delayed deployment for ${String(RIVAL_RESOLUTION_DELAY_WEEKS)} weeks after its safety and governance case failed to close.`,
          category: "narrative",
          source: {
            kind: "system",
            id: `rival-candidate-delayed:${labId}:${model.id}:${String(resolutionAttemptCount + 1)}`,
          },
          relatedIds: [labId, model.id],
        });
      });
      queueRivalCandidateSetback(tx, {
        outcome: "delayed",
        labId,
        modelId: model.id,
        countdownStartedAt: countdown.startedAt,
      });
      recordRivalPublicSignal(tx, {
        labId,
        kind: "candidate",
        subjectId: model.id,
        actualValue: calculateFrontierCapability(model.trueCapability),
        baseErrorRadius: 5,
        summary: `${labId}'s candidate deployment has been delayed by an unresolved final review.`,
      });
      tx.requestAutoPause("race-emergency");
      continue;
    }
    announceRivalCrisisStage(tx, {
      labId,
      modelId: countdown.modelId,
      stage: "rollout",
      kind: "completed",
    });
    transitionCandidateArtifactLifecycle(tx, model.id, "deployed");
    const endingId = RIVAL_ASCENDANCE_ENDING_ID;
    tx.update((draft) => {
      const live = draft.world.rivals[labId]?.candidateCountdown;
      if (live === undefined) throw new Error(`Missing countdown for ${labId}`);
      live.status = "completed";
      live.completedAt = draft.run.tick;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: `${labId} completed its deployment process and won the frontier race.`,
        category: "narrative",
        source: { kind: "ending", id: endingId },
        relatedIds: [labId, countdown.modelId],
      });
    });
    tx.emit({
      kind: "rival-candidate-countdown-completed",
      labId,
      modelId: countdown.modelId,
    });
    applyEffect(
      tx,
      {
        kind: "end-run",
        result: "lost",
        endingId,
      },
      { kind: "ending", id: endingId },
    );
  }
}
