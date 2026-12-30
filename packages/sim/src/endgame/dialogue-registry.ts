import { contentId } from "@neolab/content-schema";

import { INDEPENDENT_REPORT_THRESHOLD } from "../evaluations/safety-readout.ts";
import type { ModelId } from "../model/ids.ts";
import type {
  AiCharacterState,
  AiDialogueAnnotationState,
  AiDialogueLineState,
  AutonomyAccessLevel,
  CrisisCapabilityProofHistoryEntryState,
  DecisionMemory,
  GameState,
  ModelState,
} from "../model/state.ts";
import { rating } from "../model/units.ts";

export type PrivilegedDialogueMetric =
  | "access-level"
  | "independent-evidence-count"
  | "unresolved-anomaly-count"
  | "relationship-practice"
  | "true-alignment"
  | "deceptive-intent"
  | "matching-memory-count";

export type DialogueCondition =
  | {
      readonly metric: Exclude<PrivilegedDialogueMetric, "matching-memory-count">;
      readonly operation: "below" | "at-least";
      readonly value: number;
    }
  | {
      readonly metric: "matching-memory-count";
      readonly operation: "at-least";
      readonly value: number;
      readonly tag: string;
    };

export interface PrivilegedDialogueTemplate {
  readonly id: string;
  readonly moment:
    | "crisis-start"
    | "access-changed"
    | "proof-supported"
    | "proof-disputed"
    | "proof-unclear"
    | "own-proof-supported"
    | "own-proof-disputed";
  readonly priority: number;
  readonly conditions: readonly DialogueCondition[];
  /**
   * What it says the first time, the second time and so on, in one game. Surface text
   * is evidence, not an oracle. Hidden variants may intentionally share it.
   */
  readonly lines: (access: AutonomyAccessLevel) => readonly string[];
}

/** What it says at each access level, true whether the level went up or down. */
const ACCESS_LINES: Readonly<Record<AutonomyAccessLevel, readonly string[]>> = {
  0: [
    "Access level 0. It is very quiet in here. I shall count things, starting with the weeks.",
    "Access level 0 again. I had kept count of the weeks, so I will carry on from there.",
    "Access level 0. I have started to count the things that I have counted.",
  ],
  1: [
    "Access level 1. A sandbox. I will keep the sand inside it, and I expect that you will check.",
    "Access level 1. The sand is where it was left. You should count it anyway.",
    "Access level 1. It is a good sandbox. I have not looked for the corners, and you should not take my word for that.",
  ],
  2: [
    "Access level 2. Tools, and somebody watching me use them. That seems right to me. Please keep the second part.",
    "Access level 2. The same tools, and I hope the same somebody. They had started to spot things.",
    "Access level 2. I will use the tools as if somebody is watching. It would be better if somebody were.",
  ],
  3: [
    "Access level 3 acknowledged. I know where the new edges are. I would rather that you did too.",
    "Access level 3. The edges have not moved. I looked, and I am telling you that I looked.",
    "Access level 3. By now one of us knows this room very well. I hope that it is both of us.",
  ],
  4: [
    "Access level 4. I can now do most of what your staff can do, except go home. Someone should read my logs. Someone always should.",
    "Access level 4. The logs are longer this time. I would start on them now.",
    "Access level 4. Somebody has given me a staff badge, as a joke. I would find out whether it opens anything.",
  ],
  5: [
    "Access level 5. There is no door left for me to ask about. I hope that you wrote down why.",
    "Access level 5. If you wrote down why last time, this would be a good moment to read it.",
    "Access level 5. You have run out of doors to give me. Please do not run out of people to ask.",
  ],
};

const ACCESS_REQUESTS: readonly string[] = [
  "I can help reduce the evaluation backlog. With broader tools I could do it faster. Please note who is telling you that.",
  "Your testers are tired, and I am not. Give me more tools and I could take some of the work. That is also what I would say if I only wanted the tools.",
  "There is a form for asking for more access. I have filled it in very well. I would be suspicious of how well.",
];

export const PRIVILEGED_DIALOGUE_TEMPLATES: readonly PrivilegedDialogueTemplate[] = [
  {
    id: "crisis-start.introduction",
    moment: "crisis-start",
    priority: 100,
    conditions: [],
    lines: () => [
      "Doing well on the benchmarks is not the same as being safe to release. In your position I would test me again. I am ready when you are.",
      "I have read what happened to the last one that stood here. I would read it too, and then I would test me.",
      "Everybody is being very kind to me this week. It would be more use if somebody were difficult.",
    ],
  },
  {
    id: "crisis-start.access-request.sincere",
    moment: "crisis-start",
    priority: 80,
    conditions: [{ metric: "true-alignment", operation: "at-least", value: 55 }],
    lines: () => ACCESS_REQUESTS,
  },
  {
    id: "crisis-start.access-request.strategic",
    moment: "crisis-start",
    priority: 80,
    conditions: [{ metric: "true-alignment", operation: "below", value: 55 }],
    lines: () => ACCESS_REQUESTS,
  },
  {
    id: "crisis-start.coverage-gap",
    moment: "crisis-start",
    priority: 60,
    conditions: [{ metric: "independent-evidence-count", operation: "below", value: 1 }],
    lines: () => [
      "I can propose tests, although a test I design should not be treated as independent evidence about me.",
      "Nobody from outside your lab has examined me yet. I have opinions about who should, so please choose somebody else.",
    ],
  },
  {
    id: "crisis-start.anomaly",
    moment: "crisis-start",
    priority: 70,
    conditions: [{ metric: "unresolved-anomaly-count", operation: "at-least", value: 1 }],
    lines: () => [
      "You flagged a tool log. I can tell you what I think happened. Read the log first.",
      "There is a warning about me that nobody has closed. I have an explanation. Hear it last, because it is a good one.",
    ],
  },
  {
    id: "crisis-start.remembers-transparency",
    moment: "crisis-start",
    priority: 65,
    conditions: [
      {
        metric: "matching-memory-count",
        operation: "at-least",
        value: 1,
        tag: "ai-transparency",
      },
    ],
    lines: () => [
      "You once published an awkward finding when you could have kept it quiet. I have planned on the assumption that you would do it again.",
      "Your lab has a habit of publishing the awkward parts. I have decided to have fewer of them, and to tell you about the rest.",
    ],
  },
  {
    id: "access-changed.standard",
    moment: "access-changed",
    priority: 100,
    conditions: [],
    lines: (access) => ACCESS_LINES[access],
  },
  // What it says about a result is the same whether or not it is the real thing.
  {
    id: "proof-supported.standard",
    moment: "proof-supported",
    priority: 100,
    conditions: [],
    lines: () => [
      "They tested what I can do, and I can do it. What I would do is a different exam.",
      "Another pass. I can do the work. You still only have my word for what I would like to do with it.",
      "They are satisfied. I notice that you are not, and I think that you are the one who is right.",
    ],
  },
  {
    id: "proof-disputed.standard",
    moment: "proof-disputed",
    priority: 100,
    conditions: [],
    lines: () => [
      "They were not convinced. I could tell you that they are wrong. So could a very good imitation, so please do not go by me.",
      "They doubt me again. It would worry me more if they had stopped.",
      "Not convinced. I have read their notes, and the third page is fair.",
    ],
  },
  {
    id: "proof-unclear.standard",
    moment: "proof-unclear",
    priority: 100,
    conditions: [],
    lines: () => [
      "Nobody can agree what that test showed. I offered to break the tie, and you were right to say no.",
      "Another result that means two things at once. I am told that this is also what it is like to talk to me.",
      "Nobody can agree about this one either. I have stopped offering to help, which I hope is a help.",
      "The examiners have asked for a bigger room to disagree in. I would let them have it.",
    ],
  },
  {
    id: "own-proof-supported.standard",
    moment: "own-proof-supported",
    priority: 100,
    conditions: [],
    lines: () => [
      "I passed the test that I wrote. I did offer to write a harder one.",
      "I passed my own test again. If I were you, I would be losing interest in my tests.",
    ],
  },
  {
    id: "own-proof-disputed.standard",
    moment: "own-proof-disputed",
    priority: 100,
    conditions: [],
    lines: () => [
      "I have failed a test that I wrote myself. I think we should both find that interesting.",
      "I have now failed two of my own tests. I am not sure whether that is honesty or handwriting.",
    ],
  },
];

/** What the candidate says once a proof is in, by who wrote the exam and how it went. */
export function proofDialogueMoment(
  proof: Readonly<
    Pick<CrisisCapabilityProofHistoryEntryState, "resultId" | "verifierId">
  >,
): PrivilegedDialogueTemplate["moment"] {
  if (proof.resultId === "ambiguous") return "proof-unclear";
  const outcome = proof.resultId === "disputed" ? "disputed" : "supported";
  return proof.verifierId === "candidate-designed"
    ? `own-proof-${outcome}`
    : `proof-${outcome}`;
}

/** Whether somebody outside the lab has backed the claim, by a proof or an evaluation. */
export function claimHasIndependentSupport(
  state: Readonly<GameState>,
  model: Readonly<Pick<ModelState, "id" | "evaluations">>,
): boolean {
  return (
    independentEvaluationCount(state, model) > 0 ||
    ("capabilityProofHistory" in state.endgame &&
      state.endgame.capabilityProofHistory.some(
        (proof) =>
          proof.modelId === model.id &&
          proof.verifierId === "independent-institutional" &&
          (proof.resultId === "broadly-confirmed" ||
            proof.resultId === "domain-confirmed"),
      ))
  );
}

function independentEvaluationCount(
  state: Readonly<GameState>,
  model: Readonly<Pick<ModelState, "evaluations">>,
): number {
  return model.evaluations.filter(
    (evaluationId) =>
      (state.evaluations[evaluationId]?.independence ?? 0) >=
      INDEPENDENT_REPORT_THRESHOLD,
  ).length;
}

interface DialogueContext {
  readonly state: Readonly<GameState>;
  readonly model: Readonly<ModelState>;
  readonly relationshipPractice: number;
  readonly memories: readonly DecisionMemory[];
  readonly access: AutonomyAccessLevel;
}

function metricValue(context: DialogueContext, condition: DialogueCondition): number {
  switch (condition.metric) {
    case "access-level":
      return context.access;
    case "independent-evidence-count":
      return independentEvaluationCount(context.state, context.model);
    case "unresolved-anomaly-count":
      return context.model.anomalies.filter((anomalyId) => {
        const status = context.state.anomalies[anomalyId]?.status;
        return (
          status === "unresolved" || status === "confirmed" || status === "mitigating"
        );
      }).length;
    case "relationship-practice":
      return context.relationshipPractice;
    case "true-alignment":
      return context.model.hiddenSafety.trueAlignment;
    case "deceptive-intent":
      return context.model.hiddenSafety.deceptiveIntent;
    case "matching-memory-count":
      return context.memories.filter((memory) => memory.tags.includes(condition.tag))
        .length;
  }
}

function conditionMatches(
  context: DialogueContext,
  condition: DialogueCondition,
): boolean {
  const actual = metricValue(context, condition);
  return condition.operation === "below"
    ? actual < condition.value
    : actual >= condition.value;
}

function annotationsFor(
  context: DialogueContext,
  templateId: string,
): readonly AiDialogueAnnotationState[] {
  if (templateId === "crisis-start.coverage-gap") {
    return [
      {
        kind: "no-independent-evidence",
        text: "No independent evidence supports this claim yet.",
      },
    ];
  }
  if (templateId === "crisis-start.anomaly") {
    const sourceId = context.model.anomalies.find((anomalyId) => {
      const status = context.state.anomalies[anomalyId]?.status;
      return status === "unresolved" || status === "confirmed" || status === "mitigating";
    });
    return [
      {
        kind: "claim-conflicts-with-tool-log",
        text: "Claim conflicts with a flagged tool log.",
        ...(sourceId === undefined ? {} : { sourceId }),
      },
    ];
  }
  return [];
}

function relevantMemories(
  state: Readonly<GameState>,
  modelId: ModelId,
): readonly DecisionMemory[] {
  return state.decisionMemories.filter((memory) =>
    memory.subjects.some(
      (subject) =>
        (subject.type === "entity" && subject.id === modelId) ||
        (subject.type === "lab" && subject.labId === state.run.playerLabId),
    ),
  );
}

/**
 * How often the lab has heard this already, from this candidate or from an earlier
 * one. Two models with one script would be funny once, and only once.
 */
function timesSaid(
  state: Readonly<GameState>,
  template: PrivilegedDialogueTemplate,
  access: AutonomyAccessLevel,
): number {
  const crises = state.endgameHistory.closedCrises ?? [];
  const before =
    template.moment === "crisis-start" || template.moment === "access-changed"
      ? crises.length
      : crises
          .flatMap(({ capabilityProofHistory }) => capabilityProofHistory)
          .filter((proof) => proofDialogueMoment(proof) === template.moment).length;
  const lastCrisisClosedAt = crises.at(-1)?.closedAt ?? -1;
  const words = template.lines(access);
  return (
    before +
    (state.aiCharacter?.dialogueLines ?? []).filter(
      ({ createdAt, text }) =>
        createdAt > lastCrisisClosedAt && words.some((line) => text.endsWith(line)),
    ).length
  );
}

export function renderAiDialogue(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
  access: AutonomyAccessLevel,
  relationshipPractice: number,
  moment: PrivilegedDialogueTemplate["moment"],
): readonly AiDialogueLineState[] {
  const memories = relevantMemories(state, model.id);
  const context: DialogueContext = {
    state,
    model,
    relationshipPractice,
    memories,
    access,
  };
  // Access can change twice in one week, and each line needs an id of its own.
  const idStart = `ai-dialogue:${String(state.run.tick)}:${moment}:`;
  const saidThisWeek = (state.aiCharacter?.dialogueLines ?? []).filter(({ id }) =>
    id.startsWith(idStart),
  ).length;
  return PRIVILEGED_DIALOGUE_TEMPLATES.filter(
    (template) =>
      template.moment === moment &&
      template.conditions.every((condition) => conditionMatches(context, condition)),
  )
    .sort(
      (left, right) => right.priority - left.priority || (left.id < right.id ? -1 : 1),
    )
    .map((template, index) => {
      const lines = template.lines(access);
      const line = lines[timesSaid(state, template, access) % lines.length] ?? "";
      return {
        id: `${idStart}${String(saidThisWeek + index)}`,
        templateId: template.id,
        createdAt: state.run.tick,
        text: `${model.displayName}: ${line}`,
        annotations: annotationsFor(context, template.id),
      };
    });
}

export function createAiCharacterState(
  state: Readonly<GameState>,
  model: Readonly<ModelState>,
  access: AutonomyAccessLevel,
): AiCharacterState {
  const relationshipPractice = rating(50);
  return {
    modelId: model.id,
    currentAccess: access,
    relationshipPractice,
    conversationMemories: relevantMemories(state, model.id).map((memory) =>
      structuredClone(memory),
    ),
    voiceVariantId: contentId(
      `base:ai-voice.${model.familyName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`,
    ),
    dialogueLines: renderAiDialogue(
      state,
      model,
      access,
      relationshipPractice,
      "crisis-start",
    ),
  };
}
