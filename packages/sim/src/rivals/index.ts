export {
  advanceRivalTalentMoves,
  createInitialRivalStrategy,
  createRivalDecisionContext,
  queueRivalWeeklyCommands,
  RIVAL_PERSONALITIES,
  RIVAL_PLAN_DEFINITIONS,
  updateRivalQuarterPlans,
  WeightedUtilityRivalPolicy,
  type RivalDecisionContext,
  type RivalPlanDefinition,
  type RivalPlanSelection,
  type RivalPolicy,
  type RivalPolicyCommand,
} from "./policy.ts";
export { rivalIntelligenceRatings } from "./intelligence.ts";
export {
  projectRivalPublicSignals,
  recordRivalPublicSignal,
  type RecordRivalPublicSignalInput,
  type RivalPublicSignalView,
} from "./signals.ts";
export {
  advanceRivalResearch,
  calculateRivalProgramResearch,
  calculateRivalResearchStrength,
  initialRivalPaperLevels,
  rivalOffscreenBoost,
  rivalPaperLevel,
  rivalPaperResearchPoints,
  type RivalProgramResearchOutput,
  type RivalResearchStrength,
} from "./research.ts";
export {
  advanceRivalAutonomy,
  chooseRivalAutonomyLevel,
  rivalAutonomyCapability,
  rivalAutonomyMultiplier,
} from "./autonomy.ts";
export {
  projectRivalRelationships,
  quoteRivalDiplomacy,
  resolveRivalDiplomacy,
  RIVAL_DIPLOMACY_DISABLED_REASON,
  RIVAL_DIPLOMACY_ENABLED,
  RIVAL_DIPLOMACY_RULES,
  type RivalDiplomacyQuote,
  type RivalRelationshipBand,
  type RivalRelationshipView,
} from "./diplomacy.ts";
export {
  advanceRivalIncidents,
  calculateRivalIncidentRisk,
  resolveRivalHighSeverityFailure,
  RIVAL_INCIDENT_CONSEQUENCES,
  type RivalIncidentRisk,
} from "./incidents.ts";
export {
  advanceRivalCandidateCountdowns,
  calculateRivalCandidateDuration,
  isRivalAgiCandidate,
  RIVAL_ASCENDANCE_ENDING_ID,
  RIVAL_CANDIDATE_BASE_WEEKS,
} from "./candidate-countdown.ts";
export {
  projectRivalCandidateCountdowns,
  rivalDeploymentCrisisStageAt,
  rivalDeploymentCrisisStageLabel,
  type RivalCandidateCountdownView,
} from "./candidate-forecast.ts";

export {
  advanceLeaderBanter,
  LEADER_BANTER_QUIET_WEEKS,
  type LeaderBanterPresentationQueueItemView,
} from "./leader-banter.ts";
export type { LeaderBanterVenue } from "./leader-banter-lines.ts";
export {
  RIVAL_CONCURRENT_COMPONENT_BUILDS,
  advanceRivalCandidateProgramme,
  agiComponentBuildingFlag,
  agiComponentProgress,
} from "./candidate-programme-race.ts";
