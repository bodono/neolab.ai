import type { ReactElement } from "react";

import type { ControlRiskEstimate, GameView } from "@neolab/sim/public";

import { lineageFindingTitle } from "./candidate-nomination-confirmation.tsx";
import { controlRiskText } from "./control-risk.tsx";

type ActiveEndgame = Extract<GameView["endgame"], { readonly active: true }>;
type Candidate = NonNullable<ActiveEndgame["candidate"]>;

const SAFETY_TEXT: Readonly<Record<Candidate["safety"]["headline"], string>> = {
  Unknown: "Nobody has checked",
  Incomplete: "Only partly tested",
  Mixed: "Mixed evidence",
  Reassuring: "Looks reassuring",
  Concerning: "Looks concerning",
};

function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/** A hot reload can pair this screen with a view from before the proof record. */
function proofResults({
  proofHistory,
}: {
  readonly proofHistory?: ActiveEndgame["proofHistory"];
}): readonly string[] {
  return proofHistory?.map((proof) => proof.resultId) ?? [];
}

/** What the proofs have shown so far, in one sentence. */
function proofText(endgame: ActiveEndgame, candidate: Candidate): string {
  if (candidate.lineageFinding !== undefined) return "Settled by an earlier launch.";
  const results = proofResults(endgame);
  const confirmed = results.filter((id) => id.endsWith("-confirmed")).length;
  const inconclusive = results.filter((id) => id === "ambiguous").length;
  const disputed = results.length - confirmed - inconclusive;
  const found = [
    ...(confirmed > 0 ? [`${String(confirmed)} confirmed`] : []),
    ...(inconclusive > 0 ? [`${String(inconclusive)} inconclusive`] : []),
    ...(disputed > 0 ? [`${String(disputed)} disputed`] : []),
  ];
  if (found.length > 0) {
    return `${plural(results.length, "proof")}: ${found.join(", ")}. Never a certainty.`;
  }
  return (candidate.genuineChance?.proofCount ?? 0) > 0
    ? "Moved by proofs in an earlier crisis. Never a certainty."
    : "No proof yet. This is only where it started.";
}

function safetyText(candidate: Candidate): string {
  const { untested } = candidate.safety;
  return untested.length === 0
    ? "Every trait tested. Each range is right about nine times in ten."
    : `Never tested: ${untested.join(", ").toLowerCase()}.`;
}

/**
 * The same four short answers on every endgame screen: what the lab knows, and what
 * it never found out. All of them are estimates.
 */
export function FourAnswers({
  endgame,
  race,
  route,
}: {
  readonly endgame: ActiveEndgame;
  readonly race: GameView["race"];
  /** The route being decided. Without one, the answer is for deploying now. */
  readonly route?: { readonly displayName: string; readonly risk: ControlRiskEstimate };
}): ReactElement | null {
  const { candidate } = endgame;
  if (candidate === undefined) return null;
  const risk = route?.risk ?? endgame.commandRail.deployNow.controlRisk;
  const rival = race?.rivals[0];
  return (
    <section className="four-answers" aria-label="What the lab knows">
      <div>
        <span>Is it real?</span>
        <strong>
          {candidate.lineageFinding === undefined
            ? (candidate.genuineChance?.label ?? "Unknown")
            : lineageFindingTitle(candidate.lineageFinding)}
        </strong>
        <small>{proofText(endgame, candidate)}</small>
      </div>
      <div className={`safety-${candidate.safety.headline.toLowerCase()}`}>
        <span>Is it safe?</span>
        <strong>{SAFETY_TEXT[candidate.safety.headline]}</strong>
        <small>{safetyText(candidate)}</small>
      </div>
      {risk === undefined ? null : (
        <div className={`stop-${risk.highest}`}>
          <span>Can we stop it?</span>
          <strong>{controlRiskText(risk)}</strong>
          <small>
            {route === undefined
              ? "If you deployed now, with no preparation. Never zero."
              : `By ${route.displayName}, if it is real. Never zero.`}
          </small>
        </div>
      )}
      <div className={rival === undefined ? undefined : `urgency-${rival.urgency}`}>
        <span>How close are the rivals?</span>
        <strong>
          {rival === undefined ? "No rival candidate" : rival.estimateLabel}
        </strong>
        <small>
          {rival === undefined
            ? "One can still appear in any week."
            : `${rival.labName}'s next launch. Better security and government trust sharpen this.`}
        </small>
      </div>
    </section>
  );
}
