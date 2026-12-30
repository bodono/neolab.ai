import type {
  CompiledContent,
  EventDefinition,
  EventEffectDefinition,
  EventOptionDefinition,
} from "@neolab/content-schema";

import type { GameState, LabState } from "../model/state.ts";
import {
  modifierTargetDisplayLabel,
  modifierTone,
} from "../presentation/modifier-copy.ts";
import { evaluationQualityRecordEffect } from "../safety/effective-safety.ts";
import { effectAsItLands, touchesOnlyFinishedResearch } from "./finished-research.ts";
import { FULL_SCORE, type RatingEffect } from "./full-scores.ts";
import { hasJustLeftInvestors, REVENUE_TARGET } from "./investor-mood.ts";

const NOW_ON_GPUS =
  "That research is finished, so this changes what your GPUs get done instead.";

const NOW_ON_SALES =
  "You haven't needed investors for two years, so this reaches your customers instead.";

/** Ratings the player would rather see fall. */
const UNWELCOME_RATINGS: ReadonlySet<RatingEffect["rating"]> = new Set([
  "governmentAttention",
  "strategicDependence",
  "captureConcern",
]);

const RATING_LABELS: Partial<Record<RatingEffect["rating"], string>> = {
  safetyCulture: "Safety culture",
  alignmentScience: "Practical control",
  evalQuality: "Evaluation quality",
  practicalControlStrength: "Practical control",
  securityPosture: "Security posture",
  boardPatience: "Board patience",
  governmentTrust: "Government trust",
};

function ratingIsFull(
  state: Readonly<GameState>,
  lab: Readonly<LabState>,
  effect: RatingEffect,
): boolean {
  switch (effect.rating) {
    case "evalQuality":
      return evaluationQualityRecordEffect(state, effect.amount) <= 0;
    case "boardPatience":
      return lab.organisation.boardPatience >= FULL_SCORE;
    default:
      // The other scores pay in Aura once they are full, so a gain in them is never
      // spent. Internal candour is hidden, so the game never says that it is full.
      return false;
  }
}

type Gain = { readonly spent: false } | { readonly spent: true; readonly label: string };

/** What an effect gives the player: nothing (undefined), a live gain or a spent one. */
function gainOf(
  state: Readonly<GameState>,
  content: CompiledContent,
  effect: EventEffectDefinition,
): Gain | undefined {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return undefined;
  switch (effect.kind) {
    case "add-rating": {
      const welcome = effect.amount > 0 !== UNWELCOME_RATINGS.has(effect.rating);
      if (effect.amount === 0 || !welcome) return undefined;
      const label = RATING_LABELS[effect.rating];
      return label !== undefined && ratingIsFull(state, lab, effect)
        ? { spent: true, label }
        : { spent: false };
    }
    case "add-modifier": {
      if (modifierTone(effect.target, effect.operation, effect.value) === "hurts") {
        return undefined;
      }
      return touchesOnlyFinishedResearch(lab, content, effect)
        ? { spent: true, label: modifierTargetDisplayLabel(effect.target) }
        : { spent: false };
    }
    case "add-resource":
    case "add-researcher-rating":
    case "add-coalition-rating":
      return effect.amount > 0 ? { spent: false } : undefined;
    default:
      // A flag or a later consequence carries a story on, so it always counts.
      return { spent: false };
  }
}

function gainsOf(
  state: Readonly<GameState>,
  content: CompiledContent,
  option: EventOptionDefinition,
): readonly Gain[] {
  return option.immediateEffects
    .map((effect) => gainOf(state, content, effectAsItLands(state, content, effect)))
    .filter((gain) => gain !== undefined);
}

/** A price in research that has nothing left to find. */
function costsNothing(
  state: Readonly<GameState>,
  content: CompiledContent,
  effect: EventEffectDefinition,
): effect is Extract<EventEffectDefinition, { readonly kind: "add-modifier" }> {
  const lab = state.labs[state.run.playerLabId];
  return (
    lab !== undefined &&
    effect.kind === "add-modifier" &&
    modifierTone(effect.target, effect.operation, effect.value) === "hurts" &&
    touchesOnlyFinishedResearch(lab, content, effect)
  );
}

const auraIn = (effect: EventEffectDefinition): number =>
  effect.kind === "add-resource" && effect.resource === "aura-spendable"
    ? effect.amount
    : 0;

/** All it gives is Aura for scores that are full, and no more of it than it costs. */
function onlyBuysItsAuraBack(
  state: Readonly<GameState>,
  content: CompiledContent,
  option: EventOptionDefinition,
): boolean {
  const becameAura = (effect: EventEffectDefinition): boolean =>
    effect.kind === "add-rating" &&
    effectAsItLands(state, content, effect).kind === "add-resource";
  const others = option.immediateEffects.filter((effect) => !becameAura(effect));
  if (others.length === option.immediateEffects.length) return false;
  const otherGains = gainsOf(state, content, { ...option, immediateEffects: others });
  if (otherGains.some((gain) => !gain.spent)) return false;
  const net = [...option.knownCosts, ...option.immediateEffects]
    .map((effect) => auraIn(effectAsItLands(state, content, effect)))
    .reduce((sum, aura) => sum + aura, 0);
  return net <= 0;
}

/**
 * Whether a choice in this event has stopped being one: all that an option gives is
 * already at its limit. Such events are not drawn at random any more.
 */
export function eventHasSpentOption(
  state: Readonly<GameState>,
  content: CompiledContent,
  definition: EventDefinition,
): boolean {
  return definition.options.some((option) => {
    if (option.checks.length > 0) return false;
    const gains = gainsOf(state, content, option);
    if (gains.length === 0) return false;
    return (
      gains.every((gain) => gain.spent) || onlyBuysItsAuraBack(state, content, option)
    );
  });
}

// The lab's test record is only one part of evaluation quality, which is why the figure
// on screen can be far from 100 while the record has no room left.
const fullNote = (label: string): string =>
  label === RATING_LABELS.evalQuality
    ? "The lab's test record is full for now, so this gain adds nothing."
    : `${label} is already as high as it goes, so this gain adds nothing.`;

/** The rating as the player sees it, for those that a gain moves point by point. */
function shownLevel(
  lab: Readonly<LabState>,
  name: RatingEffect["rating"],
): number | undefined {
  switch (name) {
    case "safetyCulture":
      return Math.round(lab.safety.safetyCulture);
    case "boardPatience":
      return Math.round(lab.organisation.boardPatience);
    case "governmentTrust":
      return Math.round(lab.politics.governmentTrust);
    default:
      return undefined;
  }
}

/** A rating that reads 100, or that has room for only part of the gain. */
function roomNotes(
  lab: Readonly<LabState> | undefined,
  effect: EventEffectDefinition,
): readonly string[] {
  if (lab === undefined || effect.kind !== "add-rating") return [];
  const label = RATING_LABELS[effect.rating];
  const level = shownLevel(lab, effect.rating);
  if (label === undefined || level === undefined) return [];
  const room = FULL_SCORE - level;
  if (room <= 0) return [fullNote(label)];
  return effect.amount <= room
    ? []
    : [
        `${label} stops at ${String(FULL_SCORE)}, so only +${String(room)} of this counts.`,
      ];
}

/** Tells the player which of an option's gains would change nothing, or not all they say. */
export function spentGainNotes(
  state: Readonly<GameState>,
  content: CompiledContent,
  option: EventOptionDefinition,
): readonly string[] {
  const lab = state.labs[state.run.playerLabId];
  const fullScores = new Set<string>();
  const notes = option.immediateEffects.flatMap((authored) => {
    const effect = effectAsItLands(state, content, authored);
    if (authored.kind === "add-rating" && effect.kind === "add-resource") {
      const label = RATING_LABELS[authored.rating];
      if (label !== undefined) fullScores.add(label);
      return [];
    }
    if (effect !== authored && effect.kind === "add-modifier") {
      if (effect.target !== REVENUE_TARGET) return [NOW_ON_GPUS];
      return hasJustLeftInvestors(state) ? [NOW_ON_SALES] : [];
    }
    if (costsNothing(state, content, effect)) {
      return [
        `${modifierTargetDisplayLabel(effect.target)} has nothing left to find, so this costs nothing.`,
      ];
    }
    const gain = gainOf(state, content, effect);
    if (gain === undefined) return [];
    return gain.spent ? [fullNote(gain.label)] : roomNotes(lab, effect);
  });
  return [...new Set([...notes, ...auraInsteadNote([...fullScores])])];
}

function auraInsteadNote(scores: readonly string[]): readonly string[] {
  const [first, ...others] = scores;
  if (first === undefined) return [];
  const last = others.at(-1);
  const names =
    last === undefined
      ? first
      : `${[first, ...others.slice(0, -1).map(lowerFirst)].join(", ")} and ${lowerFirst(last)}`;
  return [
    `${names} ${last === undefined ? "is" : "are"} already at ${String(FULL_SCORE)}, so this earns Aura instead.`,
  ];
}

function lowerFirst(text: string): string {
  return `${text.slice(0, 1).toLowerCase()}${text.slice(1)}`;
}
