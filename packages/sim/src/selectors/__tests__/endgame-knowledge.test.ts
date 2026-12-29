import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import { beginCapabilityProof } from "../../endgame/crisis-stages.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { advanceOneTick } from "../../engine/advance-tick.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { GameState } from "../../model/state.ts";
import { rivalIntelligenceRatings } from "../../rivals/intelligence.ts";
import { setEvaluationSkill } from "../../developer/evaluation-skill.ts";
import { projectGameView } from "../game-view.ts";

const content = validateCompiledContent(rawBundle);

function view(state: GameState) {
  const { endgame, models, presentationQueue } = projectGameView(state, content, {
    viewerLabId: state.run.playerLabId,
    intelligenceRatings: rivalIntelligenceRatings(state),
    evidenceAccess: { evaluationIds: [], anomalyIds: [] },
  });
  if (!endgame.active) throw new Error("Endgame inactive");
  return { endgame, models, presentationQueue };
}

/** The disputed-proof scenario after a second proof has reported. */
function afterSecondProof(): GameState {
  const tx = createTransaction(
    createEndgamePlaytestState(content, "endgame-disputed-proof"),
  );
  beginCapabilityProof(tx, content, "generalist-gauntlet", "blinded-internal");
  let state = tx.commit({ description: "begin proof" }).state;
  for (let week = 0; week < 12; week += 1) {
    if (
      "capabilityProofHistory" in state.endgame &&
      state.endgame.capabilityProofHistory.length === 2
    ) {
      return state;
    }
    state = advanceOneTick(state, content).state;
  }
  throw new Error("The proof never reported");
}

describe("what the endgame screens say the lab knows", () => {
  it("gives one answer to 'is it real?' on every screen after a proof", () => {
    const state = afterSecondProof();
    const { endgame, models, presentationQueue } = view(state);
    const chance = endgame.candidate?.genuineChance;
    expect(chance?.proofCount).toBe(2);

    const latest = endgame.proofHistory.at(-1);
    expect(latest?.genuineChance).toEqual(chance);
    const result = presentationQueue.find(
      (item) =>
        item.kind === "capability-proof-result" && item.historyId === latest?.historyId,
    );
    expect(
      result?.kind === "capability-proof-result"
        ? result.genuineChance?.after
        : undefined,
    ).toEqual(chance);
    const artifact = models.candidateCustody.artifacts.find(
      ({ displayName }) => displayName === endgame.candidate?.displayName,
    );
    expect(artifact?.genuineChance).toEqual(chance);
    // The range before it is the one the first proof left behind.
    expect(
      result?.kind === "capability-proof-result"
        ? result.genuineChance?.before
        : undefined,
    ).toEqual(endgame.proofHistory.at(-2)?.genuineChance);
  });

  it("keeps what an old proof said when the lab's skill changes later", () => {
    const state = structuredClone(afterSecondProof()) as DeepMutable<GameState>;
    const shift = () => {
      const { candidate } = view(state).endgame;
      const { minimumPercent = 0, maximumPercent = 0 } = candidate?.genuineChance ?? {};
      return minimumPercent + maximumPercent;
    };
    const lab = state.labs[state.run.playerLabId];
    if (lab === undefined || !("capabilityProofHistory" in state.endgame)) {
      throw new Error("Proof record missing");
    }
    // One proof only: after two, the chance can sit at its floor and hide the change.
    state.endgame.capabilityProofHistory.shift();
    const proof = state.endgame.capabilityProofHistory.at(-1);
    expect(proof?.chanceShift).toBeTypeOf("number");
    setEvaluationSkill(lab, 0);
    const recorded = shift();
    // Without the record, today's lower skill would rewrite what the proof said.
    delete proof?.chanceShift;
    expect(shift()).not.toBe(recorded);
  });

  it("names the traits nobody has tested", () => {
    const state = structuredClone(
      createEndgamePlaytestState(content, "endgame-disputed-proof"),
    ) as DeepMutable<GameState>;
    for (const model of Object.values(state.models)) model.evaluations = [];
    expect(view(state).endgame.candidate?.safety).toEqual({
      headline: "Unknown",
      caught: [],
      measured: [],
      untested: [
        "Alignment",
        "Corrigibility",
        "Situational awareness",
        "Deceptive intent",
      ],
    });
  });

  it("does not count a disputed proof against the lab's hold on the model", () => {
    const state = createEndgamePlaytestState(content, "endgame-disputed-proof");
    if (state.endgame.stage === "inactive" || !("evidence" in state.endgame)) {
      throw new Error("Endgame inactive");
    }
    expect(state.endgame.capabilityDisputeCount).toBeGreaterThan(0);
    expect(state.endgame.evidence.unresolvedAnomalyPressure).toBe(0);
  });
});
