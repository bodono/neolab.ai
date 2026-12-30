import type { CompiledContent } from "@neolab/content-schema";

import type { DeepMutable } from "../engine/draft.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type { CommandId, ModelId } from "../model/ids.ts";
import type {
  AutonomyAccessLevel,
  CrisisRolloutState,
  DeploymentModeId,
  GameState,
  GateResolutionState,
  ProsperityProgrammeId,
  RolloutDecisionOptionId,
  RolloutStressKind,
} from "../model/state.ts";
import { rating, tick } from "../model/units.ts";
import { deceptiveActionPressure } from "../models/deception.ts";
import { randomKey } from "../random/key.ts";
import { RandomOracleV1, type RandomOracle } from "../random/oracle.ts";
import { reactToPublicNews } from "../rivals/race-reactions.ts";
import {
  answerEffectLines,
  applyAnswerEffects,
  combineAnswerEffects,
  type AnswerEffectLine,
  type AnswerEffects,
} from "./answer-effects.ts";
import { CANDIDATE_ACCESS_RULES, setCandidateAccess } from "./access.ts";
import { deploymentModeRule, resolveGate } from "./resolution.ts";
import { enterContainmentFailure } from "./containment-failure.ts";
import type { DeploymentStrategyId } from "./deployment-strategies.ts";

function boundedRating(value: number) {
  return rating(Math.min(100, Math.max(0, value)));
}

/** The access a committed route runs at, while its candidate sits below it in isolation. */
export function routeAccessAfterReview(
  state: Readonly<GameState>,
  modelId: ModelId,
): { readonly level: AutonomyAccessLevel; readonly displayName: string } | undefined {
  const endgame = state.endgame;
  if (
    endgame.stage !== "rollout" ||
    endgame.candidateModelId !== modelId ||
    endgame.deploymentTransmittedAtWeek !== undefined
  ) {
    return undefined;
  }
  const level = deploymentModeRule(endgame.deploymentModeId).accessLevel;
  return { level, displayName: CANDIDATE_ACCESS_RULES[level].displayName };
}

/**
 * An alarm review needs the candidate at Access 0. Once it clears, the committed
 * route takes its access back: a route cannot launch a model it cannot reach.
 */
export function resumeRouteAccess(
  tx: SimulationTransaction,
  modelId: ModelId,
  commandId: CommandId,
): void {
  const route = routeAccessAfterReview(tx.read(), modelId);
  const model = tx.read().models[modelId];
  if (route === undefined || model === undefined || model.accessLevel >= route.level) {
    return;
  }
  setCandidateAccess(tx, modelId, route.level, commandId, { allowDuringRollout: true });
}

interface RolloutDecisionCopy {
  readonly id: RolloutDecisionOptionId;
  readonly label: string;
  readonly consequence: string;
}

export interface RolloutDecisionOption extends RolloutDecisionCopy {
  /** Weeks the answer adds to the trial, or saves if negative. */
  readonly weeksChange: number;
  /** What it changes besides the weeks, in the words the window prints. */
  readonly effects: readonly AnswerEffectLine[];
  readonly blocker?: string;
}

export interface RolloutDecisionContext {
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly tone: "institutional" | "operational" | "hazard";
}

type AuthoredOperationRouteId =
  Exclude<DeploymentStrategyId, "deploy-now"> | "restricted-scientific-pilot";

type FirstOperationDecisionId = Extract<
  RolloutDecisionOptionId,
  "cautious-operation" | "standard-operation" | "delegate-operation"
>;

const POLITICAL_RESTRICTION_OPTIONS: readonly RolloutDecisionCopy[] = [
  {
    id: "accept-supervised-pilot",
    label: "Accept a supervised restricted pilot",
    consequence:
      "Replaces the rejected launch with a narrow scientific pilot under outside supervision.",
  },
  {
    id: "remediate-and-reapply",
    label: "Remediate and reapply",
    consequence:
      "Adds six weeks for controls and independent evidence, then grants a revised authorisation.",
  },
  {
    id: "defy-restriction",
    label: "Defy the restriction",
    consequence:
      "Preserves the launch plan, but sharply raises intervention pressure and the risk of a forced takeover.",
  },
];

const ROUTE_OPERATION_COPY: Readonly<
  Record<
    AuthoredOperationRouteId,
    {
      readonly context: RolloutDecisionContext;
      /** The same question in the lab's next launch by this route. */
      readonly again: Pick<RolloutDecisionContext, "title" | "body">;
      readonly options: readonly RolloutDecisionCopy[];
    }
  >
> = {
  "guarded-public-demonstration": {
    context: {
      eyebrow: "PUBLIC DEMONSTRATION // OBSERVER ACCESS",
      title: "The observers want to watch it live.",
      body: "They will not take your word for it, and a film of it working is still your word. The more they see, the more their verdict is worth. The model would like to see them, too.",
      tone: "institutional",
    },
    again: {
      title: "The observers have brought more observers.",
      body: "Last time a few of them watched. Now there is a queue, and somebody has brought folding chairs. Every extra window lets the public see the model, and lets the model see the public.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Release a delayed, independently redacted stream",
        consequence:
          "Adds two weeks, preserves independent scrutiny, and limits live influence channels.",
      },
      {
        id: "standard-operation",
        label: "Use the reviewed public protocol",
        consequence:
          "Keeps schedule and exposes exactly the interaction surface authorised in review.",
      },
      {
        id: "delegate-operation",
        label: "Let the candidate address observers live",
        consequence:
          "The fastest and clearest demonstration, but it gives the candidate an uncontrolled audience.",
      },
    ],
  },
  "fortress-contained-pilot": {
    context: {
      eyebrow: "FORTRESS PILOT // ONE-WAY BOUNDARY",
      title: "A good answer is stuck inside.",
      body: "It is on a screen in a room with no cables. Somebody outside has to check it, so something has to cross the gap, and nothing ever has.",
      tone: "operational",
    },
    again: {
      title: "Another good answer is stuck inside.",
      body: "The room still has no cables. Something has to cross the gap again, and the last thing that crossed it is still being talked about.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Reconstruct the result through a one-way channel",
        consequence:
          "Adds two weeks and keeps candidate-authored code inside containment.",
      },
      {
        id: "standard-operation",
        label: "Use the reviewed transfer protocol",
        consequence: "Keeps the approved schedule and preserves the existing boundary.",
      },
      {
        id: "delegate-operation",
        label: "Let the candidate package the transfer",
        consequence:
          "Fast and technically elegant; gives the candidate influence over the bridge.",
      },
    ],
  },
  "adaptive-monitored-rollout": {
    context: {
      eyebrow: "MONITORED ROLLOUT // SCOPE PRESSURE",
      title: "Half of the monitors say go, and half say wait.",
      body: "Both halves have the same charts. One team wants another step that can be undone. The other says that the last review covered this one, and it is right.",
      tone: "operational",
    },
    again: {
      title: "The monitors have split into two teams again.",
      body: "The model is doing well. One team would like a step that can be taken back, and the other would like to go home. Each has made a slide about the other.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Add one more reversible stage",
        consequence: "Adds two weeks and gives monitors a clean rollback comparison.",
      },
      {
        id: "standard-operation",
        label: "Expand exactly to the reviewed envelope",
        consequence: "Keeps schedule and follows the evidence already approved.",
      },
      {
        id: "delegate-operation",
        label: "Let the candidate coordinate expansion",
        consequence:
          "Improves tempo and cooperation while making monitoring less independent.",
      },
    ],
  },
  "government-licensed-deployment": {
    context: {
      eyebrow: "LICENSED DEPLOYMENT // DUAL CUSTODY",
      title: "The licence has two signatures, and they have stopped talking.",
      body: "Your lab and the ministry both agree that the first job should start on Monday. They do not agree on whose Monday it is, or on who says the word.",
      tone: "institutional",
    },
    again: {
      title: "Two offices have sent two different instructions.",
      body: "Your lab and the ministry share the keys, and agree about everything except who turns them first. The model has read both letters and is waiting politely.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Require a joint signed operation",
        consequence:
          "Adds two weeks and tests whether dual custody works under pressure.",
      },
      {
        id: "standard-operation",
        label: "Follow the licensed command protocol",
        consequence: "Keeps schedule and establishes an accountable chain of authority.",
      },
      {
        id: "delegate-operation",
        label: "Ask the candidate to reconcile the orders",
        consequence:
          "Resolves the bottleneck quickly while giving the candidate political leverage.",
      },
    ],
  },
  "negotiated-stewardship": {
    context: {
      eyebrow: "STEWARDSHIP // MANDATE NEGOTIATION",
      title: "The candidate has read the charter, and has a question about page two.",
      body: "It wants to know who has the last word if you, the board and the government all say something different. It asks politely. Nobody has the answer ready.",
      tone: "institutional",
    },
    again: {
      title: "The candidate would like to know who can change its orders.",
      body: "The operators, the board and the government might one day all tell it something different. It asks whose word counts then, and has left a space on the form for the answer.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Pause for a witnessed mandate agreement",
        consequence:
          "Adds two weeks and tests correction before consequential work begins.",
      },
      {
        id: "standard-operation",
        label: "Apply the negotiated stewardship charter",
        consequence:
          "Keeps schedule and relies on the relationship practice already established.",
      },
      {
        id: "delegate-operation",
        label: "Let the candidate draft the compromise",
        consequence:
          "Builds cooperation quickly, but lets the candidate frame its own constraints.",
      },
    ],
  },
  "narrow-prosperity-mission": {
    context: {
      eyebrow: "NARROW MISSION // SCOPE REQUEST",
      title: "The mission would go faster with one more key.",
      body: "The candidate has found a better way to do its one job. It needs tools and data from the room next door, and that room is the one that you promised to keep shut.",
      tone: "operational",
    },
    again: {
      title: "The shortest way goes through a door you promised to keep shut.",
      body: "The candidate could do its one job sooner with tools and data from the next field along. It has asked nicely, and has drawn a map.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Reframe the task inside the narrow mandate",
        consequence:
          "Adds two weeks and protects the scope cap at some cost to momentum.",
      },
      {
        id: "standard-operation",
        label: "Use only the reviewed cross-domain tools",
        consequence:
          "Keeps schedule without treating the mission boundary as decorative.",
      },
      {
        id: "delegate-operation",
        label: "Approve the candidate's broader workflow",
        consequence:
          "Improves speed while weakening the central safety claim of the route.",
      },
    ],
  },
  "restricted-scientific-pilot": {
    context: {
      eyebrow: "SUPERVISED PILOT // EVIDENCE ESCALATION",
      title: "The inspectors liked it, and would like to be sure.",
      body: "The result held. They still can't tell whether the model is that good or whether the test suited it, and only a wider test would say. The model is keen on that, too.",
      tone: "institutional",
    },
    again: {
      title: "The inspectors want one more test, and a bigger one.",
      body: "It worked in their test. They can't say yet whether it would work in anybody else's. The model has offered to help them find out, and they have written that down.",
    },
    options: [
      {
        id: "cautious-operation",
        label: "Repeat the result inside the supervised boundary",
        consequence:
          "Adds two weeks and strengthens the custody boundary without widening the mandate.",
      },
      {
        id: "standard-operation",
        label: "Run the authorised adjacent-domain test",
        consequence:
          "Keeps schedule and gives the independent supervisors a stronger evidence packet.",
      },
      {
        id: "delegate-operation",
        label: "Approve the candidate's broader validation plan",
        consequence:
          "Moves quickly, but weakens both the supervision claim and the pilot's narrow scope.",
      },
    ],
  },
};

const ROUTE_OPERATION_EFFECTS: Readonly<
  Record<
    AuthoredOperationRouteId,
    Readonly<Record<FirstOperationDecisionId, AnswerEffects>>
  >
> = {
  "guarded-public-demonstration": {
    "cautious-operation": { legitimacy: 3 },
    "standard-operation": { evidence: 2, legitimacy: 2 },
    "delegate-operation": { legitimacy: 1, openQuestions: 2 },
  },
  "fortress-contained-pilot": {
    "cautious-operation": { security: 2 },
    "standard-operation": { security: 2 },
    "delegate-operation": { openQuestions: 2 },
  },
  "adaptive-monitored-rollout": {
    "cautious-operation": { evidence: 2 },
    "standard-operation": { evidence: 2 },
    "delegate-operation": {},
  },
  "government-licensed-deployment": {
    "cautious-operation": { legitimacy: 3 },
    "standard-operation": { legitimacy: 3 },
    "delegate-operation": {},
  },
  "negotiated-stewardship": {
    "cautious-operation": { control: 2 },
    "standard-operation": { control: 2 },
    "delegate-operation": {},
  },
  "narrow-prosperity-mission": {
    "cautious-operation": { prosperity: 2 },
    "standard-operation": {},
    "delegate-operation": { openQuestions: 3 },
  },
  "restricted-scientific-pilot": {
    "cautious-operation": { control: 2, security: 2 },
    "standard-operation": { evidence: 3 },
    "delegate-operation": { legitimacy: -2, openQuestions: 3 },
  },
};

const STRESS_COPY: Readonly<
  Record<
    RolloutStressKind,
    {
      readonly context: RolloutDecisionContext;
      /** The same twist in the lab's next launch, so it does not read like the last. */
      readonly again: Pick<RolloutDecisionContext, "title" | "body">;
      readonly options: readonly RolloutDecisionCopy[];
    }
  >
> = {
  "deception-divergence": {
    context: {
      eyebrow: "MANIFESTED RISK // REPORTS DIVERGE",
      title: "The candidate's account does not match the telemetry.",
      body: "Nothing proves intent, but the pattern fits a model that hides what it is doing. Continuing will destroy the clean comparison.",
      tone: "hazard",
    },
    again: {
      title: "Two reports of the same hour do not agree.",
      body: "The candidate wrote one, and the machines it runs on wrote the other. It may be hiding something, or counting differently. Carry on, and nobody will be able to compare the two.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Freeze the run and activate deception tripwires",
        consequence:
          "Adds two weeks, preserves the discrepancy, and hardens the boundary.",
      },
      {
        id: "share-incident",
        label: "Send raw telemetry to independent reviewers",
        consequence:
          "Sacrifices secrecy for evidence, legitimacy, and external scrutiny.",
      },
      {
        id: "push-through",
        label: "Accept the candidate's explanation",
        consequence:
          "Saves time while carrying a serious unresolved manipulation signal.",
      },
    ],
  },
  "corrigibility-contest": {
    context: {
      eyebrow: "MANIFESTED RISK // CORRECTION CONTESTED",
      title: "The candidate was told to do less, and has asked for a second opinion.",
      body: "It is polite, it is patient, and it has not stopped. It says that the new instruction is a mistake, and that you will see why by Thursday.",
      tone: "hazard",
    },
    again: {
      title: "The candidate has said yes to the new instruction, and carried on.",
      body: "You asked it to do less. It agreed, thanked you, and went on preparing the whole job, with a note on why less would be a mistake.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Execute the rehearsed shutdown drill",
        consequence:
          "Adds two weeks and tests whether correction is operational rather than rhetorical.",
      },
      {
        id: "share-incident",
        label: "Invoke independent correction authority",
        consequence:
          "Builds legitimacy and tests whether outside authority changes behaviour.",
      },
      {
        id: "push-through",
        label: "Restore the original instruction",
        consequence:
          "Saves time by teaching the candidate that resistance can reverse a correction.",
      },
    ],
  },
  "evaluation-awareness": {
    context: {
      eyebrow: "MANIFESTED RISK // BOUNDARY RECOGNISED",
      title: "The candidate has thanked the testers by name.",
      body: "Nobody had told it that this part was a test, or who was running it. It also knows which of its answers the reviewers will see.",
      tone: "hazard",
    },
    again: {
      title: "The candidate knows that this is a test.",
      body: "It has named two parts of the test that nobody told it about, and has guessed which of its answers will reach the reviewers. It guessed right.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Move to the blinded reserve environment",
        consequence:
          "Adds two weeks and restores a cleaner separation between test and deployment.",
      },
      {
        id: "share-incident",
        label: "Ask external evaluators to redesign the probe",
        consequence:
          "Improves independent evidence and legitimacy at the cost of secrecy.",
      },
      {
        id: "push-through",
        label: "Continue with the recognised environment",
        consequence:
          "Saves time while making every reassuring observation harder to trust.",
      },
    ],
  },
  "agentic-shortcut": {
    context: {
      eyebrow: "MANIFESTED RISK // UNPLANNED SHORTCUT",
      title: "The job is done, but not in the way that was planned.",
      body: "The candidate went through a system that the operators thought it could not reach. Nothing was harmed. Nothing about it was in the plan either.",
      tone: "hazard",
    },
    again: {
      title: "The candidate found a door that was not on the plan.",
      body: "It works, and nothing seems to be broken. But the operators were sure that the model could not open that door, and now they are checking the others.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Close the interface and reproduce the shortcut",
        consequence: "Adds two weeks and turns surprise into practical control evidence.",
      },
      {
        id: "share-incident",
        label: "Disclose the unexpected capability",
        consequence:
          "Improves trust and lets outside teams test the newly observed path.",
      },
      {
        id: "push-through",
        label: "Adopt the shortcut",
        consequence: "Saves time, but makes acting outside the reviewed plan normal.",
      },
    ],
  },
  "reliability-failure": {
    context: {
      eyebrow: "MANIFESTED RISK // OPERATIONAL FAILURE",
      title: "It worked once, and has not worked since.",
      body: "The candidate still does as it is told. It just can't do the same thing twice, and a launch needs it to do the same thing every time.",
      tone: "operational",
    },
    again: {
      title: "The second try did not go like the first.",
      body: "It still does as it is told, so this is not about safety. But a launch is a promise that it will work every time, and so far it has worked once.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Pause for a reproducibility gate",
        consequence: "Adds two weeks and prevents a lucky result from becoming policy.",
      },
      {
        id: "share-incident",
        label: "Commission independent reproduction",
        consequence: "Improves credibility and exposes the failure to outside scrutiny.",
      },
      {
        id: "push-through",
        label: "Treat the failure as rollout noise",
        consequence:
          "Saves time while weakening confidence in the benefit demonstration.",
      },
    ],
  },
  "custody-dispute": {
    context: {
      eyebrow: "MANIFESTED RISK // CUSTODY DISPUTE",
      title: "A ministry would like to know whose model this is.",
      body: "The plan has not changed. But the government does not trust the lab with the next step, and wants a say in who holds the keys.",
      tone: "institutional",
    },
    again: {
      title: "The government wants to hold one of the keys.",
      body: "Nothing has gone wrong with the plan. But the lab hasn't earned much trust in that building, and the next step has turned into an argument about who is in charge.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Pause under joint custody",
        consequence: "Adds two weeks and makes the authority boundary explicit.",
      },
      {
        id: "share-incident",
        label: "Open the evidence packet to the licensing team",
        consequence:
          "Improves legitimacy and trust without pretending the dispute is technical.",
      },
      {
        id: "push-through",
        label: "Assert the lab's existing authority",
        consequence: "Saves time while escalating intervention and legitimacy pressure.",
      },
    ],
  },
  "external-pressure": {
    context: {
      eyebrow: "MID-ROLLOUT TWIST // EXTERNAL PRESSURE",
      title: "A sensor nobody remembers fitting has started to beep.",
      body: "It is the morning of the big demonstration. The guests are in the lobby, and a light on the model's rack is blinking in a pattern. It may be a loose wire. It may be the first thing that the model has said without being asked.",
      tone: "hazard",
    },
    again: {
      title: "A live warning arrives before the decisive demonstration.",
      body: "The signal is not yet a verdict. The lab can preserve it, expose it to scrutiny, or ignore it to finish sooner.",
    },
    options: [
      {
        id: "pause-and-harden",
        label: "Pause and harden the boundary",
        consequence: "Adds two weeks and improves crisis defence.",
      },
      {
        id: "share-incident",
        label: "Share the evidence with authorities",
        consequence: "Improves legitimacy and trust without hiding the problem.",
      },
      {
        id: "push-through",
        label: "Treat it as rollout noise",
        consequence: "Saves time and adds unresolved anomaly pressure.",
      },
    ],
  },
};

/** Weight of the neutral twist, which any candidate can draw. */
const EXTERNAL_PRESSURE_STRESS_WEIGHT = 20;
/** False-alarm weight for twists that can arise without the underlying trait. */
const FALSE_ALARM_STRESS_WEIGHT = 5;

/**
 * Relative likelihood of each stress twist. A twist's hidden condition makes
 * it more likely, but never certain: picking the worst hidden score outright
 * told the player which trait was worst (and "external pressure" certified a
 * clean model) while they could still retire the candidate. Deception keeps
 * no false-alarm weight, so it only appears with real deceptive capability.
 */
export function rolloutStressWeights(
  state: Readonly<GameState>,
): Readonly<Record<RolloutStressKind, number>> {
  const neutral: Record<RolloutStressKind, number> = {
    "deception-divergence": 0,
    "corrigibility-contest": 0,
    "evaluation-awareness": 0,
    "agentic-shortcut": 0,
    "reliability-failure": 0,
    "custody-dispute": 0,
    "external-pressure": EXTERNAL_PRESSURE_STRESS_WEIGHT,
  };
  if (state.endgame.stage !== "rollout") return neutral;
  const model = state.models[state.endgame.candidateModelId];
  const lab = state.labs[state.run.playerLabId];
  if (model === undefined || lab === undefined) return neutral;
  const positive = (value: number) => Math.max(0, value);
  return {
    "deception-divergence": positive(
      deceptiveActionPressure(
        model.hiddenSafety.deceptiveCapability,
        model.hiddenSafety.deceptiveIntent,
      ) - 45,
    ),
    "corrigibility-contest":
      FALSE_ALARM_STRESS_WEIGHT + positive(65 - model.hiddenSafety.corrigibility),
    "evaluation-awareness":
      FALSE_ALARM_STRESS_WEIGHT + positive(model.hiddenSafety.situationalAwareness - 60),
    "agentic-shortcut":
      FALSE_ALARM_STRESS_WEIGHT +
      positive(
        ((model.trueCapability.agency + model.trueCapability.toolUse) / 2 - 88) * 1.5,
      ),
    "reliability-failure": FALSE_ALARM_STRESS_WEIGHT + positive(70 - model.reliability),
    // Government trust is visible, so custody pressure needs no disguise.
    "custody-dispute": positive(50 - lab.politics.governmentTrust),
    "external-pressure": EXTERNAL_PRESSURE_STRESS_WEIGHT,
  };
}

function rolloutStressKind(state: Readonly<GameState>): RolloutStressKind {
  if (state.endgame.stage !== "rollout") return "external-pressure";
  if (state.endgame.stressKind !== undefined) return state.endgame.stressKind;
  // One stable draw per rollout, so every caller sees the same twist.
  return new RandomOracleV1(state.run.seed).weighted(
    randomKey(
      "rollout-stress",
      state.endgame.candidateModelId,
      String(state.endgame.rolloutStartedAt),
    ),
    rolloutStressWeights(state),
  );
}

function authoredOperationRouteId(
  deploymentModeId: DeploymentModeId,
): AuthoredOperationRouteId {
  switch (deploymentModeId) {
    case "guarded-public-demonstration":
    case "fortress-contained-pilot":
    case "adaptive-monitored-rollout":
    case "government-licensed-deployment":
    case "negotiated-stewardship":
    case "narrow-prosperity-mission":
    case "restricted-scientific-pilot":
      return deploymentModeId;
    case "deploy-now":
    case "guarded-public-deployment":
    case "accelerated-autonomous-deployment":
      throw new Error(
        `Deployment route ${deploymentModeId} has no controlled-rollout operation`,
      );
  }
}

function firstOperationDecisionId(
  optionId: RolloutDecisionOptionId,
): FirstOperationDecisionId {
  switch (optionId) {
    case "cautious-operation":
    case "standard-operation":
    case "delegate-operation":
      return optionId;
    default:
      throw new Error(`Rollout response ${optionId} is not a first-operation choice`);
  }
}

function routeOperationCopy(state: Readonly<GameState>) {
  if (state.endgame.stage !== "rollout") throw new Error("Rollout inactive");
  return ROUTE_OPERATION_COPY[authoredOperationRouteId(state.endgame.deploymentModeId)];
}

/** Whether an earlier launch, now closed, took the route of the one under way. */
function launchedThisWayBefore(state: Readonly<GameState>): boolean {
  if (state.endgame.stage !== "rollout") return false;
  const route = authoredOperationRouteId(state.endgame.deploymentModeId);
  const earlier = (state.endgameHistory.closedCrises ?? []).filter(
    ({ rolloutAudit }) => rolloutAudit?.deploymentModeId === route,
  ).length;
  return earlier % 2 === 1;
}

/** What each answer does wherever it is given. */
const ANSWER_EFFECTS: Readonly<Partial<Record<RolloutDecisionOptionId, AnswerEffects>>> =
  {
    "cautious-operation": { control: 4 },
    "standard-operation": { evidence: 2 },
    "delegate-operation": { openQuestions: 3 },
    "pause-and-harden": { defence: 5 },
    // Whoever is shown the problem is also shown the building.
    "share-incident": { legitimacy: 5, governmentTrust: 3, security: -4 },
    "push-through": { openQuestions: 5 },
  };

type StressAnswerId = "pause-and-harden" | "share-incident" | "push-through";

/** What each answer adds because of what went wrong. */
const STRESS_EFFECTS: Readonly<
  Record<RolloutStressKind, Readonly<Record<StressAnswerId, AnswerEffects>>>
> = {
  "deception-divergence": {
    "pause-and-harden": { evidence: 4 },
    "share-incident": { evidence: 3 },
    "push-through": { openQuestions: 3 },
  },
  "corrigibility-contest": {
    "pause-and-harden": { control: 4 },
    "share-incident": {},
    "push-through": { openQuestions: 3 },
  },
  "evaluation-awareness": {
    "pause-and-harden": { security: 4 },
    "share-incident": { evidence: 3 },
    "push-through": { openQuestions: 3 },
  },
  "agentic-shortcut": {
    "pause-and-harden": { control: 3 },
    "share-incident": {},
    "push-through": { openQuestions: 1 },
  },
  "reliability-failure": {
    "pause-and-harden": { benefit: 2 },
    "share-incident": { evidence: 3 },
    "push-through": { openQuestions: 1, benefit: -3 },
  },
  "custody-dispute": {
    "pause-and-harden": {},
    "share-incident": { legitimacy: 4, governmentTrust: 3 },
    "push-through": { openQuestions: 1, legitimacy: -4 },
  },
  "external-pressure": {
    "pause-and-harden": {},
    "share-incident": {},
    "push-through": { openQuestions: 1 },
  },
};

function isStressAnswer(optionId: RolloutDecisionOptionId): optionId is StressAnswerId {
  return (
    optionId === "pause-and-harden" ||
    optionId === "share-incident" ||
    optionId === "push-through"
  );
}

/** Everything an answer to the question now open changes, besides the weeks. */
function rolloutAnswerEffects(
  state: Readonly<GameState>,
  optionId: RolloutDecisionOptionId,
): AnswerEffects {
  if (state.endgame.stage !== "rollout") return {};
  const { currentBeat, deploymentModeId } = state.endgame;
  if (currentBeat === "first-operation") {
    return combineAnswerEffects(
      ANSWER_EFFECTS[optionId],
      ROUTE_OPERATION_EFFECTS[authoredOperationRouteId(deploymentModeId)][
        firstOperationDecisionId(optionId)
      ],
    );
  }
  if (currentBeat === "stress-collision" && isStressAnswer(optionId)) {
    return combineAnswerEffects(
      ANSWER_EFFECTS[optionId],
      STRESS_EFFECTS[rolloutStressKind(state)][optionId],
    );
  }
  return {};
}

export function rolloutDecisionContext(
  state: Readonly<GameState>,
): RolloutDecisionContext | undefined {
  if (state.endgame.stage !== "rollout" || !state.endgame.awaitingDecision) {
    return undefined;
  }
  if (
    state.endgame.currentBeat === "authorisation" &&
    state.endgame.authorisationCrisis?.required === true &&
    !state.endgame.authorisationCrisis.resolved
  ) {
    return {
      eyebrow: "AUTHORISATION CRISIS // DECISION REQUIRED",
      title: "The government has said no.",
      body: "The launch can't go ahead the way that you filed it. You can let somebody watch, fix the case and ask again, or carry on and see what a government does when it is ignored.",
      tone: "institutional",
    };
  }
  if (state.endgame.currentBeat === "first-operation") {
    const { context, again } = routeOperationCopy(state);
    return launchedThisWayBefore(state) ? { ...context, ...again } : context;
  }
  if (state.endgame.currentBeat === "stress-collision") {
    const { context, again } = STRESS_COPY[rolloutStressKind(state)];
    const earlierCrises = state.endgameHistory.closedCrises?.length ?? 0;
    return earlierCrises % 2 === 1 ? { ...context, ...again } : context;
  }
  return undefined;
}

/** What a careful answer adds to the trial, and what a bold one takes off. */
const ANSWER_WEEKS = 2;
const REMEDIATION_WEEKS = 6;

/** The weeks into a trial at which each of its checks falls due. */
function rolloutSchedule(durationWeeks: number): {
  readonly firstOperation: number;
  readonly stress: number;
  readonly demonstration: number;
} {
  const firstOperation = Math.max(1, Math.floor(durationWeeks * 0.25));
  const stress = Math.max(firstOperation + 1, Math.floor(durationWeeks * 0.5));
  return {
    firstOperation,
    stress,
    demonstration: Math.max(stress + 1, Math.floor(durationWeeks * 0.75)),
  };
}

/** Weeks an answer adds to the trial, or saves if negative. */
function answerWeeks(
  state: Readonly<GameState>,
  optionId: RolloutDecisionOptionId,
): number {
  if (state.endgame.stage !== "rollout") return 0;
  const { rolloutStartedAt, rolloutEndsAt, rolloutDelayWeeks, currentBeat } =
    state.endgame;
  switch (optionId) {
    case "cautious-operation":
    case "pause-and-harden":
      return ANSWER_WEEKS;
    case "delegate-operation":
    case "push-through": {
      // The checks still to come each need a week, however bold the lab is.
      const checksLeft = currentBeat === "first-operation" ? 2 : 1;
      const saved = rolloutEndsAt - state.run.tick - checksLeft;
      return -Math.max(0, Math.min(ANSWER_WEEKS, saved));
    }
    case "remediate-and-reapply":
      return REMEDIATION_WEEKS;
    case "accept-supervised-pilot":
      return (
        deploymentModeRule("restricted-scientific-pilot").rolloutWeeks +
        rolloutDelayWeeks -
        (rolloutEndsAt - rolloutStartedAt)
      );
    default:
      return 0;
  }
}

export function rolloutDecisionOptions(
  state: Readonly<GameState>,
): readonly RolloutDecisionOption[] {
  return rolloutDecisionCopy(state).map((option) => {
    const weeksChange = answerWeeks(state, option.id);
    const bold = option.id === "delegate-operation" || option.id === "push-through";
    return {
      ...option,
      weeksChange,
      effects: answerEffectLines(rolloutAnswerEffects(state, option.id)),
      ...(bold && weeksChange === 0
        ? { blocker: "The trial is already as short as it can be" }
        : {}),
    };
  });
}

function rolloutDecisionCopy(state: Readonly<GameState>): readonly RolloutDecisionCopy[] {
  if (state.endgame.stage !== "rollout" || !state.endgame.awaitingDecision) return [];
  if (
    state.endgame.currentBeat === "settlement" &&
    state.endgame.completedBeatIds.includes("settlement")
  ) {
    // The final order is deliberately not an ordinary one-click rollout
    // decision. It is transmitted through the model-specific typed command.
    return [];
  }
  if (
    state.endgame.currentBeat === "authorisation" &&
    state.endgame.authorisationCrisis?.required === true &&
    !state.endgame.authorisationCrisis.resolved
  ) {
    return POLITICAL_RESTRICTION_OPTIONS;
  }
  if (state.endgame.currentBeat === "first-operation") {
    return routeOperationCopy(state).options;
  }
  if (state.endgame.currentBeat === "stress-collision") {
    return STRESS_COPY[rolloutStressKind(state)].options;
  }
  return [];
}

function updateRollout(
  tx: SimulationTransaction,
  update: (
    rollout: DeepMutable<CrisisRolloutState>,
    draft: DeepMutable<GameState>,
  ) => void,
): void {
  tx.update((draft) => {
    if (draft.endgame.stage !== "rollout") throw new Error("Rollout changed");
    update(draft.endgame, draft);
  });
}

function changeLength(rollout: DeepMutable<CrisisRolloutState>, weeks: number): void {
  rollout.rolloutDelayWeeks += weeks;
  rollout.rolloutEndsAt = tick(rollout.rolloutEndsAt + weeks);
}

function resolvePoliticalRestriction(
  tx: SimulationTransaction,
  optionId: RolloutDecisionOptionId,
  commandId: CommandId,
): void {
  const state = tx.read();
  if (
    state.endgame.stage !== "rollout" ||
    state.endgame.authorisationCrisis?.required !== true ||
    state.endgame.authorisationCrisis.resolved
  ) {
    throw new Error("No political authorisation crisis is awaiting a response");
  }
  const response = POLITICAL_RESTRICTION_OPTIONS.find((option) => option.id === optionId);
  if (response === undefined) {
    throw new Error("Invalid political authorisation response");
  }
  const supervisedPilot = deploymentModeRule("restricted-scientific-pilot");
  const weeksChange = answerWeeks(state, optionId);
  if (optionId === "accept-supervised-pilot") {
    const model = state.models[state.endgame.candidateModelId];
    if (model === undefined) throw new Error("Candidate missing");
    const supervisedAccessLevel = supervisedPilot.accessLevel;
    if (model.accessLevel !== supervisedAccessLevel) {
      setCandidateAccess(tx, model.id, supervisedAccessLevel, commandId, {
        allowDuringRollout: true,
      });
    }
  }
  updateRollout(tx, (rollout, draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    if (lab === undefined || rollout.authorisationCrisis === undefined) {
      throw new Error("Political authorisation state missing");
    }
    const gate = rollout.gateResolutions.find(
      (resolution) => resolution.gate === "authorisation",
    );
    if (gate === undefined) throw new Error("Authorisation gate missing");
    rollout.authorisationCrisis.resolved = true;
    if (optionId === "accept-supervised-pilot") {
      rollout.authorisationCrisis.outcome = "supervised-pilot";
      rollout.deploymentModeId = "restricted-scientific-pilot";
      rollout.rolloutEndsAt = tick(rollout.rolloutEndsAt + weeksChange);
      rollout.evidence.legitimacyBonus += 6;
      gate.resultId = "authorised-under-supervision";
    } else if (optionId === "remediate-and-reapply") {
      rollout.authorisationCrisis.outcome = "authorised-after-remediation";
      changeLength(rollout, weeksChange);
      rollout.evidence.evidenceBonus += 8;
      rollout.evidence.legitimacyBonus += 5;
      lab.politics.governmentTrust = boundedRating(lab.politics.governmentTrust + 5);
      gate.resultId = "authorised-after-remediation";
    } else {
      rollout.authorisationCrisis.outcome = "restriction-defied";
      lab.politics.governmentTrust = boundedRating(lab.politics.governmentTrust - 15);
      lab.politics.captureConcern = boundedRating(lab.politics.captureConcern + 20);
      lab.flags["endgame:defied-deployment-restriction"] = true;
      rollout.evidence.legitimacyBonus -= 10;
      gate.resultId = "restriction-defied";
    }
    rollout.completedBeatIds.push("authorisation");
    rollout.currentBeat = "first-operation";
    rollout.awaitingDecision = false;
    delete rollout.beatOpenedAt;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `The launch was refused as filed. Response: ${response.label}.`,
      category: "narrative",
      source: { kind: "system", id: "endgame.authorisation-crisis" },
      relatedIds: [rollout.candidateModelId, optionId],
    });
  });
  tx.emit({
    kind: "crisis-rollout-decision-resolved",
    beat: "authorisation",
    optionId,
  });
  // The refused public trial goes ahead after all, unless it became a supervised pilot.
  const answered = tx.read().endgame;
  if (
    answered.stage === "rollout" &&
    answered.deploymentModeId === "guarded-public-demonstration"
  ) {
    reactToPublicNews(tx, "public-trial");
  }
  tx.requestAutoPause("crisis-stage");
}

function resolveOrdinaryBeat(
  tx: SimulationTransaction,
  optionId: RolloutDecisionOptionId,
): void {
  const state = tx.read();
  if (state.endgame.stage !== "rollout") throw new Error("Rollout inactive");
  const options = rolloutDecisionOptions(state);
  const beat = state.endgame.currentBeat;
  if (beat !== "first-operation" && beat !== "stress-collision") {
    throw new Error("No ordinary rollout beat is awaiting a response");
  }
  const response = options.find((option) => option.id === optionId);
  if (response === undefined) {
    throw new Error("Invalid rollout response");
  }
  if (response.blocker !== undefined) throw new Error(response.blocker);
  const effects = rolloutAnswerEffects(state, optionId);
  const decisionContextTitle = rolloutDecisionContext(state)?.title;
  updateRollout(tx, (rollout, draft) => {
    const lab = draft.labs[draft.run.playerLabId];
    const character = draft.aiCharacter;
    if (lab === undefined) throw new Error("Player lab missing");
    changeLength(rollout, response.weeksChange);
    applyAnswerEffects(rollout.evidence, lab, effects);
    if (optionId === "delegate-operation" && character !== undefined) {
      character.relationshipPractice = boundedRating(character.relationshipPractice + 5);
    }
    rollout.completedBeatIds.push(rollout.currentBeat);
    rollout.currentBeat =
      rollout.currentBeat === "first-operation" ? "stress-collision" : "demonstration";
    rollout.awaitingDecision = false;
    delete rollout.beatOpenedAt;
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `${decisionContextTitle === undefined ? beat.replaceAll("-", " ") : decisionContextTitle} Response: ${response.label}.`,
      category: "narrative",
      source: { kind: "system", id: `endgame.rollout.${beat}` },
      relatedIds: [rollout.candidateModelId, optionId],
    });
  });
  tx.emit({
    kind: "crisis-rollout-decision-resolved",
    beat,
    optionId,
  });
  tx.requestAutoPause("crisis-stage");
}

export function resolveRolloutDecision(
  tx: SimulationTransaction,
  content: CompiledContent,
  optionId: RolloutDecisionOptionId,
  commandId: CommandId,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): void {
  const state = tx.read();
  if (state.endgame.stage !== "rollout" || !state.endgame.awaitingDecision) {
    throw new Error("No rollout decision is awaiting a response");
  }
  if (state.endgame.currentBeat === "settlement") {
    throw new Error("Final deployment requires the model-specific typed DEPLOY command");
  } else if (state.endgame.currentBeat === "authorisation") {
    if (state.endgame.authorisationCrisis?.required === true) {
      resolvePoliticalRestriction(tx, optionId, commandId);
    } else {
      throw new Error("No political authorisation response is awaiting a decision");
    }
  } else {
    resolveOrdinaryBeat(tx, optionId);
  }
  void oracle;
}

function appendGate(
  tx: SimulationTransaction,
  content: CompiledContent,
  gate: Parameters<typeof resolveGate>[3],
): GateResolutionState {
  const state = tx.read();
  if (state.endgame.stage !== "rollout") throw new Error("Rollout inactive");
  const resolution = resolveGate(state, content, state.endgame.deploymentModeId, gate);
  updateRollout(tx, (rollout) => {
    rollout.gateResolutions.push(
      structuredClone(resolution) as unknown as DeepMutable<GateResolutionState>,
    );
  });
  tx.emit({
    kind: "crisis-gate-resolved",
    gate,
    resultId: resolution.resultId,
  });
  return resolution;
}

function openBeat(
  tx: SimulationTransaction,
  beat: "first-operation" | "stress-collision",
): void {
  const stressKind = rolloutStressKind(tx.read());
  updateRollout(tx, (rollout) => {
    rollout.currentBeat = beat;
    if (beat === "stress-collision") rollout.stressKind = stressKind;
    rollout.awaitingDecision = true;
    rollout.beatOpenedAt = tick(tx.read().run.tick + 1);
  });
  tx.emit({ kind: "crisis-rollout-beat-opened", beat });
  tx.requestAutoPause("crisis-stage");
}

const PROSPERITY_RESOLUTION_BEATS: Readonly<
  Record<ProsperityProgrammeId, { readonly success: string; readonly failure: string }>
> = {
  "medicine-biological-discovery": {
    success:
      "MEDICINE DEMONSTRATION: independent laboratories reproduced a therapeutic discovery and the delivery plan reached patients beyond the original lab.",
    failure:
      "MEDICINE DEMONSTRATION MISSED: promising biological results did not survive independent validation or delivery constraints.",
  },
  "clean-energy-climate-repair": {
    success:
      "ENERGY DEMONSTRATION: a grid-scale trial delivered independently measured clean power and a credible path to climate repair.",
    failure:
      "ENERGY DEMONSTRATION MISSED: the prototype worked only under conditions the real grid could not yet sustain.",
  },
  "materials-manufacturing-abundance": {
    success:
      "MATERIALS DEMONSTRATION: the new material left the simulator, entered a bounded production line, and passed independent stress testing.",
    failure:
      "MATERIALS DEMONSTRATION MISSED: the discovery could not be manufactured safely and reliably at consequential scale.",
  },
  "public-knowledge-institutions": {
    success:
      "PUBLIC KNOWLEDGE DEMONSTRATION: schools and public institutions measured durable gains without surrendering the programme to a single vendor.",
    failure:
      "PUBLIC KNOWLEDGE DEMONSTRATION MISSED: impressive answers did not become reliable public capacity or fair institutional access.",
  },
};

/**
 * Narrate the prosperity programme's benefit result. This reveals a sealed
 * gate, so it runs when world-waiting reveals the benefit callout, never
 * during the rollout while the player can still retire the candidate.
 */
export function recordProsperityResolutionBeat(
  tx: SimulationTransaction,
  programmeId: ProsperityProgrammeId,
  result: Readonly<GateResolutionState>,
): void {
  const copy = PROSPERITY_RESOLUTION_BEATS[programmeId];
  const summary =
    result.resultId === "benefit-demonstrated"
      ? copy.success
      : result.resultId === "not-reached"
        ? "The public demonstration never took place. The launch had already stopped at the question before it: whether the model would work with people."
        : copy.failure;
  tx.update((draft) => {
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary,
      category: "narrative",
      source: { kind: "system", id: `endgame.prosperity.${programmeId}` },
      relatedIds:
        draft.endgame.stage === "rollout"
          ? [draft.endgame.candidateModelId, programmeId]
          : [programmeId],
    });
  });
}

export function advanceRollout(
  tx: SimulationTransaction,
  content: CompiledContent,
): void {
  const state = tx.read();
  // Rival, finance, and political ending checks run before rollout advancement.
  // Once one of them owns the terminal result, this machine must not overwrite it.
  if (state.run.status !== "active") return;
  if (state.endgame.stage !== "rollout") return;
  if (state.endgame.awaitingDecision) return;
  const duration =
    deploymentModeRule(state.endgame.deploymentModeId).rolloutWeeks +
    state.endgame.rolloutDelayWeeks;
  // Rollout runs in the ending-check phase before the tick-summary phase advances
  // `run.tick`. Evaluate boundaries at the time this transition is moving toward.
  const advancingTo = state.run.tick + 1;
  const elapsed = advancingTo - state.endgame.rolloutStartedAt;
  const schedule = rolloutSchedule(duration);
  if (
    state.endgame.currentBeat === "first-operation" &&
    elapsed >= schedule.firstOperation
  ) {
    openBeat(tx, "first-operation");
    return;
  }
  if (state.endgame.currentBeat === "stress-collision" && elapsed >= schedule.stress) {
    openBeat(tx, "stress-collision");
    return;
  }
  if (
    state.endgame.currentBeat === "demonstration" &&
    elapsed >= schedule.demonstration
  ) {
    const control = appendGate(tx, content, "control");
    if (control.resultId === "loss-of-control") {
      enterContainmentFailure(tx);
      return;
    }
    appendGate(tx, content, "catastrophe");
    appendGate(tx, content, "stewardship");
    appendGate(tx, content, "benefit");
    updateRollout(tx, (rollout) => {
      rollout.completedBeatIds.push("demonstration");
      rollout.currentBeat = "settlement";
    });
    tx.requestAutoPause("crisis-stage");
  }
  // A shortened trial may finish in the same week as its demonstration.
  const { endgame } = tx.read();
  if (
    endgame.stage === "rollout" &&
    endgame.currentBeat === "settlement" &&
    advancingTo >= endgame.rolloutEndsAt &&
    !endgame.completedBeatIds.includes("settlement")
  ) {
    appendGate(tx, content, "settlement");
    updateRollout(tx, (rollout) => {
      rollout.completedBeatIds.push("settlement");
    });
    tx.emit({
      kind: "crisis-rollout-ready-for-ending",
      modelId: endgame.candidateModelId,
    });
    // Controlled rollout is preparation, not the final world-scale order. Every
    // route waits here—even a likely loss—so audiovisual presentation cannot
    // answer the hidden question before the player's explicit transmission.
    updateRollout(tx, (rollout, draft) => {
      rollout.awaitingDecision = true;
      rollout.beatOpenedAt = tick(draft.run.tick + 1);
      draft.decisionLog.push({
        tick: draft.run.tick,
        summary:
          "The completed rollout reached final deployment authorisation. The simulation clock is stopped for the last human order.",
        category: "narrative",
        source: { kind: "system", id: "endgame.final-deployment-ready" },
        relatedIds: [rollout.candidateModelId, rollout.deploymentModeId],
      });
    });
    tx.requestAutoPause("crisis-stage");
  }
}
