import type { ModelId } from "../model/ids.ts";
import type {
  CrisisConfirmationState,
  CrisisEvidenceSprintState,
  CrisisStartSnapshotState,
  GameState,
  ModelState,
} from "../model/state.ts";
import type { Tick } from "../model/units.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { DeepMutable } from "../engine/draft.ts";
import { reconcileAutonomyModifiers } from "../models/autonomy.ts";
import { createAiCharacterState } from "./dialogue-registry.ts";
import {
  eligibleProgrammeCandidateModelIds,
  isEligibleProgrammeCandidate,
  isValidFormalProgrammeCandidate,
} from "./candidate-programme.ts";
import {
  lineageFinding,
  transitionCandidateArtifactLifecycle,
} from "./candidate-lifecycle.ts";
import {
  announceArrival,
  clearStaleArrivals,
  returnsFromReview,
} from "./candidate-arrival.ts";
import { inFlightOrdinaryTrainingProjectIds } from "./training-commitment.ts";

export interface EndgameTrigger {
  readonly kind: "player-agi-candidate";
  readonly modelId: ModelId;
}

function retireStandingAutonomyPrompts(draft: DeepMutable<GameState>): void {
  // Candidate activation replaces the standing Autonomy Programme with the
  // crisis access ladder. Remove legally dead requests at that first phase
  // boundary so they cannot obscure the exact-artifact nomination screen.
  draft.presentationQueue = draft.presentationQueue.filter(
    (item) => item.kind !== "autonomy-unlock",
  );
}

function playerCandidate(
  state: Readonly<GameState>,
  modelId: ModelId,
): Readonly<ModelState> {
  const model = state.models[modelId];
  if (model === undefined || model.ownerLabId !== state.run.playerLabId) {
    throw new Error(`Endgame candidate ${modelId} is not owned by the player`);
  }
  if (
    model.measuredCapability === undefined ||
    !isValidFormalProgrammeCandidate(state, model)
  ) {
    throw new Error(`Endgame candidate ${modelId} lacks confirmed candidate evidence`);
  }
  return model;
}

/** Pure trigger detection. A rival candidate never starts the player's crisis. */
export function detectEndgameTrigger(
  state: Readonly<GameState>,
  effectiveTick: Tick = state.run.tick,
): EndgameTrigger | null {
  if (
    state.run.status !== "active" ||
    (state.endgame.stage !== "inactive" && state.endgame.stage !== "recovery")
  ) {
    return null;
  }
  const modelId = eligibleProgrammeCandidateModelIds(
    state,
    state.run.playerLabId,
    effectiveTick,
  )[0];
  return modelId === undefined ? null : { kind: "player-agi-candidate", modelId };
}

function enterCandidateActivation(
  tx: SimulationTransaction,
  effectiveTick: Tick = tx.read().run.tick,
): void {
  const state = tx.read();
  if (
    state.run.status !== "active" ||
    (state.endgame.stage !== "inactive" && state.endgame.stage !== "recovery")
  ) {
    return;
  }
  if (
    state.endgame.stage === "recovery" &&
    state.endgameHistory.recoveryObligation === undefined
  ) {
    throw new Error("Recovery cannot be interrupted without a durable obligation");
  }
  const eligibleModelIds = eligibleProgrammeCandidateModelIds(
    state,
    state.run.playerLabId,
    effectiveTick,
  );
  if (eligibleModelIds.length === 0) return;
  tx.update((draft) => {
    draft.endgame = {
      stage: "candidate-activation",
      enteredAt: effectiveTick,
      eligibleModelIds: [...eligibleModelIds],
    };
    draft.run.phase = "crisis";
    retireStandingAutonomyPrompts(draft);
    announceArrival(draft, eligibleModelIds, effectiveTick);
    draft.domainLog.push({
      tick: effectiveTick,
      code: `endgame:candidate-activation:${eligibleModelIds.join(",")}`,
    });
  });
  for (const modelId of eligibleModelIds) {
    tx.emit({ kind: "agi-candidate-detected", modelId });
  }
  tx.requestAutoPause("agi-candidate");
}

/**
 * A better model may qualify while the lab is still choosing. It joins the list the
 * same week and stops the clock, so waiting for one is a real choice. The models
 * already offered stay on the list to fall back on.
 */
function offerNewlyQualifiedModels(tx: SimulationTransaction, effectiveTick: Tick): void {
  const state = tx.read();
  if (state.run.status !== "active" || state.endgame.stage !== "candidate-activation") {
    return;
  }
  const offered = state.endgame.eligibleModelIds;
  const newcomers = eligibleProgrammeCandidateModelIds(
    state,
    state.run.playerLabId,
    effectiveTick,
  ).filter((modelId) => !offered.includes(modelId));
  if (newcomers.length === 0) return;
  const cleared = new Set(
    newcomers.filter((modelId) => returnsFromReview(state, modelId, effectiveTick)),
  );
  tx.update((draft) => {
    if (draft.endgame.stage !== "candidate-activation") {
      throw new Error("Candidate activation closed while a model was joining it");
    }
    draft.endgame.eligibleModelIds.push(...newcomers);
    announceArrival(draft, newcomers, effectiveTick);
    for (const modelId of newcomers) {
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: cleared.has(modelId)
          ? `${draft.models[modelId]?.displayName ?? "The model"} is through its containment review and can be nominated again. What it did stays on its record.`
          : `${draft.models[modelId]?.displayName ?? "Another model"} also qualifies as a candidate and joins the list. The models already on it can still be nominated.`,
        category: "narrative",
        source: { kind: "system", id: "endgame.candidate-joined" },
        relatedIds: [modelId],
      });
    }
    draft.domainLog.push({
      tick: effectiveTick,
      code: `endgame:candidate-joined:${newcomers.join(",")}`,
    });
  });
  if (cleared.size === newcomers.length) return;
  for (const modelId of newcomers) {
    if (!cleared.has(modelId)) tx.emit({ kind: "agi-candidate-detected", modelId });
  }
  tx.requestAutoPause("agi-candidate");
}

function createCrisisSnapshot(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
  accessLevel: ModelState["accessLevel"],
): CrisisStartSnapshotState {
  const lab = state.labs[state.run.playerLabId];
  const evidence = model.measuredCapability;
  const artifact = model.candidateArtifact;
  if (lab === undefined || evidence === undefined || artifact === undefined) {
    throw new Error("Cannot snapshot Deployment Crisis without player lab and evidence");
  }
  return {
    capturedAt: state.run.tick,
    candidate: {
      modelId: model.id,
      displayName: model.displayName,
      accessLevel,
      measuredFrontierCapability: evidence.frontierCapability,
      exposure: {
        maximumAccessEver: Math.max(
          artifact.maximumAccessEver,
          accessLevel,
        ) as ModelState["accessLevel"],
        autonomousOperationWeeks: artifact.cumulativeAutonomousWeeks,
        networkExposureWeeks: artifact.networkExposureWeeks,
        servingExposureWeeks: artifact.servingExposureWeeks,
        unresolvedAnomalyBurden: artifact.unresolvedAnomalyBurden,
        retirementAttemptCount: artifact.retirementAttemptCount,
      },
      hiddenSafety: structuredClone(model.hiddenSafety),
    },
    institution: {
      cashMillions: lab.finance.cash,
      auraSpendable: lab.aura.spendable,
      safety: structuredClone(lab.safety),
      organisation: structuredClone(lab.organisation),
      politics: structuredClone(lab.politics),
    },
  };
}

type SafetyPlanOpening = Pick<
  CrisisEvidenceSprintState,
  "stage" | "sprintStartedAt" | "minimumEndsAt"
>;

/**
 * The crisis as it stands in the week this model is nominated. Nothing is changed, so
 * a screen can also ask what nominating would mean before it happens.
 */
export function crisisAfterNomination(
  state: Readonly<GameState>,
  modelId: ModelId,
): CrisisConfirmationState | CrisisEvidenceSprintState {
  const model = state.models[modelId];
  if (model === undefined) throw new Error(`Missing crisis candidate ${modelId}`);
  // Nomination changes legal status, not systems access. Training leaves a
  // non-zero exposure history, but the crisis must not silently grant the
  // candidate new permissions; a chosen proof, posture, or rollout does that
  // explicitly and records the resulting high-water mark.
  const initialAccess = model.accessLevel;
  const enteredAt = state.run.tick;
  // A copy of the lab's own Caretaker needs no exam: a launch already answered it.
  const alreadyProven = lineageFinding(state, model.lineageId)?.genuine === true;
  const opening: Pick<CrisisConfirmationState, "stage"> | SafetyPlanOpening =
    alreadyProven
      ? {
          stage: "evidence-sprint",
          sprintStartedAt: enteredAt,
          minimumEndsAt: enteredAt,
        }
      : { stage: "confirmation" };
  return {
    ...opening,
    candidateModelId: model.id,
    candidateLineageId: model.lineageId,
    crisisStartedAt: enteredAt,
    enteredAt,
    startSnapshot: createCrisisSnapshot(state, model, initialAccess),
    crisisProjectIds: [],
    completedCrisisProjectIds: [],
    capabilityProofHistory: [],
    targetedResponseHistory: [],
    capabilityDisputeCount: 0,
    evidence: {
      confirmationIntegrityBonus: 0,
      capabilityConfirmed: alreadyProven,
      fabricatedPass: false,
      methodDiversity: [],
      reviewerIndependence: 0,
      alignmentEvidence: 0,
      agencyEvidence: 0,
      corrigibilityEvidence: 0,
      controlBonus: 0,
      securityBonus: 0,
      defenceBonus: 0,
      evidenceBonus: 0,
      legitimacyBonus: 0,
      benefitBonus: 0,
      prosperityReadinessBonus: 0,
      unresolvedAnomalyPressure: 0,
      completedProjectTypes: [],
      projectRepeatCounts: {},
    },
  };
}

export function enterCrisisConfirmation(
  tx: SimulationTransaction,
  trigger: EndgameTrigger,
): void {
  const endgame = tx.read().endgame;
  if (endgame.stage !== "candidate-activation") {
    throw new Error(`Cannot enter Deployment Crisis from ${endgame.stage}`);
  }
  if (!endgame.eligibleModelIds.includes(trigger.modelId)) {
    throw new Error(`Candidate ${trigger.modelId} was not offered for activation`);
  }
  const model = playerCandidate(tx.read(), trigger.modelId);
  const initialAccess = model.accessLevel;
  const next = crisisAfterNomination(tx.read(), model.id);
  const { enteredAt } = next;
  const alreadyProven = next.evidence.capabilityConfirmed;
  const aiCharacter = createAiCharacterState(tx.read(), model, initialAccess);
  tx.update((draft) => {
    draft.endgame = structuredClone(next) as DeepMutable<typeof next>;
    draft.run.phase = "crisis";
    // Defensive cleanup for directly constructed activation states and future
    // callers: a formal candidate must never inherit a standing access prompt.
    retireStandingAutonomyPrompts(draft);
    const mutableModel = draft.models[model.id];
    if (mutableModel === undefined)
      throw new Error(`Missing crisis candidate ${model.id}`);
    mutableModel.accessLevel = initialAccess;
    if (mutableModel.candidateArtifact !== undefined) {
      mutableModel.candidateArtifact.maximumAccessEver = Math.max(
        mutableModel.candidateArtifact.maximumAccessEver,
        initialAccess,
      ) as ModelState["accessLevel"];
    }
    draft.aiCharacter = structuredClone(aiCharacter) as DeepMutable<typeof aiCharacter>;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary:
        `${model.displayName} meets the apparent AGI-candidate threshold. ` +
        "Deployment Crisis procedures are now active." +
        (alreadyProven
          ? " An earlier launch already proved this line of models real, so it needs no new exam."
          : ""),
      category: "narrative",
      source: { kind: "system", id: "endgame.crisis-start" },
      relatedIds: [model.id],
    });
    draft.domainLog.push({
      tick: draft.run.tick,
      code: `endgame:crisis-start:${model.id}`,
    });
  });
  clearStaleArrivals(tx);
  // From here the crisis applies the candidate's acceleration itself.
  reconcileAutonomyModifiers(tx, tx.read().run.playerLabId);
  tx.emit({
    kind: "endgame-crisis-started",
    modelId: model.id,
    checkpointTick: enteredAt,
  });
  tx.requestAutoPause("crisis-stage");
}

/** Nominate one currently eligible artifact; nomination and formalisation are atomic. */
export function nominateCandidate(tx: SimulationTransaction, modelId: ModelId): void {
  if (tx.read().endgame.stage === "inactive" || tx.read().endgame.stage === "recovery") {
    enterCandidateActivation(tx);
  }
  const state = tx.read();
  if (state.endgame.stage !== "candidate-activation") {
    throw new Error(`Cannot nominate a candidate from ${state.endgame.stage}`);
  }
  if (!state.endgame.eligibleModelIds.includes(modelId)) {
    throw new Error(`Candidate ${modelId} is not in the activation set`);
  }
  if (inFlightOrdinaryTrainingProjectIds(state, state.run.playerLabId).length > 0) {
    throw new Error(
      "Finish or explicitly abandon the lab's current training programme before formal nomination",
    );
  }
  const model = state.models[modelId];
  if (
    model === undefined ||
    model.ownerLabId !== state.run.playerLabId ||
    !isEligibleProgrammeCandidate(state, model)
  ) {
    throw new Error(`Candidate ${modelId} is no longer eligible for nomination`);
  }
  transitionCandidateArtifactLifecycle(tx, modelId, "formal-candidate");
  enterCrisisConfirmation(tx, { kind: "player-agi-candidate", modelId });
}

export function detectAndEnterDeploymentCrisis(
  tx: SimulationTransaction,
  effectiveTick: Tick = tx.read().run.tick,
): void {
  clearStaleArrivals(tx);
  offerNewlyQualifiedModels(tx, effectiveTick);
  if (detectEndgameTrigger(tx.read(), effectiveTick) !== null) {
    enterCandidateActivation(tx, effectiveTick);
  }
}
