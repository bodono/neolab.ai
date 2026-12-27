import { describe, expect, it } from "vitest";

import type { ResearchPaperView } from "@neolab/sim/public";

import {
  papersAwaitingDecision,
  selectUnacknowledgedPlayerPaper,
} from "./player-paper-discovery.ts";

function paper(
  overrides: Partial<ResearchPaperView> &
    Pick<ResearchPaperView, "paperId" | "playerHasDiscovered" | "worldFirst">,
): ResearchPaperView {
  return {
    title: overrides.paperId,
    historicity: "real",
    authors: [],
    playerSummary: "",
    archiveExplanation: "",
    insideBaseball: "",
    discoveredAtTick: 10,
    discovererLabId: "lab:rival",
    discovererLabName: "Rival lab",
    playerKnowsPaper: overrides.playerHasDiscovered,
    knowledgeSource: overrides.worldFirst ? "world-first" : "rediscovery",
    unlockLabels: [],
    realWorldResearcherCredits: [],
    ...overrides,
  };
}

describe("papersAwaitingDecision", () => {
  it("lists the world firsts that wait for a decision, and nothing else", () => {
    const own = { playerHasDiscovered: true, worldFirst: true };
    const papers = [
      paper({ paperId: "one", ...own }),
      paper({ paperId: "two", ...own }),
      paper({ paperId: "decided", ...own }),
      paper({ paperId: "closed", ...own }),
      paper({ paperId: "rediscovery", playerHasDiscovered: true, worldFirst: false }),
    ];
    const waiting = (heldByCrisis: boolean) =>
      papersAwaitingDecision({
        papers,
        pendingPublicationPaperIds: ["one", "two", "closed", "rediscovery"],
        acknowledgedPaperIds: new Set(["closed"]),
        heldByCrisis,
      }).map(({ paperId }) => paperId);
    expect(waiting(false)).toEqual(["one", "two"]);
    expect(waiting(true)).toEqual([]);
  });
});

describe("selectUnacknowledgedPlayerPaper", () => {
  it("keeps a player rediscovery out of the blocking discovery dialog", () => {
    const rediscovery = paper({
      paperId: "paper:rediscovered",
      playerHasDiscovered: true,
      worldFirst: false,
      playerDiscoveredAtTick: 41,
    });

    expect(
      selectUnacknowledgedPlayerPaper({
        papers: [rediscovery],
        pendingPublicationPaperIds: [],
        acknowledgedPaperIds: new Set(),
        currentTick: 42,
        heldByCrisis: false,
        paperDiscoveryPauseActive: true,
      }),
    ).toBeUndefined();
  });

  it("holds a world first until the crisis is over", () => {
    const worldFirst = paper({
      paperId: "paper:world-first",
      playerHasDiscovered: true,
      worldFirst: true,
      playerDiscoveredAtTick: 42,
    });
    const choose = (heldByCrisis: boolean) =>
      selectUnacknowledgedPlayerPaper({
        papers: [worldFirst],
        pendingPublicationPaperIds: [worldFirst.paperId],
        acknowledgedPaperIds: new Set(),
        currentTick: 42,
        heldByCrisis,
        paperDiscoveryPauseActive: true,
      });

    expect(choose(true)).toBeUndefined();
    expect(choose(false)).toBe(worldFirst);
  });

  it("does not revive historical rediscoveries or show rival-only discoveries", () => {
    const historical = paper({
      paperId: "paper:historical",
      playerHasDiscovered: true,
      worldFirst: false,
      playerDiscoveredAtTick: 40,
    });
    const rivalOnly = paper({
      paperId: "paper:rival-only",
      playerHasDiscovered: false,
      worldFirst: false,
      playerDiscoveredAtTick: 42,
    });

    expect(
      selectUnacknowledgedPlayerPaper({
        papers: [historical, rivalOnly],
        pendingPublicationPaperIds: [],
        acknowledgedPaperIds: new Set(),
        currentTick: 42,
        heldByCrisis: false,
        paperDiscoveryPauseActive: true,
      }),
    ).toBeUndefined();
  });

  it("keeps a pending world-first publication visible until it is resolved", () => {
    const worldFirst = paper({
      paperId: "paper:world-first",
      playerHasDiscovered: true,
      worldFirst: true,
      discovererLabId: "lab:player",
      discovererLabName: "Your lab",
    });

    expect(
      selectUnacknowledgedPlayerPaper({
        papers: [worldFirst],
        pendingPublicationPaperIds: [worldFirst.paperId],
        acknowledgedPaperIds: new Set(),
        currentTick: 99,
        heldByCrisis: false,
        paperDiscoveryPauseActive: false,
      }),
    ).toBe(worldFirst);
  });
});
