import type { CompiledContent } from "@neolab/content-schema";

import type { GameState } from "../model/state.ts";
import { noteSourceId } from "../politics/notes.ts";
import {
  expectedInsideChance,
  labSecrets,
  quoteOwnUp,
  speakingUpRule,
  weeklySpeakUpChance,
} from "../politics/whistleblowers.ts";
import { compareCodePoints } from "../random/oracle.ts";

const WEEKS_PER_YEAR = 52;
const PACT_NOTE_SOURCE = noteSourceId("pact");
/** A chance is shown in steps of this many points: it is a feeling, not a reading. */
const CHANCE_STEP = 5;

export interface PactView {
  readonly weeksLeft: number;
  readonly weeksTotal: number;
  readonly slowdownPercent: number;
  readonly player: "keeping" | "pretending";
  /** Labs that signed. Whether each of them really slowed down is not shown. */
  readonly signatories: readonly string[];
}

/** How long the end of a pact is news. */
const NEWS_WEEKS = 8;

/** How the pact ended, and who had kept it, for a lab that did not end it itself. */
export interface PactNewsView {
  readonly key: string;
  readonly text: string;
}

export interface LabSecretView {
  readonly id: string;
  /** Follows the word "that". */
  readonly text: string;
  readonly weeksKept: number;
  readonly livePact: boolean;
  readonly auraCost: number;
  readonly trustChange: number;
  readonly blocker?: string;
}

export interface SecretsView {
  readonly items: readonly LabSecretView[];
  /** Chance that somebody speaks up within a year, if nothing changes. */
  readonly yearlyChancePercent: number;
  /** Who would hear it first, guessed from safety culture. The truth is hidden. */
  readonly route: "inside" | "either" | "outside";
  readonly rule: "protected" | "silenced" | "none";
  readonly heard: number;
}

export function projectPact(
  state: Readonly<GameState>,
  content: CompiledContent,
): PactView | undefined {
  const active = state.world.pacingPact?.active;
  if (active === undefined) return undefined;
  return {
    weeksLeft: Math.max(0, active.endsAt - state.run.tick),
    weeksTotal: active.endsAt - active.startedAt,
    slowdownPercent: Math.round((1 - active.rivalPace) * 100),
    player: active.player,
    signatories: active.rivals
      .map(({ labId }) => {
        const definitionId = state.world.rivals[labId]?.labDefinitionId;
        return definitionId === undefined
          ? "A rival lab"
          : (content.labs[definitionId]?.displayName ?? "A rival lab");
      })
      .sort(compareCodePoints),
  };
}

/** The end of a pact as the lab feed told it, while it is still news. */
export function projectPactNews(state: Readonly<GameState>): PactNewsView | undefined {
  const last = state.world.pacingPact?.last;
  if (
    last === undefined ||
    last.how === "player-left" ||
    state.run.tick - last.endedAt > NEWS_WEEKS
  ) {
    return undefined;
  }
  const note = state.decisionLog.findLast(
    ({ source, tick }) => tick === last.endedAt && source?.id === PACT_NOTE_SOURCE,
  );
  return note === undefined
    ? undefined
    : { key: `pact:${String(last.endedAt)}`, text: note.summary };
}

export function projectSecrets(state: Readonly<GameState>): SecretsView {
  const secrets = labSecrets(state);
  const inside = expectedInsideChance(state);
  const yearly = 1 - (1 - weeklySpeakUpChance(state, secrets)) ** WEEKS_PER_YEAR;
  return {
    items: secrets.map((secret) => ({
      id: secret.id,
      text: secret.text,
      weeksKept: state.run.tick - secret.since,
      livePact: secret.livePact,
      ...quoteOwnUp(state, secret.id),
    })),
    yearlyChancePercent:
      secrets.length === 0
        ? 0
        : Math.max(CHANCE_STEP, Math.round((yearly * 100) / CHANCE_STEP) * CHANCE_STEP),
    route: inside >= 0.65 ? "inside" : inside >= 0.4 ? "either" : "outside",
    rule: speakingUpRule(state),
    heard: state.labs[state.run.playerLabId]?.organisation.whistleblowing?.heard ?? 0,
  };
}
