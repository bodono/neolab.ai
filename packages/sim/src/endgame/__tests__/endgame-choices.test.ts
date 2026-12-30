import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import { answerEffectLines } from "../answer-effects.ts";
import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { validateCommand } from "../../commands/validate.ts";
import {
  createEndgamePlaytestState,
  type EndgamePlaytestScenarioId,
} from "../../developer/scenarios.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { collectInvariantViolations } from "../../engine/invariants.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { ModelId } from "../../model/ids.ts";
import { validateGameState } from "../../model/schema.ts";
import type {
  CrisisCapabilityProofHistoryEntryState,
  GameState,
} from "../../model/state.ts";
import { fraction, rating, tick } from "../../model/units.ts";
import { bestProsperityProgramme } from "../../prosperity/prosperity.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { rivalIntelligenceRatings } from "../../rivals/intelligence.ts";
import { projectEndgameView } from "../../selectors/endgame-view.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import {
  candidateDeclarationPauseFor,
  falseDawnPauseWeeks,
  falseDawnPauseWeeksFor,
} from "../candidate-programme.ts";
import { endgameClockStopReason } from "../clock-policy.ts";
import {
  canRepeatUnclearProof,
  completeCrisisProject,
  PRESSURE_COLLISIONS,
  pressureOptionWeeks,
  resolvePressureCollision,
} from "../crisis-stages.ts";
import { deploymentStrategies } from "../deployment-strategies.ts";
import { strongestCapabilityProof } from "../proof-assessment.ts";
import {
  DEPLOYMENT_MODE_RULES,
  deploymentRouteBlockers,
  prosperityProgrammeForRoute,
  rolloutWeeksFor,
} from "../resolution.ts";
import { rolloutDecisionContext, rolloutDecisionOptions } from "../rollout.ts";

const content = validateCompiledContent(rawBundle);

type CommandBody<T extends GameCommand = GameCommand> = T extends GameCommand
  ? Omit<T, "meta" | "labId">
  : never;

let sequence = 0;
function command(state: Readonly<GameState>, body: CommandBody): GameCommand {
  sequence += 1;
  return {
    ...body,
    meta: {
      commandId:
        `command:choices:${String(sequence)}` as GameCommand["meta"]["commandId"],
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
    labId: state.run.playerLabId,
  } as GameCommand;
}

const dispatch = (state: Readonly<GameState>, body: CommandBody): GameState =>
  applyCommand(state, content, command(state, body)).state;

const refusal = (state: Readonly<GameState>, body: CommandBody): string | undefined => {
  const result = validateCommand(state, content, command(state, body));
  return result.ok ? undefined : result.errors[0]?.message;
};

const scenario = (id: EndgamePlaytestScenarioId): DeepMutable<GameState> =>
  structuredClone(createEndgamePlaytestState(content, id)) as DeepMutable<GameState>;

function view(state: Readonly<GameState>) {
  return projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: rivalIntelligenceRatings(state),
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
}

function stageActions(state: Readonly<GameState>) {
  const { endgame } = view(state);
  if (!endgame.active) throw new Error("Endgame inactive");
  return endgame.stageActions;
}

/** The two qualified models of the fixture, while the lab is still choosing. */
function choosing(): {
  readonly state: DeepMutable<GameState>;
  readonly first: ModelId;
  readonly second: ModelId;
} {
  const state = scenario("endgame-multi-latent");
  if (state.endgame.stage !== "candidate-activation") throw new Error("Not choosing");
  const [first, second] = state.endgame.eligibleModelIds;
  if (first === undefined || second === undefined) throw new Error("Models missing");
  return { state, first, second };
}

/** A lab whose earlier model was The Caretaker, and which now holds a copy of it. */
function holdingProvenCopy() {
  const { state, first, second } = choosing();
  const caretaker = state.models[first];
  const copy = state.models[second];
  if (caretaker?.candidateArtifact === undefined || copy === undefined) {
    throw new Error("Models missing");
  }
  caretaker.flags["endgame:bounded-caretaker"] = true;
  caretaker.candidateArtifact.lifecycle = "deployed";
  delete state.lineageSIRecords[copy.lineageId];
  state.endgameHistory.qualifiedLineageCount -= 1;
  copy.lineageId = caretaker.lineageId;
  if (copy.candidateArtifact === undefined) throw new Error("Custody record missing");
  copy.candidateArtifact.lineageId = caretaker.lineageId;
  state.endgame = { stage: "inactive" };
  return { state, copy, copyId: second };
}

function proof(
  modelId: ModelId,
  verifierId: string,
  resultId: string,
): CrisisCapabilityProofHistoryEntryState {
  return {
    modelId,
    verifierId,
    resultId,
  } as unknown as CrisisCapabilityProofHistoryEntryState;
}

/** Safety planning after exams with these results, in order. */
function planningAfter(...results: readonly string[]): DeepMutable<GameState> {
  let state: GameState = scenario("endgame-disputed-proof");
  state = dispatch(state, {
    kind: "commit-capability-proof",
    challengeId: "generalist-gauntlet",
    verifierId: "blinded-internal",
  });
  while (state.endgame.stage === "confirmation") {
    if (state.endgame.capabilityProofHistory.length === 2) break;
    state = advanceOneTick(state, content).state;
  }
  const planning = structuredClone(state) as DeepMutable<GameState>;
  if (!("capabilityProofHistory" in planning.endgame)) throw new Error("No proof record");
  const latest = planning.endgame.capabilityProofHistory.at(-1);
  if (latest === undefined) throw new Error("No proof");
  planning.endgame = {
    ...planning.endgame,
    stage: "evidence-sprint",
    sprintStartedAt: planning.run.tick,
    minimumEndsAt: planning.run.tick,
    targetedResponseHistory: [],
    capabilityDisputeCount: results.filter((result) => result === "disputed").length,
    capabilityProofHistory: results.map((resultId, index) => ({
      ...structuredClone(latest),
      historyId: `${latest.historyId}:${String(index)}`,
      attemptIndex: index,
      resultId,
    })),
  };
  planning.run.autoPauseReasons = [];
  return planning;
}

describe("which model?", () => {
  it("adds a model that qualifies while the lab is choosing, and stops the clock", () => {
    const { state, first, second } = choosing();
    if (state.endgame.stage !== "candidate-activation") throw new Error("Not choosing");
    state.endgame.eligibleModelIds = [first];
    // Until the list is updated, the refusal must not claim that the model is ruled out.
    expect(refusal(state, { kind: "nominate-candidate", modelId: second })).toBe(
      "This model has only just qualified; it joins the list next week",
    );

    const next = advanceOneTick(state, content);
    expect(next.state.endgame).toMatchObject({ eligibleModelIds: [first, second] });
    expect(next.state.run.autoPauseReasons).toContain("agi-candidate");
    expect(next.domainEvents).toContainEqual({
      kind: "agi-candidate-detected",
      modelId: second,
    });
    expect(
      next.state.decisionLog.filter(
        ({ source }) => source?.id === "endgame.candidate-joined",
      ),
    ).toHaveLength(1);

    const quiet = advanceOneTick(next.state, content);
    expect(quiet.domainEvents).not.toContainEqual(
      expect.objectContaining({ kind: "agi-candidate-detected" }),
    );
    for (const modelId of [first, second]) {
      expect(refusal(quiet.state, { kind: "nominate-candidate", modelId })).toBe(
        undefined,
      );
    }
  });

  it("lets a copy of The Caretaker return after half the pause", () => {
    const { state, copy, copyId } = holdingProvenCopy();
    const until = state.run.tick + 52;
    state.endgameHistory.candidateDeclarationCooldownUntil = tick(until);
    expect(candidateDeclarationPauseFor(state, copy)).toBe(26);
    expect(candidateDeclarationPauseFor(state, copy, until - 26)).toBe(0);
    expect(refusal(state, { kind: "nominate-candidate", modelId: copyId })).toContain(
      "paused for 26 more weeks after The Caretaker",
    );
    expect(view(state).models.candidateProgramme.declarationCooldown).toMatchObject({
      untilTick: until,
      cause: "the-caretaker",
      provenCopyFromTick: until - 26,
    });

    const other = { ...copy, lineageId: "lineage:unrelated" as typeof copy.lineageId };
    expect(candidateDeclarationPauseFor(state, other)).toBe(52);

    state.endgameHistory.candidateDeclarationCooldownUntil = tick(state.run.tick + 26);
    expect(refusal(state, { kind: "nominate-candidate", modelId: copyId })).toBe(
      undefined,
    );
  });

  it("promises no early return to a lab that has no copy", () => {
    const { state, copyId } = holdingProvenCopy();
    state.endgameHistory.candidateDeclarationCooldownUntil = tick(state.run.tick + 52);
    const promise = (of: typeof state) =>
      view(of).models.candidateProgramme.declarationCooldown?.provenCopyFromTick;
    expect(promise(state)).toBeDefined();

    // Any model trained later is a new line, so most labs never hold a copy.
    const without = structuredClone(state);
    const gone = without.models[copyId]?.candidateArtifact;
    if (gone === undefined) throw new Error("Copy missing");
    gone.lifecycle = "verified-destroyed";
    expect(promise(without)).toBeUndefined();
  });

  it("needs no exam for a proven copy, and leaves its danger alone", () => {
    const { state, copyId } = holdingProvenCopy();
    const nominated = dispatch(state, { kind: "nominate-candidate", modelId: copyId });
    if (nominated.endgame.stage !== "evidence-sprint") {
      throw new Error(`Expected safety planning, got ${nominated.endgame.stage}`);
    }
    expect(nominated.endgame.evidence).toMatchObject({
      capabilityConfirmed: true,
      unresolvedAnomalyPressure: 0,
      defenceBonus: 0,
      controlBonus: 0,
    });
    expect(strongestCapabilityProof(nominated)).toMatchObject({
      resultId: "broadly-confirmed",
      evidenceStrength: 100,
    });
    expect(canRepeatUnclearProof(nominated)).toBe(false);
    expect(collectInvariantViolations(nominated)).toEqual([]);
    expect(() => validateGameState(structuredClone(nominated))).not.toThrow();

    const { endgame } = view(nominated);
    if (!endgame.active) throw new Error("Endgame inactive");
    // A proven model cannot turn out to be a False Dawn, so no pause is quoted.
    expect(endgame.commandRail.deployNow.falseDawnPauseWeeks).toBe(undefined);
    expect(endgame.candidate?.lineageFinding).toMatchObject({ genuine: true });
    expect(["pressure-collision", "final-review"]).toContain(
      dispatch(nominated, {
        kind: "commit-candidate-safety-response",
        responseId: "proceed-blind",
      }).endgame.stage,
    );
  });
});

describe("how hard to test it?", () => {
  it("sets the pause after a False Dawn by the best test behind the launch", () => {
    const model = "model:a" as ModelId;
    const other = "model:b" as ModelId;
    expect(falseDawnPauseWeeksFor("independent-institutional")).toBe(26);
    expect(falseDawnPauseWeeksFor("blinded-internal")).toBe(52);
    expect(falseDawnPauseWeeksFor("candidate-designed")).toBe(78);
    expect(falseDawnPauseWeeksFor(undefined)).toBe(78);

    expect(falseDawnPauseWeeks([], model)).toBe(78);
    const internal = proof(model, "blinded-internal", "ambiguous");
    expect(falseDawnPauseWeeks([internal], model)).toBe(52);
    const passed = proof(model, "independent-institutional", "broadly-confirmed");
    expect(falseDawnPauseWeeks([internal, passed], model)).toBe(26);
    // Launching against the examiner's advice, or on another model's test, earns nothing.
    const disputed = proof(model, "independent-institutional", "disputed");
    expect(falseDawnPauseWeeks([disputed], model)).toBe(78);
    expect(falseDawnPauseWeeks([passed], other)).toBe(78);
  });

  it("shows that pause before the test is chosen and before the launch", () => {
    const state = scenario("endgame-disputed-proof");
    const actions = stageActions(state);
    if (actions.kind !== "confirmation") throw new Error("Exam choice missing");
    expect(
      Object.fromEntries(
        actions.verifiers.map(({ id, falseDawnPauseWeeks: weeks }) => [id, weeks]),
      ),
    ).toEqual({
      "independent-institutional": 26,
      "blinded-internal": 52,
      "candidate-designed": 78,
    });
    const pause = () => {
      const { endgame } = view(state);
      return endgame.active ? endgame.commandRail.deployNow.falseDawnPauseWeeks : null;
    };
    expect(pause()).toBe(78);
    if (state.endgame.stage !== "confirmation") throw new Error("Not testing");
    const [result] = state.endgame.capabilityProofHistory;
    if (result === undefined) throw new Error("No proof");
    result.resultId = "ambiguous";
    expect(pause()).toBe(52);
  });

  it("allows exactly one more test after an unclear result", () => {
    expect(canRepeatUnclearProof(planningAfter("ambiguous"))).toBe(true);
    expect(canRepeatUnclearProof(planningAfter("disputed", "ambiguous"))).toBe(true);
    expect(canRepeatUnclearProof(planningAfter("ambiguous", "ambiguous"))).toBe(false);
    expect(canRepeatUnclearProof(planningAfter("broadly-confirmed"))).toBe(false);
    expect(canRepeatUnclearProof(planningAfter("ambiguous", "domain-confirmed"))).toBe(
      false,
    );

    const settled = planningAfter("ambiguous", "ambiguous");
    const actions = stageActions(settled);
    expect(actions.kind === "evidence-sprint" && actions.repeatProof).toBe(undefined);
    expect(
      refusal(settled, {
        kind: "commit-capability-proof",
        challengeId: "generalist-gauntlet",
        verifierId: "blinded-internal",
      }),
    ).toBeTypeOf("string");
  });

  it("runs the second test on the same model, then asks for the next step again", () => {
    const planning = planningAfter("ambiguous");
    const actions = stageActions(planning);
    if (actions.kind !== "evidence-sprint") throw new Error("Next step missing");
    expect(actions.repeatProof?.combinations.length).toBeGreaterThan(0);

    let state = dispatch(planning, {
      kind: "commit-capability-proof",
      challengeId: "generalist-gauntlet",
      verifierId: "blinded-internal",
    });
    expect(state.endgame.stage).toBe("confirmation");
    expect(collectInvariantViolations(state)).toEqual([]);
    for (let week = 0; week < 20 && state.endgame.stage === "confirmation"; week += 1) {
      if (state.endgame.capabilityProofHistory.length === 2) break;
      state = advanceOneTick(state, content).state;
    }
    if (!("capabilityProofHistory" in state.endgame)) throw new Error("Crisis closed");
    expect(state.endgame.capabilityProofHistory).toHaveLength(2);
    const disputed = state.endgame.capabilityProofHistory.at(-1)?.resultId === "disputed";
    expect(state.endgame.stage).toBe(disputed ? "confirmation" : "evidence-sprint");
    expect(canRepeatUnclearProof(state)).toBe(false);
  });

  it("still asks what to do when a model passes after a diagnosis", () => {
    let state: GameState = dispatch(planningAfter("ambiguous"), {
      kind: "commit-candidate-safety-response",
      responseId: "emergency-diagnosis",
    });
    for (let week = 0; week < 20 && !canRepeatUnclearProof(state); week += 1) {
      state = advanceOneTick(state, content).state;
    }
    // It paid for an answer, so it hears one, and then still has its one fix.
    const view = projectEndgameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    expect(view.active ? view.safetyWorkNote : undefined).toMatch(
      /^The diagnosis is done\. .+ at \d+–\d+ \(.+\)\. .*You can still choose one fix\.$/,
    );
    state = dispatch(state, {
      kind: "commit-capability-proof",
      challengeId: "generalist-gauntlet",
      verifierId: "blinded-internal",
    });
    const exam = Object.values(state.projects).find(
      ({ payload, status }) =>
        status === "active" &&
        payload.kind === "crisis" &&
        payload.projectType === "confirmation",
    );
    if (exam === undefined) throw new Error("No exam is running");
    const passing = new RandomOracleV1(state.run.seed);
    passing.uniform = () => 0.999;
    const tx = createTransaction(state);
    tx.update((draft) => {
      const project = draft.projects[exam.id];
      if (project !== undefined) project.status = "completed";
    });
    completeCrisisProject(tx, content, exam, passing);
    const { endgame } = tx.commit({ description: "pass the second exam" }).state;
    if (!("capabilityProofHistory" in endgame)) throw new Error("Crisis closed");
    expect(endgame.capabilityProofHistory.at(-1)?.resultId).toBe("broadly-confirmed");
    // A diagnosis answers nothing, so the lab has not yet chosen a safety response.
    expect(endgame.stage).toBe("evidence-sprint");
  });
});

describe("which route?", () => {
  it("picks a benefit programme that leaves the route open", () => {
    const state = planningAfter("broadly-confirmed");
    for (const modeId of [
      "guarded-public-demonstration",
      "narrow-prosperity-mission",
    ] as const) {
      const programme = prosperityProgrammeForRoute(state, content, modeId);
      if (state.endgame.stage !== "evidence-sprint") throw new Error("Not planning");
      const model = state.models[state.endgame.candidateModelId];
      if (model === undefined) throw new Error("Candidate missing");
      const readinessBlockers = deploymentRouteBlockers(
        state,
        modeId,
        model,
        programme.readiness,
        programme.id,
      ).filter((blocker) => /readiness|programme/i.test(blocker));
      expect(readinessBlockers, modeId).toEqual([]);
    }
  });

  it("passes over the best programme when the test did not cover it", () => {
    const state = planningAfter("domain-confirmed");
    if (state.endgame.stage !== "evidence-sprint") throw new Error("Not planning");
    const [exam] = state.endgame.capabilityProofHistory;
    if (exam === undefined) throw new Error("No exam");
    exam.claimScope = "physical-world-generality";
    exam.challengeId = "embodied-laboratory";
    state.endgame.evidence.prosperityReadinessBonus = 100;
    const covered = "materials-manufacturing-abundance";
    expect(bestProsperityProgramme(state, content, 100).id).not.toBe(covered);
    expect(
      prosperityProgrammeForRoute(state, content, "narrow-prosperity-mission").id,
    ).toBe(covered);
  });

  it("takes the weeks already saved off every route, down to a floor of three", () => {
    const state = planningAfter("broadly-confirmed");
    if (state.endgame.stage !== "evidence-sprint") throw new Error("Not planning");
    const modes = [
      "guarded-public-demonstration",
      "adaptive-monitored-rollout",
      "narrow-prosperity-mission",
    ] as const;
    for (const modeId of modes) {
      expect(rolloutWeeksFor(state, modeId)).toBe(
        DEPLOYMENT_MODE_RULES[modeId].rolloutWeeks,
      );
    }
    state.endgame.evidence.rolloutWeeksSaved = 3;
    for (const modeId of modes) {
      expect(rolloutWeeksFor(state, modeId)).toBe(
        Math.max(3, DEPLOYMENT_MODE_RULES[modeId].rolloutWeeks - 3),
      );
    }
    state.endgame.evidence.rolloutWeeksSaved = 50;
    expect(rolloutWeeksFor(state, "adaptive-monitored-rollout")).toBe(3);
  });
});

/** A finished trial that held control, waiting only for the final order. */
function finishedTrial(): DeepMutable<GameState> {
  let state: GameState = scenario("endgame-route-twist");
  for (let week = 0; week < 40; week += 1) {
    if (state.endgame.stage !== "rollout") throw new Error("Trial lost control");
    if (state.endgame.completedBeatIds.includes("settlement")) {
      return structuredClone(state) as DeepMutable<GameState>;
    }
    state = state.endgame.awaitingDecision
      ? dispatch(state, {
          kind: "resolve-rollout-decision",
          optionId:
            state.endgame.currentBeat === "first-operation"
              ? "cautious-operation"
              : "pause-and-harden",
        })
      : advanceOneTick(state, content).state;
  }
  throw new Error("The trial never finished");
}

it("keeps a contained pilot from an older save on the board until its trial ends", () => {
  const state = finishedTrial();
  if (state.endgame.stage !== "rollout") throw new Error("No trial");
  const { candidateModelId } = state.endgame;
  const offered = () =>
    deploymentStrategies(state, content, candidateModelId).map(({ id }) => id);
  expect(offered()).not.toContain("fortress-contained-pilot");
  state.endgame.deploymentModeId = "fortress-contained-pilot";
  expect(offered()).toContain("fortress-contained-pilot");
  expect(() => view(state)).not.toThrow();
});

describe("launching with an alarm open", () => {
  it.each([
    { draw: 0.2, stage: "containment-failure", result: "loss-of-control" },
    { draw: 0.999, stage: "world-waiting", result: "control-held" },
  ])("re-reads a finished trial's control check, here $result", (expected) => {
    const state = finishedTrial();
    if (state.endgame.stage !== "rollout") throw new Error("No trial");
    const model = state.models[state.endgame.candidateModelId];
    const lab = state.labs[state.run.playerLabId];
    const check = state.endgame.gateResolutions.find(({ gate }) => gate === "control");
    if (model?.candidateArtifact === undefined || lab === undefined || !check) {
      throw new Error("Fixture missing");
    }
    // The trial itself passed; only the alarm makes the low draw a loss.
    check.draw = fraction(expected.draw);
    check.probability = fraction(0.1);
    check.strength = 40;
    check.difficulty = 80;
    lab.safety.evalQuality = rating(0);
    lab.safety.practicalControlStrength = rating(0);
    lab.safety.securityPosture = rating(0);
    const route = model.accessLevel;
    model.candidateArtifact.lifecycle = "active-hazard";
    model.candidateArtifact.activeIncident = {
      id: `candidate-incident:${model.id}:late`,
      epoch: model.candidateArtifact.incidentEpoch,
      incidentClass: "suspicious-signal",
      kind: "warning",
      status: "unresolved",
      triggeredAt: state.run.tick,
      origin: "weekly-pressure",
      priorLifecycle: "formal-candidate",
      reviewOutcome: "benign-operational-cause",
    };
    expect(route).toBeGreaterThan(0);

    const { endgame } = view(state);
    if (!endgame.active) throw new Error("Endgame inactive");
    expect(endgame.commandRail.deployNow).toMatchObject({
      available: true,
      underAlarm: true,
    });
    const launched = dispatch(state, {
      kind: "transmit-deployment",
      modelId: model.id,
      confirmationText: `DEPLOY ${model.displayName}`,
    });
    expect(launched.endgame.stage).toBe(expected.stage);
    if (!("gateResolutions" in launched.endgame)) throw new Error("Checks missing");
    const after = launched.endgame.gateResolutions.find(({ gate }) => gate === "control");
    expect(after?.resultId).toBe(expected.result);
    expect(after?.probability).toBeGreaterThanOrEqual(0.4);
    expect(after?.draw).toBe(expected.draw);
    expect(after?.strength).toBe(52);
    expect(after?.visibleFactors.at(-1)).toMatchObject({ id: "open-alarm", value: 12 });
    // What the trial went on to show never happened if control was lost.
    expect(launched.endgame.gateResolutions.some(({ gate }) => gate === "benefit")).toBe(
      expected.stage === "world-waiting",
    );
    expect(collectInvariantViolations(launched)).toEqual([]);
    expect(() => validateGameState(structuredClone(launched))).not.toThrow();
    expect(() => view(launched)).not.toThrow();
  });
});

describe("bold or careful?", () => {
  it("lets one answer to every pressure event save weeks, and another wait", () => {
    for (const { id, options } of PRESSURE_COLLISIONS) {
      const weeks = options.map(pressureOptionWeeks);
      expect(
        weeks.filter(({ waits }) => waits === 3),
        id,
      ).toHaveLength(1);
      expect(
        weeks.filter(({ saves }) => saves === 3),
        id,
      ).toHaveLength(1);
      expect(
        weeks.some(({ waits, saves }) => waits > 0 && saves > 0),
        id,
      ).toBe(false);
    }
  });

  it("puts a price on every answer to a pressure event, and says it", () => {
    for (const { id, options } of PRESSURE_COLLISIONS) {
      for (const option of options) {
        const { waits } = pressureOptionWeeks(option);
        const costs = answerEffectLines(option.effects).filter(({ good }) => !good);
        expect(waits > 0 || costs.length > 0, `${id} ${option.id}`).toBe(true);
      }
    }
  });

  it("changes exactly what the window says an answer changes", () => {
    expect(
      answerEffectLines({ security: -5, evidence: 4, openQuestions: 2, control: 0 }),
    ).toEqual([
      { text: "+4 evidence", good: true },
      { text: "−5 security", good: false },
      { text: "+2 open safety questions", good: false },
    ]);
    const state = scenario("endgame-route-twist");
    if (state.endgame.stage !== "rollout") throw new Error("No trial");
    const before = state.endgame.evidence;
    for (const { id, effects } of rolloutDecisionOptions(state)) {
      const answered = dispatch(state, {
        kind: "resolve-rollout-decision",
        optionId: id,
      });
      if (answered.endgame.stage !== "rollout") throw new Error("Trial ended");
      const { evidence } = answered.endgame;
      expect(effects, id).toEqual(
        answerEffectLines({
          evidence: evidence.evidenceBonus - before.evidenceBonus,
          control: evidence.controlBonus - before.controlBonus,
          security: evidence.securityBonus - before.securityBonus,
          defence: evidence.defenceBonus - before.defenceBonus,
          legitimacy: evidence.legitimacyBonus - before.legitimacyBonus,
          prosperity: evidence.prosperityReadinessBonus - before.prosperityReadinessBonus,
          openQuestions:
            evidence.unresolvedAnomalyPressure - before.unresolvedAnomalyPressure,
        }),
      );
    }
  });

  it("carries a bold answer's weeks into the trial, and a careful one into containment", () => {
    const planning = planningAfter("broadly-confirmed");
    if (planning.endgame.stage !== "evidence-sprint") throw new Error("Not planning");
    const before = planning.endgame.evidence.defenceBonus;
    const claim = PRESSURE_COLLISIONS.find(({ id }) => id.endsWith("rival-agi-claim"));
    if (claim === undefined) throw new Error("Pressure event missing");
    const pressed = structuredClone(planning);
    const { sprintStartedAt, minimumEndsAt, ...crisis } = planning.endgame;
    expect(minimumEndsAt).toBe(sprintStartedAt);
    pressed.endgame = {
      ...crisis,
      stage: "pressure-collision",
      pressureEventId: claim.id,
      pressureCategory: claim.category,
      resolved: false,
      pressureScores: { rival: 1, political: 0, financial: 0, institutional: 0 },
      selectionDraw: fraction(0),
    };
    const answer = (optionId: "delay" | "comply" | "push-ahead") => {
      const tx = createTransaction(pressed);
      resolvePressureCollision(tx, optionId);
      const { state } = tx.commit({ description: `answer ${optionId}` });
      if (state.endgame.stage !== "pressure-collision") throw new Error("Event closed");
      return { state, crisis: state.endgame };
    };
    const bold = answer("push-ahead");
    expect(bold.crisis.evidence.rolloutWeeksSaved).toBe(3);
    expect(bold.crisis.delayEndsAt).toBe(undefined);
    expect(bold.crisis.evidence.defenceBonus).toBe(before);
    expect(rolloutWeeksFor(bold.state, "adaptive-monitored-rollout")).toBe(
      DEPLOYMENT_MODE_RULES["adaptive-monitored-rollout"].rolloutWeeks - 3,
    );
    const careful = answer("delay");
    expect(careful.crisis.evidence.rolloutWeeksSaved).toBe(undefined);
    expect(careful.crisis.delayEndsAt).toBe(pressed.run.tick + 3);
    expect(careful.crisis.evidence.defenceBonus).toBe(before + 4);
    const middle = answer("comply");
    expect(middle.crisis.evidence.rolloutWeeksSaved).toBe(undefined);
    expect(middle.crisis.delayEndsAt).toBe(undefined);
    // Showing a rival the evidence also shows it the locks.
    expect(middle.crisis.evidence.securityBonus).toBe(
      pressed.endgame.evidence.securityBonus - 5,
    );
    expect(() => validateGameState(structuredClone(bold.state))).not.toThrow();
  });

  it("says what each answer does to the trial, and does exactly that", () => {
    const state = scenario("endgame-route-twist");
    if (state.endgame.stage !== "rollout") throw new Error("No trial");
    const endsAt = state.endgame.rolloutEndsAt;
    const options = rolloutDecisionOptions(state);
    expect(options.map(({ id, weeksChange }) => [id, weeksChange])).toEqual([
      ["cautious-operation", 2],
      ["standard-operation", 0],
      ["delegate-operation", -2],
    ]);
    for (const { id, weeksChange } of options) {
      const answered = dispatch(state, {
        kind: "resolve-rollout-decision",
        optionId: id,
      });
      if (answered.endgame.stage !== "rollout") throw new Error("Trial ended");
      expect(answered.endgame.rolloutEndsAt - endsAt, id).toBe(weeksChange);
      expect(() => validateGameState(structuredClone(answered))).not.toThrow();
    }
  });

  it("offers no bold answer once the trial cannot get any shorter", () => {
    const state = scenario("endgame-route-twist");
    if (state.endgame.stage !== "rollout") throw new Error("No trial");
    const bold = () => rolloutDecisionOptions(state).at(-1);
    // Two checks remain, and each needs its own week.
    state.endgame.rolloutEndsAt = tick(state.run.tick + 3);
    expect(bold()).toMatchObject({ id: "delegate-operation", weeksChange: -1 });
    expect(bold()?.blocker).toBe(undefined);
    state.endgame.rolloutEndsAt = tick(state.run.tick + 2);
    expect(bold()).toMatchObject({
      weeksChange: -0,
      blocker: "The trial is already as short as it can be",
    });
    expect(
      refusal(state, {
        kind: "resolve-rollout-decision",
        optionId: "delegate-operation",
      }),
    ).toBe("The trial is already as short as it can be");
    expect(
      refusal(state, {
        kind: "resolve-rollout-decision",
        optionId: "standard-operation",
      }),
    ).toBe(undefined);
  });

  it("reaches the final order in time after the boldest answers, one check a week", () => {
    let state: GameState = scenario("endgame-route-twist");
    if (state.endgame.stage !== "rollout") throw new Error("No trial");
    const mutable = structuredClone(state) as DeepMutable<GameState>;
    if (mutable.endgame.stage !== "rollout") throw new Error("No trial");
    const beats: string[] = [];
    state = dispatch(mutable, {
      kind: "resolve-rollout-decision",
      optionId: "delegate-operation",
    });
    for (let week = 0; week < 30; week += 1) {
      if (state.endgame.stage !== "rollout") break;
      if (state.endgame.completedBeatIds.includes("settlement")) break;
      if (state.endgame.awaitingDecision) {
        beats.push(state.endgame.currentBeat);
        const twist = rolloutDecisionContext(state)?.title;
        state = dispatch(state, {
          kind: "resolve-rollout-decision",
          optionId: "push-through",
        });
        expect(twist).toBeTypeOf("string");
      }
      state = advanceOneTick(state, content).state;
    }
    expect(beats).toEqual(["stress-collision"]);
    // A bold trial may still lose control, but it never gets stuck.
    expect(["rollout", "containment-failure"]).toContain(state.endgame.stage);
    if (state.endgame.stage === "rollout") {
      expect(state.run.tick).toBe(state.endgame.rolloutEndsAt);
      expect(state.endgame.completedBeatIds).toEqual(
        expect.arrayContaining(["demonstration", "settlement"]),
      );
    }
  });

  it("holds the clock, and the event, until the trial's question is answered", () => {
    const state = scenario("endgame-route-twist");
    expect(endgameClockStopReason(state)).toBe("rollout-decision");
    expect(() => advanceOneTick(state, content)).toThrow(/waits for an answer/);
    if (state.endgame.stage !== "rollout") throw new Error("No trial");
    state.endgame.currentBeat = "stress-collision";
    state.endgame.stressKind = "custody-dispute";
    const title = rolloutDecisionContext(state)?.title;
    // Nothing that changes while the question is open may swap it for another.
    const model = state.models[state.endgame.candidateModelId];
    if (model === undefined) throw new Error("Candidate missing");
    model.hiddenSafety.deceptiveCapability = 99 as never;
    model.hiddenSafety.deceptiveIntent = 99 as never;
    model.hiddenSafety.situationalAwareness = 99 as never;
    expect(rolloutDecisionContext(state)?.title).toBe(title);
    state.endgame.stressKind = "reliability-failure";
    expect(rolloutDecisionContext(state)?.title).not.toBe(title);
  });
});
