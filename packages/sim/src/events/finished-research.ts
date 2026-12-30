import type { CompiledContent, EventEffectDefinition } from "@neolab/content-schema";

import { THROUGHPUT_TARGET } from "../compute/flops.ts";
import type { GameState, LabState } from "../model/state.ts";
import { asAuraWhenFull } from "./full-scores.ts";
import {
  asCustomersFeelIt,
  INVESTOR_OFFER_TARGET,
  livesOnItsSales,
} from "./investor-mood.ts";

export const FINISHED_RESEARCH_LEVEL = 100;

/** How much of a change to research turns into one to what the GPUs get done. */
const SHARE_OF_ALL_RESEARCH = 0.5;
const SHARE_OF_ONE_PROGRAMME = 0.2;

/** The research levels that an output bonus feeds; undefined for any other target. */
export function levelsFedBy(
  lab: Readonly<LabState>,
  content: CompiledContent,
  target: string,
): readonly number[] | undefined {
  const capability = Object.values(lab.research.domains).map((entry) => entry.level);
  const safety = Object.values(lab.research.safetyPrograms).map((entry) => entry.level);
  switch (target) {
    case "lab.research.all.output":
      return [...capability, ...safety];
    case "lab.research.capability.output":
      return capability;
    case "lab.research.safety.output":
      return safety;
    default: {
      const programmeId =
        /^lab\.research\.program\.(.+)\.output$/.exec(target)?.[1] ??
        Object.values(content.research.safetyPrograms).find(
          (programme) => programme.outputModifierTarget === target,
        )?.id;
      const level =
        programmeId === undefined
          ? undefined
          : (
              lab.research.domains[programmeId] ??
              lab.research.safetyPrograms[programmeId]
            )?.level;
      return level === undefined ? undefined : [level];
    }
  }
}

const finished = (level: number): boolean => level >= FINISHED_RESEARCH_LEVEL;

/** Whether every capability programme has nothing left to find. */
export function capabilityResearchIsFinished(lab: Readonly<LabState>): boolean {
  return Object.values(lab.research.domains).every(({ level }) => finished(level));
}

/** What a multiplier on research becomes once it lands on GPU throughput instead. */
export function asGpuThroughput(value: number, share = SHARE_OF_ALL_RESEARCH): number {
  const change = (value - 1) * share;
  const wholePercent =
    Math.sign(change) * Math.max(1, Math.round(Math.abs(change) * 100));
  return (100 + wholePercent) / 100;
}

/** Whether an effect only touches research that has nothing left to find. */
export function touchesOnlyFinishedResearch(
  lab: Readonly<LabState>,
  content: CompiledContent,
  effect: EventEffectDefinition,
): boolean {
  return (
    effect.kind === "add-modifier" &&
    levelsFedBy(lab, content, effect.target)?.every(finished) === true
  );
}

/**
 * An event's effect as it lands on the lab of today. Once every capability programme is
 * finished, faster or slower research would change nothing. The GPUs that did it now
 * train and serve, so the effect lands on those instead, and still costs or pays. In the
 * same way, what investors think reaches the customers of a lab that lives on its sales,
 * and a gain in a score that is full already becomes Aura.
 */
export function effectAsItLands(
  state: Readonly<GameState>,
  content: CompiledContent,
  effect: EventEffectDefinition,
): EventEffectDefinition {
  if (effect.kind === "schedule-effects") {
    return {
      ...effect,
      effects: effect.effects.map((later) => effectAsItLands(state, content, later)),
    };
  }
  if (effect.kind === "add-rating") return asAuraWhenFull(state, effect);
  const lab = state.labs[state.run.playerLabId];
  if (
    effect.kind === "add-modifier" &&
    effect.operation === "multiply" &&
    effect.target === INVESTOR_OFFER_TARGET
  ) {
    return livesOnItsSales(state) ? asCustomersFeelIt(effect) : effect;
  }
  if (
    lab === undefined ||
    effect.kind !== "add-modifier" ||
    effect.operation !== "multiply" ||
    !capabilityResearchIsFinished(lab) ||
    !touchesOnlyFinishedResearch(lab, content, effect)
  ) {
    return effect;
  }
  const share =
    effect.target === "lab.research.all.output" ||
    effect.target === "lab.research.capability.output"
      ? SHARE_OF_ALL_RESEARCH
      : SHARE_OF_ONE_PROGRAMME;
  return {
    ...effect,
    target: THROUGHPUT_TARGET,
    value: asGpuThroughput(effect.value, share),
  };
}
