import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
  type EventDefinition,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import { calendarFromTick, type GameState, WEEKS_PER_YEAR } from "../../model/state.ts";
import { tick } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { instantiateEvent, listEligibleEventDefinitions } from "../event-engine.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);
const eventsIn = (group: string): readonly EventDefinition[] =>
  Object.values(content.events.definitions).filter(
    (definition) => definition.cooldown.group === group,
  );
const twitter = eventsIn("community-twitter");
const podcasts = eventsIn("community-podcast");
const conferences = eventsIn("community-conference");
const community: CompiledContent = {
  ...content,
  events: {
    definitions: Object.fromEntries(
      [...twitter, ...podcasts, ...conferences].map((definition) => [
        definition.id,
        definition,
      ]),
    ),
    orderedIds: [...twitter, ...podcasts, ...conferences]
      .map((definition) => definition.id)
      .sort(),
  },
};

/** Weeks of the year in which each conference may come up: its deadline, reviews or date. */
const SEASONS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  neurips: [
    [17, 20],
    [46, 50],
  ],
  icml: [[27, 31]],
  iclr: [
    [14, 19],
    [44, 47],
  ],
  cvpr: [[22, 26]],
  aistats: [[15, 18]],
};
const slug = (definition: EventDefinition): string =>
  definition.id.split(".").at(-1) ?? definition.id;
const conferenceOf = (definition: EventDefinition): string =>
  slug(definition).split("-")[0] ?? "";

/** A lab with a capable AI on sale, in the given week of the given year. */
function stateIn(year: number, week: number): GameState {
  const draft = structuredClone(
    addBaselineModelsForTest(
      createNewGame(
        {
          seed: seed128("0123456789abcdef0123456789abcdef"),
          difficultyId: contentId("base:difficulty.standard"),
          leaderId: contentId("base:leader.sam-altmann"),
          mandateId: contentId("base:mandate.build-the-science"),
        },
        content,
      ),
      content,
    ),
  ) as DeepMutable<GameState>;
  draft.run.tick = tick((year - 2012) * WEEKS_PER_YEAR + week - 1);
  draft.run.calendar = calendarFromTick(draft.run.tick);
  const lab = draft.labs[draft.run.playerLabId];
  const modelId = lab?.models.modelIds[0];
  const model = modelId === undefined ? undefined : draft.models[modelId];
  if (lab === undefined || model === undefined) throw new Error("Fixture missing");
  lab.models.commercialModelId = model.id;
  model.measuredCapability = {
    values: structuredClone(model.trueCapability),
    frontierCapability: 40 as never,
    confidence: "high",
    evidenceFlags: [],
  };
  return draft;
}

const eligible = (state: GameState): readonly string[] =>
  listEligibleEventDefinitions(state, community).map((candidate) =>
    candidate.definitionId.slice(candidate.definitionId.lastIndexOf(".") + 1),
  );

describe("Twitter, podcast and conference events", () => {
  it("covers five conferences and at least five podcasts, each event once a game", () => {
    expect([...new Set(conferences.map(conferenceOf))].sort()).toEqual(
      Object.keys(SEASONS).sort(),
    );
    expect(podcasts.length).toBeGreaterThanOrEqual(5);
    expect(twitter.length).toBeGreaterThanOrEqual(5);
    expect(
      [...twitter, ...podcasts, ...conferences].every((definition) => definition.unique),
    ).toBe(true);
  });

  it("holds each conference at its own time of year", () => {
    const seen = new Set<string>();
    for (let week = 1; week <= WEEKS_PER_YEAR; week += 1) {
      const open = eligible(stateIn(2024, week));
      for (const definition of conferences) {
        if (!open.includes(slug(definition))) continue;
        seen.add(slug(definition));
        expect(
          SEASONS[conferenceOf(definition)]?.some(
            ([first, last]) => week >= first && week <= last,
          ),
          `${slug(definition)} in week ${String(week)}`,
        ).toBe(true);
      }
    }
    expect([...seen].sort()).toEqual(conferences.map(slug).sort());
  });

  it("holds the ICLR events back until there is an ICLR to go to", () => {
    const iclrIn = (year: number): readonly string[] =>
      [16, 45].flatMap((week) =>
        eligible(stateIn(year, week)).filter((id) => id.startsWith("iclr")),
      );
    expect(iclrIn(2012)).toEqual([]);
    expect(iclrIn(2013)).toHaveLength(3);
  });

  it("skips the next year's conferences after one has come up", () => {
    const party = contentId("base:event.people.neurips-party");
    const tx = createTransaction(stateIn(2024, 49));
    instantiateEvent(tx, community, party, { source: "opportunity" });
    const after = tx.commit({ description: "conference season test" }).state;
    const conferencesIn = (year: number, week: number): readonly string[] => {
      const later = structuredClone(after) as DeepMutable<GameState>;
      const at = stateIn(year, week);
      later.run.tick = at.run.tick;
      later.run.calendar = at.run.calendar;
      const slugs = conferences.map(slug);
      return eligible(later).filter((id) => slugs.includes(id));
    };
    expect(conferencesIn(2025, 24)).toEqual([]);
    expect(conferencesIn(2025, 49)).toEqual([]);
    expect(conferencesIn(2026, 49)).toEqual(["neurips-lost-poster"]);
  });

  it("starts each podcast no earlier than real ones like it", () => {
    const slugs = podcasts.map(slug);
    const podcastsIn = (year: number): readonly string[] =>
      eligible(stateIn(year, 40)).filter((id) => slugs.includes(id));
    expect(podcastsIn(2016)).toEqual([]);
    expect(podcastsIn(2018)).toEqual(["podcast-rex-freedman"]);
    expect([...podcastsIn(2024)].sort()).toEqual([...slugs].sort());
  });

  // The people who present these shows are real, so the shows have parody
  // names, and nobody is given a gender or a real name.
  it("never names a real show or presenter, or guesses anyone's gender", () => {
    const realName =
      /Dwarkesh|Patel|Fridman|Lex\b|All-In\b|Hard Fork|Roose|Newton|Latent Space|swyx|No Priors|Information Bottleneck|Shwartz|Roush|Guo\b|Gil\b|Palihapitiya|Calacanis|Sacks|Friedberg|Musk|Dorsey/;
    const gendered = /\b(?:he|she|him|his|her|hers|himself|herself)\b/i;
    const keys = [...twitter, ...podcasts, ...conferences].flatMap((definition) => [
      definition.titleKey,
      definition.bodyKey,
      ...(definition.educationKey === undefined ? [] : [definition.educationKey]),
      ...definition.options.flatMap((option) => [option.labelKey, option.previewKey]),
    ]);
    const messages = keys.map((key) => content.copy.messages[key] ?? `missing ${key}`);
    expect(messages.filter((message) => message.startsWith("missing "))).toEqual([]);
    expect(
      messages.filter((message) => realName.test(message) || gendered.test(message)),
    ).toEqual([]);
  });
});
