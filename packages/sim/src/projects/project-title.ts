import type { CompiledContent } from "@neolab/content-schema";

import { AGI_COMPONENT_RULES } from "../endgame/candidate-programme.ts";
import type { ProjectState } from "../model/state.ts";
import { lobbyingObjectiveName } from "../politics/politics.ts";

/** What a project is called wherever the player meets it. */
export function ownProjectTitle(
  content: CompiledContent,
  project: Readonly<ProjectState>,
): string {
  const payload = project.payload;
  switch (payload.kind) {
    case "construction":
      return content.facilities[payload.facilityDefinitionId]?.displayName ?? "The build";
    case "training":
      return `${content.training.scales[payload.scale].displayName} training`;
    case "evaluation":
      return (
        content.evaluations.definitions[payload.evaluationDefinitionId]?.displayName ??
        "The test"
      );
    case "anomaly-investigation":
      return payload.mode === "mitigation"
        ? "Anomaly control remediation"
        : "Anomaly investigation";
    case "productisation":
      return content.deployment.productisation[payload.mode].displayName;
    case "fundraising":
      return content.fundraising.campaigns[payload.campaign].displayName;
    case "agi-component":
      return AGI_COMPONENT_RULES[payload.componentType].displayName;
    case "lobbying":
      return lobbyingObjectiveName(payload.objective);
    case "coalition":
      return "Coalition work";
    case "crisis":
      return "Crisis work";
  }
}
