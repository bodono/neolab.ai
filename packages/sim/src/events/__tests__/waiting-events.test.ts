import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import {
  FIRST_WAIT_DECISION_WEEK,
  LAST_WAIT_DECISION_WEEKS_LEFT,
  nominationWait,
  RIVAL_NEARLY_READY_WEEKS,
} from "../../endgame/nomination-wait.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  collectMandatoryTriggers,
  instantiateEvent,
  resolveEventOption,
} from "../event-engine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const waiting = Object.values(content.events.definitions).filter((definition) =>
  definition.telemetryTags.includes("waiting"),
);
const FOOLED_US = contentId("base:event.rival.waiting-fooled-us");
const WHY_YOU_STOPPED = contentId("base:event.rival.waiting-why-you-stopped");
const TIRED_TEAM = contentId("base:event.rival.waiting-tired-team");
const QUIET_WEEKS = contentId("base:event.research.waiting-quiet-weeks");

type Outcome = "false-dawn" | "the-caretaker";
type Effect = EventDefinition["options"][number]["immediateEffects"][number];

/** Week `week` of a pause that began when a launch turned out not to be the real thing. */
function paused(week: number, length = 26, outcome: Outcome = "false-dawn"): GameState {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  const began = 900;
  draft.run.tick = tick(began + week);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  for (const model of Object.values(draft.models)) {
    for (const key of Object.keys(
      model.trueCapability,
    ) as (keyof typeof model.trueCapability)[])
      model.trueCapability[key] = rating(80);
  }
  const modelId = draft.labs[draft.run.playerLabId]?.models.currentModelId;
  if (modelId === undefined) throw new Error("Player model missing");
  draft.endgameHistory.candidateDeclarationCooldownUntil = tick(began + length);
  draft.endgameHistory.closedCrises = [
    { modelId, openedAt: tick(began - 20), closedAt: tick(began), outcome },
  ] as unknown as NonNullable<DeepMutable<GameState>["endgameHistory"]["closedCrises"]>;
  return draft;
}

/** Week `week` of the recovery after a withdrawal. */
function recovering(week: number): DeepMutable<GameState> {
  const draft = structuredClone(
    createEndgamePlaytestState(content, "endgame-recovery"),
  ) as DeepMutable<GameState>;
  const obligation = draft.endgameHistory.recoveryObligation;
  if (draft.endgame.stage !== "recovery" || obligation === undefined) {
    throw new Error("Recovery scenario is not in recovery");
  }
  draft.run.tick = tick(obligation.recoveryStartedAt + week);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  for (const model of Object.values(draft.models)) {
    for (const key of Object.keys(
      model.trueCapability,
    ) as (keyof typeof model.trueCapability)[])
      model.trueCapability[key] = rating(80);
  }
  return draft;
}

function withoutLaunches(state: GameState): GameState {
  const draft = structuredClone(state) as DeepMutable<GameState>;
  for (const rival of Object.values(draft.world.rivals)) delete rival.candidateCountdown;
  return draft;
}

/** The waiting decision that opens this week, if one does. */
const opens = (state: GameState): readonly string[] =>
  collectMandatoryTriggers(state, content)
    .map((candidate) => candidate.definitionId)
    .filter((id) => waiting.some((definition) => definition.id === id));

describe("decisions while the lab may not nominate", () => {
  it("knows when the lab is waiting, and why", () => {
    expect(nominationWait(paused(5))).toEqual({
      cause: "false-dawn",
      startedAt: 900,
      endsAt: 926,
    });
    expect(nominationWait(paused(5, 52, "the-caretaker"))?.cause).toBe("the-caretaker");
    expect(nominationWait(paused(26))).toBe(undefined);

    const obligation = recovering(5).endgameHistory.recoveryObligation;
    expect(nominationWait(recovering(5))).toEqual({
      cause: "withdrawal",
      startedAt: obligation?.recoveryStartedAt,
      endsAt: obligation?.recoveryEndsAt,
    });
  });

  it("does not wait for the choice that comes when a recovery ends", () => {
    const state = recovering(5);
    if (state.endgame.stage !== "recovery") throw new Error("Not in recovery");
    expect(state.endgame.postRetirementChoice).toBe(undefined);
    expect(opens(state)).toEqual([WHY_YOU_STOPPED]);
  });

  it("arrives by itself in a recovery played week by week", () => {
    let state: GameState = createEndgamePlaytestState(content, "endgame-recovery");
    const started = state.run.tick;
    const arrived = (): number | undefined =>
      Object.values(state.eventInstances).find(
        (instance) => instance.definitionId === WHY_YOU_STOPPED,
      )?.createdAt;
    while (arrived() === undefined && state.run.tick < started + 8) {
      state = advanceOneTick(state, content).state;
    }
    expect(state.endgame.stage).toBe("recovery");
    expect((arrived() ?? Infinity) - started).toBeLessThanOrEqual(
      FIRST_WAIT_DECISION_WEEK + 1,
    );
  });

  it("stays quiet while a Long Pause is negotiated or the next step is undecided", () => {
    const talking = recovering(5);
    if (talking.endgame.stage !== "recovery") throw new Error("Not in recovery");
    talking.endgame.moratoriumNegotiation = {
      context: "post-retirement",
      startedAt: talking.run.tick,
      resolvesAt: tick(talking.run.tick + 8),
    };
    expect(opens(talking)).toEqual([]);

    const undecided = structuredClone(paused(5)) as DeepMutable<GameState>;
    undecided.endgameHistory.pendingFalseDawnChoice = {} as unknown as NonNullable<
      typeof undecided.endgameHistory.pendingFalseDawnChoice
    >;
    expect(opens(undecided)).toEqual([]);
  });

  it("opens one decision at a time, about what has just happened first", () => {
    expect(opens(paused(5))).toEqual([FOOLED_US]);
    expect(opens(recovering(5))).toEqual([WHY_YOU_STOPPED]);
    expect(opens(withoutLaunches(paused(5, 52, "the-caretaker")))).toEqual([QUIET_WEEKS]);
  });

  it("waits a few weeks, and stops before the wait is nearly over", () => {
    const first = FIRST_WAIT_DECISION_WEEK;
    const last = 26 - LAST_WAIT_DECISION_WEEKS_LEFT;
    expect(opens(paused(first - 1))).toEqual([]);
    expect(opens(paused(first))).toHaveLength(1);
    expect(opens(paused(last))).toHaveLength(1);
    expect(opens(paused(last + 1))).toEqual([]);
  });

  it("brings no more for eight weeks, and never the same one twice", () => {
    const tx = createTransaction(paused(5, 78));
    const instance = instantiateEvent(tx, content, FOOLED_US, { source: "mandatory" });
    resolveEventOption(tx, content, instance, "publish");
    const answered = tx.commit({ description: "answered" }).state;
    const later = (weeks: number): GameState => {
      const draft = structuredClone(answered) as DeepMutable<GameState>;
      draft.run.tick = tick(answered.run.tick + weeks);
      draft.run.calendar = calendarFromTick(draft.run.tick);
      return withoutLaunches(draft);
    };
    expect(opens(later(7))).toEqual([]);
    expect(opens(later(8))).toEqual([QUIET_WEEKS]);
    expect(opens(later(40))).not.toContain(FOOLED_US);
  });

  it("asks about a rival's launch only while one is coming", () => {
    const onlyTiredTeam = {
      ...content,
      events: {
        ...content.events,
        definitions: { [TIRED_TEAM]: content.events.definitions[TIRED_TEAM] },
      },
    } as CompiledContent;
    const state = structuredClone(
      withoutLaunches(recovering(5)),
    ) as DeepMutable<GameState>;
    expect(collectMandatoryTriggers(state, onlyTiredTeam)).toEqual([]);
    const rival = Object.values(state.world.rivals)[0];
    if (rival === undefined) throw new Error("No rival");
    const launchIn = (weeks: number) => {
      rival.candidateCountdown = {
        status: "active",
        completesAt: state.run.tick + weeks,
      } as unknown as NonNullable<typeof rival.candidateCountdown>;
      return collectMandatoryTriggers(state, onlyTiredTeam);
    };
    // The team says that the launch is close, so it may not come a year early.
    expect(launchIn(RIVAL_NEARLY_READY_WEEKS + 1)).toEqual([]);
    expect(launchIn(RIVAL_NEARLY_READY_WEEKS)).toHaveLength(1);
  });
});

describe("what the decisions do", () => {
  const slows = (effect: Effect): boolean =>
    effect.kind === "add-modifier" &&
    effect.target === "world.rival.progress" &&
    effect.value < 1;
  const hurts = (effect: Effect): boolean =>
    (effect.kind === "add-modifier" &&
      effect.target !== "world.rival.progress" &&
      (effect.operation === "multiply" ? effect.value < 1 : effect.value < 0)) ||
    (effect.kind === "add-resource" && effect.amount < 0) ||
    (effect.kind === "add-rating" &&
      (["governmentAttention", "strategicDependence", "captureConcern"].includes(
        effect.rating,
      )
        ? effect.amount > 0
        : effect.amount < 0));

  it("has six, five of which can slow the rivals down", () => {
    expect(waiting).toHaveLength(6);
    const race = waiting.filter((definition) =>
      definition.options.some((option) =>
        [
          ...option.immediateEffects,
          ...option.checks.flatMap((check) =>
            check.outcomes.flatMap((outcome) => outcome.effects),
          ),
        ].some(slows),
      ),
    );
    expect(race).toHaveLength(5);
  });

  it("never slows the rivals for nothing", () => {
    for (const definition of waiting) {
      for (const option of definition.options) {
        const label = `${definition.id} ${option.id}`;
        if (option.immediateEffects.some(slows)) {
          expect(option.immediateEffects.some(hurts), label).toBe(true);
        }
        // Where it's a gamble instead, the other result has to cost something.
        for (const check of option.checks) {
          const lucky = check.outcomes.filter((outcome) => outcome.effects.some(slows));
          if (lucky.length === 0) continue;
          const unlucky = check.outcomes.filter((outcome) => !lucky.includes(outcome));
          expect(unlucky.length, label).toBeGreaterThan(0);
          for (const outcome of unlucky)
            expect(outcome.effects.some(hurts), label).toBe(true);
        }
      }
    }
  });
});
