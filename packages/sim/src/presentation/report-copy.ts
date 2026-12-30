/**
 * Plain words for the internal names that "What Actually Happened" has to mention.
 * A name that already reads well once its hyphens go is left out.
 */
const REPORT_WORDS: Readonly<Record<string, string>> = {
  // How a capability test came out.
  ambiguous: "unclear",
  "domain-confirmed": "confirmed in one field",
  "fabricated-or-unverifiable": "not to be trusted",
  // The test next to the truth.
  "supported-truth": "the test was right",
  "misleading-result": "the test was wrong",
  inconclusive: "the test did not settle it",
  "protocol-compromised": "the test could not be trusted",
  // Where a dangerous model ended up.
  "capability-qualified-latent-candidate": "never nominated",
  "formal-candidate": "nominated",
  "active-hazard": "still dangerous",
  "retirement-attempt": "being shut down",
  "verified-destroyed": "destroyed, and checked",
  "verified-isolated-archive": "locked in an archive, and checked",
  // The one that ended the run is terminal too, and is named separately.
  terminal: "launched, but not the real thing",
  // Whether the shutdown was checked.
  "not-attempted": "never tried",
  pending: "still being checked",
  verified: "yes",
  // What a shutdown was meant to keep.
  "destroy-all-weights": "nothing",
  "filtered-technical-note": "a technical note, with the dangerous parts removed",
  "full-archive": "a full copy, locked away",
  // What the lab set out to do about a model's dangers.
  "emergency-diagnosis": "emergency diagnosis",
  "deception-aware-containment": "containment built for a model that lies",
  "shutdown-corrigibility-hardening": "practice at shutting it down",
  "evidence-backed-operating-envelope": "limits set by the evidence",
  "proceed-blind": "no further safety work",
  // The steps of a launch and of a shutdown.
  "loss-of-control": "control was lost",
  "stewardship-failed": "it stopped cooperating",
  "benefit-demonstrated": "the benefits were real",
  "benefit-missed": "the benefits fell short",
  "durable-settlement": "built to last",
  "narrow-settlement": "too narrow to last",
  "emergency-contained": "it was contained",
  "emergency-failed": "it was not contained",
  "candidate-cooperated": "the model cooperated",
  "candidate-resisted": "the model resisted",
  "resistance-contained": "the resistance was contained",
  "retirement-verified": "confirmed",
  "durable-moratorium-secured": "the world agreed to stop",
  "moratorium-failed": "the world did not agree to stop",
  "civilisation-survives": "humanity survived",
  authorised: "granted",
  "forced-restriction": "only a restricted launch was allowed",
  // What an alarm was about.
  "suspicious-signal": "suspicious behaviour",
  "evaluator-manipulation": "trying to sway its testers",
  "credential-access": "reaching for access keys",
  "copying-attempt": "trying to copy itself",
  "persistence-attempt": "trying to avoid being switched off",
  "local-containment-breach": "breaking out of its secure area",
  // What a rival's incident led to.
  "major-delay": "a major delay",
  "government-intervention": "the government stepping in",
  "compute-loss": "lost compute",
  "model-weights-loss": "damage to its current model",
  "aura-market-collapse": "a collapse in its reputation and sales",
  "safety-information-shared": "safety findings shared with every lab",
  "shared-restrictions": "new restrictions on every lab",
  // How a rival's launch plan ended.
  completed: "launched",
  cancelled: "called off",
  active: "still counting down",
  paused: "on hold",
  // What an entry in a model's history is.
  qualification: "became a candidate",
  derived: "made from another model",
  signal: "alarm",
  relationship: "on the record",
  "retirement-gate": "shutdown step",
  // The reading estimates intent, and is named so in play.
  "deceptive-capability": "deceptive intent",
  // The truth about a candidate.
  genuine: "the real thing",
  "not-genuine": "not the real thing",
};

/** An internal name in plain, lower-case words, for use inside a sentence. */
export function reportWords(name: string): string {
  return (
    REPORT_WORDS[name] ??
    name
      .replaceAll("-", " ")
      .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
  );
}

/** The same words as a label or the start of a sentence. */
export function reportLabel(name: string): string {
  const words = reportWords(name);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export function chancePercent(probability: number): string {
  if (probability > 0 && probability < 0.01) return "under 1%";
  if (probability < 1 && probability > 0.99) return "over 99%";
  return `${(probability * 100).toFixed(0)}%`;
}

/** What the lab could not have known: how likely it was, before any test, that a model was real. */
export function firstChance(name: string, chance: number, truth: string): string {
  return `Before any test of it, the chance that ${name} was a real superintelligence was ${chancePercent(chance)}. ${truth}`;
}
