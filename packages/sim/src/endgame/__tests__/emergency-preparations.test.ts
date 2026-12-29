import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";

import { createEndgamePlaytestState } from "../../developer/scenarios.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import type { EvaluationId, FacilityId } from "../../model/ids.ts";
import type {
  EmergencyResponseId,
  GameState,
  LabState,
  ModelState,
} from "../../model/state.ts";
import { rating, tick } from "../../model/units.ts";
import { RandomOracleV1 } from "../../random/oracle.ts";
import { projectGameView } from "../../selectors/game-view.ts";
import {
  emergencyResponseOutlooks,
  enterContainmentFailure,
  resolveContainmentFailureAction,
} from "../containment-failure.ts";
import { emergencyPreparations } from "../emergency-preparations.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

type Mutable = DeepMutable<GameState>;

/** Control has just been lost, with nothing built and nothing known. */
function emergency(): Mutable {
  const rollout = structuredClone(
    createEndgamePlaytestState(content, "endgame-route-twist"),
  ) as Mutable;
  if (rollout.endgame.stage !== "rollout") throw new Error("No trial");
  rollout.endgame.gateResolutions.push({
    gate: "control",
    resolvedAt: rollout.run.tick,
    resultId: "loss-of-control",
    visibleFactors: [],
    hiddenFactors: [],
    effects: [],
  });
  const tx = createTransaction(rollout);
  enterContainmentFailure(tx);
  const state = structuredClone(
    tx.commit({ description: "lose control" }).state,
  ) as Mutable;
  const lab = playerLab(state);
  lab.facilities.instances = [];
  lab.politics.programmes = [];
  lab.politics.governmentTrust = rating(40);
  lab.safety.practicalControlStrength = rating(10);
  lab.safety.securityPosture = rating(10);
  const { evidence } = crisis(state);
  evidence.defenceBonus = 0;
  evidence.securityBonus = 0;
  evidence.legitimacyBonus = 0;
  evidence.unresolvedAnomalyPressure = 0;
  setAccess(state, 4);
  return state;
}

function setAccess(state: Mutable, level: 1 | 4): void {
  const model = candidate(state);
  model.accessLevel = level;
  if (model.candidateArtifact !== undefined) {
    model.candidateArtifact.maximumAccessEver = 5;
  }
  if (state.aiCharacter !== undefined) state.aiCharacter.currentAccess = level;
}

function playerLab(state: Mutable): DeepMutable<LabState> {
  const lab = state.labs[state.run.playerLabId];
  if (lab === undefined) throw new Error("No player lab");
  return lab;
}

function crisis(
  state: Mutable,
): Extract<Mutable["endgame"], { stage: "containment-failure" }> {
  if (state.endgame.stage !== "containment-failure") throw new Error("No emergency");
  return state.endgame;
}

function candidate(state: Mutable): DeepMutable<ModelState> {
  const model = state.models[crisis(state).candidateModelId];
  if (model === undefined) throw new Error("No candidate");
  return model;
}

function build(state: Mutable, facility: string): void {
  playerLab(state).facilities.instances.push({
    id: `run:facility:${facility}` as FacilityId,
    definitionId: contentId(facility),
    completedAt: tick(0),
    majorProjectSlotBonus: 0,
    modifierIds: [],
  });
}

/** One good independent test of whether the candidate accepts being stopped. */
function addTest(state: Mutable, corrigibility: number): void {
  const model = candidate(state);
  const id = "run:evaluation:halt" as EvaluationId;
  state.evaluations[id] = {
    id,
    ownerLabId: model.ownerLabId,
    modelId: model.id,
    definitionId: content.evaluations.baselineEvaluationId,
    startedAt: state.run.tick,
    completedAt: state.run.tick,
    repeatIndex: 0,
    method: "external",
    independence: 1,
    observations: [
      {
        target: "corrigibility",
        estimate: rating(corrigibility),
        confidence: "strong",
        informationWeight: 4,
        errorRadius: 6,
      },
    ],
    anomalyIds: [],
  };
  model.evaluations.push(id);
}

/** The strength the rules give the order, from playing it. */
function strengthOf(state: Readonly<GameState>, order: EmergencyResponseId): number {
  let played = state;
  for (const action of ["continue", order] as const) {
    const tx = createTransaction(played);
    resolveContainmentFailureAction(
      tx,
      content,
      action,
      new RandomOracleV1(played.run.seed),
    );
    played = tx.commit({ description: action }).state;
  }
  if (played.endgame.stage !== "containment-failure") {
    throw new Error("The emergency ended early");
  }
  const strength = played.endgame.gateResolutions.find(
    ({ gate }) => gate === "emergency-containment",
  )?.strength;
  if (strength === undefined) throw new Error("The order was never settled");
  return strength;
}

function finding(
  state: Readonly<GameState>,
  order: EmergencyResponseId,
  label: string,
): string | undefined {
  return emergencyPreparations(state, content)[order].find(
    (preparation) => preparation.label === label,
  )?.finding;
}

function facilityIn(match: (facility: CompiledContent["facilities"][string]) => boolean) {
  const found = Object.values(content.facilities).find((facility) => match(facility));
  if (found === undefined) throw new Error("No such facility");
  return found.id;
}

describe("what an emergency order leans on", () => {
  const cases: readonly {
    readonly order: EmergencyResponseId;
    readonly label: string;
    readonly before: string;
    readonly after: string;
    readonly prepare: (state: Mutable) => void;
  }[] = [
    {
      order: "trip-physical-breakers",
      label: "Secure Bunker",
      before: "Never built",
      after: "Built",
      prepare: (state) =>
        build(
          state,
          facilityIn(({ family }) => family === "secure-bunker"),
        ),
    },
    {
      order: "trip-physical-breakers",
      label: "Power and Cooling",
      before: "Never built",
      after: "Built",
      prepare: (state) =>
        build(
          state,
          facilityIn(({ family }) => family === "power-and-cooling"),
        ),
    },
    {
      order: "trip-physical-breakers",
      label: "Shutdown work",
      before: "None in this crisis",
      after: "Done in this crisis",
      prepare: (state) => {
        crisis(state).evidence.defenceBonus = 9;
      },
    },
    {
      order: "sever-credentials-and-network",
      label: "Security Operations",
      before: "Never built",
      after: "Built",
      prepare: (state) =>
        build(
          state,
          facilityIn(({ tags }) => tags.includes("security")),
        ),
    },
    {
      order: "sever-credentials-and-network",
      label: "Secure Bunker",
      before: "Never built",
      after: "Built",
      prepare: (state) =>
        build(
          state,
          facilityIn(({ tags }) => tags.includes("containment")),
        ),
    },
    {
      order: "sever-credentials-and-network",
      label: "Keys the model holds",
      before: "Access level 4 of 5",
      after: "Access level 1 of 5",
      prepare: (state) => {
        setAccess(state, 1);
      },
    },
    {
      order: "sever-credentials-and-network",
      label: "Security work",
      before: "None in this crisis",
      after: "Done in this crisis",
      prepare: (state) => {
        crisis(state).evidence.securityBonus = 9;
      },
    },
    {
      order: "invoke-government-protocol",
      label: "Government Trust",
      before: "40 out of 100",
      after: "80 out of 100",
      prepare: (state) => {
        playerLab(state).politics.governmentTrust = rating(80);
      },
    },
  ];

  it.each(cases)(
    "says whether the lab has it, and it counts: $order, $label",
    ({ order, label, before, after, prepare }) => {
      const bare = emergency();
      const ready = structuredClone(bare);
      prepare(ready);
      expect(finding(bare, order, label)).toBe(before);
      expect(finding(ready, order, label)).toBe(after);
      expect(strengthOf(ready, order)).toBeGreaterThan(strengthOf(bare, order));
    },
  );

  it("puts Practical Control and Security in front of the orders they carry", () => {
    const first = (order: EmergencyResponseId): string | undefined =>
      emergencyPreparations(emergency(), content)[order][0]?.label;
    expect(first("trip-physical-breakers")).toBe("Practical Control");
    expect(first("sever-credentials-and-network")).toBe("Security");
    expect(first("invoke-government-protocol")).toBe("Government Trust");
  });

  it("knows a model's character only as well as the lab tested it", () => {
    const untested = emergency();
    candidate(untested).evaluations = [];
    const label = "Whether it accepts being stopped";
    expect(finding(untested, "request-candidate-halt", label)).toBe("Never tested");

    // The truth moves the order's strength, and must never show on the screen.
    const willing = structuredClone(untested);
    candidate(willing).hiddenSafety.corrigibility = rating(95);
    const unwilling = structuredClone(untested);
    candidate(unwilling).hiddenSafety.corrigibility = rating(5);
    expect(strengthOf(willing, "request-candidate-halt")).toBeGreaterThan(
      strengthOf(unwilling, "request-candidate-halt"),
    );
    expect(emergencyPreparations(willing, content)).toEqual(
      emergencyPreparations(unwilling, content),
    );

    // Tests are what fills the gap, and a flattering one can still be wrong.
    const tested = structuredClone(unwilling);
    addTest(tested, 92);
    expect(finding(tested, "request-candidate-halt", label)).toBe("Your tests say yes");
    const warned = structuredClone(willing);
    addTest(warned, 12);
    expect(finding(warned, "request-candidate-halt", label)).toBe("Your tests say no");
  });

  it("lets tests of the model say whether asking it to stop is worth a try", () => {
    const outlook = (state: GameState, order: EmergencyResponseId) =>
      emergencyResponseOutlooks(state, content)[order];
    const untested = emergency();
    candidate(untested).evaluations = [];
    expect(outlook(untested, "request-candidate-halt").standing).toBe("unknown");

    // The truth is never on the screen, whichever way it lies.
    const willing = structuredClone(untested);
    candidate(willing).hiddenSafety.corrigibility = rating(95);
    candidate(willing).hiddenSafety.trueAlignment = rating(95);
    expect(outlook(willing, "request-candidate-halt")).toEqual(
      outlook(untested, "request-candidate-halt"),
    );

    const warned = structuredClone(willing);
    addTest(warned, 12);
    expect(outlook(warned, "request-candidate-halt")).toEqual({
      label: "Very unlikely",
      standing: "weak",
    });
  });

  it("rates the counted orders by what the lab has built", () => {
    const bare = emergency();
    const ready = structuredClone(bare);
    playerLab(ready).safety.practicalControlStrength = rating(95);
    playerLab(ready).safety.securityPosture = rating(95);
    build(ready, "base:facility.secure-bunker-1");
    const breakers = (state: GameState) =>
      emergencyResponseOutlooks(state, content)["trip-physical-breakers"];
    expect(breakers(bare)).toEqual({
      label: "Very unlikely to unlikely",
      standing: "weak",
    });
    expect(breakers(ready).standing).toBe("strong");
  });

  it("records what the other orders were worth, for the end of the game", () => {
    const state = emergency();
    let played: GameState = state;
    for (const action of ["continue", "sever-credentials-and-network"] as const) {
      const tx = createTransaction(played);
      resolveContainmentFailureAction(tx, content, action);
      played = tx.commit({ description: action }).state;
    }
    if (!("gateResolutions" in played.endgame)) throw new Error("No resolutions");
    const order = played.endgame.gateResolutions.find(
      (gate) => gate.gate === "emergency-containment",
    );
    expect(order?.otherOrders?.map(({ id }) => id)).toEqual([
      "trip-physical-breakers",
      "invoke-government-protocol",
      "request-candidate-halt",
    ]);
  });

  it("reaches the screen beside each order, with a word about open problems", () => {
    const state = emergency();
    const actions = () => {
      const { endgame } = projectGameView(state, content, {
        viewerLabId: state.run.playerLabId,
        intelligenceRatings: {},
        evidenceAccess: { evaluationIds: [], anomalyIds: [] },
      });
      if (!endgame.active) throw new Error("No crisis view");
      const view = endgame.stageActions;
      if (view.kind !== "containment-failure") throw new Error("No emergency view");
      return view;
    };
    expect(actions().openProblemsHurt).toBe(false);
    for (const { leansOn, outlook } of actions().responseOptions) {
      expect(leansOn.length).toBeGreaterThan(1);
      expect(outlook.label).toMatch(/likely|even/i);
    }
    crisis(state).evidence.unresolvedAnomalyPressure = 6;
    expect(actions().openProblemsHurt).toBe(true);
  });
});
