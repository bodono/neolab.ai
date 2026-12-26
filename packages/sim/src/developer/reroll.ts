import {
  candidateIncidentThreshold,
  lineageDrawKey,
  lineageTeamReading,
} from "../endgame/candidate-lifecycle.ts";
import type { GameState, LineageSIRecord } from "../model/state.ts";
import { fraction } from "../model/units.ts";
import { describeRandomKey } from "../random/key.ts";
import { RandomOracleV1 } from "../random/oracle.ts";
import type { Seed128 } from "../random/seed.ts";

/**
 * The same world on new dice, for playing one saved position many times. Every
 * later draw follows the new seed. The two hidden draws already on the books are
 * made again at their recorded odds: whether each undecided lineage is a genuine
 * superintelligence, and when each artifact next raises an alarm. The team's reading of
 * a lineage follows its new truth. A lineage whose
 * model has already been deployed or has escaped has shown the world what it is, so
 * it keeps its truth. Everything that has already happened stays as it was.
 */
export function rerollHiddenDice(state: Readonly<GameState>, seed: Seed128): GameState {
  const next = structuredClone(state) as GameState;
  const rerolled: GameState = { ...next, run: { ...next.run, seed } };
  const oracle = new RandomOracleV1(seed);
  const models = Object.values(rerolled.models);
  const revealed = new Set(
    models
      .filter((model) =>
        ["deployed", "escaped", "terminal"].includes(
          model.candidateArtifact?.lifecycle ?? "",
        ),
      )
      .map((model) => model.lineageId),
  );
  return {
    ...rerolled,
    lineageSIRecords: Object.fromEntries(
      Object.entries(rerolled.lineageSIRecords).map(([id, record]) => {
        const key = lineageDrawKey(rerolled, record);
        // The key names the seed, so even a settled record carries the new one.
        const kept: LineageSIRecord = { ...record, randomKey: describeRandomKey(key) };
        if (revealed.has(record.lineageId)) return [id, kept];
        const draw = fraction(oracle.uniform(key));
        const genuine =
          record.probabilityAtFirstCrossing >= 1 ||
          draw < record.probabilityAtFirstCrossing;
        const teamReading = lineageTeamReading(
          rerolled,
          record.lineageId,
          genuine,
          record.teamReading?.accuracy,
          oracle,
        );
        return [
          id,
          {
            ...kept,
            draw,
            superintelligenceTruth: genuine ? "genuine" : "not-genuine",
            ...(teamReading === undefined ? {} : { teamReading }),
          },
        ];
      }),
    ),
    models: Object.fromEntries(
      Object.entries(rerolled.models).map(([id, model]) => {
        const artifact = model.candidateArtifact;
        if (artifact === undefined) return [id, model];
        const alarm = candidateIncidentThreshold(
          rerolled,
          model.id,
          artifact.incidentEpoch,
          oracle,
        );
        return [
          id,
          {
            ...model,
            candidateArtifact: {
              ...artifact,
              incidentThresholdKey: alarm.key,
              incidentThreshold: alarm.threshold,
              incidentThresholdDraw: alarm.draw,
            },
          },
        ];
      }),
    ),
  };
}
