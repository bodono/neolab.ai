const RESEARCH_DOMAIN_LABELS: Readonly<Record<string, string>> = {
  architectures: "Architectures",
  "alignment-control": "Alignment & Control",
  "interpretability-evals": "Interpretability & Evaluations",
  multimodality: "Multimodality",
  "optimisation-scaling": "Optimisation & Scaling",
  "reasoning-tools": "Reasoning & Tool Use",
  "reasoning-tool-use": "Reasoning & Tool Use",
  "reinforcement-agency": "Reinforcement Learning & Agency",
  "robotics-embodiment": "Robotics & Embodiment",
  "scientific-ai": "Scientific AI",
  "security-containment": "Security & Containment",
};

const MODIFIER_TARGET_LABELS: Readonly<Record<string, string>> = {
  "lab.organisation.boardPatienceTarget": "Legacy organisation term",
  "action.tag.coalition.auraCost": "Aura cost of coalition work",
  "action.tag.lobbying.auraCost": "Aura cost of lobbying",
  "lab.compute.acquisitionCost": "Cost of new compute",
  "lab.compute.ownedDeliveryDuration": "Owned GPU delivery time",
  "lab.compute.ownedPowerCost": "Owned-GPU operating cost",
  "lab.compute.ownedPurchasePrice": "Owned GPU purchase price",
  "lab.compute.workloadThroughput": "Effective GPU throughput",
  "lab.costs.fixed": "Fixed costs",
  "lab.evidence.displayedQuality": "Evaluation evidence quality",
  "lab.evaluation.cashCost": "Evaluation cash cost",
  "lab.market.acquisitionRate": "Customer market reach",
  "lab.market.demandCeiling": "Customer demand ceiling",
  "lab.organisation.internalCandourTarget": "Internal candour",
  "lab.organisation.safetyCultureTarget": "Safety culture",
  "lab.organisation.safetyCultureFloor": "Safety culture floor",
  "lab.politics.governmentTrustFloor": "Government trust floor",
  "lab.safety.securityPostureBonus": "Security posture",
  "lab.safety.practicalControlBonus": "Practical control",
  "lab.fundraising.offerCash": "Investor offers",
  "lab.incident.hazard": "Incident risk",
  "lab.product.durationWeeks": "Future model launch time",
  // Says the cadence out loud. This is the only recurring Aura target, and
  // "+1" alone reads as a one-off grant rather than income -- which is the
  // entire difference between it and lab.aura.spendable.starting. Four weeks
  // is TICKS_PER_CYCLE; this module is a leaf with no imports, so the number
  // is written out rather than dragging the engine into presentation.
  "lab.aura.standingIncome": "Aura per cycle (4 weeks)",
  "aura.firstPublicLaunchGain": "Aura from a first public launch",
  "aura.openPaperModelOrDatasetGain": "Aura from open papers, models and data",
  "aura.worldFirstCapabilityPaperGain": "Aura from world-first papers",
  "lab.culture.safety": "Safety culture",
  "lab.evals.quality": "Evaluation quality",
  "lab.finance.executiveCostPerCycle": "Leadership cost per cycle (4 weeks)",
  "lab.fundraising.duration": "Time to close a funding round",
  "lab.research.all.output": "Overall research output",
  "lab.research.alignment.output": "Alignment research output",
  "lab.research.capability.output": "Capability research output",
  "lab.research.diffusionRate": "Knowledge diffusion rate",
  "lab.research.interpretability.output": "Interpretability research output",
  "lab.research.safety.output": "Safety research output",
  "lab.research.security.output": "Security and containment research output",
  "lab.revenue.all": "All revenue",
  "lab.training.frontier.cashCost": "Frontier training cost",
  "lab.training.technicalFailureHazard": "Training technical-failure risk",
  "researcher.burnoutTarget": "Researcher burnout",
  "researcher.departurePressure": "Researcher departure pressure",
  "researcher.loyalty": "Researcher loyalty",
  "researcher.moraleTarget": "Researcher morale",
  "serving.computePerRequest": "Compute per served request",
  "world.rival.progress": "Rival research and launch speed",
  "world.rival.programmePace": "Rival Candidate Programme pace",
  "world.longPause.support": "Support for the Long Pause",
  "assignedProgramme.weeklyVarianceWidth":
    "Assigned programme week-to-week progress variation",
};

function humanizeIdentifier(value: string): string {
  const semanticTail = value.split(":").at(-1) ?? value;
  return semanticTail
    .replace(/^.*\//, "")
    .replaceAll(".", " ")
    .replaceAll("-", " ")
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** What the game calls a research programme, from the last part of its identifier. */
export function researchProgrammeLabel(programme: string): string {
  return RESEARCH_DOMAIN_LABELS[programme] ?? humanizeIdentifier(programme);
}

export function weeklyProgressVariationScope(target: string): string | undefined {
  if (target === "assignedProgramme.weeklyVarianceWidth") {
    return "the assigned research programme";
  }
  const domain =
    /^lab\.research\.(?:domain\.|program\.base:(?:domain|safety)\.)(.+)\.weeklyVarianceWidth$/.exec(
      target,
    )?.[1];
  if (domain === undefined) return undefined;
  return researchProgrammeLabel(domain);
}

export function modifierTargetDisplayLabel(target: string): string {
  const exact = MODIFIER_TARGET_LABELS[target];
  if (exact !== undefined) return exact;
  const programme =
    /^(?:lab\.research\.domain\.|lab\.research\.program\.base:(?:domain|safety)\.)([^.]+)\.output$/.exec(
      target,
    )?.[1] ?? /^(?:domain|safety)\.([^.]+)\.researchOutput$/.exec(target)?.[1];
  if (programme !== undefined) {
    return `${researchProgrammeLabel(programme)} research output`;
  }
  const variationScope = weeklyProgressVariationScope(target);
  if (variationScope !== undefined) {
    const sentenceCaseScope =
      variationScope === "the assigned research programme"
        ? "Assigned programme"
        : variationScope;
    return `${sentenceCaseScope} week-to-week progress variation`;
  }
  return humanizeIdentifier(target.replace(/^(?:lab|world)\./, ""));
}

/** "Investor offers increase", but "Incident risk increases". */
const PLURAL_LABEL = /(?:offers|costs)$/;

function compactNumber(value: number, decimalPlaces = 1): string {
  return String(Number(value.toFixed(decimalPlaces)));
}

export function modifierEffectPreview(
  target: string,
  operation: "add" | "multiply" | "min" | "max",
  value: number,
): string {
  const variationScope = weeklyProgressVariationScope(target);
  if (variationScope !== undefined && operation === "multiply") {
    const percentage = Math.abs((value - 1) * 100);
    if (value === 1) {
      return `Week-to-week progress in ${variationScope} is unchanged`;
    }
    return `Week-to-week progress in ${variationScope} becomes ${compactNumber(percentage)}% ${value < 1 ? "more consistent" : "less consistent"}`;
  }

  if (target === "lab.product.durationWeeks" && operation === "add" && value !== 0) {
    const weeks = Math.abs(value);
    return `New models reach customers ${compactNumber(weeks)} ${weeks === 1 ? "week" : "weeks"} ${value > 0 ? "later" : "sooner"}`;
  }

  const label = modifierTargetDisplayLabel(target);
  switch (operation) {
    case "add":
      return `${label} ${value >= 0 ? "+" : "−"}${compactNumber(Math.abs(value), 2)}`;
    case "multiply": {
      const percentage = Math.abs((value - 1) * 100);
      if (value === 1) return `${label} unchanged`;
      const verb = value > 1 ? "increase" : "decrease";
      return `${label} ${PLURAL_LABEL.test(label) ? verb : `${verb}s`} by ${compactNumber(percentage)}%`;
    }
    case "min":
      return `${label} capped at ${compactNumber(value, 2)}`;
    case "max":
      return `${label} cannot fall below ${compactNumber(value, 2)}`;
  }
}

/** Costs, delays, risks and rivals: numbers the player would rather see fall. */
const LOWER_IS_BETTER =
  /(?:cost|costPerCycle|costs\.fixed|price|duration|durationWeeks|hazard|pressure|burnoutTarget|perRequest|rival\.\w+)$/iu;

/** Whether an effect helps the player, hurts them or does neither. */
export function modifierTone(
  target: string,
  operation: "add" | "multiply" | "min" | "max",
  value: number,
): "helps" | "hurts" | "neutral" {
  if (operation === "min" || operation === "max") return "neutral";
  const change = operation === "add" ? value : value - 1;
  if (change === 0 || weeklyProgressVariationScope(target) !== undefined) {
    return "neutral";
  }
  return change > 0 === LOWER_IS_BETTER.test(target) ? "hurts" : "helps";
}
