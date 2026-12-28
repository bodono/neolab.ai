import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import {
  durableMoratoriumForecast,
  pauseVerdict,
  MORATORIUM_NEGOTIATION_WEEKS,
} from "../../endgame/moratorium.ts";
import { PAUSE_TALKS_TARGET, pauseTalksSupport } from "../../endgame/pause-talks.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { fraction, rating, tick } from "../../model/units.ts";
import { projectEventQueueView } from "../../selectors/event-view.ts";
import {
  collectMandatoryTriggers,
  instantiateEvent,
  resolveEventOption,
} from "../event-engine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const talks = Object.values(content.events.definitions).filter((definition) =>
  definition.telemetryTags.includes("pause-talks"),
);
const INSPECTORS = contentId("base:event.politics.pause-talks-inspectors");
const EXCEPTION = contentId("base:event.politics.pause-talks-exception");
const FIRST = contentId("base:event.politics.pause-talks-first-to-stop");
const INDEPENDENCE = 60;

/** The value, or a failed test: nothing here may be missing. */
function must<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("Something this test needs is missing");
  return value;
}

/** Week `week` of the talks about a Long Pause, after a withdrawal. */
function talking(week: number): GameState {
  const draft = structuredClone(
    createEndgamePlaytestState(content, "endgame-recovery"),
  ) as DeepMutable<GameState>;
  if (draft.endgame.stage !== "recovery") throw new Error("Not in recovery");
  const startedAt = draft.run.tick;
  draft.endgame.postRetirementChoice = "durable-moratorium";
  draft.endgame.moratoriumNegotiation = {
    context: "post-retirement",
    startedAt,
    resolvesAt: tick(startedAt + MORATORIUM_NEGOTIATION_WEEKS),
  };
  draft.endgame.evidence.reviewerIndependence = rating(INDEPENDENCE);
  draft.run.tick = tick(startedAt + week);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  return draft;
}

const opens = (state: GameState): readonly string[] =>
  collectMandatoryTriggers(state, content)
    .map((candidate) => candidate.definitionId)
    .filter((id) => talks.some((definition) => definition.id === id));

/** The state with this window open, and the state after one of its answers. */
function asked(state: GameState, eventId: typeof FIRST) {
  const tx = createTransaction(state);
  const instanceId = instantiateEvent(tx, content, eventId, {
    source: "mandatory",
    triggerKey: `test:${String(Object.keys(state.eventInstances).length)}`,
  });
  const open = tx.commit({ description: "ask" }).state;
  return {
    open,
    answer: (optionId: string): GameState => {
      const reply = createTransaction(open);
      resolveEventOption(reply, content, instanceId, optionId);
      return reply.commit({ description: optionId }).state;
    },
  };
}

/** What the open window says about the odds, answer by answer. */
const notes = (state: GameState): readonly string[] =>
  must(
    projectEventQueueView(state, content).items.find(
      (item) => item.definitionId === FIRST,
    ),
  ).options.map((option) => must(option.notes[0]));

const chance = (state: GameState): number =>
  durableMoratoriumForecast(state, content, INDEPENDENCE).probability;

describe("the eight weeks of talks about a Long Pause", () => {
  it("asks one question at a time, in the second, fourth and sixth week", () => {
    expect(
      Array.from({ length: MORATORIUM_NEGOTIATION_WEEKS }, (_, week) =>
        opens(talking(week)),
      ),
    ).toEqual([
      [],
      [],
      [INSPECTORS],
      [INSPECTORS],
      [EXCEPTION],
      [EXCEPTION],
      [FIRST],
      [FIRST],
    ]);
  });

  it("asks nothing when nobody is talking, or once the answer is in", () => {
    const quiet = structuredClone(talking(2)) as DeepMutable<GameState>;
    if (quiet.endgame.stage !== "recovery") throw new Error("Not in recovery");
    delete quiet.endgame.moratoriumNegotiation;
    expect(opens(quiet)).toEqual([]);
    const over = structuredClone(talking(2)) as DeepMutable<GameState>;
    if (over.endgame.stage !== "recovery") throw new Error("Not in recovery");
    over.endgame.moratoriumResolution = {} as unknown as NonNullable<
      typeof over.endgame.moratoriumResolution
    >;
    expect(opens(over)).toEqual([]);
  });

  it("arrives by itself when the talks are played week by week", () => {
    let state = talking(0);
    const seen: string[] = [];
    for (let week = 1; week < MORATORIUM_NEGOTIATION_WEEKS; week += 1) {
      state = advanceOneTick(state, content).state;
      const open = Object.values(state.eventInstances).find(
        (instance) =>
          instance.status === "unresolved" &&
          talks.some((definition) => definition.id === instance.definitionId),
      );
      if (open === undefined) continue;
      seen.push(open.definitionId);
      const tx = createTransaction(state);
      const option = must(content.events.definitions[open.definitionId]?.options[0]);
      resolveEventOption(tx, content, open.id, option.id);
      state = tx.commit({ description: "answer" }).state;
    }
    expect(seen).toEqual([INSPECTORS, EXCEPTION, FIRST]);
    expect(pauseTalksSupport(state)).toBe(18);
  });

  it("makes every generous answer cost something, and every careful one keep something", () => {
    expect(talks).toHaveLength(3);
    for (const { id, options } of talks) {
      const support = options.map((option) =>
        option.immediateEffects.flatMap((effect) =>
          effect.kind === "add-modifier" && effect.target === PAUSE_TALKS_TARGET
            ? [effect.value]
            : [],
        ),
      );
      expect(support.flat(), id).toHaveLength(options.length);
      expect(Math.max(...support.flat()), id).toBeGreaterThan(0);
      expect(Math.min(...support.flat()), id).toBeLessThan(0);
      for (const option of options) {
        expect(option.immediateEffects.length, option.id).toBeGreaterThan(1);
        // The odds beside an answer count only what it says to the table.
        for (const effect of option.immediateEffects) {
          expect(effect.kind).not.toBe("add-resource");
          if (effect.kind === "add-rating") {
            expect(effect.rating).not.toBe("governmentTrust");
          }
        }
      }
    }
  });

  it("moves the odds by exactly what the window said, even with full support", () => {
    const strong = structuredClone(talking(6)) as DeepMutable<GameState>;
    must(strong.labs[strong.run.playerLabId]).politics.governmentTrust = rating(100);
    for (const state of [talking(6), strong as GameState]) {
      const { open, answer } = asked(state, FIRST);
      const shown = notes(open);
      for (const [index, optionId] of ["go-first", "same-minute", "go-last"].entries()) {
        const now = /(\d+)% now/.exec(
          must(notes(asked(answer(optionId), FIRST).open)[0]),
        )?.[1];
        expect(shown[index]).toContain(`${now ?? "?"}% after this`);
      }
      expect(chance(answer("go-first"))).toBeGreaterThan(chance(open));
      expect(chance(answer("go-last"))).toBeLessThan(chance(open));
    }
  });

  it("says that a refused pause was close only when it was", () => {
    const refused = (draw: number, probability: number): boolean | undefined =>
      pauseVerdict({ draw: fraction(draw), probability: fraction(probability) })
        .pauseWasClose;
    expect(refused(0.66, 0.59)).toBe(true);
    expect(refused(0.9, 0.59)).toBe(false);
    expect(pauseVerdict()).toEqual({});
  });

  it("is forgotten when the talks are over", () => {
    const after = structuredClone(
      asked(talking(6), FIRST).answer("go-first"),
    ) as DeepMutable<GameState>;
    expect(pauseTalksSupport(after)).toBe(10);
    if (after.endgame.stage !== "recovery") throw new Error("Not in recovery");
    after.endgame.moratoriumNegotiation = {
      context: "post-retirement",
      startedAt: tick(after.run.tick + 26),
      resolvesAt: tick(after.run.tick + 34),
    };
    after.run.tick = tick(after.run.tick + 26);
    expect(pauseTalksSupport(after)).toBe(0);
  });
});
