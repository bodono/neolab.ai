import { act } from "react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commands, page } from "vitest/browser";

import { loadBrowserCompiledContent } from "@neolab/content/browser";

import "../styles/game.css";
import { openGame, type OpenGame } from "./open-game.tsx";
import {
  buttonKind,
  buttonsOn,
  screenMistakes,
  screenName,
  screenTitle,
  topScreen,
} from "./screen.ts";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** Where `pnpm check:games -- --positions` leaves the moments, seen from apps/web. */
const POSITIONS = "../../artifacts/game-check/positions";
const DESKTOP = [1280, 900] as const;
const PHONE = [375, 812] as const;
/** One kind of window is looked at this often, over all moments together. */
const LOOKS_PER_WINDOW = 3;
/** How often one kind of news is opened, over all moments together. */
const OPENINGS_PER_NEWS = 2;
/** Windows can follow one another, but nobody walks this far for one button. */
const LONGEST_WALK = 9;

interface Position {
  readonly file: string;
  readonly game: string;
  readonly week: number;
}

type State = Parameters<typeof openGame>[0];

/** A button on the way to a screen: the nth one of its kind. */
interface Step {
  readonly kind: string;
  readonly nth: number;
}

interface Walk {
  readonly state: State;
  readonly steps: readonly Step[];
}

/** Everything that a press can change, for the player or for the program. */
interface Traces {
  readonly game: readonly unknown[];
  readonly page: readonly unknown[];
}

function same(left: readonly unknown[], right: readonly unknown[]): boolean {
  return left.every((value, index) => value === right[index]);
}

const content = loadBrowserCompiledContent();
const positions = JSON.parse(
  await commands.readFile(`${POSITIONS}/index.json`),
) as readonly Position[];

const mistakes = new Map<string, { text: string; moments: Set<string> }>();
/** Where each kind of button that was pressed has led so far. */
const destinations = new Map<string, Set<string>>();
const news = new Map<string, number>();
const screens = new Map<string, number>();
/** Ways that could not be walked a second time, and so were not looked at. */
const lostWays = new Set<string>();
/** Buttons on the way to a screen that a phone has no room for. */
const notOnPhones = new Set<string>();
let walked = 0;

describe("every page of saved games", () => {
  let scrolls = 0;
  let complaints: string[] = [];
  // Replaced by hand: a spy would remember every element it saw, and with it
  // every screen that was ever open, until the browser runs out of memory.
  const realScroll = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  const countScrolls = (): void => {
    Element.prototype.scrollIntoView = () => {
      scrolls += 1;
    };
  };
  const scrollForReal = (): void => {
    Object.defineProperty(Element.prototype, "scrollIntoView", realScroll ?? {});
  };
  const realConsoleError = console.error;
  // React's development build notes every render here, with all its data, and
  // nobody ever empties the list.
  const realMeasure = performance.measure.bind(performance);
  const onError = (event: ErrorEvent): void => {
    event.preventDefault();
    complaints.push(event.message);
  };

  beforeAll(() => {
    countScrolls();
    performance.measure = (name) => new PerformanceMark(name);
    console.error = (...parts: unknown[]) => {
      complaints.push(parts.map(String).join(" "));
    };
    window.addEventListener("error", onError);
  });

  afterAll(() => {
    scrollForReal();
    console.error = realConsoleError;
    performance.measure = realMeasure;
    window.removeEventListener("error", onError);
  });

  const settle = async (): Promise<void> => {
    await act(async () => {
      // Pages scroll to what was asked for once they have been drawn.
      await new Promise((drawn) =>
        requestAnimationFrame(() => requestAnimationFrame(drawn)),
      );
    });
  };

  const press = async (button: HTMLElement): Promise<void> => {
    act(() => button.click());
    await settle();
  };

  const traces = (game: OpenGame): Traces => ({
    game: [game.runtime.getView(), JSON.stringify(game.runtime.getClock()), game.calls()],
    page: [
      document.body.innerHTML,
      document.activeElement,
      location.hash,
      window.scrollY,
      scrolls,
    ],
  });

  const find = ({ kind, nth }: Step): HTMLElement | undefined => {
    const screen = topScreen();
    const where = screenName(screen);
    return buttonsOn(screen).filter((button) => buttonKind(where, button) === kind)[nth];
  };

  for (const position of positions) {
    it(`${position.game}, week ${String(position.week)}`, async () => {
      const saved = JSON.parse(
        await commands.readFile(`${POSITIONS}/${position.file}`),
      ) as State;
      const report = (rule: string, where: string, detail: string, example: string) => {
        const key = `[${rule}] ${where}: ${detail}`;
        const known = mistakes.get(key) ?? { text: example, moments: new Set() };
        known.moments.add(`${position.game}, week ${String(position.week)}`);
        mistakes.set(key, known);
      };

      const open = async ({ state, steps }: Walk): Promise<OpenGame | undefined> => {
        history.replaceState(null, "", location.pathname + location.search);
        window.scrollTo(0, 0);
        const game = openGame(state, content);
        await settle();
        for (const step of steps) {
          const button = find(step);
          if (button === undefined) {
            (window.innerWidth === PHONE[0] ? notOnPhones : lostWays).add(
              `${step.kind}, from ${screenName(topScreen())}`,
            );
            game.close();
            return undefined;
          }
          await press(button);
        }
        return game;
      };

      const look = (where: string): void => {
        screens.set(where, (screens.get(where) ?? 0) + 1);
        // Looking for covered buttons really scrolls to them.
        scrollForReal();
        for (const { rule, detail, example } of screenMistakes(topScreen())) {
          report(rule, where, detail, example);
        }
        countScrolls();
      };

      // News waits in line, and each piece would hide the page and the next one.
      const newsHere = saved.presentationQueue.filter(({ kind }) => {
        const opened = news.get(kind) ?? 0;
        news.set(kind, opened + 1);
        return opened < OPENINGS_PER_NEWS;
      });
      const walks: Walk[] = [[], ...newsHere.map((item) => [item])].map(
        (presentationQueue) => ({ state: { ...saved, presentationQueue }, steps: [] }),
      );
      const known = new Set<string>();
      const isNew = (screen: string): boolean =>
        !known.has(screen) &&
        (!screen.startsWith("window ") || (screens.get(screen) ?? 0) < LOOKS_PER_WINDOW);
      const seen = new Set<string>();
      const visited: Walk[] = [];
      await page.viewport(...DESKTOP);
      for (let walk = walks.shift(); walk !== undefined; walk = walks.shift()) {
        complaints = [];
        let game = await open(walk);
        if (game === undefined) continue;
        const where = screenName(topScreen());
        const itself = `${where} / ${screenTitle(topScreen())}`;
        if (seen.has(itself)) {
          game.close();
          continue;
        }
        seen.add(itself);
        if (!known.has(where)) {
          known.add(where);
          visited.push(walk);
          for (const complaint of complaints) {
            report("console", where, complaint.slice(0, 160), complaint);
          }
          look(where);
        }

        const steps: Step[] = [];
        const counts = new Map<string, number>();
        for (const button of buttonsOn(topScreen())) {
          const kind = buttonKind(where, button);
          const nth = counts.get(kind) ?? 0;
          counts.set(kind, nth + 1);
          steps.push({ kind, nth });
        }
        for (const step of steps) {
          const ledTo = destinations.get(step.kind);
          // A button is pressed once to see what it does. After that it is only
          // a way to a screen that this moment has not shown yet.
          const isWay =
            step.nth === 0 &&
            walk.steps.length < LONGEST_WALK &&
            [...(ledTo ?? [])].some((screen) => screen === where || isNew(screen));
          if (ledTo !== undefined && !isWay) continue;
          let button = game === undefined ? undefined : find(step);
          if (button === undefined) {
            // An earlier press may have folded this one away.
            game?.close();
            game = await open(walk);
            button = game === undefined ? undefined : find(step);
          }
          if (game === undefined || button === undefined) continue;
          complaints = [];
          const before = traces(game);
          const earlierRefusal = game.runtime.getSnapshot().lastRejection?.sequence;
          const pressing = button.outerHTML.slice(0, 200);
          await press(button);
          const after = traces(game);
          const snapshot = game.runtime.getSnapshot();
          const refusal = snapshot.lastRejection;
          if (snapshot.fault !== undefined) {
            report(
              "crash",
              where,
              step.kind,
              `the game stopped: ${snapshot.fault.scope}`,
            );
          } else if (refusal !== undefined && refusal.sequence !== earlierRefusal) {
            report("refused", where, step.kind, refusal.message);
          } else if (same(before.game, after.game) && same(before.page, after.page)) {
            report("dead button", where, step.kind, `nothing happened: ${pressing}`);
          }
          for (const complaint of complaints) {
            report("console", where, complaint.slice(0, 160), `after ${step.kind}`);
          }
          const reached = screenName(topScreen());
          const reachedItself = `${reached} / ${screenTitle(topScreen())}`;
          const ways = ledTo ?? new Set<string>();
          if (reachedItself !== itself) ways.add(reached);
          destinations.set(step.kind, ways);
          if (
            walk.steps.length < LONGEST_WALK &&
            !seen.has(reachedItself) &&
            (reached === where || isNew(reached))
          ) {
            walks.push({ state: walk.state, steps: [...walk.steps, step] });
          }
          // Opening the game takes a while, so a press that only folded something
          // out, or moved the page, leaves it open for the next one.
          if (reached !== where || !same(before.game, after.game)) {
            game.close();
            game = undefined;
          }
        }
        game?.close();
      }

      await page.viewport(...PHONE);
      for (const walk of visited) {
        complaints = [];
        const game = await open(walk);
        if (game === undefined) continue;
        const where = `${screenName(topScreen())}, on a phone`;
        for (const complaint of complaints) {
          report("console", where, complaint.slice(0, 160), complaint);
        }
        look(where);
        game.close();
      }
      walked += 1;
      await writeReport();
    });
  }

  // Written after every moment, so that a browser that dies leaves its findings.
  const writeReport = async (): Promise<readonly string[]> => {
    const lines = [...mistakes].map(
      ([key, { text, moments }]) =>
        `${key}\n  ${text.slice(0, 300)}\n  in ${String(moments.size)} moments, first: ${[...moments][0] ?? ""}`,
    );
    await commands.writeFile(
      "../../artifacts/game-check/pages.txt",
      [
        `${String(walked)} of ${String(positions.length)} moments, ${String(screens.size)} kinds of screen, ${String(destinations.size)} kinds of button, ${String(lines.length)} mistakes, ${String(lostWays.size)} ways lost`,
        ...lines,
        `Not on phones:\n${[...notOnPhones].map((way) => `  ${way}`).join("\n")}`,
        `Lost ways:\n${[...lostWays].map((way) => `  ${way}`).join("\n")}`,
        `Looked at:\n${[...screens].map(([name, times]) => `  ${String(times)} times: ${name}`).join("\n")}`,
      ].join("\n\n"),
    );
    return lines;
  };

  it("found nothing wrong", async () => {
    expect(await writeReport()).toEqual([]);
  });
});
