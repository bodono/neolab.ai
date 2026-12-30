import { contentId, type CompiledContent, type ContentId } from "@neolab/content-schema";

import { getEndingDefinition } from "../endgame/endings.ts";
import {
  ENDING_SCORE_GROUPS,
  endingScoreGroup,
  scoreFinishedGameByTodaysRules,
  type EndingScoreGroup,
} from "../engine/final-score.ts";
import { SCORE_CATEGORY_IDS } from "../engine/score.ts";
import {
  PROSPERITY_PROGRAMME_IDS,
  PROSPERITY_PROGRAMMES,
} from "../prosperity/prosperity.ts";
import { publicWorksSteps } from "../prosperity/public-works.ts";
import type {
  FinalScoreRecord,
  GameState,
  ScoreCategoryId,
  ScoreLedgerEntry,
} from "../model/state.ts";

export interface ScoreEntryView {
  readonly key: string;
  readonly tick: number;
  readonly categoryId: ScoreCategoryId;
  readonly amount: number;
  readonly amountLabel: string;
  readonly explanation: string;
}

export interface ScoreCategoryView {
  readonly id: ScoreCategoryId;
  readonly name: string;
  readonly colour: string;
  readonly total: number;
  readonly entries: readonly ScoreEntryView[];
}

/** What each kind of ending does to the score, best first. */
export interface EndingScoreView {
  readonly id: EndingScoreGroup;
  readonly label: string;
  readonly effectLabel: string;
}

/** Player-visible ledger. Ending-only truth exists here only after settlement emitted it. */
export interface ScoreView {
  readonly scoreVersion: string;
  /** The running sum in whole points. It can go below zero (GDD section 41.5). */
  readonly displayTotal: number;
  readonly runningTotal: number;
  readonly categoryTotals: Readonly<Record<ScoreCategoryId, number>>;
  readonly entries: readonly ScoreEntryView[];
  readonly categories: readonly ScoreCategoryView[];
  readonly endings: readonly EndingScoreView[];
  readonly final?: FinalScoreRecord;
  /** What the ending did to the final score, in a sentence. */
  readonly endingVerdict?: string;
}

const ENDING_SCORE_WORDS: Readonly<
  Record<EndingScoreGroup, { readonly label: string; readonly verdict: string }>
> = {
  full: {
    label: "You win, and people would have chosen this future",
    verdict:
      "You won, and people would have chosen this future. The ending doubles your score.",
  },
  qualified: {
    label: "You win, with a few footnotes",
    verdict: "You won, with a few footnotes. The ending adds half as much again.",
  },
  survival: {
    label: "Nobody wins, because the race stops",
    verdict:
      "Nobody won, because the race stopped. The ending leaves your score as it was.",
  },
  loss: {
    label: "Somebody else wins, or the lab goes under",
    verdict:
      "The lab lost, but people are still around to talk about it. The ending halves your score.",
  },
  "loss-of-control": {
    label: "People lose control of an AI for good",
    verdict:
      "The good work still counts, but people no longer hold the off switch. A quarter of your score is left.",
  },
  extinction: {
    label: "Nobody is left: a point off for every person",
    verdict:
      "Nobody is left to count the points. The ending takes one away for every person there was, and there were eight billion.",
  },
};

const BELOW_ZERO_VERDICT =
  "Your score is below zero, so nothing multiplies it. It has enough problems.";

const EXPLANATIONS: Readonly<Record<string, string>> = Object.freeze({
  "score.paper.world-first": "World-first scientific landmark",
  "score.paper.rediscovery": "Independent scientific rediscovery",
  "score.paper.publication.publish-openly": "Published landmark openly",
  "score.paper.publication.controlled-publication":
    "Published landmark under controlled access",
  "score.paper.publication.keep-secret": "Kept landmark private",
  "score.paper.publication.release-everything":
    "Released landmark and supporting materials",
  "score.research.domain-level-50": "Research reached level 50",
  "score.research.domain-level-80": "Research reached level 80",
  "score.research.generic-advance": "Completed a research advance",
  "score.facility.first": "Completed a campus facility",
  "score.capability-tier.first-reached": "First arrival at a capability tier",
  "score.coalition.charter-ratified": "Ratified a coalition charter",
  "score.prosperity.readiness-60": "Prosperity Programme reached 60 readiness",
  "score.prosperity.readiness-80": "Prosperity Programme reached 80 readiness",
  "score.prosperity.public-works": "Finished a public programme",
  "score.prosperity.demonstration-completed": "Completed a prosperity demonstration",
  "score.prosperity.distribution-plan-ratified": "Ratified a broad distribution plan",
  "score.safety.first-broad-evaluation-suite":
    "Completed a broad adversarial evaluation suite",
  "score.safety.first-deep-interpretability-audit":
    "Completed a deep interpretability audit",
  "score.safety.first-external-audit": "Completed an independent external safety review",
  "score.safety.practice-level": "Safety Practice reached a new level",
  "score.safety.fully-tested-model":
    "Tested a model all the way up at a new capability tier",
  "score.safety.severe-anomaly-resolved": "Resolved a severe anomaly before deployment",
  "score.safety.the-brakes-worked":
    "THE BRAKES WORKED — permanently archived a dangerous candidate",
  "score.safety.penalty.unresolved-severe-anomaly":
    "Penalty: severe anomaly remained unresolved at the ending",
  "score.safety.penalty.near-escape":
    "Penalty: a contained critical incident was a near escape",
  "score.safety.penalty.concealed-critical-anomaly":
    "Penalty: critical anomaly evidence was concealed",
  "score.safety.penalty.player-caused-loss-of-control":
    "Penalty: the deployment lost control of the candidate",
  "score.ending.base-award": "The final ending",
});

function withThousands(points: number): string {
  return String(points).replace(/\B(?=(\d{3})+$)/g, ",");
}

function titleFromId(id: string): string {
  const tail = (id.split(":").at(-1) ?? id).replace(/^ending\./, "");
  return tail
    .split(/[./-]/g)
    .filter(Boolean)
    .map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`)
    .join(" ");
}

function sourceName(
  entry: ScoreLedgerEntry,
  content?: CompiledContent,
): string | undefined {
  const id = entry.source.id;
  if (id === undefined) return undefined;
  const paper = content?.papers.definitions[id];
  if (paper !== undefined) return paper.title;
  // The source of a facility award is the building itself, so its name comes from the key.
  if (entry.key.startsWith("facility/completion/")) {
    const definitionId = entry.key.slice("facility/completion/".length);
    return content?.facilities[definitionId]?.displayName ?? titleFromId(definitionId);
  }
  if (entry.key.startsWith("prosperity/")) {
    const programmeId = PROSPERITY_PROGRAMME_IDS.find((candidate) =>
      entry.key.split("/").includes(candidate),
    );
    return programmeId === undefined
      ? undefined
      : PROSPERITY_PROGRAMMES[programmeId].displayName;
  }
  // Awards settled with the ending carry it as their source; only the ending's own award
  // should name it.
  if (entry.source.kind === "ending") {
    return entry.key.startsWith("ending/")
      ? getEndingDefinition(contentId(id)).displayName
      : undefined;
  }
  const research =
    content?.research.capabilityDomains[id] ??
    content?.research.safetyPrograms[id] ??
    content?.research.genericAdvances[id];
  if (research !== undefined) return research.name;
  // A record made during the run has only a serial number, which tells the player nothing.
  return id.startsWith("run:") ? undefined : titleFromId(id);
}

/** Awards whose key says which one it is. */
function namedAward(key: string): string | undefined {
  const [family, award, detail, step] = key.split("/");
  if (family === "safety" && award === "practice-level" && detail !== undefined) {
    return `Safety Practice reached level ${detail}`;
  }
  if (family === "safety" && award === "fully-tested-model" && detail !== undefined) {
    return `Tested a Tier ${detail} model all the way up`;
  }
  if (family === "prosperity" && award === "public-works") {
    const programmeId = PROSPERITY_PROGRAMME_IDS.find((id) => id === detail);
    const name =
      programmeId === undefined
        ? undefined
        : publicWorksSteps(programmeId).find(
            (candidate) => String(candidate.step) === step,
          )?.name;
    return name === undefined ? undefined : `Finished a public programme: ${name}`;
  }
  return undefined;
}

function projectEntry(
  entry: ScoreLedgerEntry,
  content?: CompiledContent,
): ScoreEntryView {
  const capabilityTierPrefix = "race/capability-tier-first/";
  if (entry.key.startsWith(capabilityTierPrefix)) {
    const level = Number(entry.key.slice(capabilityTierPrefix.length));
    const definition = Number.isInteger(level)
      ? content?.capabilityTiers.orderedIds
          .map((id) => content.capabilityTiers.definitions[id])
          .find((candidate) => candidate?.level === level)
      : undefined;
    return {
      key: entry.key,
      tick: entry.tick,
      categoryId: entry.categoryId,
      amount: entry.amount,
      amountLabel: `${entry.amount > 0 ? "+" : ""}${withThousands(entry.amount)}`,
      explanation:
        definition === undefined
          ? `Reached capability Tier ${String(level)}`
          : `Reached Tier ${String(level)} · ${definition.name}`,
    };
  }
  const named = namedAward(entry.key);
  const explanation =
    named ?? EXPLANATIONS[entry.explanationKey] ?? titleFromId(entry.explanationKey);
  const source = named === undefined ? sourceName(entry, content) : undefined;
  return {
    key: entry.key,
    tick: entry.tick,
    categoryId: entry.categoryId,
    amount: entry.amount,
    amountLabel: `${entry.amount > 0 ? "+" : ""}${withThousands(entry.amount)}`,
    explanation: source === undefined ? explanation : `${explanation}: ${source}`,
  };
}

function endingVerdict(endingId: ContentId, rawScore: number): string {
  const group = endingScoreGroup(endingId);
  return group !== "extinction" && rawScore < 0
    ? BELOW_ZERO_VERDICT
    : ENDING_SCORE_WORDS[group].verdict;
}

export function calculateScoreView(
  state: GameState,
  content?: CompiledContent,
): ScoreView {
  const categoryTotals = Object.fromEntries(
    SCORE_CATEGORY_IDS.map((id) => [id, 0]),
  ) as Record<ScoreCategoryId, number>;
  const { endingId } = state.run;
  const { final } = state.score;
  const endingPoints =
    final === undefined || endingId === undefined
      ? undefined
      : content?.scoreRules.endingBasePoints[endingId];
  // A game that finished under older rules shows what its ending is worth today.
  const ledger = state.score.entries.map((entry) =>
    endingPoints !== undefined && entry.key === `ending/${String(endingId)}`
      ? { ...entry, amount: endingPoints }
      : entry,
  );
  let runningTotal = 0;
  for (const entry of ledger) {
    runningTotal += entry.amount;
    categoryTotals[entry.categoryId] += entry.amount;
  }
  const entries = ledger.map((entry) => projectEntry(entry, content));
  const categoryDefinitions = new Map(
    content?.scoreRules.categories.map((definition) => [definition.id, definition]),
  );
  const categories = SCORE_CATEGORY_IDS.map((id) => ({
    id,
    name: categoryDefinitions.get(id)?.name ?? titleFromId(id),
    colour: categoryDefinitions.get(id)?.colour ?? "#8b96a8",
    total: categoryTotals[id],
    entries: entries.filter((entry) => entry.categoryId === id),
  }));
  const todays =
    final === undefined || endingId === undefined || content === undefined
      ? undefined
      : scoreFinishedGameByTodaysRules(
          final.categoryTotals,
          state.run.difficultyId,
          endingId,
          content.scoreRules,
        );
  return {
    scoreVersion: state.score.scoreVersion,
    displayTotal: Math.floor(runningTotal),
    runningTotal,
    categoryTotals,
    entries,
    categories,
    endings:
      content === undefined
        ? []
        : ENDING_SCORE_GROUPS.map((id) => ({
            id,
            label: ENDING_SCORE_WORDS[id].label,
            effectLabel:
              id === "extinction"
                ? withThousands(
                    Math.min(...Object.values(content.scoreRules.endingBasePoints)),
                  )
                : `×${String(content.scoreRules.victoryClassMultiplier[id])}`,
          })),
    ...(final === undefined
      ? {}
      : {
          final: structuredClone({ ...final, ...todays }),
        }),
    ...(todays === undefined || endingId === undefined
      ? {}
      : { endingVerdict: endingVerdict(endingId, todays.rawScore) }),
  };
}
