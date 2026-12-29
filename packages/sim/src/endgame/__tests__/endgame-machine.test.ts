import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type ContentId,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame, type NewGameConfig } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { instantiateEvent } from "../../events/event-engine.ts";
import {
  advanceEventGeneration,
  collectMandatoryTriggers,
} from "../../events/event-engine.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { EventInstanceId, ModelId, ModelLineageId } from "../../model/ids.ts";
import type { GameState, ModelState } from "../../model/state.ts";
import { validateGameState } from "../../model/schema.ts";
import { cashMillions, rating } from "../../model/units.ts";
import {
  reconcileAutonomyModifiers,
  updateAutonomyWeekly,
} from "../../models/autonomy.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { calculateDomainOutput } from "../../research/research.ts";
import { projectEndgameView } from "../../selectors/endgame-view.ts";
import { projectEventQueueView } from "../../selectors/event-view.ts";
import { quoteTrainingRun, startTrainingRun } from "../../training/training.ts";
import {
  accessAcceleration,
  CANDIDATE_ACCESS_RULES,
  setCandidateAccess,
} from "../access.ts";
import { AGI_COMPONENT_TYPES, agiComponentFlag } from "../candidate-programme.ts";
import { registerCompletedTrainingArtifact } from "../candidate-lifecycle.ts";
import { quoteCapabilityProofProject } from "../crisis-stages.ts";
import { LAUNCH_INSPECTOR_FLAG } from "../opening-posture.ts";
import {
  detectAndEnterDeploymentCrisis,
  detectEndgameTrigger,
  nominateCandidate,
} from "../endgame-machine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function firstId<T>(record: Readonly<Record<string, T>>, label: string): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error(`No ${label} content`);
  return id;
}

function createState(): GameState {
  const config: NewGameConfig = {
    seed: seed128("1234567890abcdef1234567890abcdef"),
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

function qualifyPlayerModel(initial = createState()): {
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
    evidenceFlags: ["candidate-fixture"],
  };
  model.investedTotalFlop = 0;
  model.accessLevel = 0;
  for (const componentType of AGI_COMPONENT_TYPES) {
    lab.flags[agiComponentFlag(componentType)] = true;
  }

  const tx = createTransaction(state);
  expect(
    registerCompletedTrainingArtifact(tx, model.id, new RandomOracleV1(state.run.seed)),
  ).toBe(true);
  return {
    state: tx.commit({ description: "qualify exact candidate artifact" }).state,
    modelId: model.id,
  };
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
        `command:endgame-machine:${String(sequence)}` as GameCommand["meta"]["commandId"],
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
    labId: state.run.playerLabId,
  } as GameCommand).state;
}

describe("candidate access research acceleration", () => {
  function researchOutput(state: GameState): number {
    const programmeId = firstId(
      content.research.capabilityDomains,
      "research programme",
    ) as ContentId;
    return calculateDomainOutput(state, content, state.run.playerLabId, programmeId)
      .finalResearchPoints;
  }

  it("counts once in a crisis, exactly as the standing programme does before it", () => {
    const { state, modelId } = qualifyPlayerModel();
    const baseline = researchOutput(state);
    const expected = accessAcceleration(CANDIDATE_ACCESS_RULES[4], 95);

    const standing = structuredClone(state) as DeepMutable<GameState>;
    const standingModel = standing.models[modelId];
    if (standingModel?.candidateArtifact === undefined) {
      throw new Error("Candidate missing");
    }
    standingModel.accessLevel = 4;
    standingModel.candidateArtifact.maximumAccessEver = 4;
    const reconcile = createTransaction(standing);
    reconcileAutonomyModifiers(reconcile, standing.run.playerLabId);
    const beforeCrisis = reconcile.commit({ description: "standing access" }).state;
    expect(researchOutput(beforeCrisis) / baseline).toBeCloseTo(expected, 6);

    // Nominating the same model hands the acceleration over without a week in
    // which both, or neither, apply.
    const activation = structuredClone(beforeCrisis) as DeepMutable<GameState>;
    activation.endgame = {
      stage: "candidate-activation",
      enteredAt: activation.run.tick,
      eligibleModelIds: [modelId],
    };
    activation.run.phase = "crisis";
    const nomination = createTransaction(activation);
    nominateCandidate(nomination, modelId);
    const nominated = nomination.commit({ description: "nominate" }).state;
    expect(researchOutput(nominated) / baseline).toBeCloseTo(expected, 6);

    const week = createTransaction(nominated);
    updateAutonomyWeekly(week, content);
    const nextWeek = week.commit({ description: "a week in the crisis" }).state;
    expect(researchOutput(nextWeek) / baseline).toBeCloseTo(expected, 6);

    const lower = createTransaction(nextWeek);
    setCandidateAccess(
      lower,
      modelId,
      0,
      "command:lower-access" as GameCommand["meta"]["commandId"],
    );
    const view = projectEndgameView(nextWeek, content, {
      viewerLabId: nextWeek.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!view.active) throw new Error("Expected an active endgame view");
    // The ladder promises this model's speed-up, not a perfect model's.
    expect(
      view.aiCharacter?.accessOptions.map((option) => option.accelerationPercent),
    ).toEqual(
      ([0, 1, 2, 3, 4, 5] as const).map((level) =>
        Math.round((accessAcceleration(CANDIDATE_ACCESS_RULES[level], 95) - 1) * 100),
      ),
    );
    const lowered = lower.commit({ description: "revoke access" }).state;
    expect(researchOutput(lowered) / baseline).toBeCloseTo(1, 6);
  });
});

describe("Deployment Crisis candidate lifecycle", () => {
  it("requires the four works and capability gate, but no raw-FLOP gate", () => {
    const qualified = qualifyPlayerModel();
    expect(qualified.state.models[qualified.modelId]?.investedTotalFlop).toBe(0);
    expect(detectEndgameTrigger(qualified.state)).toEqual({
      kind: "player-agi-candidate",
      modelId: qualified.modelId,
    });
  });

  it("ignores rival flags and detects only a registered player artifact", () => {
    const state = createState() as DeepMutable<GameState>;
    const rivalModel = Object.values(state.models).find(
      (model) => model.ownerLabId !== state.run.playerLabId,
    );
    if (rivalModel === undefined) throw new Error("Rival model missing");
    rivalModel.flags["agi-candidate"] = true;
    expect(detectEndgameTrigger(state)).toBeNull();

    const qualified = qualifyPlayerModel(state);
    expect(detectEndgameTrigger(qualified.state)?.modelId).toBe(qualified.modelId);
  });

  it("takes back an open offer of a pact in the week the player has a candidate", () => {
    const qualified = qualifyPlayerModel();
    const tx = createTransaction(qualified.state);
    const offer = instantiateEvent(
      tx,
      content,
      contentId("base:event.rival.pact-first"),
      {
        source: "mandatory",
        triggerKey: "pact-offer:1",
        tokens: {},
      },
    );
    const { state } = advanceOneTick(tx.commit({ description: "offer" }).state, content);
    expect(state.endgame.stage).toBe("candidate-activation");
    expect(state.eventInstances[offer]?.status).toBe("invalidated");
    expect(state.world.pacingPact).toMatchObject({ answered: 1 });
  });

  it("pauses on an activation screen before the player nominates exact weights", () => {
    const qualified = qualifyPlayerModel();
    const result = advanceOneTick(qualified.state, content);

    expect(result.state.endgame).toMatchObject({
      stage: "candidate-activation",
      eligibleModelIds: [qualified.modelId],
    });
    expect(result.state.run.phase).toBe("crisis");
    expect(result.autoPauseReasons).toContain("agi-candidate");
    expect(result.state.aiCharacter).toBeUndefined();
    const activationView = projectEndgameView(result.state, content, {
      viewerLabId: result.state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    expect(activationView.maxClockSpeed).toBe("4x");
    if (!activationView.active) throw new Error("Expected an active endgame view");
    expect(activationView.stageActions.kind).toBe("candidate-activation");
    if (activationView.stageActions.kind !== "candidate-activation") {
      throw new Error("Expected candidate activation actions");
    }
    const safetyFindings = activationView.stageActions.options[0]?.safetyDossier.findings;
    expect(
      safetyFindings?.filter((finding) => finding.id !== "reliability"),
    ).toHaveLength(4);
    expect(
      safetyFindings?.find((finding) => finding.id === "true-alignment")?.firstEvaluation,
    ).toMatchObject({
      displayName: "Alignment Interview",
      ladderStep: 1,
      ladderLength: 5,
    });
    expect(result.state.presentationQueue).not.toContainEqual(
      expect.objectContaining({ kind: "autonomy-unlock" }),
    );
    const delayed = advanceOneTick(result.state, content);
    expect(delayed.state.run.tick).toBe(result.state.run.tick + 1);
    expect(() =>
      validateGameState(JSON.parse(JSON.stringify(result.state)) as unknown),
    ).not.toThrow();
  });

  it("lists the candidate with the best odds first", () => {
    const qualified = qualifyPlayerModel();
    // A second, independent lineage that first qualified at a measured FC of
    // 89 fixed a much lower public prior than the FC-95 artifact.
    const tx = createTransaction(qualified.state);
    const source = tx.read().models[qualified.modelId];
    if (source === undefined) throw new Error("Candidate source missing");
    const lowModelId = tx.allocateId("model", source.ownerLabId) as ModelId;
    tx.update((draft) => {
      const owner = draft.labs[source.ownerLabId];
      const low = structuredClone(draft.models[qualified.modelId]);
      if (owner === undefined || low === undefined) throw new Error("Fixture missing");
      low.id = lowModelId;
      low.lineageId = lowModelId as unknown as ModelLineageId;
      low.displayName = `${low.displayName}-B`;
      low.generationIndex += 1;
      delete low.candidateArtifact;
      if (low.measuredCapability !== undefined) {
        low.measuredCapability.frontierCapability = rating(89);
      }
      draft.models[lowModelId] = low;
      owner.models.modelIds.push(lowModelId);
    });
    expect(
      registerCompletedTrainingArtifact(
        tx,
        lowModelId,
        new RandomOracleV1(tx.read().run.seed),
      ),
    ).toBe(true);
    const activation = structuredClone(
      advanceOneTick(tx.commit({ description: "second lineage" }).state, content).state,
    ) as DeepMutable<GameState>;
    expect(activation.endgame.stage).toBe("candidate-activation");
    if (activation.endgame.stage !== "candidate-activation") return;
    activation.endgame.eligibleModelIds = [lowModelId, qualified.modelId];

    const view = projectEndgameView(activation, content, {
      viewerLabId: activation.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });
    if (!view.active || view.stageActions.kind !== "candidate-activation") {
      throw new Error("Expected candidate activation actions");
    }
    expect(
      view.stageActions.options.map((option) => [
        option.modelId,
        option.capabilityDerivedPrior?.percent,
      ]),
    ).toEqual([
      // The fixture plays the first difficulty, Fellowship, whose odds at the
      // gate start at 25% rather than Standard's 10%.
      [qualified.modelId, 51],
      [lowModelId, 26],
    ]);
  });

  it("formalises only the nominated artifact and retires stale autonomy prompts", () => {
    const qualified = qualifyPlayerModel();
    const activation = structuredClone(
      advanceOneTick(qualified.state, content).state,
    ) as DeepMutable<GameState>;
    activation.presentationQueue.push({
      key: `autonomy-unlock:${qualified.modelId}:5`,
      kind: "autonomy-unlock",
      attention: "modal",
      modelId: qualified.modelId,
      level: 5,
      createdAt: activation.run.tick,
    });
    activation.presentationQueue.push({
      key: `capability-tier:${qualified.modelId}:base:tier.research-prototype`,
      kind: "capability-tier",
      attention: "modal",
      modelId: qualified.modelId,
      definitionId: "base:tier.research-prototype" as ContentId,
      createdAt: activation.run.tick,
    });

    const nominated = dispatch(activation, {
      kind: "nominate-candidate",
      modelId: qualified.modelId,
    });
    expect(nominated.endgame).toMatchObject({
      stage: "confirmation",
      candidateModelId: qualified.modelId,
      capabilityProofHistory: [],
      targetedResponseHistory: [],
      capabilityDisputeCount: 0,
    });
    expect(nominated.models[qualified.modelId]?.candidateArtifact?.lifecycle).toBe(
      "formal-candidate",
    );
    expect(nominated.models[qualified.modelId]?.accessLevel).toBe(0);
    expect(nominated.aiCharacter?.modelId).toBe(qualified.modelId);
    expect(nominated.presentationQueue).not.toContainEqual(
      expect.objectContaining({ kind: "autonomy-unlock" }),
    );
    expect(nominated.presentationQueue).toContainEqual(
      expect.objectContaining({ kind: "capability-tier" }),
    );
    const declarationEvents = Object.values(nominated.eventInstances).filter(
      (instance) => instance.definitionId === "base:event.endgame.candidate-declaration",
    );
    expect(declarationEvents).toHaveLength(1);
    expect(declarationEvents[0]).toMatchObject({
      source: "mandatory",
      triggerKey: `agi-candidate:${qualified.modelId}:entry:${String(nominated.run.tick)}`,
      createdAt: nominated.run.tick,
      tokens: {
        MODEL_NAME: nominated.models[qualified.modelId]?.displayName,
        MODEL_ID: qualified.modelId,
      },
    });
    expect(nominated.run.autoPauseReasons).toContain("critical-event");
  });

  it.each(["queued", "active"] as const)(
    "requires an explicit choice to abandon %s training before formal nomination",
    (status) => {
      const qualified = qualifyPlayerModel();
      const training = createTransaction(qualified.state);
      const projectId = startTrainingRun(training, content, {
        labId: qualified.state.run.playerLabId,
        parentModelId: qualified.modelId,
        posture: "normal",
      });
      const authorised = training.commit({
        description: "authorise successor before nomination",
      }).state;
      const activation =
        status === "active"
          ? advanceOneTick(authorised, content).state
          : (() => {
              const activationTx = createTransaction(authorised);
              detectAndEnterDeploymentCrisis(activationTx);
              return activationTx.commit({ description: "offer candidate nomination" })
                .state;
            })();

      expect(activation.endgame.stage).toBe("candidate-activation");
      expect(activation.projects[projectId]?.status).toBe(status);
      expect(() =>
        dispatch(activation, {
          kind: "nominate-candidate",
          modelId: qualified.modelId,
        }),
      ).toThrow(/explicitly abandon it before formal nomination/);
      expect(() =>
        nominateCandidate(createTransaction(activation), qualified.modelId),
      ).toThrow(/Finish or explicitly abandon/);

      const nominated = dispatch(activation, {
        kind: "nominate-candidate",
        modelId: qualified.modelId,
        abandonInFlightTraining: true,
      });
      expect(nominated.endgame.stage).toBe("confirmation");
      expect(nominated.projects[projectId]?.status).toBe("cancelled");
      expect(
        nominated.labs[nominated.run.playerLabId]?.compute.reservations.some(
          (reservation) => reservation.projectId === projectId,
        ),
      ).toBe(false);
    },
  );

  it("blocks ordinary successor training throughout an active Deployment Crisis", () => {
    const qualified = qualifyPlayerModel();
    const activation = advanceOneTick(qualified.state, content).state;
    const nominated = dispatch(activation, {
      kind: "nominate-candidate",
      modelId: qualified.modelId,
    });

    expect(
      quoteTrainingRun(nominated, content, {
        labId: nominated.run.playerLabId,
        parentModelId: qualified.modelId,
        posture: "normal",
      }).blockers,
    ).toContain(
      "The lab has nominated a model, so ordinary training waits until the Deployment Crisis is over",
    );
  });

  it("self-heals a missing declaration event once for the active formal artifact", () => {
    const qualified = qualifyPlayerModel();
    const activation = advanceOneTick(qualified.state, content).state;
    const nominationTx = createTransaction(activation);
    // Direct engine nomination deliberately skips the command-layer event hook,
    // reproducing a state imported between formalisation and instantiation.
    nominateCandidate(nominationTx, qualified.modelId);
    const missing = nominationTx.commit({
      description: "formal candidate without event",
    });
    expect(
      Object.values(missing.state.eventInstances).filter(
        (instance) =>
          instance.definitionId === "base:event.endgame.candidate-declaration",
      ),
    ).toHaveLength(0);
    expect(collectMandatoryTriggers(missing.state, content)).toContainEqual(
      expect.objectContaining({
        triggerKey: `agi-candidate:${qualified.modelId}:entry:${String(missing.state.run.tick)}`,
        tokens: {
          MODEL_NAME: missing.state.models[qualified.modelId]?.displayName,
          MODEL_ID: qualified.modelId,
        },
      }),
    );

    const firstTx = createTransaction(missing.state);
    advanceEventGeneration(firstTx, content);
    const first = firstTx.commit({ description: "repair declaration event" }).state;
    const secondTx = createTransaction(first);
    advanceEventGeneration(secondTx, content);
    const second = secondTx.commit({ description: "repeat declaration detector" }).state;
    const declarations = Object.values(second.eventInstances).filter(
      (instance) => instance.definitionId === "base:event.endgame.candidate-declaration",
    );
    expect(declarations).toHaveLength(1);
    expect(collectMandatoryTriggers(second, content)).not.toContainEqual(
      expect.objectContaining({
        triggerKey: `agi-candidate:${qualified.modelId}:entry:${String(second.run.tick)}`,
      }),
    );
  });

  describe("with an investor's AGI clause signed", () => {
    const PANEL = "base:event.endgame.agi-clause-panel";
    const DECLARATION = "base:event.endgame.candidate-declaration";

    function declared(signed: boolean): GameState {
      const qualified = qualifyPlayerModel();
      const draft = structuredClone(qualified.state) as DeepMutable<GameState>;
      const lab = draft.labs[draft.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      if (signed) lab.flags["agi-clause:signed"] = true;
      return dispatch(advanceOneTick(draft, content).state, {
        kind: "nominate-candidate",
        modelId: qualified.modelId,
      });
    }
    const find = (state: GameState, definitionId: string) =>
      Object.values(state.eventInstances).filter(
        (instance) => instance.definitionId === definitionId,
      );
    function answer(state: GameState, definitionId: string, optionId: string): GameState {
      const instance = find(state, definitionId)[0];
      if (instance === undefined) throw new Error(`${definitionId} did not open`);
      return dispatch(state, {
        kind: "respond-to-decision-event",
        instanceId: instance.id,
        optionId,
      });
    }
    const quote = (state: GameState) =>
      quoteCapabilityProofProject(
        state,
        content,
        state.run.playerLabId,
        "generalist-gauntlet",
        "blinded-internal",
      );

    it("asks who decides on the day of the declaration, once, and only then", () => {
      expect(find(declared(false), PANEL)).toHaveLength(0);
      const signed = declared(true);
      expect(find(signed, PANEL)).toHaveLength(1);
      expect(find(signed, PANEL)[0]?.priority).toBeLessThan(
        find(signed, DECLARATION)[0]?.priority ?? 0,
      );
      expect(find(advanceOneTick(signed, content).state, PANEL)).toHaveLength(1);
    });

    it("has the panel slow the first proof down and sharpen it", () => {
      const signed = declared(true);
      const alone = quote(signed);
      const panel = answer(signed, PANEL, "convene-panel");
      expect(quote(panel)).toMatchObject({
        durationWeeks: alone.durationWeeks + 2,
        internallyReviewed: true,
        reviewWeeks: 2,
      });
      for (const optionId of ["say-so-yourself", "very-good-chatbot"])
        expect(quote(answer(signed, PANEL, optionId))).toMatchObject({
          durationWeeks: alone.durationWeeks,
          internallyReviewed: false,
          reviewWeeks: 0,
        });
    });

    it("sends the launch inspector to the lab that asked for one, once", () => {
      const plain = declared(false);
      const asked = structuredClone(plain) as DeepMutable<GameState>;
      const lab = asked.labs[asked.run.playerLabId];
      if (lab === undefined) throw new Error("Player lab missing");
      lab.flags[LAUNCH_INSPECTOR_FLAG] = true;
      lab.finance.cash = cashMillions(30_000);
      expect(quote(asked)).toMatchObject({
        durationWeeks: quote(plain).durationWeeks + 2,
        internallyReviewed: true,
        reviewWeeks: 2,
      });
      const begun = dispatch(asked, {
        kind: "commit-capability-proof",
        challengeId: "generalist-gauntlet",
        verifierId: "blinded-internal",
      });
      expect(begun.labs[begun.run.playerLabId]?.flags).not.toHaveProperty(
        LAUNCH_INSPECTOR_FLAG,
      );
    });

    it("runs the panel beside the review that the lab chose, in either order", () => {
      const signed = declared(true);
      const alone = quote(signed).durationWeeks;
      for (const [posture, weeks, reviewWeeks] of [
        ["quiet-review", 2, 2],
        ["rapid-push", 0, 2],
        ["notify-regulators", 2, 2],
      ] as const) {
        const panelLast = answer(
          answer(signed, DECLARATION, posture),
          PANEL,
          "convene-panel",
        );
        const panelFirst = answer(
          answer(signed, PANEL, "convene-panel"),
          DECLARATION,
          posture,
        );
        for (const state of [panelLast, panelFirst])
          expect(quote(state), posture).toMatchObject({
            durationWeeks: alone + weeks,
            internallyReviewed: true,
            reviewWeeks,
          });
      }
    });

    it("says what the panel does before the player chooses it", () => {
      const notes = (state: GameState): readonly string[] | undefined =>
        projectEventQueueView(state, content)
          .items.find((event) => event.definitionId === PANEL)
          ?.options.find((option) => option.optionId === "convene-panel")?.notes;
      expect(notes(declared(true))).toEqual([
        "The first proof takes 2 weeks longer and has a fifth less measurement error",
      ]);
      expect(notes(answer(declared(true), DECLARATION, "quiet-review"))).toEqual([
        "The first proof is already being reviewed. The panel joins in, which takes no longer and removes no more measurement error",
      ]);
    });
  });

  it("makes the three candidate-declaration postures mechanically distinct", () => {
    function declarationState(): {
      readonly state: GameState;
      readonly modelId: ModelState["id"];
      readonly eventId: EventInstanceId;
    } {
      const qualified = qualifyPlayerModel();
      const activation = advanceOneTick(qualified.state, content).state;
      const nominated = dispatch(activation, {
        kind: "nominate-candidate",
        modelId: qualified.modelId,
      });
      const declaration = Object.values(nominated.eventInstances).find(
        (instance) =>
          instance.definitionId === "base:event.endgame.candidate-declaration",
      );
      if (declaration === undefined) throw new Error("Declaration event missing");
      return { state: nominated, modelId: qualified.modelId, eventId: declaration.id };
    }

    const rapidFixture = declarationState();
    const rapidLabBefore = rapidFixture.state.labs[rapidFixture.state.run.playerLabId];
    const rapid = dispatch(rapidFixture.state, {
      kind: "respond-to-decision-event",
      instanceId: rapidFixture.eventId,
      optionId: "rapid-push",
    });
    const rapidLab = rapid.labs[rapid.run.playerLabId];
    expect(rapid.models[rapidFixture.modelId]?.accessLevel).toBe(3);
    expect(rapidLab?.safety.safetyCulture).toBe(
      Math.max(0, (rapidLabBefore?.safety.safetyCulture ?? 0) - 10),
    );
    expect(rapidLab?.organisation.hiddenInternalCandour).toBe(
      Math.max(0, (rapidLabBefore?.organisation.hiddenInternalCandour ?? 0) - 10),
    );
    expect(
      quoteCapabilityProofProject(
        rapid,
        content,
        rapid.run.playerLabId,
        "generalist-gauntlet",
        "blinded-internal",
      ).durationWeeks,
    ).toBe(2);

    const quietFixture = declarationState();
    const quietLabBefore = quietFixture.state.labs[quietFixture.state.run.playerLabId];
    const quiet = dispatch(quietFixture.state, {
      kind: "respond-to-decision-event",
      instanceId: quietFixture.eventId,
      optionId: "quiet-review",
    });
    const quietLab = quiet.labs[quiet.run.playerLabId];
    expect(quiet.models[quietFixture.modelId]?.accessLevel).toBe(0);
    expect(quietLab?.safety.evalQuality).toBe(quietLabBefore?.safety.evalQuality);
    expect(quietLab?.organisation.hiddenInternalCandour).toBe(
      Math.min(100, (quietLabBefore?.organisation.hiddenInternalCandour ?? 0) + 5),
    );
    expect(
      quoteCapabilityProofProject(
        quiet,
        content,
        quiet.run.playerLabId,
        "generalist-gauntlet",
        "blinded-internal",
      ).durationWeeks,
    ).toBe(6);
    // The two extra weeks have to buy something: a more accurate first proof.
    const quoteFor = (state: GameState) =>
      quoteCapabilityProofProject(
        state,
        content,
        state.run.playerLabId,
        "generalist-gauntlet",
        "blinded-internal",
      );
    expect(quoteFor(quiet).internallyReviewed).toBe(true);
    expect(quoteFor(rapid).internallyReviewed).toBe(false);
    expect(quoteFor(quietFixture.state).internallyReviewed).toBe(false);
    const proofsOf = (state: GameState) =>
      "capabilityProofHistory" in state.endgame
        ? state.endgame.capabilityProofHistory
        : [];
    const funded = structuredClone(quiet) as DeepMutable<GameState>;
    const fundedLab = funded.labs[funded.run.playerLabId];
    if (fundedLab === undefined) throw new Error("Player lab missing");
    fundedLab.finance.cash = cashMillions(30_000);
    const testing = dispatch(funded, {
      kind: "commit-capability-proof",
      challengeId: "generalist-gauntlet",
      verifierId: "blinded-internal",
    });
    let tested = testing;
    for (let week = 0; week < 8; week += 1) {
      if (proofsOf(tested).length > 0) break;
      tested = advanceOneTick(tested, content).state;
    }
    expect(proofsOf(tested)).toEqual([
      expect.objectContaining({ attemptIndex: 0, internallyReviewed: true }),
    ]);
    expect(quoteFor(tested).internallyReviewed).toBe(false);

    const regulatorFixture = declarationState();
    const regulatorLabBefore =
      regulatorFixture.state.labs[regulatorFixture.state.run.playerLabId];
    const regulator = dispatch(regulatorFixture.state, {
      kind: "respond-to-decision-event",
      instanceId: regulatorFixture.eventId,
      optionId: "notify-regulators",
    });
    const regulatorLab = regulator.labs[regulator.run.playerLabId];
    expect(regulator.models[regulatorFixture.modelId]?.accessLevel).toBe(0);
    expect(regulatorLab?.politics.governmentTrust).toBe(
      Math.min(100, (regulatorLabBefore?.politics.governmentTrust ?? 0) + 20),
    );
    expect(
      quoteCapabilityProofProject(
        regulator,
        content,
        regulator.run.playerLabId,
        "generalist-gauntlet",
        "blinded-internal",
      ).durationWeeks,
    ).toBe(4);
  });

  it("retains typed confirmation for the first critical candidate access grant", () => {
    const qualified = qualifyPlayerModel();
    const activation = advanceOneTick(qualified.state, content).state;
    const nominated = dispatch(activation, {
      kind: "nominate-candidate",
      modelId: qualified.modelId,
    });

    const unconfirmed: GameCommand = {
      kind: "set-candidate-access",
      meta: {
        commandId:
          "command:endgame-machine:unconfirmed" as GameCommand["meta"]["commandId"],
        expectedTick: nominated.run.tick,
        issuedBy: "player",
      },
      labId: nominated.run.playerLabId,
      modelId: qualified.modelId,
      level: 4,
    };
    expect(applyCommand.bind(undefined, nominated, content, unconfirmed)).toThrow(
      /Type “GRANT LAB CONTROL”/,
    );

    const granted = dispatch(nominated, {
      kind: "set-candidate-access",
      modelId: qualified.modelId,
      level: 4,
      confirmationText: "GRANT LAB CONTROL",
    });
    expect(granted.models[qualified.modelId]?.accessLevel).toBe(4);
    expect(granted.models[qualified.modelId]?.flags["endgame:access-granted:4"]).toBe(
      true,
    );
    expect(CANDIDATE_ACCESS_RULES[4].displayName).toBe("Laboratory operator");
  });
});
