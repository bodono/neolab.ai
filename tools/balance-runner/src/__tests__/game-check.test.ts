import { describe, expect, it } from "vitest";

import { loadCompiledContent } from "@neolab/content";
import { contentId } from "@neolab/content-schema";
import {
  projectGameView,
  tick,
  type DeepMutable,
  type CommandId,
  type GameCommand,
  type GameState,
  type GameView,
} from "@neolab/sim";
import { brokenWords } from "@neolab/testkit/broken-words";
import { createEndgamePlaytestState } from "@neolab/sim/debug";

import { choosePositions, type Position } from "../game-check/positions.ts";
import { GameChecker } from "../game-check/rules.ts";
import { playerTexts } from "../game-check/words.ts";
import { playerContext } from "../runner.ts";

const content = loadCompiledContent();
const start = createEndgamePlaytestState(content, "endgame-disputed-proof");

function viewOf(state: Readonly<GameState>): GameView {
  return projectGameView(state, content, playerContext(state));
}

function later(state: GameState, weeks: number): GameState {
  return { ...state, run: { ...state.run, tick: tick(state.run.tick + weeks) } };
}

const rulesBrokenBy = (checker: GameChecker): string[] =>
  checker.findings.map(({ rule }) => rule);

/** This week's page with something changed on it. */
function changed(change: (view: DeepMutable<GameView>) => void): GameView {
  const view = structuredClone(viewOf(start));
  change(view as unknown as DeepMutable<GameView>);
  return view;
}

/** What the checker says about the page after somebody has broken it. */
function afterBreaking(change: (view: DeepMutable<GameView>) => void): string[] {
  const checker = new GameChecker(content);
  checker.look(start, changed(change));
  return rulesBrokenBy(checker);
}

describe("broken words", () => {
  it.each([
    ["The lab has undefined weeks left.", "a value that is missing"],
    ["It costs $NaN.", "a value that is missing"],
    ["Infinity GPUs", "an endless number"],
    ["Welcome to {LAB}", "a blank that nobody filled in"],
    ["Built by run:lab:rival:0002", "an internal name"],
    ["Two  spaces", "two spaces in a row"],
    ["Stop .", "a space before a stop"],
    ["Who left this on?.", "two stops in a row"],
    ["0 of 1 weeks", "1 of many"],
    ["−0.0 points", "minus nothing"],
  ])("are found in %j", (text, wrong) => {
    expect(brokenWords(text)).toBe(wrong);
  });

  it.each([
    "Then a second pen clicks...",
    "11 weeks of cash, 0.1 points, 2,001 GPUs",
    "Nobody said null and void.",
    "-0.4 points, and 10:30 at the latest",
    "Is it on? It is.",
    "In chess notation. The model: !! The demo: ! The name: ??",
  ])("are not found in %j", (text) => {
    expect(brokenWords(text)).toBeUndefined();
  });

  it("are looked for in what a player reads, not in the program's own names", () => {
    const view = viewOf(start);
    const paths = new Set(playerTexts(view).map(({ path }) => path));
    expect([...paths].some((path) => path.endsWith(".displayName"))).toBe(true);
    expect([...paths].filter((path) => /Id$|\.kind$/.test(path))).toEqual([]);
  });
});

describe("the checker's rules", () => {
  it("find nothing wrong with a healthy week", () => {
    const checker = new GameChecker(content);
    checker.look(start, viewOf(start));
    expect(checker.findings).toEqual([]);
  });

  it("catch a number on one page that another page contradicts", () => {
    expect(
      afterBreaking((view) => {
        view.topBar.finance.balanceMillions += 5;
      }),
    ).toEqual(["sums"]);
  });

  it("catch broken words anywhere on the page", () => {
    expect(
      afterBreaking((view) => {
        view.finance.runway.explanation = "1 weeks of cash at the current rate.";
      }),
    ).toEqual(["words"]);
  });

  it("catch a model that is gone and still on sale", () => {
    expect(
      afterBreaking((view) => {
        const artifact = view.models.candidateCustody.artifacts[0];
        if (artifact === undefined) throw new Error("No model is being watched over");
        artifact.gone = true;
        view.models.commercialModelId = artifact.modelId;
      }),
    ).toContain("model out of use");
  });

  it("allow work on a gone model for one week, and no longer", () => {
    const checker = new GameChecker(content);
    const view = changed((page) => {
      const artifact = page.models.candidateCustody.artifacts[0];
      const project = page.facilities.projects[0];
      if (artifact === undefined || project === undefined) {
        throw new Error("The prepared game has no candidate at work");
      }
      artifact.gone = true;
      delete page.models.commercialModelId;
      delete page.models.currentModelId;
      project.subjectModelId = artifact.modelId;
      project.status = "active";
    });
    checker.look(start, view);
    checker.look(start, view);
    expect(rulesBrokenBy(checker)).not.toContain("model out of use");
    checker.look(later(start, 1), view);
    expect(rulesBrokenBy(checker)).toContain("model out of use");
  });

  it("catch a closed button that doesn't say why", () => {
    expect(
      afterBreaking((view) => {
        const option = view.fundraising.campaigns[0];
        if (option === undefined) throw new Error("There is nobody to ask for money");
        option.available = false;
        option.blockers = [];
      }),
    ).toContain("no reason");
  });

  it("catch the same story told twice", () => {
    const checker = new GameChecker(content);
    const story = "The photocopier has been promoted to head of research.";
    const told = (times: number): GameState => ({
      ...start,
      decisionLog: Array.from({ length: times }, () => ({
        tick: start.run.tick,
        summary: story,
        category: "ambient" as const,
        source: { kind: "system" as const, id: "ambient:test" },
        relatedIds: [],
      })),
    });
    checker.look(told(1), viewOf(start));
    checker.look(told(1), viewOf(start));
    expect(rulesBrokenBy(checker)).toEqual([]);
    checker.look(told(2), viewOf(start));
    expect(rulesBrokenBy(checker)).toEqual(["told twice"]);
  });

  it("catch a deadline that moves", () => {
    const checker = new GameChecker(content);
    const withPact = (weeksLeft: number): GameView =>
      changed((page) => {
        // Only the pact's clock runs here.
        page.eventQueue.items = [];
        page.fundraising.offers = [];
        page.people.roster = [];
        page.pact = { signatories: ["One lab"], weeksLeft } as unknown as NonNullable<
          typeof page.pact
        >;
      });
    checker.look(start, withPact(9));
    checker.look(later(start, 1), withPact(8));
    expect(rulesBrokenBy(checker)).not.toContain("countdown");
    checker.look(later(start, 2), withPact(8));
    expect(rulesBrokenBy(checker)).toContain("countdown");
  });

  it("catch a bill that isn't the price on the button", () => {
    const facility = viewOf(start).facilities.catalogue.find(
      ({ available }) => available,
    );
    if (facility === undefined) throw new Error("There is nothing to build");
    const command: GameCommand = {
      kind: "start-facility-construction",
      meta: {
        commandId: "command:check:1" as CommandId,
        expectedTick: start.run.tick,
        issuedBy: "player",
      },
      labId: start.run.playerLabId,
      definitionId: contentId(facility.definitionId),
    };
    const checker = new GameChecker(content);
    // Nothing was taken at all, although the button had a price on it.
    checker.command(command, start, start);
    expect(rulesBrokenBy(checker)).toEqual(["price"]);
  });
});

describe("the moments kept for the page check", () => {
  const moment = (file: string, sights: readonly string[]): Position => ({
    file,
    game: "game 0",
    week: 0,
    sights,
  });

  it("are the fewest that show everything", () => {
    const all = [
      moment("quiet", ["a"]),
      moment("busy", ["a", "b", "c"]),
      moment("other", ["c", "d"]),
      moment("again", ["b", "d"]),
    ];
    expect(choosePositions(all, 10).map(({ file }) => file)).toEqual(["busy", "other"]);
    expect(choosePositions(all, 1).map(({ file }) => file)).toEqual(["busy"]);
  });
});
