import type { DeepMutable } from "../../engine/draft.ts";
import type { LabState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import {
  EVALUATION_QUALITY_LAB_RECORD_MAX,
  EVALUATION_QUALITY_PRACTICE_CONVERSION,
  EVALUATION_QUALITY_RESEARCH_CONVERSION,
} from "../effective-safety.ts";

const RESEARCH_MAX = 100 * EVALUATION_QUALITY_RESEARCH_CONVERSION;

/**
 * Gives a lab this much effective evaluation quality. No one source reaches 100, so
 * the lab's record comes first, then research, then practice.
 */
export function setEvaluationSkill(lab: DeepMutable<LabState>, skill: number): void {
  const record = Math.min(EVALUATION_QUALITY_LAB_RECORD_MAX, skill);
  const research = Math.min(RESEARCH_MAX, skill - record);
  const programme =
    lab.research.safetyPrograms["base:safety.interpretability-evals"] ??
    Object.values(lab.research.safetyPrograms)[0];
  if (programme === undefined) throw new Error("Safety programme missing");
  lab.safety.evalQuality = rating(record);
  lab.research.safetyPrograms["base:safety.interpretability-evals"] = {
    ...programme,
    level: rating(research / EVALUATION_QUALITY_RESEARCH_CONVERSION),
  };
  lab.safety.practiceXp = rating(
    (skill - record - research) / EVALUATION_QUALITY_PRACTICE_CONVERSION,
  );
}
