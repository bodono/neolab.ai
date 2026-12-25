import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type ContentId,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { LabId } from "../../model/ids.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { choosePublicationPolicy } from "../../research/papers.ts";
import {
  collectMandatoryTriggers,
  instantiateEvent,
  listEligibleEventDefinitions,
  resolveEventOption,
} from "../event-engine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const eventsIn = (group: string): readonly EventDefinition[] =>
  Object.values(content.events.definitions).filter(
    (definition) => definition.cooldown.group === group,
  );
const forecast = eventsIn("forecast");
const mathematics = eventsIn("mathematics");
const OPENER = contentId("base:event.people.forecast-published");
const CLAIM = contentId("base:event.research.claimed-proof");
const RIEMANN = contentId("base:paper.machine-verified-riemann-proof");
const NAVIER_STOKES = contentId("base:paper.navier-stokes-blow-up");
const BIRCH = contentId("base:paper.birch-swinnerton-dyer-proof");
const YANG_MILLS = contentId("base:paper.yang-mills-mass-gap");
const HODGE = contentId("base:paper.hodge-conjecture-explained");
const P_EQUALS_NP = contentId("base:paper.constructive-p-equals-np");
const VISITORS = "base:event.people.chapter-nine";
const PRIZE = "base:event.research.million-dollars";
const TEA = "base:event.market.anticlockwise-tea";
const PASSWORDS = "base:event.security.sealing-wax";

/** A lab with a model on sale and a world, both at the given frontier. */
function stateAt(frontier: number): DeepMutable<GameState> {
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
  const lab = draft.labs[draft.run.playerLabId];
  const modelId = lab?.models.modelIds[0];
  const model = modelId === undefined ? undefined : draft.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("Fixture missing");
  lab.models.commercialModelId = model.id;
  model.trueCapability = Object.fromEntries(
    Object.keys(model.trueCapability).map((key) => [key, frontier]),
  ) as never;
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: frontier as never,
    confidence: "high",
    evidenceFlags: [],
  };
  return draft;
}

const eligible = (state: GameState, group: readonly EventDefinition[]): string[] => {
  const ids = new Set<string>(group.map((definition) => definition.id));
  return listEligibleEventDefinitions(state, content)
    .map((candidate) => candidate.definitionId)
    .filter((id) => ids.has(id))
    .sort();
};

const idsOf = (group: readonly EventDefinition[]): string[] =>
  group.map((definition) => definition.id).sort();

/** The same world after `labId` finds the paper and publishes it, or hides it. */
function after(
  state: Readonly<GameState>,
  labId: LabId,
  paperId: ContentId,
  policy: "publish-openly" | "keep-secret" = "publish-openly",
): DeepMutable<GameState> {
  const draft = structuredClone(state) as DeepMutable<GameState>;
  draft.world.paperRace.discoveries[paperId] = {
    paperId,
    discovererLabId: labId,
    discoveredAt: draft.run.tick,
  };
  draft.labs[labId]?.research.discoveredPaperIds.push(paperId);
  const tx = createTransaction(draft);
  choosePublicationPolicy(tx, content, paperId, policy);
  return structuredClone(
    tx.commit({ description: "paper decided" }).state,
  ) as DeepMutable<GameState>;
}

const certain = (state: GameState): string[] =>
  collectMandatoryTriggers(state, content)
    .map(({ definitionId }) => definitionId)
    .filter((id) => mathematics.some((definition) => definition.id === id));

describe("AI Next Year", () => {
  it("opens with the story, whichever way the player takes it, and never without it", () => {
    expect(forecast).toHaveLength(11);
    expect(eligible(stateAt(80), forecast)).toEqual([OPENER]);
    for (const { id } of content.events.definitions[OPENER]?.options ?? []) {
      const tx = createTransaction(stateAt(80));
      const instance = instantiateEvent(tx, content, OPENER, { source: "opportunity" });
      resolveEventOption(tx, content, instance, id);
      const read = structuredClone(
        tx.commit({ description: "story read" }).state,
      ) as DeepMutable<GameState>;
      read.world.eventCooldowns = {};
      expect(eligible(read, forecast)).toEqual(
        idsOf(forecast).filter((event) => event !== OPENER),
      );
    }
  });

  it("follows the opener with every other chapter, the two endings last", () => {
    const followUps = content.events.definitions[OPENER]?.followUps ?? [];
    expect(followUps.map(({ eventId }) => eventId).sort()).toEqual(
      idsOf(forecast).filter((event) => event !== OPENER),
    );
    expect([...followUps].sort((a, b) => b.delayWeeks - a.delayWeeks)[0]?.eventId).toBe(
      "base:event.safety.two-endings",
    );
  });

  it("never names the real scenario outside the facts under an event", () => {
    const copy = Object.entries(content.copy.messages).filter(([key]) =>
      forecast.some(({ id }) => key.startsWith(id.replace("base:", ""))),
    );
    expect(copy.length).toBeGreaterThan(80);
    for (const [key, text] of copy)
      if (text.includes("2027")) expect(key).toMatch(/\.education$/);
  });
});

describe("choices this late in the game", () => {
  it("never pays in the lab's own evaluation record, which is full by then", () => {
    for (const { id, options } of [...forecast, ...mathematics])
      for (const option of options)
        expect(option.immediateEffects, `${id} ${option.id}`).not.toContainEqual(
          expect.objectContaining({ rating: "evalQuality" }),
        );
  });

  it("gives every event three choices that each do something", () => {
    for (const { id, options } of [...forecast, ...mathematics]) {
      expect(options, id).toHaveLength(3);
      for (const option of options)
        expect(
          option.immediateEffects.some((effect) => effect.kind !== "set-flag"),
          `${id} ${option.id}`,
        ).toBe(true);
    }
  });
});

describe("the Millennium Problems", () => {
  it("labels every new solution as fiction and says that the real problem is open", () => {
    for (const id of [NAVIER_STOKES, BIRCH, YANG_MILLS, HODGE]) {
      const paper = content.papers.definitions[id];
      expect(paper?.historicity, id).toBe("fictional-future");
      expect(paper?.historicalNote, id).toMatch(/remains open/);
      expect(paper?.education.archiveExplanation, id).toMatch(/It is fiction/);
    }
  });

  it("lets two fall before the Riemann hypothesis and two only after it", () => {
    const level = (id: ContentId): number =>
      content.papers.definitions[id]?.breakthroughRequirement.level ?? 0;
    expect(level(NAVIER_STOKES)).toBeLessThan(level(YANG_MILLS));
    expect(level(YANG_MILLS)).toBeLessThan(level(RIEMANN) - 10);
    const needs = (id: ContentId): string =>
      JSON.stringify(content.papers.definitions[id]?.prerequisites);
    expect(needs(BIRCH)).toContain(RIEMANN);
    expect(needs(HODGE)).toContain(BIRCH);
  });

  it("brings the visitors and the prize only for a proof the player has published", () => {
    const start = stateAt(80);
    const player = start.run.playerLabId;
    const rival = Object.keys(start.world.rivals).sort()[0] as LabId;
    expect(certain(start)).toEqual([]);
    expect(eligible(start, mathematics)).toEqual([CLAIM]);

    const ours = after(start, player, RIEMANN);
    expect(certain(ours)).toEqual([VISITORS]);
    expect(eligible(ours, mathematics)).toEqual([PRIZE]);
    for (const other of [
      after(start, player, RIEMANN, "keep-secret"),
      after(start, rival, RIEMANN),
    ]) {
      expect(certain(other)).toEqual([]);
      expect(eligible(other, mathematics)).not.toContain(PRIZE);
    }
    expect(eligible(after(start, player, NAVIER_STOKES), mathematics)).toEqual([
      TEA,
      CLAIM,
    ]);
    expect(eligible(after(start, rival, NAVIER_STOKES), mathematics)).toEqual([CLAIM]);
  });

  it("breaks every password whoever publishes P = NP, but not while it is secret", () => {
    const start = stateAt(80);
    const player = start.run.playerLabId;
    const rival = Object.keys(start.world.rivals).sort()[0] as LabId;
    expect(certain(after(start, player, P_EQUALS_NP))).toEqual([PASSWORDS]);
    expect(certain(after(start, rival, P_EQUALS_NP))).toEqual([PASSWORDS]);
    expect(certain(after(start, player, P_EQUALS_NP, "keep-secret"))).toEqual([]);
    expect(certain(after(start, rival, P_EQUALS_NP, "keep-secret"))).toEqual([]);
  });

  it("opens certain events once each, one at a time, and never in the crisis", () => {
    const start = stateAt(80);
    const player = start.run.playerLabId;
    let state = after(after(start, player, RIEMANN), player, P_EQUALS_NP);
    const crisis = structuredClone(state);
    crisis.endgame.stage = "final-review";
    expect(certain(crisis)).toEqual([]);

    const opened: string[] = [];
    for (let week = 1; week <= 30; week += 1) {
      const due = collectMandatoryTriggers(state, content).filter(({ triggerKey }) =>
        triggerKey.startsWith("milestone:"),
      );
      expect(due.length).toBeLessThanOrEqual(1);
      const tx = createTransaction(state);
      for (const { definitionId, triggerKey } of due) {
        opened.push(`${definitionId} ${String(week)}`);
        instantiateEvent(tx, content, definitionId, { source: "mandatory", triggerKey });
      }
      state = structuredClone(
        tx.commit({ description: "milestone week" }).state,
      ) as DeepMutable<GameState>;
      state.run.tick = tick(state.run.tick + 1);
      state.run.calendar = calendarFromTick(state.run.tick);
    }
    expect(opened).toEqual([`${VISITORS} 1`, `${PASSWORDS} 9`]);
  });
});
