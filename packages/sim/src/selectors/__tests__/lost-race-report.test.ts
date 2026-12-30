import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import { crisisAfterNomination } from "../../endgame/endgame-machine.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import type { GameState, RivalRaceReactionState } from "../../model/state.ts";
import { fraction, tick } from "../../model/units.ts";
import { projectPostRunAudit, type PostRunAuditView } from "../post-run-audit.ts";
import { playerLaunch } from "../race-view.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

type Scenario = Parameters<typeof createEndgamePlaytestState>[1];

/** A run in which a rival's real model launches first, 30 weeks after it qualified. */
function lostRace(
  scenario: Scenario,
  change: (state: DeepMutable<GameState>) => void = () => undefined,
  reactions: readonly RivalRaceReactionState[] = [],
): DeepMutable<GameState> {
  const state = structuredClone(
    createEndgamePlaytestState(content, scenario),
  ) as DeepMutable<GameState>;
  state.run.tick = tick(state.run.tick + 40);
  const rival = Object.values(state.world.rivals)[0];
  const modelId =
    rival === undefined ? undefined : state.labs[rival.labId]?.models.currentModelId;
  const model = modelId === undefined ? undefined : state.models[modelId];
  const [record] = Object.values(state.lineageSIRecords);
  if (rival === undefined || model === undefined || record === undefined) {
    throw new Error("race fixture incomplete");
  }
  model.displayName = "GBT-25";
  state.lineageSIRecords[model.lineageId] = {
    ...structuredClone(record),
    lineageId: model.lineageId,
    superintelligenceTruth: "genuine",
    probabilityAtFirstCrossing: fraction(0.41),
    firstQualifyingModelId: model.id,
  };
  rival.candidateCountdown = {
    modelId: model.id,
    startedAt: tick(state.run.tick - 30),
    completesAt: state.run.tick,
    completedAt: state.run.tick,
    status: "completed",
    modifiers: {
      baseWeeks: 30,
      safetyCommitmentWeeks: 0,
      raceUrgencyWeeks: 0,
      politicalProcessWeeks: 0,
      incidentDelayWeeks: 0,
      sharedStandardsWeeks: 0,
      finalWeeks: 30,
    },
    estimateNoiseUnit: 0,
    finalYearWarningIssued: true,
    reactions: structuredClone(reactions) as DeepMutable<typeof reactions>,
  };
  state.run.status = "lost";
  state.run.endingId = contentId("base:ending.rival-ascendance");
  change(state);
  return state;
}

function setOwnTruth(
  state: DeepMutable<GameState>,
  truth: "genuine" | "not-genuine",
): void {
  for (const model of Object.values(state.models)) {
    const record = state.lineageSIRecords[model.lineageId];
    if (model.ownerLabId === state.run.playerLabId && record !== undefined) {
      record.superintelligenceTruth = truth;
    }
  }
}

function report(state: GameState): PostRunAuditView {
  return projectPostRunAudit(state, content);
}

describe("the report on a race lost to a rival", () => {
  it("says how far the lab's own launch still was", () => {
    const state = lostRace("endgame-disputed-proof");
    const launch = playerLaunch(state, content);
    expect(launch?.kind).toBe("earliest");
    expect(report(state).mechanicalCauses.weakestGates[1]).toMatch(
      new RegExp(
        `had been your candidate for \\d+ weeks\\. Its fastest launch was still ${String(launch?.weeks)} weeks away\\.$`,
      ),
    );
  });

  it("names a ready model that was never nominated, and what nominating it took", () => {
    const state = lostRace("endgame-multi-latent", (draft) => {
      setOwnTruth(draft, "genuine");
    });
    const { mechanicalCauses, counterfactuals } = report(state);
    expect(mechanicalCauses.weakestGates[1]).toMatch(
      /^You never nominated .+, which had been ready for \d+ weeks\. Its fastest launch would have taken 6 weeks\.$/,
    );
    expect(counterfactuals[0]?.title).toMatch(/^Nominating .+ in time$/);
    expect(counterfactuals[0]?.modelledEffect).toContain("could have won the race");
  });

  it("talks about the model that could have won when several were ready", () => {
    const real = lostRace("endgame-multi-latent", (draft) => {
      setOwnTruth(draft, "not-genuine");
      if (draft.endgame.stage !== "candidate-activation") throw new Error("fixture");
      const last = draft.endgame.eligibleModelIds.at(-1);
      const model = last === undefined ? undefined : draft.models[last];
      const record =
        model === undefined ? undefined : draft.lineageSIRecords[model.lineageId];
      if (model === undefined || record === undefined) throw new Error("fixture");
      model.displayName = "The real one";
      record.superintelligenceTruth = "genuine";
    });
    expect(report(real).mechanicalCauses.weakestGates[1]).toContain(
      "You never nominated The real one",
    );
  });

  it("does not advise a faster launch of a model that was not real", () => {
    for (const scenario of ["endgame-disputed-proof", "endgame-multi-latent"] as const) {
      const state = lostRace(scenario, (draft) => {
        setOwnTruth(draft, "not-genuine");
      });
      const { mechanicalCauses, counterfactuals } = report(state);
      expect(counterfactuals.map(({ title }) => title)).toEqual(["Moving on sooner"]);
      expect(counterfactuals[0]?.modelledEffect).toContain(
        "launching it first would not have won the race",
      );
      expect(mechanicalCauses.irreducibleUncertainty).toEqual([
        "Before any test of it, the chance that GBT-25 was a real superintelligence was 41%. It was real.",
        expect.stringMatching(
          /^Before any test of it, the chance that your own .+ was a real superintelligence was \d+%\. It was not\.$/,
        ),
      ]);
    }
  });

  it("names the real model that was passed over for one that was not", () => {
    const state = lostRace("endgame-multi-latent", (draft) => {
      setOwnTruth(draft, "not-genuine");
      if (draft.endgame.stage !== "candidate-activation") throw new Error("fixture");
      const [chosen, other] = draft.endgame.eligibleModelIds;
      const model = other === undefined ? undefined : draft.models[other];
      const record =
        model === undefined ? undefined : draft.lineageSIRecords[model.lineageId];
      if (chosen === undefined || model === undefined || record === undefined) {
        throw new Error("fixture");
      }
      const picked = draft.models[chosen];
      if (picked === undefined) throw new Error("fixture");
      picked.displayName = "The false one";
      model.displayName = "The real one";
      record.superintelligenceTruth = "genuine";
      record.probabilityAtFirstCrossing = fraction(0.2);
      const now = draft.run.tick;
      draft.run.tick = tick(now - 12);
      draft.endgame = structuredClone(
        crisisAfterNomination(draft, chosen),
      ) as DeepMutable<GameState["endgame"]>;
      draft.run.tick = now;
    });
    const { mechanicalCauses, counterfactuals } = report(state);
    expect(mechanicalCauses.weakestGates).toContainEqual(
      expect.stringMatching(
        /^The real one was the real thing, and it was on your list when you nominated The false one\. Its fastest launch would have taken \d+ weeks\.$/,
      ),
    );
    expect(mechanicalCauses.irreducibleUncertainty).toContain(
      "Before any test of it, the chance that The real one was a real superintelligence was 20%. It was real.",
    );
    expect(counterfactuals.map(({ title }) => title)).toEqual([
      "Nominating The real one instead",
    ]);
    expect(counterfactuals[0]?.changedAssumption).toContain("12 weeks before the end");
    expect(counterfactuals[0]?.modelledEffect).toContain("could have won the race");
  });

  it("says that the model the lab switched off was the real one", () => {
    const state = lostRace("endgame-disputed-proof", (draft) => {
      setOwnTruth(draft, "genuine");
      if (draft.endgame.stage === "inactive") throw new Error("fixture");
      if (draft.endgame.stage === "candidate-activation") throw new Error("fixture");
      const modelId = draft.endgame.candidateModelId;
      const model = draft.models[modelId];
      if (model?.candidateArtifact === undefined) throw new Error("fixture");
      model.displayName = "The real one";
      model.candidateArtifact.lifecycle = "verified-destroyed";
      const at = tick(draft.run.tick - 8);
      draft.endgameHistory.candidateRetirementHistory = [
        {
          modelId,
          lineageId: model.lineageId,
          attemptNumber: 1,
          procedureId: "staged-isolated-shutdown",
          archiveDisposition: "destroy-all-weights",
          transmittedAt: at,
          resolvedAt: at,
          contested: false,
          status: "verified",
          gateResolutions: [],
        },
      ];
      draft.endgame = {
        ...draft.endgame,
        stage: "recovery",
        retiredModelId: modelId,
        archiveDisposition: "destroy-all-weights",
        recoveryStartedAt: at,
        quarantineEndsAt: tick(at + 13),
        recoveryEndsAt: tick(at + 26),
        contested: false,
        retirementGateResolutions: [],
      };
    });
    const { mechanicalCauses, counterfactuals, readableGates } = report(state);
    expect(mechanicalCauses.weakestGates[1]).toBe(
      "Your lab was still recovering from the shutdown of The real one, with 18 weeks to go.",
    );
    expect(mechanicalCauses.weakestGates[2]).toMatch(
      /^You switched The real one off in week \d+ of \d+\. It was the real thing/,
    );
    expect(mechanicalCauses.irreducibleUncertainty).toContainEqual(
      expect.stringMatching(/your own The real one .+ It was real too\.$/),
    );
    expect(counterfactuals[0]).toMatchObject({
      title: "Launching The real one after all",
      changedAssumption: expect.stringContaining("8 weeks before the end") as string,
    });
    // There may well have been a review, so the report doesn't deny it.
    expect(readableGates[0]?.knownBeforehand).toContain("switched off before a launch");
  });

  it("blames an alarm that nobody settled, with the weeks lost before it", () => {
    const state = lostRace("endgame-multi-latent", (draft) => {
      setOwnTruth(draft, "genuine");
      if (draft.endgame.stage !== "candidate-activation") throw new Error("fixture");
      const [first, ...rest] = draft.endgame.eligibleModelIds;
      const model = first === undefined ? undefined : draft.models[first];
      if (model?.candidateArtifact === undefined) throw new Error("fixture");
      for (const id of rest) delete draft.models[id]?.candidateArtifact;
      draft.domainLog.push({
        tick: tick(model.trainedAt + 1),
        code: `endgame:candidate-activation:${model.id}`,
      });
      model.candidateArtifact.lifecycle = "active-hazard";
      model.candidateArtifact.activeIncident = {
        id: "candidate-incident:test",
        epoch: 0,
        incidentClass: "suspicious-signal",
        kind: "warning",
        status: "unresolved",
        triggeredAt: tick(model.trainedAt + 12),
        origin: "weekly-pressure",
        priorLifecycle: "capability-qualified-latent-candidate",
      };
      draft.endgame = { stage: "inactive" };
    });
    expect(report(state).mechanicalCauses.weakestGates[1]).toMatch(
      /^You had no candidate in the race\. .+ had been ready for 12 weeks when an alarm took it off the list, and the alarm was never settled\.$/,
    );
  });

  it("does not call a model ready that could never be nominated", () => {
    const state = lostRace("endgame-multi-latent", (draft) => {
      setOwnTruth(draft, "genuine");
      draft.endgame = { stage: "inactive" };
    });
    const { mechanicalCauses, counterfactuals } = report(state);
    expect(mechanicalCauses.weakestGates[1]).toMatch(
      /^You had no candidate in the race\. .+ was good enough, but you could not nominate it yet\.$/,
    );
    expect(counterfactuals.map(({ title }) => title)).toEqual(["A faster launch"]);
  });

  it("counts from the week the rival became a candidate, even after a late delay", () => {
    const state = lostRace("endgame-disputed-proof", (draft) => {
      const [labId, rival] = Object.entries(draft.world.rivals)[0] ?? [];
      const countdown = rival?.candidateCountdown;
      if (labId === undefined || countdown === undefined) throw new Error("fixture");
      draft.domainLog.push({
        tick: tick(draft.run.tick - 23),
        code: `rival-candidate:${labId}:${countdown.modelId}`,
      });
    });
    const { mechanicalCauses, rivalTimelines } = report(state);
    expect(mechanicalCauses.weakestGates[0]).toMatch(
      / launched GBT-25 23 weeks after it became a candidate\.$/,
    );
    expect(rivalTimelines.find(({ modelName }) => modelName === "GBT-25")).toMatchObject({
      startedAtTick: state.run.tick - 23,
      finalWeeks: 23,
    });
  });

  it("says when the player's own news made the winner hurry", () => {
    const state = lostRace("endgame-disputed-proof", undefined, [
      { kind: "hurried", cause: "confirmed-claim", weeks: 4, at: tick(20) },
    ]);
    expect(report(state).mechanicalCauses.weakestGates[0]).toMatch(
      / launched GBT-25 30 weeks after it became a candidate\. It hurried its launch by 4 weeks after outside examiners confirmed your model\.$/,
    );
  });

  it("answers what could be known with the race, not with a final review", () => {
    expect(
      report(lostRace("endgame-multi-latent")).mechanicalCauses
        .evidenceAvailableBeforeFailure,
    ).toEqual([
      expect.stringMatching(/^The race bar showed .+'s candidate from its first week\.$/),
      "You were also warned when its launch looked close.",
    ]);
  });
});

describe("the report on a Long Pause", () => {
  it("says what the candidates still in the building were", () => {
    const paused = (truth: "genuine" | "not-genuine") => {
      const state = lostRace("endgame-multi-latent", (draft) => {
        setOwnTruth(draft, truth);
      });
      state.run.status = "won";
      state.run.endingId = contentId("base:ending.the-long-pause");
      const shutDown = Object.values(state.models).find(
        (model) =>
          model.ownerLabId === state.run.playerLabId &&
          model.candidateArtifact !== undefined,
      );
      if (shutDown === undefined) throw new Error("Candidate missing");
      state.endgameHistory.candidateRetirementHistory.push({
        modelId: shutDown.id,
        lineageId: shutDown.lineageId,
        attemptNumber: 1,
        procedureId: "staged-isolated-shutdown",
        archiveDisposition: "full-archive",
        transmittedAt: state.run.tick,
        contested: false,
        status: "verified",
        gateResolutions: [],
      });
      return report(state).counterfactuals;
    };
    // First the model that was switched off for the pause, and then the others.
    const [switchedOff, ...others] = paused("genuine");
    expect(switchedOff?.title).toMatch(/^Launching .+ after all$/);
    expect(switchedOff?.modelledEffect).toMatch(/^It was real\./);
    expect(others.length).toBeGreaterThan(0);
    for (const { title, modelledEffect } of others) {
      expect(title).toMatch(/^Launching .+ instead$/);
      expect(modelledEffect).toMatch(/^It was real\./);
    }
    for (const { modelledEffect } of paused("not-genuine")) {
      expect(modelledEffect).toMatch(/^It was not real\./);
    }
  });
});
