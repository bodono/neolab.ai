import type {
  CompiledContent,
  EventCategory,
  EventEffectDefinition,
  EventLikelihoodLabel,
  EventSeverity,
} from "@neolab/content-schema";

import { agiClauseOptionNotes } from "../endgame/opening-posture.ts";
import { previewEventOption } from "../events/event-engine.ts";
import { spentGainNotes } from "../events/spent-gains.ts";
import type { EventInstanceState, GameState } from "../model/state.ts";
import {
  OFFICE_EVENT_TAG,
  OFFICIAL,
  officeName,
  officeOptionNotes,
} from "../politics/office.ts";
import { pactOptionNotes } from "../politics/pact.ts";
import { secretOptionNotes } from "../politics/whistleblowers.ts";
import {
  alignmentScienceControlEffect,
  evaluationQualityRecordEffect,
} from "../safety/effective-safety.ts";

const CANDIDATE_DECLARATION_EVENT_ID = "base:event.endgame.candidate-declaration";

function targetsPlayerLab(
  state: Readonly<GameState>,
  instance: Readonly<EventInstanceState>,
): boolean {
  if (instance.definitionId !== CANDIDATE_DECLARATION_EVENT_ID) return true;
  const modelId = instance.tokens["MODEL_ID"];
  return Object.values(state.models).some(
    (model) => model.id === modelId && model.ownerLabId === state.run.playerLabId,
  );
}

/**
 * Options are authored against the lab's own evaluation record, which can be full,
 * and its alignment science, which no screen shows. The player is shown the change
 * in the number they can see.
 */
function shownEffect(
  state: Readonly<GameState>,
  effect: Readonly<EventEffectDefinition>,
): EventEffectDefinition {
  const copy = structuredClone(effect);
  const lab = state.labs[state.run.playerLabId];
  if (copy.kind !== "add-rating" || lab === undefined) return copy;
  switch (copy.rating) {
    case "evalQuality":
      return { ...copy, amount: evaluationQualityRecordEffect(state, copy.amount) };
    case "alignmentScience":
      return {
        ...copy,
        rating: "practicalControlStrength",
        amount: alignmentScienceControlEffect(lab, copy.amount),
      };
    default:
      return copy;
  }
}

export interface EventQueueOptionView {
  readonly optionId: string;
  readonly labelKey: string;
  readonly previewKey: string;
  readonly enabled: boolean;
  readonly blockers: readonly string[];
  readonly knownCosts: readonly EventEffectDefinition[];
  /** Guaranteed authored effects; random outcome branches remain hidden. */
  readonly immediateEffects: readonly EventEffectDefinition[];
  /** What the choice does beyond its listed effects: to her memory, the pact or a secret. */
  readonly notes: readonly string[];
  readonly uncertainty: "none" | "precommitted-checks";
  readonly likelihoodPromises: readonly {
    readonly checkId: string;
    readonly label: EventLikelihoodLabel;
  }[];
  readonly confirmationRequired: boolean;
  /** Chosen automatically if the event expires unanswered (GDD 43.5). */
  readonly isExpiryDefault: boolean;
}

export interface EventQueueItemView {
  readonly instanceId: string;
  readonly definitionId: string;
  readonly severity: EventSeverity;
  readonly category: EventCategory;
  /** Whose personal event this is, for their portrait and name. */
  readonly researcher?: {
    readonly displayName: string;
    readonly portraitAssetId: string;
    readonly portraitBrief?: string;
    readonly portraitAltText: string;
  };
  /** The rival leader whose offer this is, for their portrait and name. */
  readonly leader?: {
    readonly leaderId: string;
    readonly displayName: string;
    readonly labName: string;
  };
  /** The player's lab, when only that lab ever sees this event. */
  readonly ownLabName?: string;
  /** The civil servant who signs this, for her portrait and her office. */
  readonly official?: {
    readonly displayName: string;
    readonly portraitId: string;
    readonly altText: string;
    readonly officeName: string;
  };
  readonly source: "opportunity" | "mandatory";
  readonly priority: number;
  readonly titleKey: string;
  readonly bodyKey: string;
  /** Real-world grounding for the scene, when the event has one. */
  readonly educationKey?: string;
  readonly tokens: Readonly<Record<string, string | number>>;
  readonly evidence: readonly {
    readonly textKey: string;
    readonly metric?: string;
    readonly value?: number;
  }[];
  readonly createdAtTick: number;
  readonly expiresAtTick?: number;
  readonly expiresInWeeks?: number;
  readonly deadlineLabel: string;
  readonly options: readonly EventQueueOptionView[];
}

export interface EventQueueView {
  readonly autoPauseReasons: readonly string[];
  readonly items: readonly EventQueueItemView[];
}

/** Player-safe event queue. Random commitments and outcome branches stay canonical-only. */
export function projectEventQueueView(
  state: Readonly<GameState>,
  content: CompiledContent,
): EventQueueView {
  const items = Object.values(state.eventInstances)
    .filter(
      (instance) => instance.status === "unresolved" && targetsPlayerLab(state, instance),
    )
    .sort(
      (left, right) =>
        right.priority - left.priority ||
        left.createdAt - right.createdAt ||
        (left.id < right.id ? -1 : 1),
    )
    .flatMap<EventQueueItemView>((instance) => {
      const definition = content.events.definitions[instance.definitionId];
      if (definition === undefined) return [];
      const researcher =
        definition.researcherId === undefined
          ? undefined
          : content.researchers.definitions[definition.researcherId];
      const leader =
        definition.leaderId === undefined
          ? undefined
          : content.leaders[definition.leaderId];
      const ownLab =
        definition.labId === undefined ? undefined : content.labs[definition.labId];
      const expiresInWeeks =
        instance.expiresAt === undefined
          ? undefined
          : Math.max(0, instance.expiresAt - state.run.tick);
      return [
        {
          instanceId: instance.id,
          definitionId: instance.definitionId,
          severity: definition.severity,
          category: definition.category,
          ...(researcher === undefined
            ? {}
            : {
                researcher: {
                  displayName: researcher.displayName,
                  portraitAssetId: researcher.portrait.assetId,
                  portraitBrief: researcher.portrait.brief,
                  portraitAltText: researcher.portrait.altText,
                },
              }),
          ...(leader === undefined
            ? {}
            : {
                leader: {
                  leaderId: leader.id,
                  displayName: leader.displayName,
                  labName: content.labs[leader.labId]?.displayName ?? "A rival lab",
                },
              }),
          ...(ownLab === undefined ? {} : { ownLabName: ownLab.displayName }),
          ...(definition.telemetryTags.includes(OFFICE_EVENT_TAG)
            ? { official: { ...OFFICIAL, officeName: officeName(state) } }
            : {}),
          source: instance.source,
          priority: instance.priority,
          titleKey: definition.titleKey,
          bodyKey: definition.bodyKey,
          ...(definition.educationKey === undefined
            ? {}
            : { educationKey: definition.educationKey }),
          // A letter an older save left open was written before the office had a name.
          tokens: { OFFICE: officeName(state), ...instance.tokens },
          evidence: instance.evidenceSnapshot.map((line) => ({ ...line })),
          createdAtTick: instance.createdAt,
          ...(expiresInWeeks === undefined
            ? {}
            : {
                expiresAtTick: instance.expiresAt ?? state.run.tick,
                expiresInWeeks,
              }),
          deadlineLabel:
            expiresInWeeks === undefined
              ? definition.severity === "critical"
                ? "Blocking decision · no expiry"
                : "No expiry · remains in Lab feed"
              : expiresInWeeks === 0
                ? "Default action due now"
                : `${String(expiresInWeeks)} week${expiresInWeeks === 1 ? "" : "s"} remaining`,
          options: definition.options.map((option) => {
            const preview = previewEventOption(state, content, instance.id, option.id);
            return {
              optionId: option.id,
              labelKey: preview.labelKey,
              previewKey: preview.previewKey,
              enabled: preview.enabled,
              blockers: [...preview.blockers],
              knownCosts: preview.knownCosts.map((effect) => structuredClone(effect)),
              immediateEffects: preview.immediateEffects.map((effect) =>
                shownEffect(state, effect),
              ),
              notes: [
                ...officeOptionNotes(state, option),
                ...pactOptionNotes(state, option),
                ...secretOptionNotes(option),
                ...agiClauseOptionNotes(state, instance, option.id),
                ...spentGainNotes(state, content, option),
              ],
              uncertainty: preview.uncertainty,
              likelihoodPromises: preview.likelihoodPromises.map((promise) => ({
                ...promise,
              })),
              confirmationRequired: preview.confirmationRequired,
              isExpiryDefault:
                expiresInWeeks !== undefined && option.id === definition.defaultOptionId,
            };
          }),
        },
      ];
    });
  return { autoPauseReasons: [...state.run.autoPauseReasons], items };
}
