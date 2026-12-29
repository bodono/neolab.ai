export {
  advanceEventGeneration,
  calculateOpportunityChance,
  collectMandatoryTriggers,
  expireDueEvents,
  instantiateEvent,
  listEligibleEventDefinitions,
  previewEventOption,
  resolveEventOption,
  type EventGambleStakes,
  type EventOptionPreview,
  type EventResolution,
  type TriggerCandidate,
  type WeightedEventCandidate,
} from "./event-engine.ts";
export { RESEARCHER_EVENT_MINIMUM_TENURE_WEEKS } from "./researcher-event-lifecycle.ts";
export { formatEventMessage, type EventMessageTokens } from "./message-format.ts";
