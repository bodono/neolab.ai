import type {
  CompiledContent,
  ResearcherAbilityDefinition,
  ResearcherAssignmentKind,
  ResearcherDefinition,
  ResearcherModifierDefinition,
} from "@neolab/content-schema";

import { researchProgrammeLabel } from "../presentation/modifier-copy.ts";
import type { LabId, ResearcherId } from "../model/ids.ts";
import type { AuraMarketPressureQuote } from "../aura/aura.ts";
import type {
  GameState,
  ResearcherAssignmentRole,
  ResearcherState,
} from "../model/state.ts";
import {
  calculateDeparturePressure,
  forecastPoachingDeparture,
  quoteDismissal,
  quoteRetentionOffer,
  RESEARCHER_CONTRACT_REVIEW_WEEKS,
  RETENTION_PACKAGES,
  transferFraction,
  type RetentionPackage,
} from "../researchers/people.ts";
import {
  quoteResearcherBenefits,
  researcherSkillForProgramme,
  type ResearcherBenefitRow,
} from "../researchers/researchers.ts";
import {
  quoteRecruitment,
  staffPayrollMarketMultiplier,
  researcherSalaryMarketMultiplier,
} from "../researchers/talent-market.ts";
import { projectStarLoss, type StarLossView } from "./star-loss-view.ts";
import {
  buildResearcherPaperLinkIndex,
  type RealPaperCitation,
  type ResearcherPaperLinkIndex,
} from "./researcher-paper-links.ts";

export type PeopleConditionBand = "good" | "steady" | "warning" | "critical";

export interface PeopleAbilityEffectView {
  readonly targetLabel: string;
  readonly operation: "add" | "multiply" | "min" | "max";
  readonly value: number;
  readonly displayLabel: string;
  readonly explanation: string;
  readonly stackingGroup?: string;
}

export interface PeopleAbilityView {
  readonly abilityId: string;
  readonly label: string;
  readonly notes?: string;
  readonly eligibleAssignmentKinds: readonly ResearcherAssignmentKind[];
  readonly effects: readonly PeopleAbilityEffectView[];
  readonly modes: readonly {
    readonly label: string;
    readonly effects: readonly PeopleAbilityEffectView[];
  }[];
  readonly rampWeeks: number;
}

/** One row of the unified benefit breakdown, shared by dossier and roster. */
export interface PeopleBenefitRowView {
  readonly key: string;
  readonly kind: "signature" | "passive" | "generic";
  readonly abilityLabel: string;
  readonly targetLabel: string;
  /** What the lab gets right now, e.g. "x1.03" or "+9%". */
  readonly currentLabel: string;
  /** What it is worth at full ramp, housed and eligible. */
  readonly fullLabel: string;
  readonly atFullStrength: boolean;
  readonly active: boolean;
  readonly inactiveReason?: string;
  readonly explanation: string;
  readonly stackingGroup?: string;
}

export interface PeopleResearchSkillView {
  readonly programmeId: string;
  readonly skillKey: string;
  readonly label: string;
  readonly kind: "capability" | "safety";
  readonly level: number;
  readonly maximumLevel: 5;
  readonly leadOutputBonusPercent: number;
}

export interface PeopleProfileView {
  readonly researcherId: string;
  readonly definitionId: string;
  readonly displayName: string;
  readonly inspirationName: string;
  readonly inspirationSummary: string;
  readonly initials: string;
  readonly epithet: string;
  readonly role: string;
  readonly rosterSummary: string;
  readonly biography: string;
  readonly sourceUrls: readonly string[];
  /** Real-world papers credited to the researcher who inspired this character. */
  readonly realWorldPapers: readonly RealPaperCitation[];
  readonly portraitAssetId: string;
  readonly portraitBrief?: string;
  readonly portraitAltText: string;
  readonly contractBand: "focused" | "competitive" | "major" | "lab-defining";
  readonly researchSkills: readonly PeopleResearchSkillView[];
  readonly benefits: readonly PeopleBenefitRowView[];
  readonly signature: PeopleAbilityView;
  readonly passive: PeopleAbilityView;
}

export interface PeopleAssignmentOptionView {
  readonly optionId: string;
  readonly kind: ResearcherAssignmentKind;
  readonly targetId?: string;
  readonly role: ResearcherAssignmentRole;
  readonly label: string;
  readonly shortLabel: string;
}

export interface RosterResearcherView extends PeopleProfileView {
  readonly status: "employed" | "sabbatical";
  readonly housing: "housed" | "unhoused";
  readonly assignment?: {
    readonly optionId: string;
    readonly kind: ResearcherAssignmentKind;
    readonly targetId?: string;
    readonly role: ResearcherAssignmentRole;
    readonly label: string;
    readonly assignedAtTick: number;
  };
  readonly morale: { readonly band: PeopleConditionBand; readonly label: string };
  readonly loyalty: { readonly band: PeopleConditionBand; readonly label: string };
  readonly burnout: { readonly band: PeopleConditionBand; readonly label: string };
  /**
   * The engine's actual departure pressure, banded like the mood trio, with
   * the concrete causes feeding it. The number existed and drove departure
   * checks; the player only ever saw its inputs, never the total.
   */
  readonly departure: {
    readonly band: PeopleConditionBand;
    readonly label: string;
    readonly topFactors: readonly string[];
  };
  /**
   * Share of the lab's lead, in the programmes behind this researcher's secret
   * papers, that a rival gains on ANY departure -- voluntary, poached, or
   * dismissed. Higher security posture and loyalty shrink it (20-60%).
   */
  readonly knowledgeTransferPercent: number;
  readonly contract?: {
    readonly salaryMillionsPerCycle: number;
    readonly signingCashMillions: number;
    readonly auraCost: number;
    readonly agreedAtTick: number;
    readonly annualGrowthPercent: number;
    readonly nextReviewAtTick: number;
    readonly nextReviewInWeeks: number;
  };
  readonly ultimatum?: {
    readonly reason: "quarterly" | "promise-breach" | "provocation";
    readonly expiresInWeeks: number;
  };
  readonly rivalApproach?: {
    readonly stage: "rumour" | "counteroffer";
    readonly rivalLabName: string;
    readonly resolvesInWeeks: number;
    readonly retentionResponseKind: "none" | RetentionPackage;
    readonly retentionResponseLabel: string;
    /** Chance that they leave, with the reply on record or with none. */
    readonly leavePercent: number;
    readonly ifTheyLeave: StarLossView;
    readonly offers: readonly {
      readonly package: RetentionPackage;
      readonly cashMillions: number;
      readonly aura: number;
      readonly colleagueMorale: number;
      readonly leavePercent: number;
    }[];
  };
  readonly warnings: readonly string[];
  /** Working arrangements the lab agreed to when it settled an ultimatum. */
  readonly promises: readonly {
    readonly id: string;
    readonly label: string;
    readonly status: "pending" | "kept" | "broken" | "waived";
    readonly dueAtTick: number;
  }[];
  readonly dismissal: {
    readonly severanceCashMillions: number;
    readonly auraLoss: number;
    readonly ifTheyLeave: StarLossView;
    readonly blockers: readonly string[];
  };
}

export interface TalentCandidateView extends PeopleProfileView {
  readonly listedTerms: {
    readonly salaryMillionsPerCycle: number;
    readonly signingCashMillions: number;
    readonly auraCost: number;
    readonly auraCostBreakdown: AuraMarketPressureQuote;
    readonly foundingHireGuarantee?: {
      readonly cashReliefMillions: number;
      readonly auraRelief: number;
    };
    readonly blockers: readonly string[];
  };
}

export interface PeopleView {
  readonly organisation: {
    /**
     * The live staff-payroll market: yearly inflation times the AGI-proximity
     * boom (pay doubles every 30 points of world frontier capability), applied
     * to engineers, the general researcher pool and the executive suite every
     * cycle with no contract lag.
     */
    readonly staffPayMultiplier: number;
  };
  readonly slots: {
    readonly occupied: number;
    readonly unlocked: number;
    readonly hardMaximum: number;
    readonly vacant: number;
    readonly unhoused: number;
    /**
     * Star-slot facilities not yet built, lowest tier first: the truthful
     * unlock path for every locked slot the panel shows.
     */
    readonly nextSlotFacilities: readonly string[];
  };
  readonly roster: readonly RosterResearcherView[];
  readonly assignmentOptions: readonly PeopleAssignmentOptionView[];
  readonly market: {
    readonly refreshIndex: number;
    readonly nextRefreshAtTick: number;
    readonly refreshInWeeks: number;
    readonly candidates: readonly TalentCandidateView[];
  };
}

function requireLab(state: Readonly<GameState>, labId: LabId) {
  const lab = state.labs[labId];
  if (lab === undefined) throw new Error(`Unknown viewing lab ${labId}`);
  return lab;
}

function rivalLabDisplayName(
  state: Readonly<GameState>,
  content: CompiledContent,
  rivalLabId: string,
): string {
  const rival = state.labs[rivalLabId as LabId];
  return rival === undefined
    ? "a rival lab"
    : (content.labs[rival.definitionId]?.displayName ?? "a rival lab");
}

function initials(displayName: string): string {
  return displayName
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

function title(value: string): string {
  return value
    .replace(/^.*\./, "")
    .replaceAll("-", " ")
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function humanize(value: string): string {
  return value
    .replaceAll(".", " ")
    .replaceAll("-", " ")
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

const TARGET_PREFIXES: Readonly<Record<string, string>> = {
  assignedProgramme: "Assigned programme",
  pairedProgramme: "Paired programme",
  assignedProject: "Assigned project",
  auditedModel: "Audited model",
  completedDeepAudit: "Completed deep audit",
  modelAssistedResearch: "Model-assisted research",
  nextDifferentRoboticsProject: "Next different robotics project",
  prosperityProject: "Prosperity project",
  generalResearchers: "General researchers",
  safetyEvaluation: "Safety evaluation",
  talentMarket: "Talent market",
  trainingRun: "Training run",
};

function taggedTargetLabel(target: string): string | undefined {
  const match =
    /^(action|facility|incident|paper|project|recruitment|trainingRun)\.tag\.([^.]+)\.(.+)$/.exec(
      target,
    );
  if (match === null) return undefined;
  const [, kind, tag, metric] = match;
  if (kind === undefined || tag === undefined || metric === undefined) return undefined;
  const kindLabel = kind === "trainingRun" ? "training run" : kind;
  return `${humanize(tag)} ${kindLabel} ${humanize(metric).toLowerCase()}`;
}

function effectTargetLabel(target: string): string {
  const tagged = taggedTargetLabel(target);
  if (tagged !== undefined) return tagged;
  if (target === "lab.research.capability.output")
    return "All capability research output";
  if (target === "lab.research.safety.output") return "All safety research output";
  if (target === "lab.compute.workloadThroughput") return "Effective GPU throughput";
  if (target === "lab.evidence.displayedQuality") return "Evaluation evidence quality";
  if (target === "lab.incident.hazard") return "Incident risk";
  // Every target a researcher can carry needs a name a player recognises.
  // Without a case here the label falls through to a humanised dump of the
  // target path -- "Lab · Compute · Owned Power Cost" -- which reads as a
  // debugging artefact and tells a player nothing about what they are buying.
  if (target === "lab.compute.ownedPowerCost") return "Owned-GPU power cost";
  if (target === "lab.evaluation.cashCost") return "Evaluation cash cost";
  if (target === "lab.research.all.output") return "All research output";
  if (target === "lab.research.diffusionRate")
    return "Knowledge diffusion per colleague skill point";
  if (target === "serving.computePerRequest") return "Compute per served request";
  if (target === "lab.politics.governmentTrustFloor") return "Government trust floor";
  if (target === "lab.organisation.safetyCultureFloor") return "Safety culture floor";
  if (target === "aura.firstPublicLaunchGain")
    return "Aura from each model's initial public launch";
  if (target === "aura.openPaperModelOrDatasetGain") return "Aura from open releases";
  if (target === "lab.aura.standingIncome") return "Aura per cycle (4 weeks)";
  if (target === "aura.worldFirstCapabilityPaperGain")
    return "Aura from world-first papers";
  // These are run-wide, not scoped to an individual training run.
  if (target === "lab.training.technicalFailureHazard")
    return "Training technical-failure risk";
  if (target === "lab.training.frontier.cashCost") return "Frontier training cash cost";
  if (target === "lab.product.durationWeeks")
    return "Productisation duration for every model (weeks)";
  if (target === "lab.product.firstProject.durationWeeks")
    return "First productisation duration (weeks)";
  if (target === "world.rival.progress") return "Rival research and launch speed";
  if (target === "researcher.moraleTarget") return "Lab-wide researcher morale";
  if (target === "researcher.loyalty") return "Lab-wide researcher loyalty";
  // Runtime programme targets, e.g.
  // lab.research.program.base:safety.alignment-control.output. The authored
  // form has a friendly label already; the resolved form reaches the benefit
  // breakdown and would otherwise render as "Lab · Research · Program · ...".
  const programme =
    /^lab\.research\.program\.base:(domain|safety)\.([a-z0-9-]+)\.(output|weeklyVarianceWidth)$/.exec(
      target,
    );
  if (programme !== null) {
    const [, kind, id, metric] = programme;
    if (kind !== undefined && id !== undefined && metric !== undefined) {
      const scope = kind === "domain" ? "research output" : "safety research output";
      return metric === "output"
        ? `${researchProgrammeLabel(id)} ${scope}`
        : `${researchProgrammeLabel(id)} weekly variance`;
    }
  }
  const domain = /^(domain|safety)\.([^.]+)\.(.+)$/.exec(target);
  if (domain !== null) {
    const [, kind, id, metric] = domain;
    if (kind !== undefined && id !== undefined && metric !== undefined) {
      return `${researchProgrammeLabel(id)} ${humanize(metric).toLowerCase()}`;
    }
  }
  const [prefix, ...rest] = target.split(".");
  const prefixLabel = prefix === undefined ? undefined : TARGET_PREFIXES[prefix];
  if (prefixLabel !== undefined && rest.length > 0) {
    return `${prefixLabel} ${rest.map(humanize).join(" · ").toLowerCase()}`;
  }
  return target.split(".").map(humanize).join(" · ");
}

function effectView(effect: ResearcherModifierDefinition): PeopleAbilityEffectView {
  const target = effectTargetLabel(effect.target);
  const valueLabel =
    effect.operation === "multiply"
      ? `${effect.value >= 1 ? "+" : "−"}${String(Math.round(Math.abs(effect.value - 1) * 100))}%`
      : `${effect.value >= 0 ? "+" : ""}${String(effect.value)}`;
  const stackingGroup =
    effect.stackingGroup === undefined ? undefined : humanize(effect.stackingGroup);
  const targetInSentence = `${target[0]?.toLowerCase() ?? ""}${target.slice(1)}`;
  const explanation = (() => {
    if (effect.operation === "multiply") {
      return `Multiplies ${targetInSentence} by ${effect.value.toFixed(2)}. Effects on distinct scoped targets remain separate; effects on the same target combine multiplicatively in full.`;
    }
    if (effect.operation === "add") {
      return `Adds ${String(effect.value)} to ${targetInSentence}. Additive effects on the same target are totalled in full.`;
    }
    if (effect.operation === "min") {
      return `Caps ${targetInSentence} at ${String(effect.value)} when this ability applies.`;
    }
    return `Raises the floor for ${targetInSentence} to ${String(effect.value)} when this ability applies.`;
  })();
  return {
    targetLabel: target,
    operation: effect.operation,
    value: effect.value,
    displayLabel: `${target} ${valueLabel}`,
    explanation,
    ...(stackingGroup === undefined ? {} : { stackingGroup }),
  };
}

function benefitValueLabel(
  operation: ResearcherBenefitRow["operation"],
  value: number,
  kind: ResearcherBenefitRow["kind"],
): string {
  if (operation === "multiply")
    return `x${value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (kind === "generic") return `+${value.toFixed(1).replace(/\.0$/, "")}%`;
  return `${value >= 0 ? "+" : ""}${String(Number(value.toFixed(3)))}`;
}

function benefitRowView(row: ResearcherBenefitRow): PeopleBenefitRowView {
  const targetLabel = effectTargetLabel(row.target);
  const currentLabel = benefitValueLabel(row.operation, row.currentValue, row.kind);
  const fullLabel = benefitValueLabel(row.operation, row.fullValue, row.kind);
  const explanation =
    row.kind === "generic"
      ? row.active
        ? `Standard for every programme lead: each matching skill point adds 3% research output. This appointment contributes ${currentLabel}.`
        : `Standard for every programme lead: each matching skill point adds 3% research output. ${row.inactiveReason ?? "No programme is currently led."}`
      : !row.active
        ? `Not applying: ${row.inactiveReason ?? "condition not met"}. At full strength this would be ${fullLabel} on ${targetLabel.toLowerCase()}.`
        : row.atFullStrength
          ? `Applying at full strength, ${fullLabel} on ${targetLabel.toLowerCase()}.`
          : `Applying at ${currentLabel} of an eventual ${fullLabel} on ${targetLabel.toLowerCase()}, while the ability ramps or the researcher is unhoused.`;
  return {
    key: row.key,
    kind: row.kind,
    abilityLabel: row.abilityLabel,
    targetLabel,
    currentLabel,
    fullLabel,
    atFullStrength: row.atFullStrength,
    active: row.active,
    ...(row.inactiveReason === undefined ? {} : { inactiveReason: row.inactiveReason }),
    explanation,
    ...(row.stackingGroup === undefined ? {} : { stackingGroup: row.stackingGroup }),
  };
}

export function projectPeopleAbilityView(
  ability: ResearcherAbilityDefinition,
): PeopleAbilityView {
  return {
    abilityId: ability.id,
    label: ability.label,
    ...(ability.notes === undefined ? {} : { notes: ability.notes }),
    eligibleAssignmentKinds: ability.eligibleAssignments,
    effects: ability.effects.map(effectView),
    modes: ability.modes.map((mode) => ({
      label:
        mode.domain === undefined
          ? mode.assignment === undefined
            ? "Contextual mode"
            : `${title(mode.assignment.kind)}${mode.assignment.id === undefined ? "" : ` · ${title(mode.assignment.id)}`}`
          : researchProgrammeLabel(mode.domain.replace(/^.*\./, "")),
      effects: mode.effects.map(effectView),
    })),
    rampWeeks: ability.rampWeeks,
  };
}

function profile(
  state: Readonly<GameState>,
  content: CompiledContent,
  definition: ResearcherDefinition,
  researcherId: ResearcherId,
  paperLinks: ResearcherPaperLinkIndex,
): PeopleProfileView {
  const researchSkills = [
    ...Object.values(content.research.capabilityDomains),
    ...Object.values(content.research.safetyPrograms),
  ].flatMap((programme): readonly PeopleResearchSkillView[] => {
    const skillKey = researcherSkillForProgramme(programme.id);
    if (skillKey === undefined) return [];
    const level = definition.skills[skillKey] ?? 0;
    return [
      {
        programmeId: programme.id,
        skillKey,
        label: programme.shortName,
        kind: programme.kind,
        level,
        maximumLevel: 5,
        leadOutputBonusPercent: level * 3,
      },
    ];
  });
  return {
    researcherId,
    definitionId: definition.id,
    displayName: definition.displayName,
    inspirationName: definition.inspirationName,
    inspirationSummary: definition.inspirationSummary,
    initials: initials(definition.displayName),
    epithet: definition.epithet,
    role: definition.role,
    rosterSummary: definition.rosterCardSummary,
    biography: definition.biography,
    sourceUrls: definition.sources,
    realWorldPapers: paperLinks.papersByResearcherDefinitionId[definition.id] ?? [],
    portraitAssetId: definition.portrait.assetId,
    portraitBrief: definition.portrait.brief,
    portraitAltText: definition.portrait.altText,
    contractBand: definition.contract.band,
    researchSkills,
    benefits: quoteResearcherBenefits(state, content, researcherId).map(benefitRowView),
    signature: projectPeopleAbilityView(definition.signature),
    passive: projectPeopleAbilityView(definition.passive),
  };
}

function optionId(
  kind: ResearcherAssignmentKind,
  targetId: string | undefined,
  role: ResearcherAssignmentRole,
): string {
  return `${kind}|${targetId ?? "institution"}|${role}`;
}

function assignmentOptions(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): readonly PeopleAssignmentOptionView[] {
  const lab = requireLab(state, labId);
  const options: PeopleAssignmentOptionView[] = [];
  const add = (
    kind: ResearcherAssignmentKind,
    label: string,
    targetId: string | undefined,
    role: ResearcherAssignmentRole,
  ): void => {
    options.push({
      optionId: optionId(kind, targetId, role),
      kind,
      ...(targetId === undefined ? {} : { targetId }),
      role,
      label: `Lead · ${label}`,
      shortLabel: `${label} · lead`,
    });
  };
  for (const programId of Object.keys(lab.research.domains).sort()) {
    const label =
      content.research.capabilityDomains[programId]?.shortName ??
      humanize(programId.split(":").at(-1) ?? "Capability programme");
    add("capability-program", label, programId, "lead");
  }
  for (const programId of Object.keys(lab.research.safetyPrograms).sort()) {
    const label =
      content.research.safetyPrograms[programId]?.shortName ??
      humanize(programId.split(":").at(-1) ?? "Safety programme");
    add("safety-program", label, programId, "lead");
  }
  // Leading a research area is the only assignment. Project postings and the
  // three institutional councils were removed: signature abilities are always
  // on now, so those slots existed only to gate bonuses the researcher already
  // provides, and they made the governing skill invisible at the point of
  // choice. The unused skills (management, politics, training, product) stay
  // in the data, connected to nothing, until they earn a real mechanic.
  return options;
}

function condition(
  value: number,
  thresholds: readonly [number, number, number],
  labels: readonly [string, string, string, string],
  reverse = false,
): { readonly band: PeopleConditionBand; readonly label: string } {
  const score = reverse ? 100 - value : value;
  if (score >= thresholds[2]) return { band: "good", label: labels[3] };
  if (score >= thresholds[1]) return { band: "steady", label: labels[2] };
  if (score >= thresholds[0]) return { band: "warning", label: labels[1] };
  return { band: "critical", label: labels[0] };
}

function currentAssignmentLabel(
  researcher: Readonly<ResearcherState>,
  options: readonly PeopleAssignmentOptionView[],
): string | undefined {
  const assignment = researcher.assignment;
  if (assignment === undefined) return undefined;
  return options.find(
    (option) =>
      option.kind === assignment.kind &&
      option.targetId === assignment.targetId &&
      option.role === assignment.role,
  )?.label;
}

function researcherWarnings(
  researcher: Readonly<ResearcherState>,
  morale: PeopleConditionBand,
  burnout: PeopleConditionBand,
): readonly string[] {
  const warnings: string[] = [];
  if (researcher.housing === "unhoused")
    warnings.push("Unhoused · reduced effectiveness");
  if (morale === "warning" || morale === "critical") warnings.push("Morale is fragile");
  if (burnout === "warning" || burnout === "critical") warnings.push("Burnout risk");
  if (researcher.ultimatum?.status === "pending") warnings.push("Ultimatum pending");
  if (researcher.poaching !== undefined && researcher.poaching.stage !== "resolved") {
    warnings.push("Rival contact reported");
  }
  return warnings;
}

function candidateView(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
  researcherId: ResearcherId,
  paperLinks: ResearcherPaperLinkIndex,
): TalentCandidateView {
  const researcher = state.researchers[researcherId];
  const definition =
    researcher === undefined
      ? undefined
      : content.researchers.definitions[researcher.definitionId];
  if (researcher === undefined || definition === undefined) {
    throw new Error(`Missing talent candidate ${researcherId}`);
  }
  const quote = quoteRecruitment(state, content, labId, researcherId);
  return {
    ...profile(state, content, definition, researcherId, paperLinks),
    listedTerms: {
      salaryMillionsPerCycle: quote.salaryPerCycle,
      signingCashMillions: quote.signingCash,
      auraCost: quote.auraCost,
      auraCostBreakdown: quote.auraCostBreakdown,
      ...(quote.foundingHireGuarantee === undefined
        ? {}
        : { foundingHireGuarantee: quote.foundingHireGuarantee }),
      blockers: quote.blockers,
    },
  };
}

type RivalApproachView = NonNullable<RosterResearcherView["rivalApproach"]>;

function retentionResponse(
  strength: number,
): Pick<RivalApproachView, "retentionResponseKind" | "retentionResponseLabel"> {
  if (strength <= 0) {
    return {
      retentionResponseKind: "none",
      retentionResponseLabel: "No retention offer submitted",
    };
  }
  if (strength >= RETENTION_PACKAGES.match.strength) {
    return {
      retentionResponseKind: "match",
      retentionResponseLabel: "Matching offer recorded",
    };
  }
  return strength >= 9
    ? {
        retentionResponseKind: "serious",
        retentionResponseLabel: "Serious retention package recorded",
      }
    : {
        retentionResponseKind: "reassurance",
        retentionResponseLabel: "Immediate reassurance recorded",
      };
}

function retentionOffers(
  state: Readonly<GameState>,
  labId: LabId,
  researcherId: ResearcherId,
): Pick<RivalApproachView, "leavePercent" | "offers"> {
  const forecast = forecastPoachingDeparture(state, researcherId);
  const percent = (chance: number | undefined): number => Math.round((chance ?? 0) * 100);
  return {
    leavePercent: percent(forecast?.current),
    offers: (Object.keys(RETENTION_PACKAGES) as RetentionPackage[]).map((name) => {
      const quote = quoteRetentionOffer(state, labId, researcherId, { package: name });
      return {
        package: name,
        cashMillions: quote.signingCash,
        aura: quote.auraSpend,
        colleagueMorale: quote.colleagueMorale,
        leavePercent: percent(forecast?.byPackage[name]),
      };
    }),
  };
}

export function projectPeopleView(
  state: Readonly<GameState>,
  content: CompiledContent,
  labId: LabId,
): PeopleView {
  const lab = requireLab(state, labId);
  const options = assignmentOptions(state, content, labId);
  const paperLinks = buildResearcherPaperLinkIndex(content);
  const roster = lab.roster.researcherIds.flatMap((researcherId) => {
    const researcher = state.researchers[researcherId];
    const definition =
      researcher === undefined
        ? undefined
        : content.researchers.definitions[researcher.definitionId];
    if (
      researcher === undefined ||
      definition === undefined ||
      researcher.employerLabId !== labId ||
      (researcher.status !== "employed" && researcher.status !== "sabbatical")
    ) {
      return [];
    }
    const morale = condition(
      researcher.morale,
      [30, 50, 75],
      ["Disaffected", "Fragile", "Steady", "Inspired"],
    );
    const loyalty = condition(
      researcher.loyalty,
      [25, 50, 75],
      ["Flight risk", "Listening", "Settled", "Committed"],
    );
    const burnout = condition(
      researcher.burnout,
      [25, 50, 75],
      ["Exhausted", "Strained", "Sustainable", "Rested"],
      true,
    );
    const dismissal = quoteDismissal(state, content, labId, researcherId);
    const assignmentLabel = currentAssignmentLabel(researcher, options);
    return [
      {
        ...profile(state, content, definition, researcherId, paperLinks),
        status: researcher.status,
        housing: researcher.housing,
        ...(researcher.assignment === undefined
          ? {}
          : {
              assignment: {
                optionId: optionId(
                  researcher.assignment.kind,
                  researcher.assignment.targetId,
                  researcher.assignment.role,
                ),
                kind: researcher.assignment.kind,
                ...(researcher.assignment.targetId === undefined
                  ? {}
                  : { targetId: researcher.assignment.targetId }),
                role: researcher.assignment.role,
                label:
                  assignmentLabel ??
                  `${title(researcher.assignment.role)} · ${title(researcher.assignment.kind)}`,
                assignedAtTick: researcher.assignment.assignedAt,
              },
            }),
        morale,
        loyalty,
        burnout,
        departure: (() => {
          const pressure = calculateDeparturePressure(state, researcherId);
          const factors: readonly [string, number][] = [
            ["low morale", pressure.lowMorale],
            ["low loyalty", pressure.lowLoyalty],
            ["burnout", pressure.burnout],
            ["unhoused", pressure.unhoused],
            ["broken promises", pressure.brokenPromises],
            ["rival contact", pressure.rivalContact],
            ["frontier headhunting", pressure.frontierPull],
          ];
          return {
            ...condition(
              pressure.target,
              [20, 45, 70],
              ["Departure likely", "Strained", "Restless", "Settled"],
              true,
            ),
            topFactors: factors
              .filter(([, amount]) => amount > 0)
              .sort((left, right) => right[1] - left[1])
              .slice(0, 3)
              .map(([label]) => label),
          };
        })(),
        // Prices the risk before the resignation letter, from visible inputs.
        knowledgeTransferPercent: Math.round(transferFraction(lab, researcher) * 100),
        ...(researcher.contract === undefined
          ? {}
          : {
              contract: {
                salaryMillionsPerCycle: researcher.contract.salaryPerCycle,
                signingCashMillions: researcher.contract.signingCash,
                auraCost: researcher.contract.auraCost,
                agreedAtTick: researcher.contract.agreedAt,
                // The projected raise if the review happened now: the gap
                // between the contract and the live market (inflation times
                // the AGI-proximity boom). Grows as the world frontier climbs.
                annualGrowthPercent: Math.max(
                  0,
                  ((definition.contract.baseSalaryPerCycle *
                    researcherSalaryMarketMultiplier(state, state.run.tick)) /
                    Math.max(0.01, researcher.contract.salaryPerCycle) -
                    1) *
                    100,
                ),
                nextReviewAtTick:
                  researcher.contract.agreedAt +
                  (Math.floor(
                    Math.max(0, state.run.tick - researcher.contract.agreedAt) /
                      RESEARCHER_CONTRACT_REVIEW_WEEKS,
                  ) +
                    1) *
                    RESEARCHER_CONTRACT_REVIEW_WEEKS,
                nextReviewInWeeks:
                  researcher.contract.agreedAt +
                  (Math.floor(
                    Math.max(0, state.run.tick - researcher.contract.agreedAt) /
                      RESEARCHER_CONTRACT_REVIEW_WEEKS,
                  ) +
                    1) *
                    RESEARCHER_CONTRACT_REVIEW_WEEKS -
                  state.run.tick,
              },
            }),
        ...(researcher.ultimatum?.status === "pending"
          ? {
              ultimatum: {
                reason: researcher.ultimatum.reason,
                expiresInWeeks: Math.max(
                  0,
                  researcher.ultimatum.expiresAt - state.run.tick,
                ),
              },
            }
          : {}),
        ...(researcher.poaching === undefined || researcher.poaching.stage === "resolved"
          ? {}
          : {
              rivalApproach: {
                stage: researcher.poaching.stage,
                rivalLabName: rivalLabDisplayName(
                  state,
                  content,
                  researcher.poaching.rivalLabId,
                ),
                resolvesInWeeks: Math.max(
                  0,
                  researcher.poaching.resolvesAt - state.run.tick,
                ),
                ...retentionResponse(researcher.poaching.playerRetentionStrength),
                ...retentionOffers(state, labId, researcher.id),
                ifTheyLeave: projectStarLoss(
                  state,
                  content,
                  researcher.id,
                  researcher.poaching.rivalLabId as LabId,
                ),
              },
            }),
        warnings: researcherWarnings(researcher, morale.band, burnout.band),
        promises: researcher.promises.map((promise) => ({
          id: promise.id,
          label: promise.label,
          status: promise.status,
          dueAtTick: promise.dueAt,
        })),
        dismissal: {
          severanceCashMillions: dismissal.severanceCash,
          auraLoss: dismissal.auraLoss,
          ifTheyLeave: projectStarLoss(state, content, researcher.id),
          blockers: dismissal.blockers,
        },
      },
    ];
  });
  const builtFacilityIds = new Set(
    lab.facilities.instances.map((instance) => instance.definitionId),
  );
  const nextSlotFacilities = Object.values(content.facilities)
    .filter(
      (definition) =>
        definition.tags.includes("star-slot") && !builtFacilityIds.has(definition.id),
    )
    .sort((a, b) => a.tier - b.tier || a.cashCostMillions - b.cashCostMillions)
    .map((definition) => definition.displayName);
  return {
    organisation: {
      staffPayMultiplier:
        Math.round(staffPayrollMarketMultiplier(state, state.run.tick) * 100) / 100,
    },
    slots: {
      occupied: roster.length,
      unlocked: lab.roster.starSlots,
      hardMaximum: content.researchers.rules.ability.hardMaximumSlots,
      vacant: Math.max(0, lab.roster.starSlots - roster.length),
      unhoused: roster.filter((researcher) => researcher.housing === "unhoused").length,
      nextSlotFacilities,
    },
    roster,
    assignmentOptions: options,
    market: {
      refreshIndex: state.talentMarket.refreshIndex,
      nextRefreshAtTick: state.talentMarket.nextRefreshAt,
      refreshInWeeks: Math.max(0, state.talentMarket.nextRefreshAt - state.run.tick),
      candidates: state.talentMarket.visibleResearcherIds.map((researcherId) =>
        candidateView(state, content, labId, researcherId, paperLinks),
      ),
    },
  };
}
