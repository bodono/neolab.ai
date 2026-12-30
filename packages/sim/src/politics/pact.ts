import type { CompiledContent, EventOptionDefinition } from "@neolab/content-schema";

import { THROUGHPUT_TARGET } from "../compute/flops.ts";
import { applyEffects } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import {
  asGpuThroughput,
  capabilityResearchIsFinished,
} from "../events/finished-research.ts";
import type { EventInstanceId, LabId } from "../model/ids.ts";
import type { EventTokenValue, GameState, PactEnding } from "../model/state.ts";
import { tick } from "../model/units.ts";
import { randomKey } from "../random/key.ts";
import { compareCodePoints, type RandomOracle } from "../random/oracle.ts";
import { rivalIntelligenceRatings } from "../rivals/intelligence.ts";
import { writeNote } from "./notes.ts";
import { PACT_FLAG as WHISTLE_PACT_FLAG } from "./whistleblowers.ts";

/**
 * The pact: every lab agrees to slow its capability research for a while. The
 * player can keep it, refuse it (then there is none) or sign and carry on. Rivals
 * have the same choice and make it once, from their character, when it starts.
 *
 * Event options answer through one flag, `pact:answer`, which is settled and
 * deleted at once. What the player gives up is an ordinary timed effect tagged
 * {@link PACT_TAG}, so it shows on the button and can end early with the pact.
 */

export const PACT_TAG = "pacing-pact";
const CAPABILITY_TARGET = "lab.research.capability.output";
/** The first offer and the second. The player's own effects must match these. */
export const PACT_TERMS = [
  { weeks: 26, rivalPace: 0.6 },
  { weeks: 52, rivalPace: 0.5 },
] as const;
export const PACT_GAP_WEEKS = 40;
/** A broken word takes at least this long to show. */
export const RIVAL_CAUGHT_AFTER_WEEKS = 6;
/** With less of the pact left than this, there is nothing to be done about it. */
const RIVAL_CAUGHT_WEEKS_LEFT = 4;
const RIVAL_CAUGHT_WEEKLY = { minimum: 0.01, intelligence: 0.03 } as const;
const INFORMED_INTELLIGENCE = 50;

const ANSWER_FLAG = "pact:answer";
export const PACT_ANSWERED_FLAG = "pact:first-answered";
export const RIVAL_CAUGHT_FLAG = "pact:rival-caught";
/** Set for as long as a pact runs, so that events which offer a second one can wait. */
export const PACT_RUNNING_FLAG = "pact:running";

/** The last words of the first pact and of the second. There is never a third. */
const ENDING_NOTES: Readonly<Record<PactEnding, readonly [string, string]>> = {
  "ran-its-course": [
    "The pact has run its course. Every lab thanked every other lab.",
    "The second pact is over. It ended on the right day, which nobody had planned for.",
  ],
  overtaken: [
    "The pact is over: somebody has a model that might be the one. Nobody can find the page about what happens next.",
    "The second pact is over: somebody has a model that might be the one. This time there is a page about what happens next. It says 'good luck'.",
  ],
  "player-left": [
    "You have left the pact, and so has everybody else. The group photo has been taken down.",
    "You have left the second pact. The other labs were already in the car park.",
  ],
  "fell-apart": [
    "The pact has fallen apart. All the labs are back at full speed.",
    "The second pact has fallen apart too. The labs are back at full speed, and say that they'll miss it.",
  ],
};

/** Whether a pact has already ended in this game, so that this one is the second. */
function isSecondPact(state: Readonly<GameState>): boolean {
  return state.world.pacingPact?.last !== undefined;
}

/** Knowing this much about its rivals, a lab can tell afterwards who slowed down. */
const KNOWS_WHO_KEPT_IT = 45;

function names(list: readonly string[]): string {
  return list.length < 2
    ? (list[0] ?? "")
    : `${list.slice(0, -1).join(", ")} and ${String(list.at(-1))}`;
}

/** Once it no longer matters, the electricity bills say who meant it. */
function whoKeptIt(state: Readonly<GameState>, content: CompiledContent): string {
  const active = state.world.pacingPact?.active;
  if (active === undefined) return "";
  const again = isSecondPact(state);
  if (averageIntelligence(state) < KNOWS_WHO_KEPT_IT) {
    return again
      ? "Who else slowed down is still a mystery. It's no mystery to labs with better security, or with friends in government."
      : "You never found out who else slowed down. Better security and more trust in government would have told you.";
  }
  const [kept, broke] = [true, false].map((keeping) =>
    active.rivals
      .filter((rival) => rival.keeping === keeping)
      .map(({ labId }) => {
        const lab = state.labs[labId];
        const definition = lab === undefined ? undefined : content.labs[lab.definitionId];
        return definition?.displayName ?? "One lab";
      }),
  ) as [string[], string[]];
  const rivals =
    broke.length === 0
      ? again
        ? "The meters have been read, and all of the others kept their word. Nobody knows what to do with the spare suspicion."
        : "By the electricity bills, all of them kept their word, which surprised all of them."
      : kept.length === 0
        ? again
          ? "The meters have been read, and none of the others slowed down. The cards were homemade this time."
          : "By the electricity bills, none of them slowed down at all. They sent lovely cards."
        : again
          ? `The meters have been read. ${names(kept)} kept their word. ${names(broke)} did not, and sent flowers.`
          : `By the electricity bills, ${names(kept)} kept their word. ${names(broke)} never slowed down, and sent the nicest ${broke.length === 1 ? "card" : "cards"}.`;
  if (active.player !== "pretending") return rivals;
  return `${rivals} ${again ? "Yours is still behind a locked door." : "Nobody has asked to see your bill."}`;
}

/** What the two pact events of {@link pactOccurrence} are about, as their keys begin. */
const OFFER_KEY = "pact-offer:";
const RIVAL_CAUGHT_KEY = "pact-rival:";

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function rivalIds(state: Readonly<GameState>): readonly LabId[] {
  return (Object.keys(state.world.rivals) as LabId[]).sort(compareCodePoints);
}

/** How likely a rival is to do what it signed, from its character alone. */
export function rivalKeepsWordChance(state: Readonly<GameState>, labId: LabId): number {
  const personality = state.world.rivals[labId]?.personality;
  if (personality === undefined) return 0;
  return clamp(
    0.6 +
      (personality.safetyCommitment - 50) * 0.008 -
      (personality.raceUrgency - 60) * 0.005,
    0.15,
    0.95,
  );
}

/** What the pact leaves of this rival's research speed. */
export function pactResearchPace(state: Readonly<GameState>, labId: LabId): number {
  const active = state.world.pacingPact?.active;
  return active?.rivals.some((rival) => rival.labId === labId && rival.keeping) === true
    ? active.rivalPace
    : 1;
}

/** Once a lab has a candidate, nobody waits for anybody. */
function raceHasStarted(state: Readonly<GameState>): boolean {
  return (
    state.endgame.stage !== "inactive" ||
    Object.values(state.world.rivals).some(
      (rival) => rival.candidateCountdown?.status === "active",
    )
  );
}

function removePactEffects(tx: SimulationTransaction): void {
  tx.update((draft) => {
    for (const modifier of Object.values(draft.modifiers)) {
      if (modifier.tags.includes(PACT_TAG)) delete draft.modifiers[modifier.id];
    }
  });
}

/**
 * Takes back pact events that nobody has answered. An answer would still charge for,
 * or reward, a pact that is not there.
 */
function withdrawPactEvents(
  tx: SimulationTransaction,
  keyPrefix: string,
  reason: string,
  answering?: EventInstanceId,
): boolean {
  const open = Object.values(tx.read().eventInstances).filter(
    ({ id, status, triggerKey }) =>
      status === "unresolved" &&
      id !== answering &&
      triggerKey?.startsWith(keyPrefix) === true,
  );
  for (const { id, definitionId } of open) {
    tx.update((draft) => {
      const instance = draft.eventInstances[id];
      if (instance === undefined) return;
      instance.status = "invalidated";
      instance.invalidationReason = reason;
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary: `Event invalidated: ${definitionId} (${reason}).`,
        category: "event-invalidated",
        source: { kind: "event", id },
        relatedIds: [id, definitionId],
      });
    });
    tx.emit({ kind: "decision-event-invalidated", instanceId: id, reason });
  }
  return open.length > 0;
}

/**
 * Nobody signs a pact once a lab has a candidate. The offer counts as made, so the
 * next one can still come after the race, but the player neither pays nor gains.
 */
export function withdrawOvertakenOffer(tx: SimulationTransaction): void {
  if (
    !raceHasStarted(tx.read()) ||
    !withdrawPactEvents(tx, OFFER_KEY, "The race began before anybody signed")
  ) {
    return;
  }
  tx.update((draft) => {
    draft.world.pacingPact = {
      ...draft.world.pacingPact,
      answered: (draft.world.pacingPact?.answered ?? 0) + 1,
      nextOfferAt: tick(draft.run.tick + PACT_GAP_WEEKS),
    };
    const flags = draft.labs[draft.run.playerLabId]?.flags;
    if (flags !== undefined) flags[PACT_ANSWERED_FLAG] = true;
  });
  writeNote(
    tx,
    "pact",
    "The pact is off: somebody has a model that might be the one. The pens have gone back in the drawer.",
  );
}

/** Everybody goes back to full speed, the player included. */
export function endPact(
  tx: SimulationTransaction,
  how: PactEnding,
  answering?: EventInstanceId,
  aftermath = "",
): void {
  // Nobody can leave a pact that is already over.
  if (tx.read().world.pacingPact?.active === undefined) return;
  const [firstTime, secondTime] = ENDING_NOTES[how];
  const lastWords = isSecondPact(tx.read()) ? secondTime : firstTime;
  tx.update((draft) => {
    const pact = draft.world.pacingPact;
    if (pact?.active === undefined) return;
    delete pact.active;
    pact.last = { endedAt: draft.run.tick, how };
    pact.nextOfferAt = tick(draft.run.tick + PACT_GAP_WEEKS);
    const flags = draft.labs[draft.run.playerLabId]?.flags;
    if (flags === undefined) return;
    delete flags[RIVAL_CAUGHT_FLAG];
    delete flags[PACT_RUNNING_FLAG];
    // Somebody may be about to say the lab is breaking it. Now they say it did.
    delete flags[WHISTLE_PACT_FLAG];
  });
  removePactEffects(tx);
  withdrawPactEvents(tx, RIVAL_CAUGHT_KEY, "The pact is over", answering);
  writeNote(tx, "pact", `${lastWords} ${aftermath}`.trimEnd());
}

function startPact(
  tx: SimulationTransaction,
  random: RandomOracle,
  player: "keeping" | "pretending",
): void {
  const state = tx.read();
  const answered = state.world.pacingPact?.answered ?? 0;
  const terms = PACT_TERMS[Math.min(answered, PACT_TERMS.length - 1)] ?? PACT_TERMS[0];
  const rivals = rivalIds(state).map((labId) => ({
    labId,
    keeping:
      random.uniform(randomKey("pacing-pact", "keeps-word", String(answered), labId)) <
      rivalKeepsWordChance(state, labId),
  }));
  tx.update((draft) => {
    const now = draft.run.tick;
    draft.world.pacingPact = {
      ...draft.world.pacingPact,
      answered: answered + 1,
      nextOfferAt: tick(now + terms.weeks + PACT_GAP_WEEKS),
      active: {
        startedAt: now,
        endsAt: tick(now + terms.weeks),
        rivalPace: terms.rivalPace,
        player,
        rivals,
      },
    };
    const lab = draft.labs[draft.run.playerLabId];
    if (lab !== undefined) lab.flags[PACT_RUNNING_FLAG] = true;
  });
}

/** From here to the end of the pact, the player slows down like everybody else. */
function keepItAfterAll(tx: SimulationTransaction, pace: number, endsAt: number): void {
  const state = tx.read();
  tx.update((draft) => {
    const live = draft.world.pacingPact?.active;
    if (live !== undefined) live.player = "keeping";
  });
  const durationWeeks = endsAt - state.run.tick;
  const lab = state.labs[state.run.playerLabId];
  if (durationWeeks <= 0 || lab === undefined) return;
  const finished = capabilityResearchIsFinished(lab);
  applyEffects(
    tx,
    [
      {
        kind: "add-modifier",
        subject: { type: "lab", labId: state.run.playerLabId },
        target: finished ? THROUGHPUT_TARGET : CAPABILITY_TARGET,
        operation: "multiply",
        value: finished ? asGpuThroughput(pace) : pace,
        durationWeeks,
        tags: [PACT_TAG],
      },
    ],
    { kind: "system", id: "pacing-pact.kept-after-all" },
  );
}

/** Turns the answer an event option has just written into what happens to the pact. */
export function settlePact(
  tx: SimulationTransaction,
  random: RandomOracle,
  answering: EventInstanceId,
): void {
  const state = tx.read();
  const answer = state.labs[state.run.playerLabId]?.flags[ANSWER_FLAG];
  if (answer === undefined) return;
  tx.update((draft) => {
    const flags = draft.labs[draft.run.playerLabId]?.flags;
    if (flags === undefined) return;
    delete flags[ANSWER_FLAG];
    delete flags[RIVAL_CAUGHT_FLAG];
    if (answer === "agree" || answer === "pretend" || answer === "refuse") {
      flags[PACT_ANSWERED_FLAG] = true;
    }
  });
  const active = state.world.pacingPact?.active;
  switch (answer) {
    case "agree":
    case "pretend":
      if (active === undefined && !raceHasStarted(state)) {
        startPact(tx, random, answer === "agree" ? "keeping" : "pretending");
        return;
      }
      break;
    case "refuse":
      tx.update((draft) => {
        draft.world.pacingPact = {
          ...draft.world.pacingPact,
          answered: (draft.world.pacingPact?.answered ?? 0) + 1,
          nextOfferAt: tick(draft.run.tick + PACT_GAP_WEEKS),
        };
      });
      return;
    case "keep-it-now":
      if (active !== undefined) keepItAfterAll(tx, active.rivalPace, active.endsAt);
      break;
    case "rivals-behave":
      tx.update((draft) => {
        for (const rival of draft.world.pacingPact?.active?.rivals ?? []) {
          rival.keeping = true;
        }
      });
      break;
    case "leave":
      endPact(tx, "player-left", answering);
      return;
    case "fall-apart":
      endPact(tx, "fell-apart", answering);
      return;
    case "carry-on":
      break;
    default:
      throw new Error(`Unknown answer to the pact: ${String(answer)}`);
  }
  // An answer about a pact that is already over must not slow anybody down.
  if (tx.read().world.pacingPact?.active === undefined) removePactEffects(tx);
}

function averageIntelligence(state: Readonly<GameState>): number {
  const ratings = Object.values(rivalIntelligenceRatings(state));
  return ratings.reduce((sum, rating) => sum + rating, 0) / Math.max(1, ratings.length);
}

export function updatePactWeekly(
  tx: SimulationTransaction,
  content: CompiledContent,
  random: RandomOracle,
): void {
  const state = tx.read();
  const active = state.world.pacingPact?.active;
  if (active === undefined) return;
  const now = state.run.tick;
  if (raceHasStarted(state)) {
    endPact(tx, "overtaken");
    return;
  }
  if (now >= active.endsAt) {
    endPact(tx, "ran-its-course", undefined, whoKeptIt(state, content));
    return;
  }
  if (
    active.player === "keeping" &&
    active.rivalCaught !== true &&
    now >= active.startedAt + RIVAL_CAUGHT_AFTER_WEEKS &&
    now <= active.endsAt - RIVAL_CAUGHT_WEEKS_LEFT &&
    active.rivals.some((rival) => !rival.keeping) &&
    random.uniform(randomKey("pacing-pact", "rival-caught", String(now))) <
      RIVAL_CAUGHT_WEEKLY.minimum +
        (RIVAL_CAUGHT_WEEKLY.intelligence * averageIntelligence(state)) / 100
  ) {
    tx.update((draft) => {
      const live = draft.world.pacingPact?.active;
      const flags = draft.labs[draft.run.playerLabId]?.flags;
      if (live === undefined || flags === undefined) return;
      live.rivalCaught = true;
      flags[RIVAL_CAUGHT_FLAG] = true;
    });
  }
}

/** The pact event that is due: an offer, or news of a rival that broke its word. */
export function pactOccurrence(state: Readonly<GameState>):
  | {
      readonly triggerKey: string;
      readonly tokens: Readonly<Record<string, EventTokenValue>>;
    }
  | undefined {
  if (raceHasStarted(state)) return undefined;
  const pact = state.world.pacingPact;
  if (pact?.active !== undefined) {
    return state.labs[state.run.playerLabId]?.flags[RIVAL_CAUGHT_FLAG] === undefined
      ? undefined
      : { triggerKey: `${RIVAL_CAUGHT_KEY}${String(pact.active.startedAt)}`, tokens: {} };
  }
  const answered = pact?.answered ?? 0;
  return answered >= PACT_TERMS.length ||
    (pact !== undefined && state.run.tick < pact.nextOfferAt)
    ? undefined
    : { triggerKey: `${OFFER_KEY}${String(answered + 1)}`, tokens: {} };
}

function weeksLeftInPact(weeks: number): string {
  return weeks === 1
    ? "last week of the pact"
    : `${String(weeks)} weeks left in the pact`;
}

/** What keeping the pact from now on takes from the player, in words. */
function yourShare(state: Readonly<GameState>, pace: number): string {
  const lab = state.labs[state.run.playerLabId];
  const less = (value: number) => `${String(Math.round((1 - value) * 100))}% less`;
  return lab !== undefined && capabilityResearchIsFinished(lab)
    ? `your GPUs get ${less(asGpuThroughput(pace))} done`
    : `${less(pace)} capability research`;
}

/** What an answer does to the other labs, in the words shown on its button. */
export function pactOptionNotes(
  state: Readonly<GameState>,
  option: Readonly<EventOptionDefinition>,
): readonly string[] {
  const answer = option.immediateEffects.find(
    (effect) => effect.kind === "set-flag" && effect.flag === ANSWER_FLAG,
  );
  if (answer?.kind !== "set-flag") return [];
  const active = state.world.pacingPact?.active;
  switch (answer.value) {
    case "agree":
    case "pretend": {
      const answered = state.world.pacingPact?.answered ?? 0;
      const terms =
        PACT_TERMS[Math.min(answered, PACT_TERMS.length - 1)] ?? PACT_TERMS[0];
      const rivals = rivalIds(state);
      const expected = Math.round(
        rivals.reduce((sum, labId) => sum + rivalKeepsWordChance(state, labId), 0),
      );
      return [
        `Rivals that keep their word research ${String(Math.round((1 - terms.rivalPace) * 100))}% slower for ${String(terms.weeks)} weeks`,
        averageIntelligence(state) >= INFORMED_INTELLIGENCE
          ? `Your people expect about ${String(expected)} of ${String(rivals.length)} rivals to keep it`
          : "You can't tell which rivals will keep it",
      ];
    }
    case "refuse":
      return ["There is no pact. Nobody slows down"];
    case "leave":
      return active === undefined
        ? ["The pact is already over, so there is nothing left to leave"]
        : ["The pact ends, and every lab goes back to full speed"];
    case "keep-it-now":
      return active === undefined
        ? ["The pact is already over, so there is nothing left to keep"]
        : [
            `You slow down too: ${yourShare(state, active.rivalPace)} for the ${weeksLeftInPact(active.endsAt - state.run.tick)}`,
          ];
    default:
      return [];
  }
}
