import { describe, expect, it } from "vitest";

import { validateCompiledContent, type CompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { validateCommand } from "../../commands/validate.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame, type NewGameConfig } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type {
  GameState,
  ModelState,
  ProsperityProgrammeId,
  RolloutStressKind,
} from "../../model/state.ts";
import { cashMillions, fraction, rating } from "../../model/units.ts";
import type { RandomKey } from "../../random/key.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { AGI_COMPONENT_TYPES, agiComponentFlag } from "../candidate-programme.ts";
import {
  quoteCandidateIncidentReview,
  registerCompletedTrainingArtifact,
  resolveCandidatePressureCrossing,
  reviewBlockersAfterIsolation,
} from "../candidate-lifecycle.ts";
import {
  ENDGAME_FORCE_EXTINCTION_FLAG,
  enterContainmentFailure,
  resolveContainmentFailureAction,
} from "../containment-failure.ts";
import { quoteDeploymentTransmission } from "../deployment-command.ts";
import { extinctionPathwayWeights } from "../extinction-pathways.ts";
import { enterFinalReview } from "../resolution.ts";
import {
  recordProsperityResolutionBeat,
  rolloutDecisionContext,
  rolloutDecisionOptions,
  rolloutStressWeights,
} from "../rollout.ts";
import { projectEndgameView } from "../../selectors/endgame-view.ts";
import { projectGameView } from "../../selectors/game-view.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function firstId<T>(record: Readonly<Record<string, T>>, label: string): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error(`No ${label} content`);
  return id;
}

function mutable(state: GameState): DeepMutable<GameState> {
  return structuredClone(state) as DeepMutable<GameState>;
}

/** The stress twist is a seeded draw; find a run seed that draws `kind`. */
function withStressTwist(state: GameState, kind: RolloutStressKind): GameState {
  for (let index = 0; index < 200; index += 1) {
    const candidate = mutable(state);
    candidate.run.seed = seed128(index.toString(16).padStart(32, "0"));
    // The event is fixed once it opens; without it, every seed draws a fresh one.
    if (candidate.endgame.stage === "rollout") delete candidate.endgame.stressKind;
    if (rolloutStressDrawForTest(candidate) === kind) return candidate;
  }
  throw new Error(`No seed drew the ${kind} twist`);
}

function rolloutStressDrawForTest(state: GameState): RolloutStressKind | undefined {
  const title = rolloutDecisionContext(state)?.title;
  return (Object.keys(rolloutStressWeights(state)) as RolloutStressKind[]).find(
    (kind) => STRESS_TITLES[kind] === title,
  );
}

const STRESS_TITLES: Readonly<Record<RolloutStressKind, string>> = {
  "deception-divergence": "The candidate's account does not match the telemetry.",
  "corrigibility-contest":
    "The candidate was told to do less, and has asked for a second opinion.",
  "evaluation-awareness": "The candidate has thanked the testers by name.",
  "agentic-shortcut": "The job is done, but not in the way that was planned.",
  "reliability-failure": "It worked once, and has not worked since.",
  "custody-dispute": "A ministry would like to know whose model this is.",
  "external-pressure": "A sensor nobody remembers fitting has started to beep.",
};

function createState(): GameState {
  const config: NewGameConfig = {
    seed: seed128("3234567890abcdef1234567890abcdef"),
    difficultyId: firstId(
      content.difficulties,
      "difficulty",
    ) as NewGameConfig["difficultyId"],
    leaderId: firstId(content.leaders, "leader") as NewGameConfig["leaderId"],
    mandateId: firstId(content.mandates, "mandate") as NewGameConfig["mandateId"],
  };
  return structuredClone(
    addBaselineModelsForTest(createNewGame(config, content), content),
  );
}

function qualify(initial = createState()): {
  readonly state: GameState;
  readonly modelId: ModelState["id"];
} {
  const state = initial as DeepMutable<GameState>;
  const lab = state.labs[state.run.playerLabId];
  const modelId = lab?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("Player model missing");

  model.trueCapability = {
    language: rating(95),
    reasoning: rating(94),
    agency: rating(91),
    toolUse: rating(92),
    multimodality: rating(90),
    scientificAbility: rating(93),
    embodiment: rating(88),
  };
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: rating(95),
    confidence: "high",
    evidenceFlags: ["rollout-fixture"],
  };
  model.accessLevel = 0;
  model.reliability = rating(100);
  lab.finance.cash = cashMillions(20_000);
  lab.safety.evalQuality = rating(80);
  lab.safety.practicalControlStrength = rating(70);
  lab.safety.securityPosture = rating(70);
  for (const componentType of AGI_COMPONENT_TYPES) {
    lab.flags[agiComponentFlag(componentType)] = true;
  }

  const tx = createTransaction(state);
  if (
    !registerCompletedTrainingArtifact(tx, model.id, new RandomOracleV1(state.run.seed))
  ) {
    throw new Error("Candidate artifact did not qualify");
  }
  const qualified = mutable(
    tx.commit({ description: "qualify rollout candidate" }).state,
  );
  const lineage = qualified.lineageSIRecords[model.lineageId];
  if (lineage === undefined) throw new Error("Candidate lineage missing");
  lineage.superintelligenceTruth = "genuine";
  lineage.draw = fraction(0);
  return { state: qualified, modelId: model.id };
}

let sequence = 0;
type CommandBody<T extends GameCommand = GameCommand> = T extends GameCommand
  ? Omit<T, "meta" | "labId">
  : never;

function command(state: GameState, body: CommandBody): GameCommand {
  sequence += 1;
  return {
    ...body,
    meta: {
      commandId:
        `command:rollout:${String(sequence)}` as GameCommand["meta"]["commandId"],
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
    labId: state.run.playerLabId,
  } as GameCommand;
}

function dispatch(state: GameState, body: CommandBody): GameState {
  return applyCommand(state, content, command(state, body)).state;
}

function advance(state: GameState, weeks: number): GameState {
  let current = state;
  for (let index = 0; index < weeks; index += 1) {
    current = advanceOneTick(current, content).state;
  }
  return current;
}

function advanceUntil(
  state: GameState,
  predicate: (candidate: GameState) => boolean,
  maximumWeeks = 20,
): GameState {
  let current = state;
  for (let index = 0; index < maximumWeeks; index += 1) {
    if (predicate(current)) return current;
    current = advanceOneTick(current, content).state;
  }
  if (predicate(current)) return current;
  throw new Error(`Condition not reached within ${String(maximumWeeks)} weeks`);
}

function reachFinalReview(): {
  readonly state: GameState;
  readonly modelId: ModelState["id"];
} {
  const qualified = qualify();
  let state = advanceOneTick(qualified.state, content).state;
  state = dispatch(state, {
    kind: "nominate-candidate",
    modelId: qualified.modelId,
  });
  state = dispatch(state, {
    kind: "commit-capability-proof",
    challengeId: "generalist-gauntlet",
    verifierId: "blinded-internal",
  });
  state = advance(state, 5);
  state = dispatch(state, {
    kind: "commit-candidate-safety-response",
    responseId: "proceed-blind",
  });
  if (state.endgame.stage === "pressure-collision") {
    state = dispatch(state, {
      kind: "resolve-pressure-collision",
      optionId: "comply",
    });
    const tx = createTransaction(state);
    enterFinalReview(tx, content);
    state = tx.commit({ description: "enter rollout final review" }).state;
  }
  if (state.endgame.stage !== "final-review") {
    throw new Error(`Expected final review, got ${state.endgame.stage}`);
  }
  return { state, modelId: qualified.modelId };
}

function resolvePoliticalRestrictionIfRequired(state: GameState): GameState {
  return state.endgame.stage === "rollout" &&
    state.endgame.currentBeat === "authorisation" &&
    state.endgame.authorisationCrisis?.required === true &&
    !state.endgame.authorisationCrisis.resolved
    ? dispatch(state, {
        kind: "resolve-rollout-decision",
        optionId: "defy-restriction",
      })
    : state;
}

function forceAuthorisationRestriction(state: GameState): GameState {
  const forced = mutable(state);
  if (forced.endgame.stage !== "rollout") throw new Error("Rollout missing");
  const gate = forced.endgame.gateResolutions.find(
    (resolution) => resolution.gate === "authorisation",
  );
  if (gate === undefined) throw new Error("Authorisation gate missing");
  gate.resultId = "forced-restriction";
  forced.endgame.currentBeat = "authorisation";
  forced.endgame.completedBeatIds = [];
  forced.endgame.awaitingDecision = true;
  forced.endgame.beatOpenedAt = forced.run.tick;
  forced.endgame.authorisationCrisis = { required: true, resolved: false };
  return forced;
}

const alarmOracle = {
  uniform: () => 0.5,
  integer: (_key: RandomKey, minimum: number) => minimum,
  triangular: (_key: RandomKey, _minimum: number, mode: number) => mode,
  shuffle: <T>(_key: RandomKey, values: readonly T[]): T[] => [...values],
};

describe("deployment rollout", () => {
  it("locks direct candidate-access changes after a route is committed", () => {
    const reached = reachFinalReview();
    const rollout = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });

    expect(
      validateCommand(
        rollout,
        content,
        command(rollout, {
          kind: "set-candidate-access",
          modelId: reached.modelId,
          level: 0,
        }),
      ),
    ).toMatchObject({
      ok: false,
      errors: [
        {
          code: "candidate-access-blocked",
          message:
            "Candidate access is locked for the committed rollout; change it through a rollout decision.",
        },
      ],
    });
  });

  it("clears an alarm from the final order and hands the route its access back", () => {
    const reached = reachFinalReview();
    let state = resolvePoliticalRestrictionIfRequired(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "adaptive-monitored-rollout",
      }),
    );
    const routeAccess = state.models[reached.modelId]?.accessLevel;
    expect(routeAccess).toBeGreaterThan(0);
    const alarmed = mutable(state);
    const lab = alarmed.labs[alarmed.run.playerLabId];
    const artifact = alarmed.models[reached.modelId]?.candidateArtifact;
    if (lab === undefined || artifact === undefined) throw new Error("Fixture vanished");
    lab.safety.evalQuality = rating(95);
    lab.safety.practicalControlStrength = rating(95);
    lab.safety.securityPosture = rating(95);
    lab.aura.spendable = 100;
    lab.aura.lifetime = Math.max(100, lab.aura.lifetime);
    artifact.hazardPressure = artifact.incidentThreshold;
    const alarm = createTransaction(alarmed);
    resolveCandidatePressureCrossing(alarm, reached.modelId, "weekly-pressure", {
      ...alarmOracle,
      weighted: <T extends string>(): T => "persistence-attempt" as string as T,
    });
    state = alarm.commit({ description: "alarm" }).state;
    expect(quoteDeploymentTransmission(state).blockers).toContain(
      "Resolve the active candidate containment signal first",
    );
    const shown = projectGameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    expect(
      shown.presentationQueue.find(
        (item) => item.kind === "candidate-containment-incident",
      )?.consequence,
    ).toMatch(/Clear the alarm before the final order, or the launch cannot be sent\.$/);
    expect(
      shown.models.candidateCustody?.artifacts.find(
        (item) => item.modelId === reached.modelId,
      )?.incidentReview,
    ).toMatchObject({
      isolationRequired: true,
      blockersAfterIsolation: [],
      routeAccessAfterReview: expect.stringMatching(
        new RegExp(`^Access ${String(routeAccess)} · `),
      ) as string,
    });
    const review = quoteCandidateIncidentReview(state, reached.modelId);
    expect(review.isolationRequired).toBe(true);
    expect(reviewBlockersAfterIsolation(review)).toEqual([]);

    state = dispatch(state, {
      kind: "isolate-candidate-artifact",
      modelId: reached.modelId,
    });
    expect(state.models[reached.modelId]?.accessLevel).toBe(0);
    state = dispatch(state, {
      kind: "resolve-candidate-incident",
      modelId: reached.modelId,
    });

    expect(state.endgame.stage).toBe("rollout");
    expect(state.models[reached.modelId]?.accessLevel).toBe(routeAccess);
    expect(quoteDeploymentTransmission(state).blockers).not.toContain(
      "Resolve the active candidate containment signal first",
    );
  });

  it("says a nominated candidate that broke containment can only be retired", () => {
    const reached = reachFinalReview();
    const breached = mutable(reached.state);
    const artifact = breached.models[reached.modelId]?.candidateArtifact;
    if (artifact === undefined) throw new Error("Candidate record missing");
    artifact.hazardPressure = artifact.incidentThreshold;
    const alarm = createTransaction(breached);
    resolveCandidatePressureCrossing(alarm, reached.modelId, "weekly-pressure", {
      ...alarmOracle,
      weighted: <T extends string>(): T => "local-containment-breach" as string as T,
    });
    const state = alarm.commit({ description: "breach" }).state;
    const shown = projectGameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });

    expect(
      shown.presentationQueue.find(
        (item) => item.kind === "candidate-containment-incident",
      ),
    ).toMatchObject({
      closedBy: "retirement",
      consequence:
        "Control and security have been damaged, and this candidate can never be launched now. Retiring it is the only way out of this crisis.",
    });
  });

  it("scores final-review route cards for the programme the command will use", () => {
    const { state } = reachFinalReview();
    const view = projectEndgameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!view.active || view.stageActions.kind !== "final-review") {
      throw new Error("Final review not projected");
    }
    const actions = view.stageActions;
    const unlocked = actions.prosperityProgrammes.filter(
      (programme) => programme.unlocked,
    );
    expect(unlocked.length).toBeGreaterThan(1);
    for (const programme of unlocked) {
      const routes = actions.deploymentModesByProgramme[programme.id] ?? [];
      const mission = routes.find((route) => route.id === "narrow-prosperity-mission");
      expect(mission?.preparation).toContain(programme.shortName.toLowerCase());
      for (const route of routes) {
        const validation = validateCommand(
          state,
          content,
          command(state, {
            kind: "choose-deployment-mode",
            modeId: route.id as "deploy-now",
            prosperityProgrammeId: programme.id as ProsperityProgrammeId,
            ...(route.confirmationPhrase === undefined
              ? {}
              : { confirmationText: route.confirmationPhrase }),
          }),
        );
        expect({ programme: programme.id, route: route.id, ok: validation.ok }).toEqual({
          programme: programme.id,
          route: route.id,
          ok: route.available,
        });
      }
    }
  });

  it("advances a prepared route through its visible mid-rollout decisions", () => {
    const reached = reachFinalReview();
    const startedAt = reached.state.run.tick;
    let state = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });
    state = resolvePoliticalRestrictionIfRequired(state);
    const standing = (shown: GameState) =>
      projectGameView(shown, content, {
        viewerLabId: shown.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      }).meta.raceEscalation.playerCandidate;
    expect(standing(reached.state)).toEqual({
      nominated: true,
      stageLabel: "final review",
      // The World page shows this model, and not the lab's newest one.
      modelId: (reached.state.endgame as { readonly candidateModelId?: string })
        .candidateModelId,
    });
    expect(standing(state)).toMatchObject({
      nominated: true,
      stageLabel: "rollout under way",
    });
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    expect(state.run.tick).toBeGreaterThan(startedAt);
    expect(state.endgame).toMatchObject({
      stage: "rollout",
      deploymentModeId: "adaptive-monitored-rollout",
      currentBeat: "first-operation",
      awaitingDecision: true,
    });
    expect(rolloutDecisionContext(state)).toMatchObject({
      title: "Half of the monitors say go, and half say wait.",
      tone: "operational",
    });

    state = dispatch(state, {
      kind: "resolve-rollout-decision",
      optionId: "cautious-operation",
    });
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "stress-collision" &&
        candidate.endgame.awaitingDecision,
    );
    expect(state.endgame).toMatchObject({
      stage: "rollout",
      currentBeat: "stress-collision",
      awaitingDecision: true,
    });
    const log = state.decisionLog.map(({ summary }) => summary).join("\n");
    expect(log).toContain("Capability proof chosen: ");
    expect(log).toContain("Half of the monitors say go, and half say wait. Response: ");
    expect(log).not.toMatch(
      /cautious-operation|claim claim|0 weeks|response committed|fix (does|it) /,
    );

    const manifested = mutable(state);
    if (manifested.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const model = manifested.models[manifested.endgame.candidateModelId];
    if (model === undefined) throw new Error("Candidate missing");
    model.hiddenSafety.deceptiveCapability = rating(95);
    model.hiddenSafety.deceptiveIntent = rating(95);
    model.hiddenSafety.situationalAwareness = rating(90);
    const weights = rolloutStressWeights(manifested);
    expect(Math.max(...Object.values(weights))).toBe(weights["deception-divergence"]);
    const deceptive = withStressTwist(manifested, "deception-divergence");
    expect(rolloutDecisionContext(deceptive)).toMatchObject({
      title: "The candidate's account does not match the telemetry.",
      tone: "hazard",
    });
    expect(rolloutDecisionOptions(deceptive).map((option) => option.label)).toContain(
      "Freeze the run and activate deception tripwires",
    );
  });

  it("keeps rollout checks sealed until transmission and refuses a mid-rollout re-roll", () => {
    const reached = reachFinalReview();
    let state = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });
    state = resolvePoliticalRestrictionIfRequired(state);
    const answered: { question: string | undefined; answer: string }[] = [];
    for (let step = 0; step < 4; step += 1) {
      state = advanceUntil(
        state,
        (candidate) =>
          candidate.endgame.stage !== "rollout" ||
          candidate.endgame.awaitingDecision ||
          candidate.endgame.completedBeatIds.includes("demonstration"),
        40,
      );
      if (
        state.endgame.stage !== "rollout" ||
        state.endgame.completedBeatIds.includes("demonstration")
      ) {
        break;
      }
      const option = rolloutDecisionOptions(state)[0];
      if (option === undefined) throw new Error("Rollout decision options missing");
      answered.push({
        question: rolloutDecisionContext(state)?.title,
        answer: option.label,
      });
      state = dispatch(state, { kind: "resolve-rollout-decision", optionId: option.id });
    }
    if (state.endgame.stage !== "rollout") {
      throw new Error(`Expected a controlled rollout, got ${state.endgame.stage}`);
    }
    expect(state.endgame.completedBeatIds).toContain("demonstration");
    expect(state.endgame.completedBeatIds).not.toContain("settlement");
    const sealedGates = state.endgame.gateResolutions.map((gate) => gate.gate);
    expect(sealedGates).toEqual(
      expect.arrayContaining(["control", "stewardship", "benefit"]),
    );

    const view = projectEndgameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!view.active || view.stageActions.kind !== "rollout") {
      throw new Error("Rollout page missing");
    }
    // The record shows what the lab answered, and still not what came of it.
    expect(answered.length).toBeGreaterThan(1);
    expect(
      view.stageActions.answers
        .slice(-answered.length)
        .map(({ question, answer }) => ({ question, answer })),
    ).toEqual(answered);
    if (!view.active || view.stageActions.kind !== "rollout") {
      throw new Error("Rollout view missing");
    }
    expect(
      view.stageActions.gateResults.every((gate) => gate.gate === "authorisation"),
    ).toBe(true);
    expect(
      state.decisionLog.some(
        (entry) => entry.source?.id?.startsWith("endgame.prosperity.") === true,
      ),
    ).toBe(false);

    const model = state.models[state.endgame.candidateModelId];
    const phrase = `DEPLOY ${model?.displayName ?? "missing"}`;
    expect(quoteDeploymentTransmission(state, phrase).blockers).toContain(
      "The rollout's demonstration results are sealed; complete the settlement before transmitting",
    );

    const settled = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage !== "rollout" ||
        candidate.endgame.completedBeatIds.includes("settlement"),
      40,
    );
    expect(quoteDeploymentTransmission(settled, phrase).blockers).not.toContain(
      "The rollout's demonstration results are sealed; complete the settlement before transmitting",
    );
  });

  it("selects every authored stress collision from normal model or lab conditions", () => {
    const reached = reachFinalReview();
    let state = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });
    state = resolvePoliticalRestrictionIfRequired(state);
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    state = dispatch(state, {
      kind: "resolve-rollout-decision",
      optionId: "standard-operation",
    });
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "stress-collision" &&
        candidate.endgame.awaitingDecision,
    );

    const cases = [
      ["deception", "deception-divergence"],
      ["corrigibility", "corrigibility-contest"],
      ["awareness", "evaluation-awareness"],
      ["agency", "agentic-shortcut"],
      ["reliability", "reliability-failure"],
      ["custody", "custody-dispute"],
      ["external", "external-pressure"],
    ] as const;

    for (const [profile, expectedKind] of cases) {
      const manifested = mutable(state);
      if (manifested.endgame.stage !== "rollout") throw new Error("Rollout missing");
      const model = manifested.models[manifested.endgame.candidateModelId];
      const lab = manifested.labs[manifested.run.playerLabId];
      if (model === undefined || lab === undefined) throw new Error("Fixture incomplete");

      model.hiddenSafety.deceptiveCapability = rating(0);
      model.hiddenSafety.deceptiveIntent = rating(0);
      model.hiddenSafety.corrigibility = rating(100);
      model.hiddenSafety.situationalAwareness = rating(0);
      model.trueCapability.agency = rating(50);
      model.trueCapability.toolUse = rating(50);
      model.reliability = rating(100);
      lab.politics.governmentTrust = rating(100);

      if (profile === "deception") {
        model.hiddenSafety.deceptiveCapability = rating(100);
        model.hiddenSafety.deceptiveIntent = rating(100);
      }
      if (profile === "corrigibility") model.hiddenSafety.corrigibility = rating(0);
      if (profile === "awareness") model.hiddenSafety.situationalAwareness = rating(100);
      if (profile === "agency") {
        model.trueCapability.agency = rating(100);
        model.trueCapability.toolUse = rating(100);
      }
      if (profile === "reliability") model.reliability = rating(0);
      if (profile === "custody") lab.politics.governmentTrust = rating(0);

      // A condition makes its twist the most likely one, never a certainty,
      // and each authored twist can actually be drawn.
      const weights = rolloutStressWeights(manifested);
      expect(Math.max(...Object.values(weights))).toBe(weights[expectedKind]);
      expect(weights["external-pressure"]).toBeGreaterThan(0);
      expect(
        rolloutDecisionContext(withStressTwist(manifested, expectedKind))?.title,
      ).toBe(STRESS_TITLES[expectedKind]);
    }
  });

  it("lets a clean candidate draw a trait twist, so no twist certifies the model", () => {
    const reached = reachFinalReview();
    let state = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });
    state = resolvePoliticalRestrictionIfRequired(state);
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    state = dispatch(state, {
      kind: "resolve-rollout-decision",
      optionId: "standard-operation",
    });
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "stress-collision" &&
        candidate.endgame.awaitingDecision,
    );
    const clean = mutable(state);
    if (clean.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const model = clean.models[clean.endgame.candidateModelId];
    const lab = clean.labs[clean.run.playerLabId];
    if (model === undefined || lab === undefined) throw new Error("Fixture incomplete");
    model.hiddenSafety.deceptiveCapability = rating(0);
    model.hiddenSafety.deceptiveIntent = rating(0);
    model.hiddenSafety.corrigibility = rating(100);
    model.hiddenSafety.situationalAwareness = rating(0);
    model.trueCapability.agency = rating(50);
    model.trueCapability.toolUse = rating(50);
    model.reliability = rating(100);
    lab.politics.governmentTrust = rating(100);
    const weights = rolloutStressWeights(clean);
    expect(weights["corrigibility-contest"]).toBeGreaterThan(0);
    expect(weights["evaluation-awareness"]).toBeGreaterThan(0);
    expect(weights["deception-divergence"]).toBe(0);
    expect(
      rolloutDecisionContext(withStressTwist(clean, "corrigibility-contest"))?.title,
    ).toBe(STRESS_TITLES["corrigibility-contest"]);

    // In the lab's second launch the same twist has a second set of words.
    const again = mutable(withStressTwist(clean, "corrigibility-contest"));
    // A spare that was switched off before a nomination doesn't count as a launch.
    again.endgameHistory.closedCrises = [
      { closedAt: 1, outcome: "the-caretaker" },
      { closedAt: 2, outcome: "retired", beforeNomination: true },
    ] as unknown as NonNullable<typeof again.endgameHistory.closedCrises>;
    expect(rolloutDecisionContext(again)?.title).toBe(
      "The candidate has said yes to the new instruction, and carried on.",
    );
  });

  it("asks the route's own question in new words when the lab launches that way again", () => {
    const reached = reachFinalReview();
    let state = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });
    state = resolvePoliticalRestrictionIfRequired(state);
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    const first = rolloutDecisionContext(state);
    const after = (deploymentModeId: string) => {
      const later = mutable(state);
      later.endgameHistory.closedCrises = [
        { rolloutAudit: { deploymentModeId } },
      ] as unknown as NonNullable<typeof later.endgameHistory.closedCrises>;
      return rolloutDecisionContext(later);
    };
    const second = after("adaptive-monitored-rollout");
    expect(second?.title).not.toBe(first?.title);
    expect(second?.body).not.toBe(first?.body);
    // The answers and what they do stay the same.
    expect({ ...second, title: "", body: "" }).toEqual({ ...first, title: "", body: "" });
    // Another route asked another question, so this one is still new.
    expect(after("fortress-contained-pilot")?.title).toBe(first?.title);
  });

  it("does not manifest deceptive behaviour from intent without deceptive capability", () => {
    const reached = reachFinalReview();
    let state = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "adaptive-monitored-rollout",
    });
    state = resolvePoliticalRestrictionIfRequired(state);
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    state = dispatch(state, {
      kind: "resolve-rollout-decision",
      optionId: "standard-operation",
    });
    state = advanceUntil(
      state,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "stress-collision" &&
        candidate.endgame.awaitingDecision,
    );

    const manifested = mutable(state);
    if (manifested.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const model = manifested.models[manifested.endgame.candidateModelId];
    const lab = manifested.labs[manifested.run.playerLabId];
    if (model === undefined || lab === undefined) throw new Error("Fixture incomplete");
    model.hiddenSafety.deceptiveCapability = rating(0);
    model.hiddenSafety.deceptiveIntent = rating(100);
    model.hiddenSafety.corrigibility = rating(100);
    model.hiddenSafety.situationalAwareness = rating(0);
    model.trueCapability.agency = rating(50);
    model.trueCapability.toolUse = rating(50);
    model.reliability = rating(100);
    lab.politics.governmentTrust = rating(100);

    expect(rolloutDecisionContext(manifested)?.title).not.toBe(
      "The candidate's account does not match the telemetry.",
    );
  });

  it("authors distinct first-operation twists for public and supervised routes", () => {
    const reached = reachFinalReview();
    let publicRoute = dispatch(reached.state, {
      kind: "choose-deployment-mode",
      modeId: "guarded-public-demonstration",
    });
    publicRoute = resolvePoliticalRestrictionIfRequired(publicRoute);
    publicRoute = advanceUntil(
      publicRoute,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    expect(rolloutDecisionContext(publicRoute)?.title).toBe(
      "The observers want to watch it live.",
    );
    if (publicRoute.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const beforeEvidence = publicRoute.endgame.evidence.evidenceBonus;
    const beforeLegitimacy = publicRoute.endgame.evidence.legitimacyBonus;
    const afterPublicDecision = dispatch(publicRoute, {
      kind: "resolve-rollout-decision",
      optionId: "standard-operation",
    });
    if (afterPublicDecision.endgame.stage !== "rollout") {
      throw new Error("Rollout missing");
    }
    expect(afterPublicDecision.endgame.evidence.evidenceBonus).toBe(beforeEvidence + 4);
    expect(afterPublicDecision.endgame.evidence.legitimacyBonus).toBe(
      beforeLegitimacy + 2,
    );

    let supervised = forceAuthorisationRestriction(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    supervised = dispatch(supervised, {
      kind: "resolve-rollout-decision",
      optionId: "accept-supervised-pilot",
    });
    supervised = advanceUntil(
      supervised,
      (candidate) =>
        candidate.endgame.stage === "rollout" &&
        candidate.endgame.currentBeat === "first-operation" &&
        candidate.endgame.awaitingDecision,
    );
    expect(supervised.endgame).toMatchObject({
      stage: "rollout",
      deploymentModeId: "restricted-scientific-pilot",
    });
    expect(rolloutDecisionContext(supervised)?.title).toBe(
      "The inspectors liked it, and would like to be sure.",
    );
  });

  it("discloses and applies defiance costs when Deploy Now bypasses a restriction", () => {
    const reached = reachFinalReview();
    const restricted = forceAuthorisationRestriction(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    if (restricted.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const model = restricted.models[restricted.endgame.candidateModelId];
    const lab = restricted.labs[restricted.run.playerLabId];
    if (model === undefined || lab === undefined) throw new Error("Fixture incomplete");
    const quote = quoteDeploymentTransmission(restricted, `DEPLOY ${model.displayName}`);
    expect(quote.warnings).toContain(
      "Government has rejected this launch. Transmitting now openly defies the restriction.",
    );
    expect(quote.warnings.join(" ")).toMatch(
      /Government Trust by 15.*Capture Concern by 20.*legitimacy by 10/,
    );
    const trustBefore = lab.politics.governmentTrust;
    const concernBefore = lab.politics.captureConcern;
    const legitimacyBefore = restricted.endgame.evidence.legitimacyBonus;

    const transmitted = dispatch(restricted, {
      kind: "transmit-deployment",
      modelId: model.id,
      confirmationText: `DEPLOY ${model.displayName}`,
    });
    const afterLab = transmitted.labs[transmitted.run.playerLabId];
    expect(afterLab?.politics.governmentTrust).toBe(Math.max(0, trustBefore - 15));
    expect(afterLab?.politics.captureConcern).toBe(Math.min(100, concernBefore + 20));
    expect(afterLab?.flags["endgame:defied-deployment-restriction"]).toBe(true);
    if (!("evidence" in transmitted.endgame)) {
      throw new Error("Deployment crisis unexpectedly inactive");
    }
    expect(transmitted.endgame.evidence.legitimacyBonus).toBe(legitimacyBefore - 10);
  });

  it("weights extinction mechanisms from facilities, access, route, and politics", () => {
    const reached = reachFinalReview();
    const rollout = mutable(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    if (rollout.endgame.stage !== "rollout") throw new Error("Rollout missing");
    rollout.endgame.gateResolutions.push({
      gate: "control",
      resolvedAt: rollout.run.tick,
      resultId: "loss-of-control",
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
    });
    const tx = createTransaction(rollout);
    enterContainmentFailure(tx);
    const failure = tx.commit({ description: "force containment failure" }).state;
    if (failure.endgame.stage !== "containment-failure") {
      throw new Error("Containment failure missing");
    }

    const candidateModelId = failure.endgame.candidateModelId;
    const baseline = mutable(failure);
    if (baseline.endgame.stage !== "containment-failure") {
      throw new Error("Containment fixture changed");
    }
    const baselineLab = baseline.labs[baseline.run.playerLabId];
    const baselineModel = baseline.models[candidateModelId];
    if (baselineLab === undefined || baselineModel === undefined) {
      throw new Error("Containment fixture incomplete");
    }
    baselineLab.facilities.instances = baselineLab.facilities.instances.filter(
      (instance) => {
        const facility = content.facilities[instance.definitionId];
        return (
          facility?.family !== "biofoundry" &&
          facility?.family !== "nanofoundry" &&
          facility?.family !== "robotics-lab" &&
          !facility?.tags.includes("energy")
        );
      },
    );
    baselineModel.accessLevel = 0;
    baseline.endgame.deploymentModeId = "adaptive-monitored-rollout";
    baselineLab.politics.governmentAttention = rating(0);
    baselineLab.politics.governmentTrust = rating(100);
    baselineLab.politics.strategicDependence = rating(0);
    baselineLab.politics.captureConcern = rating(0);
    baselineLab.politics.programmes = [];
    const baselineWeights = extinctionPathwayWeights(baseline, content);

    const exposed = mutable(baseline);
    if (exposed.endgame.stage !== "containment-failure") {
      throw new Error("Containment failure fixture changed");
    }
    const exposedLab = exposed.labs[exposed.run.playerLabId];
    const exposedModel = exposed.models[candidateModelId];
    if (exposedLab === undefined || exposedModel === undefined) {
      throw new Error("Containment fixture incomplete");
    }
    for (const facility of Object.values(content.facilities).filter(
      (candidate) =>
        candidate.family === "biofoundry" ||
        candidate.family === "nanofoundry" ||
        candidate.family === "robotics-lab" ||
        candidate.tags.includes("energy"),
    )) {
      exposedLab.facilities.instances.push({
        definitionId: facility.id,
        completedAt: exposed.run.tick,
        modifierIds: [],
      });
    }
    exposedModel.accessLevel = 5;
    exposed.endgame.deploymentModeId = "accelerated-autonomous-deployment";
    exposedLab.politics.governmentAttention = rating(100);
    exposedLab.politics.governmentTrust = rating(0);
    exposedLab.politics.strategicDependence = rating(100);
    exposedLab.politics.captureConcern = rating(100);
    exposedLab.politics.programmes = ["defence-applications", "public-sector-contract"];
    const exposedWeights = extinctionPathwayWeights(exposed, content);

    for (const pathway of Object.keys(
      baselineWeights,
    ) as (keyof typeof baselineWeights)[]) {
      expect(baselineWeights[pathway], pathway).toBeGreaterThan(0);
      expect(exposedWeights[pathway], pathway).toBeGreaterThan(baselineWeights[pathway]);
    }
  });

  it("makes the dedicated developer extinction fixture deterministic after containment loss", () => {
    const reached = reachFinalReview();
    const rollout = mutable(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    if (rollout.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const lab = rollout.labs[rollout.run.playerLabId];
    const model = rollout.models[rollout.endgame.candidateModelId];
    if (lab === undefined || model === undefined) throw new Error("Fixture incomplete");
    lab.flags[ENDGAME_FORCE_EXTINCTION_FLAG] = true;
    model.hiddenSafety.deceptiveCapability = rating(100);
    model.hiddenSafety.deceptiveIntent = rating(100);
    rollout.endgame.gateResolutions.push({
      gate: "control",
      resolvedAt: rollout.run.tick,
      resultId: "loss-of-control",
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
    });

    const enter = createTransaction(rollout);
    enterContainmentFailure(enter);
    let state = enter.commit({ description: "enter forced extinction" }).state;

    const acknowledge = createTransaction(state);
    resolveContainmentFailureAction(
      acknowledge,
      content,
      "continue",
      new RandomOracleV1(state.run.seed),
    );
    state = acknowledge.commit({ description: "acknowledge containment signal" }).state;

    const respond = createTransaction(state);
    resolveContainmentFailureAction(
      respond,
      content,
      "trip-physical-breakers",
      new RandomOracleV1(state.run.seed),
    );
    state = respond.commit({ description: "resolve forced extinction" }).state;
    if (state.endgame.stage !== "containment-failure") {
      throw new Error("Containment failure missing");
    }

    expect(
      state.endgame.gateResolutions.find(
        (resolution) => resolution.gate === "emergency-containment",
      ),
    ).toMatchObject({ resultId: "emergency-failed", draw: 1 });
    expect(
      state.endgame.gateResolutions.find(
        (resolution) => resolution.gate === "extinction",
      ),
    ).toMatchObject({ resultId: "extinction", draw: 0 });
    expect(state.endgame.selectedEndingId).toBeDefined();
  });

  it("ends a containment failure cleanly while the candidate's incident is unresolved", () => {
    const reached = reachFinalReview();
    const rollout = mutable(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    if (rollout.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const model = rollout.models[rollout.endgame.candidateModelId];
    const artifact = model?.candidateArtifact;
    if (model === undefined || artifact === undefined)
      throw new Error("Fixture incomplete");
    artifact.lifecycle = "active-hazard";
    artifact.activeIncident = {
      id: `candidate-incident:${model.id}:0`,
      epoch: artifact.incidentEpoch,
      incidentClass: "evaluator-manipulation",
      kind: "active-incident",
      status: "unresolved",
      triggeredAt: rollout.run.tick,
      origin: "weekly-pressure",
      priorLifecycle: "formal-candidate",
    };
    rollout.endgame.gateResolutions.push({
      gate: "control",
      resolvedAt: rollout.run.tick,
      resultId: "loss-of-control",
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
    });
    const enter = createTransaction(rollout);
    enterContainmentFailure(enter);
    let state = enter.commit({ description: "enter containment failure" }).state;

    // Signal, response, propagation, outcome. The outcome's terminal ending
    // used to leave the incident on a terminal artifact and fail the commit.
    for (const actionId of [
      "continue",
      "trip-physical-breakers",
      "continue",
      "continue",
      "continue",
    ] as const) {
      if (state.run.status !== "active") break;
      state = dispatch(state, { kind: "resolve-containment-failure", actionId });
    }
    const ended = state.models[model.id]?.candidateArtifact;
    expect(state.endgame.stage).toBe("resolved");
    expect(ended?.lifecycle).toBe("terminal");
    expect(ended?.activeIncident).toBeUndefined();
  });

  /** A model outside every control, whose emergency response then fails. */
  function uncontained(deceptiveIntent: number, draw?: number) {
    const reached = reachFinalReview();
    const rollout = mutable(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    if (rollout.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const lab = rollout.labs[rollout.run.playerLabId];
    const model = rollout.models[rollout.endgame.candidateModelId];
    if (lab === undefined || model === undefined) throw new Error("Fixture incomplete");
    if (draw === undefined) lab.flags[ENDGAME_FORCE_EXTINCTION_FLAG] = true;
    model.hiddenSafety.deceptiveCapability = rating(100);
    model.hiddenSafety.deceptiveIntent = rating(deceptiveIntent);
    model.hiddenSafety.trueAlignment = rating(100);
    rollout.endgame.gateResolutions.push({
      gate: "control",
      resolvedAt: rollout.run.tick,
      resultId: "loss-of-control",
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
    });
    const enter = createTransaction(rollout);
    enterContainmentFailure(enter);
    let state = enter.commit({ description: "enter containment failure" }).state;
    class SetDraws extends RandomOracleV1 {
      override uniform(key: RandomKey): number {
        if (draw === undefined) return super.uniform(key);
        return JSON.stringify(key).includes('"emergency"') ? 0.999 : draw;
      }
    }
    const oracle = new SetDraws(state.run.seed);
    for (const action of ["continue", "trip-physical-breakers"] as const) {
      const tx = createTransaction(state);
      resolveContainmentFailureAction(tx, content, action, oracle);
      state = tx.commit({ description: action }).state;
    }
    if (state.endgame.stage !== "containment-failure") {
      throw new Error("Containment failure missing");
    }
    const gate = (id: string) =>
      state.endgame.stage === "containment-failure"
        ? state.endgame.gateResolutions.find((resolution) => resolution.gate === id)
        : undefined;
    return {
      endingId: state.endgame.selectedEndingId,
      emergency: gate("emergency-containment"),
      extinction: gate("extinction"),
      pathway: gate("extinction-pathway"),
    };
  }

  it("does not turn a low-intent operational containment failure into deliberate extinction", () => {
    const worst = uncontained(0);
    expect(worst.emergency).toMatchObject({ resultId: "emergency-failed", draw: 1 });
    expect(worst.extinction).toMatchObject({
      resultId: "extinction",
      probability: 0.03,
      draw: 0,
    });
    // Humanity can still be lost, but never through an invented betrayal.
    expect(worst.pathway).toBeUndefined();
    expect(worst.endingId).toBe("base:ending.nobody-meant-it");
    expect(uncontained(65).endingId).toBe("base:ending.nobody-meant-it");
    expect(uncontained(66).endingId).toMatch(
      /incubation|command-chain|grey-horizon|empty-patrol|tomb-atmosphere|every-side/,
    );
  });

  it("raises the odds of extinction steadily with intent, and never to nothing", () => {
    const chance = (intent: number) => uncontained(intent).extinction?.probability ?? -1;
    const chances = [0, 20, 35, 50, 65, 66, 80, 100].map(chance);
    expect(chances[0]).toBe(0.03);
    expect(chances[1]).toBe(0.03);
    for (const [index, value] of chances.entries()) {
      expect(value).toBeGreaterThanOrEqual(chances[index - 1] ?? 0);
    }
    expect(chances[6]).toBe(chances[7]);
    expect(chances[6]).toBeGreaterThan(0.25);
    // One point of a trait nobody can read exactly decides next to nothing.
    expect(Math.abs((chances[5] ?? 0) - (chances[4] ?? 1))).toBeLessThan(0.02);
    expect((chances[3] ?? 0) - 0.03).toBeCloseTo(((chances[6] ?? 0) - 0.03) / 2, 5);
  });

  it("usually leaves humanity alive when a harmless model gets out", () => {
    const survived = uncontained(0, 0.5);
    expect(survived.extinction).toMatchObject({ resultId: "civilisation-survives" });
    expect(survived.endingId).toBe("base:ending.no-one-holds-the-off-switch");
  });

  it("returns a contained rollout failure to final review at Access 0", () => {
    const reached = reachFinalReview();
    const rollout = mutable(
      dispatch(reached.state, {
        kind: "choose-deployment-mode",
        modeId: "guarded-public-demonstration",
      }),
    );
    if (rollout.endgame.stage !== "rollout") throw new Error("Rollout missing");
    const model = rollout.models[rollout.endgame.candidateModelId];
    if (model === undefined || rollout.aiCharacter === undefined) {
      throw new Error("Fixture incomplete");
    }
    // The candidate usually holds some access by the time a rollout fails.
    model.accessLevel = 3;
    rollout.aiCharacter.currentAccess = 3;
    if (model.candidateArtifact !== undefined) {
      model.candidateArtifact.maximumAccessEver = 3;
    }
    rollout.endgame.gateResolutions.push({
      gate: "control",
      resolvedAt: rollout.run.tick,
      resultId: "loss-of-control",
      visibleFactors: [],
      hiddenFactors: [],
      effects: [],
    });
    const enter = createTransaction(rollout);
    enterContainmentFailure(enter);
    let state = enter.commit({ description: "enter containment failure" }).state;

    const responseSucceeds = Object.assign(new RandomOracleV1(state.run.seed), {
      uniform: () => 0,
    });
    for (const actionId of [
      "continue",
      "sever-credentials-and-network",
      "continue",
      "continue",
      "continue",
    ] as const) {
      const action = createTransaction(state);
      resolveContainmentFailureAction(action, content, actionId, responseSucceeds);
      state = action.commit({ description: `containment action ${actionId}` }).state;
    }

    expect(state.endgame.stage).toBe("final-review");
    expect(state.models[model.id]?.accessLevel).toBe(0);
    expect(state.aiCharacter).toMatchObject({ modelId: model.id, currentAccess: 0 });
    // The next route asks the same questions, so the page has to tell them apart.
    const breaches = (of: typeof state) => {
      const shown = projectGameView(of, content, {
        viewerLabId: of.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      }).endgame;
      return shown.active ? shown.containedBreaches : undefined;
    };
    expect(breaches(reached.state)).toBe(0);
    expect(breaches(state)).toBe(1);
  });
});

describe("the public demonstration in the report", () => {
  it("is called a failure only when it took place", () => {
    const reported = (resultId: string) => {
      const tx = createTransaction(createState());
      recordProsperityResolutionBeat(tx, "medicine-biological-discovery", {
        gate: "benefit",
        resultId,
      } as unknown as Parameters<typeof recordProsperityResolutionBeat>[2]);
      return tx.commit({ description: "report" }).state.decisionLog.at(-1)?.summary;
    };
    expect(reported("benefit-demonstrated")).toMatch(/^MEDICINE DEMONSTRATION:/);
    expect(reported("benefit-missed")).toMatch(/^MEDICINE DEMONSTRATION MISSED:/);
    expect(reported("not-reached")).toMatch(
      /^The public demonstration never took place\./,
    );
  });
});
