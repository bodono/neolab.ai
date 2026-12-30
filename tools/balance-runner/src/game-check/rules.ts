import type { CompiledContent } from "@neolab/content-schema";
import {
  validateCommand,
  type CommandPreview,
  type GameCommand,
  type GameState,
  type GameView,
} from "@neolab/sim";
import { brokenWords } from "@neolab/testkit/broken-words";

import { offeredActions } from "./offers.ts";
import { playerTexts } from "./words.ts";

/** One thing that must never happen, and the first week in which it did. */
export interface Finding {
  readonly rule: string;
  readonly detail: string;
  readonly week: number;
  readonly example: string;
}

/** Shorter lines are labels, and a label may come back as often as it likes. */
const STORY_LENGTH = 30;
/** Stories that open in the same words are one mistake, whoever is named later on. */
const STORY_OPENING = 48;

/**
 * Fields of the view that no page prints. Each is a machine's record that only
 * the program reads, so it may hold an internal name.
 */
const NEVER_PRINTED =
  /^\.(?:compute\.allocation\.(?:capability|safety)Programs\[\]\.label|world\.rivals\[\]\.latestCapabilitySignal\.summary|eventQueue\.items\[\]\.tokens\.[A-Z_]*ID)$/;

/** The prices in a preview that are taken at once, by the purse they come from. */
const PRICES = {
  cash: ["cashCostMillions", "upfrontCostMillions", "signingCash"],
  aura: ["auraCost"],
} as const;

/** Commands whose price is a forecast or is paid by somebody else, not a bill. */
const PRICED_COMMANDS: ReadonlySet<GameCommand["kind"]> = new Set<GameCommand["kind"]>([
  "buy-gpus",
  "start-facility-construction",
  "start-fundraising-campaign",
  "start-lobbying-project",
  "conduct-rival-diplomacy",
  "start-evaluation",
  "start-training-run",
  "start-productisation",
  "recruit-researcher",
  "resolve-candidate-incident",
  "commit-capability-proof",
  "commit-candidate-safety-response",
]);

function pricesShown(preview: CommandPreview): { cash?: number; aura?: number } {
  const shown: { cash?: number; aura?: number } = {};
  for (const quote of Object.values(preview) as unknown[]) {
    if (quote === null || typeof quote !== "object") continue;
    for (const [field, value] of Object.entries(quote)) {
      if (typeof value !== "number") continue;
      if ((PRICES.cash as readonly string[]).includes(field)) shown.cash = value;
      if ((PRICES.aura as readonly string[]).includes(field)) shown.aura = value;
    }
  }
  return shown;
}

function purse(state: Readonly<GameState>): { cash: number; aura: number } {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("The checked game has no player lab");
  return { cash: lab.finance.cash, aura: lab.aura.spendable };
}

function closeTo(left: number, right: number): boolean {
  return Math.abs(left - right) <= Math.max(0.001, Math.abs(right) * 1e-6);
}

/**
 * Watches one game from the first week to the last. It remembers what it has
 * been told, so it can also notice the second time.
 */
export class GameChecker {
  readonly #content: CompiledContent;
  readonly #findings = new Map<string, Finding>();
  readonly #told = new Map<string, { readonly source: string; readonly week: number }>();
  readonly #deadlines = new Map<
    string,
    { readonly weeks: number; readonly at: number }
  >();
  /** Texts already read. Most of a page says the same this week as last week. */
  readonly #read = new Set<string>();
  /** Work on models that nobody can use any more, and the week it was first seen. */
  readonly #workOnGoneModels = new Map<string, number>();
  #feedRead = 0;

  constructor(content: CompiledContent) {
    this.#content = content;
  }

  get findings(): readonly Finding[] {
    return [...this.#findings.values()];
  }

  report(rule: string, detail: string, week: number, example = detail): void {
    const key = `${rule}|${detail}`;
    if (!this.#findings.has(key))
      this.#findings.set(key, { rule, detail, week, example });
  }

  /** Everything that must hold on this week's pages. */
  look(state: Readonly<GameState>, view: Readonly<GameView>): void {
    this.#words(state, view);
    this.#toldTwice(state, view);
    this.#deadButtons(state, view);
    this.#modelsOutOfUse(state, view);
    this.#sums(state, view);
    this.#countdowns(state, view);
  }

  /** The price on the button is the price that is paid. */
  command(
    command: GameCommand,
    before: Readonly<GameState>,
    after: Readonly<GameState>,
  ): void {
    if (!PRICED_COMMANDS.has(command.kind)) return;
    const validation = validateCommand(before, this.#content, command);
    if (!validation.ok) return;
    const shown = pricesShown(validation.preview);
    const [had, has] = [purse(before), purse(after)];
    for (const kind of ["cash", "aura"] as const) {
      const price = shown[kind];
      if (price === undefined || closeTo(had[kind] - has[kind], price)) continue;
      this.report(
        "price",
        `${command.kind} takes a different amount of ${kind} than it shows`,
        before.run.tick,
        `shown ${String(price)}, taken ${String(had[kind] - has[kind])}`,
      );
    }
  }

  #message(key: string, tokens: Readonly<Record<string, string | number>>): string {
    let text = this.#content.copy?.messages[key] ?? key;
    for (const [token, value] of Object.entries(tokens)) {
      text = text.replaceAll(`{${token}}`, String(value));
    }
    return text;
  }

  #words(state: Readonly<GameState>, view: Readonly<GameView>): void {
    const check = (where: string, text: string): void => {
      if (this.#read.has(text)) return;
      this.#read.add(text);
      const wrong = brokenWords(text);
      if (wrong !== undefined) {
        this.report("words", `${where}: ${wrong}`, state.run.tick, text);
      }
    };
    for (const { path, text } of playerTexts(view)) {
      if (!NEVER_PRINTED.test(path)) check(path, text);
    }
    for (const event of view.eventQueue.items) {
      for (const key of [
        event.titleKey,
        event.bodyKey,
        event.educationKey,
        ...event.options.flatMap((option) => [option.labelKey, option.previewKey]),
      ]) {
        if (key !== undefined) check(key, this.#message(key, event.tokens));
      }
    }
  }

  /** A story told a second time in the same words. */
  #toldTwice(state: Readonly<GameState>, view: Readonly<GameView>): void {
    const tell = (source: string, kind: string, text: string): void => {
      if (text.length < STORY_LENGTH) return;
      const earlier = this.#told.get(text);
      if (earlier === undefined) {
        this.#told.set(text, { source, week: state.run.tick });
      } else if (earlier.source !== source) {
        this.report(
          "told twice",
          `${kind}: ${text.slice(0, STORY_OPENING)}…`,
          state.run.tick,
          `first told in week ${String(earlier.week)}: ${text}`,
        );
      }
    };
    for (const event of view.eventQueue.items) {
      tell(
        event.instanceId,
        event.definitionId,
        this.#message(event.bodyKey, event.tokens),
      );
    }
    for (const item of view.presentationQueue) {
      if (!("lines" in item)) continue;
      for (const { text } of item.lines) tell(item.key, item.kind, text);
    }
    for (const [index, entry] of state.decisionLog.entries()) {
      if (index < this.#feedRead) continue;
      if (entry.category === "ambient" || entry.category === "reaction") {
        tell(`feed:${String(index)}`, `lab feed (${entry.category})`, entry.summary);
      }
    }
    this.#feedRead = state.decisionLog.length;
  }

  /** A button that can be pressed does something; one that can't says why. */
  #deadButtons(state: Readonly<GameState>, view: Readonly<GameView>): void {
    if (state.run.status !== "active") return;
    for (const { name, offered, reasons, command } of offeredActions(state, view)) {
      if (!offered) {
        if (reasons.length === 0) {
          this.report(
            "no reason",
            `${name} is closed and doesn't say why`,
            state.run.tick,
          );
        }
        continue;
      }
      const validation = validateCommand(state, this.#content, command);
      if (
        !validation.ok &&
        // A new lab's pages open one by one, and nobody can press what isn't there yet.
        !validation.errors.every(({ code }) => code === "lab-feature-locked")
      ) {
        this.report(
          "dead button",
          `${name} is offered and then refused`,
          state.run.tick,
          validation.errors.map(({ message }) => message).join(" / "),
        );
      }
    }
  }

  /** A model that is locked away, destroyed or gone has no customers and no work. */
  #modelsOutOfUse(state: Readonly<GameState>, view: Readonly<GameView>): void {
    for (const { modelId, gone, lifecycle } of view.models.candidateCustody.artifacts) {
      const lockedAway = gone || lifecycle === "verified-isolated-archive";
      if (!lockedAway) continue;
      const say = (what: string): void => {
        this.report("model out of use", `${lifecycle}: ${what}`, state.run.tick, modelId);
      };
      if (view.models.commercialModelId === modelId) say("still on sale");
      if (view.models.currentModelId === modelId) say("still the lab's current model");
      for (const project of view.facilities.projects) {
        if (project.subjectModelId !== modelId) continue;
        if (project.status !== "active" && project.status !== "queued") continue;
        // Work on a model that has just been shut down is called off a week later.
        const since = this.#workOnGoneModels.get(project.projectId) ?? state.run.tick;
        this.#workOnGoneModels.set(project.projectId, since);
        if (since < state.run.tick) say(`${project.kind} is ${project.status}`);
      }
    }
  }

  /** Two places that show the same number show the same number. */
  #sums(state: Readonly<GameState>, view: Readonly<GameView>): void {
    const { finance, topBar } = view;
    const same = (what: string, left: number, right: number): void => {
      if (closeTo(left, right)) return;
      this.report(
        "sums",
        what,
        state.run.tick,
        `${String(left)} against ${String(right)}`,
      );
    };
    const total = (wanted: (amount: number) => boolean): number =>
      finance.linesPerCycle.reduce(
        (sum, { amountMillions }) =>
          wanted(amountMillions) ? sum + Math.abs(amountMillions) : sum,
        0,
      );
    same(
      "income minus costs is the net",
      finance.incomeMillionsPerCycle - finance.outgoingsMillionsPerCycle,
      finance.netMillionsPerCycle,
    );
    same(
      "income lines",
      total((n) => n > 0),
      finance.incomeMillionsPerCycle,
    );
    same(
      "cost lines",
      total((n) => n < 0),
      finance.outgoingsMillionsPerCycle,
    );
    same("cash in the top bar", topBar.finance.balanceMillions, finance.balanceMillions);
    same("cash on the books", purse(state).cash, finance.balanceMillions);
    same("Aura in the top bar", topBar.aura.spendable, purse(state).aura);
    for (const lanes of [
      view.compute.allocation.capabilityPrograms,
      view.compute.allocation.safetyPrograms,
    ]) {
      same(
        "shares of one budget",
        lanes.reduce((sum, { basisPoints }) => sum + basisPoints, 0),
        10_000,
      );
    }
  }

  /** "Three weeks left" is followed by "two weeks left". */
  #countdowns(state: Readonly<GameState>, view: Readonly<GameView>): void {
    const week = state.run.tick;
    const count = (name: string, id: string, weeks: number | undefined): void => {
      if (weeks === undefined) return;
      const key = `${name}|${id}`;
      const last = this.#deadlines.get(key);
      this.#deadlines.set(key, { weeks, at: week });
      if (last === undefined || last.at === week || last.at !== week - 1) return;
      if (weeks !== last.weeks - 1) {
        this.report(
          "countdown",
          `${name} doesn't count down week by week`,
          week,
          `${String(last.weeks)} weeks left, and ${String(weeks)} a week later`,
        );
      }
    };
    for (const event of view.eventQueue.items) {
      count("time to answer an event", event.instanceId, event.expiresInWeeks);
    }
    for (const offer of view.fundraising.offers) {
      if (offer.status === "available") {
        count("a funding offer", offer.offerId, offer.expiresInWeeks);
      }
    }
    for (const { researcherId, rivalApproach } of view.people.roster) {
      if (rivalApproach === undefined) continue;
      count(
        "a rival's approach",
        `${researcherId}/${rivalApproach.rivalLabName}`,
        rivalApproach.resolvesInWeeks,
      );
    }
    count("the pact", view.pact?.signatories.join() ?? "", view.pact?.weeksLeft);
  }
}
