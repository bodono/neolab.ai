import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import {
  createEndgamePlaytestState,
  type EndgamePlaytestScenarioId,
} from "../../developer/scenarios.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import {
  AGI_COMPONENT_TYPES,
  agiComponentFlag,
} from "../../endgame/candidate-programme.ts";
import { resolveRolloutDecision } from "../../endgame/rollout.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { CommandId, LabId } from "../../model/ids.ts";
import type { GameState } from "../../model/state.ts";
import { cashMillions, tick } from "../../model/units.ts";
import { agiComponentBuildingFlag } from "../../rivals/candidate-programme-race.ts";
import { projectGameView } from "../game-view.ts";
import { nearestRivalLine } from "../race-view.ts";

const content = validateCompiledContent(rawBundle);

function scenario(id: EndgamePlaytestScenarioId): DeepMutable<GameState> {
  return structuredClone(
    createEndgamePlaytestState(content, id),
  ) as DeepMutable<GameState>;
}

function view(state: GameState) {
  return projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: Object.fromEntries(
      Object.keys(state.world.rivals).map((labId) => [labId, 90]),
    ),
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
}

function race(state: GameState) {
  const projected = view(state).race;
  if (projected === undefined) throw new Error("No race");
  return projected;
}

/** Puts a live candidate, `weeks` from launch, in the hands of the nth rival. */
function rivalCandidate(state: DeepMutable<GameState>, weeks: number, index = 0): string {
  const labId = Object.keys(state.world.rivals).sort()[index] as LabId | undefined;
  const rival = labId === undefined ? undefined : state.world.rivals[labId];
  const modelId =
    labId === undefined ? undefined : state.labs[labId]?.models.currentModelId;
  if (labId === undefined || rival === undefined || modelId === undefined) {
    throw new Error("Rival missing");
  }
  rival.candidateCountdown = {
    modelId,
    startedAt: state.run.tick,
    completesAt: tick(state.run.tick + weeks),
    status: "active",
    modifiers: {
      baseWeeks: weeks,
      safetyCommitmentWeeks: 0,
      raceUrgencyWeeks: 0,
      politicalProcessWeeks: 0,
      incidentDelayWeeks: 0,
      sharedStandardsWeeks: 0,
      finalWeeks: weeks,
    },
    estimateNoiseUnit: 0,
    finalYearWarningIssued: false,
  };
  return labId;
}

describe("the race view", () => {
  it("counts the weeks until another model may be nominated", () => {
    const state = scenario("endgame-rival");
    rivalCandidate(state, 60);
    expect(race(state).launch.opensInWeeks).toBeUndefined();
    state.endgameHistory.candidateDeclarationCooldownUntil = tick(state.run.tick + 51);
    expect(race(state).launch).toMatchObject({
      kind: "no-candidate",
      opensInWeeks: 51,
      detail: "You may nominate a model again in 51 weeks.",
    });
  });

  it("is absent until somebody has a candidate, and appears for a rival's", () => {
    const state = scenario("endgame-rival");
    expect(view(state).race).toBeUndefined();

    const started = advanceOneTick(state, content).state;
    const shown = race(started);
    expect(shown.rivals).toHaveLength(1);
    expect(shown.launch.kind).toBe("no-candidate");
    expect(shown.position).toBe("behind");
    expect(shown.headline).toContain("You have not nominated a model.");
    expect(shown.rivalsWithoutCandidate).toHaveLength(
      Object.keys(started.world.rivals).length - 1,
    );
  });

  it("tells a lab without a candidate what it still lacks", () => {
    const state = scenario("endgame-rival");
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    const detail = (): string => race(advanceOneTick(state, content).state).launch.detail;
    for (const componentType of AGI_COMPONENT_TYPES) {
      lab.flags[agiComponentFlag(componentType)] = false;
    }
    expect(detail()).toMatch(
      /^4 of the 4 works to finish: at least \d+ weeks\. You also need a stronger model\.$/,
    );
    const [last, ...finished] = AGI_COMPONENT_TYPES;
    for (const componentType of finished) {
      lab.flags[agiComponentFlag(componentType)] = true;
    }
    expect(detail()).toMatch(/^1 of the 4 works to finish: at least \d+ weeks?\./);
    if (last === undefined) throw new Error("No works");
    lab.flags[agiComponentFlag(last)] = true;
    expect(detail()).toBe(
      "All four works stand. You need a model good enough to nominate.",
    );
  });

  it("counts the player's fastest launch in weeks before a route is chosen", () => {
    const shown = race(scenario("endgame-disputed-proof"));
    expect(shown.launch.kind).toBe("earliest");
    expect(shown.launch.label).toBe(`${String(shown.launch.weeks)} weeks`);
    // No route can be planned until a proof supports the claim, so its weeks count.
    const parts = /^At least (\d+) weeks? for a proof, then (\d+) for the .+\.$/.exec(
      shown.launch.detail,
    );
    expect(shown.launch.weeks).toBe(Number(parts?.[1]) + Number(parts?.[2]));
    expect(shown.headline).toMatch(
      /^No rival is preparing a launch yet\. You are in front\./,
    );
    expect(shown.position).toBeUndefined();
  });

  it("names the rivals that are closest while nobody has a candidate", () => {
    const state = scenario("endgame-disputed-proof");
    const rivalIds = Object.keys(state.world.rivals).sort() as LabId[];
    const [last, ...finished] = AGI_COMPONENT_TYPES;
    for (const labId of rivalIds) {
      const lab = state.labs[labId];
      if (lab === undefined || last === undefined) throw new Error("Rival missing");
      for (const works of finished) lab.flags[agiComponentFlag(works)] = true;
      lab.flags[agiComponentFlag(last)] = false;
      lab.flags[agiComponentBuildingFlag(last)] = state.run.tick;
    }
    expect(race(state).headline).toBe(
      "No rival is preparing a launch yet. You are in front. All four rivals are building the last of the four works.",
    );
    // A rival's candidate is nearer than any building site.
    rivalCandidate(state, 20);
    expect(race(state).nearestRival).toBeUndefined();
    expect(race(state).headline).not.toContain("the last of the four works");
  });

  it("finds words for every stage of the rivals' works", () => {
    const lab = (labName: string, completed: number, building: number) => ({
      labName,
      candidateWorks: { completed, building },
    });
    const line = nearestRivalLine;
    expect(line([])).toBeUndefined();
    // One building site is not close to anything yet.
    expect(line([lab("A", 0, 1), lab("B", 0, 0)])).toBeUndefined();
    expect(line([lab("A", 1, 0), lab("B", 0, 1)])).toBe("A has 1 of the 4 works.");
    expect(line([lab("A", 2, 1), lab("B", 2, 0)])).toBe(
      "A has 2 of the 4 works and is building the next.",
    );
    expect(line([lab("A", 2, 1), lab("B", 2, 2), lab("C", 1, 1)])).toBe(
      "Two rivals have 2 of the 4 works and are building the next.",
    );
    expect(line([lab("A", 3, 1), lab("B", 3, 0)])).toBe(
      "A is building the last of the four works.",
    );
    expect(line([lab("A", 4, 0), lab("B", 3, 1)])).toBe(
      "A has all four works and waits for a model it dares to launch.",
    );
  });

  it("counts the proof before a nomination too, and says when none can start", () => {
    const listed = scenario("endgame-multi-latent");
    expect(race(listed).launch.detail).toMatch(
      /^Once you nominate .+\. At least \d+ weeks? for a proof, then \d+ for the .+\.$/,
    );

    const broke = scenario("endgame-disputed-proof");
    const lab = broke.labs[broke.run.playerLabId];
    if (lab === undefined) throw new Error("Player lab missing");
    lab.finance.cash = cashMillions(0);
    const { launch, headline } = race(broke);
    expect(launch.kind).toBe("held");
    expect(launch.weeks).toBeUndefined();
    expect(launch.detail).toMatch(/^A launch needs a proof first\. .+\.$/);
    expect(headline).toContain("your own launch is blocked");
  });

  it("lists every rival candidate in weeks, closest first", () => {
    const state = scenario("endgame-disputed-proof");
    const slower = rivalCandidate(state, 40, 0);
    const faster = rivalCandidate(state, 15, 1);
    const shown = race(state);
    expect(shown.rivals.map((rival) => rival.labId)).toEqual([faster, slower]);
    for (const rival of shown.rivals) {
      expect(rival.estimateLabel).toMatch(/weeks$/);
      expect(rival.timing).toBe(`in ${rival.estimateLabel}`);
    }
    expect(shown.headline).toContain(shown.rivals[0]?.labName);
  });

  it("says who is ahead from the estimate, never from the exact date", () => {
    const base = scenario("endgame-disputed-proof");
    const ours = race(base).launch.weeks ?? 0;
    const positions = [ours + 40, ours, 0].map((weeks) => {
      const state = structuredClone(base);
      rivalCandidate(state, weeks);
      const shown = race(state);
      const [soonest, latest] = shown.rivals[0]?.estimateRangeWeeks ?? [0, 0];
      expect(shown.position).toBe(
        ours < soonest ? "ahead" : ours > latest ? "behind" : "close",
      );
      return shown.position;
    });
    expect(positions[0]).toBe("ahead");
    expect(positions).toContain("close");
  });

  it("counts a committed route down, and shows when only the order is missing", () => {
    const waiting = scenario("endgame-route-twist");
    expect(race(waiting).launch.kind).toBe("scheduled");
    // The trial's clock stands still until its question is answered.
    expect(() => advanceOneTick(waiting, content)).toThrow(/waits for an answer/);
    const answer = createTransaction(waiting);
    resolveRolloutDecision(
      answer,
      content,
      "standard-operation",
      "test:race-answer" as CommandId,
    );
    const state = structuredClone(
      answer.commit({ description: "answer the trial" }).state,
    ) as DeepMutable<GameState>;
    const first = race(state).launch;
    expect(first.kind).toBe("scheduled");
    const next = race(advanceOneTick(state, content).state).launch;
    expect(next.weeks).toBe((first.weeks ?? 0) - 1);

    if (state.endgame.stage !== "rollout") throw new Error("Rollout missing");
    state.endgame.currentBeat = "settlement";
    state.endgame.awaitingDecision = true;
    rivalCandidate(state, 30);
    expect(race(state)).toMatchObject({
      launch: { kind: "ready", label: "Ready now", weeks: 0 },
      position: "ahead",
    });
    expect(race(state).headline).toContain("you can launch now");
  });

  it("says when an alarm blocks the player's launch instead of counting on", () => {
    for (const id of ["endgame-disputed-proof", "endgame-route-twist"] as const) {
      const state = scenario(id);
      rivalCandidate(state, 20);
      if (!("candidateModelId" in state.endgame)) throw new Error("No candidate");
      const artifact = state.models[state.endgame.candidateModelId]?.candidateArtifact;
      if (artifact === undefined) throw new Error("Artifact missing");
      artifact.activeIncident = {
        id: "incident:test",
        modelId: state.endgame.candidateModelId,
        incidentClass: "containment-breach",
        openedAt: state.run.tick,
        priorLifecycle: artifact.lifecycle,
        status: "unresolved",
      } as unknown as NonNullable<typeof artifact.activeIncident>;
      const shown = race(state);
      expect(shown.launch.kind, id).toBe("held");
      expect(shown.launch.weeks, id).toBeUndefined();
      expect(shown.position, id).toBe("behind");
      expect(shown.headline, id).toContain("Your own launch is blocked.");
    }
  });

  it("goes when the run ends", () => {
    const state = scenario("endgame-route-twist");
    state.run.status = "lost";
    expect(view(state).race).toBeUndefined();
  });
});
