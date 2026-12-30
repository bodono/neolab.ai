import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import type { DeepMutable } from "../draft.ts";
import type { GameState } from "../../model/state.ts";
import { seed128 } from "../../random/seed.ts";
import { calculateScoreView } from "../../selectors/score-view.ts";
import { loadSaveEnvelope, createSaveEnvelope } from "../../persistence/envelope.ts";
import { canonicalEndingConsequenceForId } from "../../endgame/ending-consequence.ts";
import { endingClassForId } from "../../endgame/ending-class.ts";
import { stateHash } from "../../persistence/hash.ts";
import { advanceOneTick } from "../advance-tick.ts";
import { createNewGame } from "../create-new-game.ts";
import { awardScore, finaliseEndedRun, finaliseScore } from "../score.ts";
import { createTransaction } from "../transaction.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function newState(): GameState {
  return createNewGame(
    {
      seed: seed128("0123456789abcdef0123456789abcdef"),
      difficultyId: contentId("base:difficulty.standard"),
      leaderId: contentId("base:leader.sam-altmann"),
      mandateId: contentId("base:mandate.build-the-science"),
    },
    content,
  );
}

describe("score rules content", () => {
  it("compiles the canonical categories, multipliers, and ending points", () => {
    expect(content.scoreRules.scoreVersion).toBe("score-v2");
    expect(content.scoreRules.categories).toHaveLength(6);
    expect(content.scoreRules.difficultyMultiplier).toEqual({
      fellowship: 0.75,
      standard: 1.0,
      frontier: 1.25,
      "unhinged-scaling": 1.5,
    });
    expect(content.scoreRules.victoryClassMultiplier).toEqual({
      full: 2,
      qualified: 1.5,
      survival: 1,
      loss: 0.5,
      "loss-of-control": 0.25,
    });
    expect(
      content.scoreRules.endingBasePoints["base:ending.the-stewardship-compact"],
    ).toBe(11_500);
    expect(
      content.scoreRules.endingBasePoints["base:ending.the-broadly-shared-future"],
    ).toBe(10_000);
    expect(content.scoreRules.endingBasePoints["base:ending.rival-ascendance"]).toBe(0);
  });

  it("new runs carry the content score version", () => {
    expect(newState().score.scoreVersion).toBe("score-v2");
  });
});

describe("awardScore", () => {
  it("appends entries with the current tick and indexes the key", () => {
    const state = newState();
    const tx = createTransaction(state);
    awardScore(tx, {
      key: "paper/world-first/paper.test",
      categoryId: "score.scientific-legacy",
      amount: 800,
      source: { kind: "system", id: "papers" },
      explanationKey: "score.paper.world-first",
    });
    const result = tx.commit({ description: "score" });
    expect(result.state.score.entries).toHaveLength(1);
    expect(result.state.score.entries[0]).toMatchObject({
      key: "paper/world-first/paper.test",
      tick: 0,
      amount: 800,
    });
    expect(result.state.score.awardedKeys["paper/world-first/paper.test"]).toBe(true);
  });

  it("rejects duplicate semantic keys — within one transaction and across saves", () => {
    const state = newState();
    const tx = createTransaction(state);
    const entry = {
      key: "facility/first/facility.data-centre-1",
      categoryId: "score.institution-building" as const,
      amount: 250,
      source: { kind: "system" as const, id: "facilities" },
      explanationKey: "score.facility.first",
    };
    awardScore(tx, entry);
    expect(() => awardScore(tx, entry)).toThrow(/duplicate semantic key/);
    const committed = tx.commit({ description: "score" }).state;

    const later = createTransaction(committed);
    expect(() => awardScore(later, entry)).toThrow(/duplicate semantic key/);
  });

  it("rejects empty keys and non-finite amounts", () => {
    const tx = createTransaction(newState());
    expect(() =>
      awardScore(tx, {
        key: "  ",
        categoryId: "score.endgame",
        amount: 1,
        source: { kind: "system" },
        explanationKey: "x",
      }),
    ).toThrow(/empty semantic key/);
    expect(() =>
      awardScore(tx, {
        key: "ok/key",
        categoryId: "score.endgame",
        amount: Number.NaN,
        source: { kind: "system" },
        explanationKey: "x",
      }),
    ).toThrow(/non-finite/);
  });
});

describe("calculateScoreView", () => {
  it("sums per category, and shows a total below zero as it is", () => {
    const tx = createTransaction(newState());
    awardScore(tx, {
      key: "a",
      categoryId: "score.scientific-legacy",
      amount: 300,
      source: { kind: "system" },
      explanationKey: "x",
    });
    awardScore(tx, {
      key: "b",
      categoryId: "score.safe-stewardship",
      amount: -2000,
      source: { kind: "ending" },
      explanationKey: "x",
    });
    const state = tx.commit({ description: "score" }).state;
    const view = calculateScoreView(state);
    expect(view.runningTotal).toBe(-1700);
    expect(view.displayTotal).toBe(-1700);
    expect(view.categoryTotals["score.scientific-legacy"]).toBe(300);
    expect(view.categoryTotals["score.safe-stewardship"]).toBe(-2000);
    expect(view.categoryTotals["score.endgame"]).toBe(0);
    expect(view.scoreVersion).toBe("score-v2");
  });

  it("labels capability-tier awards from their tier instead of the model id", () => {
    const tx = createTransaction(newState());
    awardScore(tx, {
      key: "race/capability-tier-first/1",
      categoryId: "score.race-operations",
      amount: 100,
      source: { kind: "system", id: "run:model:player:0017" },
      explanationKey: "score.capability-tier.first-reached",
    });
    const state = tx.commit({ description: "capability tier score" }).state;

    expect(calculateScoreView(state, content).entries[0]?.explanation).toBe(
      "Reached Tier 1 · Narrow Specialist",
    );
  });

  it("names what each award was for, not the record it came from", () => {
    const explanationFor = (
      key: string,
      explanationKey: string,
      source: { readonly kind: "system" | "facility" | "ending"; readonly id: string },
    ): string | undefined => {
      const tx = createTransaction(newState());
      awardScore(tx, {
        key,
        categoryId: "score.safe-stewardship",
        amount: 100,
        source,
        explanationKey,
      });
      const { state } = tx.commit({ description: "one award" });
      return calculateScoreView(state, content).entries[0]?.explanation;
    };
    const ending = { kind: "ending", id: "base:ending.rival-ascendance" } as const;

    expect(
      explanationFor(
        "facility/completion/base:facility.server-rack",
        "score.facility.first",
        {
          kind: "facility",
          id: "run:facility:lab:player:0000",
        },
      ),
    ).toBe(
      `Completed a campus facility: ${content.facilities["base:facility.server-rack"]?.displayName ?? "missing"}`,
    );
    expect(
      explanationFor(
        "research/domain-level/base:domain.architectures/80",
        "score.research.domain-level-80",
        { kind: "system", id: "base:domain.architectures" },
      ),
    ).toBe("Research reached level 80: Architectures");
    expect(
      explanationFor(
        "prosperity/demonstration/clean-energy-climate-repair",
        "score.prosperity.demonstration-completed",
        ending,
      ),
    ).toBe("Completed a prosperity demonstration: Clean energy and climate repair");
    expect(
      explanationFor(
        "safety/penalty/near-escape",
        "score.safety.penalty.near-escape",
        ending,
      ),
    ).toBe("Penalty: a contained critical incident was a near escape");
    expect(
      explanationFor(
        "safety/achievement/the-brakes-worked",
        "score.safety.the-brakes-worked",
        {
          kind: "system",
          id: "run:model:lab:player:0020",
        },
      ),
    ).toBe("THE BRAKES WORKED — permanently archived a dangerous candidate");
    expect(
      explanationFor(
        "ending/base:ending.rival-ascendance",
        "score.ending.base-award",
        ending,
      ),
    ).toBe("The final ending: Rival Ascendance");
    expect(
      explanationFor(
        "ending/base:ending.the-worlds-most-expensive-insolvency",
        "score.ending.base-award",
        { kind: "ending", id: "base:ending.the-worlds-most-expensive-insolvency" },
      ),
    ).toBe("The final ending: The World's Most Expensive Insolvency");
  });
});

describe("score ledger durability and determinism", () => {
  it("survives save round-trip and replays identically", () => {
    const tx = createTransaction(newState());
    awardScore(tx, {
      key: "race/tier-first/1",
      categoryId: "score.race-operations",
      amount: 100,
      source: { kind: "system", id: "tiers" },
      explanationKey: "score.tier.first",
    });
    const scored = tx.commit({ description: "score" }).state;

    const pathA = advanceOneTick(advanceOneTick(scored, content).state, content).state;

    const envelope = createSaveEnvelope(scored, {
      saveId: "score-replay",
      slotType: "manual",
      displayName: "scored",
      contentHash: content.manifest.bundleHash,
      nowIso: "2026-07-21T12:00:00.000Z",
    });
    const { state: reloaded } = loadSaveEnvelope(JSON.parse(JSON.stringify(envelope)));
    const pathB = advanceOneTick(advanceOneTick(reloaded, content).state, content).state;

    expect(stateHash(pathA)).toBe(stateHash(pathB));
    expect(pathB.score.entries).toHaveLength(1);
  });
});

describe("finaliseScore", () => {
  function ended(
    endingId = contentId("base:ending.false-dawn"),
    status: "won" | "lost" = "lost",
  ): GameState {
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    state.run.status = status;
    state.run.endingId = endingId;
    return state;
  }

  it("requires a fixed ending, stores exact raw/category/adjusted totals, and rejects a second finalisation", () => {
    const active = createTransaction(newState());
    expect(() =>
      finaliseScore(active, contentId("base:ending.false-dawn"), content),
    ).toThrow(/ending must be fixed/);

    const tx = createTransaction(ended());
    awardScore(tx, {
      key: "science",
      categoryId: "score.scientific-legacy",
      amount: 1000,
      source: { kind: "system", id: "fixture" },
      explanationKey: "score.fixture.science",
    });
    awardScore(tx, {
      key: "penalty",
      categoryId: "score.safe-stewardship",
      amount: -250,
      source: { kind: "ending", id: "base:ending.false-dawn" },
      explanationKey: "score.fixture.penalty",
    });
    expect(finaliseEndedRun(tx, content)).toBe(true);
    expect(tx.read().score.final).toEqual({
      rawScore: 1250,
      adjustedScore: 1250,
      categoryTotals: {
        "score.scientific-legacy": 1000,
        "score.safe-stewardship": -250,
        "score.prosperity-impact": 0,
        "score.institution-building": 0,
        "score.race-operations": 0,
        "score.endgame": 500,
      },
      difficultyMultiplier: 1,
      victoryClassMultiplier: 1,
      leaderboardEligibility: "local-only",
    });
    expect(tx.read().score.entries.at(-1)).toMatchObject({
      key: "ending/base:ending.false-dawn",
      amount: 500,
    });
    expect(finaliseEndedRun(tx, content)).toBe(false);
    expect(() => finaliseScore(tx, contentId("base:ending.false-dawn"), content)).toThrow(
      /already been finalised/,
    );
    expect(() => tx.commit({ description: "final score" })).not.toThrow();
  });

  it("pays for a repaired severe fault also when a rival ends the race", () => {
    const state = structuredClone(
      ended(contentId("base:ending.rival-ascendance")),
    ) as DeepMutable<GameState>;
    const fault = (id: string, trueSeverity: number, status: string) => ({
      [id]: {
        id,
        ownerLabId: state.run.playerLabId,
        trueSeverity,
        status,
        resolvedAt: 0,
      },
    });
    Object.assign(
      state.anomalies,
      fault("severe", 60, "mitigated"),
      fault("small", 59, "mitigated"),
      fault("open", 90, "confirmed"),
    );
    expect(state.endgame.stage).toBe("inactive");
    const tx = createTransaction(state);
    finaliseEndedRun(tx, content);
    expect(
      tx.read().score.entries.filter((entry) => entry.key.startsWith("safety/")),
    ).toMatchObject([
      { key: "safety/anomaly/resolved-before-deployment/severe", amount: 300 },
    ]);
  });

  it("applies authored difficulty and full-victory multipliers with the mandated floor", () => {
    const state = structuredClone(
      ended(contentId("base:ending.the-broadly-shared-future"), "won"),
    ) as DeepMutable<GameState>;
    state.run.difficultyId = contentId("base:difficulty.frontier");
    const tx = createTransaction(state);
    awardScore(tx, {
      key: "odd",
      categoryId: "score.scientific-legacy",
      amount: 1,
      source: { kind: "system" },
      explanationKey: "score.fixture.odd",
    });
    finaliseEndedRun(tx, content);
    expect(tx.read().score.final).toMatchObject({
      rawScore: 10_001,
      adjustedScore: 25_002,
      difficultyMultiplier: 1.25,
      victoryClassMultiplier: 2,
      leaderboardEligibility: "winning-run",
    });
  });

  function finished(
    slug: string,
    options: {
      readonly science?: number;
      readonly difficulty?: string;
      readonly scoreVersion?: string;
    } = {},
  ): GameState {
    const state = structuredClone(
      ended(
        contentId(`base:ending.${slug}`),
        endingClassForId(contentId(`base:ending.${slug}`)) === "full" ? "won" : "lost",
      ),
    ) as DeepMutable<GameState>;
    state.run.difficultyId = contentId(
      `base:difficulty.${options.difficulty ?? "standard"}`,
    );
    state.score.scoreVersion = options.scoreVersion ?? state.score.scoreVersion;
    const tx = createTransaction(state);
    awardScore(tx, {
      key: "science",
      categoryId: "score.scientific-legacy",
      amount: options.science ?? 100_000,
      source: { kind: "system" },
      explanationKey: "score.fixture.science",
    });
    finaliseEndedRun(tx, content);
    return tx.commit({ description: "finished" }).state;
  }
  const adjusted = (...args: Parameters<typeof finished>): number =>
    finished(...args).score.final?.adjustedScore ?? Number.NaN;

  it("scores the same lab by how its game ended", () => {
    expect(adjusted("the-broadly-shared-future")).toBe(220_000);
    expect(adjusted("miracle-terms-and-conditions-apply")).toBe(159_750);
    expect(adjusted("the-long-pause")).toBe(105_000);
    expect(adjusted("rival-ascendance")).toBe(50_000);
    expect(adjusted("emergency-shutdown")).toBe(50_000);
    expect(adjusted("no-one-holds-the-off-switch")).toBe(25_000);
    expect(adjusted("the-door-opened-elsewhere")).toBe(25_000);
  });

  it("takes a point off for every person when nobody is left, whatever the lab did", () => {
    expect(adjusted("the-empty-patrol")).toBe(-7_999_900_000);
    expect(
      adjusted("the-grey-horizon", {
        science: 10_000_000,
        difficulty: "unhinged-scaling",
      }),
    ).toBe(-7_990_000_000);
    for (const endingId of Object.keys(content.scoreRules.endingBasePoints)) {
      const slug = endingId.replace("base:ending.", "");
      const nobodyIsLeft = canonicalEndingConsequenceForId(endingId) === "extinction";
      expect(adjusted(slug, { science: 0 }) < 0, slug).toBe(nobodyIsLeft);
    }
    const view = calculateScoreView(finished("the-empty-patrol"), content);
    expect(view.endingVerdict).toContain("for every person");
    expect(view.categories.at(-1)?.entries).toMatchObject([
      {
        explanation: "The final ending: The Empty Patrol",
        amountLabel: "-8,000,000,000",
      },
    ]);
  });

  it("does not let a bad ending improve a score below zero", () => {
    const inDebt = { science: -3000, difficulty: "unhinged-scaling" };
    expect(adjusted("rival-ascendance", inDebt)).toBe(-3000);
    expect(adjusted("no-one-holds-the-off-switch", inDebt)).toBe(-3000);
    expect(
      calculateScoreView(finished("rival-ascendance", inDebt), content).endingVerdict,
    ).toContain("below zero");
  });

  it("finishes a game begun under the older rules by today's, and still counts it", () => {
    const { score } = finished("rival-ascendance", { scoreVersion: "score-v1" });
    expect(score.scoreVersion).toBe("score-v2");
    expect(score.final).toMatchObject({
      adjustedScore: 50_000,
      leaderboardEligibility: "local-only",
    });
    expect(
      finished("rival-ascendance", { scoreVersion: "score-v0" }).score.final,
    ).toMatchObject({ leaderboardEligibility: "ineligible" });
  });

  it("shows a game that finished long ago by today's rules, and says what its ending did", () => {
    const old = structuredClone(finished("the-empty-patrol")) as DeepMutable<GameState>;
    const final = old.score.final ?? expect.fail("the game has a final score");
    const ending = old.score.entries.at(-1) ?? expect.fail("the ending has an entry");
    ending.amount = 0;
    final.categoryTotals["score.endgame"] = 0;
    final.rawScore = 100_000;
    final.adjustedScore = 100_000;
    const view = calculateScoreView(old, content);
    expect(view.final).toMatchObject({
      rawScore: -7_999_900_000,
      adjustedScore: -7_999_900_000,
    });
    expect(view.categoryTotals["score.endgame"]).toBe(-8_000_000_000);
    expect(view.runningTotal).toBe(view.final?.rawScore);
    expect(view.endings.map((ending) => ending.effectLabel)).toEqual([
      "×2",
      "×1.5",
      "×1",
      "×0.5",
      "×0.25",
      "-8,000,000,000",
    ]);
  });
});
