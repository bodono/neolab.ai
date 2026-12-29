import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { collectInvariantViolations } from "../../engine/invariants.ts";
import { resolveModifierValue } from "../../engine/modifier-resolver.ts";
import {
  createTransaction,
  type SimulationTransaction,
} from "../../engine/transaction.ts";
import { instantiateEvent, resolveEventOption } from "../../events/event-engine.ts";
import type { LabId, ResearcherId } from "../../model/ids.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { cashMillions, rating, tick } from "../../model/units.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import {
  calculateRivalProgrammeMultiplier,
  calculateRivalResearchPace,
} from "../../rivals/pacing.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import { projectStarLoss, selectStarLoss } from "../../selectors/star-loss-view.ts";
import {
  advanceHomecomings,
  HOMECOMING_AFTER_WEEKS,
  HOMECOMING_EVENT_ID,
  HOMECOMING_GAP_WEEKS,
  homecomingOccurrences,
} from "../coming-home.ts";
import { HANDOVER_WEEKS, POACHED_STAR_WEEKS, poachedStars } from "../leaving.ts";
import { departResearcher } from "../people.ts";
import { programmeModifierTarget } from "../researchers.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const PROGRAMME = contentId("base:domain.architectures");
const HIRED_AT = 100;
const always = { uniform: () => 0 } as unknown as RandomOracle;

/** The value, or a failed test: nothing here may be missing. */
function must<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("Something this test needs is missing");
  return value;
}

/** A lab with some stars, the first of them leading Architectures since week 100. */
function game(stars = 1): SimulationTransaction {
  const state = structuredClone(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.sam-altmann"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      content,
    ),
  ) as DeepMutable<GameState>;
  state.run.tick = tick(HIRED_AT);
  const lab = must(state.labs[state.run.playerLabId]);
  lab.roster.starSlots = Math.max(lab.roster.starSlots, stars);
  for (const [index, id] of Object.keys(state.researchers)
    .sort()
    .slice(0, stars)
    .entries()) {
    const star = must(state.researchers[id as ResearcherId]);
    star.status = "employed";
    star.housing = "housed";
    star.employerLabId = state.run.playerLabId;
    star.employedAt = state.run.tick;
    star.contract = {
      salaryPerCycle: cashMillions(1),
      signingCash: cashMillions(9),
      auraCost: 14,
      agreedAt: state.run.tick,
    };
    if (index === 0) {
      star.assignment = {
        kind: "capability-program",
        targetId: PROGRAMME,
        role: "lead",
        assignedAt: state.run.tick,
      };
    }
    lab.roster.researcherIds.push(star.id);
  }
  return createTransaction(state);
}

function goTo(tx: SimulationTransaction, week: number): void {
  tx.update((draft) => {
    draft.run.tick = tick(week);
    draft.run.calendar = calendarFromTick(week);
  });
}

const stars = (tx: SimulationTransaction): readonly ResearcherId[] =>
  must(tx.read().labs[tx.read().run.playerLabId]).roster.researcherIds;
const rivals = (tx: SimulationTransaction): readonly LabId[] =>
  Object.keys(tx.read().world.rivals).sort() as LabId[];
/** The programme's output from everything except the star's own abilities. */
const output = (tx: SimulationTransaction): number =>
  resolveModifierValue(tx.read(), programmeModifierTarget(PROGRAMME), 1).final;

describe("the gap a star leaves", () => {
  it("is nothing in a field that has nothing left to find", () => {
    const tx = game();
    const [star] = stars(tx) as [ResearcherId];
    expect(projectStarLoss(tx.read(), content, star).handover).toBeDefined();
    tx.update((draft) => {
      const field = must(draft.labs[draft.run.playerLabId]).research.domains[PROGRAMME];
      must(field).level = rating(100);
    });
    expect(projectStarLoss(tx.read(), content, star).handover).toBeUndefined();
  });

  it("slows the programme they led for nine months, more for every year they stayed", () => {
    for (const [years, slower] of [
      [0, 20],
      [2, 40],
      [9, 50],
    ] as const) {
      const tx = game();
      const [star] = stars(tx) as [ResearcherId];
      const left = HIRED_AT + years * 52;
      goTo(tx, left);
      expect(projectStarLoss(tx.read(), content, star).handover).toEqual({
        programmeName: "Architectures",
        slowerPercent: slower,
        weeks: HANDOVER_WEEKS,
      });
      departResearcher(tx, content, star, "voluntary");
      expect(output(tx)).toBeCloseTo(1 - slower / 100);
      goTo(tx, left + HANDOVER_WEEKS);
      expect(output(tx)).toBe(1);
      expect(selectStarLoss(tx.read(), content, star)).toEqual({});
    }
  });

  it("is not there for a star who led nothing", () => {
    const tx = game(2);
    const [, second] = stars(tx) as [ResearcherId, ResearcherId];
    expect(projectStarLoss(tx.read(), content, second)).toEqual({});
    departResearcher(tx, content, second, "dismissed");
    expect(output(tx)).toBe(1);
  });

  it("does not add up when the next lead leaves too: the larger gap stays", () => {
    const tx = game(2);
    const [first, second] = stars(tx) as [ResearcherId, ResearcherId];
    goTo(tx, HIRED_AT + 156);
    departResearcher(tx, content, first, "voluntary");
    tx.update((draft) => {
      const star = must(draft.researchers[second]);
      star.employedAt = draft.run.tick;
      star.assignment = {
        kind: "capability-program",
        targetId: PROGRAMME,
        role: "lead",
        assignedAt: draft.run.tick,
      };
    });
    goTo(tx, HIRED_AT + 160);
    departResearcher(tx, content, second, "voluntary");
    expect(output(tx)).toBeCloseTo(0.5);
    goTo(tx, HIRED_AT + 160 + HANDOVER_WEEKS - 1);
    expect(output(tx)).toBeCloseTo(0.5);
  });
});

describe("a rival that hires a star away", () => {
  it("researches and builds faster for two years, and no other lab does", () => {
    const tx = game();
    const [star] = stars(tx) as [ResearcherId];
    const [winner, other] = rivals(tx) as [LabId, LabId];
    const research = calculateRivalResearchPace(tx.read(), winner);
    const works = calculateRivalProgrammeMultiplier(tx.read(), winner);
    expect(projectStarLoss(tx.read(), content, star, winner).rival).toMatchObject({
      fasterPercent: 20,
      weeks: POACHED_STAR_WEEKS,
    });
    departResearcher(tx, content, star, "poached", winner);
    expect(calculateRivalResearchPace(tx.read(), winner)).toBeCloseTo(research * 1.2);
    expect(calculateRivalProgrammeMultiplier(tx.read(), winner)).toBeCloseTo(works * 1.2);
    expect(calculateRivalResearchPace(tx.read(), other)).toBe(research);
    goTo(tx, HIRED_AT + POACHED_STAR_WEEKS);
    expect(calculateRivalResearchPace(tx.read(), winner)).toBe(research);
  });

  it("gains nothing from somebody who simply left", () => {
    const tx = game();
    const [star] = stars(tx) as [ResearcherId];
    departResearcher(tx, content, star, "voluntary");
    for (const labId of rivals(tx)) expect(poachedStars(tx.read(), labId)).toEqual([]);
  });

  it("gains from two stars at most, and never promises more", () => {
    const tx = game(4);
    const [winner] = rivals(tx) as [LabId];
    const before = calculateRivalResearchPace(tx.read(), winner);
    const [first, second, third, last] = [...stars(tx)] as [
      ResearcherId,
      ResearcherId,
      ResearcherId,
      ResearcherId,
    ];
    for (const star of [first, second, third]) {
      departResearcher(tx, content, star, "poached", winner);
    }
    expect(calculateRivalResearchPace(tx.read(), winner)).toBeCloseTo(before * 1.4);
    expect(projectStarLoss(tx.read(), content, last, winner).rival).toBeUndefined();
  });
});

describe("what the player is told", () => {
  const seen = (tx: SimulationTransaction) =>
    projectGameView(tx.read(), content, {
      viewerLabId: tx.read().run.playerLabId,
      intelligenceRatings: {},
      evidenceAccess: { evaluationIds: [], anomalyIds: [] },
    });

  it("counts the cost before a rival's offer is answered, and before a dismissal", () => {
    const tx = game();
    const [star] = stars(tx) as [ResearcherId];
    const [winner] = rivals(tx) as [LabId];
    goTo(tx, HIRED_AT + 52);
    tx.update((draft) => {
      must(draft.researchers[star]).poaching = {
        stage: "counteroffer",
        rivalLabId: winner,
        resolvesAt: tick(HIRED_AT + 55),
        playerRetentionStrength: 0,
      } as unknown as NonNullable<(typeof draft.researchers)[ResearcherId]["poaching"]>;
    });
    const [shown] = seen(tx).people.roster;
    const handover = { slowerPercent: 30, weeks: HANDOVER_WEEKS };
    expect(shown?.rivalApproach?.ifTheyLeave).toMatchObject({
      handover,
      rival: { fasterPercent: 20, weeks: POACHED_STAR_WEEKS },
    });
    expect(shown?.dismissal.ifTheyLeave).toMatchObject({ handover });
    expect(shown?.dismissal.ifTheyLeave.rival).toBeUndefined();
  });

  it("names the former star on the rival's card, and explains the slower programme", () => {
    const tx = game();
    const [star] = stars(tx) as [ResearcherId];
    const [winner] = rivals(tx) as [LabId];
    departResearcher(tx, content, star, "poached", winner);
    goTo(tx, HIRED_AT + 4);
    const view = seen(tx);
    const cards = view.world.rivals.map(({ labId, formerStars, formerStarsPercent }) => [
      labId === winner,
      formerStars.map(({ weeksLeft }) => weeksLeft),
      formerStarsPercent,
    ]);
    expect(cards).toContainEqual([true, [POACHED_STAR_WEEKS - 4], 20]);
    expect(cards.filter(([, left]) => (left as number[]).length > 0)).toHaveLength(1);
    expect(JSON.stringify(view.research)).toContain("The gap ");
  });
});

describe("coming home", () => {
  function away(count = 1): SimulationTransaction {
    const tx = game(count);
    const [winner] = rivals(tx) as [LabId];
    for (const star of [...stars(tx)]) {
      departResearcher(tx, content, star, "poached", winner);
    }
    return tx;
  }

  function answer(tx: SimulationTransaction, optionId: string): void {
    const [occurrence] = homecomingOccurrences(tx.read(), content);
    const eventId = instantiateEvent(tx, content, contentId(HOMECOMING_EVENT_ID), {
      source: "mandatory",
      ...must(occurrence),
    });
    resolveEventOption(tx, content, eventId, optionId);
  }

  it("is asked for once by each star, a year after they went, one star at a time", () => {
    const tx = away(2);
    goTo(tx, HIRED_AT + HOMECOMING_AFTER_WEEKS - 1);
    advanceHomecomings(tx, always);
    expect(homecomingOccurrences(tx.read(), content)).toHaveLength(0);
    goTo(tx, HIRED_AT + HOMECOMING_AFTER_WEEKS);
    advanceHomecomings(tx, always);
    advanceHomecomings(tx, always);
    expect(homecomingOccurrences(tx.read(), content)).toHaveLength(1);
    goTo(tx, HIRED_AT + HOMECOMING_AFTER_WEEKS + HOMECOMING_GAP_WEEKS);
    advanceHomecomings(tx, always);
    advanceHomecomings(tx, always);
    expect(homecomingOccurrences(tx.read(), content)).toHaveLength(2);
  });

  it("waits until no candidate is being tested", () => {
    const tx = away();
    goTo(tx, HIRED_AT + HOMECOMING_AFTER_WEEKS);
    tx.update((draft) => {
      draft.endgame.stage = "candidate-proof" as typeof draft.endgame.stage;
    });
    advanceHomecomings(tx, always);
    expect(homecomingOccurrences(tx.read(), content)).toHaveLength(0);
  });

  it("brings the star back, and the rival loses what they brought", () => {
    const tx = away();
    const [winner] = rivals(tx) as [LabId];
    goTo(tx, HIRED_AT + HOMECOMING_AFTER_WEEKS);
    advanceHomecomings(tx, always);
    const star = must(poachedStars(tx.read(), winner)[0]);
    answer(tx, "welcome-home");
    expect(stars(tx)).toEqual([star.researcherId]);
    expect(tx.read().researchers[star.researcherId]).toMatchObject({
      status: "employed",
      contract: { signingCash: 0, auraCost: 0 },
    });
    expect(poachedStars(tx.read(), winner)).toEqual([]);
    expect(homecomingOccurrences(tx.read(), content)).toEqual([]);
    expect(collectInvariantViolations(tx.read())).toEqual([]);
  });

  it("changes nobody's lab when the answer is a talk or a card", () => {
    for (const optionId of ["give-a-talk", "wish-them-well"]) {
      const tx = away();
      const [winner] = rivals(tx) as [LabId];
      goTo(tx, HIRED_AT + HOMECOMING_AFTER_WEEKS);
      advanceHomecomings(tx, always);
      answer(tx, optionId);
      expect(stars(tx)).toEqual([]);
      expect(poachedStars(tx.read(), winner)).toHaveLength(1);
    }
  });
});
