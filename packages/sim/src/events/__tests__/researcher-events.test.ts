import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import type { DeepMutable } from "../../engine/draft.ts";
import { createNewGame } from "../../engine/create-new-game.ts";
import { applyEffect } from "../../engine/effect-executor.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { ResearcherId } from "../../model/ids.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import type { RandomKey } from "../../random/key.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { calculateDomainOutput } from "../../research/index.ts";
import { calculateResearcherStateTargets } from "../../researchers/people.ts";
import { departResearcher } from "../../researchers/index.ts";
import { projectEventQueueView } from "../../selectors/event-view.ts";
import {
  advanceEventGeneration,
  instantiateEvent,
  listEligibleEventDefinitions,
  resolveEventOption,
} from "../event-engine.ts";
import { RESEARCHER_EVENT_MINIMUM_TENURE_WEEKS } from "../researcher-event-lifecycle.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const RESEARCHER_ID = "base:researcher.geoffrey-hintoff" as ResearcherId;
const EVENT_ID = contentId("base:event.researcher.geoffrey-hintoff");
const OTHER_EVENT_ID = contentId("base:event.research.lucky-seed");
const HIRED_AT = 100;

/** A lab that hired one researcher `weeks` ago. */
function stateWithResearcher(weeks: number): GameState {
  const state = addBaselineModelsForTest(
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
  );
  const draft = structuredClone(state) as DeepMutable<GameState>;
  draft.run.tick = tick(HIRED_AT + weeks);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  const lab = draft.labs[draft.run.playerLabId];
  const researcher = draft.researchers[RESEARCHER_ID];
  if (lab === undefined || researcher === undefined) throw new Error("Fixture missing");
  researcher.status = "employed";
  researcher.employerLabId = draft.run.playerLabId;
  researcher.employedAt = tick(HIRED_AT);
  researcher.housing = "housed";
  lab.roster.researcherIds.push(RESEARCHER_ID);
  return draft;
}

function onlyEvents(...ids: readonly string[]): CompiledContent {
  return {
    ...content,
    events: {
      definitions: Object.fromEntries(
        Object.entries(content.events.definitions).filter(([id]) => ids.includes(id)),
      ),
      orderedIds: content.events.orderedIds.filter((id) => ids.includes(id)),
    },
  };
}

function personalEventEligible(state: GameState): boolean {
  return listEligibleEventDefinitions(state, content).some(
    (candidate) => candidate.definitionId === EVENT_ID,
  );
}

/** Every opportunity occurs; `personal` decides which pool it comes from. */
function oracleWithPersonalDraw(personal: number): RandomOracle {
  return {
    uniform: (key: RandomKey) => (key.segments.at(-1) === "personal" ? personal : 0),
    integer: (_key, minimum) => minimum,
    triangular: (_key, minimum) => minimum,
    weighted: <T extends string>(_key: RandomKey, weights: Readonly<Record<T, number>>) =>
      (Object.keys(weights) as T[]).sort()[0] as T,
    shuffle: (_key, values) => [...values],
  };
}

describe("personal events for star researchers", () => {
  it("gives every researcher exactly one, at most once a game", () => {
    const personal = Object.values(content.events.definitions).filter(
      (definition) => definition.researcherId !== undefined,
    );
    expect(personal.map((definition) => definition.researcherId).sort()).toEqual(
      [...content.researchers.orderedIds].sort(),
    );
    expect(personal.every((definition) => definition.unique)).toBe(true);
  });

  it("waits until the researcher works here and has settled in", () => {
    expect(
      personalEventEligible(
        stateWithResearcher(RESEARCHER_EVENT_MINIMUM_TENURE_WEEKS - 1),
      ),
    ).toBe(false);
    const settled = stateWithResearcher(RESEARCHER_EVENT_MINIMUM_TENURE_WEEKS);
    expect(personalEventEligible(settled)).toBe(true);

    const elsewhere = structuredClone(settled) as DeepMutable<GameState>;
    const researcher = elsewhere.researchers[RESEARCHER_ID];
    if (researcher === undefined) throw new Error("Researcher missing");
    researcher.employerLabId = Object.keys(elsewhere.world.rivals)[0] as never;
    expect(personalEventEligible(elsewhere)).toBe(false);
  });

  it("takes a fixed share of opportunities, whatever else is waiting", () => {
    const pool = onlyEvents(EVENT_ID, OTHER_EVENT_ID);
    const drawn = (personal: number): string | undefined => {
      const tx = createTransaction(stateWithResearcher(52));
      advanceEventGeneration(tx, pool, oracleWithPersonalDraw(personal));
      return Object.values(
        tx.commit({ description: "personal event test" }).state.eventInstances,
      ).find((instance) => instance.source === "opportunity")?.definitionId;
    };
    expect(drawn(0.01)).toBe(EVENT_ID);
    expect(drawn(0.99)).toBe(OTHER_EVENT_ID);
  });

  it("does not hold back the ordinary people events", () => {
    const peopleEventId = contentId("base:event.people.university-raid");
    const people = content.events.definitions[peopleEventId];
    if (people === undefined) throw new Error("Event missing");
    const other = {
      ...people,
      prerequisites: { type: "all" as const, items: [] },
    };
    const pool = onlyEvents(EVENT_ID, OTHER_EVENT_ID, peopleEventId);
    const eventContent: CompiledContent = {
      ...pool,
      events: {
        ...pool.events,
        definitions: { ...pool.events.definitions, [peopleEventId]: other },
      },
    };
    const eligible = (state: GameState): readonly string[] =>
      listEligibleEventDefinitions(state, eventContent).map(
        (candidate) => candidate.definitionId,
      );
    const after = (definitionId: string): GameState => {
      const tx = createTransaction(stateWithResearcher(52));
      const id = instantiateEvent(tx, eventContent, definitionId as never, {
        source: "opportunity",
      });
      resolveEventOption(
        tx,
        eventContent,
        id,
        eventContent.events.definitions[definitionId as never]?.options[0]?.id as never,
      );
      return tx.commit({ description: "variety test" }).state;
    };
    expect(eligible(after(EVENT_ID))).toContain(peopleEventId);
    expect(eligible(after(peopleEventId))).toContain(EVENT_ID);
    expect(eligible(after(peopleEventId))).not.toContain(peopleEventId);
  });

  it("changes how the researcher feels at once, holds it for a year, then lets it fade", () => {
    const before = stateWithResearcher(52);
    const tx = createTransaction(before);
    const instanceId = instantiateEvent(tx, content, EVENT_ID, { source: "opportunity" });
    const optionId = content.events.definitions[EVENT_ID]?.options.find((option) =>
      option.immediateEffects.some(
        (effect) => effect.kind === "add-researcher-rating" && effect.amount === 5,
      ),
    )?.id;
    if (optionId === undefined) throw new Error("No +5 morale option");
    resolveEventOption(tx, content, instanceId, optionId);
    const after = tx.commit({ description: "personal event test" }).state;

    const morale = (state: GameState): number =>
      state.researchers[RESEARCHER_ID]?.morale ?? Number.NaN;
    expect(morale(after) - morale(before)).toBeCloseTo(5);

    const targetAt = (state: GameState, weeksLater: number): number => {
      const later = structuredClone(state) as DeepMutable<GameState>;
      later.run.tick = tick(state.run.tick + weeksLater);
      return calculateResearcherStateTargets(later, content, RESEARCHER_ID).morale;
    };
    expect(targetAt(after, 51) - targetAt(before, 51)).toBeCloseTo(5);
    expect(targetAt(after, 52) - targetAt(before, 52)).toBeCloseTo(0);
    // Once answered it never comes back, even if they leave and are hired again.
    expect(personalEventEligible(after)).toBe(false);
  });

  it("closes the event if the researcher leaves before it is answered", () => {
    const tx = createTransaction(stateWithResearcher(52));
    const instanceId = instantiateEvent(tx, content, EVENT_ID, { source: "opportunity" });
    departResearcher(tx, content, RESEARCHER_ID, "voluntary");
    const { state } = tx.commit({ description: "personal event test" });
    expect(state.eventInstances[instanceId]?.status).toBe("invalidated");
    expect(projectEventQueueView(state, content).items).toHaveLength(0);
  });

  it("really speeds up the research field an option names", () => {
    const programmeTarget = /^lab\.research\.program\.(base:domain\.[a-z0-9-]+)\.output$/;
    const fields = new Set<string>();
    for (const definition of Object.values(content.events.definitions)) {
      for (const option of definition.options) {
        for (const effect of option.immediateEffects) {
          const field =
            effect.kind === "add-modifier"
              ? programmeTarget.exec(effect.target)?.[1]
              : undefined;
          if (field !== undefined) fields.add(field);
        }
      }
    }
    expect(fields.size).toBeGreaterThanOrEqual(7);
    const state = stateWithResearcher(52);
    const labId = state.run.playerLabId;
    for (const field of fields) {
      const tx = createTransaction(state);
      applyEffect(
        tx,
        {
          kind: "add-modifier",
          target: `lab.research.program.${field}.output`,
          operation: "multiply",
          value: 1.1,
          durationWeeks: 52,
        },
        { kind: "event", id: EVENT_ID },
      );
      const after = tx.commit({ description: "personal event test" }).state;
      const output = (current: GameState): number =>
        calculateDomainOutput(current, content, labId, contentId(field)).outputModifier;
      expect(output(after) / output(state), field).toBeCloseTo(1.1);
    }
  });

  it("shows whose event it is", () => {
    const tx = createTransaction(stateWithResearcher(52));
    instantiateEvent(tx, content, EVENT_ID, { source: "opportunity" });
    const [item] = projectEventQueueView(
      tx.commit({ description: "personal event test" }).state,
      content,
    ).items;
    expect(item?.researcher?.displayName).toBe(
      content.researchers.definitions[RESEARCHER_ID as never]?.displayName,
    );
  });
});
