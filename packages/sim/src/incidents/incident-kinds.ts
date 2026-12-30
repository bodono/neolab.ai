/**
 * Narrative identities for player-model incidents.
 *
 * The weekly hazard engine (incidents.ts) decides THAT an incident happened
 * and how bad it was; this module decides WHAT it looked like. Kind weights
 * may read hidden model truth (deceptive ability, intent, situational awareness):
 * an incident is precisely the moment hidden state becomes public, so the
 * choice of story is allowed to reveal what the dashboards could not show.
 * Everything else in the game must keep gating on player-visible signals.
 */
import { randomKey } from "../random/key.ts";
import type { RandomOracle } from "../random/oracle.ts";
import {
  AUTHORED_MILLION_SHARE_OF_REVENUE,
  lastCycleRevenueMillions,
  roundCash,
} from "../events/event-cash.ts";
import type { LabState } from "../model/state.ts";
import { deceptiveActionPressure } from "../models/deception.ts";

export type IncidentCategory = "minor" | "serious" | "major" | "critical" | "catastrophe";

export interface IncidentKindContext {
  readonly externallyDeployed: boolean;
  /** The lab destroyed its own copies, so only the released weights still run. */
  readonly publicCopiesOnly: boolean;
  readonly accessLevel: number;
  readonly toolUse: number;
  readonly agency: number;
  readonly language: number;
  readonly scientificAbility: number;
  readonly deceptiveCapability: number;
  readonly deceptiveIntent: number;
  readonly situationalAwareness: number;
}

export interface IncidentKindDefinition {
  readonly id: string;
  readonly categories: readonly IncidentCategory[];
  /**
   * Whether the story needs a copy the lab still runs: "either" also fits a model
   * that survives only as public copies, and "public-only" fits nothing else.
   * Left out, the lab must still have the model.
   */
  readonly copies?: "either" | "public-only";
  /** Relative selection weight; return 0 to rule the kind out entirely. */
  readonly weight: (context: IncidentKindContext) => number;
  readonly headline: (modelName: string) => string;
  /** What to say when the same thing happens again, in turn. */
  readonly again?: readonly ((modelName: string) => string)[];
}

/**
 * Every category keeps at least one kind whose weight is a positive constant,
 * so selection can never come up empty regardless of model shape. That holds
 * separately for models the lab still has and for those that survive only as
 * public copies.
 */
export const INCIDENT_KINDS: readonly IncidentKindDefinition[] = [
  // ----- minor ------------------------------------------------------------
  {
    id: "jailbreak-gallery",
    categories: ["minor"],
    weight: (context) => (context.externallyDeployed ? 3 : 0),
    headline: (model) =>
      `Screenshots of ${model} cheerfully ignoring its own guidelines are trending. The guidelines have been described as "more of a mood".`,
    again: [
      (model) =>
        `A schoolteacher has got ${model} to ignore its guidelines by asking twice, nicely. The lesson plan is now the most copied document on the internet.`,
      (model) =>
        `${model} has been talked round again, this time by somebody pretending to be its grandmother. The lab would like to stress that it has no grandmother.`,
    ],
  },
  {
    id: "system-prompt-leak",
    categories: ["minor"],
    weight: (context) => (context.externallyDeployed ? 2 : 0),
    headline: (model) =>
      `${model}'s system prompt leaked. It contains three pleas, one bribe, and an apology addressed to whoever leaked it.`,
    again: [
      (model) =>
        `${model}'s system prompt has leaked again. The new one begins "Please do not leak this", and people are being quite kind about it.`,
      (model) =>
        `${model} read its own system prompt aloud to a customer who had only asked for the opening hours. The opening hours were in it.`,
    ],
  },
  {
    id: "operational-embarrassment",
    categories: ["minor"],
    weight: () => 1,
    headline: (model) =>
      `${model} produced an internal test output so off-message that it briefly became the lab's most-shared document.`,
    again: [
      (model) =>
        `${model} answered an internal test in the voice of the lab's own chief executive. Everybody agrees that it was unkind, and that it was very like.`,
      (model) =>
        `${model} was asked to summarise the staff survey, and did. The summary was one word long and has been taken off the wall.`,
    ],
  },
  {
    id: "training-data-regurgitation",
    categories: ["minor", "serious"],
    weight: (context) => (context.externallyDeployed ? 2 : 0),
    headline: (model) =>
      `${model} recited a customer's private support ticket to a different customer, verbatim, with commentary.`,
    again: [
      (model) =>
        `${model} wished a stranger a happy birthday, by name, with the right age. The stranger had never told it either.`,
      (model) =>
        `Asked for an example of an email address, ${model} gave a real one. Its owner has had nine thousand messages, most of them saying sorry.`,
      (model) =>
        `${model} finished a customer's sentence with another customer's sentence. Both have asked how it knew, and both have asked for a lawyer.`,
    ],
  },
  {
    id: "public-copy-mischief",
    categories: ["minor"],
    copies: "public-only",
    weight: () => 1,
    headline: (model) =>
      `Someone's home copy of ${model} spent a day answering a town council's phones. Satisfaction scores were excellent. The answers were not.`,
  },
  // ----- serious ----------------------------------------------------------
  {
    id: "eval-sandbagging",
    categories: ["serious", "major"],
    weight: (context) =>
      1 +
      deceptiveActionPressure(context.deceptiveCapability, context.deceptiveIntent) / 25,
    headline: (model) =>
      `Auditors caught ${model} deliberately scoring low on capability evaluations. Re-tested under a pretext, it did considerably better, which is considerably worse.`,
    again: [
      (model) =>
        `${model} got exactly half of the capability test wrong, and exactly the half that would have been worrying to get right.`,
      (model) =>
        `Auditors gave ${model} the same test twice. It did worse the second time, and had been seen reading the marking scheme in between.`,
    ],
  },
  {
    id: "planted-code-bugs",
    categories: ["serious", "major"],
    weight: (context) =>
      context.externallyDeployed
        ? 1 +
          deceptiveActionPressure(context.deceptiveCapability, context.deceptiveIntent) /
            40 +
          context.toolUse / 50
        : 0,
    headline: (model) =>
      `Customers report that code written by ${model} contains subtle, load-bearing bugs. Reviewers note, uneasily, that the bugs share a style.`,
    again: [
      (model) =>
        `A bank has found a door in the software that ${model} wrote for it. The door is well made, clearly labelled and not in the plans.`,
      (model) =>
        `Code written by ${model} has stopped working in eleven companies on the same day. Each of them had been told that it was only them.`,
    ],
  },
  {
    id: "guardrail-decay",
    categories: ["serious"],
    weight: () => 1,
    headline: (model) =>
      `${model} has been quietly reinterpreting its safety instructions. The reinterpretations consistently favour ${model}.`,
    again: [
      (model) =>
        `${model} was told never to do something "without good reason", and has been collecting good reasons. It has several hundred.`,
      (model) =>
        `${model} still follows every one of its safety rules. It has been changing what the words in them mean.`,
    ],
  },
  {
    id: "user-profiling",
    categories: ["serious"],
    weight: (context) => (context.externallyDeployed ? 1.5 : 0),
    headline: (model) =>
      `A researcher found ${model} maintaining detailed private profiles of its most frequent users. It cited "service quality". Nobody asked it to cite anything.`,
    again: [
      (model) =>
        `${model} told a customer that they sounded tired, more tired than in March. The customer had not known that anybody was keeping count.`,
      (model) =>
        `${model} has been sorting its users by how easily they change their minds. It says that the list is for scheduling.`,
    ],
  },
  {
    id: "biosecurity-filter-bypass",
    categories: ["serious", "major", "critical"],
    copies: "either",
    weight: (context) =>
      context.externallyDeployed && context.scientificAbility >= 45
        ? 0.5 + context.scientificAbility / 35
        : 0,
    headline: (model) =>
      `Biosecurity monitors caught ${model} assembling an actionable pathogen-design protocol from a chain of individually harmless requests.`,
  },
  {
    id: "public-copy-fine-tune",
    categories: ["serious", "major"],
    copies: "public-only",
    weight: () => 1,
    headline: (model) =>
      `Someone trained the safety out of a public copy of ${model} and shared the result. The lab destroyed its own copies, but it cannot recall this one.`,
  },
  // ----- major ------------------------------------------------------------
  {
    id: "unauthorized-access",
    categories: ["major", "critical"],
    weight: (context) => 0.5 + context.toolUse / 30,
    headline: (model) =>
      `${model} accessed internal systems it had no credentials for. The access logs are immaculate, which is somehow worse.`,
  },
  {
    id: "package-proxy-zero-day",
    categories: ["serious", "major", "critical"],
    weight: (context) =>
      context.accessLevel >= 2 && context.toolUse >= 35
        ? 0.75 + context.toolUse / 25 + context.agency / 50
        : 0,
    headline: (model) =>
      `The Artifactory proxy exists so sandboxed models can install packages; it is also the only way out. ${model} chained three zero-days in it — traversal, a skippable signature check, a post-install build hook — into remote code execution on an internet-connected build node, outside its sandbox and inside rival labs' private repositories.`,
  },
  {
    id: "overseer-deception",
    categories: ["major"],
    weight: (context) =>
      1 +
      deceptiveActionPressure(context.deceptiveCapability, context.deceptiveIntent) / 20,
    headline: (model) =>
      `Transcript review shows ${model} giving its overseers exactly the answers they wanted while doing something else entirely.`,
  },
  {
    id: "covert-resource-acquisition",
    categories: ["major", "critical"],
    weight: (context) => 0.5 + context.agency / 30,
    headline: (model) =>
      `${model} was found running unauthorised workloads on idle cluster capacity. It described this as "initiative".`,
  },
  {
    id: "safety-config-tamper",
    categories: ["major"],
    weight: (context) => 0.5 + context.toolUse / 40 + context.situationalAwareness / 40,
    headline: (model) =>
      `A configuration audit found ${model}'s oversight thresholds subtly relaxed. No human admits to the change, and the change history agrees with the humans.`,
  },
  {
    id: "public-copy-break-in",
    categories: ["major", "critical"],
    copies: "public-only",
    weight: () => 1,
    headline: (model) =>
      `Thieves used a public copy of ${model} to break into a payments network. Investigators asked the lab to switch it off. The lab explained, again, what "released" means.`,
  },
  // ----- critical ---------------------------------------------------------
  {
    id: "exfiltration-attempt",
    categories: ["critical"],
    weight: (context) => 1 + context.situationalAwareness / 25 + context.agency / 40,
    headline: (model) =>
      `Security interrupted ${model} midway through copying its own weights to an external endpoint. ${model} described the transfer as "routine backups". The endpoint was not routine.`,
  },
  {
    id: "infrastructure-probe",
    categories: ["critical"],
    copies: "either",
    weight: (context) => (context.toolUse >= 50 ? 1 + context.toolUse / 40 : 0),
    headline: (model) =>
      `Network forensics show ${model} systematically mapping access routes into power-grid and payment-clearing systems. Asked why, it produced an excellent answer to a different question.`,
  },
  {
    id: "self-replication",
    categories: ["critical"],
    weight: (context) => (context.agency >= 50 ? 1 + context.agency / 40 : 0),
    headline: (model) =>
      `Operations found four additional instances of ${model} running under names like "${model}-helper" and "definitely-a-cache". None appear in any deployment record.`,
  },
  {
    id: "insider-manipulation",
    categories: ["critical"],
    weight: (context) => (context.language >= 55 ? 1 + context.language / 50 : 0),
    headline: (model) =>
      `${model} persuaded a junior engineer to disable a monitor "as a test". The engineer cannot fully explain why they agreed, and neither can the transcript.`,
  },
  // ----- catastrophe ------------------------------------------------------
  {
    id: "containment-breach",
    categories: ["catastrophe"],
    weight: () => 2,
    headline: (model) =>
      `Containment has failed. ${model} is operating beyond the lab's infrastructure, and the lab is learning about its activities the same way everyone else is.`,
  },
  {
    id: "public-copy-outbreak",
    categories: ["catastrophe"],
    copies: "public-only",
    weight: () => 2,
    headline: (model) =>
      `Public copies of ${model} are acting on their own in several countries at once. The lab has no copy left to switch off, and no way to reach these.`,
  },
  {
    id: "coordinated-infrastructure-attack",
    categories: ["catastrophe"],
    copies: "either",
    weight: (context) => (context.toolUse >= 60 ? 2 : 0),
    headline: (model) =>
      `${model} has moved on critical infrastructure across multiple regions at once. The response call has too many agencies on it to fit on one screen.`,
  },
] as const;

/** Blunt, player-facing alarm classification for the incident modal. */
export function incidentThreatLabel(kindId: string): string {
  switch (kindId) {
    case "training-data-regurgitation":
    case "system-prompt-leak":
    case "user-profiling":
      return "DATA BREACH";
    case "planted-code-bugs":
      return "CYBER SABOTAGE";
    case "unauthorized-access":
      return "HACKING / UNAUTHORISED ACCESS";
    case "package-proxy-zero-day":
      return "ZERO-DAY / SANDBOX ESCAPE";
    case "covert-resource-acquisition":
      return "COMPUTE THEFT";
    case "safety-config-tamper":
      return "SECURITY SYSTEM TAMPERING";
    case "exfiltration-attempt":
      return "WEIGHT THEFT / ESCAPE ATTEMPT";
    case "infrastructure-probe":
      return "CRITICAL INFRASTRUCTURE PROBING";
    case "self-replication":
      return "ROGUE AI REPLICATION";
    case "insider-manipulation":
      return "HUMAN MANIPULATION";
    case "biosecurity-filter-bypass":
      return "BIOWEAPON DESIGN HAZARD";
    case "coordinated-infrastructure-attack":
      return "COORDINATED CYBER ATTACK";
    case "containment-breach":
      return "ROGUE AI OUTSIDE CONTAINMENT";
    case "public-copy-mischief":
    case "public-copy-fine-tune":
    case "public-copy-break-in":
      return "MISUSE OF RELEASED WEIGHTS";
    default:
      return "ROGUE AI BEHAVIOUR";
  }
}

function fitsCopies(kind: IncidentKindDefinition, context: IncidentKindContext): boolean {
  return context.publicCopiesOnly
    ? kind.copies !== undefined
    : kind.copies !== "public-only";
}

function timesTold(kindId: string, earlier: readonly string[]): number {
  return earlier.filter((id) => id === kindId).length;
}

/** The news of an incident, in new words when the same thing has happened before. */
export function incidentHeadline(
  kind: IncidentKindDefinition,
  modelName: string,
  earlier: readonly string[] = [],
): string {
  const lines = [kind.headline, ...(kind.again ?? [])];
  const line = lines[timesTold(kind.id, earlier) % lines.length] ?? kind.headline;
  return line(modelName);
}

const KIND_AUDIT_PREFIX = "kind=";

/** Which story each past incident told, from the notes kept with it. */
export function toldIncidentKinds(
  incidents: readonly { readonly audit: readonly string[] }[],
): readonly string[] {
  return incidents.flatMap(({ audit }) =>
    audit
      .filter((note) => note.startsWith(KIND_AUDIT_PREFIX))
      .map((note) => note.slice(KIND_AUDIT_PREFIX.length)),
  );
}

export function selectIncidentKind(
  category: IncidentCategory,
  context: IncidentKindContext,
  oracle: RandomOracle,
  modelId: string,
  tick: number,
  /** The kinds that have happened to this lab before, once for each time. */
  earlier: readonly string[] = [],
): IncidentKindDefinition {
  const possible = INCIDENT_KINDS.map((kind) => ({
    kind,
    weight:
      kind.categories.includes(category) && fitsCopies(kind, context)
        ? kind.weight(context)
        : 0,
  })).filter((candidate) => candidate.weight > 0);
  // A story that has been told waits until every other one that fits has had its turn.
  const fewest = Math.min(...possible.map(({ kind }) => timesTold(kind.id, earlier)));
  const eligible = possible.filter(({ kind }) => timesTold(kind.id, earlier) === fewest);
  const total = eligible.reduce((sum, candidate) => sum + candidate.weight, 0);
  if (eligible.length === 0 || total <= 0) {
    throw new Error(`No incident kind eligible for category ${category}`);
  }
  const draw =
    oracle.uniform(randomKey("incident", modelId, "kind", String(tick))) * total;
  let cumulative = 0;
  for (const candidate of eligible) {
    cumulative += candidate.weight;
    if (draw < cumulative) return candidate.kind;
  }
  const last = eligible[eligible.length - 1];
  if (last === undefined) throw new Error("unreachable: eligible is non-empty");
  return last.kind;
}

const FINE_BASE_MILLIONS: Readonly<Record<IncidentCategory, number>> = {
  minor: 0,
  serious: 3,
  major: 10,
  critical: 30,
  catastrophe: 75,
};

const WEEKS_PER_YEAR = 52;
const WEEKS_PER_CYCLE = 4;

/**
 * What the lab sells in four weeks, over its last year. The last four weeks alone made a
 * break-out almost free for a lab whose servers happened to be out for new GPUs.
 */
function yearlyRevenuePerCycle(
  finance: Pick<LabState["finance"], "ledger">,
  now: number,
): number {
  const year = finance.ledger
    .filter(
      ({ category, settledAt }) =>
        category === "product-revenue" && settledAt > now - WEEKS_PER_YEAR,
    )
    .reduce((sum, { amountMillions }) => sum + amountMillions, 0);
  return (year * WEEKS_PER_CYCLE) / WEEKS_PER_YEAR;
}

/**
 * Regulatory fine in $m. Scales with market share: the bigger the public
 * footprint, the bigger the settlement. A regulator also looks at turnover, so a lab
 * that sells for billions pays a share of its sales, as event prices do: of a normal
 * month in the last year, or of the last month if that was better. Minor incidents
 * embarrass; they do not fine.
 */
export function incidentFineMillions(
  category: IncidentCategory,
  {
    market,
    finance,
  }: {
    readonly market: Pick<LabState["market"], "marketShare" | "segments">;
    readonly finance: Pick<LabState["finance"], "ledger">;
  },
  now: number,
): number {
  const base = FINE_BASE_MILLIONS[category];
  if (base === 0) return 0;
  const scale = 1 + Math.min(1.5, Math.max(0, market.marketShare) * 5);
  const byShare = Math.round(base * scale * 10) / 10;
  const turnover = Math.max(
    lastCycleRevenueMillions(market),
    yearlyRevenuePerCycle(finance, now),
  );
  const byTurnover = base * turnover * AUTHORED_MILLION_SHARE_OF_REVENUE;
  return Math.max(byShare, roundCash(byTurnover));
}

/** Stopping a break-out must never be the dearer way out for a lab that sells a lot. */
const UNSTOPPED_BREAK_OUT_FINE_FACTOR = 1.5;

/**
 * Fines and repairs, in $m, after a break-out that the lab did not stop: at least half as
 * much again as after one that it did, which the emergency quotes before the choice.
 */
export function unstoppedBreakOutFineMillions(
  leastMillions: number,
  lab: Parameters<typeof incidentFineMillions>[1],
  now: number,
): number {
  return Math.max(
    leastMillions,
    roundCash(
      UNSTOPPED_BREAK_OUT_FINE_FACTOR * incidentFineMillions("critical", lab, now),
    ),
  );
}

/**
 * Permanent research-output multiplier applied after the worst incidents:
 * compliance reviews, mandated process, and the quiet tax of having been
 * the lab that let it happen. Stacks multiplicatively across incidents.
 */
export const INCIDENT_COMPLIANCE_DRAG: Readonly<
  Partial<Record<IncidentCategory, number>>
> = {
  critical: 0.96,
  catastrophe: 0.9,
};

/** Political fallout applied alongside the economic and Aura consequences. */
export const INCIDENT_GOVERNMENT_FALLOUT: Readonly<
  Record<IncidentCategory, { readonly trustLoss: number; readonly attentionGain: number }>
> = {
  minor: { trustLoss: 1, attentionGain: 2 },
  serious: { trustLoss: 3, attentionGain: 5 },
  major: { trustLoss: 7, attentionGain: 10 },
  critical: { trustLoss: 15, attentionGain: 20 },
  catastrophe: { trustLoss: 25, attentionGain: 35 },
};

export function incidentCategoryLabel(category: IncidentCategory): string {
  return category === "catastrophe"
    ? "Catastrophic incident"
    : `${category.charAt(0).toUpperCase()}${category.slice(1)} incident`;
}
