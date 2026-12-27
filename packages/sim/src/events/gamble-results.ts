import {
  eventOutcomeTextKey,
  type CompiledContent,
  type EventCheckDefinition,
  type EventEffectDefinition,
  type EventOptionDefinition,
} from "@neolab/content-schema";

import type { EventInstanceState } from "../model/state.ts";
import { formatEventMessage } from "./message-format.ts";

/** How one uncertain part of an answer went. */
export interface EventGambleResult {
  /** The copy that tells the player what happened. */
  readonly textKey: string;
  /** What it changed, in the numbers the player can see. */
  readonly effects: readonly EventEffectDefinition[];
  /** False while some of what follows is still to come: then nothing is given away. */
  readonly settled: boolean;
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

function chosenOption(
  content: CompiledContent,
  instance: Readonly<EventInstanceState>,
): EventOptionDefinition | undefined {
  return content.events.definitions[instance.definitionId]?.options.find(
    (option) => option.id === instance.resolution?.optionId,
  );
}

/** What the record adds to an answered event: how its gamble went, in a line. */
export function gambleRecord(
  content: CompiledContent,
  instance: Readonly<EventInstanceState>,
): string | undefined {
  const option = chosenOption(content, instance);
  const lines = (instance.resolution?.outcomes ?? []).flatMap((commitment) => {
    const check = option?.checks.find((candidate) => candidate.id === commitment.checkId);
    if (option === undefined || check === undefined || !isGamble(check)) return [];
    const message =
      content.copy.messages[eventOutcomeTextKey(option.labelKey, commitment.outcomeId)];
    return message === undefined
      ? []
      : [formatEventMessage(message, instance.tokens, content.copy.locale)];
  });
  return lines.length === 0 ? undefined : lines.join(" ");
}
