import { describe, expect, it } from "vitest";

import { validateCompiledContent } from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import type { DeepMutable } from "../../engine/draft.ts";
import { collectInvariantViolations } from "../../engine/invariants.ts";
import type { GameState } from "../../model/state.ts";
import { fraction } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import { rerollHiddenDice } from "../reroll.ts";
import { createEndgamePlaytestState } from "../scenarios.ts";

const content = validateCompiledContent(rawBundle);
const seeds = Array.from({ length: 200 }, (_, index) =>
  seed128((index + 1_000).toString(16).padStart(32, "0")),
);

function start(): GameState {
  return createEndgamePlaytestState(content, "endgame-multi-latent");
}

/** The player's candidate, and the record of its lineage's hidden draw. */
function candidateIn(state: GameState) {
  const record = Object.values(state.lineageSIRecords).find(
    (entry) =>
      state.models[entry.firstQualifyingModelId]?.ownerLabId === state.run.playerLabId &&
      entry.probabilityAtFirstCrossing > 0.05 &&
      entry.probabilityAtFirstCrossing < 0.95,
  );
  const model =
    record === undefined ? undefined : state.models[record.firstQualifyingModelId];
  if (record === undefined || model?.candidateArtifact === undefined) {
    throw new Error("The fixture has no candidate whose truth is in doubt");
  }
  return { record, model, artifact: model.candidateArtifact };
}

describe("playing one position on fresh dice", () => {
  it("rolls the hidden truth again at its recorded odds, and stays a legal game", () => {
    const state = start();
    const { record } = candidateIn(state);
    const truths = seeds.map((seed) => {
      const rolled = rerollHiddenDice(state, seed);
      const next = rolled.lineageSIRecords[record.lineageId];
      expect(rolled.run.seed).toBe(seed);
      expect(next?.probabilityAtFirstCrossing).toBe(record.probabilityAtFirstCrossing);
      return next?.superintelligenceTruth;
    });
    const share = truths.filter((truth) => truth === "genuine").length / truths.length;
    // Three standard deviations of 200 draws is at most about a tenth.
    expect(Math.abs(share - record.probabilityAtFirstCrossing)).toBeLessThan(0.11);
    for (const seed of seeds.slice(0, 5)) {
      expect(collectInvariantViolations(rerollHiddenDice(state, seed))).toEqual([]);
    }
  });

  it("lets the team's view follow the new truth, as often right as before", () => {
    const state = structuredClone(start()) as DeepMutable<GameState>;
    const { record } = candidateIn(state);
    const lineage = state.lineageSIRecords[record.lineageId];
    if (lineage === undefined) throw new Error("Lineage missing");
    lineage.teamReading = { saysGenuine: true, accuracy: fraction(0.7) };
    const right = seeds.filter((seed) => {
      const next = rerollHiddenDice(state, seed).lineageSIRecords[record.lineageId];
      expect(next?.teamReading?.accuracy).toBe(0.7);
      return (
        next?.teamReading?.saysGenuine === (next?.superintelligenceTruth === "genuine")
      );
    });
    expect(Math.abs(right.length / seeds.length - 0.7)).toBeLessThan(0.1);
  });

  it("changes nothing but the seed and the two hidden draws", () => {
    const state = start();
    const before = structuredClone(state);
    const rolled = structuredClone(
      rerollHiddenDice(state, seeds[0] ?? state.run.seed),
    ) as DeepMutable<GameState>;
    expect(state).toEqual(before);

    rolled.run.seed = state.run.seed;
    rolled.lineageSIRecords = structuredClone(state.lineageSIRecords);
    let alarmsMoved = 0;
    for (const [id, model] of Object.entries(rolled.models)) {
      const original = state.models[id as keyof typeof state.models]?.candidateArtifact;
      if (model.candidateArtifact === undefined || original === undefined) continue;
      if (model.candidateArtifact.incidentThreshold !== original.incidentThreshold)
        alarmsMoved += 1;
      model.candidateArtifact.incidentThreshold = original.incidentThreshold;
      model.candidateArtifact.incidentThresholdDraw = original.incidentThresholdDraw;
      model.candidateArtifact.incidentThresholdKey = original.incidentThresholdKey;
    }
    expect(alarmsMoved).toBeGreaterThan(0);
    expect(rolled).toEqual(before);
  });

  it("keeps the truth of a model the world has already seen", () => {
    const state = structuredClone(start()) as DeepMutable<GameState>;
    const { record, model } = candidateIn(state);
    const live = state.models[model.id]?.candidateArtifact;
    if (live === undefined) throw new Error("Candidate record missing");
    live.lifecycle = "terminal";
    for (const seed of seeds) {
      const next = rerollHiddenDice(state, seed).lineageSIRecords[record.lineageId];
      expect(next?.superintelligenceTruth).toBe(record.superintelligenceTruth);
      expect(next?.draw).toBe(record.draw);
      expect(next?.randomKey).not.toBe(record.randomKey);
    }
  });
});
