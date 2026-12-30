import type { EventOptionDefinition } from "@neolab/content-schema";

import {
  opportunityEventsOpen,
  safetyWorkOpen,
} from "../campaign/progressive-opening.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type {
  EventTokenValue,
  GameState,
  GovernmentOfficeState,
  LabState,
} from "../model/state.ts";
import { rating, tick } from "../model/units.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import { visibleWorldFrontierCapability } from "../rivals/signals.ts";
import { writeNote } from "./notes.ts";
import {
  PROMISE_BROKEN_TRUST_FLOOR,
  PROMISE_GRACE_WEEKS,
  PROMISE_KEPT_TRUST_FLOOR,
  belowPromisedShare,
  isOfficePromiseKind,
  promiseText,
  quoteOfficePromise,
  readPromise,
} from "./office-promises.ts";

/**
 * The government is one invented civil servant, Hester Tarn, and an office that
 * grows from a borrowed desk to a building as the world's best models improve.
 * She remembers at most three things about the lab: one favour she owes it, one
 * promise it made and one question it dodged. Every contact is incoming.
 *
 * Favours, questions and the kind of promise are lab flags, because event
 * content reads and writes them. A flag is present or deleted, never `false`
 * (see {@link settleOfficeFlags}), since `has-flag` only tests presence.
 */

export const OFFICIAL = {
  displayName: "Hester Tarn",
  portraitId: "hester-tarn",
  altText: "Hester Tarn, a civil servant with grey hair, glasses and a green cardigan",
} as const;

/** Events carrying this telemetry tag are signed by her. */
export const OFFICE_EVENT_TAG = "office";

type OfficeStage = GovernmentOfficeState["stage"];

const OFFICE_STAGES: readonly {
  /** Publicly known frontier capability at which the office grows into this stage. */
  readonly floor: number;
  readonly name: string;
  readonly note?: string;
}[] = [
  { floor: 0, name: "Large Models Desk" },
  {
    floor: 12,
    name: "Large Models Unit",
    note: "The Large Models Desk is now the Large Models Unit. It has three people, one printer and a chair of its own.",
  },
  {
    floor: 35,
    name: "Large Models Office",
    note: "The Large Models Unit is now the Large Models Office. It has a floor, a kettle rota and a lift that works on alternate days.",
  },
  {
    floor: 60,
    name: "Large Models Authority",
    note: "The Large Models Office is now the Large Models Authority. It has a building, lanyards and a crest nobody can explain.",
  },
];

/** Every name the office goes by as it grows. */
export const OFFICE_NAMES: readonly string[] = OFFICE_STAGES.map(({ name }) => name);

const OFFICE_CALL_NOTE =
  "Somebody from the government rang to ask what a GPU is. She wrote it down, read it back correctly and said thank you.";
const PROMISE_LET_GO_NOTE =
  "Hester Tarn has let your promise go. She says nobody should be marked on their homework during a Deployment Crisis.";
const OFFICE_CALLED_FLAG = "office:called";
export const OFFICE_CALL_TICK = 12;
/** Only binds in a classic game: a guided one opens with its institution chapter. */
export const OFFICE_OPENING_TICK = 40;
export const OFFICE_VISIT_GAP = { minimum: 36, spread: 16 } as const;
/** News brings her back early, but never on the heels of her last letter. */
export const OFFICE_LETTERS_APART_WEEKS = 6;

/** Intervention Pressure added while a dodged question stays open. */
export const OPEN_QUESTION_PRESSURE = 8;
export const QUESTION_RETURNS_AFTER_WEEKS = 26;
export const QUESTION_EXTENDED_FOR_WEEKS = 52;

export const MAXIMUM_PROMISES = 3;
/** What a favour in hand, or an open question, is worth in the endgame. */
export const OFFICE_ENDGAME_STANDING = 4;

/** Both promises need safety research and evaluations, which guided labs unlock late. */
const PROMISES_POSSIBLE_FLAG = "office:promises-possible";
const VISIT_KEY_PREFIX = "office-visit:";
/** Her three requests for a promise, in the order she makes them. */
const PROMISE_REQUESTS: readonly string[] = [
  "base:event.office.promise",
  "base:event.office.promise-again",
  "base:event.office.promise-last",
];
const LAST_QUESTION_EVENT_ID = "base:event.office.old-question-last";
/** Trust lost when she closes a question herself, because she has stopped asking. */
export const QUESTION_CLOSED_TRUST_COST = 5;

const QUESTION_ABOUT: Readonly<Record<string, string>> = {
  "first-letter": "what a small software company needs all those GPUs for",
  reporting: "the training records, which were nearly ready",
  "incident-file": "what you would call it, if not an incident",
  "access-logs": "what is in the logs you called a trade secret",
  promise: "what the word 'promise' means",
  committee: "the eleven things you were going to write to the committee about",
};

const PARAGRAPH_TEXT: Readonly<Record<string, string>> = {
  honest: "the one you wrote, which includes you",
  convenient: "the one you wrote, which just misses you",
  elsewhere: "one somebody else wrote, mostly about you",
};

/** The folder of promises, by how often she has asked and how many the lab has made. */
const FOLDER_TEXT: readonly (readonly string[])[] = [
  ["She has a folder for them, which so far is mostly folder."],
  [
    "Her folder is still empty, so she keeps her sandwiches in it.",
    "Her folder now has one page in it, and it is yours.",
  ],
  [
    "Her folder is still empty, and holds a window open.",
    "Her folder has one page in it, which has been read a great deal.",
    "Her folder now has a label on the spine.",
  ],
];

function playerLab(state: Readonly<GameState>): LabState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Player lab is missing");
  return lab;
}

/** Hester Tarn has a desk and may write. Chapters before that belong to the opening. */
export function officeOpen(state: Readonly<GameState>): boolean {
  return opportunityEventsOpen(state) && state.run.tick >= OFFICE_OPENING_TICK;
}

/** Grows with the frontier the public can see: the name must not give away a secret model. */
function stageFor(state: Readonly<GameState>): OfficeStage {
  const capability = visibleWorldFrontierCapability(state);
  let stage = 0;
  OFFICE_STAGES.forEach((entry, index) => {
    if (capability >= entry.floor) stage = index;
  });
  return stage as OfficeStage;
}

export function officeName(state: Readonly<GameState>): string {
  // A save from before the office existed gets one on its next week.
  const stage = playerLab(state).politics.office?.stage ?? stageFor(state);
  return OFFICE_STAGES[stage]?.name ?? "Large Models Desk";
}

export function openQuestionTopic(lab: LabState): string | undefined {
  const topic = lab.flags["office:question"];
  return typeof topic === "string" ? topic : undefined;
}

export function openQuestionAbout(lab: LabState): string | undefined {
  const topic = openQuestionTopic(lab);
  return topic === undefined
    ? undefined
    : (QUESTION_ABOUT[topic] ?? "something you never quite answered");
}

export function favourOwed(lab: LabState): boolean {
  return lab.flags["office:favour"] === true;
}

/** Promises move the level trust settles at, for the rest of the game. */
export function officeTrustFloorBonus(state: Readonly<GameState>): number {
  const office = playerLab(state).politics.office;
  return office === undefined
    ? 0
    : office.promisesKept * PROMISE_KEPT_TRUST_FLOOR -
        office.promisesBroken * PROMISE_BROKEN_TRUST_FLOOR;
}

/** A friend in the building, or a folder with your name on it. */
export function officeEndgameStanding(state: Readonly<GameState>): number {
  const lab = playerLab(state);
  return (
    (favourOwed(lab) ? OFFICE_ENDGAME_STANDING : 0) -
    (openQuestionTopic(lab) === undefined ? 0 : OFFICE_ENDGAME_STANDING)
  );
}

/**
 * Turns the flags an event option has just written into standing facts: a
 * cleared flag is deleted, a dodged question gets its return date, and a promise
 * starts running from the same quote its button showed.
 */
export function settleOfficeFlags(tx: SimulationTransaction): void {
  const state = tx.read();
  const lab = playerLab(state);
  const promised = lab.flags["office:promise"];
  const starts =
    isOfficePromiseKind(promised) && lab.politics.office?.promise === undefined
      ? { kind: promised, quote: quoteOfficePromise(state, promised) }
      : undefined;
  const now = state.run.tick;
  tx.update((draft) => {
    const mutable = draft.labs[draft.run.playerLabId];
    if (mutable === undefined) throw new Error("Player lab is missing");
    const office = mutable.politics.office;
    if (mutable.flags["office:favour"] === false) delete mutable.flags["office:favour"];
    if (mutable.flags["office:question"] === false) {
      delete mutable.flags["office:question"];
      delete mutable.flags["office:question-due"];
      if (office !== undefined) delete office.questionAsksAt;
    }
    const putOff = mutable.flags["office:question-due"] === false;
    if (putOff) delete mutable.flags["office:question-due"];
    if (office === undefined) return;
    if (mutable.flags["office:question"] !== undefined) {
      if (putOff) office.questionAsksAt = tick(now + QUESTION_EXTENDED_FOR_WEEKS);
      else office.questionAsksAt ??= tick(now + QUESTION_RETURNS_AFTER_WEEKS);
    }
    if (starts !== undefined) {
      const { kind, quote } = starts;
      office.promise = {
        kind,
        ...(quote.safetyShareBasisPoints === undefined
          ? {}
          : { safetyShareBasisPoints: quote.safetyShareBasisPoints }),
        ...(quote.accessCeiling === undefined
          ? {}
          : { accessCeiling: quote.accessCeiling }),
        madeAt: now,
        dueAt: tick(now + quote.weeks),
        weeksBelow: 0,
      };
      office.promisesMade += 1;
      if (office.promisesMade >= MAXIMUM_PROMISES) {
        mutable.flags["office:folder-full"] = true;
      }
    }
  });
}

function advancePromise(tx: SimulationTransaction): void {
  const state = tx.read();
  const lab = playerLab(state);
  const promise = lab.politics.office?.promise;
  if (promise === undefined) return;
  const counted =
    state.run.tick > promise.madeAt + PROMISE_GRACE_WEEKS && belowPromisedShare(state);
  const weeksBelow = promise.weeksBelow + (counted ? 1 : 0);
  const reading = readPromise(state, promise, weeksBelow);
  if (reading === "running" && !counted) return;
  tx.update((draft) => {
    const mutable = draft.labs[draft.run.playerLabId];
    const office = mutable?.politics.office;
    if (mutable === undefined || office?.promise === undefined) return;
    if (reading === "running") {
      office.promise.weeksBelow = weeksBelow;
      return;
    }
    delete office.promise;
    delete mutable.flags["office:promise"];
    if (reading === "kept") {
      office.promisesKept += 1;
      mutable.flags["office:just-kept"] = promiseText(promise);
    } else if (reading === "broken") {
      office.promisesBroken += 1;
      mutable.flags["office:just-broken"] = promiseText(promise);
    }
  });
}

/**
 * Her letters about old questions run out. A question dodged after the last one is
 * closed for the lab when it comes due, unanswered, and that costs a little trust.
 */
function closeUnaskedQuestion(tx: SimulationTransaction): void {
  const state = tx.read();
  const lab = playerLab(state);
  const about = openQuestionAbout(lab);
  const dueAt = lab.politics.office?.questionAsksAt;
  if (
    about === undefined ||
    dueAt === undefined ||
    dueAt > state.run.tick ||
    !hasWritten(state, LAST_QUESTION_EVENT_ID)
  ) {
    return;
  }
  tx.update((draft) => {
    const mutable = draft.labs[draft.run.playerLabId];
    if (mutable?.politics.office === undefined) return;
    delete mutable.flags["office:question"];
    delete mutable.politics.office.questionAsksAt;
    mutable.politics.governmentTrust = rating(
      Math.max(0, mutable.politics.governmentTrust - QUESTION_CLOSED_TRUST_COST),
    );
  });
  writeNote(
    tx,
    "office",
    `Hester Tarn has closed an old question herself: ${about}. She has written 'no answer' on it, in pencil. Government trust −${String(QUESTION_CLOSED_TRUST_COST)}.`,
  );
}

/** The visit she is due to make, or has just made. */
export function officeVisitKey(state: Readonly<GameState>): string {
  return `${VISIT_KEY_PREFIX}${String(playerLab(state).politics.office?.visits ?? 0)}`;
}

/** When her last letter arrived, if she has written one. */
function lastVisitAt(state: Readonly<GameState>): number | undefined {
  const visits = playerLab(state).politics.office?.visits ?? 0;
  const lastKey = `${VISIT_KEY_PREFIX}${String(visits - 1)}`;
  return Object.values(state.eventInstances).find(
    ({ triggerKey }) => triggerKey === lastKey,
  )?.createdAt;
}

/** The weekly step: she grows, she visits, she checks, she remembers. */
export function updateOfficeWeekly(
  tx: SimulationTransaction,
  random: RandomOracle,
): void {
  const now = tx.read().run.tick;
  if (
    now >= OFFICE_CALL_TICK &&
    now < OFFICE_OPENING_TICK &&
    playerLab(tx.read()).flags[OFFICE_CALLED_FLAG] === undefined
  ) {
    tx.update((draft) => {
      const mutable = draft.labs[draft.run.playerLabId];
      if (mutable !== undefined) mutable.flags[OFFICE_CALLED_FLAG] = true;
    });
    writeNote(tx, "office", OFFICE_CALL_NOTE);
  }
  if (!officeOpen(tx.read())) return;

  const stage = stageFor(tx.read());
  const before = playerLab(tx.read()).politics.office;
  if (before === undefined) {
    tx.update((draft) => {
      const mutable = draft.labs[draft.run.playerLabId];
      if (mutable === undefined) return;
      mutable.politics.office = {
        stage,
        visits: 0,
        nextVisitAt: tick(now + 2),
        promisesMade: 0,
        promisesKept: 0,
        promisesBroken: 0,
      };
    });
    return;
  }
  if (
    playerLab(tx.read()).flags["office:question"] !== undefined &&
    playerLab(tx.read()).flags["office:question-due"] === undefined &&
    before.questionAsksAt === undefined
  ) {
    // Dodged before she had a desk of her own, so nobody had set a return date.
    tx.update((draft) => {
      const office = draft.labs[draft.run.playerLabId]?.politics.office;
      if (office !== undefined) {
        office.questionAsksAt = tick(now + QUESTION_RETURNS_AFTER_WEEKS);
      }
    });
  }
  if (stage > before.stage) {
    tx.update((draft) => {
      const office = draft.labs[draft.run.playerLabId]?.politics.office;
      if (office !== undefined) office.stage = stage;
    });
    const note = OFFICE_STAGES[stage]?.note;
    if (note !== undefined) writeNote(tx, "office", note);
  }

  if (tx.read().endgame.stage !== "inactive") {
    // The Deployment Crisis has its own politics. A promise still running then
    // is let go: nobody is rewarded or punished for an emergency.
    if (before.promise !== undefined) {
      tx.update((draft) => {
        const mutable = draft.labs[draft.run.playerLabId];
        if (mutable?.politics.office === undefined) return;
        delete mutable.politics.office.promise;
        delete mutable.flags["office:promise"];
      });
      writeNote(tx, "office", PROMISE_LET_GO_NOTE);
    }
    return;
  }

  const visitKey = officeVisitKey(tx.read());
  const visit = Object.values(tx.read().eventInstances).find(
    (instance) => instance.triggerKey === visitKey,
  );
  if (visit !== undefined) {
    const visits = before.visits + 1;
    const gap =
      OFFICE_VISIT_GAP.minimum +
      Math.floor(
        OFFICE_VISIT_GAP.spread *
          random.uniform(randomKey("office", "visit-gap", String(visits))),
      );
    tx.update((draft) => {
      const mutable = draft.labs[draft.run.playerLabId];
      const office = mutable?.politics.office;
      if (mutable === undefined || office === undefined) return;
      if (visit.definitionId.startsWith("base:event.office.promise-kept")) {
        delete mutable.flags["office:just-kept"];
      }
      if (visit.definitionId.startsWith("base:event.office.promise-broken")) {
        delete mutable.flags["office:just-broken"];
      }
      office.visits = visits;
      office.nextVisitAt = tick(now + gap);
    });
  }

  advancePromise(tx);

  closeUnaskedQuestion(tx);

  // She is asking it at this moment, so it is not a reason to come again.
  const stillAsking =
    visit?.definitionId.startsWith("base:event.office.old-question") === true &&
    playerLab(tx.read()).flags["office:question-due"] !== undefined;
  const promisesPossible = safetyWorkOpen(tx.read());
  const lastVisit = lastVisitAt(tx.read());
  const soonest =
    lastVisit === undefined ? now : Math.max(now, lastVisit + OFFICE_LETTERS_APART_WEEKS);
  tx.update((draft) => {
    const mutable = draft.labs[draft.run.playerLabId];
    const office = mutable?.politics.office;
    if (mutable === undefined || office === undefined) return;
    if (promisesPossible) mutable.flags[PROMISES_POSSIBLE_FLAG] = true;
    if (
      office.questionAsksAt !== undefined &&
      office.questionAsksAt <= now &&
      mutable.flags["office:question"] !== undefined
    ) {
      mutable.flags["office:question-due"] = true;
      delete office.questionAsksAt;
    }
    // Good news, bad news and old questions do not wait for the next visit.
    if (
      mutable.flags["office:just-kept"] !== undefined ||
      mutable.flags["office:just-broken"] !== undefined ||
      (mutable.flags["office:question-due"] !== undefined && !stillAsking)
    ) {
      office.nextVisitAt = tick(Math.min(office.nextVisitAt, soonest));
    }
  });
}

/** Has this letter ever been sent? */
function hasWritten(state: Readonly<GameState>, eventId: string): boolean {
  return Object.values(state.eventInstances).some(
    ({ definitionId }) => definitionId === eventId,
  );
}

/** Text every event signed by the office may use. Empty when it does not apply. */
function officeTokens(
  state: Readonly<GameState>,
): Readonly<Record<string, EventTokenValue>> {
  const lab = playerLab(state);
  const settled = lab.flags["office:just-kept"] ?? lab.flags["office:just-broken"];
  const paragraph = lab.flags["office:paragraph"];
  const asked = PROMISE_REQUESTS.filter((id) => hasWritten(state, id)).length;
  return {
    OFFICE: officeName(state),
    PROMISE: typeof settled === "string" ? settled : "",
    ABOUT: openQuestionAbout(lab) ?? "",
    PARAGRAPH: typeof paragraph === "string" ? (PARAGRAPH_TEXT[paragraph] ?? "") : "",
    FOLDER: FOLDER_TEXT[asked]?.[lab.politics.office?.promisesMade ?? 0] ?? "",
  };
}

/** The one mandatory occurrence behind every visit; the best-fitting event opens. */
export function officeVisitOccurrence(state: Readonly<GameState>):
  | {
      readonly triggerKey: string;
      readonly tokens: Readonly<Record<string, EventTokenValue>>;
    }
  | undefined {
  const lab = playerLab(state);
  const office = lab.politics.office;
  if (
    office === undefined ||
    !officeOpen(state) ||
    state.run.tick < office.nextVisitAt ||
    state.endgame.stage !== "inactive" ||
    lab.politics.interventions.some(
      (intervention) => intervention.status === "pending-event",
    ) ||
    Object.values(state.eventInstances).some(
      (instance) =>
        instance.status === "unresolved" &&
        instance.triggerKey?.startsWith(VISIT_KEY_PREFIX) === true,
    )
  ) {
    return undefined;
  }
  return { triggerKey: officeVisitKey(state), tokens: officeTokens(state) };
}

/** Is a decision of hers waiting for the player, from a visit or from a letter? */
export function officeLetterWaiting(state: Readonly<GameState>): boolean {
  return Object.values(state.eventInstances).some(
    (instance) =>
      instance.status === "unresolved" &&
      (instance.triggerKey?.startsWith(VISIT_KEY_PREFIX) === true ||
        instance.tokens["INTERVENTION_ID"] !== undefined),
  );
}

/** What choosing an option does to her memory, in the words shown on its button. */
export function officeOptionNotes(
  state: Readonly<GameState>,
  option: Readonly<EventOptionDefinition>,
): readonly string[] {
  return option.immediateEffects.flatMap((effect) => {
    if (effect.kind !== "set-flag") return [];
    switch (effect.flag) {
      case "office:favour":
        return [
          effect.value === true
            ? "She will owe you a favour"
            : "Uses up the favour she owes you",
        ];
      case "office:question":
        return [
          effect.value === false
            ? `Closes the open question: pressure −${String(OPEN_QUESTION_PRESSURE)}`
            : `Leaves a question open: pressure +${String(OPEN_QUESTION_PRESSURE)} until you answer it`,
        ];
      case "office:question-due":
        return ["The question stays open. She asks again in a year"];
      case "office:promise": {
        if (!isOfficePromiseKind(effect.value)) return [];
        const quote = quoteOfficePromise(state, effect.value);
        return [quote.terms, quote.stakes];
      }
      default:
        return [];
    }
  });
}

/** A promise cannot be kept or broken in an emergency, so none is signed in one. */
export function officeOptionBlockers(
  state: Readonly<GameState>,
  option: Readonly<EventOptionDefinition>,
): readonly string[] {
  const signs = option.immediateEffects.some(
    (effect) => effect.kind === "set-flag" && effect.flag === "office:promise",
  );
  return signs && state.endgame.stage !== "inactive"
    ? ["The Deployment Crisis has begun. She is not taking promises until it is over"]
    : [];
}

/** Does choosing this option leave Hester Tarn's question unanswered? */
export function optionOpensQuestion(option: Readonly<EventOptionDefinition>): boolean {
  return option.immediateEffects.some(
    (effect) =>
      effect.kind === "set-flag" &&
      effect.flag === "office:question" &&
      effect.value !== false,
  );
}

/** Her line on the government panel. The first that applies wins. */
export function officeNote(
  state: Readonly<GameState>,
  context: { readonly letterWaiting: boolean; readonly licensingOrWorse: boolean },
): string {
  const lab = playerLab(state);
  const office = lab.politics.office;
  if (office === undefined && !officeOpen(state)) {
    return "There is no desk for this yet. Somebody is looking for a chair.";
  }
  if (context.letterWaiting) {
    return "There is a letter from me. I tried to keep it to one page.";
  }
  if (belowPromisedShare(state)) {
    return "You are below what you promised. I count weeks. It is most of the job.";
  }
  if (context.licensingOrWorse) {
    return "People upstairs have learnt your name. I am told that is a stage.";
  }
  if (openQuestionTopic(lab) !== undefined) {
    return "I have two folders for you now. One of them is a question.";
  }
  if (office?.promise !== undefined) {
    return office.promisesBroken > 0
      ? "So far, so good. I still bring the red pen, because of last time."
      : "So far, so good. I have stopped bringing the red pen.";
  }
  if (favourOwed(lab)) {
    return "I owe you one. I have written it down, which makes it official.";
  }
  return (
    [
      "The chair is still borrowed. The questions are mine.",
      "We have a printer now. Expect more paper.",
      "The lift is working today. I took the stairs, out of habit.",
      "There is a crest on my letters now. Please ignore the crest.",
    ][office?.stage ?? stageFor(state)] ??
    "The chair is still borrowed. The questions are mine."
  );
}
