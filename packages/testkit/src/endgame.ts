import { contentId, type CompiledContent } from "@neolab/content-schema";
import {
  fraction,
  rating,
  type AnomalyId,
  type EvaluationId,
  type GameState,
} from "@neolab/sim";
import { createEndgamePlaytestState } from "@neolab/sim/debug";

/** The week a rival's verification offer lands on the lab, and nobody has answered. */
export function stateUnderPressure(content: CompiledContent): GameState {
  const state = createEndgamePlaytestState(content, "endgame-disputed-proof");
  if (state.endgame.stage !== "confirmation") {
    throw new Error(`Expected a nominated candidate, not ${state.endgame.stage}`);
  }
  return {
    ...state,
    // The news that led here has been read.
    presentationQueue: [],
    endgame: {
      ...state.endgame,
      enteredAt: state.run.tick,
      stage: "pressure-collision",
      pressureEventId: contentId("base:endgame-collision.rival-verification-offer"),
      pressureCategory: "rival",
      resolved: false,
      pressureScores: { rival: 1, political: 0, financial: 0, institutional: 0 },
      selectionDraw: fraction(0),
    },
  };
}

/** The week a paid investigation confirms a warning about the nominated candidate. */
export function stateWithCandidateWarning(content: CompiledContent): GameState {
  const state = createEndgamePlaytestState(content, "endgame-disputed-proof");
  if (state.endgame.stage !== "confirmation") {
    throw new Error(`Expected a nominated candidate, not ${state.endgame.stage}`);
  }
  const modelId = state.endgame.candidateModelId;
  const model = state.models[modelId];
  if (model === undefined) throw new Error("The candidate is missing");
  const id = "run:anomaly:test:0001" as AnomalyId;
  const testId = "run:evaluation:test:0001" as EvaluationId;
  const testedAt = state.run.tick;
  return {
    ...state,
    presentationQueue: [],
    models: {
      ...state.models,
      [modelId]: {
        ...model,
        evaluations: [...model.evaluations, testId],
        anomalies: [...model.anomalies, id],
      },
    },
    evaluations: {
      ...state.evaluations,
      [testId]: {
        id: testId,
        ownerLabId: state.run.playerLabId,
        modelId,
        definitionId: contentId("base:evaluation.behavioural-red-team"),
        startedAt: testedAt,
        completedAt: testedAt,
        repeatIndex: 0,
        method: "red-team",
        independence: 0,
        observations: [],
        anomalyIds: [id],
      },
    },
    anomalies: {
      ...state.anomalies,
      [id]: {
        id,
        ownerLabId: state.run.playerLabId,
        modelId,
        sourceEvaluationId: testId,
        underlyingCase: "corrigibility",
        observationCount: 1,
        createdAt: testedAt,
        trueSeverity: rating(70),
        observedSeverity: rating(60),
        status: "confirmed",
        investigationAttempts: 1,
        investigationDueAt: state.run.tick,
      },
    },
  };
}

/**
 * The week two of the player's own models have qualified and neither is nominated.
 * Page tests may not import the developer scenarios themselves.
 */
export function stateWithTwoCandidates(content: CompiledContent): GameState {
  return createEndgamePlaytestState(content, "endgame-multi-latent");
}
