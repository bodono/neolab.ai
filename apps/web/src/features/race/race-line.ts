import type { GameView } from "@neolab/sim/public";

/** The race in one line, for the pop-ups that cover the race bar. */
export function raceLine(race: GameView["race"]): string | undefined {
  if (race === undefined) return undefined;
  return race.news === undefined ? race.headline : `${race.headline} ${race.news}`;
}
