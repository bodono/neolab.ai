import type { ReactElement } from "react";

import { formatTeraflops, formatValuation, type GameView } from "@neolab/sim/public";

import { researchHasNoGpus, whoHasTheGpus } from "../compute/research-gpus.ts";
import { bestLeadMove } from "../people/field-leads.ts";
import { warningNeedsDecision } from "../models/anomaly-presentation.ts";
import { trainingCouldStartNow } from "../models/training-queue.ts";
import { warningStory } from "../models/warning-story.ts";
import { betweenLaunchesAdvice, emptyPlacesAdvice } from "./race-advice.ts";

export type AdvisoryDestination =
  | "compute"
  | "facilities"
  | "research"
  | "models"
  | "agi"
  | "evaluations"
  | "people"
  | "world"
  | "fundraising"
  | "buy-compute"
  | "resume"
  | "running-work"
  | "crisis";

interface AdvisoryRecommendation {
  readonly id: string;
  readonly score: number;
  readonly adviser: "CHIEF SCIENTIST" | "SAFETY CHAIR" | "CFO" | "OPERATIONS";
  readonly title: string;
  readonly reason: string;
  readonly actionLabel: string;
  readonly destination: AdvisoryDestination;
  readonly urgency: "now" | "next" | "watch";
}

/** A guided lab gets its pages one by one, and advice must not lead to a closed one. */
function isOpen(view: GameView, destination: AdvisoryDestination): boolean {
  switch (destination) {
    case "fundraising":
    case "buy-compute":
    case "resume":
    case "running-work":
    case "crisis":
      return true;
    default:
      return view.meta.labMaturity?.visibleSections.includes(destination) ?? true;
  }
}

/** Money that customers would pay is worth a word once it covers this much of the bills. */
const SERVING_HELPS_SHARE = 0.1;

/** The lab is short of money, and customers would pay for a model that nobody serves. */
function servingWouldHelp(view: GameView): boolean {
  return (
    (view.finance.insolvencyClock.active || view.finance.runway.band !== "healthy") &&
    view.market.unservedRevenueMillionsPerCycle >=
      view.finance.outgoingsMillionsPerCycle * SERVING_HELPS_SHARE
  );
}

/** Weeks until the standing income has earned enough Aura, if it ever does. */
function weeksUntilAura(view: GameView, cost: number): number | undefined {
  const { incomePerCycle, spendable } = view.topBar.aura;
  return incomePerCycle <= 0
    ? undefined
    : Math.ceil(Math.max(0, cost - spendable) / incomePerCycle) * 4;
}

/** Below $0 with no round to start: what the lab can still do about it by itself. */
function moneyWithoutInvestors(view: GameView): AdvisoryRecommendation {
  const { remainingWeeks } = view.finance.insolvencyClock;
  const [cheapest] = view.fundraising.campaigns;
  const shortOfAura =
    cheapest !== undefined && cheapest.auraCost > view.topBar.aura.spendable;
  const auraIn = shortOfAura ? weeksUntilAura(view, cheapest.auraCost) : undefined;
  const why = shortOfAura
    ? `A ${cheapest.displayName} costs ${String(cheapest.auraCost)} Aura and the lab has ${String(Math.floor(view.topBar.aura.spendable))}. ${auraIn === undefined ? "Published papers earn more." : `At this rate that takes about ${String(auraIn)} weeks, and a published paper is quicker.`}`
    : "No funding round can start now.";
  // Old GPUs can be worth so little that the lab would miss them more than the money.
  const proceeds = view.compute.sellableValueMillions;
  const canSell =
    proceeds > 0 &&
    (view.finance.balanceMillions + proceeds >= 0 ||
      proceeds >= -view.finance.netMillionsPerCycle);
  const onSale = view.models.commercialModelId !== undefined;
  return {
    id: "money-without-investors",
    score: 110,
    adviser: "CFO",
    title: `Nobody else can pay the bills, and there ${remainingWeeks === 1 ? "is 1 week" : `are ${String(remainingWeeks)} weeks`} left`,
    reason: canSell
      ? `${why} Selling every free GPU would bring in ${formatValuation(proceeds)} straight away.`
      : onSale
        ? `${why} Work that is still waiting can be called off for a refund, and every star on the payroll costs money.`
        : `${why} A model on sale brings in cash, and running fewer things at once saves it.`,
    actionLabel: canSell
      ? "Sell some GPUs"
      : onSale
        ? "See what is running"
        : "Open Models",
    destination: canSell ? "buy-compute" : onSale ? "running-work" : "models",
    urgency: "now",
  };
}

interface AdvisoryBoardProps {
  readonly view: GameView;
  readonly paused: boolean;
  readonly onNavigate: (destination: AdvisoryDestination) => void;
}

function projectIsRunning(
  view: GameView,
  kind: "training" | "evaluation" | "productisation" | "fundraising" | "construction",
): boolean {
  return view.facilities.projects.some(
    (project) =>
      project.kind === kind &&
      (project.status === "queued" ||
        project.status === "active" ||
        project.status === "paused"),
  );
}

function currentModel(view: GameView): GameView["models"]["cards"][number] | undefined {
  return view.models.cards.find((model) => model.modelId === view.models.currentModelId);
}

function modelHasProductisation(
  model: GameView["models"]["cards"][number] | undefined,
): boolean {
  return (
    model !== undefined &&
    Object.values(model.deployment.productisationRuns).some((runs) => runs > 0)
  );
}

/** Nobody advises putting customers on a model that is worse than the one they have. */
function beatsTheModelOnSale(
  view: GameView,
  model: GameView["models"]["cards"][number],
): boolean {
  const onSale = view.models.cards.find(
    ({ modelId }) => modelId === view.models.commercialModelId,
  );
  return (
    onSale === undefined ||
    onSale.modelId === model.modelId ||
    model.frontierCapabilityEstimate > onSale.frontierCapabilityEstimate
  );
}

/** Warnings that wait for the player. One the lab is already working on does not. */
function waitingWarnings(
  model: GameView["models"]["cards"][number] | undefined,
): GameView["models"]["cards"][number]["anomalies"] {
  return (
    model?.anomalies.filter(
      (anomaly) => warningNeedsDecision(anomaly) && !anomaly.heldByCrisis,
    ) ?? []
  );
}

/**
 * A deterministic, state-aware tutorial policy. It only recommends destinations that
 * are presently useful; the player still makes every consequential choice.
 */
/** The same advice for each new model, in other words. */
function untestedTitle(modelName: string, models: number): string {
  const titles = [
    `Nobody has asked ${modelName} how it feels about us`,
    `${modelName} has opinions, and nobody has asked for them`,
    `It would be nice to know what ${modelName} thinks`,
    `Nobody has had a proper talk with ${modelName} yet`,
    `${modelName} is new here, and somebody should say hello`,
    `We know how clever ${modelName} is, and not much else`,
    `Somebody should sit down with ${modelName} and ask`,
  ] as const;
  return titles[Math.max(0, models - 1) % titles.length] ?? titles[0];
}

export function buildAdvisoryRecommendations(
  view: GameView,
  paused: boolean,
): readonly AdvisoryRecommendation[] {
  const recommendations: AdvisoryRecommendation[] = [];
  const model = currentModel(view);
  const hasProductisation = modelHasProductisation(model);
  const trainingRunning = projectIsRunning(view, "training");
  const productisationRunning = projectIsRunning(view, "productisation");
  const evaluationRunning = projectIsRunning(view, "evaluation");
  const fundraisingRunning = projectIsRunning(view, "fundraising");
  const constructionRunning = projectIsRunning(view, "construction");
  const hasMajorProjectSlot = view.facilities.capacity.slotsForNewWork > 0;
  const availableCampaign = view.fundraising.campaigns.find(
    (campaign) => campaign.available && campaign.bankruptcyFirstInWeeks === undefined,
  );
  const availableOffer = view.fundraising.offers
    .filter((offer) => offer.status === "available")
    .sort((left, right) => left.expiresInWeeks - right.expiresInWeeks)[0];
  const availableFacility = view.facilities.catalogue.find(
    (facility) =>
      facility.available &&
      !facility.completed &&
      !facility.building &&
      facility.cashCostMillions <= view.finance.balanceMillions,
  );
  const recruitableCandidate = view.people.market.candidates.find(
    (candidate) => candidate.listedTerms.blockers.length === 0,
  );
  const warnings = waitingWarnings(model);
  const confirmedWarning = warnings.find(({ status }) => status === "confirmed");
  const askedAgainIn = Math.min(
    ...warnings.map(({ asksAgainInWeeks }) => asksAgainInWeeks ?? 0),
  );
  const safetyShareOfResearch =
    view.compute.allocation.research.physicalGpusPerWeek <= 0
      ? 0
      : view.compute.allocation.safety.physicalGpusPerWeek /
        view.compute.allocation.research.physicalGpusPerWeek;

  if (view.endgame.active && view.endgame.stageActions.kind === "candidate-activation") {
    recommendations.push({
      id: "candidate-waiting",
      score: 100,
      adviser: "SAFETY CHAIR",
      title: "You could nominate a model",
      reason:
        "Nominating starts the Deployment Crisis and stops ordinary training. Testing it first, or training a better one, is a fair answer while the race allows it.",
      actionLabel: "Look at your candidates",
      destination: "crisis",
      urgency: "next",
    });
  } else if (view.endgame.active) {
    recommendations.push({
      id: "deployment-crisis",
      score: 120,
      adviser: "SAFETY CHAIR",
      title: "The Deployment Crisis needs the room",
      reason:
        "The normal operating plan is now secondary. Review the candidate, evidence, access, and crisis projects before time advances.",
      actionLabel: "Open crisis controls",
      destination: "crisis",
      urgency: "now",
    });
  }

  if (view.research.pendingPublicationPaperIds.length > 0) {
    recommendations.push({
      id: "publish-paper",
      score: view.meta.labBusinessHeld ? 20 : 115,
      adviser: "CHIEF SCIENTIST",
      title: "A paper is waiting for a publication decision",
      reason:
        "Publishing earns Aura and score but shares every scientific effect immediately. Secrecy keeps those effects inside your lab and earns no publication prestige.",
      actionLabel: "Review the paper",
      destination: "research",
      urgency: view.meta.labBusinessHeld ? "watch" : "now",
    });
  }

  if (availableOffer !== undefined) {
    recommendations.push({
      id: "funding-offer",
      score: 112 + Math.max(0, 4 - availableOffer.expiresInWeeks),
      adviser: "CFO",
      title: `${formatValuation(availableOffer.cashMillions)} funding offer needs an answer`,
      reason: `It expires in ${String(availableOffer.expiresInWeeks)} week${availableOffer.expiresInWeeks === 1 ? "" : "s"}. Review its conditions before accepting the largest number in the room.`,
      actionLabel: "Review funding offer",
      destination: "fundraising",
      urgency: "now",
    });
  } else if (
    !fundraisingRunning &&
    availableCampaign !== undefined &&
    view.finance.runway.band !== "healthy"
  ) {
    recommendations.push({
      id: "fundraise",
      score: view.finance.runway.band === "critical" ? 110 : 94,
      adviser: "CFO",
      title:
        view.finance.runway.band === "critical"
          ? "Start fundraising before the runway becomes a crater"
          : "Open a fundraising process",
      reason: `${view.finance.runway.explanation} ${availableCampaign.displayName} is feasible now and costs ${String(availableCampaign.auraCost)} Aura.`,
      actionLabel: "Open fundraising",
      destination: "fundraising",
      urgency: view.finance.runway.band === "critical" ? "now" : "next",
    });
  } else if (!fundraisingRunning && view.finance.insolvencyClock.active) {
    recommendations.push(moneyWithoutInvestors(view));
  }

  const heldFor = view.facilities.capacity.slotsHeldFor;
  if (
    heldFor !== undefined &&
    view.facilities.projects.some(
      (project) => project.kind === "training" && trainingCouldStartNow(view, project),
    )
  ) {
    recommendations.push({
      id: "stuck-training",
      score: 109,
      adviser: "OPERATIONS",
      title: "The next model is stuck behind a building",
      reason: `${heldFor.displayName} needs ${String(heldFor.slotsNeeded)} slots, and keeps a free one empty until they are ready. The training run could start in it today.`,
      actionLabel: "See the training run",
      destination: "models",
      urgency: "now",
    });
  }

  if (model === undefined && !trainingRunning) {
    recommendations.push({
      id: "first-model",
      score: 108,
      adviser: "CHIEF SCIENTIST",
      title: `Train ${view.models.cards.length === 0 ? "the first" : "a new"} ${view.identity.aiName} model`,
      reason:
        "The lab has researchers and GPUs, but no AI model. Customer demand and model launches remain impossible until a training run finishes.",
      actionLabel: hasMajorProjectSlot ? "Configure training" : "Queue training",
      destination: "models",
      urgency: "now",
    });
  } else if (
    model !== undefined &&
    !hasProductisation &&
    !productisationRunning &&
    beatsTheModelOnSale(view, model) &&
    // Nobody advises selling a model that may be superintelligence.
    !view.models.candidateCustody.artifacts.some(
      ({ modelId }) => modelId === model.modelId,
    )
  ) {
    const promise = model.deployment.launchPromiseWarning;
    if (promise === undefined) {
      recommendations.push({
        id: "productise-model",
        score: hasMajorProjectSlot ? 105 : 76,
        adviser: "OPERATIONS",
        title: `Turn ${model.displayName} into a usable product`,
        reason: hasMajorProjectSlot
          ? "Training produced an internal model, not a customer service. Choose a launch plan."
          : "Training produced an internal model, not a customer service. You can configure its launch now and add it to the waiting queue.",
        actionLabel: "Configure launch",
        destination: "models",
        urgency: hasMajorProjectSlot ? "now" : "watch",
      });
    } else if (!evaluationRunning) {
      recommendations.push({
        id: "test-before-launch",
        score: 105,
        adviser: "SAFETY CHAIR",
        title: `Test ${model.displayName} before you launch it`,
        reason: promise,
        actionLabel: "Open evaluations",
        destination: "evaluations",
        urgency: "now",
      });
    }
  } else if (
    model !== undefined &&
    hasProductisation &&
    model.deployment.policy === "internal-only"
  ) {
    recommendations.push({
      id: "deploy-model",
      score: 103,
      adviser: "OPERATIONS",
      title: `Decide how ${model.displayName} leaves the building`,
      reason:
        "The model is product-ready but internal-only. A managed deployment can create demand and revenue; broader access also raises incident and regulatory risk.",
      actionLabel: "Choose deployment policy",
      destination: "models",
      urgency: "now",
    });
  }

  const readyWork = view.models.candidateProgramme.components.find(
    (component) => component.status === "available" && component.blockers.length === 0,
  );
  if (readyWork !== undefined) {
    recommendations.push({
      id: `agi-work:${readyWork.componentType}`,
      score: 99,
      adviser: "OPERATIONS",
      title: `${readyWork.displayName} can begin`,
      reason: `It is one of the four works an AGI needs, and takes ${String(readyWork.road?.workWeeksLeft ?? 0)} weeks. Rivals have lists of their own.`,
      actionLabel: "See the four works",
      destination: "agi",
      urgency: "next",
    });
  }

  if (
    model !== undefined &&
    !evaluationRunning &&
    model.evaluations.every((evaluation) => evaluation.programme === "baseline")
  ) {
    recommendations.push({
      id: "test-model",
      score: 84,
      adviser: "SAFETY CHAIR",
      title: untestedTitle(model.displayName, view.models.cards.length),
      reason:
        "An alignment interview is quick and cheap. From Tier 1 up, every test also teaches the lab to read its next model.",
      actionLabel: "Open evaluations",
      destination: "evaluations",
      urgency: "next",
    });
  }

  // The alarm opens a window once. After "Review later", only the Models page shows it.
  const alarm = view.models.candidateCustody.artifacts.find(
    ({ activeSignal, gone }) => activeSignal !== undefined && !gone,
  );
  if (alarm?.activeSignal !== undefined) {
    const weeksOpen = view.meta.tick - alarm.activeSignal.triggeredAtTick;
    recommendations.push({
      id: "custody-alarm",
      score: 102,
      adviser: "SAFETY CHAIR",
      title: `Nobody has looked into the alarm about ${alarm.displayName}`,
      reason: `${
        weeksOpen < 2
          ? "It went off a moment ago."
          : `It went off ${String(weeksOpen)} weeks ago, and it has not stopped blinking.`
      } Until somebody looks, nobody can say what the model was doing.`,
      actionLabel: "Open the Models page",
      destination: "models",
      urgency: "now",
    });
  }

  if (model !== undefined && warnings.length > 0) {
    recommendations.push({
      id: "investigate-anomalies",
      score: 101,
      adviser: "SAFETY CHAIR",
      title:
        confirmedWarning !== undefined
          ? `A warning about ${model.displayName} was real, and nobody is repairing it`
          : warnings.length === 1
            ? `A warning about ${model.displayName} is waiting for you`
            : `${String(warnings.length)} warnings about ${model.displayName} are waiting for you`,
      reason:
        confirmedWarning !== undefined
          ? `${warningStory(view, confirmedWarning).meaning} A repair strengthens the lab's controls around it.`
          : askedAgainIn > 0
            ? `You put it off, and it asks again in ${String(askedAgainIn)} week${askedAgainIn === 1 ? "" : "s"}. It is easier to live with a model you have not sold.`
            : "An open warning weakens your evidence and can raise the risk of an accident. Look into it, or decide to live with it.",
      actionLabel: "Open evaluations",
      destination: "evaluations",
      urgency: "now",
    });
  }

  // Demand expressed on the same whole-fleet scale as the player's ceiling, so
  // the two can be compared without one of them shifting under reservations.
  const servingDemandFleetShareBasisPoints =
    view.market.servingDemandCap.fleetPhysicalGpus <= 0
      ? 0
      : Math.round(
          (view.market.servingDemandCap.maximumPhysicalGpus * 10_000) /
            view.market.servingDemandCap.fleetPhysicalGpus,
        );
  const researchStopped = researchHasNoGpus(view);
  if (researchStopped) {
    recommendations.push({
      id: "research-stopped",
      score: 104,
      adviser: "CHIEF SCIENTIST",
      title: "Research has no GPUs, so it has stopped",
      reason: whoHasTheGpus(view),
      actionLabel: "Review GPU allocation",
      destination: "compute",
      urgency: "now",
    });
  }

  // With research at a standstill, there is nothing more to give to customers.
  if (
    !researchStopped &&
    view.models.commercialModelId !== undefined &&
    servingDemandFleetShareBasisPoints > 0 &&
    view.compute.allocation.serving.basisPoints < servingDemandFleetShareBasisPoints
  ) {
    // A lab that already earns more than it spends has a choice, not an emergency.
    const pressing = view.market.unmetTeraflops > 0 && !view.finance.runway.isInfinite;
    // Below zero, serving comes before a round or a sale: it pays, and investors look at it.
    const rescue = servingWouldHelp(view);
    recommendations.push({
      id: "serve-demand",
      score: rescue ? 111 : pressing ? 100 : 86,
      adviser: "CFO",
      title: rescue
        ? "Customers would pay, and we aren't serving them"
        : view.market.unmetTeraflops > 0
          ? "Customers are asking for more compute"
          : "The deployed model can support serving revenue",
      reason: rescue
        ? `Give them GPUs, and they would pay about ${formatValuation(view.market.unservedRevenueMillionsPerCycle)} more every 4 weeks. Investors look at sales too, so the next funding round would be bigger. Research gets less.`
        : `Customers currently request ${formatTeraflops(view.market.requestedTeraflops)} of inference compute. Serving earns cash but diverts the same effective compute from research.${view.finance.runway.isInfinite ? " The lab already earns more than it spends." : ""}`,
      actionLabel: "Review GPU allocation",
      destination: "compute",
      urgency: pressing ? "now" : "next",
    });
  }

  // Finished programmes pass their GPUs on, until every one of that kind is done.
  const capabilityShare =
    view.compute.queuedAllocation?.capabilityBasisPoints ??
    view.compute.allocation.capabilities.basisPoints;
  const finished = (programmes: readonly { readonly level: number }[]): boolean =>
    programmes.length > 0 && programmes.every(({ level }) => level >= 100);
  const capabilityDone = finished(view.research.capabilityDomains);
  const safetyDone = finished(view.research.safetyPrograms);
  const idleShare = capabilityDone ? capabilityShare : 10_000 - capabilityShare;
  if (capabilityDone !== safetyDone && idleShare > 0) {
    const [idle, other] = capabilityDone
      ? ["capability", "Safety"]
      : ["safety", "Capability"];
    recommendations.push({
      id: "finished-research",
      score: 96,
      adviser: "CHIEF SCIENTIST",
      title: `There is no ${idle} research left to do`,
      reason: `Every ${idle} programme has reached its last level, yet ${String(Math.round(idleShare / 100))}% of research compute still goes there. ${other} research could use it.`,
      actionLabel: "Move the research split",
      destination: "research",
      urgency: "next",
    });
  }

  if (
    view.compute.allocation.research.physicalGpusPerWeek > 0 &&
    safetyShareOfResearch < 0.2
  ) {
    recommendations.push({
      id: "safety-allocation",
      score: 83,
      adviser: "SAFETY CHAIR",
      title: "Safety research is receiving less than one GPU in five",
      reason:
        "Capabilities may advance faster than the evidence and controls needed to use them. The correct ratio is uncertain; zero is unusually confident.",
      actionLabel: "Review research allocation",
      destination: "compute",
      urgency: "next",
    });
  }

  if (
    view.politics.pressureBand === "licensing" ||
    view.politics.pressureBand === "restriction" ||
    view.politics.pressureBand === "crisis"
  ) {
    recommendations.push({
      id: "political-pressure",
      score: view.politics.pressureBand === "crisis" ? 100 : 88,
      adviser: "OPERATIONS",
      title: `Government pressure has reached ${view.politics.pressureBand}`,
      reason: view.politics.pressureExplanation,
      actionLabel: "Review government relations",
      destination: "world",
      urgency: view.politics.pressureBand === "crisis" ? "now" : "next",
    });
  }

  if (availableFacility !== undefined && !constructionRunning) {
    recommendations.push({
      id: `facility:${availableFacility.definitionId}`,
      score: 69,
      adviser: "OPERATIONS",
      title: `The lab can build ${availableFacility.displayName}`,
      reason: `${availableFacility.summary} It costs ${formatValuation(availableFacility.cashCostMillions)} and takes ${String(availableFacility.durationWeeks)} weeks.`,
      actionLabel: "Review facilities",
      destination: "facilities",
      urgency: "next",
    });
  }

  const unassignedResearcher = view.people.roster.find(
    (researcher) => researcher.assignment === undefined,
  );
  const led = new Set(view.people.roster.map(({ assignment }) => assignment?.targetId));
  const openProgramme = [
    ...view.research.capabilityDomains,
    ...view.research.safetyPrograms,
  ].some(({ programId, level }) => level < 100 && !led.has(programId));
  if (unassignedResearcher !== undefined && openProgramme) {
    recommendations.push({
      id: `assign-researcher:${unassignedResearcher.researcherId}`,
      score: 107,
      adviser: "CHIEF SCIENTIST",
      title: `Assign ${unassignedResearcher.displayName} as a programme lead`,
      reason: `${unassignedResearcher.displayName} is on payroll but is not leading a research programme, so their programme-lead contribution is inactive. Choose a capability or safety programme.`,
      actionLabel: "Assign researcher",
      destination: "people",
      urgency: "now",
    });
  }

  const leadMove = bestLeadMove(view);
  if (leadMove !== undefined) {
    const { star, from, to, bonusPercent, present } = leadMove;
    recommendations.push({
      id: `lead-move:${star.researcherId}`,
      score: 68,
      adviser: "CHIEF SCIENTIST",
      title: `${star.displayName} has finished ${from}`,
      reason: `${from} has nothing left to find. In ${to} ${star.displayName} would add ${String(bonusPercent)}%${
        present === undefined
          ? ", and nobody leads it."
          : `, where ${present.name} adds ${String(present.bonusPercent)}%.`
      }`,
      actionLabel: "Move a lead",
      destination: "people",
      urgency: "next",
    });
  }

  if (view.people.slots.vacant > 0 && recruitableCandidate !== undefined) {
    recommendations.push({
      id: "recruit-researcher",
      score: 65,
      adviser: "CHIEF SCIENTIST",
      title: `${recruitableCandidate.displayName} is available`,
      reason: `A star-researcher slot is vacant. The listed terms are ${formatValuation(recruitableCandidate.listedTerms.signingCashMillions)} signing, ${formatValuation(recruitableCandidate.listedTerms.salaryMillionsPerCycle)} per cycle, and ${String(recruitableCandidate.listedTerms.auraCost)} Aura.`,
      actionLabel: "Open talent market",
      destination: "people",
      urgency: "next",
    });
  }

  // Only worth a word when the lab would hardly miss the money.
  const cheapestPublicStep = view.prosperity.publicWorksOpen
    ? view.prosperity.programmes
        .filter((programme) => programme.publicWorks.blocker === undefined)
        .flatMap((programme) =>
          programme.publicWorks.steps.filter((step) => step.status === "next"),
        )
        .sort((left, right) => left.costMillions - right.costMillions)[0]
    : undefined;
  if (
    cheapestPublicStep !== undefined &&
    cheapestPublicStep.costMillions * 4 <= view.finance.balanceMillions
  ) {
    recommendations.push({
      id: "public-programmes",
      score: 62,
      adviser: "CFO",
      title: `There is ${formatValuation(view.finance.balanceMillions)} in the bank`,
      reason: `Some of it could go to everybody else. A public programme starts at ${formatValuation(cheapestPublicStep.costMillions)} and makes the world readier for your AGI, which counts when you deploy one.`,
      actionLabel: "See public programmes",
      destination: "world",
      urgency: "watch",
    });
  }

  const hurryable = view.facilities.projects
    .flatMap(({ displayName, roundTheClock }) =>
      roundTheClock === undefined ||
      roundTheClock.on ||
      roundTheClock.blocker !== undefined ||
      roundTheClock.costMillions * 4 > view.finance.balanceMillions
        ? []
        : [{ displayName, ...roundTheClock }],
    )
    .sort((left, right) => right.weeksSaved - left.weeksSaved)[0];
  if (hurryable !== undefined) {
    recommendations.push({
      id: "build-round-the-clock",
      score: 63,
      adviser: "CFO",
      title: `Money could hurry ${hurryable.displayName}`,
      reason: `Crews working day and night would finish ${String(hurryable.weeksSaved)} ${hurryable.weeksSaved === 1 ? "week" : "weeks"} sooner, for ${formatValuation(hurryable.costMillions)}. It would also cost ${String(hurryable.controlCost)} Practical Control for good, and I am told that one is hard to buy back.`,
      actionLabel: "See the building work",
      destination: "running-work",
      urgency: "watch",
    });
  }

  const nextLaunch = trainingRunning ? undefined : betweenLaunchesAdvice(view);
  if (nextLaunch !== undefined) {
    recommendations.push({
      id: "next-launch",
      score: 97,
      adviser: "CHIEF SCIENTIST",
      title: nextLaunch.title,
      reason: nextLaunch.reason,
      actionLabel: "Plan a training run",
      destination: "models",
      urgency: "next",
    });
  }

  const emptyPlaces = emptyPlacesAdvice(view);
  if (emptyPlaces !== undefined) {
    recommendations.push({
      id: "empty-gpu-places",
      score: emptyPlaces.pressing ? 95 : 72,
      adviser: "OPERATIONS",
      title: emptyPlaces.title,
      reason: emptyPlaces.reason,
      actionLabel: "Open GPU market",
      destination: "buy-compute",
      urgency: "next",
    });
  }

  if (
    emptyPlaces === undefined &&
    view.compute.allocatablePhysicalGpus < 2_000 &&
    view.compute.pendingDeliveries.length === 0 &&
    view.finance.balanceMillions > 4
  ) {
    recommendations.push({
      id: "buy-compute",
      score: 61,
      adviser: "OPERATIONS",
      title: "Unreserved GPU headroom is getting thin",
      reason:
        "A new training run or facility could take the last of the free GPUs. Newer GPUs do more in the same space, and another datacentre makes room for more of them.",
      actionLabel: "Open GPU market",
      destination: "buy-compute",
      urgency: "watch",
    });
  }

  if (trainingRunning || productisationRunning || fundraisingRunning) {
    const runningLabel = trainingRunning
      ? "model training"
      : productisationRunning
        ? "productisation"
        : "fundraising";
    recommendations.push({
      id: "advance-project",
      score: paused ? 58 : 38,
      adviser: "OPERATIONS",
      title: paused
        ? `Resume time to advance ${runningLabel}`
        : `${runningLabel} is moving`,
      reason: paused
        ? "Projects update on simulation weeks. Nothing progresses while the clock is paused."
        : "The project is already underway. Use this time to adjust research, recruit, or review the next decision.",
      actionLabel: paused ? "Resume time" : "Review active projects",
      destination: paused
        ? "resume"
        : trainingRunning || productisationRunning
          ? "models"
          : "fundraising",
      urgency: "watch",
    });
  }

  recommendations.push({
    id: "research-programmes",
    score: 45,
    adviser: "CHIEF SCIENTIST",
    title: "Review the research portfolio",
    reason: "Check whether the current GPU allocation still matches the lab's strategy.",
    actionLabel: "Open research",
    destination: "research",
    urgency: "watch",
  });

  recommendations.push({
    id: "run-clock",
    score: paused ? 34 : 20,
    adviser: "OPERATIONS",
    title: paused ? "The simulation is paused" : "Let the lab operate",
    reason: paused
      ? "Research, demand, projects, rivals, and events update only when a simulation week passes."
      : "No immediate intervention is required. The board reluctantly authorises one week of people doing their jobs.",
    actionLabel: paused ? "Resume at current speed" : "Review compute controls",
    destination: paused ? "resume" : "compute",
    urgency: "watch",
  });

  const usedAdvisers = new Set<AdvisoryRecommendation["adviser"]>();
  const selected: AdvisoryRecommendation[] = [];
  for (const recommendation of recommendations
    .filter(({ destination }) => isOpen(view, destination))
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))) {
    if (
      selected.some(
        (existing) =>
          existing.destination === recommendation.destination &&
          existing.urgency === recommendation.urgency,
      )
    ) {
      continue;
    }
    if (usedAdvisers.has(recommendation.adviser) && selected.length < 2) continue;
    selected.push(recommendation);
    usedAdvisers.add(recommendation.adviser);
    if (selected.length === 3) break;
  }
  return selected;
}

export function AdvisoryBoard({
  view,
  paused,
  onNavigate,
}: AdvisoryBoardProps): ReactElement {
  const recommendations = buildAdvisoryRecommendations(view, paused);
  return (
    <section className="advisory-board" aria-labelledby="advisory-board-title">
      <header>
        <div>
          <p className="eyebrow">STRATEGIC ADVISORY BOARD // NON-BINDING</p>
          <h2 id="advisory-board-title">The board has suggestions</h2>
        </div>
        <span>Reconsiders every week</span>
      </header>
      <div className="advisory-board-layout">
        <div className="advisory-recommendations">
          {recommendations.map((recommendation, index) => (
            <article
              className={`advisory-recommendation urgency-${recommendation.urgency}`}
              key={recommendation.id}
            >
              <header>
                <span>{recommendation.adviser}</span>
                <small>
                  {index === 0
                    ? recommendation.urgency === "now"
                      ? "DO THIS NOW"
                      : "BEST NEXT MOVE"
                    : recommendation.urgency === "watch"
                      ? "KEEP AN EYE ON"
                      : "ALSO USEFUL"}
                </small>
              </header>
              <h3>{recommendation.title}</h3>
              <p>{recommendation.reason}</p>
              <button
                className={index === 0 ? "primary" : "secondary"}
                type="button"
                onClick={() => onNavigate(recommendation.destination)}
              >
                {recommendation.actionLabel} →
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
