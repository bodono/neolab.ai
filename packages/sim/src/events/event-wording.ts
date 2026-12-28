import {
  eventRetellingKeys,
  type EventDefinition,
  type EventOptionDefinition,
} from "@neolab/content-schema";

import type { EventInstanceState, GameState } from "../model/state.ts";

type Visit = Readonly<Pick<EventInstanceState, "id" | "definitionId" | "createdAt">>;

export interface EventWording {
  readonly titleKey: string;
  readonly bodyKey: string;
  readonly educationKey?: string;
}

/** The copy prefix of a visit that isn't the first. */
function retelling(
  state: Readonly<GameState>,
  definition: Readonly<EventDefinition>,
  visit: Visit,
): string | undefined {
  const words = definition.retellings?.words ?? [];
  if (words.length === 0) return undefined;
  const earlier = Object.values(state.eventInstances).filter(
    (other) =>
      other.definitionId === visit.definitionId &&
      // Two in one week are two visits: the IDs say which opened first.
      (other.createdAt < visit.createdAt ||
        (other.createdAt === visit.createdAt && other.id < visit.id)),
  ).length;
  return earlier === 0 ? undefined : words[(earlier - 1) % words.length];
}

/**
 * What a letter says. One that comes back has its own words every time. The real-world
 * note is read once: it is dropped when the letter returns.
 */
export function eventWording(
  state: Readonly<GameState>,
  definition: Readonly<EventDefinition>,
  visit: Visit,
): EventWording {
  const again = retelling(state, definition, visit);
  if (again !== undefined) {
    const { titleKey, bodyKey } = eventRetellingKeys(again);
    return { titleKey, bodyKey };
  }
  return {
    titleKey: definition.titleKey,
    bodyKey: definition.bodyKey,
    ...(definition.educationKey === undefined
      ? {}
      : { educationKey: definition.educationKey }),
  };
}

/** What one of its answers says. The rules of the answer are the same on every visit. */
export function eventOptionWording(
  state: Readonly<GameState>,
  definition: Readonly<EventDefinition>,
  visit: Visit,
  option: Readonly<Pick<EventOptionDefinition, "id" | "labelKey" | "previewKey">>,
): { readonly labelKey: string; readonly previewKey: string } {
  const again = retelling(state, definition, visit);
  return again === undefined
    ? { labelKey: option.labelKey, previewKey: option.previewKey }
    : eventRetellingKeys(again).option(option.id);
}

/** Whether everything this event has to say has been said, and nothing waits for it. */
export function eventHasRunOutOfWords(
  state: Readonly<GameState>,
  definition: Readonly<EventDefinition>,
): boolean {
  const { retellings } = definition;
  if (retellings?.afterwards !== "stop") return false;
  const visits = Object.values(state.eventInstances).filter(
    ({ definitionId }) => definitionId === definition.id,
  ).length;
  return visits > retellings.words.length;
}
