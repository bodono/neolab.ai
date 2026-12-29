import {
  eventOutcomeTextKey,
  type CompiledContent,
  type EventCheckDefinition,
  type EventEffectDefinition,
} from "@neolab/content-schema";

import type { EventInstanceState, GameState } from "../model/state.ts";
import { eventOptionWording } from "./event-wording.ts";
import { formatEventMessage } from "./message-format.ts";

/** How one uncertain part of an answer went. */
export interface EventGambleResult {
  /** The copy that tells the player what happened. */
  readonly textKey: string;
  /** What it changed, in the numbers the player can see. */
  readonly effects: readonly EventEffectDefinition[];
  /** False while some of what follows is still to come: then nothing is given away. */
  readonly settled: boolean;
  /** It stayed hidden, so somebody at the lab could still tell. */
  readonly keptSecret?: true;
}

/** A check with one possible result rolled nothing, so there's nothing to tell. */
export function isGamble(check: Readonly<EventCheckDefinition>): boolean {
  return check.outcomes.length > 1;
}

/** A check whose consequences can come later keeps them to itself, whichever way it went. */
export function gambleSettles(check: Readonly<EventCheckDefinition>): boolean {
  return !check.outcomes.some((outcome) =>
    outcome.effects.some((effect) => effect.kind === "schedule-effects"),
  );
}

/** What the record adds to an answered event: how its gamble went, in a line. */
export function gambleRecord(
  state: Readonly<GameState>,
  content: CompiledContent,
  instance: Readonly<EventInstanceState>,
): string | undefined {
  const definition = content.events.definitions[instance.definitionId];
  const option = definition?.options.find(
    ({ id }) => id === instance.resolution?.optionId,
  );
  if (definition === undefined || option === undefined) return undefined;
  const { labelKey } = eventOptionWording(state, definition, instance, option);
  const lines = (instance.resolution?.outcomes ?? []).flatMap((commitment) => {
    const check = option.checks.find((candidate) => candidate.id === commitment.checkId);
    if (check === undefined || !isGamble(check)) return [];
    const message =
      content.copy.messages[eventOutcomeTextKey(labelKey, commitment.outcomeId)];
    return message === undefined
      ? []
      : [formatEventMessage(message, instance.tokens, content.copy.locale)];
  });
  return lines.length === 0 ? undefined : lines.join(" ");
}
