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
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { EventInstanceId } from "../../model/ids.ts";
import {
  calendarFromTick,
  type GameState,
  type IncidentState,
} from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  GOVERNMENT_TRUST_FLOOR_BASE,
  governmentTrustFloor,
  updateGovernmentWeekly,
} from "../politics.ts";
import { RECORD_FADES_WEEKS, RECORD_LARGEST, safetyRecord } from "../safety-record.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const NOW = 600;

function game(): DeepMutable<GameState> {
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
  draft.run.tick = tick(NOW);
  draft.run.calendar = calendarFromTick(NOW);
  draft.incidents = [];
  return draft;
}

function incident(
  state: DeepMutable<GameState>,
  category: IncidentState["category"],
  at = NOW,
): void {
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  if (modelId === undefined) throw new Error("fixture missing");
  state.incidents.push({
    key: `test:${String(state.incidents.length)}`,
    modelId,
    occurredAt: tick(at),
    observedSeverity: rating(80),
    category,
    contained: true,
    catastropheLegal: false,
    audit: [],
  });
}

function refuse(
  state: DeepMutable<GameState>,
  tag = "government-response:refused",
): void {
  state.decisionMemories.push({
    key: "test.refused",
    subjects: [{ type: "lab", labId: state.run.playerLabId }],
    tags: [tag],
    createdAt: tick(NOW),
    sourceEventInstanceId: "event:test" as EventInstanceId,
  } as DeepMutable<GameState>["decisionMemories"][number]);
}

describe("what the government remembers", () => {
  it("is nothing for a careful lab", () => {
    const state = game();
    incident(state, "minor");
    expect(safetyRecord(state)).toEqual({ items: [], total: 0 });
    expect(governmentTrustFloor(state)).toBe(GOVERNMENT_TRUST_FLOOR_BASE);
  });

  it("lowers the level that trust climbs back to", () => {
    const state = game();
    incident(state, "critical");
    refuse(state);
    expect(safetyRecord(state).total).toBe(16);
    expect(governmentTrustFloor(state)).toBe(GOVERNMENT_TRUST_FLOOR_BASE - 16);
    const player = state.labs[state.run.playerLabId];
    if (player === undefined) throw new Error("fixture missing");
    player.politics.governmentTrust = rating(GOVERNMENT_TRUST_FLOOR_BASE - 16);
    const tx = createTransaction(state);
    updateGovernmentWeekly(tx);
    expect(tx.read().labs[state.run.playerLabId]?.politics.governmentTrust).toBe(
      GOVERNMENT_TRUST_FLOOR_BASE - 16,
    );
  });

  it("fades to nothing over three years", () => {
    const state = game();
    incident(state, "critical", NOW - RECORD_FADES_WEEKS / 2);
    expect(safetyRecord(state).total).toBe(4);
    incident(state, "catastrophe", NOW - RECORD_FADES_WEEKS);
    expect(safetyRecord(state).total).toBe(4);
  });

  it("counts what the lab owned up to, and has a limit", () => {
    const state = game();
    refuse(state, "autonomy-late:published");
    refuse(state, "autonomy-late:published");
    expect(safetyRecord(state).items).toEqual([
      { id: "finds", count: 2, label: "2 things you hadn't noticed", points: 8 },
    ]);
    for (let index = 0; index < 9; index += 1) incident(state, "critical");
    expect(safetyRecord(state).total).toBe(RECORD_LARGEST);
  });

  it("reads only tags that some answer really leaves behind", () => {
    const tags = new Set(
      Object.values(content.events.definitions).flatMap((event) =>
        event.options.flatMap((option) =>
          option.memories.flatMap((memory) => memory.tags),
        ),
      ),
    );
    for (const tag of [
      "government-response:refused",
      "egress-on-record",
      "autonomy-late:published",
    ]) {
      expect(tags.has(tag), tag).toBe(true);
    }
  });
});
