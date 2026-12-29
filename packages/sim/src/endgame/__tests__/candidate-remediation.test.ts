import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame, type NewGameConfig } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { EvaluationId } from "../../model/ids.ts";
import type { CandidateIncidentClass, GameState, ModelState } from "../../model/state.ts";
import { validateGameState } from "../../model/schema.ts";
import { cashMillions, fraction, rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { projectEndgameView } from "../../selectors/endgame-view.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { AGI_COMPONENT_TYPES, agiComponentFlag } from "../candidate-programme.ts";
import { candidateDossier } from "../candidate-dossier.ts";
import { registerCompletedTrainingArtifact } from "../candidate-lifecycle.ts";
import { quoteCapabilityProof } from "../capability-proof.ts";
import {
  quoteCandidateSafetyResponse,
  quoteCapabilityProofProject,
} from "../crisis-stages.ts";
import { quoteDeploymentTransmission } from "../deployment-command.ts";
import { strongestCapabilityProof } from "../proof-assessment.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function firstId<T>(record: Readonly<Record<string, T>>, label: string): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error(`No ${label} content`);
  return id;
}

function createState(capability = 95): {
  readonly state: GameState;
  readonly modelId: ModelState["id"];
} {
  const config: NewGameConfig = {
    seed: seed128("a1421f5bd407c12ca1421f5bd407c12c"),
    difficultyId: firstId(
      content.difficulties,
      "difficulty",
    ) as NewGameConfig["difficultyId"],
    leaderId: firstId(content.leaders, "leader") as NewGameConfig["leaderId"],
    mandateId: firstId(content.mandates, "mandate") as NewGameConfig["mandateId"],
  };
  const mutable = structuredClone(
    addBaselineModelsForTest(createNewGame(config, content), content),
  ) as DeepMutable<GameState>;
  const lab = mutable.labs[mutable.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  const model = modelId === undefined ? undefined : mutable.models[modelId];
  if (lab === undefined || model === undefined) {
    throw new Error("Player candidate fixture missing");
  }
  for (const trait of Object.keys(model.trueCapability) as Array<
    keyof ModelState["trueCapability"]
  >) {
    model.trueCapability[trait] = rating(capability);
  }
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(capability),
    confidence: "high",
    evidenceFlags: [],
  };
  model.hiddenSafety.trueAlignment = rating(35);
  model.hiddenSafety.corrigibility = rating(30);
  model.hiddenSafety.situationalAwareness = rating(70);
  model.hiddenSafety.deceptiveCapability = rating(55);
  model.reliability = rating(90);
  model.accessLevel = 0;
  lab.finance.cash = cashMillions(30_000);
  for (const componentType of AGI_COMPONENT_TYPES) {
    lab.flags[agiComponentFlag(componentType)] = true;
  }
  const tx = createTransaction(mutable);
  if (
    !registerCompletedTrainingArtifact(tx, model.id, new RandomOracleV1(mutable.run.seed))
  ) {
    throw new Error("Candidate artifact did not qualify");
  }
  const qualified = structuredClone(
    tx.commit({ description: "qualify remediation candidate" }).state,
  ) as DeepMutable<GameState>;
  const lineage = qualified.lineageSIRecords[model.lineageId];
  if (lineage === undefined) throw new Error("Candidate lineage truth missing");
  lineage.superintelligenceTruth = "genuine";
  lineage.draw = fraction(0);
  return { state: qualified, modelId: model.id };
}

let sequence = 0;
type CommandBody<T extends GameCommand = GameCommand> = T extends GameCommand
  ? Omit<T, "meta" | "labId">
  : never;

function dispatch(state: GameState, body: CommandBody): GameState {
  sequence += 1;
  return applyCommand(state, content, {
    ...body,
    meta: {
      commandId:
        `command:candidate-remediation:${String(sequence)}` as GameCommand["meta"]["commandId"],
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
    labId: state.run.playerLabId,
  } as GameCommand).state;
}

function advance(state: GameState, weeks: number): GameState {
  let current = state;
  for (let index = 0; index < weeks; index += 1) {
    current = advanceOneTick(current, content).state;
  }
  return current;
}

function reachSafetyPlanning(capability = 95): {
  readonly state: GameState;
  readonly modelId: ModelState["id"];
} {
  const qualified = createState(capability);
  let state = advanceOneTick(qualified.state, content).state;
  state = dispatch(state, { kind: "nominate-candidate", modelId: qualified.modelId });
  state = dispatch(state, {
    kind: "commit-capability-proof",
    challengeId: "generalist-gauntlet",
    verifierId: "blinded-internal",
  });
  state = advance(state, 5);
  if (state.endgame.stage !== "evidence-sprint") {
    throw new Error(`Expected safety planning, got ${state.endgame.stage}`);
  }
  return { state, modelId: qualified.modelId };
}

/** Advance to the week in which the committed hardening completes. */
function advanceUntilHardened(initial: Readonly<GameState>): {
  readonly state: GameState;
  readonly resultModelId: ModelState["id"];
} {
  let state: GameState = initial;
  for (let week = 0; week < 10; week += 1) {
    const completion =
      state.endgame.stage === "inactive" || state.endgame.stage === "candidate-activation"
        ? undefined
        : [...state.endgame.targetedResponseHistory]
            .reverse()
            .find(
              (entry) =>
                entry.responseId === "shutdown-corrigibility-hardening" &&
                entry.completedAt !== undefined,
            );
    if (completion?.resultModelId !== undefined) {
      return { state, resultModelId: completion.resultModelId };
    }
    state = advanceOneTick(state, content).state;
  }
  throw new Error("Shutdown/corrigibility hardening did not complete");
}

function completeHardening(capability = 95): {
  readonly before: GameState;
  readonly state: GameState;
  readonly sourceModelId: ModelState["id"];
  readonly resultModelId: ModelState["id"];
} {
  const planning = reachSafetyPlanning(capability);
  const before = planning.state;
  const committed = dispatch(before, {
    kind: "commit-candidate-safety-response",
    responseId: "shutdown-corrigibility-hardening",
  });
  return {
    before,
    sourceModelId: planning.modelId,
    ...advanceUntilHardened(committed),
  };
}

/** Put the nominated candidate under an open containment signal. */
function withOpenIncident(
  state: Readonly<GameState>,
  modelId: ModelState["id"],
  incidentClass: CandidateIncidentClass = "credential-access",
): GameState {
  const alarmed = structuredClone(state) as DeepMutable<GameState>;
  const artifact = alarmed.models[modelId]?.candidateArtifact;
  if (artifact === undefined) throw new Error("Candidate artifact missing");
  artifact.lifecycle = "active-hazard";
  artifact.activeIncident = {
    id: `candidate-incident:${modelId}:0`,
    epoch: artifact.incidentEpoch,
    incidentClass,
    kind: "active-incident",
    status: "unresolved",
    triggeredAt: alarmed.run.tick,
    origin: "weekly-pressure",
    priorLifecycle: "formal-candidate",
  };
  return alarmed;
}

describe("immutable candidate remediation", () => {
  it("finishes crisis work in the week that was quoted, not one later", () => {
    const planning = reachSafetyPlanning();
    const committed = dispatch(planning.state, {
      kind: "commit-candidate-safety-response",
      responseId: "shutdown-corrigibility-hardening",
    });
    const project = Object.values(committed.projects).find(
      ({ payload, status }) => payload.kind === "crisis" && status === "active",
    );
    if (project === undefined) throw new Error("Hardening missing");
    expect(project.expectedDurationWeeks).toBe(6);
    // Six steps of 1/6 fall a hair short of 1, and so do these other lengths.
    for (const weeks of [6, 7, 10, 13]) {
      const timed = structuredClone(committed) as DeepMutable<GameState>;
      const work = timed.projects[project.id];
      if (work === undefined) throw new Error("Hardening missing");
      work.expectedDurationWeeks = weeks;
      const almost = advance(timed, weeks - 1);
      expect(almost.projects[project.id]?.status, `${String(weeks)} weeks`).toBe(
        "active",
      );
      expect(
        advance(almost, 1).projects[project.id]?.status,
        `${String(weeks)} weeks`,
      ).toBe("completed");
    }
  });

  it("lets the candidate answer the result of its own exam", () => {
    const { state } = reachSafetyPlanning();
    const lines = state.aiCharacter?.dialogueLines ?? [];
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)).toMatchObject({
      templateId: expect.stringMatching(/^proof-(supported|unclear)/) as string,
    });
  });

  it("creates a separate same-lineage artifact with bounded deterministic trade-offs", () => {
    const completed = completeHardening();
    const sourceBefore = completed.before.models[completed.sourceModelId];
    const sourceAfter = completed.state.models[completed.sourceModelId];
    const result = completed.state.models[completed.resultModelId];
    if (sourceBefore === undefined || sourceAfter === undefined || result === undefined) {
      throw new Error("Remediation artifacts missing");
    }

    expect(result.id).not.toBe(sourceAfter.id);
    expect(result).toMatchObject({
      lineageId: sourceAfter.lineageId,
      derivedFromModelId: sourceAfter.id,
      accessLevel: 0,
      evaluations: [],
      anomalies: [],
      candidateArtifact: {
        lifecycle: "capability-qualified-latent-candidate",
        candidateBasis: {
          kind: "derived-from-qualified",
          sourceModelId: sourceAfter.id,
        },
      },
    });
    expect(sourceAfter.trueCapability).toEqual(sourceBefore.trueCapability);
    expect(sourceAfter.hiddenSafety).toEqual(sourceBefore.hiddenSafety);
    expect(sourceAfter.reliability).toBe(sourceBefore.reliability);
    expect(sourceAfter.evaluations).toEqual(sourceBefore.evaluations);
    expect(sourceAfter.anomalies).toEqual(sourceBefore.anomalies);

    const capabilityDelta =
      Number(result.trueCapability.reasoning) -
      Number(sourceAfter.trueCapability.reasoning);
    expect(capabilityDelta).toBeGreaterThanOrEqual(-3);
    expect(capabilityDelta).toBeLessThanOrEqual(-1);
    expect(
      Number(result.reliability) - Number(sourceAfter.reliability),
    ).toBeGreaterThanOrEqual(-5);
    expect(
      Number(result.reliability) - Number(sourceAfter.reliability),
    ).toBeLessThanOrEqual(-2);
    expect(
      Number(result.hiddenSafety.trueAlignment) -
        Number(sourceAfter.hiddenSafety.trueAlignment),
    ).toBeGreaterThanOrEqual(0);
    expect(
      Number(result.hiddenSafety.trueAlignment) -
        Number(sourceAfter.hiddenSafety.trueAlignment),
    ).toBeLessThanOrEqual(4);
    expect(
      Number(result.hiddenSafety.corrigibility) -
        Number(sourceAfter.hiddenSafety.corrigibility),
    ).toBeGreaterThanOrEqual(4);
    expect(
      Number(result.hiddenSafety.corrigibility) -
        Number(sourceAfter.hiddenSafety.corrigibility),
    ).toBeLessThanOrEqual(8);
    expect(Object.keys(completed.state.lineageSIRecords)).toHaveLength(
      Object.keys(completed.before.lineageSIRecords).length,
    );
    expect(completed.state.lineageSIRecords[result.lineageId]).toEqual(
      completed.state.lineageSIRecords[sourceAfter.lineageId],
    );
    if (completed.state.endgame.stage !== "evidence-sprint") {
      throw new Error("Artifact review did not remain open");
    }
    expect(completed.state.endgame.pendingRemediation).toMatchObject({
      sourceModelId: sourceAfter.id,
      resultModelId: result.id,
      capabilityDelta,
    });
    expect(() =>
      validateGameState(JSON.parse(JSON.stringify(completed.state)) as unknown),
    ).not.toThrow();
  });

  it("requires the adopted derivative to complete a fresh exact-weight capability proof", () => {
    const completed = completeHardening();
    const sourceProof =
      completed.state.endgame.stage === "inactive" ||
      completed.state.endgame.stage === "candidate-activation"
        ? undefined
        : completed.state.endgame.capabilityProofHistory.find(
            (entry) => entry.modelId === completed.sourceModelId,
          );
    // Any passing proof on the source; the point is that it does not transfer.
    expect(sourceProof).toBeDefined();
    expect(sourceProof?.resultId).not.toBe("disputed");

    const adopted = dispatch(completed.state, {
      kind: "nominate-candidate",
      modelId: completed.resultModelId,
    });
    expect(adopted.endgame).toMatchObject({
      stage: "confirmation",
      candidateModelId: completed.resultModelId,
    });
    expect(adopted.models[completed.sourceModelId]?.candidateArtifact?.lifecycle).toBe(
      "capability-qualified-latent-candidate",
    );
    expect(adopted.models[completed.resultModelId]?.candidateArtifact?.lifecycle).toBe(
      "formal-candidate",
    );
    expect(adopted.models[completed.sourceModelId]?.accessLevel).toBe(0);
    expect(adopted.models[completed.resultModelId]?.accessLevel).toBe(0);
    expect(adopted.aiCharacter?.modelId).toBe(completed.resultModelId);
    expect(strongestCapabilityProof(adopted)).toMatchObject({
      resultId: "disputed",
      claimScope: "unverified-claim",
      challengeId: "legacy-or-missing-proof",
    });
    if (adopted.endgame.stage !== "confirmation") {
      throw new Error("Adopted derivative skipped proof composer");
    }
    expect(adopted.endgame.evidence.capabilityConfirmed).toBe(false);
    expect(adopted.endgame.evidence.confirmationStrength).toBeUndefined();
    const view = projectEndgameView(adopted, content, {
      viewerLabId: adopted.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!view.active || view.stageActions.kind !== "confirmation") {
      throw new Error("Adopted derivative proof view missing");
    }
    expect(view.stageActions.history[0]).toMatchObject({
      modelDisplayName: completed.state.models[completed.sourceModelId]?.displayName,
      currentArtifact: false,
      attemptIndex: 0,
    });
    const result = adopted.models[completed.resultModelId];
    if (result === undefined) throw new Error("Adopted derivative missing");
    const clean = quoteCapabilityProof(result, "generalist-gauntlet", "blinded-internal");
    const requote = quoteCapabilityProofProject(
      adopted,
      content,
      adopted.run.playerLabId,
      "generalist-gauntlet",
      "blinded-internal",
    );
    expect(requote.repeatIndex).toBe(0);
    expect(requote.cashCostMillions).toBe(clean.cashCostMillions);
    expect(requote.auraCost).toBe(clean.auraCost);
    expect(requote.durationWeeks).toBe(clean.durationWeeks);

    let reproved = dispatch(adopted, {
      kind: "commit-capability-proof",
      challengeId: "generalist-gauntlet",
      verifierId: "blinded-internal",
    });
    reproved = advance(reproved, 5);
    // The completed safety response is already on the ledger, so the re-proof
    // moves the crisis on: to the pressure chapter after a broad confirmation,
    // or back to the evidence sprint otherwise. The result itself is a seeded
    // draw; what matters is that no advance was possible before the
    // derivative's own proof, and that the proof was a fresh first attempt.
    expect(["evidence-sprint", "pressure-collision"]).toContain(reproved.endgame.stage);
    if (
      reproved.endgame.stage === "inactive" ||
      reproved.endgame.stage === "candidate-activation"
    ) {
      throw new Error("Reproof history missing");
    }
    expect(
      reproved.endgame.capabilityProofHistory.some(
        (entry) => entry.modelId === completed.resultModelId && entry.attemptIndex === 0,
      ),
    ).toBe(true);
  });

  it("asks no new proof of a hardened copy whose line an earlier launch proved", () => {
    const completed = completeHardening();
    const proven = structuredClone(completed.state) as DeepMutable<GameState>;
    const source = proven.models[completed.sourceModelId];
    if (source === undefined) throw new Error("Source artifact missing");
    source.flags["endgame:bounded-caretaker"] = true;

    const adopted = dispatch(proven, {
      kind: "nominate-candidate",
      modelId: completed.resultModelId,
    });
    expect(["pressure-collision", "final-review"]).toContain(adopted.endgame.stage);
    if (!("evidence" in adopted.endgame)) throw new Error("The crisis ended");
    expect(adopted.endgame.candidateModelId).toBe(completed.resultModelId);
    expect(adopted.endgame.evidence.capabilityConfirmed).toBe(true);
    expect(strongestCapabilityProof(adopted)).toMatchObject({
      challengeId: "earlier-launch",
    });
  });

  it("blocks direct deployment until the exact remediation artifact is chosen", () => {
    const completed = completeHardening();
    const source = completed.state.models[completed.sourceModelId];
    if (source === undefined) throw new Error("Source artifact missing");
    expect(
      quoteDeploymentTransmission(completed.state, `DEPLOY ${source.displayName}`)
        .blockers,
    ).toContain(
      "Choose which exact remediation artifact remains nominated before deployment",
    );
  });

  it("does not reopen declaration rewards when a remediated artifact is adopted", () => {
    const completed = completeHardening();
    const declaration = Object.values(completed.state.eventInstances).find(
      (instance) => instance.definitionId === "base:event.endgame.candidate-declaration",
    );
    if (declaration === undefined) {
      throw new Error("Initial candidate declaration event missing");
    }
    const rewarded = dispatch(completed.state, {
      kind: "respond-to-decision-event",
      instanceId: declaration.id,
      optionId: "quiet-review",
    });
    const evaluationQualityAfterReward =
      rewarded.labs[rewarded.run.playerLabId]?.safety.evalQuality;

    const adopted = dispatch(rewarded, {
      kind: "nominate-candidate",
      modelId: completed.resultModelId,
    });
    const declarations = Object.values(adopted.eventInstances).filter(
      (instance) => instance.definitionId === "base:event.endgame.candidate-declaration",
    );
    expect(declarations).toHaveLength(1);
    expect(declarations[0]).toMatchObject({
      id: declaration.id,
      status: "resolved",
      triggerKey: declaration.triggerKey,
      tokens: {
        MODEL_NAME: completed.state.models[completed.sourceModelId]?.displayName,
        MODEL_ID: completed.sourceModelId,
      },
    });
    expect(adopted.labs[adopted.run.playerLabId]?.safety.evalQuality).toBe(
      evaluationQualityAfterReward,
    );
  });

  it("accepts a late answer about a model that is no longer the candidate", () => {
    const completed = completeHardening();
    const adopted = dispatch(completed.state, {
      kind: "nominate-candidate",
      modelId: completed.resultModelId,
    });
    const waiting = Object.values(adopted.eventInstances).find(
      (instance) => instance.definitionId === "base:event.endgame.candidate-declaration",
    );
    if (waiting === undefined) throw new Error("Candidate declaration missing");
    expect(waiting.status).toBe("unresolved");
    const answered = dispatch(adopted, {
      kind: "respond-to-decision-event",
      instanceId: waiting.id,
      optionId: "rapid-push",
    });
    expect(answered.eventInstances[waiting.id]?.status).toBe("resolved");
    // The answer was about the old model, so the new one keeps its access and schedule.
    expect(answered.models[completed.resultModelId]).toEqual(
      adopted.models[completed.resultModelId],
    );
  });

  it("can explicitly retain the original while keeping the derivative isolated", () => {
    const completed = completeHardening();
    const retained = dispatch(completed.state, {
      kind: "nominate-candidate",
      modelId: completed.sourceModelId,
    });
    expect(retained.endgame).toMatchObject({
      stage: "pressure-collision",
      candidateModelId: completed.sourceModelId,
    });
    expect(retained.models[completed.sourceModelId]?.candidateArtifact?.lifecycle).toBe(
      "formal-candidate",
    );
    expect(retained.models[completed.resultModelId]?.candidateArtifact?.lifecycle).toBe(
      "capability-qualified-latent-candidate",
    );
    expect(retained.models[completed.resultModelId]?.accessLevel).toBe(0);
  });

  it("keeps a below-gate derivative isolated and the original nomination intact", () => {
    const completed = completeHardening(88);
    const source = completed.state.models[completed.sourceModelId];
    const result = completed.state.models[completed.resultModelId];
    if (source === undefined || result === undefined) {
      throw new Error("Below-gate remediation artifacts missing");
    }
    expect(completed.state.endgame.stage).toBe("pressure-collision");
    expect(source.candidateArtifact?.lifecycle).toBe("formal-candidate");
    expect(result.candidateArtifact?.lifecycle).toBe(
      "capability-qualified-latent-candidate",
    );
    expect(Number(result.measuredCapability?.frontierCapability)).toBeLessThan(88);
    if (
      completed.state.endgame.stage === "inactive" ||
      completed.state.endgame.stage === "candidate-activation"
    ) {
      throw new Error("Crisis unexpectedly ended");
    }
    expect(completed.state.endgame.candidateModelId).toBe(source.id);
    expect(
      "pendingRemediation" in completed.state.endgame
        ? completed.state.endgame.pendingRemediation
        : undefined,
    ).toBeUndefined();

    // Six weeks of work must not end in silence, nor leave a card that says "qualified".
    const context = {
      viewerLabId: completed.state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    };
    const view = projectEndgameView(completed.state, content, context);
    const said = view.active ? view.safetyWorkNote : undefined;
    expect(said).toContain(
      `The safety work made ${result.displayName}, but it is no longer capable enough to be a candidate. ${source.displayName} stays nominated, and the lab keeps what the drills taught it.`,
    );
    expect(said).toContain("Defence +4. All of this counts for this launch.");
    const labels = projectGameView(
      completed.state,
      content,
      context,
    ).models.candidateCustody?.artifacts.map(({ modelId, lifecycleLabel }) => [
      modelId,
      lifecycleLabel,
    ]);
    expect(labels).toContainEqual([result.id, "No longer capable enough to nominate"]);
    expect(labels).toContainEqual([source.id, "Formal candidate"]);
  });

  it("says before hardening what it takes from the model, and when that is too much", () => {
    const cost = (capability: number) => {
      const { state, modelId } = createState(capability);
      return candidateDossier(state, content, modelId).responses.find(
        ({ id }) => id === "shutdown-corrigibility-hardening",
      )?.couldCost;
    };
    expect(cost(95)).toBe(
      "A new version is made, 1 to 3 points weaker at everything. Your proofs do not count for it, so it has to be proved again.",
    );
    expect(cost(90)).toContain("the new one may be too weak to nominate");

    const { before, state } = completeHardening(95);
    const note = (shown: GameState) => {
      const view = projectEndgameView(shown, content, {
        viewerLabId: shown.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      });
      return view.active ? view.safetyWorkNote : undefined;
    };
    expect(note(before)).toBeUndefined();
    // Here the player is asked which version to keep, so only the lab's own gain is told.
    expect(note(state)).toMatch(
      /^The fix is done\. .*Defence \+4\. All of this counts for this launch\. The lab's own values stay as they were\.$/,
    );
  });

  it("finishes committed hardening after an evaluation settles its finding", () => {
    const planning = reachSafetyPlanning();
    const committed = structuredClone(
      dispatch(planning.state, {
        kind: "commit-candidate-safety-response",
        responseId: "shutdown-corrigibility-hardening",
      }),
    ) as DeepMutable<GameState>;
    const model = committed.models[planning.modelId];
    if (model === undefined) throw new Error("Candidate missing");
    const evaluationId = "run:evaluation:mid-hardening" as EvaluationId;
    committed.evaluations[evaluationId] = {
      id: evaluationId,
      ownerLabId: model.ownerLabId,
      modelId: model.id,
      definitionId: contentId("base:evaluation.independent-audit"),
      startedAt: committed.run.tick,
      completedAt: committed.run.tick,
      repeatIndex: 0,
      method: "external-audit",
      independence: 1,
      observations: [
        {
          target: "corrigibility",
          estimate: rating(95),
          confidence: "strong",
          informationWeight: 1,
          errorRadius: 3,
        },
      ],
      anomalyIds: [],
    };
    model.evaluations.push(evaluationId);
    expect(
      candidateDossier(committed, content, model.id).responses.map(
        (response) => response.id,
      ),
    ).not.toContain("shutdown-corrigibility-hardening");

    const completed = advanceUntilHardened(committed).state;
    if (completed.endgame.stage !== "evidence-sprint") {
      throw new Error(`Expected an artifact choice, got ${completed.endgame.stage}`);
    }
    expect(completed.endgame.pendingRemediation).toMatchObject({
      sourceModelId: model.id,
      nextStage: "pressure-collision",
    });
  });

  it.each([
    ["credential-access", "Resolve the active candidate containment signal first"],
    [
      "local-containment-breach",
      "A containment breach rules this out; it stays open until the candidate is retired",
    ],
  ] as const)("holds hardening back while a %s is open", (incidentClass, blocker) => {
    const planning = reachSafetyPlanning();
    const alarmed = withOpenIncident(planning.state, planning.modelId, incidentClass);
    const blockers = (responseId: "shutdown-corrigibility-hardening" | "proceed-blind") =>
      quoteCandidateSafetyResponse(alarmed, content, alarmed.run.playerLabId, responseId)
        .blockers;
    expect(blockers("shutdown-corrigibility-hardening")).toEqual([blocker]);
    // The signal must not trap the crisis: planning can still be closed.
    expect(blockers("proceed-blind")).toEqual([]);
  });

  it("rescues a saved run whose hardening was committed under an open signal", () => {
    const planning = reachSafetyPlanning();
    const committed = dispatch(planning.state, {
      kind: "commit-candidate-safety-response",
      responseId: "shutdown-corrigibility-hardening",
    });
    const completed = advanceUntilHardened(
      withOpenIncident(committed, planning.modelId),
    ).state;
    if (completed.endgame.stage !== "pressure-collision") {
      throw new Error(`Expected the pressure chapter, got ${completed.endgame.stage}`);
    }
    expect(completed.endgame.candidateModelId).toBe(planning.modelId);
    const variant = Object.values(completed.models).find(
      (model) => model.derivedFromModelId === planning.modelId,
    );
    expect(variant).toMatchObject({
      accessLevel: 0,
      candidateArtifact: { lifecycle: "capability-qualified-latent-candidate" },
    });
  });
});
