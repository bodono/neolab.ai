import type { EventDefinition } from "@neolab/content-schema";

import type { EventInstanceState, GameState } from "../model/state.ts";

export interface EventWording {
  readonly titleKey: string;
  readonly bodyKey: string;
  readonly educationKey?: string;
}

/**
 * What a letter says. One that comes back has its own words for the second time, the
 * third and so on, and starts again at the second once it runs out. The real-world note
 * is read once: it is dropped when the letter returns.
 */
export function eventWording(
  state: Readonly<GameState>,
  definition: Readonly<EventDefinition>,
  instance: Readonly<Pick<EventInstanceState, "definitionId" | "createdAt">>,
): EventWording {
  const retellings = definition.retellings ?? [];
  const earlier =
    retellings.length === 0
      ? 0
      : Object.values(state.eventInstances).filter(
          (other) =>
            other.definitionId === instance.definitionId &&
            other.createdAt < instance.createdAt,
        ).length;
  const again = earlier === 0 ? undefined : retellings[(earlier - 1) % retellings.length];
  if (again !== undefined) return again;
  return {
    titleKey: definition.titleKey,
    bodyKey: definition.bodyKey,
    ...(definition.educationKey === undefined
      ? {}
      : { educationKey: definition.educationKey }),
  };
}
