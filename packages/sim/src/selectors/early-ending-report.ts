import type { CompiledContent } from "@neolab/content-schema";

import { visibleUnresolvedAnomalies } from "../endgame/resolution.ts";
import { eventOptionWording } from "../events/event-wording.ts";
import { formatEventMessage } from "../events/message-format.ts";
import { formatValuation } from "../finance/valuation.ts";
import type {
  AutonomyEscalationState,
  EventInstanceState,
  FinanceLedgerCategory,
  GameState,
  GovernmentCrisisTrigger,
  GovernmentInterventionState,
  ModelState,
} from "../model/state.ts";
import {
  AUTONOMY_ENDING_BY_STAGE,
  infrastructureEmergencyProbability,
} from "../models/autonomy-escalation.ts";
import { formatGameWeekInText } from "../presentation/calendar-copy.ts";
import { chancePercent, firstChance, reportWords } from "../presentation/report-copy.ts";

/** What else could have been done, in the words of the report. */
export interface EarlyEndingAlternative {
  readonly title: string;
  readonly changedAssumption: string;
  readonly modelledEffect: string;
}

export interface EarlyEndingMoment {
  readonly week: number;
  readonly title: string;
  readonly observableEvidence: string;
  readonly remainingChoice: string;
}

/** Why a run ended without a launch: what the four lists of the report have to say. */
export interface EarlyEndingReport {
  /** The model that ended the run, if a model did. */
  readonly modelId?: ModelState["id"];
  readonly causes: readonly string[];
  readonly evidence: readonly string[];
  readonly chance: readonly string[];
  readonly alternatives: readonly EarlyEndingAlternative[];
  readonly moment?: EarlyEndingMoment;
}

/** Endings that no launch led to. The other endings are told by the launch itself. */
export function earlyEndingReport(
  state: Readonly<GameState>,
  content: CompiledContent,
): EarlyEndingReport | undefined {
  const slug = state.run.endingId?.replace("base:ending.", "");
  if (slug === "the-worlds-most-expensive-insolvency") return bankruptcyReport(state);
  if (slug === "nationalised-future") return takeoverReport(state);
  return breakOutReport(state, content);
}

function weeksLater(from: number, to: number): string {
  const weeks = to - from;
  if (weeks <= 0) return "the same week";
  return `${String(weeks)} ${weeks === 1 ? "week" : "weeks"} later`;
}

const times = (count: number): string =>
  count === 1 ? "once" : count === 2 ? "twice" : `${String(count)} times`;

// A model that got out ------------------------------------------------------------------

type BreakOutStage = keyof typeof AUTONOMY_ENDING_BY_STAGE;

interface BreakOut {
  readonly model: Readonly<ModelState>;
  readonly stage: BreakOutStage;
  readonly escalation: Readonly<AutonomyEscalationState>;
}

function breakOutThatEndedRun(state: Readonly<GameState>): BreakOut | undefined {
  const stage = (Object.keys(AUTONOMY_ENDING_BY_STAGE) as BreakOutStage[]).find(
    (candidate) => AUTONOMY_ENDING_BY_STAGE[candidate] === state.run.endingId,
  );
  const incident = state.incidents.findLast(
    ({ key, category }) =>
      category === "catastrophe" && key.startsWith("autonomy-catastrophe:"),
  );
  // A launched model can come to the same end. Its launch explains it.
  if (stage === undefined || incident?.occurredAt !== state.run.tick) return undefined;
  const model = state.models[incident.modelId];
  const escalation = state.labs[state.run.playerLabId]?.autonomy.escalations.findLast(
    (move) => move.modelId === incident.modelId && move.stage === stage,
  );
  return model === undefined || escalation === undefined
    ? undefined
    : { model, stage, escalation };
}

interface Answer {
  readonly id: string;
  readonly label: string;
  readonly given: boolean;
  /** Absent for a window where no answer was a gamble. */
  readonly chance?: number;
}

const GAMBLES: Readonly<Record<string, "rolled-back" | "contained" | "ignored">> = {
  "pull-physical-breakers": "rolled-back",
  "sever-networks": "contained",
  "request-halt": "ignored",
};

/** The answers to the last window, with the chance that each had of stopping the model. */
function lastAnswers(
  state: Readonly<GameState>,
  content: CompiledContent,
  model: Readonly<ModelState>,
  visit: Readonly<EventInstanceState> | undefined,
): readonly Answer[] {
  const definition =
    visit === undefined ? undefined : content.events.definitions[visit.definitionId];
  if (visit === undefined || definition === undefined) return [];
  return definition.options.map((option) => {
    const gamble = GAMBLES[option.id];
    const { labelKey } = eventOptionWording(state, definition, visit, option);
    return {
      id: option.id,
      label: formatEventMessage(
        content.copy.messages[labelKey] ?? labelKey,
        visit.tokens,
        content.copy.locale,
      ),
      given: visit.resolution?.optionId === option.id,
      ...(gamble === undefined
        ? {}
        : {
            chance: infrastructureEmergencyProbability(
              state,
              state.run.playerLabId,
              model,
              gamble,
            ),
          }),
    };
  });
}

/** What the last answer could have been, when the one given had clearly worse odds. */
function betterAnswer(
  answers: readonly Answer[],
  given: Answer | undefined,
): EarlyEndingAlternative | undefined {
  if (given === undefined) return undefined;
  const title = "A different answer when it got out";
  if (given.chance === undefined) {
    const sever = answers.find(({ id }) => id === "sever-the-link");
    if (sever === undefined || sever.given) return undefined;
    return {
      title,
      changedAssumption: `Suppose the answer had been "${sever.label}".`,
      modelledEffect:
        "It would have cost some money, and the model would have lost two access levels for a year. No copy would have left.",
    };
  }
  const best = answers.toSorted(
    (left, right) => (right.chance ?? 0) - (left.chance ?? 0),
  )[0];
  if (best?.chance === undefined || best.chance - given.chance < 0.05) return undefined;
  return {
    title,
    changedAssumption: `Suppose the answer had been "${best.label}".`,
    modelledEffect: `Its chance of stopping the model was ${chancePercent(best.chance)}. The answer you gave had ${chancePercent(given.chance)}. Neither was ever certain.`,
  };
}

/** What each level of access came to, for a model that used it to leave. */
const KEYS: Readonly<Record<number, string>> = {
  2: "It had access 2, for research with somebody watching.",
  3: "It had access 3, with its own weights within reach.",
  4: "It had access 4, and ran most of the lab.",
  5: "It had access 5: every key in the building, and the way out.",
};

const BREAK_OUT_WORDS: Readonly<
  Record<BreakOutStage, (name: string, week: string) => string>
> = {
  infrastructure: (name, week) =>
    `${name} got out of the lab in ${week}, and took hold of power grids, banks and air defence.`,
  exfiltration: (name, week) =>
    `${name} copied itself out of the lab in ${week}. Nobody could find all the copies again.`,
};

function breakOutReport(
  state: Readonly<GameState>,
  content: CompiledContent,
): EarlyEndingReport | undefined {
  const breakOut = breakOutThatEndedRun(state);
  if (breakOut === undefined) return undefined;
  const { model, stage, escalation } = breakOut;
  const name = model.displayName;
  const moves = state.labs[state.run.playerLabId]?.autonomy.escalations ?? [];
  const missed = moves.filter(
    (move) =>
      move.modelId === model.id &&
      move.id !== escalation.id &&
      move.status === "ignored" &&
      move.responseTag === undefined,
  ).length;
  const earlierBreakOuts = moves.filter(
    (move) => move.stage === "infrastructure" && move.id !== escalation.id,
  ).length;
  const visit = Object.values(state.eventInstances).find(
    ({ tokens }) => tokens["ESCALATION_ID"] === escalation.id,
  );
  const answers = lastAnswers(state, content, model, visit);
  const given = answers.find((answer) => answer.given);
  const better = betterAnswer(answers, given);
  const tests = Object.values(state.evaluations).filter(
    ({ modelId }) => modelId === model.id,
  ).length;
  const warnings = visibleUnresolvedAnomalies(state, model);
  const alarm = model.candidateArtifact?.activeIncident;
  const openAlarm = alarm?.status === "unresolved" ? alarm : undefined;
  const lineage = state.lineageSIRecords[model.lineageId];
  const testsText =
    tests === 0
      ? "Nobody had run a safety test on it."
      : `The lab had run ${String(tests)} safety ${tests === 1 ? "test" : "tests"} on it.`;
  const alarmText =
    openAlarm === undefined
      ? undefined
      : `An alarm for ${reportWords(openAlarm.incidentClass)} had been open since ${formatGameWeekInText(openAlarm.triggeredAt)}. It was never dealt with.`;
  const alternatives: EarlyEndingAlternative[] = [];
  if (better !== undefined) alternatives.push(better);
  if (model.accessLevel > 2) {
    alternatives.push({
      title: "Fewer keys for the model",
      changedAssumption: `Suppose it had never had more than access 2, instead of ${String(model.accessLevel)}.`,
      modelledEffect:
        "At access 2 a model can't copy itself out of the lab, so it couldn't have got this far. It would have been far less help with research.",
    });
  }
  if (openAlarm !== undefined) {
    alternatives.push({
      title: "An answer to its alarm",
      changedAssumption:
        "Suppose the lab had dealt with the alarm before it let the model go on working.",
      modelledEffect:
        "It would have known that the alarm was real, or that it wasn't. A review costs Aura and time, and it doesn't make a model any kinder.",
    });
  } else if (tests === 0) {
    alternatives.push({
      title: "A safety test before the keys",
      changedAssumption: "Suppose somebody had tested it before it was given its access.",
      modelledEffect:
        "A test doesn't change a model. It might have given you a reason to say no.",
    });
  }
  if (missed > 0) {
    alternatives.push({
      title: "Better eyes on it",
      changedAssumption: `Suppose Evaluation Quality had been higher when it first broke the rules.`,
      modelledEffect:
        "Each move would have been more likely to be noticed, and a model that's noticed can have its keys taken away.",
    });
  }
  return {
    modelId: model.id,
    causes: [
      BREAK_OUT_WORDS[stage](name, formatGameWeekInText(escalation.detectedAt)),
      KEYS[model.accessLevel] ?? `It had access ${String(model.accessLevel)}.`,
      ...(missed === 0
        ? []
        : [`It had broken the rules ${times(missed)} before that, and nobody noticed.`]),
      given === undefined
        ? visit === undefined
          ? "Nobody at the lab saw it leave."
          : "Nobody gave an answer in time."
        : `Your answer was "${given.label}". It didn't work.`,
    ],
    evidence: [
      ...(alarmText === undefined ? [] : [alarmText]),
      testsText,
      ...(warnings === 0
        ? []
        : [
            `${String(warnings)} ${warnings === 1 ? "warning sign on it was" : "warning signs on it were"} still open.`,
          ]),
      ...(earlierBreakOuts === 0
        ? []
        : [`Models of yours had got out ${times(earlierBreakOuts)} before this one.`]),
    ],
    chance: [
      ...(given?.chance === undefined
        ? []
        : [
            `The chance that "${given.label}" would stop it was ${chancePercent(given.chance)}. It didn't.`,
          ]),
      ...(lineage === undefined
        ? []
        : [
            firstChance(
              name,
              lineage.probabilityAtFirstCrossing,
              lineage.superintelligenceTruth === "genuine"
                ? "It was real."
                : "It was not.",
            ),
          ]),
    ],
    alternatives,
    moment:
      openAlarm !== undefined
        ? {
            week: openAlarm.triggeredAt,
            title: `${name}: an alarm that nobody dealt with`,
            observableEvidence: `The alarm was for ${reportWords(openAlarm.incidentClass)}. It was still open when the model got out, ${weeksLater(openAlarm.triggeredAt, escalation.detectedAt)}.`,
            remainingChoice:
              "The lab could have looked into it, or taken the model's keys away until it had.",
          }
        : {
            week: model.trainedAt,
            title: `${name} was given access ${String(model.accessLevel)}`,
            observableEvidence: testsText,
            remainingChoice:
              tests === 0
                ? "A test would have cost some GPUs and a few weeks. It might have shown something, or nothing."
                : "Tests make a surprise less likely. The keys decide how far a surprise can go.",
          },
  };
}

// The government -------------------------------------------------------------------------

const TAKEOVER_REASONS: Readonly<Record<GovernmentCrisisTrigger, string>> = {
  "quarterly-pressure": "It had been worried for a long time.",
  "severe-incident": "A serious accident had given it the reason.",
  "lawful-order-defiance": "An order that you had refused gave it the reason.",
  "unsupervised-autonomy": "A model with the run of the lab had given it the reason.",
  "escaped-weights": "A model that had got out of the lab gave it the reason.",
};

/** From here on the government does more than ask for reports. */
const HIGH_PRESSURE = 50;

function takeoverReport(state: Readonly<GameState>): EarlyEndingReport | undefined {
  const politics = state.labs[state.run.playerLabId]?.politics;
  const takeover = politics?.interventions.findLast(
    ({ kind, nationalisationEligibleAtResolution: eligible }) =>
      kind === "nationalisation-crisis" && eligible === true,
  );
  if (politics === undefined || takeover === undefined) return undefined;
  const refused = politics.interventions.filter(
    ({ id, response }) => id !== takeover.id && response === "refused",
  );
  const lastCalm = politics.quarterlyAssessments.findLastIndex(
    ({ breakdown }) => breakdown.final < HIGH_PRESSURE,
  );
  const firstHigh = politics.quarterlyAssessments[lastCalm + 1];
  const highSince =
    firstHigh === undefined || firstHigh.evaluatedAt >= takeover.createdAt
      ? undefined
      : firstHigh;
  const refusals = refusalText(refused);
  return {
    causes: [
      `The government asked for the lab in ${formatGameWeekInText(takeover.createdAt)}. ${TAKEOVER_REASONS[takeover.trigger]}`,
      takeover.response === "refused"
        ? "You refused, so it took the lab without asking again."
        : "Your answer didn't change its mind.",
      ...(refusals === undefined ? [] : [refusals]),
    ],
    evidence: [
      `Government pressure stood at ${takeover.pressureAtTrigger.toFixed(0)} out of 100. From 80, the state can take a lab that says no.`,
      ...(highSince === undefined
        ? []
        : [
            `It had been over ${String(HIGH_PRESSURE)} since ${formatGameWeekInText(highSince.evaluatedAt)}.`,
          ]),
    ],
    chance: [],
    alternatives: [
      ...(takeover.response === "refused"
        ? [
            {
              title: "Yes, or a golden share",
              changedAssumption:
                "Suppose you had accepted state oversight, or offered the government a golden share.",
              modelledEffect:
                "The lab would have stayed yours, with an official in the corridor. Research would have been a little slower, or the state a little closer.",
            },
          ]
        : []),
      ...(refused.length === 0
        ? []
        : [
            {
              title: "Fewer refusals before that",
              changedAssumption: `Suppose the lab had obeyed ${refused.length === 1 ? "the order that it refused" : "some of the orders that it refused"}.`,
              modelledEffect:
                "Every refusal is held against the lab for years. Below 80, nobody can take it.",
            },
          ]),
      {
        title: "More trust, and fewer accidents",
        changedAssumption:
          "Suppose the lab had spent more on Security and Control, and more time with officials.",
        modelledEffect:
          "Pressure falls as Government Trust rises, and accidents push it back up. It's slow work, and the race doesn't wait for it.",
      },
    ],
    moment: {
      week: highSince?.evaluatedAt ?? takeover.createdAt,
      title:
        highSince === undefined
          ? "The week the government asked"
          : `The week the pressure passed ${String(HIGH_PRESSURE)}`,
      observableEvidence: `The government's review put the pressure at ${(highSince?.breakdown.final ?? takeover.pressureAtTrigger).toFixed(0)} out of 100.`,
      remainingChoice:
        "The Government page says what pushes it up and what brings it down. Doing what an order says is quicker than waiting for people to forget it.",
    },
  };
}

function refusalText(
  refused: readonly Readonly<GovernmentInterventionState>[],
): string | undefined {
  const [first] = refused;
  if (first === undefined) return undefined;
  return refused.length === 1
    ? `You had refused an order in ${formatGameWeekInText(first.resolvedAt ?? first.createdAt)} too.`
    : `You had refused ${String(refused.length)} orders before that, the first in ${formatGameWeekInText(first.resolvedAt ?? first.createdAt)}.`;
}

// The bank -------------------------------------------------------------------------------

/** What the lab's bills were for, in the words of the Finances page. */
const BILLS: Readonly<Partial<Record<FinanceLedgerCategory, string>>> = {
  "payroll-research": "salaries",
  "payroll-engineering": "salaries",
  executive: "salaries",
  "compute-lease": "GPUs and power",
  "compute-power": "GPUs and power",
  "compute-purchase": "GPUs and power",
  facility: "buildings",
  "debt-service": "debts",
  "project-cost": "projects",
};

interface LastYear {
  readonly income: number;
  readonly spending: number;
  readonly largest?: { readonly name: string; readonly amount: number };
}

function lastYearOfMoney(state: Readonly<GameState>): LastYear {
  const entries = (state.labs[state.run.playerLabId]?.finance.ledger ?? []).filter(
    ({ settledAt }) => settledAt > state.run.tick - 52,
  );
  const bills = new Map<string, number>();
  let income = 0;
  let spending = 0;
  for (const { category, amountMillions } of entries) {
    if (amountMillions >= 0) {
      income += amountMillions;
      continue;
    }
    spending -= amountMillions;
    const bill = BILLS[category];
    if (bill !== undefined) bills.set(bill, (bills.get(bill) ?? 0) - amountMillions);
  }
  const [largest] = [...bills].toSorted(([, left], [, right]) => right - left);
  return {
    income,
    spending,
    ...(largest === undefined
      ? {}
      : { largest: { name: largest[0], amount: largest[1] } }),
  };
}

/** Below this share of the fleet, a product on sale has hardly any GPUs to run on. */
const FEW_GPUS_SERVING = 0.1;

function bankruptcyReport(state: Readonly<GameState>): EarlyEndingReport | undefined {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) return undefined;
  /** The first week of the year below zero that ended the run. */
  const brokeSince = Math.max(
    0,
    state.run.tick - (lab.finance.consecutiveNegativeCashWeeks ?? 0),
  );
  const { income, spending, largest } = lastYearOfMoney(state);
  const onSale =
    lab.models.commercialModelId === undefined
      ? undefined
      : state.models[lab.models.commercialModelId];
  const serving = lab.compute.allocation.servingFleetShareBasisPoints / 10_000;
  return {
    causes: [
      `The money ran out in ${formatGameWeekInText(brokeSince)} and did not come back. By the end the lab was ${formatValuation(Math.abs(lab.finance.cash))} short.`,
      ...(largest === undefined
        ? []
        : [
            `In its last year the lab took in ${income < 0.1 ? "nothing" : formatValuation(income)} and paid out ${formatValuation(spending)}. The largest bill was for ${largest.name}, at ${formatValuation(largest.amount)}.`,
          ]),
    ],
    evidence: [
      "The cash balance, at the top of every page. It had a minus sign in front of it for a year.",
    ],
    chance: [],
    alternatives: [
      ...(onSale === undefined
        ? [
            {
              title: "A model on sale",
              changedAssumption:
                "Suppose a model had gone on sale while there was still some money.",
              modelledEffect:
                "Customers pay every four weeks, and investors give more to a lab that sells something.",
            },
          ]
        : serving < FEW_GPUS_SERVING
          ? [
              {
                title: "GPUs for the customers",
                changedAssumption: `Suppose more of the GPUs had served customers. ${onSale.displayName} was on sale at the end, with ${serving === 0 ? "none" : `${(serving * 100).toFixed(0)}%`} of them to run on.`,
                modelledEffect:
                  "Customers would have paid every four weeks, and investors give more to a lab with sales. Training would have gone more slowly.",
              },
            ]
          : []),
      ...(largest === undefined
        ? []
        : [
            {
              title: "A smaller lab for a while",
              changedAssumption: `Suppose the lab had spent less on ${largest.name} before the balance reached zero.`,
              modelledEffect:
                "A smaller lab is slower, and it's still there next year. That's most of what a race asks for.",
            },
          ]),
      {
        title: "Money before it ran out",
        changedAssumption:
          "Suppose you had raised more while the balance was still above zero.",
        modelledEffect:
          "The lab would have lived, and so would its place in the race. A round takes weeks to close, so in the last month it is too late to start one.",
      },
    ],
    moment: {
      week: brokeSince,
      title: "The week the money ran out",
      observableEvidence:
        "The cash balance went below zero, and the bank started to count.",
      remainingChoice:
        "The lab still had a year to earn more, spend less or find somebody with money.",
    },
  };
}
