import type { CompiledContent } from "@neolab/content-schema";

import type { SimulationTransaction } from "../engine/transaction.ts";
import type { ResearcherId } from "../model/ids.ts";
import type { GameState, ResearcherState } from "../model/state.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import { leftAt, poachedTo } from "./leaving.ts";
import { rivalLabDisplayName } from "./people.ts";

export const HOMECOMING_EVENT_ID = "base:event.people.coming-home";
export const HOMECOMING_WELCOME_OPTION_ID = "welcome-home";
/** A star hired away starts to miss the place after this long. */
export const HOMECOMING_AFTER_WEEKS = 52;
export const HOMECOMING_WEEKLY_CHANCE = 0.05;
/** Only some ever do: the rest are happy where they are. */
export const HOMESICK_SHARE = 0.5;
/** Between two such letters. Each star writes one at most. */
export const HOMECOMING_GAP_WEEKS = 52;

const ASKED_AT_FLAG = "askedToComeHomeAt";

function askedAt(researcher: Readonly<ResearcherState>): number | undefined {
  const at = researcher.flags[ASKED_AT_FLAG];
  return typeof at === "number" ? at : undefined;
}

/** Each week, a star who was hired away may ask whether their old desk is free. */
export function advanceHomecomings(
  tx: SimulationTransaction,
  random: RandomOracle,
): void {
  const state = tx.read();
  const now = state.run.tick;
  if (state.endgame.stage !== "inactive") return;
  const researchers = Object.values(state.researchers);
  if (
    researchers.some(
      (researcher) => now - (askedAt(researcher) ?? -Infinity) < HOMECOMING_GAP_WEEKS,
    )
  ) {
    return;
  }
  const homesick = researchers
    .filter((researcher) => {
      const labId = poachedTo(researcher);
      return (
        labId !== undefined &&
        state.world.rivals[labId] !== undefined &&
        askedAt(researcher) === undefined &&
        now - (leftAt(researcher) ?? now) >= HOMECOMING_AFTER_WEEKS &&
        random.uniform(randomKey("researcher-homesick", researcher.id)) < HOMESICK_SHARE
      );
    })
    .sort((left, right) => (left.id < right.id ? -1 : 1))
    .find(
      ({ id }) =>
        random.uniform(randomKey("researcher-homecoming", id, String(now))) <
        HOMECOMING_WEEKLY_CHANCE,
    );
  if (homesick === undefined) return;
  tx.update((draft) => {
    const researcher = draft.researchers[homesick.id];
    if (researcher !== undefined) researcher.flags[ASKED_AT_FLAG] = now;
  });
}

/** The letter to show: the star who has asked and is still away. */
export function homecomingOccurrences(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly { readonly triggerKey: string; readonly tokens: Record<string, string> }[] {
  return Object.values(state.researchers)
    .flatMap((researcher) => {
      const at = askedAt(researcher);
      const labId = poachedTo(researcher);
      if (at === undefined || labId === undefined) return [];
      return [
        {
          triggerKey: `researcher-homecoming:${researcher.id}:${String(at)}`,
          tokens: {
            RESEARCHER:
              content.researchers.definitions[researcher.definitionId]?.displayName ??
              researcher.id,
            RESEARCHER_ID: researcher.id as string,
            RIVAL_LAB: rivalLabDisplayName(state, content, labId),
          },
        },
      ];
    })
    .sort((left, right) => (left.triggerKey < right.triggerKey ? -1 : 1));
}

export function homecomingResearcherId(
  tokens: Readonly<Record<string, unknown>>,
): ResearcherId {
  const id = tokens["RESEARCHER_ID"];
  if (typeof id !== "string") throw new Error("A homecoming names no researcher");
  return id as ResearcherId;
}
