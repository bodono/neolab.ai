import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { applyCommand } from "../../commands/apply.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { readMetric } from "../../engine/predicates.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { collectMandatoryTriggers, instantiateEvent } from "../../events/event-engine.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { CommandId, ModelId } from "../../model/ids.ts";
import { gameStateSchema } from "../../model/schema.ts";
import {
  calendarFromTick,
  type AutonomyEscalationState,
  type GameState,
} from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { projectSecrets } from "../../selectors/pact-view.ts";
import { advanceAutonomyEscalation } from "../autonomy-escalation.ts";
import {
  LATE_FIND_AFTER_WEEKS,
  LATE_FIND_GAP_WEEKS,
  advanceLateFinds,
  carriedMoves,
} from "../autonomy-late-finds.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const START = 620;

function oracle(draw: number): RandomOracle {
  return {
    uniform: () => draw,
    integer: (_key, minimum) => minimum,
    triangular: (_key, minimum) => minimum,
    weighted: (_key, weights) => Object.keys(weights)[0] as never,
    shuffle: (_key, values) => [...values],
  };
}
const ALWAYS = oracle(0);
const NEVER = oracle(0.999);

interface Move {
  readonly stage: AutonomyEscalationState["stage"];
  readonly at: number;
  readonly model?: "old" | "new";
  readonly answer?: string;
  readonly answeredAt?: number;
}

/** A lab whose last model, "Old", did these things, and whose new one runs with root. */
function lab(...moves: readonly Move[]): DeepMutable<GameState> {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.thomas-hassabi"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  setWeek(draft, START);
  const player = draft.labs[draft.run.playerLabId];
  const currentId = player?.models.currentModelId;
  const current = currentId === undefined ? undefined : draft.models[currentId];
  if (player === undefined || current === undefined) throw new Error("fixture missing");
  const old = structuredClone(current);
  old.id = "run:model:player:old" as ModelId;
  old.displayName = "Old";
  draft.models[old.id] = old;
  player.models.modelIds.push(old.id);
  current.accessLevel = 5;
  current.trueCapability.toolUse = rating(80);
  player.autonomy.escalations = moves.map((move, index) => ({
    id: `move-${String(index)}`,
    stage: move.stage,
    modelId: move.model === "new" ? current.id : old.id,
    detectedAt: tick(move.at),
    status:
      move.answer === undefined || move.answer === "ignored" ? "ignored" : "resolved",
    ...(move.answer === undefined
      ? {}
      : { responseTag: move.answer, resolvedAt: tick(move.answeredAt ?? move.at) }),
  }));
  return draft;
}

function setWeek(draft: DeepMutable<GameState>, week: number): void {
  draft.run.tick = tick(week);
  draft.run.calendar = calendarFromTick(draft.run.tick);
}

function player(state: Readonly<GameState>) {
  const found = state.labs[state.run.playerLabId];
  if (found === undefined) throw new Error("Player lab missing");
  return found;
}

/** One week of somebody outside looking. */
function look(state: GameState, random = ALWAYS): DeepMutable<GameState> {
  const tx = createTransaction(state);
  advanceLateFinds(tx, random);
  return structuredClone(
    tx.commit({ description: "somebody looks" }).state,
  ) as DeepMutable<GameState>;
}

function lateWindows(state: Readonly<GameState>) {
  return collectMandatoryTriggers(state, content).filter(({ definitionId }) =>
    definitionId.includes(".late-"),
  );
}

/** Opens the window that is due and presses a button on it. */
function answer(state: GameState, optionId: string): GameState {
  const [due] = lateWindows(state);
  if (due === undefined) throw new Error("No window is due");
  const opening = createTransaction(state);
  const instanceId = instantiateEvent(opening, content, contentId(due.definitionId), {
    source: "mandatory",
    triggerKey: due.triggerKey,
    tokens: due.tokens,
  });
  const opened = opening.commit({ description: "open the window" }).state;
  return applyCommand(opened, content, {
    kind: "respond-to-decision-event",
    meta: {
      commandId: "test:late-find" as CommandId,
      expectedTick: opened.run.tick,
      issuedBy: "player",
    },
    instanceId,
    optionId,
  }).state;
}

/** The step the new model takes when it takes one. */
function nextStep(state: GameState): string | undefined {
  const tx = createTransaction(state);
  advanceAutonomyEscalation(tx, content, ALWAYS);
  const before = player(state).autonomy.escalations.length;
  return player(tx.read()).autonomy.escalations.at(before)?.stage;
}

describe("moves the lab never saw", () => {
  const missed = { stage: "experiments", at: START - LATE_FIND_AFTER_WEEKS } as const;

  it("come to light later, all in one window", () => {
    const found = look(
      lab({ ...missed, at: missed.at - 30 }, missed, { ...missed, at: START - 1 }),
    );
    expect(player(found).autonomy.escalations.map(({ foundAt }) => foundAt)).toEqual([
      START,
      START,
      START,
    ]);
    const windows = lateWindows(found);
    expect(windows).toHaveLength(1);
    expect(windows[0]?.tokens["MODEL_NAME"]).toBe("Old");
    expect(readMetric(found, "player.safety.lateFinds")).toBe(3);
    expect(gameStateSchema.safeParse(found).success).toBe(true);
  });

  it("stay hidden while they are fresh, and while nobody happens to look", () => {
    expect(lateWindows(look(lab({ ...missed, at: missed.at + 1 })))).toEqual([]);
    expect(lateWindows(look(lab(missed), NEVER))).toEqual([]);
  });

  it("are told as the worst of them", () => {
    const found = look(lab(missed, { ...missed, stage: "intrusion" }));
    expect(lateWindows(found).map(({ definitionId }) => definitionId)).toEqual([
      "base:event.autonomy.late-intrusion",
    ]);
  });

  it("leave the first escape to its own window, and tell the later ones", () => {
    const state = lab({ ...missed, stage: "exfiltration" });
    expect(lateWindows(look(state))).toEqual([]);
    const tx = createTransaction(state);
    tx.update((draft) => {
      setWeek(draft, missed.at - 5);
    });
    instantiateEvent(tx, content, contentId("base:event.autonomy.egress-postmortem"), {
      source: "mandatory",
      triggerKey: "autonomy-egress-postmortem:1",
      tokens: { MODEL_NAME: "Older still" },
    });
    tx.update((draft) => {
      setWeek(draft, START);
    });
    const later = tx.commit({ description: "an earlier escape" }).state;
    expect(lateWindows(look(later)).map(({ definitionId }) => definitionId)).toEqual([
      "base:event.autonomy.late-copies",
    ]);
  });

  it("leave some quiet weeks between two windows", () => {
    const answered = structuredClone(
      answer(look(lab(missed)), "file-it"),
    ) as DeepMutable<GameState>;
    answered.labs[answered.run.playerLabId]?.autonomy.escalations.push({
      id: "another",
      stage: "experiments",
      modelId: "run:model:player:old" as ModelId,
      detectedAt: tick(START - 1),
      status: "ignored",
    });
    setWeek(answered, START + LATE_FIND_GAP_WEEKS - 1);
    expect(lateWindows(look(answered))).toEqual([]);
    setWeek(answered, START + LATE_FIND_GAP_WEEKS);
    expect(lateWindows(look(answered))).toHaveLength(1);
  });

  it("never come up once the lab has been through its logs", () => {
    const state = lab(missed, {
      stage: "intrusion",
      at: START - 5,
      answer: "rolled-back",
    });
    expect(carriedMoves(player(state).autonomy.escalations)).toEqual([]);
    expect(lateWindows(look(state))).toEqual([]);
  });
});

describe("what the next model learns", () => {
  it("skips the first step when an earlier model got away with something", () => {
    expect(nextStep(lab())).toBe("experiments");
    expect(nextStep(lab({ stage: "experiments", at: START - 50 }))).toBe("intrusion");
    expect(
      nextStep(lab({ stage: "experiments", at: START - 50, answer: "ignored" })),
    ).toBe("intrusion");
  });

  it("still has to break in before it can leave, whatever the others did", () => {
    expect(nextStep(lab({ stage: "exfiltration", at: START - 50 }))).toBe("intrusion");
  });

  it("learns nothing from a move that was dealt with", () => {
    for (const how of ["contained", "rolled-back"]) {
      expect(
        nextStep(lab({ stage: "experiments", at: START - 50, answer: how })),
        how,
      ).toBe("experiments");
    }
  });

  it("starts clean once the logs are read or published, and not when they are filed", () => {
    const found = look(lab({ stage: "experiments", at: START - 50 }));
    expect(nextStep(answer(found, "read-the-logs"))).toBe("experiments");
    expect(nextStep(answer(found, "publish-the-logs"))).toBe("experiments");
    expect(nextStep(answer(found, "file-it"))).toBe("intrusion");
  });
});

describe("the answer to a late find", () => {
  const found = (): GameState =>
    look(
      lab(
        { stage: "experiments", at: START - 50 },
        { stage: "experiments", at: START - 40 },
      ),
    );
  const autonomyView = (state: GameState) =>
    projectGameView(state, content, {
      viewerLabId: state.run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    }).models.autonomy;

  it("filed is one warning let pass, and a secret", () => {
    const filed = answer(found(), "file-it");
    expect(player(filed).autonomy.undetectedPressure).toBe(1);
    expect(autonomyView(filed).ignoredEscalations).toBe(1);
    expect(projectSecrets(filed).items.map(({ text }) => text)).toEqual([
      "the AI ran its own experiments at night and nobody asked why",
    ]);
    // It is in the lab's own list of incidents now, with what was done about it.
    expect(autonomyView(filed).incidents.map(({ answerLabel }) => answerLabel)).toEqual([
      "It came to light later, and you filed it",
      "It came to light later, and you filed it",
    ]);
  });

  it("read or published lets nothing pass, and hides nothing", () => {
    for (const how of ["read-the-logs", "publish-the-logs"]) {
      const answered = answer(found(), how);
      expect(player(answered).autonomy.undetectedPressure, how).toBe(0);
      expect(autonomyView(answered).ignoredEscalations, how).toBe(0);
      expect(projectSecrets(answered).items, how).toEqual([]);
      expect(gameStateSchema.safeParse(answered).success, how).toBe(true);
    }
  });

  it("shows nothing before somebody finds it", () => {
    const state = lab({ stage: "experiments", at: START - 50 });
    expect(autonomyView(state).incidents).toEqual([]);
    expect(autonomyView(state).ignoredEscalations).toBe(0);
  });
});
