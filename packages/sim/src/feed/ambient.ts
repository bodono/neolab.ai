/**
 * Ambient lab chatter: which line the lab feed shows this week, if any.
 *
 * The lines are authored in `lines/`, and `news-pools.ts` decides which of them
 * are true of the lab right now, so they read as reactions rather than as a
 * shuffled quote file. They live in the engine and not in content on purpose:
 * the rules are easier to hold beside the lines they choose from. To add a
 * line, add it to a pool in `lines/`; there is no content record to write.
 *
 * A joke is told once in a run. Changing the model or the rival in it does not
 * make it new, so a line counts as told under any name it could have had.
 */
import type { CompiledContent } from "@neolab/content-schema";

import type { SimulationTransaction } from "../engine/transaction.ts";
import type { EffectSource, GameState } from "../model/state.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import {
  isNearAgi,
  modelVoicePools,
  newsNames,
  newsPools,
  type NewsNames,
  type NewsPool,
  type NewsToken,
} from "./news-pools.ts";

interface AmbientLine {
  readonly summary: string;
  readonly source: EffectSource;
}

type Names = Readonly<Record<NewsToken, NewsNames>>;

/** A line leaves at most one kind of name open. */
function openName(template: string): NewsToken | undefined {
  return /\{(model|product|lab|office|paper|chip)\}/.exec(template)?.[1] as
    NewsToken | undefined;
}

function fill(template: string, token: NewsToken, name: string): string {
  return template.replaceAll(`{${token}}`, () => name);
}

function canBeTold(template: string, names: Names, told: ReadonlySet<string>): boolean {
  const token = openName(template);
  if (token === undefined) return !told.has(template);
  return (
    names[token].now.length > 0 &&
    !names[token].ever.some((name) => told.has(fill(template, token, name)))
  );
}

function pickLine(
  pools: readonly NewsPool[],
  names: Names,
  told: ReadonlySet<string>,
  random: RandomOracle,
  channel: string,
  tick: number,
): AmbientLine | undefined {
  const fresh = pools
    .map(({ weight, lines }) => ({
      weight,
      lines: lines.filter(({ template }) => canBeTold(template, names, told)),
    }))
    .filter(({ lines }) => lines.length > 0);
  const total = fresh.reduce((sum, { weight }) => sum + weight, 0);
  let draw = random.uniform(randomKey(channel, "subject", String(tick))) * total;
  const subject = fresh.find(({ weight }) => (draw -= weight) < 0) ?? fresh.at(-1);
  if (subject === undefined) return undefined;
  const line =
    subject.lines[
      random.integer(
        randomKey(channel, "line", String(tick)),
        0,
        subject.lines.length - 1,
      )
    ];
  if (line === undefined) return undefined;
  const token = openName(line.template);
  if (token === undefined) return { summary: line.template, source: line.source };
  const { now } = names[token];
  const name =
    now[random.integer(randomKey(channel, "name", String(tick)), 0, now.length - 1)];
  return name === undefined
    ? undefined
    : { summary: fill(line.template, token, name), source: line.source };
}

/**
 * The current model speaks on the weeks the general roll does not, with a
 * chance that grows with measured capability: an early net pipes up every month
 * or so, a frontier system comments most weeks, and a near-AGI model speaks
 * almost every eligible week.
 */
function modelSpeaks(
  state: Readonly<GameState>,
  random: RandomOracle,
  tick: number,
): boolean {
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (model === undefined) return false;
  const capability = model.measuredCapability?.frontierCapability ?? 0;
  const chance = isNearAgi(model) ? 0.9 : 0.25 + capability * 0.006;
  return random.uniform(randomKey("model-chatter", "spawn", String(tick))) < chance;
}

function selectLine(
  state: Readonly<GameState>,
  content: CompiledContent,
  random: RandomOracle,
  tick: number,
): AmbientLine | undefined {
  const isAmbientWeek = (tick + 1) % 3 === 0;
  if (
    isAmbientWeek
      ? random.uniform(randomKey("ambient", "spawn", String(tick))) >= 0.85
      : !modelSpeaks(state, random, tick)
  ) {
    return undefined;
  }
  const names = newsNames(state, content);
  const told = new Set(
    state.decisionLog
      .filter((entry) => entry.category === "ambient")
      .map((entry) => entry.summary),
  );
  const modelId = state.labs[state.run.playerLabId]?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  const voice =
    isAmbientWeek || model === undefined
      ? undefined
      : pickLine(
          modelVoicePools(state, model),
          names,
          told,
          random,
          "model-chatter",
          tick,
        );
  // A model with nothing new to say leaves the week to the rest of the lab.
  return (
    voice ?? pickLine(newsPools(state, content), names, told, random, "ambient", tick)
  );
}

export function advanceAmbientChatter(
  tx: SimulationTransaction,
  content: CompiledContent,
  random: RandomOracle,
): void {
  const state = tx.read();
  const tick = state.run.tick;
  if (
    tick < 2 ||
    state.run.status !== "active" ||
    state.run.autoPauseReasons.length > 0 ||
    state.endgame.stage !== "inactive"
  ) {
    return;
  }
  const selected = selectLine(state, content, random, tick);
  if (selected === undefined) return;
  tx.update((draft) => {
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: selected.summary,
      category: "ambient",
      source: selected.source,
    });
  });
}
