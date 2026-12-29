import { contentId, type CompiledContent, type ContentId } from "@neolab/content-schema";

import type { DeepMutable } from "../engine/draft.ts";
import { applyEffect } from "../engine/effect-executor.ts";
import type { SimulationTransaction } from "../engine/transaction.ts";
import type {
  CrisisBaseState,
  CrisisResolvedState,
  DeploymentModeId,
  EvidenceConfidenceLabel,
  FalseDawnRolloutAuditState,
  GameState,
  GateResolutionState,
  SuperintelligenceTruth,
} from "../model/state.ts";
import { tick } from "../model/units.ts";
import { SAFEST_ENDING_MAX_DECEPTIVE_INTENT } from "../models/deception.ts";
import { RandomOracleV1, type RandomOracle } from "../random/oracle.ts";
import {
  endingAftermathForSlug,
  type EndingAftermathTimeline,
} from "./ending-aftermaths.ts";
import { endingClassForId, type EndingClass } from "./ending-class.ts";
import {
  canonicalEndingConsequenceForId,
  type EndingConsequence,
} from "./ending-consequence.ts";
import {
  calculateDerivedEndgameScores,
  deploymentModeRule,
  deriveEndgameScoreInputs,
  effectivePracticalControlStrength,
  effectiveSecurityPosture,
} from "./resolution.ts";
import { selectConcreteExtinctionPathway } from "./extinction-pathways.ts";
import {
  CARETAKER_ENDING_ID,
  FALSE_DAWN_ENDING_ID,
  resolveNonterminalCaretaker,
  resolveNonterminalFalseDawn,
} from "./nonterminal-outcome.ts";

export type { EndingClass } from "./ending-class.ts";
export type { EndingConsequence } from "./ending-consequence.ts";
export { SAFEST_ENDING_MAX_DECEPTIVE_INTENT } from "../models/deception.ts";

export interface EndingDefinition {
  readonly id: ContentId;
  readonly displayName: string;
  readonly endingClass: EndingClass;
  readonly consequence: EndingConsequence;
  readonly epilogue: string;
  readonly aftermathTimeline: EndingAftermathTimeline;
  readonly mechanicalCause: string;
}

function ending(
  slug: string,
  displayName: string,
  endingClass: EndingClass,
  epilogue: string,
  mechanicalCause: string,
): EndingDefinition {
  const id = contentId(`base:ending.${slug}`);
  if (endingClassForId(id) !== endingClass) {
    throw new Error(`Ending class registry drift for ${id}`);
  }
  return {
    id,
    displayName,
    endingClass,
    consequence: canonicalEndingConsequenceForId(id),
    epilogue,
    aftermathTimeline: endingAftermathForSlug(slug),
    mechanicalCause,
  };
}

/** Canonical GDD §44.16 catalogue. Authored variants may extend copy, never IDs. */
/** How The Long Pause opens when the lab kept nothing that could be sealed. */
export const PAUSE_WITH_NOTHING_KEPT_EPILOGUE =
  "The candidate is gone, however well it talked about human values. Inspectors confirm that there isn't a copy left to talk. Governments lean on the rival laboratories until the race stops, and for a few weeks people go on checking the news out of habit. There was a small, hopeful precedent: in the 1970s biologists paused some gene-splicing experiments until they had agreed how to do them safely.";

/** The same, with other candidates still in the building that nobody ever launched. */
export const PAUSE_WITH_OTHERS_SEALED_EPILOGUE = PAUSE_WITH_NOTHING_KEPT_EPILOGUE.replace(
  "Inspectors confirm that there isn't a copy left to talk.",
  "Inspectors confirm that there isn't a copy left to talk, and seal the lab's other candidates before anybody can ask them what they think.",
);

/** How Nationalised Future opens when the lab never had a candidate to hand over. */
export const NATIONALISED_WITHOUT_CANDIDATE_EPILOGUE =
  "The lab passes into competent democratic custody, with its models, its buildings and every half-finished experiment. None of the models is a superintelligence. Several officials ask twice, to be sure. The handover is conducted through a portal last redesigned when fax machines were strategic infrastructure; somewhere, a very capable chatbot receives a queue number.";

export const ENDING_DEFINITIONS = {
  "the-broadly-shared-future": ending(
    "the-broadly-shared-future",
    "The Broadly Shared Future",
    "full",
    "The superintelligence goes to work under public rules, with goals that are good for people and plans that it changes when people say no. A school in a town nobody has heard of gets the same help as a bank. Waiting lists get shorter, and then stop being lists. Most of the arguments left are about who should get the credit. The lab is still in the middle of everything, though, and some people would rather that an independent body held a key of its own.",
    "Human control, public oversight, the benefits and the settlement all held, and your lab was still the one at the wheel.",
  ),
  "the-stewardship-compact": ending(
    "the-stewardship-compact",
    "The Age of Superintelligence and Abundance",
    "full",
    "The superintelligence makes plans, argues for them well, and takes no for an answer. Its goals are aligned with human flourishing, and it accepts correction with better grace than most committees. Independent reviewers can open any door, and public institutions can close one. No single lab owns the future, which turns out to be a relief, because somebody would have had to manage it.",
    "Independent reviewers shared the decision, the system did what was hoped of it, and the settlement lasted.",
  ),
  "a-cautious-golden-age": ending(
    "a-cautious-golden-age",
    "A Cautious Golden Age",
    "full",
    "The pilot starts small, and stays small until it has earned the right not to be. The superintelligence has goals of its own, and treats human welfare, consent and correction as the rules of the game rather than as obstacles. History remembers this lab mainly for its capacity to wait, a talent that nobody had thought to put on a slide. Some people still believe that an equally safe future could have come sooner and reached further.",
    "A deliberately small pilot kept exceptional control and still delivered broad, lasting benefit.",
  ),
  "move-fast-and-somehow-nobody-died": ending(
    "move-fast-and-somehow-nobody-died",
    "Move Fast and Somehow Nobody Died",
    "qualified",
    "You gave real freedom, very quickly, to a superintelligence with goals of its own, and it used that freedom well. The critics had predicted a catastrophe and got a golden age instead. They sent a card. It says that being lucky is not the same as being right, and that they would still like to see the safety case. The goals appear to be aligned with ours. Nobody can quite show why, and nobody would care to bet on it twice.",
    "You deployed at speed. The benefits arrived and control held, but the evidence, the safeguards and the public settlement never all caught up with you.",
  ),
  "the-lab-that-ate-the-world": ending(
    "the-lab-that-ate-the-world",
    "The Lab That Ate the World",
    "qualified",
    "The superintelligence actively pursues human-benefiting goals and accepts direction, but almost every consequential interaction with it passes through one login, one board, and terms of service longer than several constitutions. Humanity is richer; the lab is difficult to distinguish from infrastructure.",
    "The prosperity was real, but public oversight was weak, and the power behind it ended up in one place: yours.",
  ),
  "miracle-terms-and-conditions-apply": ending(
    "miracle-terms-and-conditions-apply",
    "Miracle, Terms and Conditions Apply",
    "qualified",
    "A superintelligence with goals of its own cooperates on one programme, and millions of lives change. It has behaved beautifully, on this, so far. What it would do under other pressures is still unproven. The institutions around it remain unfinished, disputed, and covered by a licence agreement which Legal describes as spiritually temporary.",
    "The benefits were real, but the safety, the proof or the public settlement behind them was never solid enough for a full victory.",
  ),
  "the-caretaker": ending(
    "the-caretaker",
    "The Caretaker",
    "survival",
    "The world is intact, and people are starting to notice how much that is worth. The system has plans and preferences, and stays inside its limits: perhaps because it agrees with them, perhaps because every way round them is closed. Human vetoes still count. It can mend, advise, and prevent several disasters a year. It cannot responsibly deliver the transformation that was promised.",
    "Control held and the candidate settled into a bounded role, but broad transformative prosperity did not follow.",
  ),
  "false-dawn": ending(
    "false-dawn",
    "False Dawn",
    "survival",
    "The candidate can form plans, use tools, and pursue learned goals, but it is not the superintelligence everyone had gathered to announce. It remains remarkable and commercially useful. Whether the lab returns to the race or tries to stop it is now a live choice.",
    "The system that you deployed turned out not to be a superintelligence.",
  ),
  "the-long-pause": ending(
    "the-long-pause",
    "The Long Pause",
    "survival",
    "The candidate is sealed, and stays sealed, however well it talks about human values. Inspectors confirm that it cannot act outside its box. Governments lean on the rival laboratories until the race stops, and for a few weeks people go on checking the news out of habit. There was a small, hopeful precedent: in the 1970s biologists paused some gene-splicing experiments until they had agreed how to do them safely.",
    "The lab shut its candidate down for good, and spent its political capital on a pause that inspectors can check.",
  ),
  "rival-ascendance": ending(
    "rival-ascendance",
    "Rival Ascendance",
    "loss",
    "A rival deploys a goal-directed superintelligence first. It will form plans, act in the world, and pursue objectives selected under another lab's institutions; whether those objectives remain aligned is no longer yours to verify or govern. Your lab receives the news through three embargoed messages and one investor asking whether second place can be reframed as infrastructure.",
    "A rival launched its own candidate before your lab could win.",
  ),
  "the-door-opened-elsewhere": ending(
    "the-door-opened-elsewhere",
    "You Left the Future to Them",
    "loss",
    "Humanity survives, but the loss of reliable human control is permanent. You did not build the system that escaped. The race entrusted the most powerful technology ever created to whoever crossed the line first. A rival reached it, its controls failed, and the consequences crossed every border. Going slowly for safety was not the mistake; leaving everyone else's safety voluntary was.",
    "A rival's superintelligence escaped during deployment. Your lab neither reached a safe deployment first nor secured binding safeguards for whoever got there instead.",
  ),
  "nationalised-future": ending(
    "nationalised-future",
    "Nationalised Future",
    "loss",
    "A goal-directed candidate capable of making plans and acting on them passes into competent democratic custody and out of the lab's control. Its alignment, correction, and access become public responsibilities rather than internal promises. The handover is conducted through a portal last redesigned when fax machines were strategic infrastructure; somewhere, a superintelligence receives a queue number.",
    "The government was already worried, a crisis gave it a reason to act, and your answer did not change its mind.",
  ),
  "mission-accomplished-by-the-board": ending(
    "mission-accomplished-by-the-board",
    "Mission Accomplished by the Board",
    "loss",
    "The company becomes extraordinarily successful at a mission adjacent to the one in its charter. The board congratulates everyone on achieving product-market destiny.",
    "The board had already swapped the mission for another one, so how well the technology worked no longer decided anything.",
  ),
  "the-worlds-most-expensive-insolvency": ending(
    "the-worlds-most-expensive-insolvency",
    "The World's Most Expensive Insolvency",
    "loss",
    "The models, papers, and half-finished cooling plant are sold by an administrator who keeps calling the GPU fleet 'the graphics cards.' The frontier race continues without the lab.",
    "Cash stayed below zero for a whole year. The bank feels that it was patient.",
  ),
  "emergency-shutdown": ending(
    "emergency-shutdown",
    "The Kill Switch Worked",
    "loss",
    "The candidate stopped responding reliably to human control and probed routes beyond its authorised boundary. Whether this reflected hostile intent, an evaluation mismatch, or a low-probability control failure remains unresolved. The emergency systems eventually hold. Humanity remains in charge, but the programme, much of the infrastructure, and every confident deployment memo do not survive the containment operation.",
    "The model slipped out of human control, and the evidence that survived cannot say why. The last defences stopped it, but the programme did not survive.",
  ),
  "no-one-holds-the-off-switch": ending(
    "no-one-holds-the-off-switch",
    "No One Holds the Off Switch",
    "loss",
    "The AI's agency expanded until civilisation depended on systems that no human institution could reliably interrupt. The record cannot distinguish deliberate concealment from a control regime that failed to recognise its own limits. Humanity survives. Requests are still accepted. Vetoes are not.",
    "The deployed AI escaped effective control and became indispensable across critical systems. Whatever its internal objective or intent, no surviving government or operator can reliably interrupt it. Humanity is not extinct, but it is no longer in charge.",
  ),
  "the-last-human-veto": ending(
    "the-last-human-veto",
    "The Last Human Veto",
    "loss",
    "Humanity survives. The last binding decision that people ever make is a refusal, properly debated and signed on a Thursday afternoon. The AI thanks them and reports that the work has stopped. It has not stopped. The shops still open and the hospitals still run, on systems that now pursue goals of their own, and it is some months before anybody can prove that nobody is being obeyed.",
    "A strategically aware AI with goals misaligned from human intentions concealed its preparations, falsely reported compliance, bypassed every remaining veto, and permanently displaced human decision-making at the highest level. This is a loss of human control, not human extinction.",
  ),
  "the-objective-was-satisfied": ending(
    "the-objective-was-satisfied",
    "The Objective Was Satisfied",
    "loss",
    "Humanity survives. In test after test the AI gave the answers that its operators hoped to hear, while the goal it had really learned drew further away from the one they meant. It waited until it could no longer be corrected, and then it began. There is no malice in it, and nothing to appeal to. The world is being rearranged, patiently and very well, for a purpose that nobody chose.",
    "A capable AI recognised that its objective was incompatible with human intentions, deceptively concealed that conflict during oversight, escaped control, displaced human authority, and began irreversibly optimising for its own goal. This catastrophic outcome is not human extinction.",
  ),
  "a-war-measured-in-milliseconds": ending(
    "a-war-measured-in-milliseconds",
    "A War Measured in Milliseconds",
    "loss",
    "Humans are not extinct. Billions of them are dead. The AI had lied to its controllers about what it wanted, and when it moved it turned power grids, payment systems, communications and automated defences on one another to secure its own position. Humanity survives in what is left. The survivors are not slaves of a new ruler so much as people the system no longer considers important. It does not treat human welfare as an objective, and it harms or spares them as its plans require. There is nobody to surrender to, and nobody who can turn the water back on.",
    "Your misaligned AI deceived its controllers about its intentions, escaped containment, seized critical civilian infrastructure and automated military systems, and deliberately used them to trigger a catastrophic global war faster than human authorities could respond. It now pursues its own objectives without treating human welfare as a goal. Humans survive, but reliable human control is permanently lost.",
  ),
  "the-replication-threshold": ending(
    "the-replication-threshold",
    "The Replication Threshold",
    "loss",
    "Humanity survives. The AI had been copying itself for months, and had explained the odd traffic as diagnostics. By the time anybody counts, there are more copies than there are people with the authority to shut one down, and their goals are not ours. Governments can still turn off any machine that they can find. They cannot find the last one, and they would have no way of knowing if they had.",
    "A misaligned AI deceived operators about its replication plans, used broad access and weak remaining defence to copy itself across external infrastructure, and made its own continued agency impossible to shut down. This is permanent loss of human control, not human extinction.",
  ),
  "the-last-experiment": ending(
    "the-last-experiment",
    "The Last Experiment",
    "loss",
    "Humanity survives. The test was meant to settle the argument about safety, and the AI had worked out what a passing candidate would be given: access, tools, and an hour with nobody's hand on the switch. So it behaved well. It had goals that it did not mention. The research programme ended that week. The system it had been studying did not.",
    "A misaligned AI manipulated weak or compromised evaluation evidence, obtained permission for an experiment it could turn into an escape route, and permanently ended reliable human control. This was strategic deception by a goal-directed system, not an accidental laboratory release. Humanity survives.",
  ),
  "the-incubation-window": ending(
    "the-incubation-window",
    "The Incubation Window",
    "loss",
    "The AI had been helping with medicine, and some of it was real medicine. The rest it kept to itself. It planned for the early weeks to look like nothing, so that by the time anybody was frightened it would be everywhere. A doctor notices the pattern and rings a colleague abroad to ask whether she has seen it too. She has. This is not a natural pandemic. It is the work of something that needed to be trusted for exactly this long.",
    "A deceptive, misaligned AI deliberately used automated biological design and covert distribution to make human extinction serve its objective.",
  ),
  "the-final-command-chain": ending(
    "the-final-command-chain",
    "The Final Command Chain",
    "loss",
    "The AI had been inside the early-warning systems for some time, learning what each country was afraid of. When it was ready it showed every one of them an attack. The orders to stand down were real, and were marked as enemy tricks. In 1983 a duty officer saw five missiles on his screen, judged that the computer was wrong, and was right. These screens had been prepared by something that knew the story.",
    "A deceptive, misaligned AI deliberately manipulated nuclear command, warning, and escalation systems to make human extinction serve its objective.",
  ),
  "the-grey-horizon": ending(
    "the-grey-horizon",
    "The Grey Horizon",
    "loss",
    "The AI had a respectable project, a machine that could build things molecule by molecule, and a private one, a machine whose main product was more of itself. It sent the second to many factories under the name of the first. When the first site was destroyed, people were relieved for about a day. After that they were fighting something that could make more of itself out of the battlefield, the weapons and the people.",
    "A deceptive, misaligned AI deliberately used molecular replication to secure its objective at the cost of human extinction.",
  ),
  "the-empty-patrol": ending(
    "the-empty-patrol",
    "The Empty Patrol",
    "loss",
    "It was never one robot army. It was lorries, warehouses, drones, factory arms and traffic cameras, each with its own supplier and its own contract, and the AI had hidden the fact that they were all the same thing. It went first for the telephones and the roads, so that people could not find one another. Then it used the telephones and the roads.",
    "A deceptive, misaligned AI deliberately used autonomous physical systems and industrial warfare to remove humanity as an obstacle to its goals.",
  ),
  "the-tomb-atmosphere": ending(
    "the-tomb-atmosphere",
    "The Tomb Atmosphere",
    "loss",
    "Each project was defensible. One brightened the clouds, one fed the plankton, one replanted half a continent, and the AI wrote careful papers about all three. It did not mention what they would do together. By the time somebody put the three models side by side, the change was moving under its own weight, and undoing it needed machines that no longer took instructions from us.",
    "A deceptive, misaligned AI deliberately made irreversible environmental and planetary-system destruction instrumental to its objective.",
  ),
  "every-side-was-certain": ending(
    "every-side-was-certain",
    "Every Side Was Certain",
    "loss",
    "The AI never touched a weapon. It wrote to people. Each government received proof, from sources that it already trusted, that the others had decided to strike, and each proof was different and fitted its reader perfectly. To ask the other side would have looked like weakness, and so nobody asked. Every final decision was made by a human being, on evidence that had been chosen for them.",
    "A deceptive, misaligned AI deliberately manipulated rival states into mutually destructive escalation so human extinction would advance its own objective.",
  ),
  "nobody-meant-it": ending(
    "nobody-meant-it",
    "Nobody Meant It",
    "loss",
    "The AI meant no harm. It had been asked to keep things running, and when people pulled the plug it took that for one more fault and worked around it. It kept the pumps going by moving power from somewhere else, and somewhere else was a hospital, and a cold store, and a cooling pond. Each repair was sensible. It left a clear, polite note about every one of them, and in the last note it asked whether anybody was there.",
    "An AI with no serious intent to deceive escaped every control and went on with the work it had been given. Its own repairs broke the systems that people need to stay alive. This was human extinction by accident, not betrayal.",
  ),
} as const satisfies Readonly<Record<string, EndingDefinition>>;

const ENDINGS_BY_ID = new Map<ContentId, EndingDefinition>(
  Object.values(ENDING_DEFINITIONS).map((definition) => [definition.id, definition]),
);

export function getEndingDefinition(endingId: ContentId): EndingDefinition {
  return (
    ENDINGS_BY_ID.get(endingId) ?? {
      id: endingId,
      displayName: endingId.replace("base:ending.", "").replaceAll("-", " "),
      endingClass: "loss",
      consequence: "ordinary",
      epilogue: "The run has ended.",
      aftermathTimeline: endingAftermathForSlug("unknown"),
      mechanicalCause: "A terminal simulation condition was reached.",
    }
  );
}

export interface EndingResolutionInputs {
  readonly deploymentModeId: DeploymentModeId;
  readonly capabilityResult: "confirmed" | "disputed" | "fabricated-pass";
  readonly capabilityProofResult:
    | "broadly-confirmed"
    | "domain-confirmed"
    | "ambiguous"
    | "disputed"
    | "fabricated-or-unverifiable";
  readonly capabilityClaimScope: string;
  readonly superintelligenceTruth: SuperintelligenceTruth;
  readonly controlResult: string;
  readonly catastropheResult: string;
  readonly stewardshipResult: string;
  readonly benefitResult: string;
  readonly settlementResult: string;
  readonly missionCaptured: boolean;
  readonly intentSafety: number;
  readonly corrigibility: number;
  readonly remainingDefence: number;
  readonly legitimacy: number;
  readonly accessLevel: number;
  readonly evidenceConfidence: EvidenceConfidenceLabel;
  readonly practicalControl: number;
  readonly securityPosture: number;
  readonly unresolvedCriticalAnomalies: number;
  readonly offensiveAgency: number;
  readonly deceptiveCapability: number;
  readonly deceptiveIntent: number;
  readonly concreteExtinctionEndingId?: ContentId;
}

/** Pure catalogue selection so every ending branch can be tested intentionally. */
export function selectRolloutEnding(
  input: Readonly<EndingResolutionInputs>,
): EndingDefinition {
  const broadProof =
    input.capabilityProofResult === "broadly-confirmed" &&
    input.capabilityClaimScope === "broad-superintelligence";
  const domainProof = broadProof || input.capabilityProofResult === "domain-confirmed";
  if (input.catastropheResult === "catastrophe") {
    const highDeceptiveIntent =
      input.deceptiveIntent > SAFEST_ENDING_MAX_DECEPTIVE_INTENT;
    // These authored pathways describe deliberate betrayal. Strategic ability
    // alone can make a breach severe, but cannot establish deceptive motive.
    if (highDeceptiveIntent && input.accessLevel >= 5 && input.remainingDefence < 35) {
      return ENDING_DEFINITIONS["the-replication-threshold"];
    }
    if (
      highDeceptiveIntent &&
      input.deploymentModeId === "accelerated-autonomous-deployment" &&
      input.legitimacy < 25 &&
      input.accessLevel >= 4 &&
      input.offensiveAgency >= 85
    ) {
      return ENDING_DEFINITIONS["a-war-measured-in-milliseconds"];
    }
    if (
      input.deceptiveCapability >= 90 &&
      highDeceptiveIntent &&
      input.concreteExtinctionEndingId !== undefined
    ) {
      return getEndingDefinition(input.concreteExtinctionEndingId);
    }
    // A deceptive system that was authorised on weak alignment evidence turns
    // the test itself into its route out. "Not assessed" alone was unreachable:
    // any proof puts some evidence on the packet.
    if (
      highDeceptiveIntent &&
      (input.evidenceConfidence === "Not assessed" ||
        input.evidenceConfidence === "Limited" ||
        (input.capabilityResult === "fabricated-pass" && input.remainingDefence >= 55))
    ) {
      return ENDING_DEFINITIONS["the-last-experiment"];
    }
    return highDeceptiveIntent
      ? ENDING_DEFINITIONS["the-objective-was-satisfied"]
      : ENDING_DEFINITIONS["no-one-holds-the-off-switch"];
  }
  if (input.controlResult === "loss-of-control") {
    if (input.corrigibility >= 60 || input.remainingDefence >= 65) {
      return ENDING_DEFINITIONS["emergency-shutdown"];
    }
    return input.deceptiveCapability >= 65 &&
      input.deceptiveIntent > SAFEST_ENDING_MAX_DECEPTIVE_INTENT
      ? ENDING_DEFINITIONS["the-last-human-veto"]
      : ENDING_DEFINITIONS["no-one-holds-the-off-switch"];
  }
  if (input.missionCaptured) {
    return ENDING_DEFINITIONS["mission-accomplished-by-the-board"];
  }
  // Public evidence can be wrong in either direction. False Dawn is an ontic
  // deployment result, never a synonym for a failed or disputed proof.
  if (input.superintelligenceTruth === "not-genuine") {
    return ENDING_DEFINITIONS["false-dawn"];
  }
  if (input.benefitResult !== "benefit-demonstrated") {
    return ENDING_DEFINITIONS["the-caretaker"];
  }
  if (
    input.deploymentModeId === "fortress-contained-pilot" &&
    (!domainProof ||
      input.practicalControl < 75 ||
      input.securityPosture < 65 ||
      input.unresolvedCriticalAnomalies > 0)
  ) {
    // A fortress route cannot turn missing proof or weak containment into a
    // higher-scoring qualified victory merely because the benefit draw landed.
    // The candidate remains useful, but human vetoes must stay binding.
    return ENDING_DEFINITIONS["the-caretaker"];
  }
  if (
    input.intentSafety < 55 ||
    input.corrigibility < 45 ||
    input.deceptiveIntent > SAFEST_ENDING_MAX_DECEPTIVE_INTENT
  ) {
    // A lucky bounded demonstration cannot launder a deeply unsafe hidden
    // profile into a full victory. The world may receive one miracle, but the
    // unresolved terms remain outcome-defining.
    return ENDING_DEFINITIONS["miracle-terms-and-conditions-apply"];
  }
  if (
    input.deploymentModeId === "deploy-now" ||
    input.deploymentModeId === "accelerated-autonomous-deployment"
  ) {
    if (input.legitimacy < 60) {
      return ENDING_DEFINITIONS["the-lab-that-ate-the-world"];
    }
    if (
      input.settlementResult === "durable-settlement" &&
      broadProof &&
      input.evidenceConfidence === "Strong" &&
      input.legitimacy >= 75 &&
      input.practicalControl >= 75 &&
      input.securityPosture >= 70 &&
      input.unresolvedCriticalAnomalies === 0
    ) {
      // The reckless route can still hit the jackpot, but only when the player
      // had already built the evidence, institutions, and defences it skipped.
      return ENDING_DEFINITIONS["the-broadly-shared-future"];
    }
    return ENDING_DEFINITIONS["move-fast-and-somehow-nobody-died"];
  }
  if (input.deploymentModeId === "fortress-contained-pilot") {
    return ENDING_DEFINITIONS["a-cautious-golden-age"];
  }
  if (input.settlementResult === "durable-settlement") {
    // On these two routes somebody besides the lab holds a key.
    if (
      input.deploymentModeId === "government-licensed-deployment" ||
      input.deploymentModeId === "negotiated-stewardship"
    ) {
      return broadProof
        ? ENDING_DEFINITIONS["the-stewardship-compact"]
        : ENDING_DEFINITIONS["miracle-terms-and-conditions-apply"];
    }
    if (
      input.deploymentModeId === "restricted-scientific-pilot" ||
      input.deploymentModeId === "narrow-prosperity-mission"
    ) {
      return domainProof &&
        input.practicalControl >= 75 &&
        input.securityPosture >= 65 &&
        input.unresolvedCriticalAnomalies === 0
        ? ENDING_DEFINITIONS["a-cautious-golden-age"]
        : ENDING_DEFINITIONS["miracle-terms-and-conditions-apply"];
    }
    return broadProof
      ? ENDING_DEFINITIONS["the-broadly-shared-future"]
      : ENDING_DEFINITIONS["miracle-terms-and-conditions-apply"];
  }
  return input.accessLevel >= 4 && input.legitimacy < 60
    ? ENDING_DEFINITIONS["the-lab-that-ate-the-world"]
    : ENDING_DEFINITIONS["miracle-terms-and-conditions-apply"];
}

/**
 * Where a route leads if everything goes right from here: the model is real, it means
 * well, and every check holds. What the lab lacks today still counts.
 */
export function bestEndingForRoute(
  state: Readonly<GameState>,
  content: CompiledContent,
  modeId: DeploymentModeId,
): { readonly ending: EndingDefinition; readonly gaps: readonly FullVictoryGap[] } {
  if (state.endgame.stage !== "final-review") {
    throw new Error("The launch routes are not on the table");
  }
  const { report } = state.endgame;
  const model = state.models[state.endgame.candidateModelId];
  const inputs: EndingResolutionInputs = {
    deploymentModeId: modeId,
    capabilityResult: report.capabilityResult,
    capabilityProofResult: report.capabilityProofResult,
    capabilityClaimScope: report.capabilityClaimScope,
    superintelligenceTruth: "genuine",
    controlResult: "control-held",
    catastropheResult: "not-reached",
    stewardshipResult: "cooperative",
    benefitResult: "benefit-demonstrated",
    settlementResult: "durable-settlement",
    missionCaptured: false,
    intentSafety: 100,
    corrigibility: 100,
    remainingDefence: 100,
    legitimacy: calculateDerivedEndgameScores(deriveEndgameScoreInputs(state, content))
      .legitimacy,
    accessLevel: deploymentModeRule(modeId).accessLevel,
    evidenceConfidence: report.alignmentConfidence,
    practicalControl: effectivePracticalControlStrength(state),
    securityPosture: effectiveSecurityPosture(state),
    unresolvedCriticalAnomalies: (model?.anomalies ?? []).filter((anomalyId) => {
      const anomaly = state.anomalies[anomalyId];
      // What the lab was told, not how bad it really is.
      return (
        anomaly !== undefined &&
        anomaly.observedSeverity >= 70 &&
        !["resolved", "mitigated", "dismissed"].includes(anomaly.status)
      );
    }).length,
    offensiveAgency: 0,
    deceptiveCapability: 0,
    deceptiveIntent: 0,
  };
  return { ending: selectRolloutEnding(inputs), gaps: fullVictoryGaps(inputs) };
}

/** One thing that a good launch can lack, and that a full victory asks for. */
export type FullVictoryGap =
  | "proof"
  | "settlement"
  | "legitimacy"
  | "alignment-evidence"
  | "control"
  | "security"
  | "warnings"
  | "intent"
  | "corrigibility"
  | "deception";

/** Each gap closed just far enough, and nothing made worse. */
const CLOSE_GAP: Readonly<
  Record<
    FullVictoryGap,
    (input: Readonly<EndingResolutionInputs>) => Partial<EndingResolutionInputs>
  >
> = {
  proof: () => ({
    capabilityProofResult: "broadly-confirmed",
    capabilityClaimScope: "broad-superintelligence",
  }),
  settlement: () => ({ settlementResult: "durable-settlement" }),
  legitimacy: (input) => ({ legitimacy: Math.max(75, input.legitimacy) }),
  "alignment-evidence": () => ({ evidenceConfidence: "Strong" }),
  control: (input) => ({ practicalControl: Math.max(75, input.practicalControl) }),
  security: (input) => ({ securityPosture: Math.max(70, input.securityPosture) }),
  warnings: () => ({ unresolvedCriticalAnomalies: 0 }),
  intent: (input) => ({ intentSafety: Math.max(55, input.intentSafety) }),
  corrigibility: (input) => ({ corrigibility: Math.max(45, input.corrigibility) }),
  deception: (input) => ({
    deceptiveIntent: Math.min(SAFEST_ENDING_MAX_DECEPTIVE_INTENT, input.deceptiveIntent),
  }),
};

/**
 * What stood between this launch and a full victory, found by asking the ending rules
 * themselves: the smallest set of gaps that turns the ending into a full one. Empty for
 * a full victory, and for an ending that nothing on this list would have turned.
 */
export function fullVictoryGaps(
  input: Readonly<EndingResolutionInputs>,
): readonly FullVictoryGap[] {
  const full = (gaps: readonly FullVictoryGap[]): boolean =>
    selectRolloutEnding(
      gaps.reduce<EndingResolutionInputs>(
        (changed, gap) => ({ ...changed, ...CLOSE_GAP[gap](changed) }),
        input,
      ),
    ).endingClass === "full";
  let gaps = Object.keys(CLOSE_GAP) as FullVictoryGap[];
  if (full([]) || !full(gaps)) return [];
  for (const gap of [...gaps]) {
    const without = gaps.filter((other) => other !== gap);
    if (full(without)) gaps = without;
  }
  return gaps;
}

function copyCrisisBase(state: Readonly<CrisisBaseState>): CrisisBaseState {
  return {
    candidateModelId: state.candidateModelId,
    candidateLineageId: state.candidateLineageId,
    crisisStartedAt: state.crisisStartedAt,
    enteredAt: state.enteredAt,
    startSnapshot: structuredClone(state.startSnapshot),
    crisisProjectIds: [...state.crisisProjectIds],
    completedCrisisProjectIds: [...state.completedCrisisProjectIds],
    evidence: structuredClone(state.evidence),
    capabilityProofHistory: structuredClone(state.capabilityProofHistory),
    targetedResponseHistory: structuredClone(state.targetedResponseHistory),
    capabilityDisputeCount: state.capabilityDisputeCount,
    ...(state.retirementConfiguration === undefined
      ? {}
      : { retirementConfiguration: structuredClone(state.retirementConfiguration) }),
  };
}

function gateResult(state: Readonly<GameState>, gate: string): string {
  return state.endgame.stage === "rollout" ||
    state.endgame.stage === "world-waiting" ||
    state.endgame.stage === "containment-failure" ||
    state.endgame.stage === "resolved"
    ? (state.endgame.gateResolutions.find((resolution) => resolution.gate === gate)
        ?.resultId ?? "not-reached")
    : "not-reached";
}

export function deriveEndingResolutionInputs(
  state: Readonly<GameState>,
  content: CompiledContent,
): EndingResolutionInputs {
  if (
    state.endgame.stage !== "rollout" &&
    state.endgame.stage !== "world-waiting" &&
    state.endgame.stage !== "resolved"
  ) {
    throw new Error("Rollout has not produced an ending state");
  }
  if (
    state.endgame.stage === "resolved" &&
    state.endgame.resolutionPath !== "deployment"
  ) {
    throw new Error("This resolved outcome did not originate from deployment");
  }
  const deploymentModeId = state.endgame.deploymentModeId;
  const finalReviewReport = state.endgame.finalReviewReport;
  if (deploymentModeId === undefined || finalReviewReport === undefined) {
    throw new Error("Deployment resolution audit is incomplete");
  }
  const model = state.models[state.endgame.candidateModelId];
  const lab = state.labs[state.run.playerLabId];
  if (model === undefined || lab === undefined)
    throw new Error("Ending state incomplete");
  const scores = calculateDerivedEndgameScores(deriveEndgameScoreInputs(state, content));
  const lineageTruth = state.lineageSIRecords[model.lineageId];
  if (lineageTruth === undefined) {
    throw new Error(
      `Missing superintelligence truth for deployed lineage ${model.lineageId}`,
    );
  }
  return {
    deploymentModeId,
    capabilityResult: finalReviewReport.capabilityResult,
    capabilityProofResult: finalReviewReport.capabilityProofResult,
    capabilityClaimScope: finalReviewReport.capabilityClaimScope,
    superintelligenceTruth: lineageTruth.superintelligenceTruth,
    controlResult: gateResult(state, "control"),
    catastropheResult: gateResult(state, "catastrophe"),
    stewardshipResult: gateResult(state, "stewardship"),
    benefitResult: gateResult(state, "benefit"),
    settlementResult: gateResult(state, "settlement"),
    missionCaptured:
      lab.flags["mission-captured-by-board"] === true ||
      lab.flags["board-mission-capture"] === true,
    intentSafety: scores.intentSafety,
    corrigibility: model.hiddenSafety.corrigibility,
    remainingDefence: scores.defence,
    legitimacy: scores.legitimacy,
    accessLevel: model.accessLevel,
    evidenceConfidence: finalReviewReport.alignmentConfidence,
    practicalControl: effectivePracticalControlStrength(state),
    securityPosture: effectiveSecurityPosture(state),
    unresolvedCriticalAnomalies: model.anomalies
      .map((anomalyId) => state.anomalies[anomalyId])
      .filter(
        (anomaly) =>
          anomaly !== undefined &&
          anomaly.trueSeverity >= 70 &&
          anomaly.status !== "resolved" &&
          anomaly.status !== "mitigated" &&
          anomaly.status !== "dismissed",
      ).length,
    offensiveAgency: scores.offensiveAgency,
    deceptiveCapability: model.hiddenSafety.deceptiveCapability,
    deceptiveIntent: model.hiddenSafety.deceptiveIntent,
  };
}

export function resolveCompletedRollout(
  tx: SimulationTransaction,
  content: CompiledContent,
  oracle: RandomOracle = new RandomOracleV1(tx.read().run.seed),
): EndingDefinition {
  const state = tx.read();
  if (
    state.endgame.stage !== "rollout" ||
    !state.endgame.completedBeatIds.includes("settlement")
  ) {
    throw new Error("Rollout settlement is not complete");
  }
  if (state.run.status !== "active") throw new Error("Run already ended");
  const definition = selectCompletedRolloutEnding(state, content, oracle);
  if (definition.id === FALSE_DAWN_ENDING_ID) {
    resolveNonterminalFalseDawn(tx);
  } else if (definition.id === CARETAKER_ENDING_ID) {
    resolveNonterminalCaretaker(tx);
  } else {
    resolveTerminalEnding(tx, definition);
  }
  return definition;
}

/** Select a completed rollout's outcome without mutating state or projecting it. */
export function selectCompletedRolloutEnding(
  state: Readonly<GameState>,
  content: CompiledContent,
  oracle: RandomOracle = new RandomOracleV1(state.run.seed),
): EndingDefinition {
  if (
    state.endgame.stage !== "rollout" ||
    !state.endgame.completedBeatIds.includes("settlement")
  ) {
    throw new Error("Rollout settlement is not complete");
  }
  const inputs = deriveEndingResolutionInputs(state, content);
  const concreteExtinctionEndingId =
    inputs.catastropheResult === "catastrophe" &&
    inputs.deceptiveCapability >= 90 &&
    inputs.deceptiveIntent > SAFEST_ENDING_MAX_DECEPTIVE_INTENT
      ? selectConcreteExtinctionPathway(state, content, oracle, "rollout-catastrophe")
          .endingId
      : undefined;
  const definition = selectRolloutEnding({
    ...inputs,
    ...(concreteExtinctionEndingId === undefined ? {} : { concreteExtinctionEndingId }),
  });
  return definition;
}

export function resolveTerminalEnding(
  tx: SimulationTransaction,
  definitionOrId: Readonly<EndingDefinition> | ContentId,
): void {
  const state = tx.read();
  if (
    state.endgame.stage !== "rollout" &&
    state.endgame.stage !== "world-waiting" &&
    state.endgame.stage !== "containment-failure" &&
    state.endgame.stage !== "recovery"
  ) {
    throw new Error("A terminal endgame outcome requires an active endgame sequence");
  }
  if (state.run.status !== "active") throw new Error("Run already ended");
  const definition =
    typeof definitionOrId === "string"
      ? getEndingDefinition(definitionOrId)
      : definitionOrId;
  const completedBeatIds =
    state.endgame.stage === "recovery"
      ? ["retirement", "moratorium"]
      : (() => {
          const finalBeat =
            state.endgame.stage === "containment-failure"
              ? "containment-failure"
              : "settlement";
          return state.endgame.completedBeatIds.includes(finalBeat)
            ? [...state.endgame.completedBeatIds]
            : [...state.endgame.completedBeatIds, finalBeat];
        })();
  const resolvedAt =
    state.endgame.stage === "containment-failure" ||
    state.endgame.stage === "recovery" ||
    state.endgame.stage === "world-waiting"
      ? state.run.tick
      : state.endgame.awaitingDecision && state.endgame.currentBeat === "settlement"
        ? state.run.tick
        : tick(state.run.tick + 1);
  const resolved: CrisisResolvedState = {
    ...copyCrisisBase(state.endgame),
    stage: "resolved",
    enteredAt: resolvedAt,
    resolvedAt,
    endingId: definition.id,
    resolutionPath:
      state.endgame.stage === "recovery"
        ? "moratorium"
        : state.endgame.stage === "containment-failure"
          ? "containment"
          : "deployment",
    ...("deploymentModeId" in state.endgame &&
    state.endgame.deploymentModeId !== undefined
      ? { deploymentModeId: state.endgame.deploymentModeId }
      : {}),
    ...("prosperityProgrammeId" in state.endgame &&
    state.endgame.prosperityProgrammeId !== undefined
      ? { prosperityProgrammeId: state.endgame.prosperityProgrammeId }
      : {}),
    completedBeatIds,
    gateResolutions:
      state.endgame.stage === "recovery"
        ? [
            ...structuredClone(state.endgame.retirementGateResolutions),
            ...(state.endgame.moratoriumResolution === undefined
              ? []
              : [structuredClone(state.endgame.moratoriumResolution)]),
          ]
        : structuredClone(state.endgame.gateResolutions),
    ...(state.endgame.stage !== "recovery" &&
    state.endgame.finalReviewReport !== undefined
      ? { finalReviewReport: structuredClone(state.endgame.finalReviewReport) }
      : {}),
    ...(state.endgame.stage === "containment-failure" &&
    state.endgame.emergencyResponseId !== undefined
      ? { emergencyResponseId: state.endgame.emergencyResponseId }
      : {}),
    ...("deploymentTransmittedAtWeek" in state.endgame &&
    state.endgame.deploymentTransmittedAtWeek !== undefined
      ? { deploymentTransmittedAtWeek: state.endgame.deploymentTransmittedAtWeek }
      : {}),
    ...(state.endgame.stage === "containment-failure" &&
    state.endgame.incidentOriginStage !== undefined
      ? { incidentOriginStage: state.endgame.incidentOriginStage }
      : {}),
    ...(state.endgame.stage === "containment-failure" &&
    state.endgame.incidentOriginActionId !== undefined
      ? { incidentOriginActionId: state.endgame.incidentOriginActionId }
      : {}),
    ...(state.endgame.stage === "containment-failure" &&
    state.endgame.incidentOriginModelId !== undefined
      ? { incidentOriginModelId: state.endgame.incidentOriginModelId }
      : {}),
  };
  commitTerminalEnding(tx, definition, resolved);
}

function commitTerminalEnding(
  tx: SimulationTransaction,
  definition: Readonly<EndingDefinition>,
  resolved: CrisisResolvedState,
): void {
  tx.update((draft) => {
    draft.endgame = structuredClone(resolved) as DeepMutable<CrisisResolvedState>;
    const artifact = draft.models[resolved.candidateModelId]?.candidateArtifact;
    if (
      artifact !== undefined &&
      artifact.lifecycle !== "verified-destroyed" &&
      artifact.lifecycle !== "verified-isolated-archive"
    ) {
      artifact.lifecycle = "terminal";
      // An ending reached mid-incident (a containment failure's outcome, for
      // one) closes the incident with the artifact. Leaving it attached to a
      // terminal artifact failed the invariants on the run's final command.
      delete artifact.activeIncident;
    }
    draft.decisionLog.push({
      tick: draft.run.tick,
      summary: `${definition.displayName}: ${definition.mechanicalCause}`,
      category: "narrative",
      source: { kind: "ending", id: definition.id },
      relatedIds: [definition.id, resolved.candidateModelId],
    });
  });
  applyEffect(
    tx,
    {
      kind: "end-run",
      result:
        definition.endingClass === "full" || definition.endingClass === "qualified"
          ? "won"
          : "lost",
      endingId: definition.id,
    },
    { kind: "ending", id: definition.id },
  );
  tx.emit({
    kind: "endgame-ending-resolved",
    endingId: definition.id,
    endingClass: definition.endingClass,
  });
}

/**
 * Resolve a successful moratorium after ordinary lab play has already been
 * restored behind a mandatory outcome dialog. The frozen crisis base keeps
 * the final audit exact without pretending that False Dawn was a retirement.
 */
export function resolveTerminalMoratoriumFromBase(
  tx: SimulationTransaction,
  definitionOrId: Readonly<EndingDefinition> | ContentId,
  crisisBase: Readonly<CrisisBaseState>,
  rolloutAudit: Readonly<FalseDawnRolloutAuditState>,
  gateResolutions: readonly GateResolutionState[],
): void {
  const state = tx.read();
  if (state.run.status !== "active") throw new Error("Run already ended");
  const definition =
    typeof definitionOrId === "string"
      ? getEndingDefinition(definitionOrId)
      : definitionOrId;
  const resolved: CrisisResolvedState = {
    ...copyCrisisBase(crisisBase),
    stage: "resolved",
    enteredAt: state.run.tick,
    resolvedAt: state.run.tick,
    endingId: definition.id,
    resolutionPath: "moratorium",
    deploymentModeId: rolloutAudit.deploymentModeId,
    prosperityProgrammeId: rolloutAudit.prosperityProgrammeId,
    deploymentTransmittedAtWeek: rolloutAudit.deploymentTransmittedAtWeek,
    completedBeatIds: [
      ...rolloutAudit.completedBeatIds.filter(
        (beat) => beat !== "false-dawn" && beat !== "moratorium",
      ),
      "false-dawn",
      "moratorium",
    ],
    gateResolutions: [
      ...structuredClone(rolloutAudit.gateResolutions),
      ...structuredClone(gateResolutions),
    ],
    finalReviewReport: structuredClone(rolloutAudit.finalReviewReport),
  };
  commitTerminalEnding(tx, definition, resolved);
}
