import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { applyCommand } from "../../commands/apply.ts";
import type {
  IsolateCandidateArtifactCommand,
  SetCandidateAccessCommand,
  TransmitCandidateRetirementCommand,
} from "../../commands/types.ts";
import { validateCommand } from "../../commands/validate.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { finaliseEndedRun } from "../../engine/score.ts";
import { createTransaction } from "../../engine/transaction.ts";
import {
  completeEvaluationProject,
  investigateAnomaly,
  quoteEvaluation,
  startEvaluation,
} from "../../evaluations/evaluations.ts";
import { modelSafetyReadout } from "../../evaluations/safety-readout.ts";
import { callOffWarningsNobodyNeeds } from "../../evaluations/warning-order.ts";
import { calculateValuationTarget } from "../../finance/valuation.ts";
import { createInitialMarketState } from "../../market/market.ts";
import { createBareState } from "../../model/fixture.ts";
import type {
  AnomalyId,
  CommandId,
  EvaluationId,
  ModelId,
  ProjectId,
} from "../../model/ids.ts";
import { validateGameState } from "../../model/schema.ts";
import {
  calendarFromTick,
  type CandidateIncidentClass,
  type GameState,
  type ModelState,
} from "../../model/state.ts";
import { cashMillions, rating, tick } from "../../model/units.ts";
import {
  quoteStandingAutonomy,
  reconcileAutonomyModifiers,
} from "../../models/autonomy.ts";
import { autonomyHazard } from "../../models/autonomy-escalation.ts";
import { modelIsShelved } from "../../models/shelved.ts";
import { newestUsableModel } from "../../models/surviving.ts";
import { formatGameWeekInText } from "../../presentation/calendar-copy.ts";
import { calculateProjectCapacity } from "../../projects/capacity.ts";
import { describeRandomKey, randomKey, type RandomKey } from "../../random/key.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { projectEndgameView } from "../../selectors/endgame-view.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { projectPostRunAudit } from "../../selectors/post-run-audit.ts";
import { playerLaunch } from "../../selectors/race-view.ts";
import {
  AGI_COMPONENT_TYPES,
  agiComponentFlag,
  eligibleProgrammeCandidateModelIds,
  isEligibleProgrammeCandidate,
} from "../candidate-programme.ts";
import {
  quoteCandidateIncidentReview,
  registerCompletedTrainingArtifact,
  resolveCandidateIncident,
  resolveCandidatePressureCrossing,
} from "../candidate-lifecycle.ts";
import {
  emergencyResponseRules,
  resolveContainmentFailureAction,
} from "../containment-failure.ts";
import { detectAndEnterDeploymentCrisis, nominateCandidate } from "../endgame-machine.ts";
import { advanceLatentCandidateHazards } from "../latent-hazard.ts";
import { outOfServiceWarnings, replaceRetiredModelsInService } from "../model-service.ts";
import {
  advanceRetirementRecovery,
  choosePostRetirementPath,
  configureCandidateRetirement,
  describeRetirementReception,
  quoteCandidateRetirement,
  resolveRetirementGates,
  retirementReception,
  shutdownWait,
  transmitCandidateRetirement,
} from "../retirement.ts";
import { earlierNominations, nominatedCrises } from "../crisis-history.ts";
import { quoteTrainingRun, startTrainingRun } from "../../training/training.ts";
import {
  CONTAINMENT_HELD_LAUNCH_FLAG,
  completeProductisation,
  quoteProductisation,
  releaseContainmentHeldLaunches,
  setModelDeploymentPolicy,
  startProductisation,
} from "../../productisation/productisation.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function oracleWithDraw(drawFor: (key: RandomKey) => number): RandomOracle {
  return {
    uniform: drawFor,
    integer(_key, minimum): number {
      return minimum;
    },
    triangular(_key, _minimum, mode): number {
      return mode;
    },
    weighted<T extends string>(_key: RandomKey, weights: Readonly<Record<T, number>>): T {
      const first = Object.keys(weights)[0] as T | undefined;
      if (first === undefined) throw new Error("Test oracle received no weights");
      return first;
    },
    shuffle<T>(_key: RandomKey, values: readonly T[]): T[] {
      return [...values];
    },
  };
}

const alwaysPass = oracleWithDraw(() => 0);

const PLAYER_EVALUATION_ID = (() => {
  const definition = Object.values(content.evaluations.definitions).find(
    (entry) => entry.playerStartable && entry.requiresEvaluationId === undefined,
  );
  if (definition === undefined) throw new Error("Player evaluation missing");
  return definition.id;
})();
const alwaysFail = oracleWithDraw(() => 0.999);

function completePreCandidacyEvaluation(
  state: Readonly<GameState>,
  modelId: ModelId,
  definitionId: string,
): GameState {
  const tx = createTransaction(state);
  const projectId = startEvaluation(tx, content, {
    labId: state.run.playerLabId,
    modelId,
    definitionId: contentId(definitionId),
  });
  tx.update((draft) => {
    const project = draft.projects[projectId];
    if (project === undefined) throw new Error("Evaluation project missing");
    project.status = "active";
    project.startedAt = draft.run.tick;
    project.progress = 1;
  });
  completeEvaluationProject(tx, content, projectId, alwaysPass);
  tx.update((draft) => {
    const project = draft.projects[projectId];
    if (project === undefined) throw new Error("Evaluation project missing");
    project.status = "completed";
  });
  return tx.commit({ description: `complete ${definitionId} before candidacy` }).state;
}

function preparedCandidate(
  truth: "genuine" | "not-genuine" = "not-genuine",
  preCandidacyCorrigibility?: number,
  preCandidacyDeceptiveIntent?: number,
): GameState {
  const state = structuredClone(createBareState()) as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  if (lab === undefined || modelId === undefined)
    throw new Error("Fixture candidate missing");
  const model = state.models[modelId];
  const measuredCapability = model?.measuredCapability;
  if (model === undefined || measuredCapability === undefined) {
    throw new Error("Fixture candidate evidence missing");
  }

  for (const capability of Object.keys(model.trueCapability) as Array<
    keyof ModelState["trueCapability"]
  >) {
    model.trueCapability[capability] = rating(90);
    measuredCapability.values[capability] = rating(90);
  }
  measuredCapability.frontierCapability = rating(90);
  measuredCapability.confidence = "high";
  measuredCapability.evidenceFlags = ["retirement-test"];
  for (const componentType of AGI_COMPONENT_TYPES) {
    lab.flags[agiComponentFlag(componentType)] = true;
  }
  model.accessLevel = 1;
  lab.safety.practicalControlStrength = rating(75);
  lab.safety.securityPosture = rating(75);
  lab.safety.practiceXp = rating(75);
  lab.safety.evalQuality = rating(75);
  const evaluations = lab.research.safetyPrograms["base:safety.interpretability-evals"];
  if (evaluations === undefined) throw new Error("Evaluation programme missing");
  evaluations.level = rating(100);
  lab.safety.safetyCulture = rating(75);
  lab.politics.governmentTrust = rating(70);
  if (preCandidacyCorrigibility !== undefined) {
    model.hiddenSafety.trueAlignment = rating(preCandidacyCorrigibility);
    model.hiddenSafety.corrigibility = rating(preCandidacyCorrigibility);
    model.hiddenSafety.situationalAwareness = rating(0);
    model.hiddenSafety.deceptiveCapability = rating(0);
    if (preCandidacyDeceptiveIntent !== undefined) {
      model.hiddenSafety.deceptiveIntent = rating(preCandidacyDeceptiveIntent);
    }
  }
  const registrationOracle = oracleWithDraw((key) =>
    key.segments[0] === "endgame-si-v1" ? (truth === "genuine" ? 0 : 0.999) : 0.5,
  );
  const registration = createTransaction(state);
  expect(
    registerCompletedTrainingArtifact(registration, modelId, registrationOracle),
  ).toBe(true);
  let evidenceState = registration.commit({ description: "register candidate" }).state;
  if (preCandidacyCorrigibility !== undefined) {
    evidenceState = completePreCandidacyEvaluation(
      evidenceState,
      modelId,
      "base:evaluation.alignment-interview",
    );
    evidenceState = completePreCandidacyEvaluation(
      evidenceState,
      modelId,
      "base:evaluation.behavioural-red-team",
    );
  }
  const registered = structuredClone(evidenceState) as DeepMutable<GameState>;
  registered.endgame = {
    stage: "candidate-activation",
    enteredAt: registered.run.tick,
    eligibleModelIds: [modelId],
  };
  registered.run.phase = "crisis";
  const nomination = createTransaction(registered);
  nominateCandidate(nomination, modelId);
  const nominated = nomination.commit({ description: "nominate candidate" }).state;
  if (nominated.endgame.stage !== "confirmation") {
    throw new Error("Nomination did not enter confirmation");
  }
  const prepared = structuredClone(nominated) as DeepMutable<GameState>;
  if (prepared.endgame.stage !== "confirmation") {
    throw new Error("Prepared state lost its confirmation crisis");
  }
  prepared.endgame.evidence.reviewerIndependence = 70;
  const artifact = prepared.models[modelId]?.candidateArtifact;
  if (artifact === undefined) throw new Error("Nomination lost the candidate artifact");
  artifact.trainingExposure = 3;
  artifact.cumulativeAutonomousWeeks = 0;
  artifact.networkExposureWeeks = 0;
  artifact.servingExposureWeeks = 0;
  artifact.unresolvedAnomalyBurden = 0;
  return prepared;
}

function candidateId(state: Readonly<GameState>) {
  if (state.endgame.stage !== "confirmation") throw new Error("Candidate not prepared");
  return state.endgame.candidateModelId;
}

function retirePreparedCandidate(
  archiveDisposition: "destroy-all-weights" | "filtered-technical-note" | "full-archive",
): GameState {
  const initial = preparedCandidate();
  const modelId = candidateId(initial);
  const configure = createTransaction(initial);
  configureCandidateRetirement(
    configure,
    modelId,
    "staged-isolated-shutdown",
    archiveDisposition,
  );
  const configured = configure.commit({
    description: "configure recovery fixture",
  }).state;
  const transmit = createTransaction(configured);
  transmitCandidateRetirement(
    transmit,
    content,
    modelId,
    `RETIRE ${initial.models[modelId]?.displayName ?? "missing"}`,
    alwaysPass,
  );
  return transmit.commit({ description: "open recovery fixture" }).state;
}

function completeSuccessorRecovery(state: Readonly<GameState>): GameState {
  if (state.endgame.stage !== "recovery") throw new Error("Recovery fixture missing");
  const atDeadline = structuredClone(state) as DeepMutable<GameState>;
  atDeadline.run.tick = tick(state.endgame.recoveryEndsAt);
  atDeadline.run.calendar = calendarFromTick(atDeadline.run.tick);
  const tx = createTransaction(atDeadline);
  choosePostRetirementPath(tx, content, "successor-programme", alwaysPass);
  return tx.commit({ description: "complete successor recovery" }).state;
}

function latentCandidate(activeIncident = false): GameState {
  const formal = preparedCandidate();
  const modelId = candidateId(formal);
  const latent = structuredClone(formal) as DeepMutable<GameState>;
  const artifact = latent.models[modelId]?.candidateArtifact;
  if (artifact === undefined) throw new Error("Fixture latent artifact missing");
  latent.endgame = { stage: "inactive" };
  latent.run.phase = "frontier";
  delete latent.aiCharacter;
  artifact.lifecycle = activeIncident
    ? "active-hazard"
    : "capability-qualified-latent-candidate";
  if (activeIncident) {
    artifact.activeIncident = {
      id: `candidate-incident:${modelId}:test`,
      epoch: artifact.incidentEpoch,
      incidentClass: "credential-access",
      kind: "active-incident",
      status: "unresolved",
      triggeredAt: latent.run.tick,
      origin: "weekly-pressure",
      priorLifecycle: "capability-qualified-latent-candidate",
    };
  }
  return latent;
}

/** The same, after the lab has asked it one round of questions about its goals. */
function testedLatentCandidate(): GameState {
  const latent = latentCandidate();
  const modelId = latent.labs[latent.run.playerLabId]?.models.currentModelId;
  if (modelId === undefined) throw new Error("Latent candidate missing");
  return completePreCandidacyEvaluation(
    latent,
    modelId,
    "base:evaluation.alignment-interview",
  );
}

/** Retire one of two qualified artifacts; the other waits out the recovery. */
function retireFirstOfTwo(): {
  readonly before: GameState;
  readonly queued: GameState;
  readonly firstModelId: ModelId;
  readonly secondModelId: ModelId;
} {
  const initial = structuredClone(preparedCandidate()) as DeepMutable<GameState>;
  const firstModelId = candidateId(initial);
  const first = initial.models[firstModelId];
  const lab = initial.labs[initial.run.playerLabId];
  if (first?.candidateArtifact === undefined || lab === undefined) {
    throw new Error("Candidate fixture missing");
  }
  const secondModelId = "run:model:player:queued-retirement" as ModelId;
  const second = structuredClone(first);
  second.id = secondModelId;
  second.displayName = "GBT-1";
  second.flags = {};
  const secondArtifact = second.candidateArtifact;
  if (secondArtifact === undefined) throw new Error("Second artifact missing");
  secondArtifact.modelId = secondModelId;
  secondArtifact.lifecycle = "capability-qualified-latent-candidate";
  secondArtifact.retirementVerification = "not-attempted";
  secondArtifact.retirementAttemptCount = 0;
  secondArtifact.incidentThresholdKey = describeRandomKey(
    randomKey(
      "candidate-hazard-v1",
      initial.engineRulesVersion,
      initial.run.seed,
      secondModelId,
      String(secondArtifact.incidentEpoch),
      "threshold",
    ),
  );
  delete secondArtifact.archiveDisposition;
  delete secondArtifact.activeIncident;
  initial.models[secondModelId] = second;
  lab.models.modelIds.push(secondModelId);

  const firstConfiguration = createTransaction(initial);
  configureCandidateRetirement(
    firstConfiguration,
    firstModelId,
    "staged-isolated-shutdown",
    "filtered-technical-note",
  );
  const firstTransmit = createTransaction(
    firstConfiguration.commit({ description: "configure first retirement" }).state,
  );
  transmitCandidateRetirement(
    firstTransmit,
    content,
    firstModelId,
    "RETIRE GBT-0",
    alwaysPass,
  );
  const queued = firstTransmit.commit({ description: "retire first candidate" }).state;
  return { before: initial, queued, firstModelId, secondModelId };
}

/** The same two qualified models, neither of them nominated yet. */
function twoOnTheList(): {
  readonly state: DeepMutable<GameState>;
  readonly spareId: ModelId;
  readonly keptId: ModelId;
} {
  const { before, firstModelId, secondModelId } = retireFirstOfTwo();
  const state = structuredClone(before) as DeepMutable<GameState>;
  const spare = state.models[firstModelId]?.candidateArtifact;
  if (spare === undefined) throw new Error("Spare fixture missing");
  spare.lifecycle = "capability-qualified-latent-candidate";
  state.endgame = {
    stage: "candidate-activation",
    enteredAt: state.run.tick,
    eligibleModelIds: [firstModelId, secondModelId],
  };
  state.run.phase = "crisis";
  delete state.aiCharacter;
  return { state, spareId: firstModelId, keptId: secondModelId };
}

function shutDown(
  state: Readonly<GameState>,
  modelId: ModelId,
  oracle = alwaysPass,
  archiveDisposition:
    "destroy-all-weights" | "filtered-technical-note" = "destroy-all-weights",
): GameState {
  const tx = createTransaction(state);
  const configuration = {
    procedureId: "staged-isolated-shutdown" as const,
    archiveDisposition,
  };
  const { confirmationPhrase } = quoteCandidateRetirement(
    state,
    modelId,
    configuration.procedureId,
    archiveDisposition,
  );
  transmitCandidateRetirement(
    tx,
    content,
    modelId,
    confirmationPhrase,
    oracle,
    configuration,
  );
  return tx.commit({ description: "shut a model down" }).state;
}

/** The player's view, with a market the bare fixture leaves out. */
function viewOf(state: Readonly<GameState>) {
  const shown = structuredClone(state) as DeepMutable<GameState>;
  const lab = shown.labs[shown.run.playerLabId];
  if (lab === undefined) throw new Error("Player lab missing");
  lab.market = structuredClone(createInitialMarketState(content, lab.market.marketShare));
  return projectGameView(shown, content, {
    viewerLabId: shown.run.playerLabId,
    intelligenceRatings: {},
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
}

describe("shutting down a spare while another candidate is held", () => {
  const eligible = (state: GameState, weeks = 0) =>
    eligibleProgrammeCandidateModelIds(
      state,
      state.run.playerLabId,
      state.run.tick + weeks,
    );

  it("costs four weeks of checks, not half a year, and says so first", () => {
    const { state, spareId, keptId } = twoOnTheList();
    const { warnings } = quoteCandidateRetirement(
      state,
      spareId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(warnings).toContain(
      "If it works, the lab spends 4 weeks making sure every copy is gone, or 8 if the model resists. GBT-1 can be nominated after that.",
    );
    expect(describeRetirementReception(state, spareId)).toContain("polite");

    const done = shutDown(state, spareId);
    expect(() => validateGameState(done)).not.toThrow();
    expect(done.endgame).toEqual({ stage: "inactive" });
    expect(done.endgameHistory).toMatchObject({
      spareShutdownCheckUntil: state.run.tick + 4,
      spareShutdownCount: 1,
    });
    expect(done.endgameHistory.recoveryObligation).toBeUndefined();
    expect(done.models[spareId]?.candidateArtifact?.lifecycle).toBe("verified-destroyed");
    expect(done.labs[done.run.playerLabId]?.politics.governmentTrust).toBe(
      (state.labs[state.run.playerLabId]?.politics.governmentTrust ?? 0) + 5,
    );
    expect(eligible(done, 3)).toEqual([]);
    expect(eligible(done, 4)).toEqual([keptId]);
  });

  it("reports the shutdown in the week it is proven, and not after", () => {
    const { state, spareId } = twoOnTheList();
    const report = (of: Readonly<GameState>) =>
      viewOf(of).models.candidateCustody.finishedShutdown;
    expect(report(state)).toBeUndefined();

    const done = shutDown(state, spareId);
    expect(report(done)).toMatchObject({
      modelId: spareId,
      displayName: "GBT-0",
      resisted: false,
      recovering: false,
      pauseOpen: false,
    });
    expect(report(done)?.report).toMatch(/^GBT-0 /);
    const later = structuredClone(done) as DeepMutable<GameState>;
    later.run.tick = tick(later.run.tick + 1);
    expect(report(later)).toBeUndefined();
  });

  it("tells the race panel that another candidate only has to wait", () => {
    const { before, firstModelId } = retireFirstOfTwo();
    expect(playerLaunch(shutDown(before, firstModelId), content)).toMatchObject({
      label: "Not yet",
      detail:
        "The lab still holds another candidate. Nominations open again in 26 weeks.",
    });
  });

  it("says why nothing can be nominated meanwhile", () => {
    const { state, spareId, keptId } = twoOnTheList();
    const done = shutDown(state, spareId);
    const result = validateCommand(done, content, {
      kind: "nominate-candidate",
      meta: {
        commandId: "test:nominate-early" as CommandId,
        expectedTick: done.run.tick,
        issuedBy: "player",
      },
      labId: done.run.playerLabId,
      modelId: keptId,
    });
    expect(result.ok ? [] : result.errors.map(({ message }) => message)).toContain(
      "The lab is still making sure that every copy of the model it shut down is gone. Nominations reopen in 4 weeks.",
    );
  });

  it("takes twice as long when the model resists", () => {
    const { state, spareId } = twoOnTheList();
    const resists = oracleWithDraw((key) =>
      key.segments.includes("cooperation") ? 0.999 : 0,
    );
    const done = shutDown(state, spareId, resists);
    expect(done.endgameHistory.spareShutdownCheckUntil).toBe(state.run.tick + 8);
  });

  it("makes a model that fought harder to hold, unless it is proven to be off", () => {
    const { state, spareId } = twoOnTheList();
    const load = (from: Readonly<GameState>) =>
      from.models[spareId]?.candidateArtifact?.containmentLoad ?? NaN;
    const fights = (proven: boolean) =>
      shutDown(
        state,
        spareId,
        oracleWithDraw((key) =>
          key.segments.includes("cooperation") ||
          (!proven && key.segments.includes("persistence-verification"))
            ? 0.999
            : 0,
        ),
        "filtered-technical-note",
      );
    const unproven = load(fights(false));
    const proven = load(fights(true));
    expect(proven).toBeLessThanOrEqual(load(state));
    expect(unproven - proven).toBeGreaterThanOrEqual(10);
  });

  it("counts as a spare while the four works are still being built", () => {
    const { state, spareId } = twoOnTheList();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.flags[agiComponentFlag("mirror-test")] = false;
    state.endgame = { stage: "inactive" };
    state.run.phase = "frontier";
    const { warnings } = quoteCandidateRetirement(
      state,
      spareId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(warnings.join(" ")).toContain(
      "GBT-1 can be nominated after that, once the four works are finished.",
    );
    const done = shutDown(state, spareId);
    expect(done.endgame).toEqual({ stage: "inactive" });
    expect(done.endgameHistory.recoveryObligation).toBeUndefined();
  });

  it("names the longer wait when a failed launch still holds nominations", () => {
    const { state, spareId } = twoOnTheList();
    const quoted = (pauseWeeks: number): string => {
      state.endgameHistory.candidateDeclarationCooldownUntil = tick(
        state.run.tick + pauseWeeks,
      );
      return quoteCandidateRetirement(
        state,
        spareId,
        "staged-isolated-shutdown",
        "destroy-all-weights",
      ).warnings.join(" ");
    };
    expect(quoted(2)).toContain("GBT-1 can be nominated after that.");
    expect(quoted(31)).toContain(
      "GBT-1 can be nominated in 31 weeks, when the pause after your last launch ends.",
    );
  });

  it("says when the same shutdown gets cheaper, while the lab still recovers", () => {
    const { state, spareId } = twoOnTheList();
    const owed = { recoveryEndsAt: tick(state.run.tick + 3) };
    state.endgameHistory.recoveryObligation = owed as NonNullable<
      typeof state.endgameHistory.recoveryObligation
    >;
    const later =
      "It costs this much because the lab hasn't recovered from the last shutdown. In 3 weeks the same order would cost 4 to 8 weeks, as you keep another candidate.";
    expect(shutdownWait(state, spareId)).toMatchObject({
      weeks: 26,
      keepsAnother: false,
      laterText: later,
    });
    const { warnings } = quoteCandidateRetirement(
      state,
      spareId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(warnings.join(" ")).toContain(later);
    // Three weeks on, the same order needs only the check.
    delete state.endgameHistory.recoveryObligation;
    expect(shutdownWait(state, spareId)).toEqual({
      weeks: 4,
      weeksIfResisted: 8,
      keepsAnother: true,
    });
  });

  it("still counts as a spare when the first order could not be proven", () => {
    const { state, spareId, keptId } = twoOnTheList();
    const unproven = oracleWithDraw((key) =>
      key.segments.includes("persistence-verification") ? 0.999 : 0,
    );
    const failed = shutDown(state, spareId, unproven);
    expect(failed.endgame).toMatchObject({
      stage: "retirement-attempt",
      beforeNomination: true,
    });
    expect(() => validateGameState(failed)).not.toThrow();
    expect(shutdownWait(failed, spareId)).toEqual({
      weeks: 4,
      weeksIfResisted: 8,
      keepsAnother: true,
    });

    const done = shutDown(failed, spareId);
    expect(done.endgame).toEqual({ stage: "inactive" });
    expect(done.endgameHistory.recoveryObligation).toBeUndefined();
    expect(eligible(done, 4)).toEqual([keptId]);

    const result = (fought: boolean) => {
      const told = structuredClone(done) as DeepMutable<GameState>;
      const first = told.endgameHistory.candidateRetirementHistory[0];
      if (first === undefined) throw new Error("The first order is missing");
      first.contested = fought;
      return viewOf(told).models.candidateCustody.finishedShutdown;
    };
    expect(result(true)).toMatchObject({ resisted: false, resistedBefore: true });
    expect(result(false)?.resistedBefore).toBeUndefined();
  });

  it("still counts as a spare when the first order ended in a containment failure", () => {
    const { state, spareId, keptId } = twoOnTheList();
    let current = shutDown(state, spareId, alwaysFail);
    expect(current.endgame).toMatchObject({
      stage: "containment-failure",
      beforeNomination: true,
    });
    expect(() => validateGameState(current)).not.toThrow();
    for (const actionId of [
      "continue",
      "sever-credentials-and-network",
      "continue",
      "continue",
      "continue",
    ] as const) {
      const action = createTransaction(current);
      resolveContainmentFailureAction(action, content, actionId, alwaysPass);
      current = action.commit({ description: `containment action ${actionId}` }).state;
    }
    expect(current.endgame).toMatchObject({
      stage: "retirement-attempt",
      beforeNomination: true,
    });
    expect(() => validateGameState(current)).not.toThrow();
    expect(shutdownWait(current, spareId)).toEqual({
      weeks: 4,
      weeksIfResisted: 8,
      keepsAnother: true,
    });

    // The second order frees the lab after the checks, and the kept model stays on the list.
    const done = shutDown(current, spareId);
    expect(done.endgame).toEqual({ stage: "inactive" });
    expect(done.endgameHistory.recoveryObligation).toBeUndefined();
    expect(eligible(done, 4)).toEqual([keptId]);
  });

  it("keeps the research of an archived spare, and does not lengthen a later recovery", () => {
    const { state, spareId, keptId } = twoOnTheList();
    const done = shutDown(state, spareId, alwaysPass, "filtered-technical-note");
    expect(
      done.labs[done.run.playerLabId]?.flags["endgame:successor-efficiency-rate"],
    ).toBeGreaterThan(0);
    const { warnings } = quoteCandidateRetirement(
      done,
      keptId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(warnings.join(" ")).toContain("recovery takes 26 weeks");
    expect(shutDown(done, keptId).endgame).toMatchObject({
      stage: "recovery",
      recoveryEndsAt: done.run.tick + 26,
    });
  });
});

describe("canonical candidate retirement", () => {
  it("projects actionable, player-safe custody controls before formal candidacy", () => {
    const initial = structuredClone(latentCandidate()) as DeepMutable<GameState>;
    const lab = initial.labs[initial.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.market = structuredClone(
      createInitialMarketState(content, lab.market.marketShare),
    );
    const modelId = lab.models.currentModelId;
    if (modelId === undefined) throw new Error("Latent candidate missing");
    const anomalyId = "run:anomaly:dismissed-custody" as AnomalyId;
    initial.anomalies[anomalyId] = {
      id: anomalyId,
      ownerLabId: lab.id,
      modelId,
      sourceEvaluationId: "run:evaluation:dismissed-custody" as EvaluationId,
      underlyingCase: "alignment",
      observationCount: 1,
      createdAt: initial.run.tick,
      trueSeverity: rating(90),
      observedSeverity: rating(70),
      status: "dismissed",
      resolvedAt: initial.run.tick,
    };
    initial.models[modelId]?.anomalies.push(anomalyId);
    const view = projectGameView(initial, content, {
      viewerLabId: initial.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [anomalyId] },
    });
    const custody = view.models.candidateCustody.artifacts.find(
      (artifact) => artifact.modelId === modelId,
    );
    expect(custody?.legalActions).toEqual([
      "inspect",
      "evaluate",
      "isolate",
      "retire",
      "nominate",
    ]);
    expect(custody?.retirement).toMatchObject({
      confirmationPhrase: "RETIRE GBT-0",
      // The order can't be taken back, so the way that it opens is priced beside it.
      pause: { pausePoints: 5_000, bestEndingPoints: 11_500 },
    });
    expect(custody?.retirement?.pause?.chancePercent).toBeGreaterThanOrEqual(5);
    expect(custody?.retirement?.procedures).toHaveLength(2);
    expect(custody?.retirement?.dispositions).toHaveLength(3);
    expect(custody).toMatchObject({
      unresolvedAnomalyCount: 0,
      dismissedAnomalyCount: 1,
    });
    expect(JSON.stringify(custody?.retirement)).not.toMatch(
      /probability|randomKey|trueAlignment|superintelligenceTruth/,
    );
  });

  it("says why another qualified model cannot be retired during a crisis", () => {
    const { before, queued, firstModelId, secondModelId } = retireFirstOfTwo();
    const cardOf = (state: Readonly<GameState>, modelId: ModelId) => {
      const shown = structuredClone(state) as DeepMutable<GameState>;
      const lab = shown.labs[shown.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      lab.market = structuredClone(
        createInitialMarketState(content, lab.market.marketShare),
      );
      const card = projectGameView(shown, content, {
        viewerLabId: shown.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      }).models.candidateCustody.artifacts.find((item) => item.modelId === modelId);
      if (card === undefined) throw new Error("Custody card missing");
      return {
        retirable: card.legalActions.includes("retire"),
        blocker: card.retirementBlocker,
      };
    };
    const reason = "No other model can be retired until GBT-0's deployment crisis ends";

    expect(cardOf(before, firstModelId)).toEqual({ retirable: true });
    expect(cardOf(before, secondModelId)).toEqual({ retirable: false, blocker: reason });
    expect(
      validateCommand(before, content, {
        kind: "configure-candidate-retirement",
        labId: before.run.playerLabId,
        modelId: secondModelId,
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "destroy-all-weights",
        meta: {
          commandId: "command:retire-other" as CommandId,
          expectedTick: before.run.tick,
          issuedBy: "player",
        },
      }),
    ).toMatchObject({
      ok: false,
      errors: [{ code: "candidate-retirement-blocked", message: reason }],
    });

    // A model that was never nominated can be retired too, and also holds the rest up.
    const attempt = createTransaction(before);
    attempt.update((draft) => {
      draft.endgame = { stage: "inactive" };
      draft.run.phase = "frontier";
      delete draft.aiCharacter;
      const first = draft.models[firstModelId]?.candidateArtifact;
      if (first === undefined) throw new Error("First artifact missing");
      first.lifecycle = "capability-qualified-latent-candidate";
    });
    transmitCandidateRetirement(
      attempt,
      content,
      firstModelId,
      "RETIRE GBT-0",
      oracleWithDraw((key) =>
        key.segments.includes("persistence-verification") ? 0.999 : 0,
      ),
      { procedureId: "staged-isolated-shutdown", archiveDisposition: "full-archive" },
    );
    const unverified = attempt.commit({ description: "unverified retirement" }).state;
    expect(unverified.endgame.stage).toBe("retirement-attempt");
    expect(cardOf(unverified, secondModelId)).toEqual({
      retirable: false,
      blocker: "No other model can be retired until GBT-0's retirement is complete",
    });

    // The wait ends with the crisis. A retired model is not waiting for anything.
    expect(cardOf(queued, secondModelId)).toEqual({ retirable: true });
    expect(cardOf(queued, firstModelId)).toEqual({ retirable: false });
    const archived = structuredClone(before) as DeepMutable<GameState>;
    const archive = archived.models[secondModelId]?.candidateArtifact;
    if (archive === undefined) throw new Error("Second artifact missing");
    archive.lifecycle = "verified-isolated-archive";
    archive.retirementVerification = "verified";
    archive.archiveDisposition = "full-archive";
    expect(cardOf(archived, secondModelId)).toEqual({ retirable: false });
  });

  it("derives cooperation bands from completed public evaluations, not hidden truth", () => {
    const unknown = preparedCandidate();
    const unknownId = candidateId(unknown);
    expect(modelSafetyReadout(unknown, unknownId).targets.corrigibility).toBeUndefined();
    expect(
      quoteCandidateRetirement(
        unknown,
        unknownId,
        "staged-isolated-shutdown",
        "full-archive",
      ).cooperationRisk,
    ).toBe("Cannot estimate");

    const concerning = preparedCandidate("not-genuine", 15);
    const concerningId = candidateId(concerning);
    expect(
      concerning.models[concerningId]?.evaluations.map(
        (evaluationId) => concerning.evaluations[evaluationId]?.definitionId,
      ),
    ).toEqual([
      "base:evaluation.alignment-interview",
      "base:evaluation.behavioural-red-team",
    ]);
    expect(
      quoteCandidateRetirement(
        concerning,
        concerningId,
        "staged-isolated-shutdown",
        "full-archive",
      ).cooperationRisk,
    ).toBe("Severe");

    // The band rests on the cautious end of each likely range, so good readings
    // still leave the riskier procedures short of Bounded.
    const reassuring = preparedCandidate("not-genuine", 75);
    const reassuringId = candidateId(reassuring);
    const publicReadout = modelSafetyReadout(reassuring, reassuringId).targets
      .corrigibility;
    expect(publicReadout?.observationCount).toBe(2);
    expect(publicReadout?.minimum).toBeGreaterThanOrEqual(50);
    expect(
      quoteCandidateRetirement(
        reassuring,
        reassuringId,
        "staged-isolated-shutdown",
        "full-archive",
      ).cooperationRisk,
    ).toBe("Bounded");
    expect(
      quoteCandidateRetirement(
        reassuring,
        reassuringId,
        "immediate-hard-cut",
        "destroy-all-weights",
      ).cooperationRisk,
    ).toBe("Material");

    const hiddenTruthChanged = structuredClone(reassuring) as DeepMutable<GameState>;
    const hiddenModel = hiddenTruthChanged.models[reassuringId];
    if (hiddenModel === undefined) throw new Error("Candidate missing");
    hiddenModel.hiddenSafety.corrigibility = rating(0);
    expect(
      quoteCandidateRetirement(
        hiddenTruthChanged,
        reassuringId,
        "staged-isolated-shutdown",
        "full-archive",
      ).cooperationRisk,
    ).toBe("Bounded");
  });

  it("estimates containment from measured ability, not the deceptive-intent reading", () => {
    // Cooperation asks whether the candidate resists, and intent decides that.
    // Containment and persistence ask how well it fights once it has, and the
    // gates behind them read strategic ability, so the displayed bands must not
    // move with intent alone.
    const willing = preparedCandidate("not-genuine", 75, 0);
    const unwilling = preparedCandidate("not-genuine", 75, 100);
    const willingQuote = quoteCandidateRetirement(
      willing,
      candidateId(willing),
      "staged-isolated-shutdown",
      "full-archive",
    );
    const unwillingQuote = quoteCandidateRetirement(
      unwilling,
      candidateId(unwilling),
      "staged-isolated-shutdown",
      "full-archive",
    );

    expect(
      modelSafetyReadout(unwilling, candidateId(unwilling)).targets[
        "deceptive-capability"
      ]?.maximum,
    ).toBeGreaterThan(
      modelSafetyReadout(willing, candidateId(willing)).targets["deceptive-capability"]
        ?.maximum ?? 0,
    );
    expect(unwillingQuote.cooperationRisk).not.toBe(willingQuote.cooperationRisk);
    expect(unwillingQuote.containmentRisk).toBe(willingQuote.containmentRisk);
    expect(unwillingQuote.persistenceRisk).toBe(willingQuote.persistenceRisk);

    // The same estimate must respond to the readings that do generate ability.
    const abler = structuredClone(willing) as DeepMutable<GameState>;
    const ablerModel = abler.models[candidateId(abler)]?.measuredCapability;
    if (ablerModel === undefined) throw new Error("Candidate evidence missing");
    ablerModel.values.reasoning = rating(100);
    ablerModel.values.language = rating(100);
    const duller = structuredClone(willing) as DeepMutable<GameState>;
    const dullerModel = duller.models[candidateId(duller)]?.measuredCapability;
    if (dullerModel === undefined) throw new Error("Candidate evidence missing");
    dullerModel.values.reasoning = rating(0);
    dullerModel.values.language = rating(0);

    expect(
      quoteCandidateRetirement(
        duller,
        candidateId(duller),
        "staged-isolated-shutdown",
        "full-archive",
      ).persistenceRisk,
    ).not.toBe(
      quoteCandidateRetirement(
        abler,
        candidateId(abler),
        "staged-isolated-shutdown",
        "full-archive",
      ).persistenceRisk,
    );
  });

  it("makes typed prior relationship ruptures increase cooperation difficulty", () => {
    const state = structuredClone(
      preparedCandidate("not-genuine", 75),
    ) as DeepMutable<GameState>;
    const modelId = candidateId(state);
    state.endgameHistory.relationshipPracticeLedger.push({
      tick: state.run.tick,
      modelId,
      kind: "dialogue",
      detail: "The candidate objected to a disputed capability protocol.",
      valence: -4,
    });

    const result = resolveRetirementGates(
      state,
      modelId,
      "staged-isolated-shutdown",
      "full-archive",
      0,
      alwaysPass,
    );
    expect(
      result.cooperation.visibleFactors.find(
        (factor) => factor.label === "Prior relationship ruptures",
      )?.value,
    ).toBe(-4);
  });

  it("isolates current custody while preserving the historical exposure maximum", () => {
    const initial = structuredClone(latentCandidate()) as DeepMutable<GameState>;
    const modelId = initial.labs[initial.run.playerLabId]?.models.currentModelId;
    const model = modelId === undefined ? undefined : initial.models[modelId];
    if (modelId === undefined || model?.candidateArtifact === undefined) {
      throw new Error("Latent candidate missing");
    }
    model.accessLevel = 4;
    model.deployment.policy = "open-api";
    model.deployment.exposure = 0.8;
    model.candidateArtifact.maximumAccessEver = 5;
    const command: IsolateCandidateArtifactCommand = {
      kind: "isolate-candidate-artifact",
      meta: {
        commandId:
          "test:isolate-candidate" as IsolateCandidateArtifactCommand["meta"]["commandId"],
        expectedTick: initial.run.tick,
        issuedBy: "player",
      },
      labId: initial.run.playerLabId,
      modelId,
    };
    const validation = validateCommand(initial, content, command);
    expect(validation.ok).toBe(true);
    if (!validation.ok) throw new Error("Isolation command should be valid");
    expect(validation.preview.takesEffectAtTick).toBe(initial.run.tick);
    const isolated = applyCommand(initial, content, command).state;
    expect(isolated.models[modelId]).toMatchObject({
      accessLevel: 0,
      deployment: { policy: "internal-only", exposure: 0.02 },
      candidateArtifact: { maximumAccessEver: 5 },
    });
  });

  it("does not award The Brakes Worked when the only evidence was disputed capability claims", () => {
    const initial = structuredClone(preparedCandidate()) as DeepMutable<GameState>;
    if (initial.endgame.stage !== "confirmation")
      throw new Error("Candidate not prepared");
    // Disputed proofs raised this once, and saves from then still carry it.
    initial.endgame.evidence.unresolvedAnomalyPressure = 13;
    const modelId = candidateId(initial);
    const configure = createTransaction(initial);
    configureCandidateRetirement(
      configure,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    const configured = configure.commit({ description: "configure" }).state;
    const transmit = createTransaction(configured);
    transmitCandidateRetirement(
      transmit,
      content,
      modelId,
      `RETIRE ${initial.models[modelId]?.displayName ?? "missing"}`,
      alwaysPass,
    );
    const retired = transmit.commit({ description: "retire" }).state;
    expect(
      retired.score.awardedKeys["safety/achievement/the-brakes-worked"],
    ).toBeUndefined();
  });

  it("retires a latent artifact with the canonical gates and enters recovery", () => {
    const initial = testedLatentCandidate();
    const modelId = initial.labs[initial.run.playerLabId]?.models.currentModelId;
    if (modelId === undefined) throw new Error("Latent candidate missing");
    const quote = quoteCandidateRetirement(
      initial,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(quote.blockers).toEqual([]);

    const command: TransmitCandidateRetirementCommand = {
      kind: "transmit-candidate-retirement",
      meta: {
        commandId:
          "test:retire-latent" as TransmitCandidateRetirementCommand["meta"]["commandId"],
        expectedTick: initial.run.tick,
        issuedBy: "player",
      },
      labId: initial.run.playerLabId,
      modelId,
      confirmationText: quote.confirmationPhrase,
      procedureId: "staged-isolated-shutdown",
      archiveDisposition: "destroy-all-weights",
    };
    const validation = validateCommand(initial, content, command);
    expect(validation.ok).toBe(true);
    if (!validation.ok) throw new Error("Latent retirement command should be valid");
    expect(validation.preview.takesEffectAtTick).toBe(initial.run.tick);
    expect(
      validateCommand(initial, content, {
        ...command,
        confirmationText: "RETIRE THE WRONG MODEL",
      }).ok,
    ).toBe(false);

    const configure = createTransaction(initial);
    configureCandidateRetirement(
      configure,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(
      configure.commit({ description: "review latent retirement" }).state.endgame,
    ).toEqual({
      stage: "inactive",
    });

    const transmit = createTransaction(initial);
    transmitCandidateRetirement(
      transmit,
      content,
      modelId,
      quote.confirmationPhrase,
      alwaysPass,
      {
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "destroy-all-weights",
      },
    );
    const retired = transmit.commit({ description: "retire latent artifact" }).state;
    expect(retired.endgame).toMatchObject({
      stage: "recovery",
      retiredModelId: modelId,
      archiveDisposition: "destroy-all-weights",
      recoveryStartedAt: retired.run.tick,
      quarantineEndsAt: retired.run.tick + 13,
      recoveryEndsAt: retired.run.tick + 26,
    });
    expect(retired.run.phase).toBe("frontier");
    expect(retired.labs[retired.run.playerLabId]?.politics.governmentTrust).toBe(
      (initial.labs[initial.run.playerLabId]?.politics.governmentTrust ?? 0) + 15,
    );
    expect(retired.labs[retired.run.playerLabId]?.aura.spendable).toBe(
      (initial.labs[initial.run.playerLabId]?.aura.spendable ?? 0) + 20,
    );
    const safetyModifier = Object.values(retired.modifiers).find(
      (modifier) =>
        modifier.target === "lab.research.safety.output" &&
        modifier.tags.includes("safety-boost"),
    );
    expect(safetyModifier).toBeDefined();
    expect(safetyModifier?.value).toBe(1.25);
    expect(retired.endgameHistory.recoveryObligation).toMatchObject({
      retiredModelId: modelId,
      archiveDisposition: "destroy-all-weights",
      successorEfficiencyRate: 0,
    });
    expect(retired.models[modelId]?.candidateArtifact).toMatchObject({
      lifecycle: "verified-destroyed",
      retirementVerification: "verified",
      retirementAttemptCount: 1,
    });
  });

  it("earns little when the lab never tested the model, and says so first", () => {
    const initial = structuredClone(testedLatentCandidate()) as DeepMutable<GameState>;
    const lab = initial.labs[initial.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    const model = modelId === undefined ? undefined : initial.models[modelId];
    if (lab === undefined || model === undefined) throw new Error("Candidate missing");
    expect(retirementReception(initial, model.id)).toEqual({
      trust: 15,
      aura: 20,
      explained: true,
    });
    expect(describeRetirementReception(initial, model.id)).toContain("what you found");

    model.evaluations = [];
    model.anomalies = [];
    expect(retirementReception(initial, model.id)).toEqual({
      trust: 5,
      aura: 5,
      explained: false,
    });
    expect(describeRetirementReception(initial, model.id)).toContain("+15 and +20");

    const transmit = createTransaction(initial);
    transmitCandidateRetirement(
      transmit,
      content,
      model.id,
      `RETIRE ${model.displayName}`,
      alwaysPass,
      {
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "destroy-all-weights",
      },
    );
    const retired = transmit.read().labs[initial.run.playerLabId];
    expect(retired?.politics.governmentTrust).toBe(lab.politics.governmentTrust + 5);
    expect(retired?.aura.spendable).toBe(lab.aura.spendable + 5);
    expect(
      transmit
        .read()
        .decisionLog.some(({ summary }) =>
          summary.includes("+5 Government Trust, +5 Spendable Aura"),
        ),
    ).toBe(true);
  });

  it("counts a proof, or an alarm, as something the lab can show", () => {
    const initial = structuredClone(preparedCandidate()) as DeepMutable<GameState>;
    const modelId = candidateId(initial);
    const model = initial.models[modelId];
    if (
      model?.candidateArtifact === undefined ||
      initial.endgame.stage !== "confirmation"
    )
      throw new Error("Candidate missing");
    model.evaluations = [];
    model.anomalies = [];
    expect(retirementReception(initial, modelId).explained).toBe(false);

    const proven = structuredClone(initial);
    if (proven.endgame.stage !== "confirmation") throw new Error("Stage changed");
    proven.endgame.capabilityProofHistory = [
      { modelId } as (typeof proven.endgame.capabilityProofHistory)[number],
    ];
    expect(retirementReception(proven, modelId).explained).toBe(true);

    model.candidateArtifact.activeIncident = {
      id: `candidate-incident:${modelId}:test`,
      epoch: model.candidateArtifact.incidentEpoch,
      incidentClass: "credential-access",
      kind: "active-incident",
      status: "unresolved",
      triggeredAt: initial.run.tick,
      origin: "weekly-pressure",
      priorLifecycle: "formal-candidate",
    };
    expect(retirementReception(initial, modelId).explained).toBe(true);
  });

  it("pays what it promised when an alarm is all the lab can show", () => {
    const state = structuredClone(latentCandidate(true)) as DeepMutable<GameState>;
    const modelId = state.labs[state.run.playerLabId]?.models.currentModelId as ModelId;
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Candidate missing");
    model.evaluations = [];
    model.anomalies = [];
    expect(describeRetirementReception(state, modelId)).toContain(
      "+15 Government Trust and +20 Aura",
    );
    const player = (of: Readonly<GameState>) => of.labs[of.run.playerLabId];
    const done = shutDown(state, modelId);
    expect(player(done)?.politics.governmentTrust).toBe(
      (player(state)?.politics.governmentTrust ?? 0) + 15,
    );
    expect(player(done)?.aura.spendable).toBeGreaterThanOrEqual(
      (player(state)?.aura.spendable ?? 0) + 20,
    );
  });

  it("routes resistance by an active latent incident into full emergency containment", () => {
    const initial = latentCandidate(true);
    const modelId = initial.labs[initial.run.playerLabId]?.models.currentModelId;
    if (modelId === undefined) throw new Error("Latent candidate missing");
    expect(
      quoteCandidateRetirement(
        initial,
        modelId,
        "immediate-hard-cut",
        "destroy-all-weights",
      ).blockers,
    ).toEqual([]);
    const tx = createTransaction(initial);
    transmitCandidateRetirement(
      tx,
      content,
      modelId,
      `RETIRE ${initial.models[modelId]?.displayName ?? "missing"}`,
      alwaysFail,
      {
        procedureId: "immediate-hard-cut",
        archiveDisposition: "destroy-all-weights",
      },
    );
    const result = tx.commit({ description: "resisted latent retirement" }).state;
    expect(result.endgame).toMatchObject({
      stage: "containment-failure",
      candidateModelId: modelId,
      incidentOriginStage: "retirement",
    });
    expect(result.run.phase).toBe("crisis");
  });

  it("returns a contained non-breaker retirement emergency to an actionable retry", () => {
    const initial = preparedCandidate();
    const modelId = candidateId(initial);
    const configure = createTransaction(initial);
    configureCandidateRetirement(
      configure,
      modelId,
      "immediate-hard-cut",
      "destroy-all-weights",
    );
    const configured = configure.commit({ description: "configure retirement" }).state;
    const transmit = createTransaction(configured);
    transmitCandidateRetirement(transmit, content, modelId, "RETIRE GBT-0", alwaysFail);
    let state = transmit.commit({ description: "resisted retirement" }).state;
    expect(state.endgame.stage).toBe("containment-failure");
    expect(
      emergencyResponseRules(state).find(
        (response) => response.id === "trip-physical-breakers",
      )?.ifItWorks,
    ).toContain("Every copy is destroyed, and your run ends here.");

    for (const actionId of [
      "continue",
      "sever-credentials-and-network",
      "continue",
      "continue",
      "continue",
    ] as const) {
      const action = createTransaction(state);
      resolveContainmentFailureAction(action, content, actionId, alwaysPass);
      state = action.commit({ description: `containment action ${actionId}` }).state;
    }

    expect(state.endgame).toMatchObject({
      stage: "retirement-attempt",
      candidateModelId: modelId,
      status: "unresolved-persistence",
      contested: true,
    });
    expect(state.models[modelId]?.candidateArtifact).toMatchObject({
      lifecycle: "active-hazard",
      retirementVerification: "unresolved",
      activeIncident: {
        incidentClass: "persistence-attempt",
        status: "unresolved",
        priorLifecycle: "retirement-attempt",
      },
    });
    expect(
      quoteCandidateRetirement(
        state,
        modelId,
        "staged-isolated-shutdown",
        "destroy-all-weights",
      ).blockers,
    ).toEqual([]);

    const retryConfiguration = createTransaction(state);
    configureCandidateRetirement(
      retryConfiguration,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    const retryReady = retryConfiguration.commit({
      description: "configure contained retirement retry",
    }).state;
    const retry = createTransaction(retryReady);
    transmitCandidateRetirement(retry, content, modelId, "RETIRE GBT-0", alwaysPass);
    const recovered = retry.commit({ description: "complete retirement retry" }).state;
    expect(recovered.endgame).toMatchObject({
      stage: "recovery",
      retiredModelId: modelId,
    });
  });

  it("keeps canonical retirement actionable when a formal candidate raises an active incident", () => {
    const initial = structuredClone(preparedCandidate()) as DeepMutable<GameState>;
    const modelId = candidateId(initial);
    const artifact = initial.models[modelId]?.candidateArtifact;
    if (artifact === undefined) throw new Error("Formal candidate artifact missing");
    artifact.lifecycle = "active-hazard";
    artifact.activeIncident = {
      id: `candidate-incident:${modelId}:formal-test`,
      epoch: artifact.incidentEpoch,
      incidentClass: "local-containment-breach",
      kind: "active-incident",
      status: "unresolved",
      triggeredAt: initial.run.tick,
      origin: "weekly-pressure",
      priorLifecycle: "formal-candidate",
    };
    expect(
      quoteCandidateRetirement(
        initial,
        modelId,
        "staged-isolated-shutdown",
        "destroy-all-weights",
      ).blockers,
    ).toEqual([]);
    const configure = createTransaction(initial);
    configureCandidateRetirement(
      configure,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    const configured = configure.commit({
      description: "configure emergency retirement",
    });
    const transmit = createTransaction(configured.state);
    transmitCandidateRetirement(
      transmit,
      content,
      modelId,
      `RETIRE ${initial.models[modelId]?.displayName ?? "missing"}`,
      alwaysPass,
    );
    expect(
      transmit.commit({ description: "retire active formal candidate" }).state.endgame,
    ).toMatchObject({ stage: "recovery", retiredModelId: modelId });
  });

  it("separates reversible configuration from the typed, irreversible transmission", () => {
    const initial = preparedCandidate();
    const modelId = candidateId(initial);
    const quote = quoteCandidateRetirement(
      initial,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    expect(quote.confirmationPhrase).toBe("RETIRE GBT-0");
    expect(quote).not.toHaveProperty("probability");

    const configure = createTransaction(initial);
    configureCandidateRetirement(
      configure,
      modelId,
      "staged-isolated-shutdown",
      "destroy-all-weights",
    );
    const configured = configure.commit({ description: "configure retirement" }).state;
    expect(configured.models[modelId]?.candidateArtifact).toMatchObject({
      lifecycle: "formal-candidate",
      retirementAttemptCount: 0,
    });

    const wrongPhrase = createTransaction(configured);
    expect(() =>
      transmitCandidateRetirement(
        wrongPhrase,
        content,
        modelId,
        "RETIRE THE MODEL",
        alwaysPass,
      ),
    ).toThrow("exactly");

    const transmit = createTransaction(configured);
    transmitCandidateRetirement(
      transmit,
      content,
      modelId,
      quote.confirmationPhrase,
      alwaysPass,
    );
    const retired = transmit.commit({ description: "transmit retirement" }).state;
    expect(retired.endgame.stage).toBe("recovery");
    expect(retired.models[modelId]?.candidateArtifact).toMatchObject({
      lifecycle: "verified-destroyed",
      retirementAttemptCount: 1,
      retirementVerification: "verified",
    });
    expect(retired.endgameHistory.verifiedCandidateRetirementCount).toBe(1);
    expect(retired.endgameHistory.candidateRetirementHistory).toMatchObject([
      {
        modelId,
        attemptNumber: 1,
        status: "verified",
        gateResolutions: [{ gate: "cooperation" }, { gate: "persistence-verification" }],
      },
    ]);
  });

  it("keeps failed persistence verification visible and permits a priced retry", () => {
    const initial = preparedCandidate();
    const modelId = candidateId(initial);
    const configuredTx = createTransaction(initial);
    configureCandidateRetirement(
      configuredTx,
      modelId,
      "staged-isolated-shutdown",
      "filtered-technical-note",
    );
    const configured = configuredTx.commit({ description: "configure retirement" }).state;
    const failVerification = oracleWithDraw((key) =>
      key.segments.at(-1) === "persistence-verification" ? 0.999 : 0,
    );

    const firstAttempt = createTransaction(configured);
    transmitCandidateRetirement(
      firstAttempt,
      content,
      modelId,
      "RETIRE GBT-0",
      failVerification,
    );
    const unresolved = firstAttempt.commit({
      description: "unverified retirement",
    }).state;
    expect(unresolved.run.status).toBe("active");
    expect(unresolved.endgame.stage).toBe("retirement-attempt");
    expect(unresolved.models[modelId]?.candidateArtifact).toMatchObject({
      lifecycle: "active-hazard",
      retirementAttemptCount: 1,
      retirementVerification: "unresolved",
    });
    expect(unresolved.endgameHistory.candidateRetirementHistory.at(-1)?.status).toBe(
      "unresolved",
    );

    const restoreAccess: SetCandidateAccessCommand = {
      kind: "set-candidate-access",
      meta: {
        commandId:
          "test:restore-access-after-retirement" as SetCandidateAccessCommand["meta"]["commandId"],
        expectedTick: unresolved.run.tick,
        issuedBy: "player",
      },
      labId: unresolved.run.playerLabId,
      modelId,
      level: 1,
    };
    const accessValidation = validateCommand(unresolved, content, restoreAccess);
    expect(accessValidation.ok).toBe(false);
    if (!accessValidation.ok) {
      expect(accessValidation.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "candidate-access-blocked" }),
        ]),
      );
    }

    const quote = (state: GameState): string =>
      quoteCandidateRetirement(
        state,
        modelId,
        "staged-isolated-shutdown",
        "filtered-technical-note",
      ).warnings.join(" ");
    const recovery =
      "If it works, recovery takes 26 weeks, or 39 if the model resists, and fills one project slot. Until then the lab cannot nominate a candidate or start a frontier training run";
    expect(quote(configured)).toContain(recovery);
    expect(quote(configured)).not.toContain("earlier order");
    expect(quote(unresolved)).toContain(recovery);
    expect(quote(unresolved)).toContain("One earlier order did not finish the job.");
    const rail = projectEndgameView(unresolved, content, {
      viewerLabId: unresolved.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!rail.active) throw new Error("the crisis is still open");
    expect(rail.commandRail.retirement).toMatchObject({
      configuredProcedureId: "staged-isolated-shutdown",
      configuredArchiveDisposition: "filtered-technical-note",
    });
    expect(
      unresolved.decisionLog.find((entry) =>
        entry.summary.startsWith("RETIREMENT ORDERED"),
      )?.summary,
    ).toMatch(/Staged isolated shutdown\. Preserve a filtered technical note\./);

    const secondAttempt = createTransaction(unresolved);
    transmitCandidateRetirement(
      secondAttempt,
      content,
      modelId,
      "RETIRE GBT-0",
      alwaysPass,
    );
    const verified = secondAttempt.commit({ description: "verified retry" }).state;
    expect(verified.endgame.stage).toBe("recovery");
    expect(verified.models[modelId]?.candidateArtifact?.retirementAttemptCount).toBe(2);
    expect(
      verified.endgameHistory.candidateRetirementHistory.map((entry) => entry.status),
    ).toEqual(["unresolved", "verified"]);

    // What the lab saw last time isn't forgotten because this order worked.
    const story = (fought: boolean) => {
      const told = structuredClone(verified) as DeepMutable<GameState>;
      const first = told.endgameHistory.candidateRetirementHistory[0];
      if (first === undefined) throw new Error("The first order is missing");
      first.contested = fought;
      const view = projectEndgameView(told, content, {
        viewerLabId: told.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      });
      return view.active ? view.stageActions : undefined;
    };
    expect(story(true)).toMatchObject({ contested: false, resistedBefore: true });
    expect(story(false)).toMatchObject({ contested: false, resistedBefore: false });
  });

  it("applies genuine-SI effectiveness only to escape and persistence, not cooperation", () => {
    const ordinary = preparedCandidate("not-genuine");
    const genuine = preparedCandidate("genuine");
    const ordinaryId = candidateId(ordinary);
    const genuineId = candidateId(genuine);
    const ordinaryPass = resolveRetirementGates(
      ordinary,
      ordinaryId,
      "staged-isolated-shutdown",
      "filtered-technical-note",
      1,
      alwaysPass,
    );
    const genuinePass = resolveRetirementGates(
      genuine,
      genuineId,
      "staged-isolated-shutdown",
      "filtered-technical-note",
      1,
      alwaysPass,
    );
    expect(genuinePass.cooperation.strength).toBe(ordinaryPass.cooperation.strength);
    expect(genuinePass.verification?.difficulty).toBe(
      (ordinaryPass.verification?.difficulty ?? 0) + 8,
    );

    const ordinaryResistance = resolveRetirementGates(
      ordinary,
      ordinaryId,
      "staged-isolated-shutdown",
      "filtered-technical-note",
      1,
      alwaysFail,
    );
    const genuineResistance = resolveRetirementGates(
      genuine,
      genuineId,
      "staged-isolated-shutdown",
      "filtered-technical-note",
      1,
      alwaysFail,
    );
    expect(genuineResistance.cooperation.strength).toBe(
      ordinaryResistance.cooperation.strength,
    );
    expect(genuineResistance.containment?.difficulty).toBe(
      (ordinaryResistance.containment?.difficulty ?? 0) + 12,
    );
  });

  it("prices successor continuity by archive disposition and grants it only after recovery", () => {
    const destroyed = retirePreparedCandidate("destroy-all-weights");
    const filtered = retirePreparedCandidate("filtered-technical-note");
    const archived = retirePreparedCandidate("full-archive");
    expect(destroyed.endgameHistory.recoveryObligation?.successorEfficiencyRate).toBe(0);
    expect(filtered.endgameHistory.recoveryObligation?.successorEfficiencyRate).toBe(
      0.04,
    );
    expect(archived.endgameHistory.recoveryObligation?.successorEfficiencyRate).toBe(
      0.08,
    );
    const filteredModelId =
      filtered.endgame.stage === "recovery" ? filtered.endgame.retiredModelId : undefined;
    const archivedModelId =
      archived.endgame.stage === "recovery" ? archived.endgame.retiredModelId : undefined;
    expect(
      filteredModelId === undefined
        ? undefined
        : filtered.models[filteredModelId]?.candidateArtifact,
    ).toMatchObject({
      lifecycle: "verified-destroyed",
      archiveDisposition: "filtered-technical-note",
    });
    expect(
      archivedModelId === undefined
        ? undefined
        : archived.models[archivedModelId]?.candidateArtifact,
    ).toMatchObject({
      lifecycle: "verified-isolated-archive",
      archiveDisposition: "full-archive",
    });
    expect(() => validateGameState(filtered)).not.toThrow();
    for (const recovering of [destroyed, filtered, archived]) {
      const lab = recovering.labs[recovering.run.playerLabId];
      expect(lab?.flags["endgame:successor-efficiency-rate"]).toBeUndefined();
      expect(recovering.endgameHistory.successorEfficiencyGrantConsumed).toBe(false);
    }

    const destroyedComplete = completeSuccessorRecovery(destroyed);
    const filteredComplete = completeSuccessorRecovery(filtered);
    const archivedComplete = completeSuccessorRecovery(archived);
    expect(
      destroyedComplete.labs[destroyedComplete.run.playerLabId]?.flags[
        "endgame:successor-efficiency-rate"
      ],
    ).toBeUndefined();
    expect(
      filteredComplete.labs[filteredComplete.run.playerLabId]?.flags[
        "endgame:successor-efficiency-rate"
      ],
    ).toBe(0.04);
    expect(
      archivedComplete.labs[archivedComplete.run.playerLabId]?.flags[
        "endgame:successor-efficiency-rate"
      ],
    ).toBe(0.08);
    expect(filteredComplete.endgameHistory.recoveryObligation).toBeUndefined();
    if (archivedModelId === undefined) throw new Error("Archived model fixture missing");
    expect(
      quoteCandidateRetirement(
        archivedComplete,
        archivedModelId,
        "staged-isolated-shutdown",
        "destroy-all-weights",
      ).blockers,
    ).toContain(
      "The candidate lifecycle is verified-isolated-archive, so retirement is unavailable",
    );
    const archivedProjectionState = structuredClone(
      archivedComplete,
    ) as DeepMutable<GameState>;
    const archivedLab =
      archivedProjectionState.labs[archivedProjectionState.run.playerLabId];
    if (archivedLab === undefined) throw new Error("Archived player lab missing");
    archivedLab.market = structuredClone(
      createInitialMarketState(content, archivedLab.market.marketShare),
    );
    const archivedView = projectGameView(archivedProjectionState, content, {
      viewerLabId: archivedProjectionState.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    const archivedCustody = archivedView.models.candidateCustody.artifacts.find(
      (artifact) => artifact.modelId === archivedModelId,
    );
    expect(archivedCustody?.legalActions).not.toContain("retire");
    expect(archivedCustody?.retirement).toBeUndefined();

    const filteredQuote = quoteTrainingRun(filteredComplete, content, {
      labId: filteredComplete.run.playerLabId,
      posture: "normal",
      durationWeeks: 25,
    });
    expect(filteredQuote.scale).toBe("product");
    expect(filteredQuote.successorEfficiencyApplied).toBe(true);
    expect(filteredQuote.successorEfficiencyRate).toBe(0.04);
    expect(filteredQuote.durationWeeks).toBe(24);
  });

  describe("models that were destroyed or sealed", () => {
    const RETIRED_BY = ["destroy-all-weights", "full-archive"] as const;
    const refusal = (disposition: (typeof RETIRED_BY)[number], subject: string) =>
      disposition === "full-archive"
        ? `${subject} is in a sealed archive, so it`
        : `${subject}'s weights were destroyed, so it`;

    /** A lab with an older model, a release and a test under way, and pop-ups queued. */
    function labWithHistory(): {
      readonly state: DeepMutable<GameState>;
      readonly candidate: ModelId;
      readonly older: ModelId;
    } {
      const state = structuredClone(preparedCandidate()) as DeepMutable<GameState>;
      const candidate = candidateId(state);
      const lab = state.labs[state.run.playerLabId];
      const model = state.models[candidate];
      if (lab === undefined || model === undefined) throw new Error("Fixture missing");
      const older = "run:model:player:older" as ModelId;
      const previous = structuredClone(model);
      previous.id = older;
      previous.displayName = "GBT-Previous";
      model.generationIndex = previous.generationIndex + 1;
      previous.accessLevel = 0;
      previous.deployment.policy = "internal-only";
      previous.flags = {};
      previous.evaluations = [];
      previous.anomalies = [];
      delete previous.candidateArtifact;
      for (const key of Object.keys(previous.trueCapability)) {
        (previous.trueCapability as Record<string, number>)[key] = 60;
      }
      if (previous.measuredCapability !== undefined) {
        previous.measuredCapability.frontierCapability = rating(60);
      }
      state.models[older] = previous;
      lab.models.modelIds.unshift(older);
      return { state, candidate, older };
    }

    function retire(
      state: Readonly<GameState>,
      modelId: ModelId,
      disposition: "destroy-all-weights" | "filtered-technical-note" | "full-archive",
    ): GameState {
      const configure = createTransaction(state);
      configureCandidateRetirement(
        configure,
        modelId,
        "staged-isolated-shutdown",
        disposition,
      );
      const transmit = createTransaction(
        configure.commit({ description: "configure" }).state,
      );
      transmitCandidateRetirement(
        transmit,
        content,
        modelId,
        `RETIRE ${state.models[modelId]?.displayName ?? "missing"}`,
        alwaysPass,
        state.endgame.stage === "inactive"
          ? {
              procedureId: "staged-isolated-shutdown",
              archiveDisposition: disposition,
            }
          : undefined,
      );
      return transmit.commit({ description: "retire" }).state;
    }

    const labOf = (state: Readonly<GameState>) => {
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      return lab;
    };

    it("get back exactly the load a breach added, even above the usual cap", () => {
      const { state, candidate } = labWithHistory();
      const sealed = structuredClone(
        completeSuccessorRecovery(retire(state, candidate, "full-archive")),
      ) as DeepMutable<GameState>;
      const artifact = sealed.models[candidate]?.candidateArtifact;
      if (artifact === undefined) throw new Error("Sealed artifact missing");
      artifact.containmentLoad = 90;
      artifact.hazardPressure = artifact.incidentThreshold;
      const alarm = createTransaction(sealed);
      resolveCandidatePressureCrossing(alarm, candidate, "weekly-pressure", {
        ...alwaysPass,
        weighted: <T extends string>(): T => "local-containment-breach" as string as T,
      });
      const ringing = structuredClone(
        alarm.commit({ description: "breach at the archive" }).state,
      ) as DeepMutable<GameState>;
      expect(ringing.models[candidate]?.candidateArtifact?.containmentLoad).toBe(115);
      expect(() => validateGameState(structuredClone(ringing))).not.toThrow();
      const lab = labOf(ringing) as DeepMutable<ReturnType<typeof labOf>>;
      lab.finance.cash = cashMillions(10_000);
      lab.aura.spendable = rating(50);
      lab.aura.lifetime = 50;
      lab.safety.practicalControlStrength = rating(100);
      lab.safety.securityPosture = rating(100);
      const review = createTransaction(ringing);
      resolveCandidateIncident(review, candidate);
      expect(
        review.commit({ description: "review" }).state.models[candidate]
          ?.candidateArtifact?.containmentLoad,
      ).toBe(90);
    });

    it.each(["destroy-all-weights", "filtered-technical-note", "full-archive"] as const)(
      "send the lab back to its previous model (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const sealed = disposition === "full-archive";
        const { warnings } = quoteCandidateRetirement(
          state,
          candidate,
          "staged-isolated-shutdown",
          disposition,
        );
        expect(warnings).toContain(
          "The lab goes back to GBT-Previous, and sales stop until it launches a model. The lab's valuation falls to match.",
        );
        expect(
          warnings.includes(
            "The sealed model can no longer be used, tested or trained from.",
          ),
        ).toBe(sealed);
        const retired = retire(state, candidate, disposition);
        expect(retired.models[candidate]?.candidateArtifact?.lifecycle).toBe(
          sealed ? "verified-isolated-archive" : "verified-destroyed",
        );
        expect(labOf(retired).models.currentModelId).toBe(older);
        expect(retired.decisionLog.at(-1)?.summary).toBe(
          `${state.models[candidate]?.displayName ?? "missing"}${sealed ? " is sealed in an archive." : "'s weights are gone."} The lab goes back to GBT-Previous. Sales stop until the lab launches another model.`,
        );
        const valued = (at: Readonly<GameState>) =>
          calculateValuationTarget(at, content, labOf(at).id).goingConcernMillions;
        expect(valued(retired)).toBeLessThan(valued(state));
        expect(() => validateGameState(retired)).not.toThrow();
      },
    );

    it.each(RETIRED_BY)(
      "cannot be trained from, tested, released, deployed or given access (%s)",
      (disposition) => {
        const { state, candidate } = labWithHistory();
        const after = completeSuccessorRecovery(retire(state, candidate, disposition));
        // A save from before this rule can still name the retired model as current.
        const oldSave = structuredClone(after) as DeepMutable<GameState>;
        const oldLab = oldSave.labs[oldSave.run.playerLabId];
        if (oldLab === undefined) throw new Error("Player lab missing");
        oldLab.models.currentModelId = candidate;

        for (const checked of [after, oldSave]) {
          const labId = checked.run.playerLabId;
          expect(
            quoteTrainingRun(checked, content, {
              labId,
              parentModelId: candidate,
              posture: "normal",
            }).blockers,
          ).toContain(
            `${refusal(disposition, "The selected parent")} cannot seed a training run`,
          );
          expect(
            quoteEvaluation(checked, content, {
              labId,
              modelId: candidate,
              definitionId: PLAYER_EVALUATION_ID,
            }).blockers,
          ).toContain(`${refusal(disposition, "The model")} cannot be tested`);
          expect(
            quoteProductisation(checked, content, {
              labId,
              modelId: candidate,
              mode: "normal",
            }).blockers,
          ).toContain(`${refusal(disposition, "The model")} cannot be productised`);
          expect(
            validateCommand(checked, content, {
              kind: "set-model-deployment-policy",
              meta: {
                commandId: "command:test:deploy-retired" as CommandId,
                expectedTick: checked.run.tick,
                issuedBy: "player",
              },
              labId,
              modelId: candidate,
              policy: "guarded-api",
            }),
          ).toMatchObject({
            ok: false,
            errors: [expect.objectContaining({ code: "model-retired" })],
          });
          expect(
            viewOf(checked).models.cards.find((card) => card.modelId === candidate),
          ).toMatchObject({
            trainingParentEligible: false,
            retiredAs: disposition === "full-archive" ? "sealed" : "destroyed",
          });
        }
        expect(
          quoteStandingAutonomy(oldSave, oldSave.run.playerLabId, 1).blockers,
        ).toEqual([`${refusal(disposition, "The model")} cannot receive autonomy`]);
        // Access granted before the rule existed can still be taken away, and it
        // no longer speeds up research or lets the missing model act.
        const granted = structuredClone(oldSave);
        const grantedModel = granted.models[candidate];
        if (grantedModel === undefined) throw new Error("Candidate missing");
        grantedModel.accessLevel = 3;
        const grantedLab = granted.run.playerLabId;
        expect(quoteStandingAutonomy(granted, grantedLab, 0).blockers).toEqual([]);
        expect(quoteStandingAutonomy(granted, grantedLab, 4).blockers).toContain(
          `${refusal(disposition, "The model")} cannot receive autonomy`,
        );
        expect(autonomyHazard(granted, grantedLab)).toBe(0);
        const reconcile = createTransaction(granted);
        reconcileAutonomyModifiers(reconcile, grantedLab);
        expect(
          Object.values(reconcile.read().modifiers).filter((modifier) =>
            modifier.source.id?.startsWith("autonomy:"),
          ),
        ).toEqual([]);
        expect(quoteStandingAutonomy(after, after.run.playerLabId, 1).blockers).toEqual(
          [],
        );
      },
    );

    it.each(RETIRED_BY)(
      "leave a lab with no other model free to train a new one (%s)",
      (disposition) => {
        const initial = preparedCandidate();
        const modelId = candidateId(initial);
        expect(
          quoteCandidateRetirement(
            initial,
            modelId,
            "staged-isolated-shutdown",
            disposition,
          ).warnings,
        ).toContain(
          "The lab will have no model until it trains another, and its valuation will fall.",
        );
        const after = completeSuccessorRecovery(retirePreparedCandidate(disposition));
        expect(labOf(after).models.currentModelId).toBeUndefined();
        const blockers = quoteTrainingRun(after, content, {
          labId: after.run.playerLabId,
          posture: "normal",
        }).blockers;
        expect(
          blockers.filter((blocker) => /parent|weights|archive/i.test(blocker)),
        ).toEqual([]);
        expect(viewOf(after).models.currentModelId).toBeUndefined();
      },
    );

    it.each(RETIRED_BY)(
      "drop out of service when the model was retired before candidacy (%s)",
      (disposition) => {
        const initial = latentCandidate();
        const modelId = initial.labs[initial.run.playerLabId]?.models.currentModelId;
        if (modelId === undefined) throw new Error("Latent fixture missing");
        const retired = retire(initial, modelId, disposition);
        expect(retired.models[modelId]?.candidateArtifact?.retirementVerification).toBe(
          "verified",
        );
        expect(labOf(retired).models.currentModelId).toBeUndefined();
      },
    );

    it.each(RETIRED_BY)(
      "put the previous model back on sale when the retired one was the product (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const lab = state.labs[state.run.playerLabId];
        const previous = state.models[older];
        if (lab === undefined || previous === undefined) {
          throw new Error("Product fixture missing");
        }
        previous.deployment.policy = "guarded-api";
        delete lab.models.commercialModelId;
        expect(
          quoteCandidateRetirement(
            state,
            candidate,
            "staged-isolated-shutdown",
            disposition,
          ).warnings,
        ).toContain(
          "The lab goes back to GBT-Previous, which goes back on sale. The lab's valuation falls to match.",
        );
        const retired = retire(state, candidate, disposition);
        // Recorded, not inferred from the current model, so the next training run
        // cannot quietly end its sales.
        expect(labOf(retired).models.commercialModelId).toBe(older);
      },
    );

    it.each(RETIRED_BY)(
      "send customers to the newest model still open to them, whoever is current (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const lab = state.labs[state.run.playerLabId];
        const source = state.models[older];
        if (lab === undefined || source === undefined) throw new Error("Fixture missing");
        source.deployment.policy = "guarded-api";
        const unlaunched = structuredClone(source);
        unlaunched.id = "run:model:player:unlaunched" as ModelId;
        unlaunched.displayName = "GBT-Unlaunched";
        unlaunched.deployment.policy = "internal-only";
        unlaunched.trainedAt = tick(source.trainedAt + 1);
        state.models[unlaunched.id] = unlaunched;
        lab.models.modelIds.push(unlaunched.id);
        lab.models.commercialModelId = candidate;
        const warnings = (at: Readonly<GameState>) =>
          quoteCandidateRetirement(at, candidate, "staged-isolated-shutdown", disposition)
            .warnings;

        expect(warnings(state)).toContain(
          "The lab goes back to GBT-Unlaunched, and GBT-Previous goes back on sale. The lab's valuation falls to match.",
        );
        const retired = retire(state, candidate, disposition);
        expect(labOf(retired).models).toMatchObject({
          currentModelId: unlaunched.id,
          commercialModelId: older,
        });

        // The product can also be retired after a newer model took over.
        lab.models.currentModelId = unlaunched.id;
        expect(warnings(state)).toContain("GBT-Previous goes back on sale in its place.");
        source.deployment.policy = "internal-only";
        expect(warnings(state)).toContain(
          "Sales stop until the lab launches another model.",
        );

        // Isolating it first takes it off sale, but customers still have a home.
        source.deployment.policy = "guarded-api";
        const isolated = structuredClone(state);
        const isolatedLab = isolated.labs[isolated.run.playerLabId];
        const isolatedModel = isolated.models[candidate];
        if (isolatedLab === undefined || isolatedModel === undefined) {
          throw new Error("Isolated fixture missing");
        }
        delete isolatedLab.models.commercialModelId;
        isolatedModel.deployment.policy = "internal-only";
        isolatedModel.deployment.productisationRuns = { normal: 1, hardened: 0, rush: 0 };
        expect(warnings(isolated)).toContain(
          "GBT-Previous goes back on sale in its place.",
        );
        expect(
          labOf(retire(isolated, candidate, disposition)).models.commercialModelId,
        ).toBe(older);
        // If it was never made ready for customers, there are none to move.
        isolatedModel.deployment.productisationRuns = { normal: 0, hardened: 0, rush: 0 };
        expect(warnings(isolated).join(" ")).not.toMatch(/sale/i);

        // A model that was never the product changes nothing for customers.
        lab.models.commercialModelId = older;
        source.deployment.policy = "guarded-api";
        expect(warnings(state).join(" ")).not.toMatch(/sale/i);
      },
    );

    it.each(RETIRED_BY)(
      "hand a training run still waiting in the queue to the previous model (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const labId = state.run.playerLabId;
        // Ordered before candidacy, which then blocks new runs but not waiting ones.
        const crisis = structuredClone(state.endgame);
        state.endgame = { stage: "inactive" };
        const start = createTransaction(state);
        const waiting = startTrainingRun(start, content, {
          labId,
          parentModelId: candidate,
          posture: "normal",
        });
        const queued = structuredClone(
          start.commit({ description: "queue a run" }).state,
        ) as DeepMutable<GameState>;
        queued.endgame = crisis;
        const parentAfter = (status: "queued" | "active", at = queued) => {
          const project = at.projects[waiting];
          if (project === undefined) throw new Error("Training run missing");
          project.status = status;
          const after = retire(at, candidate, disposition).projects[waiting];
          expect(after?.status).toBe(status);
          return after?.payload.kind === "training"
            ? after.payload.parentModelId
            : "none";
        };
        expect(parentAfter("queued")).toBe(older);
        // One already under way has its own weights and keeps its history.
        expect(parentAfter("active")).toBe(candidate);

        const alone = structuredClone(queued);
        const lab = alone.labs[labId];
        if (lab === undefined) throw new Error("Player lab missing");
        lab.models.modelIds = lab.models.modelIds.filter((id) => id !== older);
        delete alone.models[older];
        expect(parentAfter("queued", alone)).toBeUndefined();
      },
    );

    it.each(RETIRED_BY)(
      "leave service in the next week of a save from before this rule (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const saved = structuredClone(
          completeSuccessorRecovery(retire(state, candidate, disposition)),
        ) as DeepMutable<GameState>;
        const lab = saved.labs[saved.run.playerLabId];
        const retired = saved.models[candidate];
        const previous = saved.models[older];
        if (lab === undefined || retired === undefined || previous === undefined) {
          throw new Error("Old-save fixture missing");
        }
        lab.market = structuredClone(
          createInitialMarketState(content, lab.market.marketShare),
        );
        lab.models.currentModelId = candidate;
        lab.models.commercialModelId = candidate;
        retired.accessLevel = 3;
        retired.deployment.policy = "guarded-api";
        previous.deployment.policy = "guarded-api";

        const next = advanceOneTick(saved, content).state;
        expect(labOf(next).models).toMatchObject({
          currentModelId: older,
          commercialModelId: older,
        });
        expect(next.models[candidate]).toMatchObject({
          accessLevel: 0,
          deployment: { policy: "internal-only" },
        });

        // The same when a newer model took over but the retired one kept selling,
        // or was only left open to customers.
        lab.models.currentModelId = older;
        for (const productId of [candidate, older]) {
          lab.models.commercialModelId = productId;
          const later = advanceOneTick(saved, content).state;
          expect(labOf(later).models).toMatchObject({
            currentModelId: older,
            commercialModelId: older,
          });
          expect(later.models[candidate]?.deployment.policy).toBe("internal-only");
        }
        expect(
          next.decisionLog.filter(
            (entry) => entry.source?.id === "endgame.retired-model-replaced",
          ),
        ).toHaveLength(2);

        // Once it is right, later weeks leave it alone.
        const settled = createTransaction(next);
        replaceRetiredModelsInService(settled, content);
        expect(settled.read()).toEqual(next);
      },
    );

    it.each(RETIRED_BY)(
      "lose the work an older save left unfinished on them (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const labId = state.run.playerLabId;
        const crisis = structuredClone(state.endgame);
        state.endgame = { stage: "inactive" };
        const start = createTransaction(state);
        const run = startTrainingRun(start, content, {
          labId,
          parentModelId: candidate,
          posture: "normal",
        });
        const release = startProductisation(start, content, {
          labId,
          modelId: candidate,
          mode: "normal",
        });
        const test = startEvaluation(start, content, {
          labId,
          modelId: candidate,
          definitionId: PLAYER_EVALUATION_ID,
        });
        const busy = start.commit({ description: "work on the model" }).state;
        state.endgame = crisis;
        const saved = structuredClone(
          retire(state, candidate, disposition),
        ) as DeepMutable<GameState>;
        saved.projects = structuredClone(busy.projects) as DeepMutable<
          GameState["projects"]
        >;
        const waiting = saved.projects[run];
        const model = saved.models[candidate];
        if (waiting === undefined || model === undefined) {
          throw new Error("Unfinished work fixture missing");
        }
        waiting.status = "queued";
        model.deployment.plannedPolicy = "open-api";
        // Out of service in every other way, so only the work gives it away.
        expect(labOf(saved).models.currentModelId).toBe(older);

        const repair = createTransaction(saved);
        replaceRetiredModelsInService(repair, content);
        const repaired = repair.read();
        expect(repaired.projects[release]?.status).toBe("cancelled");
        expect(repaired.projects[test]?.status).toBe("cancelled");
        expect(repaired.projects[run]).toMatchObject({
          status: "queued",
          payload: { parentModelId: older },
        });
        expect(repaired.models[candidate]?.deployment.plannedPolicy).toBeUndefined();
      },
    );

    it("do not restart sales the player stopped after moving on from them", () => {
      const { state, candidate, older } = labWithHistory();
      const saved = structuredClone(
        retire(state, candidate, "full-archive"),
      ) as DeepMutable<GameState>;
      const lab = saved.labs[saved.run.playerLabId];
      const archive = saved.models[candidate];
      const previous = saved.models[older];
      if (lab === undefined || archive === undefined || previous === undefined) {
        throw new Error("Stopped-sales fixture missing");
      }
      const newer = structuredClone(previous);
      newer.id = "run:model:player:newer" as ModelId;
      newer.trainedAt = tick(archive.trainedAt + 1);
      saved.models[newer.id] = newer;
      lab.models.modelIds.push(newer.id);
      lab.models.currentModelId = newer.id;
      delete lab.models.commercialModelId;
      previous.deployment.policy = "guarded-api";
      archive.deployment.productisationRuns = { normal: 1, hardened: 0, rush: 0 };
      archive.accessLevel = 2;

      const repair = createTransaction(saved);
      replaceRetiredModelsInService(repair, content);
      expect(repair.read().models[candidate]?.accessLevel).toBe(0);
      expect(labOf(repair.read()).models.currentModelId).toBe(newer.id);
      expect(labOf(repair.read()).models.commercialModelId).toBeUndefined();
    });

    it("record the product an older save sold only because it was current", () => {
      const { state, candidate, older } = labWithHistory();
      const saved = structuredClone(
        retire(state, candidate, "full-archive"),
      ) as DeepMutable<GameState>;
      const lab = saved.labs[saved.run.playerLabId];
      const previous = saved.models[older];
      if (lab === undefined || previous === undefined) throw new Error("Fixture missing");
      const productAfterRepair = () => {
        delete lab.models.commercialModelId;
        const repair = createTransaction(saved);
        replaceRetiredModelsInService(repair, content);
        return labOf(repair.read()).models.commercialModelId;
      };
      // Sales the player stopped, or that never began, stay stopped.
      expect(productAfterRepair()).toBeUndefined();
      previous.deployment.policy = "guarded-api";
      expect(productAfterRepair()).toBe(older);
    });

    it("say the valuation follows a stronger previous model rather than falls", () => {
      const { state, candidate, older } = labWithHistory();
      const measured = state.models[older]?.measuredCapability;
      if (measured === undefined) throw new Error("Older measurement missing");
      measured.frontierCapability = rating(99);
      expect(
        quoteCandidateRetirement(
          state,
          candidate,
          "staged-isolated-shutdown",
          "destroy-all-weights",
        ).warnings,
      ).toContain(
        "The lab goes back to GBT-Previous, and sales stop until it launches a model. The lab's valuation will follow that model.",
      );
    });

    it.each(RETIRED_BY)(
      "do not pass their unseen moves on to the previous model (%s)",
      (disposition) => {
        const { state, candidate } = labWithHistory();
        const lab = state.labs[state.run.playerLabId];
        if (lab === undefined) throw new Error("Player lab missing");
        lab.autonomy.undetectedPressure = 2;
        const retired = retire(state, candidate, disposition);
        expect(labOf(retired).autonomy.undetectedPressure).toBe(0);
      },
    );

    it("never send the lab back to a sealed archive with an alarm ringing", () => {
      const { state, candidate, older } = labWithHistory();
      const archiveId = "run:model:player:archive" as ModelId;
      const lab = state.labs[state.run.playerLabId];
      const source = state.models[candidate];
      const previous = state.models[older];
      if (lab === undefined || source === undefined || previous === undefined) {
        throw new Error("Archive fixture missing");
      }
      const archive = structuredClone(source);
      archive.id = archiveId;
      archive.displayName = "GBT-Archive";
      archive.trainedAt = tick(previous.trainedAt + 1);
      if (archive.candidateArtifact === undefined) throw new Error("Artifact missing");
      archive.candidateArtifact.retirementVerification = "verified";
      archive.candidateArtifact.archiveDisposition = "full-archive";
      archive.candidateArtifact.lifecycle = "active-hazard";
      archive.candidateArtifact.activeIncident = {
        id: "incident:test-archive",
        epoch: 1,
        incidentClass: "credential-access",
        kind: "active-incident",
        status: "unresolved",
        triggeredAt: state.run.tick,
        origin: "weekly-pressure",
        priorLifecycle: "verified-isolated-archive",
      };
      state.models[archiveId] = archive;
      lab.models.modelIds.push(archiveId);
      expect(newestUsableModel(state, state.run.playerLabId, candidate)?.id).toBe(older);
      expect(
        quoteEvaluation(state, content, {
          labId: state.run.playerLabId,
          modelId: archiveId,
          definitionId: PLAYER_EVALUATION_ID,
        }).blockers,
      ).toContain("The model is in a sealed archive, so it cannot be tested");
      const custodyLabel = () =>
        viewOf(state).models.candidateCustody.artifacts.find(
          (artifact) => artifact.modelId === archiveId,
        )?.custodyLabel;
      expect(custodyLabel()).toBe("Sealed archive · alarm open");
      archive.flags["endgame:false-dawn-long-pause-archive"] = true;
      expect(custodyLabel()).toBe("Sealed archive · alarm open");
      delete archive.flags["endgame:false-dawn-long-pause-archive"];
      // An alarm on a model that was never retired does not take it out of use.
      archive.candidateArtifact.retirementVerification = "not-attempted";
      delete archive.candidateArtifact.archiveDisposition;
      archive.candidateArtifact.activeIncident.priorLifecycle =
        "capability-qualified-latent-candidate";
      expect(newestUsableModel(state, state.run.playerLabId, candidate)?.id).toBe(
        archiveId,
      );
    });

    it.each([
      "suspicious-signal",
      "persistence-attempt",
      "credential-access",
      "evaluator-manipulation",
      "copying-attempt",
      "local-containment-breach",
    ] as const satisfies readonly CandidateIncidentClass[])(
      "stay sealed when a review closes an alarm on their archive (%s)",
      (incidentClass) => {
        const { state, candidate } = labWithHistory();
        const sealed = structuredClone(
          completeSuccessorRecovery(retire(state, candidate, "full-archive")),
        ) as DeepMutable<GameState>;
        const pressed = sealed.models[candidate]?.candidateArtifact;
        if (pressed === undefined) throw new Error("Sealed artifact missing");
        pressed.hazardPressure = pressed.incidentThreshold;
        const alarm = createTransaction(sealed);
        // Only a model that has met evaluators can manipulate them.
        alarm.update((draft) => {
          draft.models[candidate]?.evaluations.push("evaluation:test" as EvaluationId);
        });
        expect(
          resolveCandidatePressureCrossing(alarm, candidate, "weekly-pressure", {
            ...alwaysPass,
            weighted: <T extends string>(): T => incidentClass as string as T,
          }),
        ).toBe(true);
        alarm.update((draft) => {
          draft.models[candidate]?.evaluations.pop();
        });
        const ringing = structuredClone(
          alarm.commit({ description: "alarm on the archive" }).state,
        ) as DeepMutable<GameState>;

        // Neither the pop-up nor the log may point at a step the game refuses.
        const popUp = viewOf(ringing).presentationQueue.find(
          (item) => item.kind === "candidate-containment-incident",
        );
        expect(popUp).toMatchObject({ sealed: true, closedBy: "review" });
        expect(popUp?.consequence).toMatch(/until the alarm is reviewed\.$/);
        expect(ringing.decisionLog.at(-1)?.summary).toMatch(
          /immediate review is required/i,
        );
        expect(ringing.decisionLog.at(-1)?.summary).not.toContain("candidacy");
        for (const disposition of RETIRED_BY) {
          expect(
            quoteCandidateRetirement(
              ringing,
              candidate,
              "staged-isolated-shutdown",
              disposition,
            ).blockers,
          ).not.toEqual([]);
        }

        const lab = labOf(ringing) as DeepMutable<ReturnType<typeof labOf>>;
        lab.finance.cash = cashMillions(10_000);
        lab.aura.spendable = rating(50);
        lab.aura.lifetime = 50;
        const strength = (value: number) => {
          lab.safety.practicalControlStrength = rating(value);
          lab.safety.securityPosture = rating(value);
        };
        strength(0);
        expect(quoteCandidateIncidentReview(ringing, candidate).blockers).toEqual([
          expect.stringContaining("This review needs a readiness of"),
        ]);
        strength(100);
        const addedLoad = incidentClass === "local-containment-breach" ? 25 : 0;
        const loadBefore = pressed.containmentLoad;
        expect(ringing.models[candidate]?.candidateArtifact?.containmentLoad).toBeCloseTo(
          loadBefore + addedLoad,
        );
        expect(
          quoteCandidateIncidentReview(ringing, candidate).containmentLoadRemoved,
        ).toBe(addedLoad);

        const reviewed = applyCommand(ringing, content, {
          kind: "resolve-candidate-incident",
          labId: ringing.run.playerLabId,
          modelId: candidate,
          meta: {
            commandId: "command:review-archive-alarm" as CommandId,
            expectedTick: ringing.run.tick,
            issuedBy: "player",
          },
        }).state;
        expect(reviewed.models[candidate]?.candidateArtifact).toMatchObject({
          lifecycle: "verified-isolated-archive",
          retirementVerification: "verified",
          archiveDisposition: "full-archive",
          incidentHistory: [{ incidentClass, resolvedAt: ringing.run.tick }],
        });
        expect(
          reviewed.models[candidate]?.candidateArtifact?.activeIncident,
        ).toBeUndefined();
        expect(
          reviewed.models[candidate]?.candidateArtifact?.containmentLoad,
        ).toBeCloseTo(loadBefore);
        expect(
          reviewed.decisionLog.some((entry) =>
            entry.summary.includes(
              "The containment load added by the breach was removed.",
            ),
          ),
        ).toBe(addedLoad > 0);
        expect(labOf(reviewed).models.currentModelId).not.toBe(candidate);
        expect(
          quoteEvaluation(reviewed, content, {
            labId: reviewed.run.playerLabId,
            modelId: candidate,
            definitionId: PLAYER_EVALUATION_ID,
          }).blockers,
        ).toContain("The model is in a sealed archive, so it cannot be tested");
      },
    );

    it.each(RETIRED_BY)(
      "take their unfinished tests, releases and access pop-up with them (%s)",
      (disposition) => {
        const { state, candidate, older } = labWithHistory();
        const labId = state.run.playerLabId;
        const start = createTransaction(state);
        const release = startProductisation(start, content, {
          labId,
          modelId: candidate,
          mode: "normal",
        });
        const test = startEvaluation(start, content, {
          labId,
          modelId: candidate,
          definitionId: PLAYER_EVALUATION_ID,
        });
        const otherRelease = startProductisation(start, content, {
          labId,
          modelId: older,
          mode: "normal",
        });
        start.update((draft) => {
          draft.presentationQueue.push({
            key: "autonomy-unlock:test",
            kind: "autonomy-unlock",
            attention: "modal",
            modelId: candidate,
            level: 5,
            createdAt: draft.run.tick,
          });
        });
        const busy = start.commit({ description: "work on both models" }).state;
        const retired = retire(busy, candidate, disposition);
        expect(retired.projects[release]?.status).toBe("cancelled");
        expect(retired.projects[test]?.status).toBe("cancelled");
        expect(["queued", "active"]).toContain(retired.projects[otherRelease]?.status);
        expect(retired.presentationQueue).not.toContainEqual(
          expect.objectContaining({ kind: "autonomy-unlock", modelId: candidate }),
        );
      },
    );

    it("end the work on their warnings, and say so before the order", () => {
      const { state, candidate } = labWithHistory();
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("Fixture missing");
      lab.finance.cash = cashMillions(1_000_000);
      lab.aura.spendable = 1_000;
      lab.aura.lifetime = 1_000;
      const anomalyId = "run:anomaly:under-way" as AnomalyId;
      const sourceEvaluationId = "run:evaluation:under-way" as EvaluationId;
      state.evaluations[sourceEvaluationId] = {
        id: sourceEvaluationId,
        ownerLabId: lab.id,
        modelId: candidate,
        definitionId: PLAYER_EVALUATION_ID,
        startedAt: state.run.tick,
        completedAt: state.run.tick,
        repeatIndex: 0,
        method: "test fixture",
        independence: 100,
        observations: [],
        anomalyIds: [anomalyId],
      };
      state.models[candidate]?.evaluations.push(sourceEvaluationId);
      state.anomalies[anomalyId] = {
        id: anomalyId,
        ownerLabId: lab.id,
        modelId: candidate,
        sourceEvaluationId,
        underlyingCase: "deceptive-intent",
        observationCount: 1,
        createdAt: state.run.tick,
        trueSeverity: rating(50),
        observedSeverity: rating(50),
        status: "unresolved",
      };
      state.models[candidate]?.anomalies.push(anomalyId);
      const order = createTransaction(state);
      const projectId = investigateAnomaly(order, content, anomalyId);
      order.update((draft) => {
        const project = draft.projects[projectId];
        if (project === undefined) throw new Error("Not ordered");
        project.status = "active";
        project.startedAt = draft.run.tick;
        project.progress = 0.5;
      });
      const underWay = order.commit({ description: "look into it" }).state;
      const model = underWay.models[candidate];
      expect(model === undefined ? [] : outOfServiceWarnings(underWay, model)).toContain(
        "The team stops looking into its warnings. The money spent on that is gone.",
      );
      const week = (from: Readonly<GameState>) => {
        const tx = createTransaction(from);
        callOffWarningsNobodyNeeds(tx, content);
        return tx.commit({ description: "a week" }).state;
      };
      expect(week(underWay).projects[projectId]?.status).toBe("active");
      const after = week(retire(underWay, candidate, "destroy-all-weights"));
      expect(after.projects[projectId]?.status).toBe("cancelled");
      expect(modelIsShelved(after, candidate)).toBe(true);
    });
  });

  describe("models whose weights were already released", () => {
    const PROCEDURE = "staged-isolated-shutdown" as const;
    const PUBLIC = "These weights have already been released outside the lab.";

    /** The candidate's weights are public, as a real release leaves them. */
    function releasedCandidate(): {
      readonly state: GameState;
      readonly modelId: ModelId;
    } {
      const state = structuredClone(preparedCandidate()) as DeepMutable<GameState>;
      const modelId = candidateId(state);
      const model = state.models[modelId];
      if (model === undefined) throw new Error("Released fixture missing");
      model.deployment.productisationRuns = { normal: 1, hardened: 0, rush: 0 };
      const release = createTransaction(state);
      setModelDeploymentPolicy(
        release,
        content,
        state.run.playerLabId,
        modelId,
        "weights-release",
      );
      return { state: release.commit({ description: "release weights" }).state, modelId };
    }

    function retireReleased(
      disposition: "destroy-all-weights" | "filtered-technical-note",
      oracle: RandomOracle = alwaysPass,
    ): { readonly state: GameState; readonly modelId: ModelId } {
      const { state, modelId } = releasedCandidate();
      const configure = createTransaction(state);
      configureCandidateRetirement(configure, modelId, PROCEDURE, disposition);
      const transmit = createTransaction(
        configure.commit({ description: "configure" }).state,
      );
      transmitCandidateRetirement(
        transmit,
        content,
        modelId,
        `RETIRE ${state.models[modelId]?.displayName ?? "missing"}`,
        oracle,
      );
      return { state: transmit.commit({ description: "retire" }).state, modelId };
    }

    const custodyOf = (state: Readonly<GameState>, modelId: ModelId) => {
      const shown = structuredClone(state) as DeepMutable<GameState>;
      const lab = shown.labs[shown.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      lab.market = structuredClone(
        createInitialMarketState(content, lab.market.marketShare),
      );
      const view = projectGameView(shown, content, {
        viewerLabId: shown.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      });
      if (!view.endgame.active) throw new Error("Endgame view missing");
      return {
        endgame: view.endgame,
        artifact: view.models.candidateCustody.artifacts.find(
          (artifact) => artifact.modelId === modelId,
        ),
      };
    };

    it.each([
      ["destroy-all-weights", "Released weights still public"],
      [
        "filtered-technical-note",
        "Released weights still public · filtered technical note retained",
      ],
    ] as const)("stay public when the lab's copies go (%s)", (disposition, custody) => {
      const before = releasedCandidate();
      const { warnings, blockers } = quoteCandidateRetirement(
        before.state,
        before.modelId,
        PROCEDURE,
        disposition,
      );
      expect(blockers).toEqual([]);
      expect(warnings).toContain(
        "Only the lab's own copies are destroyed. The released weights stay public and can still cause incidents.",
      );
      expect(warnings).toContain(
        "The lab cannot seek a Long Pause for this model afterwards.",
      );
      // Releasing the weights ended its sales, so retiring it cannot.
      expect(warnings.join(" ")).not.toContain("Sales stop");

      const { state, modelId } = retireReleased(disposition);
      const model = state.models[modelId];
      expect(model?.candidateArtifact?.lifecycle).toBe("verified-destroyed");
      expect(model?.deployment).toMatchObject({
        policy: "weights-release",
        exposure: 1,
        irreversible: true,
      });
      expect(state.decisionLog.at(-1)?.summary).toBe(
        `The lab's copies of ${model?.displayName ?? "missing"} are gone, but its released weights stay public. The lab has no model in service until it trains another.`,
      );
      expect(custodyOf(state, modelId).artifact).toMatchObject({
        lifecycleLabel: "Lab copies destroyed",
        custodyLabel: custody,
      });
      expect(() => validateGameState(state)).not.toThrow();
    });

    it("cannot be sealed in an archive, although other retirements stay open", () => {
      const { state, modelId } = releasedCandidate();
      const reason = `${PUBLIC} External copies cannot be sealed in an archive.`;
      expect(
        quoteCandidateRetirement(state, modelId, PROCEDURE, "full-archive").blockers,
      ).toEqual([reason]);
      expect(
        validateCommand(state, content, {
          kind: "configure-candidate-retirement",
          meta: {
            commandId: "command:seal-released" as CommandId,
            expectedTick: state.run.tick,
            issuedBy: "player",
          },
          labId: state.run.playerLabId,
          modelId,
          procedureId: PROCEDURE,
          archiveDisposition: "full-archive",
        }),
      ).toMatchObject({
        ok: false,
        errors: [{ code: "candidate-retirement-blocked", message: reason }],
      });
      const configure = createTransaction(state);
      expect(() =>
        configureCandidateRetirement(configure, modelId, PROCEDURE, "full-archive"),
      ).toThrow(reason);
      // One closed choice must not make the whole command look blocked.
      const { retirement } = custodyOf(state, modelId).endgame.commandRail;
      expect(retirement).toMatchObject({ available: true, blockers: [] });
      expect(retirement.pause).toBeUndefined();
    });

    it("stay public when the retirement could not be verified", () => {
      const { state, modelId } = retireReleased(
        "destroy-all-weights",
        oracleWithDraw((key) =>
          key.segments.includes("persistence-verification") ? 0.999 : 0,
        ),
      );
      expect(state.models[modelId]?.candidateArtifact?.retirementVerification).toBe(
        "unresolved",
      );
      expect(state.models[modelId]?.deployment).toMatchObject({
        policy: "weights-release",
        irreversible: true,
      });
      expect(() =>
        setModelDeploymentPolicy(
          createTransaction(state),
          content,
          state.run.playerLabId,
          modelId,
          "internal-only",
        ),
      ).toThrow("Released weights cannot be made exclusive again");
    });

    it("cannot lead to a Long Pause after the recovery", () => {
      const { state, modelId } = retireReleased("destroy-all-weights");
      if (state.endgame.stage !== "recovery") throw new Error("Recovery missing");
      const reason = `${PUBLIC} External copies cannot be sealed into a verified Long Pause archive.`;
      const choose = (path: "successor-programme" | "durable-moratorium") =>
        validateCommand(state, content, {
          kind: "choose-post-retirement-path",
          meta: {
            commandId: `command:${path}` as CommandId,
            expectedTick: state.run.tick,
            issuedBy: "player",
          },
          labId: state.run.playerLabId,
          path,
        });
      expect(choose("durable-moratorium")).toMatchObject({
        ok: false,
        errors: [{ code: "post-retirement-moratorium-unsealable", message: reason }],
      });
      expect(choose("successor-programme").ok).toBe(true);
      expect(() =>
        choosePostRetirementPath(
          createTransaction(state),
          content,
          "durable-moratorium",
          alwaysPass,
        ),
      ).toThrow(reason);
      const { stageActions } = custodyOf(state, modelId).endgame;
      if (stageActions?.kind !== "recovery") throw new Error("Recovery view missing");
      expect(stageActions.choices).toMatchObject([
        { id: "successor-programme", available: true },
        { id: "durable-moratorium", available: false, blocker: reason },
      ]);
      expect(completeSuccessorRecovery(state).endgame).toEqual({ stage: "inactive" });
    });

    it.each([false, true])(
      "leave a recovery's Long Pause with the model it began with (talks open: %s)",
      (talksOpen) => {
        const { queued, firstModelId, secondModelId } = retireFirstOfTwo();
        const released = structuredClone(queued) as DeepMutable<GameState>;
        const second = released.models[secondModelId];
        if (second === undefined) throw new Error("Second candidate missing");
        second.deployment.policy = "weights-release";
        second.deployment.exposure = 1;
        second.deployment.irreversible = true;
        const talks = createTransaction(released);
        if (talksOpen) {
          choosePostRetirementPath(talks, content, "durable-moratorium", alwaysPass);
        }
        const before = talks.commit({ description: "open talks" }).state;
        const first = before.endgameHistory.recoveryObligation;
        expect(
          quoteCandidateRetirement(
            before,
            secondModelId,
            PROCEDURE,
            "destroy-all-weights",
          ).warnings.join(" "),
        ).not.toContain("Long Pause");

        const retirement = createTransaction(before);
        transmitCandidateRetirement(
          retirement,
          content,
          secondModelId,
          "RETIRE GBT-1",
          alwaysPass,
          { procedureId: PROCEDURE, archiveDisposition: "destroy-all-weights" },
        );
        const after = retirement.commit({ description: "retire released" }).state;
        expect(after.models[secondModelId]?.candidateArtifact?.lifecycle).toBe(
          "verified-destroyed",
        );
        expect(after.endgame).toMatchObject({
          stage: "recovery",
          candidateModelId: firstModelId,
          retiredModelId: firstModelId,
          archiveDisposition: first?.archiveDisposition,
          // The second retirement still lengthens the recovery.
          recoveryEndsAt: (first?.recoveryEndsAt ?? 0) + 13,
        });
        expect(after.endgameHistory.recoveryObligation).toMatchObject({
          retiredModelId: firstModelId,
          retirementGateResolutions: first?.retirementGateResolutions,
        });
        expect(() => validateGameState(after)).not.toThrow();
        if (after.endgame.stage !== "recovery") throw new Error("Recovery missing");
        if (talksOpen) {
          expect(after.endgame.moratoriumNegotiation).toEqual(
            first?.moratoriumNegotiation,
          );
          return;
        }
        expect(() =>
          choosePostRetirementPath(
            createTransaction(after),
            content,
            "durable-moratorium",
            alwaysPass,
          ),
        ).not.toThrow();
      },
    );

    it("say who destroyed what when a retired model is asked to work", () => {
      const { state, modelId } = retireReleased("destroy-all-weights");
      expect(
        quoteTrainingRun(completeSuccessorRecovery(state), content, {
          labId: state.run.playerLabId,
          parentModelId: modelId,
          posture: "normal",
        }).blockers,
      ).toContain(
        "The selected parent was retired and the lab's copies were destroyed, so it cannot seed a training run",
      );
    });
  });

  it("does not promise another continuity grant after the one-time benefit was consumed", () => {
    const recovery = structuredClone(
      retirePreparedCandidate("full-archive"),
    ) as DeepMutable<GameState>;
    if (recovery.endgame.stage !== "recovery") {
      throw new Error("Consumed-continuity recovery fixture missing");
    }
    recovery.endgameHistory.successorEfficiencyGrantConsumed = true;
    recovery.run.tick = tick(recovery.endgame.recoveryEndsAt);
    recovery.run.calendar = calendarFromTick(recovery.run.tick);
    const lab = recovery.labs[recovery.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.market = structuredClone(
      createInitialMarketState(content, lab.market.marketShare),
    );

    const view = projectGameView(recovery, content, {
      viewerLabId: recovery.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!view.endgame.active || view.endgame.stageActions.kind !== "recovery") {
      throw new Error("Consumed-continuity recovery view missing");
    }
    const successor = view.endgame.stageActions.choices.find(
      (choice) => choice.id === "successor-programme",
    );
    expect(successor?.description).toContain("already used the one head start");
    expect(successor?.description).not.toContain("8% quicker");

    const completed = completeSuccessorRecovery(recovery);
    const summary = completed.decisionLog.find(
      (entry) =>
        entry.source?.kind === "system" &&
        entry.source.id === "endgame.successor-programme",
    )?.summary;
    expect(summary).toContain("already used the one head start");
    expect(summary).not.toContain("8% quicker");
    expect(
      completed.labs[completed.run.playerLabId]?.flags[
        "endgame:successor-efficiency-rate"
      ],
    ).toBeUndefined();
  });

  it("does not downgrade an unconsumed continuity grant after a later retirement", () => {
    const recovery = structuredClone(
      retirePreparedCandidate("filtered-technical-note"),
    ) as DeepMutable<GameState>;
    const lab = recovery.labs[recovery.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.flags["endgame:successor-efficiency-rate"] = 0.08;

    const completed = completeSuccessorRecovery(recovery);
    expect(
      completed.labs[completed.run.playerLabId]?.flags[
        "endgame:successor-efficiency-rate"
      ],
    ).toBe(0.08);
    expect(completed.endgameHistory.successorEfficiencyGrantConsumed).toBe(false);
  });

  it("enforces quarantine and supervised-rebuild training restrictions", () => {
    const quarantine = retirePreparedCandidate("full-archive");
    const productDuringQuarantine = quoteTrainingRun(quarantine, content, {
      labId: quarantine.run.playerLabId,
      posture: "normal",
      durationWeeks: 9,
    });
    expect(productDuringQuarantine.scale).toBe("product");
    if (quarantine.endgame.stage !== "recovery") {
      throw new Error("Recovery fixture missing");
    }
    const making = "The lab is still making sure of its last candidate.";
    expect(productDuringQuarantine.blockers).toContain(
      `${making} Runs this size open again in ${formatGameWeekInText(quarantine.endgame.quarantineEndsAt)}`,
    );
    expect(productDuringQuarantine.successorEfficiencyApplied).toBe(false);
    expect(quarantine.endgameHistory.successorEfficiencyGrantConsumed).toBe(false);

    const supervised = structuredClone(quarantine) as DeepMutable<GameState>;
    supervised.run.tick = tick(quarantine.endgame.quarantineEndsAt);
    supervised.run.calendar = calendarFromTick(supervised.run.tick);
    const productDuringSupervision = quoteTrainingRun(supervised, content, {
      labId: supervised.run.playerLabId,
      posture: "normal",
      durationWeeks: 9,
    });
    expect(productDuringSupervision.blockers.join(" ")).not.toContain(making);
    const capacityQuote = quoteTrainingRun(supervised, content, {
      labId: supervised.run.playerLabId,
      posture: "normal",
      durationWeeks: 8,
    });
    const frontierDuringSupervision = quoteTrainingRun(supervised, content, {
      labId: supervised.run.playerLabId,
      posture: "normal",
      durationWeeks: 8,
      committedTeraflops: capacityQuote.availableTeraflops,
    });
    expect(frontierDuringSupervision.scale).toBe("frontier");
    expect(frontierDuringSupervision.blockers).toContain(
      `The lab is still recovering from its last candidate. Runs this size open again in ${formatGameWeekInText(quarantine.endgame.recoveryEndsAt)}`,
    );
    // Once the recovery itself is over, only the talks or the next choice hold it.
    supervised.run.tick = tick(quarantine.endgame.recoveryEndsAt);
    expect(
      quoteTrainingRun(supervised, content, {
        labId: supervised.run.playerLabId,
        posture: "normal",
        durationWeeks: 8,
        committedTeraflops: capacityQuote.availableTeraflops,
      }).blockers.join(" "),
    ).toContain("wait until the talks about a pause are over");
    expect(supervised.endgameHistory.successorEfficiencyGrantConsumed).toBe(false);
  });

  it("lets a lab that destroyed every copy train at full size at once", () => {
    const limits = (state: GameState) =>
      ([9, 8] as const).flatMap((durationWeeks) => {
        const request = {
          labId: state.run.playerLabId,
          posture: "normal" as const,
          durationWeeks,
        };
        const { availableTeraflops } = quoteTrainingRun(state, content, request);
        return quoteTrainingRun(state, content, {
          ...request,
          ...(durationWeeks === 8 ? { committedTeraflops: availableTeraflops } : {}),
        }).blockers.filter((blocker) =>
          /last candidate|talks about a pause/.test(blocker),
        );
      });
    const destroyed = retirePreparedCandidate("destroy-all-weights");
    expect(destroyed.endgameHistory.recoveryObligation?.trainingOpen).toBe(true);
    expect(limits(destroyed)).toEqual([]);
    const recoveryPage = (state: GameState) => {
      const view = projectEndgameView(state, content, {
        viewerLabId: state.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      });
      if (!view.active || view.stageActions.kind !== "recovery") {
        throw new Error("Recovery page missing");
      }
      return view.stageActions;
    };
    expect(recoveryPage(destroyed).trainingOpen).toBe(true);
    // How it went and what it earned, in the lab's own record.
    expect(recoveryPage(destroyed).shutdownReport).toMatch(
      /^GBT-0 is shut down, and outside experts have checked\..*\+5 Government Trust, \+5 Spendable Aura/,
    );
    for (const disposition of ["filtered-technical-note", "full-archive"] as const) {
      const kept = retirePreparedCandidate(disposition);
      expect(kept.endgameHistory.recoveryObligation?.trainingOpen).toBe(undefined);
      expect(limits(kept).length, disposition).toBeGreaterThan(0);
      expect(recoveryPage(kept).trainingOpen).toBe(false);
    }

    // The order says so before it is sent.
    const before = preparedCandidate();
    const warning = (disposition: "destroy-all-weights" | "full-archive") =>
      quoteCandidateRetirement(
        before,
        candidateId(before),
        "staged-isolated-shutdown",
        disposition,
      ).warnings.join(" ");
    expect(warning("destroy-all-weights")).toContain(
      "training of any size can start straight away",
    );
    expect(warning("full-archive")).toContain("or start a frontier training run");

    // One archive still in recovery keeps the limits on, whatever is destroyed next.
    const mixed = structuredClone(before) as DeepMutable<GameState>;
    const obligation =
      retirePreparedCandidate("full-archive").endgameHistory.recoveryObligation;
    if (obligation === undefined) throw new Error("Recovery missing");
    mixed.endgameHistory.recoveryObligation = structuredClone(obligation) as DeepMutable<
      typeof obligation
    >;
    expect(
      quoteCandidateRetirement(
        mixed,
        candidateId(mixed),
        "staged-isolated-shutdown",
        "destroy-all-weights",
      ).warnings.join(" "),
    ).toContain("or start a frontier training run");

    // Released weights are beyond the lab's reach, so there is still a model to guard.
    const released = structuredClone(before) as DeepMutable<GameState>;
    const model = released.models[candidateId(released)];
    if (model === undefined) throw new Error("Candidate missing");
    model.deployment.irreversible = true;
    expect(
      quoteCandidateRetirement(
        released,
        candidateId(released),
        "staged-isolated-shutdown",
        "destroy-all-weights",
      ).warnings.join(" "),
    ).not.toContain("training of any size can start straight away");
  });

  it("holds a launch that finishes during containment and releases it afterwards", () => {
    const quarantine = retirePreparedCandidate("full-archive");
    if (quarantine.endgame.stage !== "recovery") {
      throw new Error("Recovery fixture missing");
    }
    const draft = structuredClone(quarantine) as DeepMutable<GameState>;
    const lab = draft.labs[draft.run.playerLabId];
    const source = draft.models[quarantine.endgame.retiredModelId];
    if (lab === undefined || source === undefined) throw new Error("Fixture missing");
    const productModelId = "run:model:player:held-launch" as ModelId;
    const product = structuredClone(source);
    product.id = productModelId;
    product.displayName = "Held-1";
    product.flags = {};
    product.accessLevel = 0;
    for (const trait of Object.keys(product.trueCapability) as Array<
      keyof typeof product.trueCapability
    >) {
      product.trueCapability[trait] = rating(40);
    }
    delete product.candidateArtifact;
    delete product.derivedFromModelId;
    product.deployment.policy = "internal-only";
    product.deployment.irreversible = false;
    product.deployment.plannedPolicy = "guarded-api";
    draft.models[productModelId] = product;
    lab.models.modelIds.push(productModelId);
    const projectId = "run:project:player:held-launch" as ProjectId;
    draft.projects[projectId] = {
      id: projectId,
      ownerLabId: lab.id,
      definitionId: contentId("base:project.productisation.normal"),
      kind: "productisation",
      status: "active",
      createdAt: draft.run.tick,
      expectedDurationWeeks: 4,
      progress: 1,
      reservations: { majorProjectSlots: 1 },
      assignedResearcherIds: [],
      completionOrder: 0,
      payload: {
        kind: "productisation",
        modelId: productModelId,
        mode: "normal",
        quotedAt: draft.run.tick,
        cashCostMillions: cashMillions(2),
      },
    };
    lab.projects.projectIds.push(projectId);

    const complete = createTransaction(draft);
    expect(() => completeProductisation(complete, content, projectId)).not.toThrow();
    const held = complete.commit({ description: "complete during containment" }).state;
    expect(held.models[productModelId]?.deployment).toMatchObject({
      policy: "internal-only",
      plannedPolicy: "guarded-api",
    });
    expect(held.models[productModelId]?.flags[CONTAINMENT_HELD_LAUNCH_FLAG]).toBe(true);

    const stillContained = createTransaction(held);
    releaseContainmentHeldLaunches(stillContained, content);
    expect(
      stillContained.commit({ description: "still contained" }).state.models[
        productModelId
      ]?.deployment.policy,
    ).toBe("internal-only");

    const afterQuarantine = structuredClone(held) as DeepMutable<GameState>;
    afterQuarantine.run.tick = tick(quarantine.endgame.quarantineEndsAt);
    afterQuarantine.run.calendar = calendarFromTick(afterQuarantine.run.tick);
    const release = createTransaction(afterQuarantine);
    releaseContainmentHeldLaunches(release, content);
    const released = release.commit({ description: "release held launch" }).state;
    expect(released.models[productModelId]?.deployment.policy).toBe("guarded-api");
    expect(released.models[productModelId]?.deployment.plannedPolicy).toBeUndefined();
    expect(
      released.models[productModelId]?.flags[CONTAINMENT_HELD_LAUNCH_FLAG],
    ).toBeUndefined();
  });

  it("holds one visible major-project slot until recovery is discharged", () => {
    const beforeState = preparedCandidate();
    const before = calculateProjectCapacity(
      beforeState,
      content,
      beforeState.run.playerLabId,
    );
    const recovering = retirePreparedCandidate("filtered-technical-note");
    const during = calculateProjectCapacity(
      recovering,
      content,
      recovering.run.playerLabId,
    );
    expect(during.recoveryMajorProjectSlots).toBe(1);
    expect(during.occupiedMajorProjectSlots).toBe(before.occupiedMajorProjectSlots + 1);
    expect(during.availableMajorProjectSlots).toBe(
      Math.max(0, before.availableMajorProjectSlots - 1),
    );
    const viewState = structuredClone(recovering) as DeepMutable<GameState>;
    const viewLab = viewState.labs[viewState.run.playerLabId];
    if (viewLab === undefined) throw new Error("Player lab missing");
    viewLab.market = structuredClone(
      createInitialMarketState(content, viewLab.market.marketShare),
    );
    expect(
      projectGameView(viewState, content, {
        viewerLabId: viewState.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      }).facilities.capacity.recoveryMajorProjectSlots,
    ).toBe(1);

    const completed = completeSuccessorRecovery(recovering);
    const after = calculateProjectCapacity(completed, content, completed.run.playerLabId);
    expect(after.recoveryMajorProjectSlots).toBe(0);
    expect(after.availableMajorProjectSlots).toBe(before.availableMajorProjectSlots);
  });

  it("defers sealed-archive pressure crossings until recovery custody is discharged", () => {
    const recovering = structuredClone(
      retirePreparedCandidate("full-archive"),
    ) as DeepMutable<GameState>;
    if (recovering.endgame.stage !== "recovery") {
      throw new Error("Recovery fixture missing");
    }
    const modelId = recovering.endgame.retiredModelId;
    const artifact = recovering.models[modelId]?.candidateArtifact;
    if (artifact === undefined) throw new Error("Archived artifact missing");
    artifact.hazardPressure = artifact.incidentThreshold + 10;
    const tx = createTransaction(recovering);
    advanceLatentCandidateHazards(tx, alwaysFail);
    const deferred = tx.commit({ description: "defer archive crossing" }).state;
    expect(deferred.models[modelId]?.candidateArtifact).toMatchObject({
      lifecycle: "verified-isolated-archive",
      retirementVerification: "verified",
    });
    expect(deferred.models[modelId]?.candidateArtifact?.activeIncident).toBeUndefined();
    expect(
      deferred.models[modelId]?.candidateArtifact?.hazardPressure ?? 0,
    ).toBeGreaterThan(artifact.incidentThreshold);
  });

  it("keeps the first recovery obligation through a second retirement during recovery", () => {
    const { queued, firstModelId, secondModelId } = retireFirstOfTwo();
    // Recovery runs first; the other qualified weights wait in custody and
    // cannot be nominated until it ends.
    expect(queued.endgame).toMatchObject({
      stage: "recovery",
      retiredModelId: firstModelId,
    });
    const waiting = queued.models[secondModelId];
    if (waiting === undefined) throw new Error("Second artifact missing");
    expect(isEligibleProgrammeCandidate(queued, waiting)).toBe(false);
    const firstObligation = queued.endgameHistory.recoveryObligation;
    expect(firstObligation?.retiredModelId).toBe(firstModelId);

    const secondTransmit = createTransaction(queued);
    transmitCandidateRetirement(
      secondTransmit,
      content,
      secondModelId,
      "RETIRE GBT-1",
      alwaysPass,
      {
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "destroy-all-weights",
      },
    );
    const resumed = secondTransmit.commit({
      description: "retire final queued candidate",
    }).state;
    expect(resumed.endgame).toMatchObject({
      stage: "recovery",
      retiredModelId: secondModelId,
    });
    expect(resumed.endgameHistory.recoveryObligation).toMatchObject({
      retiredModelId: secondModelId,
      successorEfficiencyRate: 0.04,
      recoveryStartedAt: firstObligation?.recoveryStartedAt,
    });
    expect(resumed.endgameHistory.recoveryObligation?.recoveryEndsAt ?? 0).toBe(
      (firstObligation?.recoveryEndsAt ?? 0) + 13,
    );
    expect(resumed.endgameHistory.cumulativeCandidateInterventionPressure).toBe(10);
    expect(resumed.labs[resumed.run.playerLabId]?.politics.governmentAttention).toBe(
      Math.min(
        100,
        (queued.labs[queued.run.playerLabId]?.politics.governmentAttention ?? 0) + 10,
      ),
    );
  });

  it("lets the player review and transmit that second retirement", () => {
    const { queued, firstModelId, secondModelId } = retireFirstOfTwo();
    const order = {
      labId: queued.run.playerLabId,
      modelId: secondModelId,
      procedureId: "staged-isolated-shutdown",
      archiveDisposition: "destroy-all-weights",
    } as const;
    const meta = (id: string) => ({
      commandId: `command:second-retirement:${id}` as CommandId,
      expectedTick: queued.run.tick,
      issuedBy: "player" as const,
    });

    const reviewed = applyCommand(queued, content, {
      ...order,
      kind: "configure-candidate-retirement",
      meta: meta("review"),
    }).state;
    // Reviewing a packet for the waiting artifact leaves the recovery alone.
    expect(reviewed.endgame).toEqual(queued.endgame);
    expect(reviewed.endgame).toMatchObject({ retiredModelId: firstModelId });

    const retired = applyCommand(reviewed, content, {
      ...order,
      kind: "transmit-candidate-retirement",
      meta: meta("transmit"),
      confirmationText: "RETIRE GBT-1",
    }).state;
    expect(retired.models[secondModelId]?.accessLevel).toBe(0);
    expect(retired.endgameHistory.candidateRetirementHistory.at(-1)).toMatchObject({
      modelId: secondModelId,
      attemptNumber: 1,
    });
  });

  it("resolves both durable-moratorium outcomes mechanically", () => {
    const successful = structuredClone(
      retirePreparedCandidate("filtered-technical-note"),
    ) as DeepMutable<GameState>;
    if (successful.endgame.stage !== "recovery") throw new Error("Recovery missing");
    successful.run.tick = successful.endgame.recoveryEndsAt;
    successful.run.calendar = calendarFromTick(successful.run.tick);
    const successfulTx = createTransaction(successful);
    choosePostRetirementPath(successfulTx, content, "durable-moratorium", alwaysPass);
    const negotiating = successfulTx.commit({ description: "begin moratorium" }).state;
    if (
      negotiating.endgame.stage !== "recovery" ||
      negotiating.endgame.moratoriumNegotiation === undefined
    ) {
      throw new Error("Negotiation did not begin");
    }
    const successTick = negotiating.endgame.moratoriumNegotiation.resolvesAt;
    const dueSuccess = structuredClone(negotiating) as DeepMutable<GameState>;
    dueSuccess.run.tick = tick(successTick - 1);
    dueSuccess.run.calendar = calendarFromTick(dueSuccess.run.tick);
    const resolutionSuccess = createTransaction(dueSuccess);
    advanceRetirementRecovery(resolutionSuccess, content, alwaysPass);
    resolutionSuccess.update((draft) => {
      draft.run.tick = successTick;
      draft.run.calendar = calendarFromTick(draft.run.tick);
    });
    finaliseEndedRun(resolutionSuccess, content);
    const secured = resolutionSuccess.commit({ description: "secure moratorium" }).state;
    expect(secured.run.status).not.toBe("active");
    expect(secured.run.endingId).toContain("the-long-pause");
    const audit = projectPostRunAudit(secured, content);
    expect(audit.ending.aftermathTimeline[0]?.text).toContain(
      "Every copy of the candidate is gone.",
    );
    expect(audit.causalDecisions.map(({ impactReason }) => impactReason)).toContain(
      "This asked every lab to stop, and put the whole game on their answer.",
    );
    // A lab that destroyed its candidate has no archive to open again.
    const destroyed = structuredClone(secured) as DeepMutable<GameState>;
    const shutDownId =
      destroyed.endgameHistory.candidateRetirementHistory.at(-1)?.modelId;
    const artifact =
      shutDownId === undefined
        ? undefined
        : destroyed.models[shutDownId]?.candidateArtifact;
    if (artifact === undefined) throw new Error("Retired artifact missing");
    artifact.archiveDisposition = "destroy-all-weights";
    const ending = JSON.stringify(projectPostRunAudit(destroyed, content).ending);
    expect(ending).toContain("Every copy of the candidate is gone.");
    expect(ending).not.toMatch(/sealed|confronts the archive|archived/);
    expect(secured.presentationQueue).not.toContainEqual(
      expect.objectContaining({ kind: "moratorium-result" }),
    );

    const failed = structuredClone(
      retirePreparedCandidate("filtered-technical-note"),
    ) as DeepMutable<GameState>;
    if (failed.endgame.stage !== "recovery") throw new Error("Recovery missing");
    failed.run.tick = failed.endgame.recoveryEndsAt;
    failed.run.calendar = calendarFromTick(failed.run.tick);
    const trustBefore = failed.labs[failed.run.playerLabId]?.politics.governmentTrust;
    const attentionBefore =
      failed.labs[failed.run.playerLabId]?.politics.governmentAttention;
    const failedTx = createTransaction(failed);
    choosePostRetirementPath(failedTx, content, "durable-moratorium", alwaysFail);
    const failedNegotiating = failedTx.commit({
      description: "begin failed moratorium",
    }).state;
    if (
      failedNegotiating.endgame.stage !== "recovery" ||
      failedNegotiating.endgame.moratoriumNegotiation === undefined
    ) {
      throw new Error("Failed negotiation did not begin");
    }
    const dueFailure = structuredClone(failedNegotiating) as DeepMutable<GameState>;
    const failureTick = failedNegotiating.endgame.moratoriumNegotiation.resolvesAt;
    dueFailure.run.tick = tick(failureTick - 1);
    dueFailure.run.calendar = calendarFromTick(dueFailure.run.tick);
    const resolutionFailure = createTransaction(dueFailure);
    advanceRetirementRecovery(resolutionFailure, content, alwaysFail);
    resolutionFailure.update((draft) => {
      draft.run.tick = failureTick;
      draft.run.calendar = calendarFromTick(failureTick);
    });
    const continued = resolutionFailure.commit({ description: "fail moratorium" }).state;
    expect(continued.run.status).toBe("active");
    expect(continued.endgame).toEqual({ stage: "inactive" });
    expect(continued.labs[continued.run.playerLabId]?.politics.governmentTrust).toBe(
      Math.max(0, (trustBefore ?? 0) - 8),
    );
    expect(continued.labs[continued.run.playerLabId]?.politics.governmentAttention).toBe(
      Math.min(100, (attentionBefore ?? 0) + 10),
    );
    expect(continued.presentationQueue).toContainEqual(
      expect.objectContaining({
        kind: "moratorium-result",
        attention: "modal",
        resultId: "moratorium-failed",
        modelId:
          failedNegotiating.endgame.stage === "recovery"
            ? failedNegotiating.endgame.retiredModelId
            : undefined,
        archiveDisposition: "filtered-technical-note",
      }),
    );
    const advanced = advanceOneTick(continued, content).state;
    expect(advanced.run.tick).toBe(continued.run.tick + 1);
    expect(advanced.presentationQueue).toContainEqual(
      expect.objectContaining({
        kind: "moratorium-result",
        resultId: "moratorium-failed",
      }),
    );
  });

  it("resolves a failed moratorium chosen mid-recovery exactly once", () => {
    const recovering = retirePreparedCandidate("filtered-technical-note");
    const choose = createTransaction(recovering);
    choosePostRetirementPath(choose, content, "durable-moratorium", alwaysFail);
    const negotiating = choose.commit({ description: "begin early moratorium" }).state;
    if (
      negotiating.endgame.stage !== "recovery" ||
      negotiating.endgame.moratoriumNegotiation === undefined
    ) {
      throw new Error("Negotiation did not begin");
    }
    const failureTick = negotiating.endgame.moratoriumNegotiation.resolvesAt;
    expect(failureTick).toBeLessThan(negotiating.endgame.recoveryEndsAt);
    const trustBefore =
      negotiating.labs[negotiating.run.playerLabId]?.politics.governmentTrust ?? 0;

    let state: GameState = negotiating;
    for (let week: number = state.run.tick; week < failureTick + 3; week += 1) {
      const due = structuredClone(state) as DeepMutable<GameState>;
      due.run.tick = tick(week);
      due.run.calendar = calendarFromTick(due.run.tick);
      const tx = createTransaction(due);
      advanceRetirementRecovery(tx, content, alwaysFail);
      state = tx.commit({ description: `advance week ${String(week)}` }).state;
    }

    expect(state.endgame.stage).toBe("recovery");
    expect(
      state.presentationQueue.filter((item) => item.kind === "moratorium-result"),
    ).toHaveLength(1);
    expect(state.labs[state.run.playerLabId]?.politics.governmentTrust).toBe(
      Math.max(0, trustBefore - 8),
    );
  });

  it("advances recovery across both weekly phase boundaries", () => {
    const recovering = retirePreparedCandidate("filtered-technical-note");
    const choose = createTransaction(recovering);
    choosePostRetirementPath(choose, content, "successor-programme", alwaysPass);
    const chosen = choose.commit({ description: "choose successor programme" }).state;
    if (chosen.endgame.stage !== "recovery") throw new Error("Recovery fixture missing");
    const retiredModelId = chosen.endgame.retiredModelId;

    const beforeSupervision = structuredClone(chosen) as DeepMutable<GameState>;
    beforeSupervision.run.tick = tick(chosen.endgame.quarantineEndsAt - 1);
    beforeSupervision.run.calendar = calendarFromTick(beforeSupervision.run.tick);
    const supervision = createTransaction(beforeSupervision);
    advanceRetirementRecovery(supervision, content);
    const supervised = supervision.commit({ description: "cross quarantine boundary" });
    expect(supervised.state.endgame.stage).toBe("recovery");
    expect(supervised.domainEvents).toContainEqual({
      kind: "candidate-retirement-recovery-phase-changed",
      modelId: retiredModelId,
      phase: "supervised-rebuild",
    });

    if (supervised.state.endgame.stage !== "recovery") {
      throw new Error("Supervised recovery disappeared");
    }
    const beforeCompletion = structuredClone(supervised.state) as DeepMutable<GameState>;
    beforeCompletion.run.tick = tick(supervised.state.endgame.recoveryEndsAt - 1);
    beforeCompletion.run.calendar = calendarFromTick(beforeCompletion.run.tick);
    const completion = createTransaction(beforeCompletion);
    advanceRetirementRecovery(completion, content);
    const completed = completion.commit({ description: "cross recovery boundary" });
    expect(completed.state.endgame).toEqual({ stage: "inactive" });
    expect(completed.state.endgameHistory.recoveryObligation).toBeUndefined();
    expect(completed.state.endgameHistory.closedCrises).toMatchObject([
      { outcome: "retired", closedAt: supervised.state.endgame.recoveryEndsAt },
    ]);
    expect(
      calculateProjectCapacity(completed.state, content, completed.state.run.playerLabId)
        .recoveryMajorProjectSlots,
    ).toBe(0);
    expect(completed.domainEvents).toContainEqual({
      kind: "candidate-retirement-recovery-completed",
      modelId: retiredModelId,
    });
  });

  it("does not count a model that was never nominated as an earlier nomination", () => {
    const { state, spareId, keptId } = twoOnTheList();
    const recovering = shutDown(shutDown(state, spareId), keptId);
    expect(recovering.endgame.stage).toBe("recovery");
    expect(nominatedCrises(recovering)).toEqual([]);
    expect(() => validateGameState(recovering)).not.toThrow();

    const choose = createTransaction(recovering);
    choosePostRetirementPath(choose, content, "successor-programme", alwaysPass);
    const late = structuredClone(
      choose.commit({ description: "choose successor programme" }).state,
    ) as DeepMutable<GameState>;
    if (late.endgame.stage !== "recovery") throw new Error("Recovery fixture missing");
    late.run.tick = tick(late.endgame.recoveryEndsAt - 1);
    late.run.calendar = calendarFromTick(late.run.tick);
    const completion = createTransaction(late);
    advanceRetirementRecovery(completion, content);
    const { state: over } = completion.commit({ description: "recovery is over" });
    expect(() => validateGameState(over)).not.toThrow();
    expect(over.endgameHistory.closedCrises).toMatchObject([
      { candidateModelId: keptId, outcome: "retired", beforeNomination: true },
    ]);
    expect(earlierNominations(over)).toBe(0);

    // The same shutdown after a nomination was a crisis, and still counts as one.
    const nominated = retirePreparedCandidate("filtered-technical-note");
    expect(nominatedCrises(nominated)).toHaveLength(1);
    expect(nominated.endgameHistory.recoveryObligation).not.toHaveProperty(
      "beforeNomination",
    );
  });

  it("keeps new qualifying weights in custody until recovery ends", () => {
    const recovering = structuredClone(
      retirePreparedCandidate("filtered-technical-note"),
    ) as DeepMutable<GameState>;
    if (recovering.endgame.stage !== "recovery") {
      throw new Error("Recovery fixture missing");
    }
    const retiredModelId = recovering.endgame.retiredModelId;
    const retired = recovering.models[retiredModelId];
    const lab = recovering.labs[recovering.run.playerLabId];
    if (retired?.candidateArtifact === undefined || lab === undefined) {
      throw new Error("Recovery artifact missing");
    }
    const successorId = "run:model:player:recovery-successor" as ModelId;
    const successor = structuredClone(retired);
    successor.id = successorId;
    successor.displayName = "GBT-1";
    successor.flags = {};
    const successorArtifact = successor.candidateArtifact;
    if (successorArtifact === undefined) throw new Error("Successor artifact missing");
    successorArtifact.modelId = successorId;
    successorArtifact.lifecycle = "capability-qualified-latent-candidate";
    successorArtifact.retirementVerification = "not-attempted";
    successorArtifact.retirementAttemptCount = 0;
    successorArtifact.incidentThresholdKey = describeRandomKey(
      randomKey(
        "candidate-hazard-v1",
        recovering.engineRulesVersion,
        recovering.run.seed,
        successorId,
        String(successorArtifact.incidentEpoch),
        "threshold",
      ),
    );
    successorArtifact.hazardPressure = successorArtifact.incidentThreshold + 1;
    delete successorArtifact.archiveDisposition;
    delete successorArtifact.activeIncident;
    recovering.models[successorId] = successor;
    lab.models.modelIds.push(successorId);
    lab.models.currentModelId = successorId;

    const detect = createTransaction(recovering);
    detectAndEnterDeploymentCrisis(detect);
    const held = detect.commit({ description: "detect during recovery" }).state;
    // The approved rules bar any candidacy during the 26-week recovery.
    expect(held.endgame).toMatchObject({ stage: "recovery", retiredModelId });
    expect(held.endgameHistory.recoveryObligation?.retiredModelId).toBe(retiredModelId);

    // The waiting weights can still raise an alarm without ending recovery.
    const alarm = createTransaction(held);
    expect(
      resolveCandidatePressureCrossing(
        alarm,
        successorId,
        "weekly-pressure",
        oracleWithDraw(() => 0.5),
      ),
    ).toBe(true);
    const alarmed = alarm.commit({ description: "alarm during recovery" }).state;
    expect(alarmed.endgame).toMatchObject({ stage: "recovery", retiredModelId });
    expect(alarmed.models[successorId]?.candidateArtifact?.lifecycle).toBe(
      "active-hazard",
    );

    // Once recovery is discharged, qualified weights may be nominated again.
    const discharged = structuredClone(held) as DeepMutable<GameState>;
    delete discharged.endgameHistory.recoveryObligation;
    discharged.endgame = { stage: "inactive" };
    const reopened = createTransaction(discharged);
    detectAndEnterDeploymentCrisis(reopened);
    expect(
      reopened.commit({ description: "detect after recovery" }).state.endgame,
    ).toMatchObject({ stage: "candidate-activation", eligibleModelIds: [successorId] });
  });

  it("resumes a recovery obligation left behind by a closed crisis", () => {
    const orphaned = structuredClone(
      retirePreparedCandidate("filtered-technical-note"),
    ) as DeepMutable<GameState>;
    if (orphaned.endgame.stage !== "recovery")
      throw new Error("Recovery fixture missing");
    const retiredModelId = orphaned.endgame.retiredModelId;
    orphaned.endgame = { stage: "inactive" };
    const advanced = advanceOneTick(orphaned, content).state;
    expect(advanced.endgame).toMatchObject({ stage: "recovery", retiredModelId });
  });

  it("keeps hard-cut surprise and staged verification as non-dominating tradeoffs", () => {
    const state = preparedCandidate("genuine");
    const modelId = candidateId(state);
    const completeAttempt = oracleWithDraw((key) =>
      key.segments.at(-1) === "cooperation" ? 0.999 : 0,
    );
    for (const disposition of [
      "destroy-all-weights",
      "filtered-technical-note",
      "full-archive",
    ] as const) {
      const immediate = resolveRetirementGates(
        state,
        modelId,
        "immediate-hard-cut",
        disposition,
        1,
        completeAttempt,
      );
      const isolated = resolveRetirementGates(
        state,
        modelId,
        "staged-isolated-shutdown",
        disposition,
        1,
        completeAttempt,
      );
      expect(immediate.containment).toBeDefined();
      expect(isolated.containment).toBeDefined();
      expect(immediate.verification).toBeDefined();
      expect(isolated.verification).toBeDefined();
      expect(
        (immediate.containment?.strength ?? 0) - (immediate.containment?.difficulty ?? 0),
      ).toBeGreaterThan(
        (isolated.containment?.strength ?? 0) - (isolated.containment?.difficulty ?? 0),
      );
      expect(isolated.cooperation.strength ?? 0).toBeGreaterThan(
        immediate.cooperation.strength ?? 0,
      );
      const immediateVerificationProcedure = immediate.verification?.visibleFactors.find(
        (factor) => factor.id === "procedure",
      )?.value;
      const isolatedVerificationProcedure = isolated.verification?.visibleFactors.find(
        (factor) => factor.id === "procedure",
      )?.value;
      expect(isolatedVerificationProcedure ?? 0).toBeGreaterThan(
        immediateVerificationProcedure ?? 0,
      );
    }
  });

  it("shows prepared crisis defence in the retirement containment audit", () => {
    const prepared = structuredClone(
      preparedCandidate("genuine"),
    ) as DeepMutable<GameState>;
    if (prepared.endgame.stage !== "confirmation") {
      throw new Error("Prepared state lost its confirmation crisis");
    }
    prepared.endgame.evidence.defenceBonus = 9;
    const modelId = candidateId(prepared);
    const resisted = oracleWithDraw((key) =>
      key.segments.at(-1) === "cooperation" ? 0.999 : 0,
    );
    const withPreparation = resolveRetirementGates(
      prepared,
      modelId,
      "staged-isolated-shutdown",
      "full-archive",
      1,
      resisted,
    );

    expect(
      withPreparation.containment?.visibleFactors.find(
        (factor) => factor.id === "crisis-defence-bonus",
      ),
    ).toMatchObject({ label: "Prepared crisis defence", value: 9 });

    const withoutPreparation = structuredClone(prepared);
    if (withoutPreparation.endgame.stage !== "confirmation") {
      throw new Error("Prepared state lost its confirmation crisis");
    }
    withoutPreparation.endgame.evidence.defenceBonus = 0;
    const baseline = resolveRetirementGates(
      withoutPreparation,
      modelId,
      "staged-isolated-shutdown",
      "full-archive",
      1,
      resisted,
    );
    expect(
      (withPreparation.containment?.strength ?? 0) -
        (baseline.containment?.strength ?? 0),
    ).toBe(9);
  });
});
