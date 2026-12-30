import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { GameState, GameView } from "@neolab/sim";

/**
 * Moments kept from checked games, for the page check to open. A page looks the
 * same in most weeks, so a game keeps a week only when it shows something that
 * the game had not shown before.
 */
export interface Position {
  readonly file: string;
  readonly game: string;
  readonly week: number;
  /** What a page would show here that other weeks don't. */
  readonly sights: readonly string[];
}

export const POSITIONS_INDEX = "index.json";

function sightsOf(view: Readonly<GameView>): readonly string[] {
  const sights = new Set<string>([`era:${view.meta.phase}`]);
  if (view.meta.status !== "active") sights.add(`ending:${view.meta.status}`);
  if (view.meta.labMaturity !== undefined) {
    sights.add(`chapter:${view.meta.labMaturity.stage}`);
  }
  if (view.endgame.active) sights.add(`crisis:${view.endgame.stageActions.kind}`);
  for (const { kind } of view.presentationQueue) sights.add(`window:${kind}`);
  for (const { source, severity } of view.eventQueue.items) {
    sights.add(`event:${source}/${severity}`);
  }
  for (const { lifecycle } of view.models.candidateCustody.artifacts) {
    sights.add(`custody:${lifecycle}`);
  }
  for (const { kind, status } of view.facilities.projects) {
    if (status !== "completed") sights.add(`work:${kind}/${status}`);
  }
  if (view.finance.insolvencyClock.active) sights.add("money:gone");
  if (view.pact !== undefined) sights.add("pact:running");
  if (view.secrets.items.length > 0) sights.add("secrets:kept");
  if (view.fundraising.offers.some(({ status }) => status === "available")) {
    sights.add("offer:waiting");
  }
  if (view.people.roster.some(({ rivalApproach }) => rivalApproach !== undefined)) {
    sights.add("star:approached");
  }
  if (view.models.cards.some(({ anomalies }) => anomalies.length > 0)) {
    sights.add("warning:open");
  }
  return [...sights].sort();
}

/** Collects the moments of one game that are worth opening. */
export class PositionKeeper {
  readonly #directory: string;
  readonly #game: string;
  readonly #seen = new Set<string>();
  readonly positions: Position[] = [];

  constructor(directory: string, game: string) {
    this.#directory = directory;
    this.#game = game;
    mkdirSync(directory, { recursive: true });
  }

  look(state: Readonly<GameState>, view: Readonly<GameView>): void {
    const sights = sightsOf(view);
    if (sights.every((sight) => this.#seen.has(sight))) return;
    for (const sight of sights) this.#seen.add(sight);
    const file = `${this.#game.replace(/\W+/g, "-")}-${String(state.run.tick)}-${String(this.positions.length)}.json`;
    writeFileSync(join(this.#directory, file), JSON.stringify(state));
    this.positions.push({ file, game: this.#game, week: state.run.tick, sights });
  }
}

/** The fewest moments that still show everything, each picked for what it adds. */
export function choosePositions(all: readonly Position[], most: number): Position[] {
  const missing = new Set(all.flatMap(({ sights }) => sights));
  const chosen: Position[] = [];
  while (missing.size > 0 && chosen.length < most) {
    let best: Position | undefined;
    let adds = 0;
    for (const position of all) {
      const count = position.sights.filter((sight) => missing.has(sight)).length;
      if (count > adds) [best, adds] = [position, count];
    }
    if (best === undefined) break;
    chosen.push(best);
    for (const sight of best.sights) missing.delete(sight);
  }
  return chosen;
}

/** Keeps the chosen moments of this run and clears away the others it wrote. */
export function writePositionsIndex(
  directory: string,
  written: readonly Position[],
  most: number,
): readonly Position[] {
  const chosen = choosePositions(written, most);
  const kept = new Set(chosen.map(({ file }) => file));
  const own = new Set(written.map(({ file }) => file));
  for (const file of readdirSync(directory)) {
    if (own.has(file) && !kept.has(file)) rmSync(join(directory, file));
  }
  writeFileSync(join(directory, POSITIONS_INDEX), `${JSON.stringify(chosen, null, 2)}\n`);
  return chosen;
}
