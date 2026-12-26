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
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { advanceAmbientChatter } from "../ambient.ts";
import * as campus from "../lines/campus.ts";
import * as customers from "../lines/customers.ts";
import * as machines from "../lines/machines.ts";
import * as modelVoice from "../lines/model-voice.ts";
import * as mood from "../lines/mood.ts";
import * as outside from "../lines/outside.ts";
import * as research from "../lines/research.ts";
import { newsNames, newsPools } from "../news-pools.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

type Lines = readonly string[] | Readonly<Record<string, readonly string[]>>;

const FILES = { campus, customers, machines, modelVoice, mood, outside, research };

function flat(lines: Lines): readonly string[] {
  return Array.isArray(lines)
    ? (lines as readonly string[])
    : Object.values(lines as Readonly<Record<string, readonly string[]>>).flat();
}

const ALL_LINES = Object.values(FILES).flatMap((file) =>
  Object.values(file as Readonly<Record<string, Lines>>).flatMap(flat),
);

function newState(): DeepMutable<GameState> {
  return structuredClone(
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
}

function playerLab(state: DeepMutable<GameState>) {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("player lab missing");
  return lab;
}

function build(state: DeepMutable<GameState>, facility: string): void {
  const { instances } = playerLab(state).facilities;
  const template = instances[0];
  if (template === undefined) throw new Error("the lab starts with no building");
  instances.push({
    ...structuredClone(template),
    id: `${template.id}-${facility}` as NonNullable<typeof template.id>,
    definitionId: contentId(`base:facility.${facility}`),
  });
}

/** Every line the feed could show this week, before names are filled in. */
function offered(state: DeepMutable<GameState>): ReadonlySet<string> {
  return new Set(
    newsPools(state, content).flatMap(({ lines }) =>
      lines.map(({ template }) => template),
    ),
  );
}

function expectOffered(
  state: DeepMutable<GameState>,
  lines: Lines | undefined,
  expected: boolean,
): void {
  const now = offered(state);
  for (const line of flat(lines ?? []))
    expect([line, now.has(line)]).toEqual([line, expected]);
}

/** Runs the feed on its own for some weeks and returns what it said. */
function listen(
  state: DeepMutable<GameState>,
  weeks: number,
  each?: (state: DeepMutable<GameState>, week: number) => void,
): readonly string[] {
  const random = new RandomOracleV1(state.run.seed);
  for (let week = 2; week < weeks; week++) {
    state.run.tick = tick(week);
    state.run.calendar = calendarFromTick(tick(week));
    each?.(state, week);
    const tx = createTransaction(state);
    advanceAmbientChatter(tx, content, random);
    state.decisionLog = structuredClone(
      tx.commit({ description: "news" }).state.decisionLog,
    ) as DeepMutable<GameState>["decisionLog"];
  }
  return state.decisionLog
    .filter(({ category }) => category === "ambient")
    .map(({ summary }) => summary);
}

describe("news lines", () => {
  it("are written once each, in plain type, and never read like a game effect", () => {
    expect(ALL_LINES.length).toBeGreaterThanOrEqual(600);
    expect(new Set(ALL_LINES).size).toBe(ALL_LINES.length);
    expect(ALL_LINES.filter((line) => /[—–‘’“”]/.test(line))).toEqual([]);
    expect(
      ALL_LINES.filter((line) => /\bAura\b|\bscore\b|[+-]\d|\d+%|\$\d/i.test(line)),
    ).toEqual([]);
    expect(ALL_LINES.filter((line) => line.length > 150)).toEqual([]);
  });

  it("leave open at most one kind of name, and one that the feed can fill", () => {
    const known = new Set([
      "{model}",
      "{product}",
      "{lab}",
      "{office}",
      "{paper}",
      "{chip}",
    ]);
    for (const line of ALL_LINES) {
      const open = new Set(line.match(/\{[^}]*\}/g) ?? []);
      expect([line, open.size <= 1, [...open].every((name) => known.has(name))]).toEqual([
        line,
        true,
        true,
      ]);
    }
  });

  it("name only buildings and research programmes that the game has", () => {
    const opening = "rented-office-1";
    for (const id of Object.keys(machines.BUILDING_LINES)) {
      expect([
        id,
        id === opening || content.facilities[`base:facility.${id}`] !== undefined,
      ]).toEqual([id, true]);
    }
    const { domains, safetyPrograms } = playerLab(newState()).research;
    expect(Object.keys(research.PROGRAMME_LINES).toSorted()).toEqual(
      [...Object.keys(domains), ...Object.keys(safetyPrograms)]
        .map((id) => id.slice(id.lastIndexOf(".") + 1))
        .toSorted(),
    );
  });
});

describe("news about the lab", () => {
  it("mentions a building only once it stands", () => {
    const state = newState();
    expectOffered(state, machines.BUILDING_LINES["staff-commons-1"], false);
    expectOffered(state, campus.PREMISES_LINES, false);
    expectOffered(state, campus.SMALL_LAB_LINES, true);
    expectOffered(state, machines.MACHINE_HALL_LINES, false);

    build(state, "server-hall");
    build(state, "headquarters-1");
    build(state, "staff-commons-1");
    expectOffered(state, machines.BUILDING_LINES["staff-commons-1"], true);
    expectOffered(state, campus.PREMISES_LINES, true);
    expectOffered(state, campus.SMALL_LAB_LINES, false);
    expectOffered(state, machines.MACHINE_HALL_LINES, true);
    expectOffered(state, machines.BUILDING_LINES["server-rack"], false);
  });

  it("mentions customers only while a product is on sale", () => {
    const state = newState();
    const lab = playerLab(state);
    const product = Object.values(state.models).find(
      ({ ownerLabId }) => ownerLabId === lab.id,
    );
    if (product === undefined) throw new Error("the lab has no model");
    lab.models.commercialModelId = product.id;
    product.deployment.policy = "guarded-api";
    expectOffered(state, customers.CUSTOMER_LINES, true);
    expectOffered(state, customers.OPEN_WEIGHTS_LINES, false);

    product.deployment.policy = "internal-only";
    expectOffered(state, customers.CUSTOMER_LINES, false);
  });

  it("mentions a paper only while it is new, public and the lab's own", () => {
    const paperId = contentId("base:paper.perceptron");
    const withPaper = (
      discoverer: "player" | "rival",
      publicationPolicy: "publish-openly" | "keep-secret",
      week: number,
    ) => {
      const state = newState();
      const rival = Object.values(state.labs).find(({ control }) => control === "rival");
      if (rival === undefined) throw new Error("no rival lab");
      state.world.paperRace.discoveries[paperId] = {
        paperId,
        discovererLabId: discoverer === "player" ? state.run.playerLabId : rival.id,
        discoveredAt: tick(10),
        publicationPolicy,
        policyChosenAt: tick(10),
      };
      state.run.tick = tick(week);
      return state;
    };
    expectOffered(withPaper("player", "publish-openly", 12), research.PAPER_LINES, true);
    expectOffered(withPaper("player", "publish-openly", 60), research.PAPER_LINES, false);
    expectOffered(withPaper("player", "keep-secret", 12), research.PAPER_LINES, false);
    expectOffered(withPaper("rival", "publish-openly", 12), research.PAPER_LINES, false);
    expect(
      newsNames(withPaper("player", "publish-openly", 12), content).paper.now,
    ).toEqual([content.papers.definitions[paperId]?.title]);
  });

  it("follows the season, the money and the safety culture", () => {
    const state = newState();
    const lab = playerLab(state);
    state.run.calendar = { ...state.run.calendar, week: 50 };
    lab.finance.cash = 5 as typeof lab.finance.cash;
    expectOffered(state, campus.SEASON_LINES.december, true);
    expectOffered(state, campus.SEASON_LINES.summer, false);
    expectOffered(state, mood.TIGHT_MONEY_LINES, true);
    expectOffered(state, mood.PLENTY_OF_MONEY_LINES, false);

    state.run.calendar = { ...state.run.calendar, week: 30 };
    lab.finance.cash = 5_000 as typeof lab.finance.cash;
    expectOffered(state, campus.SEASON_LINES.december, false);
    expectOffered(state, campus.SEASON_LINES.summer, true);
    expectOffered(state, mood.TIGHT_MONEY_LINES, false);
    expectOffered(state, mood.PLENTY_OF_MONEY_LINES, true);

    lab.safety.safetyCulture = rating(20);
    expectOffered(state, mood.NERVOUS_LINES, true);
    expectOffered(state, mood.CAREFUL_LAB_LINES, false);
  });

  it("says the same about a pact whether or not the other labs are keeping it", () => {
    const withPact = (keeping: boolean): ReadonlySet<string> => {
      const state = newState();
      state.world.pacingPact = {
        answered: 1,
        nextOfferAt: tick(400),
        active: {
          startedAt: tick(0),
          endsAt: tick(100),
          rivalPace: 0.5,
          player: "keeping",
          rivals: Object.values(state.labs)
            .filter(({ control }) => control === "rival")
            .map(({ id }) => ({ labId: id, keeping })),
        },
      };
      return offered(state);
    };
    expect(outside.PACT_LINES.every((line) => withPact(true).has(line))).toBe(true);
    expect(withPact(true)).toEqual(withPact(false));
    expectOffered(newState(), outside.PACT_LINES, false);
  });
});

describe("the choice of line", () => {
  it("never tells a joke again under another model's or another rival's name", () => {
    const state = newState();
    build(state, "server-hall");
    build(state, "headquarters-1");
    const names: string[] = [];
    const said = listen(state, 700, (now, week) => {
      const currentId = playerLab(now).models.currentModelId;
      const model = currentId === undefined ? undefined : now.models[currentId];
      if (model === undefined || week % 40 !== 2) return;
      // A successor takes over: the old model stays on the books under its own name.
      const id = `${model.id}-${String(week)}` as typeof model.id;
      now.models[id] = {
        ...structuredClone(model),
        id,
        displayName: `Testmodel ${String(week)}`,
      };
      const player = playerLab(now);
      player.models.modelIds.push(id);
      player.models.currentModelId = id;
      names.push(`Testmodel ${String(week)}`);
    });
    const rivals = Object.values(state.labs)
      .filter(({ control }) => control === "rival")
      .map(({ definitionId }) => content.labs[definitionId]?.displayName ?? "");
    const jokes = said.map((line) =>
      [...names.toReversed(), ...rivals].reduce(
        (text, name) => text.replaceAll(name, "NAME"),
        line,
      ),
    );
    expect(names.length).toBeGreaterThan(10);
    expect(jokes.length).toBeGreaterThan(200);
    expect(new Set(jokes).size).toBe(jokes.length);
    expect(said.filter((line) => /[{}]|undefined/.test(line))).toEqual([]);
  });

  it("covers many subjects, and no single one takes over", () => {
    const state = newState();
    build(state, "server-hall");
    build(state, "headquarters-1");
    listen(state, 300);
    const counts = new Map<string, number>();
    for (const { category, source } of state.decisionLog) {
      if (category !== "ambient" || source === undefined) continue;
      const subject =
        source.kind === "researcher" ? "people" : (source.id ?? source.kind);
      counts.set(subject, (counts.get(subject) ?? 0) + 1);
    }
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    expect(counts.size).toBeGreaterThanOrEqual(6);
    expect(Math.max(...counts.values()) / total).toBeLessThan(0.6);
  });
});
