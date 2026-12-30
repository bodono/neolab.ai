import type { CompiledContent } from "@neolab/content-schema";

import {
  isCandidateArtifactEligible,
  launchAlarmBlocker,
} from "../endgame/candidate-lifecycle.ts";
import {
  AGI_COMPONENT_TYPES,
  otherHeldCandidateIds,
} from "../endgame/candidate-programme.ts";
import { roadToAgiComponent } from "../endgame/candidate-road.ts";
import {
  CAPABILITY_CHALLENGE_RULES,
  CAPABILITY_VERIFIER_RULES,
  type CapabilityChallengeId,
  type CapabilityVerifierId,
} from "../endgame/capability-proof.ts";
import { quoteCapabilityProofProject } from "../endgame/crisis-stages.ts";
import { deploymentStrategies } from "../endgame/deployment-strategies.ts";
import { crisisAfterNomination } from "../endgame/endgame-machine.ts";
import { nominationWait } from "../endgame/nomination-wait.ts";
import { deploymentRouteBlockers, rolloutWeeksFor } from "../endgame/resolution.ts";
import type { ModelId } from "../model/ids.ts";
import type { GameState, ModelState } from "../model/state.ts";
import { compareCodePoints } from "../random/oracle.ts";
import { deriveProsperityProgrammes } from "../prosperity/prosperity.ts";
import { rivalLaunchTiming } from "../rivals/candidate-forecast.ts";
import {
  describeExpectedReactions,
  describeRecentReactions,
} from "../rivals/race-reactions.ts";
import {
  isCrisisProject,
  isLiveCrisisProject,
  projectEndgameView,
  remainingProjectWeeks,
  type EndgameView,
} from "./endgame-view.ts";
import type { RivalWorldView } from "./world-view.ts";

/** A rival with a live candidate, and what the lab believes about its launch. */
export interface RaceRivalView {
  readonly labId: string;
  readonly labName: string;
  readonly modelName: string;
  readonly stageLabel: string;
  readonly estimateRangeWeeks: readonly [number, number];
  readonly estimateLabel: string;
  /** The same estimate, ready to follow "could launch". */
  readonly timing: string;
  readonly confidence: "low" | "medium" | "high";
  readonly urgency: "monitoring" | "urgent" | "imminent";
  /** How it last answered what the player did in public. */
  readonly latestReaction?: "hurried" | "slowed";
}

export interface RaceLaunchView {
  /**
   * `earliest` is the fastest launch still open to the player, `scheduled` is a
   * route already under way, `ready` waits only for the final order, `held` is
   * waiting for a decision or a reopened route, and `stopped` is a crisis that has
   * stopped the clock.
   */
  readonly kind:
    "no-candidate" | "earliest" | "scheduled" | "held" | "ready" | "sent" | "stopped";
  readonly label: string;
  readonly weeks?: number;
  /** What those weeks are made of, or what is in the way. */
  readonly detail: string;
  /** After a launch that fell short: how long until another may be nominated. */
  readonly opensInWeeks?: number;
}

export interface RaceView {
  readonly candidateName?: string;
  readonly launch: RaceLaunchView;
  /** Rivals with a live candidate, closest first. */
  readonly rivals: readonly RaceRivalView[];
  readonly rivalsWithoutCandidate: readonly string[];
  /** Which of them are closest to one. Absent while a rival has one, or all are far. */
  readonly nearestRival?: string;
  /** Who is likely to launch first. Absent when there is nothing to compare. */
  readonly position?: "ahead" | "close" | "behind";
  readonly headline: string;
  /** What a rival has just done about something the player did in public. */
  readonly news?: string;
  /** What rivals would do about each choice, to read before making it. */
  readonly wouldReact: Partial<
    Record<"confirmed-claim" | "public-trial" | "withdrawal", string>
  >;
}

function weekCount(weeks: number): string {
  return weeks === 1 ? "1 week" : `${String(weeks)} weeks`;
}

function midpoint(range: readonly [number, number]): number {
  return (range[0] + range[1]) / 2;
}

function routeName(displayName: string): string {
  return `${displayName.slice(0, 1).toLowerCase()}${displayName.slice(1)}`;
}

interface OpenRoute {
  readonly name: string;
  readonly weeks: number;
}

/**
 * The quickest route the lab could take with this model today. Deploy now is left
 * out: it needs no weeks at all, so it would hide what preparation costs.
 */
function fastestRoute(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId,
): OpenRoute | { readonly blocker: string } {
  const model = state.models[modelId];
  if (model === undefined || !("evidence" in state.endgame)) {
    return { blocker: "No candidate is nominated" };
  }
  let fastest: OpenRoute | undefined;
  let quickestBlocked: { readonly weeks: number; readonly blocker: string } | undefined;
  for (const programme of deriveProsperityProgrammes(
    state,
    content,
    state.endgame.evidence.prosperityReadinessBonus,
  )) {
    for (const strategy of deploymentStrategies(state, content, modelId, programme.id)) {
      if (strategy.id === "deploy-now") continue;
      const weeks = rolloutWeeksFor(state, strategy.id);
      const blocker = [
        ...strategy.blockers,
        ...deploymentRouteBlockers(
          state,
          strategy.id,
          model,
          programme.readiness,
          programme.id,
        ),
      ][0];
      if (blocker !== undefined) {
        if (quickestBlocked === undefined || weeks < quickestBlocked.weeks) {
          quickestBlocked = { weeks, blocker };
        }
      } else if (fastest === undefined || weeks < fastest.weeks) {
        fastest = { name: routeName(strategy.displayName), weeks };
      }
    }
  }
  return fastest ?? { blocker: quickestBlocked?.blocker ?? "No route is open" };
}

/** Weeks until the crisis work already under way is finished. */
function committedWeeks(state: Readonly<GameState>): number {
  if (!("crisisProjectIds" in state.endgame)) return 0;
  return state.endgame.crisisProjectIds
    .map((projectId) => state.projects[projectId])
    .filter(isCrisisProject)
    .filter(isLiveCrisisProject)
    .reduce((longest, project) => Math.max(longest, remainingProjectWeeks(project)), 0);
}

function shortestReal(
  options: readonly { readonly durationWeeks: number; readonly available: boolean }[],
): number | undefined {
  const weeks = options
    .filter((option) => option.available && option.durationWeeks > 0)
    .map((option) => option.durationWeeks);
  return weeks.length === 0 ? undefined : Math.min(...weeks);
}

/** The quickest proof the lab could start today, or what stands in the way of one. */
function quickestProof(
  state: Readonly<GameState>,
  content: CompiledContent,
): { readonly weeks: number } | { readonly blocker: string } {
  const quotes = (
    Object.keys(CAPABILITY_CHALLENGE_RULES) as CapabilityChallengeId[]
  ).flatMap((challengeId) =>
    (Object.keys(CAPABILITY_VERIFIER_RULES) as CapabilityVerifierId[]).map((verifierId) =>
      quoteCapabilityProofProject(
        state,
        content,
        state.run.playerLabId,
        challengeId,
        verifierId,
      ),
    ),
  );
  const weeks = quotes
    .filter((quote) => quote.blockers.length === 0)
    .map((quote) => quote.durationWeeks);
  if (weeks.length > 0) return { weeks: Math.min(...weeks) };
  const [quickest] = quotes.sort(
    (left, right) => left.durationWeeks - right.durationWeeks,
  );
  return { blocker: quickest?.blockers[0] ?? "No proof is open" };
}

/**
 * How fast a lab whose claim is still untested could launch. Every planned route
 * waits for a proof that supports the claim, so the proof's weeks count too.
 */
function launchAfterProof(
  state: Readonly<GameState>,
  content: CompiledContent,
  modelId: ModelId,
): RaceLaunchView {
  const route = fastestRoute(state, content, modelId);
  if ("blocker" in route) return earliestLaunch(0, "", route, "");
  const proof = quickestProof(state, content);
  return "blocker" in proof
    ? {
        kind: "held",
        label: "No proof open",
        detail: `A launch needs a proof first. ${proof.blocker}.`,
      }
    : earliestLaunch(
        proof.weeks,
        `At least ${weekCount(proof.weeks)} for a proof`,
        route,
        "",
      );
}

function earliestLaunch(
  waitWeeks: number,
  firstStep: string,
  route: ReturnType<typeof fastestRoute>,
  extra: string,
): RaceLaunchView {
  if ("blocker" in route) {
    return { kind: "held", label: "No route open", detail: `${route.blocker}.` };
  }
  const weeks = waitWeeks + route.weeks;
  return {
    kind: "earliest",
    label: weekCount(weeks),
    weeks,
    detail:
      waitWeeks > 0
        ? `${firstStep}, then ${String(route.weeks)} for the ${route.name}.`
        : `Fastest route: ${route.name}.${extra}`,
  };
}

/** The candidate is there, so the lab is in the race: this is how fast it could be. */
function launchAfterNomination(
  state: Readonly<GameState>,
  content: CompiledContent,
  options: readonly { readonly modelId: string; readonly displayName: string }[],
): RaceLaunchView {
  const launches = options.map(({ modelId, displayName }) => {
    const id = modelId as ModelId;
    const nominated = { ...state, endgame: crisisAfterNomination(state, id) };
    const launch =
      nominated.endgame.stage === "confirmation"
        ? launchAfterProof(nominated, content, id)
        : earliestLaunch(0, "", fastestRoute(nominated, content, id), "");
    return { ...launch, detail: `Once you nominate ${displayName}. ${launch.detail}` };
  });
  const [first] = launches.sort(
    (left, right) => (left.weeks ?? Infinity) - (right.weeks ?? Infinity),
  );
  return first ?? { kind: "no-candidate", label: "No candidate yet", detail: "" };
}

function projectLaunch(
  state: Readonly<GameState>,
  content: CompiledContent,
  endgame: Extract<EndgameView, { readonly active: true }>,
): RaceLaunchView {
  const actions = endgame.stageActions;
  const candidateId =
    "candidateModelId" in state.endgame ? state.endgame.candidateModelId : undefined;
  switch (actions.kind) {
    case "confirmation":
    case "evidence-sprint":
    case "pressure-collision": {
      if (candidateId === undefined) break;
      const route = fastestRoute(state, content, candidateId);
      const waiting = committedWeeks(state);
      if (actions.kind === "confirmation") {
        return waiting === 0
          ? launchAfterProof(state, content, candidateId)
          : earliestLaunch(waiting, `${weekCount(waiting)} left on the proof`, route, "");
      }
      if (actions.kind === "evidence-sprint") {
        const response = shortestReal(actions.responses);
        return earliestLaunch(
          waiting,
          `${weekCount(waiting)} left on the safety work`,
          route,
          response === undefined
            ? ""
            : ` More safety work adds ${String(response)}+ weeks.`,
        );
      }
      const wait = Math.max(waiting, actions.delayWeeksRemaining);
      return earliestLaunch(
        wait,
        `${weekCount(wait)} left on ${
          actions.delayWeeksRemaining >= waiting ? "the delay" : "the crisis work"
        }`,
        route,
        "",
      );
    }
    case "final-review": {
      if (candidateId === undefined) break;
      return earliestLaunch(0, "", fastestRoute(state, content, candidateId), "");
    }
    case "rollout": {
      const alarm =
        candidateId === undefined
          ? undefined
          : launchAlarmBlocker(state, state.models[candidateId]);
      if (alarm !== undefined) {
        return { kind: "held", label: "Launch blocked", detail: `${alarm}.` };
      }
      if (actions.currentBeat === "settlement" && actions.awaitingDecision) {
        return {
          kind: "ready",
          label: "Ready now",
          weeks: 0,
          detail: "Only your final order is missing.",
        };
      }
      return {
        kind: "scheduled",
        label: weekCount(actions.remainingWeeks),
        weeks: actions.remainingWeeks,
        detail: actions.awaitingDecision
          ? `${actions.deploymentModeName}. It waits for your answer.`
          : `${actions.deploymentModeName} is under way.`,
      };
    }
    case "world-waiting":
      return { kind: "sent", label: "Order sent", detail: "The world is waiting." };
    case "containment-failure":
      return {
        kind: "stopped",
        label: "Out of control",
        detail: "Your candidate has broken containment.",
      };
    case "retirement-attempt":
      return {
        kind: "stopped",
        label: "Shutting down",
        detail: "The shutdown is not proven yet.",
      };
    case "candidate-activation":
      return launchAfterNomination(state, content, actions.options);
    case "recovery": {
      const kept = otherHeldCandidateIds(state, actions.retiredModelId as ModelId).length;
      return {
        kind: "no-candidate",
        label: kept === 0 ? "No candidate" : "Not yet",
        detail:
          actions.phase === "moratorium-negotiation"
            ? "The lab is asking everybody else to stop too."
            : actions.phase === "awaiting-path"
              ? "The lab has recovered, and is deciding what to do next."
              : kept === 0
                ? "The lab is recovering from the shutdown."
                : `The lab still holds ${kept === 1 ? "another candidate" : `${String(kept)} other candidates`}. Nominations open again in ${weekCount(actions.recoveryWeeksRemaining)}.`,
      };
    }
    case "pending":
      break;
  }
  return { kind: "no-candidate", label: "No candidate yet", detail: "" };
}

/** How long the quickest launch of this model would take, were it nominated today. */
export function weeksToLaunchIfNominated(
  state: Readonly<GameState>,
  content: CompiledContent,
  model: Readonly<Pick<ModelState, "id" | "displayName">>,
): number | undefined {
  return launchAfterNomination(state, content, [
    { modelId: model.id, displayName: model.displayName },
  ]).weeks;
}

/** How far away the lab's own launch is. The report on a finished run asks this too. */
export function playerLaunch(
  state: Readonly<GameState>,
  content: CompiledContent,
): RaceLaunchView | undefined {
  const endgame = projectEndgameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: {},
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
  return endgame.active ? projectLaunch(state, content, endgame) : undefined;
}

type RivalWorks = Pick<RivalWorldView, "labName" | "candidateWorks">;

/**
 * Who is closest to a candidate, from what the World page shows. "No rival is preparing
 * a launch" stood on the page for a year and a half while all of them built their last
 * great work.
 */
export function nearestRivalLine(labs: readonly RivalWorks[]): string | undefined {
  const distance = ({ candidateWorks }: RivalWorks): number =>
    candidateWorks.completed * 2 + (candidateWorks.building > 0 ? 1 : 0);
  const best = Math.max(0, ...labs.map(distance));
  const nearest = labs.filter((lab) => distance(lab) === best);
  const [first] = nearest;
  if (best < 2 || first === undefined) return undefined;
  const { completed, building } = first.candidateWorks;
  const one = nearest.length === 1;
  const who = one
    ? first.labName
    : nearest.length === labs.length
      ? `All ${numberWord(nearest.length).toLowerCase()} rivals`
      : `${numberWord(nearest.length)} rivals`;
  if (completed >= AGI_COMPONENT_TYPES.length) {
    return `${who} ${one ? "has all four works and waits" : "have all four works and wait"} for a model ${one ? "it dares" : "they dare"} to launch.`;
  }
  if (completed === AGI_COMPONENT_TYPES.length - 1 && building > 0) {
    return `${who} ${one ? "is" : "are"} building the last of the four works.`;
  }
  return `${who} ${one ? "has" : "have"} ${String(completed)} of the 4 works${building > 0 ? ` and ${one ? "is" : "are"} building the next` : ""}.`;
}

function numberWord(count: number): string {
  return ["No", "One", "Two", "Three", "Four"][count] ?? String(count);
}

function comparison(
  launch: RaceLaunchView,
  rival: RaceRivalView | undefined,
  deployNowOpen: boolean,
  nearest: string | undefined,
): Pick<RaceView, "position" | "headline"> {
  if (launch.kind === "sent") {
    return { headline: "Your order is out. No rival can overtake it now." };
  }
  if (launch.kind === "stopped") {
    return { headline: "The clock is stopped for everyone until you settle this." };
  }
  if (rival === undefined) {
    const quiet =
      launch.kind === "no-candidate"
        ? "No rival is preparing a launch yet."
        : launch.kind === "held"
          ? "No rival is preparing a launch yet, but your own launch is blocked."
          : "No rival is preparing a launch yet. You are in front.";
    return { headline: nearest === undefined ? quiet : `${quiet} ${nearest}` };
  }
  const timing = `${rival.labName} could launch ${rival.timing}`;
  if (launch.weeks === undefined) {
    return {
      position: "behind",
      headline:
        launch.kind === "no-candidate"
          ? `${timing}. You have not nominated a model.`
          : `${timing}. Your own launch is blocked.`,
    };
  }
  const yours =
    launch.kind === "ready"
      ? "you can launch now"
      : launch.kind === "scheduled"
        ? `your launch is ${weekCount(launch.weeks)} away`
        : `your fastest launch takes ${String(launch.weeks)}`;
  const [soonest, latest] = rival.estimateRangeWeeks;
  if (launch.weeks < soonest) {
    return { position: "ahead", headline: `You are ahead. ${timing}; ${yours}.` };
  }
  if (launch.weeks > latest) {
    return {
      position: "behind",
      headline: `You are behind. ${timing}; ${yours}.${
        deployNowOpen ? " Only Deploy now is quicker." : ""
      }`,
    };
  }
  return { position: "close", headline: `Too close to call. ${timing}; ${yours}.` };
}

/** What the player still has to do before there is anything to nominate. */
function holdsStrongModel(state: Readonly<GameState>): boolean {
  return Object.values(state.models).some(
    (model) =>
      model.ownerLabId === state.run.playerLabId && isCandidateArtifactEligible(model),
  );
}

function describeRoadToCandidate(
  state: Readonly<GameState>,
  content: CompiledContent,
): string {
  const labId = state.run.playerLabId;
  const pause = nominationWait(state);
  if (pause !== undefined) {
    return `You may nominate a model again in ${weekCount(pause.endsAt - state.run.tick)}.`;
  }
  const roads = AGI_COMPONENT_TYPES.flatMap((componentType) => {
    const road = roadToAgiComponent(state, content, labId, componentType);
    return road === undefined ? [] : [road.weeksAtLeast];
  });
  const modelReady = holdsStrongModel(state);
  if (roads.length === 0) {
    return modelReady
      ? "You have a model ready to nominate."
      : "All four works stand. You need a model good enough to nominate.";
  }
  const works = `${String(roads.length)} of the 4 works to finish: at least ${weekCount(Math.max(...roads))}.`;
  return modelReady ? works : `${works} You also need a stronger model.`;
}

/**
 * The race in one place: your next possible launch against every rival's. Shown
 * from the first live candidate, whoever owns it, until the outcome is settled.
 */
export function projectRaceView(
  state: Readonly<GameState>,
  content: CompiledContent,
  endgame: EndgameView,
  labs: readonly Pick<
    RivalWorldView,
    "labId" | "labName" | "candidateCountdown" | "candidateWorks"
  >[],
): RaceView | undefined {
  if (state.run.status !== "active") return undefined;
  const crisisActive = endgame.active && endgame.stage !== "resolved";
  const rivals = labs
    .flatMap(({ labId, labName, candidateCountdown }): RaceRivalView[] =>
      candidateCountdown === undefined
        ? []
        : [
            {
              labId,
              labName,
              modelName: candidateCountdown.modelName,
              stageLabel: candidateCountdown.stageLabel,
              estimateRangeWeeks: candidateCountdown.estimateRangeWeeks,
              estimateLabel: candidateCountdown.estimateLabel,
              timing: rivalLaunchTiming(candidateCountdown.estimateLabel),
              confidence: candidateCountdown.confidence,
              urgency: candidateCountdown.urgency,
              ...(candidateCountdown.latestReaction === undefined
                ? {}
                : { latestReaction: candidateCountdown.latestReaction }),
            },
          ],
    )
    .sort(
      (left, right) =>
        midpoint(left.estimateRangeWeeks) - midpoint(right.estimateRangeWeeks) ||
        compareCodePoints(left.labId, right.labId),
    );
  if (!crisisActive && rivals.length === 0) return undefined;
  const wait = nominationWait(state);
  const launch: RaceLaunchView = crisisActive
    ? projectLaunch(state, content, endgame)
    : {
        kind: "no-candidate",
        // "No candidate" above a page of models that could be nominated looks wrong.
        label: holdsStrongModel(state) ? "Not nominated yet" : "No candidate yet",
        detail: describeRoadToCandidate(state, content),
        ...(wait === undefined ? {} : { opensInWeeks: wait.endsAt - state.run.tick }),
      };
  const nameOf = (labId: string): string =>
    labs.find((lab) => lab.labId === labId)?.labName ?? "A rival";
  const news = describeRecentReactions(state, nameOf);
  const nearestRival = rivals.length === 0 ? nearestRivalLine(labs) : undefined;
  const wouldReact = Object.fromEntries(
    (["confirmed-claim", "public-trial", "withdrawal"] as const).flatMap((cause) => {
      const warning = describeExpectedReactions(state, cause, nameOf);
      return warning === undefined ? [] : [[cause, warning]];
    }),
  );
  return {
    ...(news === undefined ? {} : { news }),
    wouldReact,
    ...(crisisActive && endgame.candidate !== undefined
      ? { candidateName: endgame.candidate.displayName }
      : {}),
    launch,
    rivals,
    rivalsWithoutCandidate: labs
      .filter((lab) => lab.candidateCountdown === undefined)
      .map((lab) => lab.labName),
    ...(nearestRival === undefined ? {} : { nearestRival }),
    ...comparison(
      launch,
      rivals[0],
      crisisActive && endgame.commandRail.deployNow.available,
      nearestRival,
    ),
  };
}
