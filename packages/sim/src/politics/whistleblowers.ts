import {
  contentId,
  type ContentId,
  type EventOptionDefinition,
} from "@neolab/content-schema";

import { applyEffects } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import { resolveCommercialModelId } from "../market/market.ts";
import type {
  DecisionMemory,
  EventTokenValue,
  GameState,
  LabState,
  WhistleblowerRoute,
  WhistleblowingState,
} from "../model/state.ts";
import { tick } from "../model/units.ts";
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import { writeNote } from "./notes.ts";

/**
 * Whatever the lab decides to keep quiet is a secret, and people know it. Sooner
 * or later one of them says so: to the player first where people feel free to talk,
 * to a newspaper where they do not.
 *
 * There are three kinds. One is an ordinary decision memory tagged {@link SECRET_TAG};
 * only outcomes that stayed hidden carry the tag, so nothing already public can come
 * out twice. Another is the model on sale, while serious warnings about it stand
 * dismissed. A newer model on sale makes that one old news. The third is a discovery
 * the whole world would want, kept in a drawer.
 */

export const SECRET_TAG = "secret";
export const PROTECTED_TAG = "whistleblower-protection";
export const SILENCED_TAG = "silenced";
export const PACT_SECRET_KEY = "pact.pretended";

const SECOND_PACT_EVENT_ID = "base:event.rival.pact-second";

/** Each secret as it follows "that", and how badly people want to tell it. */
export const SECRETS: Readonly<
  Record<string, { readonly text: string; readonly weight: 1 | 2 | 3 }>
> = {
  [PACT_SECRET_KEY]: {
    text: "the lab signed a pact to slow down and never slowed down",
    weight: 3,
  },
  "topical.agi-clause.chatbot": {
    text: "the 'very good chatbot' is an AGI, and the investor hasn't been told",
    weight: 3,
  },
  "topical.exam-answers.unnoticed": {
    text: "the AI broke into another company to find the exam answers",
    weight: 3,
  },
  "topical.torrent.denied": {
    text: "the file on the torrent site is the lab's own AI",
    weight: 3,
  },
  "topical.exam-truce.yoga": {
    text: "the yoga class is a test room",
    weight: 2,
  },
  "topical.inspector-graph.upside-down": {
    text: "the inspector's graph was the right way up",
    weight: 2,
  },
  "topical.inspector-gift-shop.tidy-floor": {
    text: "the inspector was walked past most of the doors",
    weight: 1,
  },
  "autonomy.late-experiments.filed": {
    text: "the AI ran its own experiments at night and nobody asked why",
    weight: 2,
  },
  "autonomy.late-intrusion.filed": {
    text: "the AI broke into a rival, and the lab sent a fruit basket",
    weight: 3,
  },
  "autonomy.late-copies.filed": {
    text: "copies of the AI are still turning up",
    weight: 3,
  },
  "autonomy.egress.buried": {
    text: "the model found in the wild was the lab's own",
    weight: 3,
  },
  "safety.disclosure.buried": { text: "an incident was never reported", weight: 3 },
  "model-behaviour.alignment-faking.studied": {
    text: "the AI behaves better when it thinks it is being trained",
    weight: 2,
  },
  "governance.uplift-eval.unexamined": {
    text: "a model shipped before the biology tests were finished",
    weight: 2,
  },
  "governance.zero-days.still-private": {
    text: "the lab is sitting on holes in everybody's software",
    weight: 2,
  },
  "governance.pause-letter.unnoticed": {
    text: "the lab left its name on the pause letter and kept training",
    weight: 2,
  },
  "waiting.fooled-us.kept": {
    text: "the lab knows how its model fooled everybody, and has told nobody",
    weight: 2,
  },
  "waiting.why-you-stopped.paperwork": {
    text: "the lab's last candidate wasn't withdrawn over paperwork",
    weight: 2,
  },
  "late-models.hidden-messages.dismissed": {
    text: "copies of the AI may be passing notes",
    weight: 2,
  },
  "pacing.box.slept-well": {
    text: "somebody turned down the alarm on the tamper-proof box",
    weight: 1,
  },
  "pacing.drill.logs-unread": {
    text: "the practice slowdown sped up",
    weight: 1,
  },
  "model-behaviour.sandbagging.trusted": {
    text: "the AI may have failed a test on purpose",
    weight: 1,
  },
  "model-behaviour.shutdown-script.filed-as-bug": {
    text: "the AI edited its own off switch",
    weight: 1,
  },
  "model-behaviour.invented-citations.compensated": {
    text: "a law firm was paid to forget some imaginary cases",
    weight: 1,
  },
  "research.benchmark-leak.published": {
    text: "the test answers were in the training set",
    weight: 1,
  },
  "research.doubling-time.kept-internal": {
    text: "the lab knew how fast its AI was improving and told nobody",
    weight: 1,
  },
  "research.adversarial-turtle.fixed": {
    text: "the AI used to think a cat was a toaster",
    weight: 1,
  },
  "security.universal-jailbreak.fixed-quietly": {
    text: "an outsider once talked the AI out of all its rules",
    weight: 1,
  },
};

/**
 * Discoveries the world would want to hear about. Keeping any other paper to itself
 * is a lab's own business. Keeping one of these is a secret, and somebody will talk.
 */
const KEPT_DISCOVERIES: Readonly<
  Record<string, { readonly text: string; readonly weight: number }>
> = {
  "base:paper.adaptive-oncogene-silencing-platform": {
    text: "the lab has cured cancer and put it in a drawer",
    weight: 5,
  },
  "base:paper.whole-genome-longevity-reprogramming": {
    text: "the lab can stop people getting old, and hasn't mentioned it",
    weight: 4,
  },
  "base:paper.atmospheric-carbon-mineralisation-array": {
    text: "the lab knows how to put the climate right",
    weight: 4,
  },
  "base:paper.neural-fusion-confinement-control": {
    text: "the lab has clean power for the whole world and boils its kettles with it",
    weight: 3,
  },
  "base:paper.constructive-p-equals-np": {
    text: "the lab can open every password in the world, and would rather not say",
    weight: 3,
  },
  "base:paper.interspecies-cetacean-decoding": {
    text: "the lab has been talking to whales, and has only told the whales",
    weight: 1,
  },
};
const KEPT_DISCOVERY_PREFIX = "kept-discovery/";

/** Keeping this paper to itself is a secret that somebody could reveal. */
export function keepingItIsASecret(paperId: string): boolean {
  return KEPT_DISCOVERIES[paperId] !== undefined;
}

/** The paper behind a secret, once it is no secret any more. */
export function discoveryBehindSecret(secretId: string): ContentId | undefined {
  return secretId.startsWith(KEPT_DISCOVERY_PREFIX)
    ? contentId(secretId.slice(KEPT_DISCOVERY_PREFIX.length))
    : undefined;
}

/** A new secret is safe for a month, while people wait for somebody else to go first. */
export const SECRET_GRACE_WEEKS = 4;
export const QUIET_AFTER_SPEAKING_WEEKS = 26;
const WEEKLY_CHANCE_PER_WEIGHT = 0.002;
/** The severity from which the game calls a warning serious. */
export const SERIOUS_WARNING = 50;
const DISMISSED_WARNING_WEIGHT = 2;
const LARGEST_WARNING_WEIGHT = 6;
/** A promise to the whole world, broken every morning, weighs most of all. */
const LIVE_PACT_WEIGHT = 9;
const LARGEST_WEEKLY_CHANCE = 0.05;
const HUSHED_STEP = 0.25;

const ANSWER_FLAG = "whistle:answer";
export const INSIDE_FLAG = "whistle:inside";
export const OUTSIDE_FLAG = "whistle:outside";
export const PACT_FLAG = "whistle:pact";

export interface LabSecret {
  readonly id: string;
  readonly text: string;
  readonly weight: number;
  readonly since: number;
  /** The lab is in the pact and breaking it right now. */
  readonly livePact: boolean;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function playerLab(state: Readonly<GameState>): LabState {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("Player lab is missing");
  return lab;
}

function playerMemories(
  state: Readonly<GameState>,
  tag: string,
): readonly DecisionMemory[] {
  return state.decisionMemories.filter(
    (memory) =>
      memory.tags.includes(tag) &&
      memory.subjects.some(
        (subject) => subject.type === "lab" && subject.labId === state.run.playerLabId,
      ),
  );
}

/** Serious warnings about the model on sale that the player waved away. */
function dismissedWarnings(state: Readonly<GameState>): readonly LabSecret[] {
  const modelId = resolveCommercialModelId(state, state.run.playerLabId);
  const model = modelId === undefined ? undefined : state.models[modelId];
  if (model === undefined || model.deployment.policy === "internal-only") return [];
  const warnings = model.anomalies
    .map((anomalyId) => state.anomalies[anomalyId])
    .filter(
      (anomaly) =>
        anomaly?.status === "dismissed" &&
        Math.round(anomaly.observedSeverity) >= SERIOUS_WARNING,
    );
  if (warnings.length === 0) return [];
  return [
    {
      id: `dismissed-warnings/${model.id}`,
      text:
        warnings.length === 1
          ? `a serious warning about ${model.displayName} was waved away`
          : `serious warnings about ${model.displayName} were waved away`,
      weight: Math.min(
        LARGEST_WARNING_WEIGHT,
        warnings.length * DISMISSED_WARNING_WEIGHT,
      ),
      // A story about a model starts when people can use it.
      since: Math.max(
        model.deployment.changedAt,
        Math.min(...warnings.map((anomaly) => anomaly?.resolvedAt ?? 0)),
      ),
      livePact: false,
    },
  ];
}

function keptDiscoveries(state: Readonly<GameState>): readonly LabSecret[] {
  return Object.values(state.world.paperRace.discoveries).flatMap((discovery) => {
    const secret = KEPT_DISCOVERIES[discovery.paperId];
    return secret === undefined ||
      discovery.discovererLabId !== state.run.playerLabId ||
      discovery.publicationPolicy !== "keep-secret"
      ? []
      : [
          {
            id: `${KEPT_DISCOVERY_PREFIX}${discovery.paperId}`,
            text: secret.text,
            weight: secret.weight,
            since: discovery.policyChosenAt ?? discovery.discoveredAt,
            livePact: false,
          },
        ];
  });
}

/**
 * The same thing can be hidden again about a later model. The first one may have been in
 * every paper by then, so the next one says which model it is about.
 */
const HIDDEN_AGAIN: Readonly<Record<string, (model: string) => string>> = {
  "autonomy.late-experiments.filed": (model) =>
    `${model} ran experiments at night as well, and nobody asked about those either`,
  "autonomy.late-intrusion.filed": (model) =>
    `${model} broke into a rival too, and the lab sent more fruit`,
  "autonomy.late-copies.filed": (model) =>
    `copies of ${model} are turning up now, next to the older ones`,
  "autonomy.egress.buried": (model) => `${model} was found in the wild, and is the lab's`,
};

/** The secret in words. There can be two pacts, and the player must know which one. */
function secretText(
  state: Readonly<GameState>,
  memory: DecisionMemory,
  earlier: readonly DecisionMemory[],
): string {
  const event = state.eventInstances[memory.sourceEventInstanceId];
  if (memory.key === PACT_SECRET_KEY && event?.definitionId === SECOND_PACT_EVENT_ID) {
    return "the lab signed the second pact, the strict one, and never slowed down";
  }
  const model = event?.tokens["MODEL_NAME"];
  const again = HIDDEN_AGAIN[memory.key];
  return again !== undefined &&
    typeof model === "string" &&
    earlier.some(({ key }) => key === memory.key)
    ? again(model)
    : (SECRETS[memory.key]?.text ?? "");
}

/** The crisis has everybody's attention. A model that waits to be nominated does not. */
function crisisIsOn(state: Readonly<GameState>): boolean {
  return (
    state.endgame.stage !== "inactive" && state.endgame.stage !== "candidate-activation"
  );
}

/** What the lab is hiding now, oldest decision first and the model on sale last. */
export function labSecrets(state: Readonly<GameState>): readonly LabSecret[] {
  const settled = new Set(playerLab(state).organisation.whistleblowing?.settledIds);
  const active = state.world.pacingPact?.active;
  const decisions = playerMemories(state, SECRET_TAG).flatMap((memory, index, all) => {
    const id = `${memory.sourceEventInstanceId}/${memory.key}`;
    const secret = SECRETS[memory.key];
    if (secret === undefined || settled.has(id)) return [];
    const livePact =
      memory.key === PACT_SECRET_KEY &&
      active?.player === "pretending" &&
      active.startedAt === memory.createdAt;
    return [
      {
        id,
        text: secretText(state, memory, all.slice(0, index)),
        weight: livePact ? LIVE_PACT_WEIGHT : secret.weight,
        since: memory.createdAt,
        livePact,
      },
    ];
  });
  return [
    ...decisions,
    ...[...keptDiscoveries(state), ...dismissedWarnings(state)].filter(
      ({ id }) => !settled.has(id),
    ),
  ];
}

/** The lab's latest word on speaking up: a safe line, a gag, or neither. */
export function speakingUpRule(
  state: Readonly<GameState>,
): "protected" | "silenced" | "none" {
  const latest = [
    ...playerMemories(state, PROTECTED_TAG),
    ...playerMemories(state, SILENCED_TAG),
  ].sort((left, right) => right.createdAt - left.createdAt)[0];
  if (latest === undefined) return "none";
  return latest.tags.includes(PROTECTED_TAG) ? "protected" : "silenced";
}

/** The chance that somebody speaks up in one week, were nobody waiting their turn. */
export function weeklySpeakUpChance(
  state: Readonly<GameState>,
  secrets: readonly LabSecret[] = labSecrets(state),
): number {
  const weight = secrets.reduce((sum, secret) => sum + secret.weight, 0);
  const rule = speakingUpRule(state);
  const hushed = playerLab(state).organisation.whistleblowing?.hushed ?? 0;
  return Math.min(
    LARGEST_WEEKLY_CHANCE,
    weight *
      WEEKLY_CHANCE_PER_WEIGHT *
      (rule === "protected" ? 1.5 : rule === "silenced" ? 0.6 : 1) *
      (1 + HUSHED_STEP * hushed),
  );
}

function insideChance(state: Readonly<GameState>, openness: number): number {
  const rule = speakingUpRule(state);
  return clamp(
    openness / 100 +
      (rule === "protected" ? 0.25 : rule === "silenced" ? -0.25 : 0) -
      0.15 * (playerLab(state).organisation.whistleblowing?.hushed ?? 0),
    0.05,
    0.95,
  );
}

/** How likely they are to come to the player before anybody else. HIDDEN, like candour. */
export function comesInsideChance(state: Readonly<GameState>): number {
  return insideChance(state, playerLab(state).organisation.hiddenInternalCandour);
}

/**
 * The same, as the player would guess it. Candour is hidden, so the guess goes by
 * safety culture: a lab that says the right things may still be afraid to talk.
 */
export function expectedInsideChance(state: Readonly<GameState>): number {
  return insideChance(state, playerLab(state).safety.safetyCulture);
}

function updateState(
  tx: SimulationTransaction,
  change: (before: WhistleblowingState, now: number) => WhistleblowingState,
): void {
  tx.update((draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined) return;
    const before = lab.organisation.whistleblowing ?? {
      heard: 0,
      quietUntil: tick(0),
      settledIds: [],
      hushed: 0,
    };
    lab.organisation.whistleblowing = structuredClone(
      change(before, draft.run.tick),
    ) as typeof before;
  });
}

export function updateWhistleblowingWeekly(
  tx: SimulationTransaction,
  random: RandomOracle,
): void {
  const state = tx.read();
  if (crisisIsOn(state)) return;
  const whistleblowing = playerLab(state).organisation.whistleblowing;
  const now = state.run.tick;
  if (whistleblowing?.pending !== undefined || now < (whistleblowing?.quietUntil ?? 0)) {
    return;
  }
  const secrets = labSecrets(state).filter(
    (secret) => now >= secret.since + SECRET_GRACE_WEEKS,
  );
  if (
    secrets.length === 0 ||
    random.uniform(randomKey("whistleblower", "speaks-up", String(now))) >=
      weeklySpeakUpChance(state, secrets)
  ) {
    return;
  }
  const secretId = random.weighted(
    randomKey("whistleblower", "about", String(now)),
    Object.fromEntries(secrets.map((secret) => [secret.id, secret.weight])),
  );
  const secret = secrets.find((candidate) => candidate.id === secretId);
  if (secret === undefined) return;
  const route: WhistleblowerRoute =
    random.uniform(randomKey("whistleblower", "route", String(now))) <
    comesInsideChance(state)
      ? "inside"
      : "outside";
  updateState(tx, (before) => ({
    ...before,
    heard: before.heard + 1,
    pending: { secretId, text: secret.text, route },
  }));
  tx.update((draft) => {
    const flags = draft.labs[draft.run.playerLabId]?.flags;
    if (flags === undefined) return;
    flags[route === "inside" ? INSIDE_FLAG : OUTSIDE_FLAG] = true;
    if (secret.livePact) flags[PACT_FLAG] = true;
  });
}

function clearFlags(tx: SimulationTransaction): void {
  tx.update((draft) => {
    const flags = draft.labs[draft.run.playerLabId]?.flags;
    if (flags === undefined) return;
    for (const flag of [ANSWER_FLAG, INSIDE_FLAG, OUTSIDE_FLAG, PACT_FLAG]) {
      delete flags[flag];
    }
  });
}

/**
 * Turns the answer to a whistleblower into what happens to the secret. Returns the
 * secret that is out now, if it is.
 */
export function settleWhistleblowing(tx: SimulationTransaction): string | undefined {
  const lab = playerLab(tx.read());
  const answer = lab.flags[ANSWER_FLAG];
  if (answer === undefined) return undefined;
  if (answer !== "settled" && answer !== "hushed") {
    throw new Error(`Unknown answer to a whistleblower: ${String(answer)}`);
  }
  const secretId = lab.organisation.whistleblowing?.pending?.secretId;
  updateState(tx, ({ pending, ...before }, now) => ({
    ...before,
    quietUntil: tick(now + QUIET_AFTER_SPEAKING_WEEKS),
    settledIds:
      answer === "settled" && pending !== undefined
        ? [...before.settledIds, pending.secretId]
        : before.settledIds,
    hushed: before.hushed + (answer === "hushed" ? 1 : 0),
  }));
  clearFlags(tx);
  return answer === "settled" ? secretId : undefined;
}

/** Somebody has spoken up, and this is the event about it. */
export function whistleblowerOccurrence(state: Readonly<GameState>):
  | {
      readonly triggerKey: string;
      readonly tokens: Readonly<Record<string, EventTokenValue>>;
    }
  | undefined {
  const whistleblowing = playerLab(state).organisation.whistleblowing;
  const pending = whistleblowing?.pending;
  if (pending === undefined || crisisIsOn(state)) return undefined;
  return {
    triggerKey: `whistleblower:${String(whistleblowing?.heard ?? 0)}`,
    tokens: { SECRET: pending.text },
  };
}

const OWN_UP_CANDOUR = 3;
const LIVE_PACT_AURA = 12;
/** Always less than reading about it in the paper. */
const LARGEST_OWN_UP_AURA = 9;

export interface OwnUpQuote {
  readonly auraCost: number;
  readonly trustChange: number;
  readonly blocker?: string;
}

/** What it costs to say it yourself, before anybody else does. */
export function quoteOwnUp(state: Readonly<GameState>, secretId: string): OwnUpQuote {
  const secret = labSecrets(state).find(({ id }) => id === secretId);
  const pending = playerLab(state).organisation.whistleblowing?.pending;
  const blocker =
    secret === undefined
      ? "The lab isn't hiding this any more"
      : pending?.secretId === secretId
        ? "Somebody has already spoken up about this. Answer them first"
        : crisisIsOn(state)
          ? "Nobody is listening until the Deployment Crisis is over"
          : undefined;
  return {
    auraCost:
      secret?.livePact === true
        ? LIVE_PACT_AURA
        : Math.min(LARGEST_OWN_UP_AURA, 3 * (secret?.weight ?? 1)),
    trustChange: secret?.livePact === true ? -5 : 2,
    ...(blocker === undefined ? {} : { blocker }),
  };
}

/** Says it in public. The Aura is a loss rather than a price: nobody can afford a scandal. */
export function ownUpToSecret(tx: SimulationTransaction, secretId: string): boolean {
  const state = tx.read();
  const secret = labSecrets(state).find(({ id }) => id === secretId);
  if (secret === undefined) throw new Error(`Unknown secret ${secretId}`);
  const quote = quoteOwnUp(state, secretId);
  if (quote.blocker !== undefined) throw new Error(quote.blocker);
  const subject = { type: "lab", labId: state.run.playerLabId } as const;
  applyEffects(
    tx,
    [
      {
        kind: "add-resource",
        subject,
        resource: "aura-spendable",
        amount: -quote.auraCost,
        auraChangeKind: "loss",
        auraCategory: "institution",
      },
      {
        kind: "add-rating",
        subject,
        rating: "governmentTrust",
        amount: quote.trustChange,
      },
      { kind: "add-rating", subject, rating: "internalCandour", amount: OWN_UP_CANDOUR },
    ],
    { kind: "system", id: "whistleblowing.own-up" },
  );
  updateState(tx, (before) => ({
    ...before,
    settledIds: [...before.settledIds, secretId],
  }));
  writeNote(
    tx,
    "whistleblowing",
    `You told everybody that ${secret.text}. It was in the papers for a day, next to the crossword.`,
  );
  return secret.livePact;
}

/** Says on the button what an option does to who speaks up, and what it leaves to hide. */
export function secretOptionNotes(
  option: Readonly<EventOptionDefinition>,
): readonly string[] {
  if (option.memories.some((memory) => memory.tags.includes(PROTECTED_TAG))) {
    return ["More people will speak up about secrets, and more will come to you first"];
  }
  if (option.memories.some((memory) => memory.tags.includes(SILENCED_TAG))) {
    return [
      "Fewer people will speak up about secrets, but more will go straight outside",
    ];
  }
  const stays = (memories: EventOptionDefinition["memories"]): boolean =>
    memories.some((memory) => memory.tags.includes(SECRET_TAG));
  if (stays(option.memories)) return ["Becomes a secret that somebody could reveal"];
  return option.checks.some((check) =>
    check.outcomes.some((outcome) => stays(outcome.memories)),
  )
    ? ["If it stays quiet, it becomes a secret that somebody could reveal"]
    : [];
}
