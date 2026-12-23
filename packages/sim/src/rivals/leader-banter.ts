import { contentId, type CompiledContent, type ContentId } from "@neolab/content-schema";

import { labFeatureUnlocked } from "../campaign/lab-maturity.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { LabId } from "../model/ids.ts";
import { calendarFromTick, type GameState } from "../model/state.ts";
import { bestMeasuredCapability } from "../models/surviving.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import { isPublicPaperDiscovery } from "../research/papers.ts";
import {
  LEADER_BANTER,
  type LeaderBanterDefinition,
  type LeaderBanterTrigger,
  type LeaderBanterVenue,
  type LeaderKey,
} from "./leader-banter-lines.ts";
import {
  reportedRivalFrontierCapability,
  visibleWorldFrontierCapability,
} from "./signals.ts";

/**
 * Pop-ups in which rival lab leaders praise, tease and talk past each other.
 *
 * Pure flavour: a scene has no choice and changes nothing. The leaders are
 * always the ones speaking and the player only ever reads, so nothing here
 * takes a command. Scenes react to what the player can already see (a paper,
 * a launch, a public capability estimate), never to hidden truth, and each is
 * shown at most once a game.
 */

/** Weeks of quiet after every scene, so they stay a treat. */
export const LEADER_BANTER_QUIET_WEEKS = 30;
/** Weekly chance once the quiet is over and something has just happened. */
const REACTIVE_CHANCE = 0.3;
/** Weekly chance once the quiet is over on an ordinary week. */
const IDLE_CHANCE = 0.07;
/** How long a paper, launch, round or hire stays worth talking about. */
const NEWS_WEEKS = 3;
/** A public lead or gap of this many points is worth a comment. */
const RACE_GAP = 5;
const EARLY_BEFORE_YEAR = 2016;
const LATE_FROM_CAPABILITY = 70;

const REACTIVE_TRIGGERS: ReadonlySet<LeaderBanterTrigger> = new Set([
  "player-paper",
  "player-launch",
  "player-incident",
  "player-raise",
  "player-hire",
  "rival-paper",
]);

const BANTER_BY_ID: ReadonlyMap<string, LeaderBanterDefinition> = new Map(
  LEADER_BANTER.map((scene) => [scene.id, scene]),
);

export function leaderBanterById(id: string): LeaderBanterDefinition | undefined {
  return BANTER_BY_ID.get(id);
}

/** Shown when a save is holding a scene this version no longer has. */
const WITHDRAWN_SCENE: LeaderBanterDefinition = {
  id: "withdrawn",
  kind: "tease",
  venue: "chirper",
  trigger: "any",
  speakers: [],
  about: "field",
  headline: "This post was deleted by its author",
  lines: [{ by: "narrator", text: "Four thousand people have the screenshot." }],
};

export function leaderContentId(key: LeaderKey): ContentId {
  return contentId(`base:leader.${key}`);
}

const VENUE_LABELS: Readonly<Record<Exclude<LeaderBanterVenue, "chirper">, string>> = {
  podcast: "The Swarkesh Podcast",
  "group-chat": "Lab leaders' group chat",
  conference: "Overheard at a conference",
  panel: "Live from a summit panel",
  interview: "Newspaper interview",
  note: "Delivered by hand",
  memo: "A long memo",
};

/** The game's social network changes its name in the middle of 2023. */
export function leaderBanterVenueLabel(
  venue: LeaderBanterVenue,
  date: { readonly year: number; readonly week: number },
): string {
  if (venue !== "chirper") return VENUE_LABELS[venue];
  return date.year > 2023 || (date.year === 2023 && date.week >= 30)
    ? "Y, formerly Chirper"
    : "Chirper";
}

/** Rival labs still in the race, by the leader who speaks for them. */
function rivalLabsByLeader(
  state: Readonly<GameState>,
  content: CompiledContent,
): ReadonlyMap<ContentId, LabId> {
  return new Map(
    Object.values(state.world.rivals).flatMap((strategy) => {
      const leaderId = content.labs[strategy.labDefinitionId]?.leaderId;
      return leaderId === undefined ? [] : [[leaderId, strategy.labId] as const];
    }),
  );
}

function isNews(state: Readonly<GameState>, at: number | undefined): boolean {
  return at !== undefined && state.run.tick - at <= NEWS_WEEKS;
}

/** Published lately. A secret paper gives nobody anything to talk about. */
function isPaperNews(
  state: Readonly<GameState>,
  discovery: Readonly<GameState["world"]["paperRace"]["discoveries"][string]>,
): boolean {
  return (
    isPublicPaperDiscovery(discovery) &&
    isNews(state, discovery.policyChosenAt ?? discovery.discoveredAt)
  );
}

/** The player's own world-first paper still in the news, newest first. */
function newsworthyPlayerPaper(state: Readonly<GameState>): ContentId | undefined {
  return Object.values(state.world.paperRace.discoveries)
    .filter(
      (discovery) =>
        discovery.discovererLabId === state.run.playerLabId &&
        isPaperNews(state, discovery),
    )
    .sort(
      (left, right) =>
        right.discoveredAt - left.discoveredAt || (left.paperId < right.paperId ? -1 : 1),
    )[0]?.paperId;
}

/** The player's best measured model against the best public rival estimate. */
function publicRaceGap(state: Readonly<GameState>): number {
  const own = bestMeasuredCapability(state, state.run.playerLabId) ?? 0;
  const rival = Math.max(
    0,
    ...Object.values(state.world.rivals).map(
      (strategy) => reportedRivalFrontierCapability(state, strategy.labId) ?? 0,
    ),
  );
  return own === 0 && rival === 0 ? 0 : own - rival;
}

function activeTriggers(state: Readonly<GameState>): ReadonlySet<LeaderBanterTrigger> {
  const triggers = new Set<LeaderBanterTrigger>(["any"]);
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return triggers;
  if (state.run.calendar.year < EARLY_BEFORE_YEAR) triggers.add("early");
  if (visibleWorldFrontierCapability(state) >= LATE_FROM_CAPABILITY) triggers.add("late");
  const gap = publicRaceGap(state);
  if (gap >= RACE_GAP) triggers.add("player-ahead");
  if (gap <= -RACE_GAP) triggers.add("player-behind");
  if (newsworthyPlayerPaper(state) !== undefined) triggers.add("player-paper");
  if (
    lab.aura.ledger.some(
      (entry) => entry.category === "model-launch" && isNews(state, entry.occurredAt),
    )
  ) {
    triggers.add("player-launch");
  }
  const recentIncidents = state.incidents.filter(
    (incident) =>
      state.models[incident.modelId]?.ownerLabId === state.run.playerLabId &&
      isNews(state, incident.occurredAt),
  );
  // Nobody jokes about a disaster.
  if (
    recentIncidents.length > 0 &&
    recentIncidents.every(
      (incident) => incident.category === "minor" || incident.category === "serious",
    )
  ) {
    triggers.add("player-incident");
  }
  if (isNews(state, lab.finance.valuation?.lastRoundTick)) triggers.add("player-raise");
  if (
    lab.roster.researcherIds.some((researcherId) =>
      isNews(state, state.researchers[researcherId]?.employedAt),
    )
  ) {
    triggers.add("player-hire");
  }
  if (rivalsWithNewPaper(state).size > 0) triggers.add("rival-paper");
  return triggers;
}

function rivalsWithNewPaper(state: Readonly<GameState>): ReadonlySet<string> {
  return new Set(
    Object.values(state.world.paperRace.discoveries)
      .filter(
        (discovery) =>
          state.world.rivals[discovery.discovererLabId as LabId] !== undefined &&
          isPaperNews(state, discovery),
      )
      .map((discovery) => discovery.discovererLabId),
  );
}

/** Scenes in which somebody outside the lab has used the player's AI. */
function usesPlayerAi(scene: LeaderBanterDefinition): boolean {
  return (
    scene.trigger === "late" &&
    [scene.headline, scene.note ?? "", ...scene.lines.map((line) => line.text)].some(
      (text) => text.includes("{AI}"),
    )
  );
}

/** Scenes that fit this week and whose whole cast is in this game. */
export function eligibleLeaderBanter(
  state: Readonly<GameState>,
  content: CompiledContent,
): readonly LeaderBanterDefinition[] {
  const triggers = activeTriggers(state);
  const rivals = rivalLabsByLeader(state, content);
  const shown = new Set(state.world.leaderBanter?.shownIds ?? []);
  const withNewPaper = rivalsWithNewPaper(state);
  const aiIsOnSale =
    state.labs[state.run.playerLabId]?.models.commercialModelId !== undefined;
  return LEADER_BANTER.filter((scene) => {
    if (shown.has(scene.id) || !triggers.has(scene.trigger)) return false;
    if (usesPlayerAi(scene) && !aiIsOnSale) return false;
    if (!scene.speakers.every((key) => rivals.has(leaderContentId(key)))) return false;
    if (scene.about === "player" || scene.about === "field") return true;
    const subject = rivals.get(leaderContentId(scene.about));
    if (subject === undefined) return false;
    return scene.trigger !== "rival-paper" || withNewPaper.has(subject);
  });
}

/** Once a week: at most one scene, never while something serious is open. */
export function advanceLeaderBanter(
  tx: SimulationTransaction,
  content: CompiledContent,
  random: RandomOracle,
): void {
  const state = tx.read();
  const { tick } = state.run;
  if (
    state.run.status !== "active" ||
    state.run.autoPauseReasons.length > 0 ||
    state.endgame.stage !== "inactive" ||
    !labFeatureUnlocked(state, "world") ||
    // One scene waits at a time, and none lands on top of this week's news.
    state.presentationQueue.some(
      (item) =>
        item.kind === "leader-banter" ||
        (item.attention === "modal" && "createdAt" in item && item.createdAt === tick),
    ) ||
    Object.values(state.eventInstances).some(
      (instance) => instance.status === "unresolved" && instance.createdAt === tick,
    )
  ) {
    return;
  }
  const lastShownAt = state.world.leaderBanter?.lastShownAt ?? 0;
  if (tick - lastShownAt < LEADER_BANTER_QUIET_WEEKS) return;
  const eligible = eligibleLeaderBanter(state, content);
  const reactive = eligible.filter((scene) => REACTIVE_TRIGGERS.has(scene.trigger));
  const pool = reactive.length > 0 ? reactive : eligible;
  if (pool.length === 0) return;
  const key = (purpose: string) => randomKey("leader-banter", purpose, String(tick));
  const chance = reactive.length > 0 ? REACTIVE_CHANCE : IDLE_CHANCE;
  if (random.uniform(key("spawn")) >= chance) return;
  // Trigger first, so a large pile of general scenes cannot drown a small one.
  const triggers = [...new Set(pool.map((scene) => scene.trigger))].sort();
  const trigger = triggers[random.integer(key("trigger"), 0, triggers.length - 1)];
  const scenes = pool.filter((scene) => scene.trigger === trigger);
  const scene = scenes[random.integer(key("scene"), 0, scenes.length - 1)];
  if (scene === undefined) return;
  const paperId =
    scene.trigger === "player-paper" ? newsworthyPlayerPaper(state) : undefined;
  tx.update((draft) => {
    draft.world.leaderBanter = {
      lastShownAt: draft.run.tick,
      shownIds: [...(draft.world.leaderBanter?.shownIds ?? []), scene.id],
    };
    draft.presentationQueue.push({
      key: `leader-banter:${scene.id}`,
      kind: "leader-banter",
      attention: "modal",
      banterId: scene.id,
      ...(paperId === undefined ? {} : { paperId }),
      createdAt: draft.run.tick,
    });
  });
}

export interface LeaderBanterPresentationQueueItemView {
  readonly key: string;
  readonly kind: "leader-banter";
  readonly attention: "modal";
  readonly tone: LeaderBanterDefinition["kind"];
  readonly venue: LeaderBanterVenue;
  readonly venueLabel: string;
  readonly headline: string;
  readonly lines: readonly {
    readonly by:
      | {
          readonly role: "leader";
          readonly leaderId: string;
          readonly name: string;
          readonly labName: string;
        }
      | { readonly role: "host" | "narrator" };
    readonly text: string;
  }[];
  readonly note?: string;
  readonly createdAtTick: number;
}

export function projectLeaderBanter(
  state: Readonly<GameState>,
  content: CompiledContent,
  item: Extract<
    GameState["presentationQueue"][number],
    { readonly kind: "leader-banter" }
  >,
): LeaderBanterPresentationQueueItemView {
  const scene = leaderBanterById(item.banterId) ?? WITHDRAWN_SCENE;
  const playerLab = state.labs[state.run.playerLabId];
  const player =
    playerLab === undefined ? undefined : content.labs[playerLab.definitionId];
  const tokens: Readonly<Record<string, string>> = {
    LAB: player?.displayName ?? "your lab",
    AI: player?.aiFamily ?? "your model",
    LEADER:
      (player === undefined ? undefined : content.leaders[player.leaderId])
        ?.displayName ?? "you",
    PAPER:
      (item.paperId === undefined
        ? undefined
        : content.papers.definitions[item.paperId]?.title) ?? "the new paper",
  };
  const fill = (text: string): string =>
    text.replace(/\{([A-Z]+)\}/g, (token, name: string) => tokens[name] ?? token);
  const labNames = new Map(
    Object.values(content.labs).map((lab) => [lab.leaderId, lab.displayName]),
  );
  return {
    key: item.key,
    kind: "leader-banter",
    attention: "modal",
    tone: scene.kind,
    venue: scene.venue,
    venueLabel: leaderBanterVenueLabel(scene.venue, calendarFromTick(item.createdAt)),
    headline: fill(scene.headline),
    lines: scene.lines.map((line) => {
      if (line.by === "host" || line.by === "narrator") {
        return { by: { role: line.by }, text: fill(line.text) };
      }
      const leaderId = leaderContentId(line.by);
      return {
        by: {
          role: "leader",
          leaderId,
          name: content.leaders[leaderId]?.displayName ?? "A rival leader",
          labName: labNames.get(leaderId) ?? "a rival lab",
        },
        text: fill(line.text),
      };
    }),
    ...(scene.note === undefined ? {} : { note: fill(scene.note) }),
    createdAtTick: item.createdAt,
  };
}
