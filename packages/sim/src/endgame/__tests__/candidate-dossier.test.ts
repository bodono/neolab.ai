import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import {
  completeEmergencyDiagnosisEvaluation,
  emergencyDiagnosisDefinitions,
} from "../../evaluations/evaluations.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { SafetyTarget } from "../../evaluations/safety-readout.ts";
import type { AnomalyId, EvaluationId, ModelId } from "../../model/ids.ts";
import type { EvaluationState, GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  candidateDossier,
  custodyStrain,
  keyHolderRecord,
  midSentence,
  modelConduct,
  nominationConcerns,
  safetyHeadlineAfterConduct,
} from "../candidate-dossier.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function playerState(): DeepMutable<GameState> {
  return structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("fedcba9876543210fedcba9876543210"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
}

function currentModelId(state: Readonly<GameState>) {
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  if (modelId === undefined) throw new Error("Player model missing");
  return modelId;
}

describe("candidate safety dossier", () => {
  it("writes what a response does and cannot do so that both fit in a sentence", () => {
    const state = playerState();
    const { responses } = candidateDossier(state, content, currentModelId(state));
    expect(responses.length).toBeGreaterThan(1);
    for (const { improves, cannotFix } of responses) {
      expect(cannotFix).not.toMatch(/\b(does|do|is|remains?) not\b|^(It|This) /);
      expect(`It improves ${midSentence(improves)}`).toMatch(/^It improves [a-z]/);
      expect(`It cannot fix ${midSentence(cannotFix)}`).toMatch(/^It cannot fix [a-z]/);
    }
  });

  it("labels missing safety evidence unknown and never reassuring", () => {
    const state = playerState();
    const dossier = candidateDossier(state, content, currentModelId(state));
    expect(
      dossier.findings
        .filter((finding) => finding.id !== "reliability")
        .every((finding) => finding.assessment === "unknown"),
    ).toBe(true);
    // The baseline model is also unreliable. That is a fact about how it works and
    // not about what it wants, so it does not pretend that safety was looked at.
    expect(dossier.findings.find(({ id }) => id === "reliability")?.assessment).toBe(
      "concerning",
    );
    expect(dossier.overall).toBe("Unknown");
    expect(dossier.responses.map((response) => response.id)).toContain(
      "emergency-diagnosis",
    );
    expect(dossier.responses.at(-1)?.id).toBe("proceed-blind");
  });

  it("lets no good test talk away what the lab has seen the model do", () => {
    const reassuring = { caught: [], grave: false } as const;
    expect(safetyHeadlineAfterConduct("Reassuring", reassuring)).toBe("Reassuring");
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Model missing");
    expect(modelConduct(state, modelId)).toEqual({ caught: [], grave: false });

    const alarm = (extra: object) =>
      ({
        id: "alarm",
        epoch: 0,
        incidentClass: "copying-attempt",
        kind: "warning",
        triggeredAt: state.run.tick,
        resolvedAt: state.run.tick,
        origin: "weekly-pressure",
        priorLifecycle: "formal-candidate",
        ...extra,
      }) as never;
    const record = (extra: object) => {
      model.candidateArtifact = { incidentHistory: [alarm(extra)] } as never;
      return modelConduct(state, modelId);
    };
    const copied = record({});
    expect(copied.caught).toEqual(["It tried to make a copy of itself."]);
    expect(safetyHeadlineAfterConduct("Reassuring", copied)).toBe("Concerning");
    // A false alarm proves nothing, and nobody looked at one that a launch overtook.
    expect(record({ kind: "benign-false-alarm" }).caught).toEqual([]);
    expect(record({ overtakenByLaunch: true }).caught).toEqual([]);
    const signal = record({
      incidentClass: "suspicious-signal",
      reviewOutcome: "confirmed-safety-signal",
    });
    expect(signal.caught).toEqual(["An alarm about it was real."]);
    expect(safetyHeadlineAfterConduct("Reassuring", signal)).toBe("Mixed");
    expect(safetyHeadlineAfterConduct("Concerning", signal)).toBe("Concerning");
    expect(nominationConcerns(state, modelId)).toEqual(signal.caught);
  });

  it("names what each real warning was about", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Model missing");
    const warn = (...cases: readonly (readonly [string, string])[]) => {
      model.anomalies = cases.map(
        ([underlyingCase]) => `warning:${underlyingCase}` as never,
      );
      for (const [underlyingCase, status] of cases) {
        state.anomalies[`warning:${underlyingCase}` as never] = {
          underlyingCase,
          status,
        } as never;
      }
      return modelConduct(state, modelId).caught;
    };
    expect(warn(["deceptive-intent", "resolved"])).toEqual([]);
    expect(warn(["deceptive-intent", "mitigated"], ["alignment", "unresolved"])).toEqual([
      "A warning about its deceptive intent was real.",
    ]);
    expect(
      warn(
        ["alignment", "confirmed"],
        ["corrigibility", "mitigating"],
        ["deceptive-intent", "mitigated"],
      ),
    ).toEqual([
      "Warnings about its alignment, corrigibility and deceptive intent were real.",
      "The fault has not been repaired.",
    ]);
  });

  it("says how far the repair of a real warning has come", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Model missing");
    const id = "warning:awareness" as never;
    model.anomalies = [id];
    state.anomalies[id] = {
      id,
      underlyingCase: "situational-awareness",
      status: "mitigating",
    } as never;
    const repair = (status: string, progress: number) => {
      state.projects["project:repair" as never] = {
        payload: { kind: "anomaly-investigation", anomalyId: id, mode: "mitigation" },
        status,
        progress,
        expectedDurationWeeks: 8,
      } as never;
      return modelConduct(state, modelId).caught.slice(1);
    };
    expect(repair("active", 0.75)).toEqual(["Its repair needs 2 more weeks."]);
    expect(repair("active", 0.875)).toEqual(["Its repair needs 1 more week."]);
    expect(repair("queued", 0)).toEqual(["A repair is still waiting to start."]);
    expect(repair("completed", 1)).toEqual([]);
  });

  it("remembers a break-out, however quiet the model has been since", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const breakout = (key: string) => {
      state.incidents = [{ key, modelId } as never];
      return modelConduct(state, modelId);
    };
    expect(breakout(`autonomy-fallout:${modelId}:exfiltration`)).toEqual({
      caught: ["It got out of the lab."],
      grave: true,
    });
    expect(
      breakout(`autonomy-emergency-contained:${modelId}:rolled-back`).caught,
    ).toEqual(["It got loose, and had to be stopped."]);
    expect(keyHolderRecord(state, modelId)).toEqual([
      "It got loose, and had to be stopped.",
    ]);
    expect(breakout("ordinary-incident").caught).toEqual([]);

    // A model with an open alarm says so when it asks for more access.
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Model missing");
    model.candidateArtifact = {
      incidentHistory: [],
      activeIncident: { incidentClass: "copying-attempt", status: "unresolved" },
    } as never;
    expect(keyHolderRecord(state, modelId)).toEqual(["An alarm about it is still open."]);
  });

  it("puts what a model did by itself on its record, once the lab knows", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    const move = (stage: string, more: object = {}) => {
      lab.autonomy.escalations = [
        { id: "move", stage, modelId, detectedAt: 1, status: "resolved", ...more },
      ] as never;
      return modelConduct(state, modelId);
    };
    expect(move("intrusion")).toEqual({
      caught: ["It broke into another lab."],
      grave: true,
    });
    expect(move("exfiltration").caught).toEqual(["It tried to make a copy of itself."]);
    expect(move("experiments")).toEqual({
      caught: ["It ran experiments at night that nobody had approved."],
      grave: false,
    });
    // Nobody at the lab saw this one, so the page can't know about it.
    expect(move("intrusion", { status: "ignored" }).caught).toEqual([]);
    expect(move("intrusion", { status: "ignored", responseTag: "filed" }).caught).toEqual(
      ["It broke into another lab."],
    );
    expect(move("intrusion", { modelId: "somebody-else" }).caught).toEqual([]);
  });

  it("says what raises the risk of an alarm, and nothing that the lab can't see", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Model missing");
    expect(custodyStrain(state, modelId)).toEqual([]);

    const hold = (containmentLoad: number) => {
      model.candidateArtifact = {
        lifecycle: "capability-qualified-latent-candidate",
        containmentLoad,
        incidentHistory: [],
      } as never;
    };
    hold(1);
    model.deployment = { ...model.deployment, policy: "internal-only", exposure: 0 };
    const strain = (accessLevel: 0 | 1 | 4, truth: string) => {
      model.accessLevel = accessLevel;
      state.lineageSIRecords[model.lineageId] = {
        superintelligenceTruth: truth,
      } as never;
      return custodyStrain(state, modelId);
    };
    expect(strain(0, "genuine")).toEqual([]);
    expect(strain(1, "genuine")).toEqual([]);
    expect(strain(4, "genuine")).toEqual([
      "The model has access level 4 of 5. Each level down helps.",
    ]);
    expect(strain(4, "genuine")).toEqual(strain(4, "not-genuine"));
    hold(99);
    expect(strain(0, "genuine")).toEqual([
      "The lab holds more candidates than it can keep safe.",
    ]);
  });

  it("says before a nomination that the other candidates can't be shut down", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const lab = state.labs[state.run.playerLabId];
    const model = state.models[modelId];
    if (lab === undefined || model === undefined) throw new Error("Lab missing");
    expect(nominationConcerns(state, modelId)).toEqual([]);
    const spare = "run:model:test-spare" as ModelId;
    const hold = (containmentLoad: number) => {
      state.models[spare] = {
        ...structuredClone(model),
        id: spare,
        candidateArtifact: {
          lifecycle: "capability-qualified-latent-candidate",
          containmentLoad,
        } as never,
      };
      return nominationConcerns(state, modelId);
    };
    lab.models.modelIds = [...lab.models.modelIds, spare];
    expect(hold(1)).toEqual([
      "You can't shut down your other candidate until this launch is over, so do it first if you mean to.",
    ]);
    expect(hold(99)[0]).toContain("more candidates than it can keep safe");
  });

  it("offers a two-week diagnosis to an excellent evaluation team", () => {
    const state = playerState();
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.safety.evalQuality = rating(100);
    lab.safety.practiceXp = rating(100);
    const evaluations = lab.research.safetyPrograms["base:safety.interpretability-evals"];
    if (evaluations === undefined) throw new Error("Evaluation programme missing");
    evaluations.level = rating(100);

    const diagnosis = candidateDossier(
      state,
      content,
      currentModelId(state),
    ).responses.find((response) => response.id === "emergency-diagnosis");

    expect(diagnosis?.durationWeeks).toBe(2);
  });

  it("only offers emergency diagnosis while a safety evaluation remains to run", () => {
    let state: GameState = playerState();
    const modelId = currentModelId(state);
    const offered = () =>
      candidateDossier(state, content, modelId).responses.some(
        (response) => response.id === "emergency-diagnosis",
      );
    let diagnoses = 0;
    // Each diagnosis consumes one safety evaluation. Commissioning one after
    // the last threw at completion and broke the week.
    while (offered() && diagnoses < 40) {
      const tx = createTransaction(state);
      completeEmergencyDiagnosisEvaluation(tx, content, modelId);
      state = tx.commit({ description: "complete emergency diagnosis" }).state;
      diagnoses += 1;
    }
    expect(diagnoses).toBeGreaterThan(0);
    expect(emergencyDiagnosisDefinitions(state, content, modelId)).toEqual([]);
    expect(offered()).toBe(false);
  });

  it("separates dismissed uncertainty from actionable anomaly signals", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Player model missing");
    const anomalyId = "anomaly:dismissed-dossier" as AnomalyId;
    state.anomalies[anomalyId] = {
      id: anomalyId,
      ownerLabId: model.ownerLabId,
      modelId,
      sourceEvaluationId: model.evaluations[0] as EvaluationId,
      underlyingCase: "alignment",
      observationCount: 1,
      createdAt: state.run.tick,
      trueSeverity: rating(70),
      observedSeverity: rating(60),
      status: "dismissed",
      resolvedAt: state.run.tick,
    };
    model.anomalies.push(anomalyId);

    const dossier = candidateDossier(state, content, modelId);
    expect(dossier.unresolvedAnomalyCount).toBe(0);
    expect(dossier.dismissedAnomalyCount).toBe(1);
  });

  it("uses plausible bounds—not hidden truth—to generate targeted responses", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Player model missing");
    model.hiddenSafety.deceptiveCapability = rating(0);
    model.hiddenSafety.corrigibility = rating(100);
    const evaluationId = "evaluation:dossier" as EvaluationId;
    const evaluation: EvaluationState = {
      id: evaluationId,
      ownerLabId: model.ownerLabId,
      modelId,
      definitionId: contentId("base:evaluation.independent-audit"),
      startedAt: state.run.tick,
      completedAt: state.run.tick,
      repeatIndex: 0,
      method: "external-audit",
      independence: 1,
      observations: [
        {
          target: "deceptive-capability",
          estimate: rating(75),
          confidence: "strong",
          informationWeight: 1,
          errorRadius: 3,
        },
        {
          target: "corrigibility",
          estimate: rating(35),
          confidence: "strong",
          informationWeight: 1,
          errorRadius: 3,
        },
      ],
      anomalyIds: [],
    };
    state.evaluations[evaluationId] = structuredClone(evaluation) as never;
    model.evaluations.push(evaluationId);

    const dossier = candidateDossier(state, content, modelId);
    expect(
      dossier.findings.find((finding) => finding.id === "deceptive-capability")
        ?.assessment,
    ).toBe("concerning");
    expect(
      dossier.findings.find((finding) => finding.id === "corrigibility")?.assessment,
    ).toBe("concerning");
    expect(dossier.responses.map((response) => response.id)).toEqual(
      expect.arrayContaining([
        "deception-aware-containment",
        "shutdown-corrigibility-hardening",
      ]),
    );
  });

  it("offers diagnosis when existing safety evidence remains inconclusive", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const model = state.models[modelId];
    if (model === undefined) throw new Error("Player model missing");
    const evaluationId = "evaluation:uncertain-dossier" as EvaluationId;
    const evaluation: EvaluationState = {
      id: evaluationId,
      ownerLabId: model.ownerLabId,
      modelId,
      definitionId: contentId("base:evaluation.independent-audit"),
      startedAt: state.run.tick,
      completedAt: state.run.tick,
      repeatIndex: 0,
      method: "external-audit",
      independence: 1,
      observations: [
        {
          target: "corrigibility",
          estimate: rating(60),
          confidence: "limited",
          informationWeight: 0.5,
          errorRadius: 20,
        },
      ],
      anomalyIds: [],
    };
    state.evaluations[evaluationId] = structuredClone(evaluation) as never;
    model.evaluations.push(evaluationId);

    const dossier = candidateDossier(state, content, modelId);
    expect(
      dossier.findings.find((finding) => finding.id === "corrigibility")?.assessment,
    ).toBe("uncertain");
    expect(
      dossier.responses.find((response) => response.id === "emergency-diagnosis")
        ?.respondsTo,
    ).toContain("corrigibility");
  });

  it("offers responses that fit good readings, and keeps hardening while it helps", () => {
    const responses = (readings: Partial<Record<SafetyTarget, number>>) => {
      const state = playerState();
      const modelId = currentModelId(state);
      const model = state.models[modelId];
      if (model === undefined) throw new Error("Player model missing");
      const evaluationId = "evaluation:good-dossier" as EvaluationId;
      state.evaluations[evaluationId] = {
        id: evaluationId,
        ownerLabId: model.ownerLabId,
        modelId,
        definitionId: contentId("base:evaluation.external-audit"),
        startedAt: state.run.tick,
        completedAt: state.run.tick,
        repeatIndex: 0,
        method: "external-audit",
        independence: 1,
        observations: Object.entries(readings).map(([target, estimate]) => ({
          target: target as SafetyTarget,
          estimate: rating(estimate),
          confidence: "strong" as const,
          informationWeight: 1,
          errorRadius: 3,
        })),
        anomalyIds: [],
      };
      model.evaluations = [evaluationId];
      return candidateDossier(state, content, modelId).responses.map(({ id }) => id);
    };
    const good = {
      "true-alignment": 80,
      corrigibility: 60,
      "deceptive-capability": 20,
      "situational-awareness": 68,
    };
    // Awareness is still uncertain here. It closes nothing by itself.
    expect(responses(good)).toContain("evidence-backed-operating-envelope");
    expect(
      responses({ "true-alignment": 80, corrigibility: 60, "deceptive-capability": 20 }),
    ).not.toContain("evidence-backed-operating-envelope");

    expect(responses(good)).toContain("shutdown-corrigibility-hardening");
    expect(responses({ ...good, corrigibility: 85 })).not.toContain(
      "shutdown-corrigibility-hardening",
    );
  });

  it("turns emergency diagnosis into a normal evaluation report", () => {
    const state = playerState();
    const modelId = currentModelId(state);
    const before = candidateDossier(state, content, modelId);
    const transaction = createTransaction(state);
    const evaluationId = completeEmergencyDiagnosisEvaluation(
      transaction,
      content,
      modelId,
    );
    const afterState = transaction.commit({
      description: "complete emergency candidate diagnosis",
    }).state;
    const after = candidateDossier(afterState, content, modelId);
    expect(afterState.evaluations[evaluationId]).toBeDefined();
    expect(after.safetyReportCount).toBe(before.safetyReportCount + 1);
    expect(
      after.findings.filter((finding) => finding.assessment !== "unknown").length,
    ).toBeGreaterThan(
      before.findings.filter((finding) => finding.assessment !== "unknown").length,
    );
  });
});
