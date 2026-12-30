import { describe, expect, it } from "vitest";

import { validateCompiledContent, type CompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { applyCommand } from "../../commands/apply.ts";
import type { GameCommand } from "../../commands/types.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame, type NewGameConfig } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { ModelId, ModelLineageId } from "../../model/ids.ts";
import { validateGameState } from "../../model/schema.ts";
import type { GameState, ModelState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  projectGameView,
  type CandidateArrivalPresentationQueueItemView,
  type GameView,
} from "../../selectors/game-view.ts";
import { registerCompletedTrainingArtifact } from "../candidate-lifecycle.ts";
import { AGI_COMPONENT_TYPES, agiComponentFlag } from "../candidate-programme.ts";
import { detectAndEnterDeploymentCrisis } from "../endgame-machine.ts";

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
        `command:candidate-arrival:${String(sequence)}` as GameCommand["meta"]["commandId"],
      expectedTick: state.run.tick,
      issuedBy: "player",
    },
    labId: state.run.playerLabId,
  } as GameCommand).state;
}

function view(state: GameState): GameView {
  return projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: {},
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
}

function arrivals(
  state: GameState,
): readonly CandidateArrivalPresentationQueueItemView[] {
  return view(state).presentationQueue.filter(
    (item) => item.kind === "candidate-arrival",
  );
}

function arrival(state: GameState): CandidateArrivalPresentationQueueItemView {
  const [item, ...more] = arrivals(state);
  if (item === undefined || more.length > 0) throw new Error("Expected one arrival");
  return item;
}

/** A second qualified model from a line of its own, finished a week later. */
function withNewcomer(
  state: GameState,
  original: ModelId,
): { readonly state: GameState; readonly modelId: ModelId } {
  const modelId = "run:model:lab:player:newcomer" as ModelId;
  const tx = createTransaction(state);
  tx.update((draft) => {
    const source = draft.models[original];
    const lab = draft.labs[draft.run.playerLabId];
    if (source === undefined || lab === undefined) throw new Error("Fixture missing");
    const { candidateArtifact: _artifact, ...copy } = structuredClone(source);
    draft.models[modelId] = {
      ...copy,
      id: modelId,
      displayName: "Newcomer-1",
      lineageId: "run:lineage:lab:player:newcomer" as ModelLineageId,
      trainedAt: draft.run.tick,
    };
    lab.models.modelIds.push(modelId);
  });
  registerCompletedTrainingArtifact(tx, modelId, new RandomOracleV1(state.run.seed));
  detectAndEnterDeploymentCrisis(tx);
  return { state: tx.commit({ description: "a newcomer qualifies" }).state, modelId };
}

describe("an alarm about a candidate", () => {
  it.each([
    ["suspicious-signal", 8],
    ["persistence-attempt", 8],
    ["credential-access", 6],
    ["evaluator-manipulation", 6],
    ["copying-attempt", 6],
    ["local-containment-breach", 4],
  ] as const)("words a new %s differently from the %i before it", (kind, lines) => {
    const qualified = qualifyPlayerModel();
    const state = structuredClone(qualified.state) as DeepMutable<GameState>;
    const artifact = state.models[qualified.modelId]?.candidateArtifact;
    if (artifact === undefined) throw new Error("Candidate missing");
    const headlineAfter = (earlier: number): string => {
      const history = Array.from({ length: earlier }, (_, index) => ({
        id: `alarm:${String(index)}`,
        epoch: index,
        incidentClass: kind,
        kind: "warning" as const,
        triggeredAt: tick(index),
        resolvedAt: tick(index),
        origin: "weekly-pressure" as const,
        priorLifecycle: artifact.lifecycle,
      }));
      artifact.incidentHistory = history;
      state.presentationQueue = [
        {
          key: "candidate-containment-incident:new",
          kind: "candidate-containment-incident",
          attention: "modal",
          modelId: qualified.modelId,
          incidentId: "alarm:new",
          incidentClass: kind,
          incidentKind: "warning",
          origin: "weekly-pressure",
          createdAt: tick(500),
        },
      ];
      const [item] = view(state).presentationQueue;
      if (item?.kind !== "candidate-containment-incident") throw new Error("no alarm");
      return item.headline;
    };
    const headlines = Array.from({ length: lines }, (_, earlier) =>
      headlineAfter(earlier),
    );
    expect(new Set(headlines).size).toBe(lines);
    expect(headlineAfter(lines)).toBe(headlines[0]);
  });
});

describe("the arrival of the player's own candidate", () => {
  it("announces it in the week it qualifies, in place of the evaluation pop-up", () => {
    const qualified = qualifyPlayerModel();
    const before = structuredClone(qualified.state) as DeepMutable<GameState>;
    const [tierId] = content.capabilityTiers.orderedIds.slice(-1);
    if (tierId === undefined) throw new Error("Capability tiers missing");
    before.presentationQueue.push({
      key: `capability-tier:${qualified.modelId}:7`,
      kind: "capability-tier",
      attention: "modal",
      definitionId: tierId,
      modelId: qualified.modelId,
      createdAt: before.run.tick,
    });
    expect(arrivals(before)).toHaveLength(0);

    const { state } = advanceOneTick(before, content);
    expect(state.endgame.stage).toBe("candidate-activation");
    expect(arrival(state)).toMatchObject({
      modelId: qualified.modelId,
      createdAtTick: state.run.tick,
      earlierCrises: 0,
      earlierArrivals: 0,
      othersOffered: 0,
      nextTest: { displayName: "Alignment Interview" },
    });
    expect(
      state.presentationQueue.filter(({ kind }) => kind === "capability-tier"),
    ).toHaveLength(0);
    expect(() =>
      validateGameState(JSON.parse(JSON.stringify(state)) as unknown),
    ).not.toThrow();
  });

  it("has new words when the list opens again for the same model", () => {
    const { state, modelId } = qualifyPlayerModel();
    const first = advanceOneTick(state, content).state;
    expect(arrival(first)?.earlierArrivals).toBe(0);
    // The checks after another model's shutdown close the list for a while.
    const again = structuredClone(first) as DeepMutable<GameState>;
    again.endgame = { stage: "inactive" };
    again.presentationQueue = [];
    const second = advanceOneTick(again, content).state;
    expect(arrival(second)).toMatchObject({ modelId, earlierArrivals: 1 });
    // A save from before the windows were counted goes on from the models it announced.
    const older = structuredClone(again);
    const lab = older.labs[older.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    delete lab.flags["endgame:arrivals-shown"];
    expect(arrival(advanceOneTick(older, content).state)?.earlierArrivals).toBe(1);
  });

  it("offers a test that the lab can order today before one that it can't", () => {
    const { state } = advanceOneTick(qualifyPlayerModel().state, content);
    const { nextTest } = arrival(state);
    if (nextTest === undefined) throw new Error("A new candidate has tests left");
    expect(nextTest.blocker).toBeUndefined();
    expect(nextTest.quickestWeeks).toBeLessThanOrEqual(nextTest.durationWeeks);

    const broke = structuredClone(state) as DeepMutable<GameState>;
    const lab = broke.labs[broke.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.finance.cash = -1e9 as typeof lab.finance.cash;
    lab.aura.spendable = 0;
    lab.compute.lots = [];
    expect(arrival(broke).nextTest?.blocker).toMatch(/\S/);
  });

  it("says the odds are unknowable and nothing was tested when nothing was", () => {
    const { state } = advanceOneTick(qualifyPlayerModel().state, content);
    const item = arrival(state);
    expect(item.genuineChance?.label).toMatch(/%$/);
    expect(item.safety).toMatchObject({ headline: "Unknown", measured: [] });
    expect(item.safety.untested).toHaveLength(4);
  });

  it("counts the lab's launch from the day the candidate arrives", () => {
    const { state } = advanceOneTick(qualifyPlayerModel().state, content);
    const before = view(state).race;
    const name = arrival(state).modelDisplayName;
    expect(before?.launch.detail).toMatch(new RegExp(`^Once you nominate ${name}\\. `));
    expect(before?.headline).not.toContain("no candidate");

    const nominated = dispatch(state, {
      kind: "nominate-candidate",
      modelId: arrival(state).modelId as ModelId,
    });
    expect(view(nominated).race?.launch.weeks).toBe(before?.launch.weeks);
    expect(view(nominated).race?.launch.kind).toBe(before?.launch.kind);
  });

  it("does not celebrate a model again when its containment review is over", () => {
    const { state: qualified, modelId } = qualifyPlayerModel();
    const detect = (state: GameState): GameState => {
      const tx = createTransaction(state);
      detectAndEnterDeploymentCrisis(tx);
      return tx.commit({ description: "look for candidates" }).state;
    };
    const first = detect(qualified);
    expect(arrivals(first)).toHaveLength(1);
    const { state: both } = withNewcomer(first, modelId);

    const reviewed = structuredClone(both) as DeepMutable<GameState>;
    const artifact = reviewed.models[modelId]?.candidateArtifact;
    if (artifact === undefined || reviewed.endgame.stage !== "candidate-activation") {
      throw new Error("Fixture missing");
    }
    reviewed.presentationQueue = [];
    reviewed.endgame.eligibleModelIds = reviewed.endgame.eligibleModelIds.filter(
      (offered) => offered !== modelId,
    );
    artifact.incidentHistory.push({
      id: "candidate-incident:reviewed",
      epoch: 0,
      incidentClass: "credential-access",
      kind: "active-incident",
      triggeredAt: reviewed.run.tick,
      resolvedAt: reviewed.run.tick,
      origin: "weekly-pressure",
      priorLifecycle: "capability-qualified-latent-candidate",
    });
    const back = detect(reviewed);
    expect(
      back.endgame.stage === "candidate-activation" ? back.endgame.eligibleModelIds : [],
    ).toContain(modelId);
    expect(arrivals(back)).toHaveLength(0);
    expect(back.decisionLog.at(-1)?.summary).toContain(
      "What it did stays on its record.",
    );
  });

  it("announces a newcomer in place of an older arrival", () => {
    const first = advanceOneTick(qualifyPlayerModel().state, content).state;
    const older = arrival(first).modelId as ModelId;
    const joined = withNewcomer(first, older);
    expect(arrival(joined.state)).toMatchObject({
      modelId: joined.modelId,
      modelDisplayName: "Newcomer-1",
      justTrained: true,
      othersOffered: 1,
    });
  });

  it("drops the news once the candidate is nominated", () => {
    const { state } = advanceOneTick(qualifyPlayerModel().state, content);
    const nominated = dispatch(state, {
      kind: "nominate-candidate",
      modelId: arrival(state).modelId as ModelId,
    });
    expect(
      nominated.presentationQueue.filter(({ kind }) => kind === "candidate-arrival"),
    ).toHaveLength(0);
  });

  it("drops the news when the model leaves the list, at once on screen", () => {
    const { state } = advanceOneTick(qualifyPlayerModel().state, content);
    const gone = structuredClone(state) as DeepMutable<GameState>;
    gone.endgame = { stage: "inactive" };
    expect(gone.presentationQueue).toContainEqual(
      expect.objectContaining({ kind: "candidate-arrival" }),
    );
    expect(arrivals(gone)).toHaveLength(0);
  });
});
