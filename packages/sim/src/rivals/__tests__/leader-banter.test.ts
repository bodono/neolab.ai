import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type PublicationPolicy,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { calendarFromTick, type GameState } from "../../model/state.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { gameStateSchema } from "../../model/schema.ts";
import { tick } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import type { RandomKey } from "../../random/key.ts";
import type { RandomOracle } from "../../random/oracle.ts";
import { seed128 } from "../../random/seed.ts";
import { LEADER_BANTER } from "../leader-banter-lines.ts";
import {
  advanceLeaderBanter,
  eligibleLeaderBanter,
  LEADER_BANTER_QUIET_WEEKS,
  leaderBanterVenueLabel,
  leaderContentId,
  projectLeaderBanter,
} from "../leader-banter.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function newGame(leader = "sam-altmann"): DeepMutable<GameState> {
  const state = createNewGame(
    {
      seed: seed128("0123456789abcdef0123456789abcdef"),
      difficultyId: contentId("base:difficulty.standard"),
      leaderId: contentId(`base:leader.${leader}`),
      mandateId: contentId("base:mandate.build-the-science"),
    },
    content,
  );
  const draft = structuredClone(state) as DeepMutable<GameState>;
  draft.run.tick = tick(60);
  draft.run.calendar = calendarFromTick(60);
  return draft;
}

/** Every chance succeeds and every pick takes the first option. */
const eager: RandomOracle = {
  uniform: () => 0,
  integer: (_key: RandomKey, minimum: number) => minimum,
} as unknown as RandomOracle;

function advance(state: DeepMutable<GameState>, random: RandomOracle = eager): GameState {
  const tx = createTransaction(state);
  advanceLeaderBanter(tx, content, random);
  return tx.commit({ description: "leader banter" }).state;
}

describe("what the leaders say", () => {
  it("only uses speakers, subjects and tokens the game can fill", () => {
    const ids = new Set<string>();
    for (const scene of LEADER_BANTER) {
      expect(ids.has(scene.id), scene.id).toBe(false);
      ids.add(scene.id);
      const spoken = scene.lines.flatMap(({ by }) =>
        by === "host" || by === "narrator" ? [] : [by],
      );
      expect(new Set(spoken), scene.id).toEqual(new Set(scene.speakers));
      for (const key of scene.speakers) {
        expect(content.leaders[leaderContentId(key)], scene.id).toBeDefined();
      }
      const text = [
        scene.headline,
        scene.note ?? "",
        ...scene.lines.map((line) => line.text),
      ].join("\n");
      for (const [, token] of text.matchAll(/\{([^}]*)\}/g)) {
        expect(["LAB", "AI", "LEADER", "PAPER"], scene.id).toContain(token);
      }
      if (text.includes("{PAPER}")) expect(scene.trigger, scene.id).toBe("player-paper");
      expect(text, scene.id).not.toMatch(/[—“”‘’]/);
    }
  });

  it("gives every choice of player leader enough scenes for a whole game", () => {
    for (const leaderId of Object.keys(content.leaders)) {
      const available = LEADER_BANTER.filter((scene) =>
        scene.speakers.every((key) => leaderContentId(key) !== leaderId),
      );
      expect(available.length, leaderId).toBeGreaterThanOrEqual(35);
    }
  });
});

describe("when the leaders speak", () => {
  it("never puts words in the player's mouth or talks about them as a rival", () => {
    for (const key of ["thomas-hassabi", "dario-amodeo", "elon-tusk"] as const) {
      const eligible = eligibleLeaderBanter(newGame(key), content);
      expect(eligible.length).toBeGreaterThan(0);
      for (const scene of eligible) {
        expect(scene.speakers, scene.id).not.toContain(key);
        expect(scene.about, scene.id).not.toBe(key);
      }
    }
  });

  it("only discusses rival papers that were published", () => {
    const state = newGame();
    const paperId = Object.values(content.papers.definitions)[0]?.id;
    if (paperId === undefined) throw new Error("fixture");
    const scenesAfter = (policy: PublicationPolicy) =>
      Object.values(state.world.rivals).flatMap((rival) => {
        state.world.paperRace.discoveries[paperId] = {
          paperId,
          discovererLabId: rival.labId,
          discoveredAt: tick(59),
          publicationPolicy: policy,
          policyChosenAt: tick(59),
        };
        return eligibleLeaderBanter(state, content).filter(
          (scene) => scene.trigger === "rival-paper",
        );
      });
    expect(scenesAfter("keep-secret")).toEqual([]);
    expect(scenesAfter("publish-openly").length).toBeGreaterThan(0);
  });

  it("compares models that still exist, and only tries a player AI that is on sale", () => {
    const state = structuredClone(
      addBaselineModelsForTest(newGame(), content),
    ) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    const rivalId = Object.values(state.world.rivals)[0]?.labId;
    const own = lab?.models.modelIds.map((id) => state.models[id])[0];
    const rivalModelId =
      rivalId === undefined ? undefined : state.labs[rivalId]?.models.modelIds[0];
    if (
      lab === undefined ||
      own === undefined ||
      rivalId === undefined ||
      rivalModelId === undefined
    ) {
      throw new Error("fixture");
    }
    const triggers = () =>
      new Set(eligibleLeaderBanter(state, content).map((scene) => scene.trigger));
    const naming = () =>
      eligibleLeaderBanter(state, content).filter(
        (scene) =>
          scene.trigger === "late" &&
          scene.lines.some((line) => line.text.includes("{AI}")),
      );
    // A destroyed model of the player's is no lead at all.
    own.measuredCapability = {
      ...(own.measuredCapability ?? {
        values: {},
        confidence: "high",
        measuredAt: tick(1),
      }),
      frontierCapability: 95,
    } as NonNullable<typeof own.measuredCapability>;
    expect(triggers()).toContain("player-ahead");
    own.candidateArtifact = {
      lifecycle: "verified-destroyed",
    } as NonNullable<typeof own.candidateArtifact>;
    expect(triggers()).not.toContain("player-ahead");
    expect(triggers()).not.toContain("late");

    // Nor is a rival's destroyed model a reason to call the player behind.
    state.world.rivalSignals.push({
      id: "signal/test",
      labId: rivalId,
      kind: "benchmark",
      occurredAt: tick(60),
      subjectId: rivalModelId,
      actualValue: 88,
      noiseUnit: 0,
      baseErrorRadius: 0,
      summary: "A rival reported a new benchmark result.",
    } as unknown as (typeof state.world.rivalSignals)[number]);
    expect(triggers()).toContain("player-behind");
    expect(triggers()).toContain("late");
    delete lab.models.commercialModelId;
    expect(naming()).toEqual([]);
    lab.models.commercialModelId = own.id;
    expect(naming().length).toBeGreaterThan(0);
    const rivalModel = state.models[rivalModelId];
    if (rivalModel === undefined) throw new Error("fixture");
    rivalModel.candidateArtifact = {
      lifecycle: "verified-destroyed",
    } as NonNullable<typeof rivalModel.candidateArtifact>;
    expect(triggers()).not.toContain("player-behind");
  });

  it("changes nothing but the pop-up queue and its own memory", () => {
    const before = newGame();
    const after = advance(before);
    expect(after.presentationQueue).toHaveLength(1);
    expect(after.presentationQueue[0]).toMatchObject({
      kind: "leader-banter",
      createdAt: 60,
    });
    expect(after.world.leaderBanter?.lastShownAt).toBe(60);
    const { leaderBanter: _shown, ...world } = after.world;
    expect({
      ...after,
      world,
      presentationQueue: [],
      stateRevision: 0,
    }).toEqual({ ...before, presentationQueue: [], stateRevision: 0 });
    expect(gameStateSchema.safeParse(after).success).toBe(true);
  });

  it("keeps quiet between scenes and never repeats one", () => {
    let state = newGame();
    const shown: string[] = [];
    for (let week = 60; week < 60 + LEADER_BANTER_QUIET_WEEKS * 12; week += 1) {
      state.run.tick = tick(week);
      state.run.calendar = calendarFromTick(week);
      const next = structuredClone(advance(state)) as DeepMutable<GameState>;
      const item = next.presentationQueue.shift();
      if (item?.kind === "leader-banter") shown.push(item.banterId);
      state = next;
    }
    expect(shown).toHaveLength(12);
    expect(new Set(shown).size).toBe(12);
  });

  it("waits while something serious is happening", () => {
    const paused = newGame();
    paused.run.autoPauseReasons.push("critical-event");
    expect(advance(paused).presentationQueue).toHaveLength(0);

    // Only the stage matters here, so the rest of a crisis is left out and the
    // state is never committed.
    const crisis = newGame();
    crisis.endgame.stage = "confirmation";
    const tx = createTransaction(crisis);
    advanceLeaderBanter(tx, content, eager);
    expect(tx.read().presentationQueue).toHaveLength(0);

    const disaster = newGame();
    const modelId = Object.keys(disaster.models)[0];
    if (modelId !== undefined) {
      disaster.incidents.push({
        key: "incident:test",
        modelId: modelId as GameState["incidents"][number]["modelId"],
        occurredAt: tick(59),
        observedSeverity: 90 as GameState["incidents"][number]["observedSeverity"],
        category: "critical",
        contained: true,
        catastropheLegal: false,
        audit: [],
      });
      expect(
        eligibleLeaderBanter(disaster as GameState, content).filter(
          (scene) => scene.trigger === "player-incident",
        ),
      ).toHaveLength(0);
    }
  });

  it("gives the same scenes for the same seed", () => {
    const run = (): readonly string[] => {
      const state = newGame();
      const oracle = new RandomOracleV1(state.run.seed);
      return Array.from({ length: 200 }, (_, week) => {
        state.run.tick = tick(60 + week);
        state.run.calendar = calendarFromTick(60 + week);
        const item = advance(state, oracle).presentationQueue[0];
        return item?.kind === "leader-banter" ? item.banterId : "";
      });
    };
    expect(run()).toEqual(run());
  });
});

describe("how a scene is shown", () => {
  it("names the network after its own rebrand", () => {
    expect(leaderBanterVenueLabel("chirper", { year: 2023, week: 29 })).toBe("Chirper");
    expect(leaderBanterVenueLabel("chirper", { year: 2023, week: 30 })).toBe(
      "Y, formerly Chirper",
    );
  });

  it("fills in every token for the player's own lab", () => {
    const state = newGame() as GameState;
    for (const scene of LEADER_BANTER) {
      const view = projectLeaderBanter(state, content, {
        key: `leader-banter:${scene.id}`,
        kind: "leader-banter",
        attention: "modal",
        banterId: scene.id,
        createdAt: tick(60),
      });
      expect(JSON.stringify(view), scene.id).not.toMatch(/\{[A-Z]+\}/);
    }
  });

  it("copes with a saved scene this version no longer has", () => {
    const view = projectLeaderBanter(newGame(), content, {
      key: "leader-banter:gone",
      kind: "leader-banter",
      attention: "modal",
      banterId: "gone",
      createdAt: tick(60),
    });
    expect(view.headline).toBe("This post was deleted by its author");
  });
});
