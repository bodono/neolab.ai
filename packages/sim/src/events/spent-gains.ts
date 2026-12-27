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
import {
  alignmentScienceControlEffect,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
  evaluationQualityRecordEffect,
} from "../safety/effective-safety.ts";

type RatingEffect = Extract<EventEffectDefinition, { readonly kind: "add-rating" }>;

const FULL = 100;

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

/** The research levels that an output bonus feeds; undefined for any other target. */
function levelsFedBy(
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

function ratingIsFull(
  state: Readonly<GameState>,
  lab: Readonly<LabState>,
  effect: RatingEffect,
): boolean {
  switch (effect.rating) {
    case "evalQuality":
      return evaluationQualityRecordEffect(state, effect.amount) <= 0;
    case "alignmentScience":
      return (
        alignmentScienceControlEffect(lab, effect.amount) <= 0 ||
        effectivePracticalControlStrength(state, lab.id) >= FULL
      );
    case "practicalControlStrength":
      return effectivePracticalControlStrength(state, lab.id) >= FULL;
    case "securityPosture":
      return effectiveSecurityPosture(state, lab.id) >= FULL;
    case "safetyCulture":
      return lab.safety.safetyCulture >= FULL;
    case "boardPatience":
      return lab.organisation.boardPatience >= FULL;
    case "governmentTrust":
      return lab.politics.governmentTrust >= FULL;
    default:
      // Internal candour is hidden, so the game never says that it is full.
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
      const levels = levelsFedBy(lab, content, effect.target);
      return levels !== undefined && levels.every((level) => level >= FULL)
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
    .map((effect) => gainOf(state, content, effect))
    .filter((gain) => gain !== undefined);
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
    return gains.length > 0 && gains.every((gain) => gain.spent);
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
  const room = FULL - level;
  if (room <= 0) return [fullNote(label)];
  return effect.amount <= room
    ? []
    : [`${label} stops at ${String(FULL)}, so only +${String(room)} of this counts.`];
}

/** Tells the player which of an option's gains would change nothing, or not all they say. */
export function spentGainNotes(
  state: Readonly<GameState>,
  content: CompiledContent,
  option: EventOptionDefinition,
): readonly string[] {
  const lab = state.labs[state.run.playerLabId];
  const notes = option.immediateEffects.flatMap((effect) => {
    const gain = gainOf(state, content, effect);
    if (gain === undefined) return [];
    return gain.spent ? [fullNote(gain.label)] : roomNotes(lab, effect);
  });
  return [...new Set(notes)];
}
