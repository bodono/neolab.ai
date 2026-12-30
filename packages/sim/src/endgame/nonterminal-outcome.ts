import { contentId, type CompiledContent, type ContentId } from "@neolab/content-schema";

import type { DeepMutable } from "../engine/draft.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { ModelId } from "../model/ids.ts";
import type {
  ClosedCrisisState,
  CrisisBaseState,
  CrisisRolloutState,
  CandidateRecoveryObligationState,
  CrisisWorldWaitingState,
  CrisisRecoveryState,
  FalseDawnRolloutAuditState,
  GameState,
  GateResolutionState,
} from "../model/state.ts";
import { rating, tick } from "../model/units.ts";
import { reconcileAutonomyModifiers } from "../models/autonomy.ts";
import { cancelProject } from "../projects/project-framework.ts";
import { RandomOracleV1, type RandomOracle } from "../random/oracle.ts";
import { reactToPublicNews } from "../rivals/race-reactions.ts";
import {
  CARETAKER_CANDIDATE_COOLDOWN_WEEKS,
  falseDawnPauseWeeks,
} from "./candidate-programme.ts";
import { transitionCandidateArtifactLifecycle } from "./candidate-lifecycle.ts";
import {
  longPauseBlocker,
  outOfServiceWarnings,
  SEALED_MODEL_WARNING,
  takeModelOutOfService,
} from "./model-service.ts";
import { serviceHandover } from "./service-handover.ts";
import { recoveryStateFromObligation } from "./archive-recovery.ts";
import {
  FAILED_MORATORIUM_ATTENTION,
  FAILED_MORATORIUM_TRUST,
  MORATORIUM_NEGOTIATION_WEEKS,
  resolveDurableMoratoriumGate,
} from "./moratorium.ts";

export const FALSE_DAWN_ENDING_ID = contentId("base:ending.false-dawn");

export type FalseDawnPath = "successor-programme" | "durable-moratorium";

export type FalseDawnPathResolution =
  { readonly kind: "race-resumed" } | { readonly kind: "moratorium-negotiating" };

export type FalseDawnMoratoriumResolution =
  | { readonly kind: "moratorium-failed" }
  | {
      readonly kind: "moratorium-secured";
      readonly crisisBase: CrisisBaseState;
      readonly rolloutAudit: FalseDawnRolloutAuditState;
      readonly gateResolution: GateResolutionState;
    };

export function falseDawnMoratoriumBlocker(
  state: Readonly<GameState>,
  modelId: ModelId,
): string | undefined {
  const model = state.models[modelId];
  return model === undefined
    ? "The candidate is no longer available"
    : longPauseBlocker(model);
}

/** Training runs that started, or will start, from the model. */
function unfinishedRunsFrom(state: Readonly<GameState>, modelId: ModelId) {
  return Object.values(state.projects).filter(
    (project) =>
      project.payload.kind === "training" &&
      project.payload.parentModelId === modelId &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
}

/** What the lab gives up by sealing the model for The Long Pause. */
export function falseDawnMoratoriumWarnings(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly string[] {
  const model = state.models[modelId];
  if (model === undefined) return [];
  const runs = unfinishedRunsFrom(state, modelId).length;
  return [
    SEALED_MODEL_WARNING,
    ...outOfServiceWarnings(state, model),
    ...(runs === 0
      ? []
      : [
          `${String(runs)} unfinished training ${runs === 1 ? "run" : "runs"} from ${model.displayName} will be cancelled.`,
        ]),
  ];
}

function copyCrisisBase(state: Readonly<CrisisBaseState>): CrisisBaseState {
  return {
    candidateModelId: state.candidateModelId,
    candidateLineageId: state.candidateLineageId,
    crisisStartedAt: state.crisisStartedAt,
    enteredAt: state.enteredAt,
    startSnapshot: structuredClone(state.startSnapshot),
    crisisProjectIds: [...state.crisisProjectIds],
    completedCrisisProjectIds: [...state.completedCrisisProjectIds],
    evidence: structuredClone(state.evidence),
    capabilityProofHistory: structuredClone(state.capabilityProofHistory),
    targetedResponseHistory: structuredClone(state.targetedResponseHistory),
    capabilityDisputeCount: state.capabilityDisputeCount,
    ...(state.retirementConfiguration === undefined
      ? {}
      : { retirementConfiguration: structuredClone(state.retirementConfiguration) }),
  };
}

/**
 * Keep the crisis for the final report. Closing it resets the live endgame, so
 * a run that ends later would otherwise report no tests and no launch at all.
 */
export function recordClosedCrisis(
  draft: DeepMutable<GameState>,
  base: Readonly<CrisisBaseState>,
  outcome: ClosedCrisisState["outcome"],
  closedAt: number,
  rolloutAudit?: Readonly<FalseDawnRolloutAuditState>,
  beforeNomination?: true,
): void {
  const record: ClosedCrisisState = {
    candidateModelId: base.candidateModelId,
    crisisStartedAt: base.crisisStartedAt,
    closedAt: tick(closedAt),
    outcome,
    capabilityProofHistory: base.capabilityProofHistory,
    targetedResponseHistory: base.targetedResponseHistory,
    ...(rolloutAudit === undefined ? {} : { rolloutAudit }),
    ...(beforeNomination === undefined ? {} : { beforeNomination }),
  };
  draft.endgameHistory.closedCrises = [
    ...(draft.endgameHistory.closedCrises ?? []),
    structuredClone(record) as DeepMutable<ClosedCrisisState>,
  ];
}

function presentationKeyForFalseDawn(
  endingId: ContentId,
  modelId: ModelId,
  createdAt: number,
): string {
  return `endgame-return:${endingId}:${modelId}:${String(createdAt)}`;
}

function copyRolloutAudit(
  state: Readonly<CrisisRolloutState | CrisisWorldWaitingState>,
): FalseDawnRolloutAuditState {
  const deploymentTransmittedAtWeek = state.deploymentTransmittedAtWeek;
  if (deploymentTransmittedAtWeek === undefined) {
    throw new Error("The launch has no transmitted public deployment record");
  }
  return {
    deploymentModeId: state.deploymentModeId,
    prosperityProgrammeId: state.prosperityProgrammeId,
    deploymentTransmittedAtWeek,
    completedBeatIds: [...state.completedBeatIds],
    gateResolutions: structuredClone(state.gateResolutions),
    finalReviewReport: structuredClone(state.finalReviewReport),
  };
}

/**
 * Persist the handoff back to normal play. False Dawn closes the Deployment
 * Crisis without ending the run, so a transient domain event is not enough:
 * the player must still receive the explanation after a reload.
 */
export function queueNonTerminalOutcomePresentation(
  tx: SimulationTransaction,
  endingId: ContentId,
  modelId: ModelId,
  cooldownUntil: number,
  crisisWeeksSpent: number,
): void {
  tx.update((draft) => {
    const key = presentationKeyForFalseDawn(endingId, modelId, draft.run.tick);
    if (draft.presentationQueue.some((item) => item.key === key)) return;
    draft.presentationQueue.push({
      key,
      kind: "endgame-return",
      attention: "modal",
      endingId,
      modelId,
      createdAt: draft.run.tick,
      cooldownUntil: tick(cooldownUntil),
      crisisWeeksSpent,
    });
  });
}

/**
 * Resolve a public False Dawn as a setback rather than an ending. The exact
 * artifact awaits a mandatory disposition choice. Returning to the race ends
 * its candidacy while leaving the model current, deployable, productisable,
 * evaluable, and useful for ordinary RSI at its pre-nomination access level.
 */
export function resolveNonterminalFalseDawn(tx: SimulationTransaction): void {
  const state = tx.read();
  if (state.endgame.stage !== "rollout" && state.endgame.stage !== "world-waiting") {
    throw new Error("False Dawn requires a completed deployment sequence");
  }
  if (state.run.status !== "active") throw new Error("Run already ended");

  const candidateId = state.endgame.candidateModelId;
  const candidate = state.models[candidateId];
  if (candidate === undefined)
    throw new Error(`False Dawn candidate ${candidateId} missing`);
  if (candidate.candidateArtifact === undefined) {
    throw new Error(`False Dawn candidate ${candidateId} has no custody record`);
  }

  const existingCooldown = state.endgameHistory.candidateDeclarationCooldownUntil ?? 0;
  const pauseWeeks = falseDawnPauseWeeks(
    state.endgame.capabilityProofHistory,
    candidateId,
  );
  const cooldownUntil = Math.max(existingCooldown, state.run.tick + pauseWeeks);
  const crisisWeeksSpent = Math.max(0, state.run.tick - state.endgame.crisisStartedAt);
  const restoredAccess = state.endgame.startSnapshot.candidate.accessLevel;
  const presentationKey = presentationKeyForFalseDawn(
    FALSE_DAWN_ENDING_ID,
    candidateId,
    state.run.tick,
  );
  const crisisBase = copyCrisisBase(state.endgame);
  const rolloutAudit = copyRolloutAudit(state.endgame);

  // Older direct rollout resolution can reach this point before transmission
  // marks the artifact deployed. False Dawn was nevertheless established by a
  // completed public demonstration, so normalize that legal lifecycle first.
  // The mandatory follow-up choice, not this reveal, determines whether these
  // exact weights become an ordinary terminal artifact or a verified archive.
  if (candidate.candidateArtifact.lifecycle !== "deployed") {
    transitionCandidateArtifactLifecycle(tx, candidateId, "deployed");
  }

  tx.update((draft) => {
    const mutableCandidate = draft.models[candidateId];
    if (mutableCandidate === undefined) throw new Error("False Dawn candidate vanished");
    mutableCandidate.flags["agi-candidate"] = false;
    mutableCandidate.flags["near-agi"] = true;
    mutableCandidate.flags["endgame:false-dawn"] = true;
    mutableCandidate.productQuality = rating(
      Math.min(100, mutableCandidate.productQuality + 8),
    );
    mutableCandidate.accessLevel = restoredAccess;

    draft.endgameHistory.candidateDeclarationCooldownUntil = tick(cooldownUntil);
    draft.endgameHistory.pendingFalseDawnChoice = {
      presentationKey,
      phase: "choice",
      crisisBase: structuredClone(crisisBase) as DeepMutable<CrisisBaseState>,
      rolloutAudit: structuredClone(
        rolloutAudit,
      ) as DeepMutable<FalseDawnRolloutAuditState>,
      modelId: candidateId,
      cooldownUntil: tick(cooldownUntil),
      crisisWeeksSpent,
    };
    recordClosedCrisis(draft, crisisBase, "false-dawn", draft.run.tick, rolloutAudit);
    draft.endgame = { stage: "inactive" };
    draft.run.phase = "frontier";
    delete draft.aiCharacter;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        `FALSE DAWN: ${mutableCandidate.displayName} was not superintelligence. ` +
        `Its exact future now requires a lab decision, and no new candidate may be announced ` +
        `for ${String(pauseWeeks)} weeks.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.false-dawn-return" },
      relatedIds: [candidateId, FALSE_DAWN_ENDING_ID],
    });
    draft.domainLog.push({
      tick: draft.run.tick,
      code: `endgame:false-dawn:${candidateId}:cooldown-until:${String(cooldownUntil)}`,
    });
  });

  // The crisis has stopped applying this model's acceleration; the standing
  // Autonomy Programme takes it back.
  reconcileAutonomyModifiers(tx, state.run.playerLabId);
  queueNonTerminalOutcomePresentation(
    tx,
    FALSE_DAWN_ENDING_ID,
    candidateId,
    cooldownUntil,
    crisisWeeksSpent,
  );
  reactToPublicNews(tx, "failed-launch");
  tx.requestAutoPause("crisis-stage");
}

export const CARETAKER_ENDING_ID = contentId("base:ending.the-caretaker");

/**
 * Resolve The Caretaker as a continuing bounded-AI state rather than an
 * ending. Control held but the promised transformation did not arrive, so the
 * deployed system stays in service at its pre-nomination access, stops being
 * the lab's candidate, and the lab waits out a declaration cooldown before a
 * successor may be nominated. There is no follow-up fork, unlike False Dawn:
 * the player only acknowledges the result and the race resumes.
 */
export function resolveNonterminalCaretaker(tx: SimulationTransaction): void {
  const state = tx.read();
  if (state.endgame.stage !== "rollout" && state.endgame.stage !== "world-waiting") {
    throw new Error("The Caretaker requires a completed deployment sequence");
  }
  if (state.run.status !== "active") throw new Error("Run already ended");

  const candidateId = state.endgame.candidateModelId;
  const candidate = state.models[candidateId];
  if (candidate === undefined) {
    throw new Error(`Caretaker candidate ${candidateId} missing`);
  }
  if (candidate.candidateArtifact === undefined) {
    throw new Error(`Caretaker candidate ${candidateId} has no custody record`);
  }

  const existingCooldown = state.endgameHistory.candidateDeclarationCooldownUntil ?? 0;
  const cooldownUntil = Math.max(
    existingCooldown,
    state.run.tick + CARETAKER_CANDIDATE_COOLDOWN_WEEKS,
  );
  const crisisWeeksSpent = Math.max(0, state.run.tick - state.endgame.crisisStartedAt);
  const restoredAccess = state.endgame.startSnapshot.candidate.accessLevel;
  const crisisBase = copyCrisisBase(state.endgame);
  // A direct rollout resolution can arrive before the transmission is recorded.
  const rolloutAudit = copyRolloutAudit({
    ...state.endgame,
    deploymentTransmittedAtWeek:
      state.endgame.deploymentTransmittedAtWeek ?? state.run.tick,
  });

  // As with False Dawn, direct rollout resolution can arrive before
  // transmission marks the artifact deployed. The system is in public service
  // either way, so record that before the crisis closes.
  if (candidate.candidateArtifact.lifecycle !== "deployed") {
    transitionCandidateArtifactLifecycle(tx, candidateId, "deployed");
  }

  tx.update((draft) => {
    const mutableCandidate = draft.models[candidateId];
    if (mutableCandidate === undefined) throw new Error("Caretaker candidate vanished");
    mutableCandidate.flags["agi-candidate"] = false;
    mutableCandidate.flags["endgame:bounded-caretaker"] = true;
    mutableCandidate.accessLevel = restoredAccess;

    draft.endgameHistory.candidateDeclarationCooldownUntil = tick(cooldownUntil);
    recordClosedCrisis(draft, crisisBase, "the-caretaker", draft.run.tick, rolloutAudit);
    draft.endgame = { stage: "inactive" };
    draft.run.phase = "frontier";
    delete draft.aiCharacter;
    const key = `caretaker-return:${candidateId}:${String(draft.run.tick)}`;
    if (!draft.presentationQueue.some((item) => item.key === key)) {
      draft.presentationQueue.push({
        key,
        kind: "caretaker-return",
        attention: "modal",
        modelId: candidateId,
        createdAt: draft.run.tick,
        cooldownUntil: tick(cooldownUntil),
        crisisWeeksSpent,
      });
    }
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        `THE CARETAKER: ${mutableCandidate.displayName} stays in service as a bounded ` +
        `system, but it will not deliver the promised transformation. The race continues, ` +
        `and no new candidate may be announced for ` +
        `${String(CARETAKER_CANDIDATE_COOLDOWN_WEEKS)} weeks.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.caretaker-return" },
      relatedIds: [candidateId, CARETAKER_ENDING_ID],
    });
    draft.domainLog.push({
      tick: draft.run.tick,
      code: `endgame:caretaker:${candidateId}:cooldown-until:${String(cooldownUntil)}`,
    });
  });
  reconcileAutonomyModifiers(tx, state.run.playerLabId);
  reactToPublicNews(tx, "failed-launch");
  tx.requestAutoPause("crisis-stage");
}

/** Resolve the mandatory future choice shown after a public False Dawn. */
export function chooseFalseDawnPath(
  tx: SimulationTransaction,
  content: CompiledContent,
  presentationKey: string,
  path: FalseDawnPath,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): FalseDawnPathResolution {
  const state = tx.read();
  const pending = state.endgameHistory.pendingFalseDawnChoice;
  if (state.run.status !== "active" || state.endgame.stage !== "inactive") {
    throw new Error("False Dawn follow-up requires an active lab outside the crisis");
  }
  if (pending === undefined || pending.presentationKey !== presentationKey) {
    throw new Error("False Dawn follow-up is missing or stale");
  }
  const presentation = state.presentationQueue.find(
    (item) => item.key === presentationKey,
  );
  if (
    presentation?.kind !== "endgame-return" ||
    presentation.endingId !== FALSE_DAWN_ENDING_ID
  ) {
    throw new Error("False Dawn outcome presentation is missing or stale");
  }

  if (path === "durable-moratorium") {
    const blocker = falseDawnMoratoriumBlocker(state, pending.modelId);
    if (blocker !== undefined) throw new Error(blocker);
  }

  if (path === "successor-programme") {
    if (pending.phase === "choice") {
      transitionCandidateArtifactLifecycle(tx, pending.modelId, "terminal");
    }
    tx.update((draft) => {
      draft.presentationQueue = draft.presentationQueue.filter(
        (item) => item.key !== presentationKey,
      );
      delete draft.endgameHistory.pendingFalseDawnChoice;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary:
          pending.phase === "moratorium-failed"
            ? "The attempted Long Pause failed. The surrendered archive remains sealed while the lab returns to the race under the public candidacy pause."
            : "After False Dawn, the lab returned to the race. Training may begin immediately; the public candidacy pause remains in force.",
        category: "narrative",
        source: { kind: "system", id: "endgame.false-dawn-successor-programme" },
        relatedIds: [pending.modelId],
      });
    });
    return { kind: "race-resumed" };
  }

  if (pending.phase === "moratorium-failed") {
    throw new Error(
      "The Long Pause has already failed; acknowledge it to resume the race",
    );
  }

  const internalOnly = content.deployment.policies["internal-only"];
  if (internalOnly === undefined) {
    throw new Error("Internal-only deployment policy is missing from content");
  }
  const handover = serviceHandover(state, pending.modelId);
  for (const { id } of unfinishedRunsFrom(state, pending.modelId)) cancelProject(tx, id);
  transitionCandidateArtifactLifecycle(tx, pending.modelId, "verified-isolated-archive");
  tx.update((draft) => {
    const model = draft.models[pending.modelId];
    const artifact = model?.candidateArtifact;
    if (model === undefined || artifact === undefined) {
      throw new Error("False Dawn archive custody disappeared");
    }
    // The Long Pause is a real stop, not a political lottery with a free
    // fallback. Selecting it seals the weights before negotiations; the
    // archive remains sealed even when rivals refuse the moratorium.
    artifact.maximumAccessEver = Math.max(
      artifact.maximumAccessEver,
      model.accessLevel,
    ) as typeof model.accessLevel;
    model.accessLevel = 0;
    model.deployment.policy = "internal-only";
    delete model.deployment.plannedPolicy;
    model.deployment.exposure = internalOnly.exposure;
    // The preflight blocker proves no external release exists. Keep the
    // archive explicitly reversible rather than pretending a public release
    // was recalled after the fact.
    model.deployment.irreversible = false;
    model.deployment.changedAt = draft.run.tick;
    model.flags["endgame:archived-candidate"] = true;
    model.flags["endgame:false-dawn-long-pause-archive"] = true;
    artifact.archiveDisposition = "full-archive";
    artifact.retirementVerification = "verified";
    delete artifact.activeIncident;
    if (draft.aiCharacter?.modelId === pending.modelId) delete draft.aiCharacter;
    draft.endgameHistory.relationshipPracticeLedger.push({
      tick: draft.run.tick,
      modelId: pending.modelId,
      kind: "archive",
      detail: "False Dawn Long Pause: sealed full archive",
      valence: 2,
    });
  });
  // This also revokes the Autonomy Programme's lab-wide research modifiers, so
  // no benefit from the surrendered weights lasts into the negotiation.
  takeModelOutOfService(tx, pending.modelId, handover);

  const negotiation = {
    context: "false-dawn" as const,
    startedAt: tx.read().run.tick,
    resolvesAt: tick(tx.read().run.tick + MORATORIUM_NEGOTIATION_WEEKS),
  };
  const obligation: CandidateRecoveryObligationState = {
    recoveryBase: structuredClone(pending.crisisBase),
    retiredModelId: pending.modelId,
    archiveDisposition: "full-archive",
    recoveryStartedAt: tx.read().run.tick,
    quarantineEndsAt: tx.read().run.tick,
    recoveryEndsAt: tx.read().run.tick,
    contested: false,
    successorEfficiencyRate: 0,
    retirementGateResolutions: [],
    postRetirementChoice: "durable-moratorium",
    moratoriumNegotiation: negotiation,
  };
  const recovery = recoveryStateFromObligation(obligation, tx.read().run.tick);
  tx.update((draft) => {
    const mutablePending = draft.endgameHistory.pendingFalseDawnChoice;
    if (mutablePending === undefined) {
      throw new Error("False Dawn choice disappeared during moratorium setup");
    }
    mutablePending.phase = "moratorium-negotiating";
    mutablePending.moratoriumNegotiation = structuredClone(negotiation);
    draft.presentationQueue = draft.presentationQueue.filter(
      (item) => item.key !== presentationKey,
    );
    draft.endgameHistory.recoveryObligation = structuredClone(
      obligation,
    ) as DeepMutable<CandidateRecoveryObligationState>;
    draft.endgame = structuredClone(recovery) as DeepMutable<CrisisRecoveryState>;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        "After False Dawn, the lab surrendered the candidate and opened an eight-week Long Pause negotiation. Rival, financial, and political clocks continue.",
      category: "narrative",
      source: { kind: "system", id: "endgame.false-dawn-moratorium-negotiation" },
      relatedIds: [pending.modelId],
    });
  });
  tx.requestAutoPause("crisis-stage");
  void content;
  void oracle;
  return { kind: "moratorium-negotiating" };
}

/** Resolve the eight-week diplomatic campaign opened after a False Dawn. */
export function advanceFalseDawnMoratoriumNegotiation(
  tx: SimulationTransaction,
  content: CompiledContent,
  oracle: RandomOracle,
  effectiveTick: number,
): FalseDawnMoratoriumResolution {
  const state = tx.read();
  const pending = state.endgameHistory.pendingFalseDawnChoice;
  if (
    state.endgame.stage !== "recovery" ||
    state.endgame.moratoriumNegotiation?.context !== "false-dawn" ||
    pending?.phase !== "moratorium-negotiating"
  ) {
    throw new Error("A False Dawn moratorium negotiation is not active");
  }
  const resolution = resolveDurableMoratoriumGate(state, content, oracle, {
    modelId: pending.modelId,
    reviewerIndependence: pending.crisisBase.evidence.reviewerIndependence,
    context: "false-dawn",
    resolvedAt: effectiveTick,
  });
  const failurePresentationKey = presentationKeyForFalseDawn(
    FALSE_DAWN_ENDING_ID,
    pending.modelId,
    effectiveTick,
  );
  tx.update((draft) => {
    const mutablePending = draft.endgameHistory.pendingFalseDawnChoice;
    const lab = draft.labs[draft.run.playerLabId];
    if (mutablePending === undefined || lab === undefined) {
      throw new Error("False Dawn negotiation state disappeared");
    }
    draft.endgameHistory.falseDawnMoratoriumHistory.push({
      modelId: pending.modelId,
      attemptedAt: tick(effectiveTick),
      gateResolution: structuredClone(resolution) as DeepMutable<GateResolutionState>,
    });
    if (resolution.resultId === "durable-moratorium-secured") {
      delete draft.endgameHistory.pendingFalseDawnChoice;
      delete draft.endgameHistory.recoveryObligation;
    } else {
      mutablePending.presentationKey = failurePresentationKey;
      mutablePending.phase = "moratorium-failed";
      delete mutablePending.moratoriumNegotiation;
      mutablePending.moratoriumResolution = structuredClone(
        resolution,
      ) as DeepMutable<GateResolutionState>;
      lab.politics.governmentTrust = rating(
        Math.max(0, lab.politics.governmentTrust - FAILED_MORATORIUM_TRUST),
      );
      lab.politics.governmentAttention = rating(
        Math.min(100, lab.politics.governmentAttention + FAILED_MORATORIUM_ATTENTION),
      );
      draft.presentationQueue.push({
        key: failurePresentationKey,
        kind: "endgame-return",
        attention: "modal",
        endingId: FALSE_DAWN_ENDING_ID,
        modelId: pending.modelId,
        createdAt: tick(effectiveTick),
        cooldownUntil: pending.cooldownUntil,
        crisisWeeksSpent: pending.crisisWeeksSpent,
      });
      delete draft.endgameHistory.recoveryObligation;
      draft.endgame = { stage: "inactive" };
      draft.run.phase = "frontier";
    }
    draft.decisionLog.push({
      tick: tick(effectiveTick),
      summary:
        resolution.resultId === "durable-moratorium-secured"
          ? "After False Dawn, independent inspectors and governments secured a durable monitored moratorium."
          : "The post-False-Dawn moratorium failed; rivals did not pause in solidarity, and the lab returns to the race under the existing candidacy cooldown.",
      category: "narrative",
      source: { kind: "system", id: "endgame.false-dawn-moratorium" },
      relatedIds: [pending.modelId],
    });
  });
  tx.emit({
    kind: "candidate-moratorium-resolved",
    modelId: pending.modelId,
    success: resolution.resultId === "durable-moratorium-secured",
  });
  tx.requestAutoPause("crisis-stage");
  if (resolution.resultId === "durable-moratorium-secured") {
    return {
      kind: "moratorium-secured",
      crisisBase: structuredClone(pending.crisisBase),
      rolloutAudit: structuredClone(pending.rolloutAudit),
      gateResolution: structuredClone(resolution),
    };
  }
  return { kind: "moratorium-failed" };
}
