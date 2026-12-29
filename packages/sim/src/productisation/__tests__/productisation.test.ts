import { describe, expect, it } from "vitest";

import {
  contentId,
  validateCompiledContent,
  type CompiledContent,
} from "@neolab/content-schema";

import rawBundle from "../../../../content/generated/content.bundle.json";
import { createNewGame } from "../../engine/create-new-game.ts";
import { applyEffect } from "../../engine/effect-executor.ts";
import type { DeepMutable } from "../../engine/draft.ts";
import { createTransaction } from "../../engine/transaction.ts";
import { eraCashMultiplier, roundCash } from "../../events/event-cash.ts";
import { addBaselineModelsForTest } from "../../model/fixture.ts";
import type { GameState } from "../../model/state.ts";
import { rating } from "../../model/units.ts";
import { seed128 } from "../../random/seed.ts";
import {
  completeProductisation,
  labLaunchExperience,
  quoteProductisation,
  startProductisation,
} from "../productisation.ts";

const content: CompiledContent = validateCompiledContent(rawBundle);

function newState(): GameState {
  return addBaselineModelsForTest(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: contentId("base:difficulty.standard"),
        leaderId: contentId("base:leader.sam-altmann"),
        mandateId: contentId("base:mandate.build-the-science"),
      },
      content,
    ),
    content,
  );
}

describe("productisation cost", () => {
  it("charges the authored cost in the opening era and scales it with GPU prices", () => {
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) {
      throw new Error("productisation cost fixture missing");
    }
    const hardenedCost = () =>
      quoteProductisation(state, content, { labId: lab.id, modelId, mode: "hardened" })
        .cashCostMillions;
    const authored = content.deployment.productisation.hardened.cashCostMillions;
    expect(hardenedCost()).toBe(authored);

    state.world.currentGpuGenerationId = contentId("base:gpu.ampere");
    expect(hardenedCost()).toBe(roundCash(authored * eraCashMultiplier(state, content)));
    expect(hardenedCost()).toBeGreaterThan(authored * 10);
  });
});

describe("productisation duration modifiers", () => {
  it("completes safely when a hot-reloaded tab still holds the previous recipe shape", () => {
    const state = newState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) {
      throw new Error("baseline productisation fixture missing");
    }

    const startTx = createTransaction(state);
    const projectId = startProductisation(startTx, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    const started = startTx.commit({ description: "start productisation" }).state;
    const readyTx = createTransaction(started);
    readyTx.update((draft) => {
      const project = draft.projects[projectId];
      if (project === undefined) throw new Error("productisation project missing");
      project.status = "active";
      project.startedAt = draft.run.tick;
      project.progress = 1;
    });
    const ready = readyTx.commit({ description: "ready productisation" }).state;

    const staleContent = structuredClone(content);
    const staleRecipe = staleContent.deployment.productisation
      .normal as unknown as Record<string, unknown>;
    staleRecipe["productQualityTowardEngineering"] =
      staleRecipe["productQualityTowardTarget"];
    staleRecipe["reliabilityTowardEngineering"] = staleRecipe["reliabilityTowardTarget"];
    delete staleRecipe["productQualityTowardTarget"];
    delete staleRecipe["reliabilityTowardTarget"];

    const completionTx = createTransaction(ready);
    completeProductisation(completionTx, staleContent, projectId);
    const completed = completionTx.commit({
      description: "complete productisation",
    }).state;
    expect(completed.models[modelId]?.productQuality).toBeGreaterThan(
      state.models[modelId]?.productQuality ?? 0,
    );
    expect(completed.models[modelId]?.reliability).toBeGreaterThan(
      state.models[modelId]?.reliability ?? 0,
    );
  });

  it("turns capability, optimisation research and launch experience into stronger releases", () => {
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (lab === undefined || model === undefined) {
      throw new Error("release progression fixture missing");
    }

    const opening = quoteProductisation(state, content, {
      labId: lab.id,
      modelId: model.id,
      mode: "normal",
    });
    const optimisation = lab.research.domains["base:domain.optimisation-scaling"];
    if (optimisation === undefined) throw new Error("optimisation fixture missing");
    optimisation.level = rating(80);
    if (model.measuredCapability === undefined) {
      throw new Error("measured capability fixture missing");
    }
    for (const attribute of Object.keys(model.trueCapability) as Array<
      keyof typeof model.trueCapability
    >) {
      model.trueCapability[attribute] = rating(88);
    }
    model.measuredCapability.frontierCapability = rating(88);
    model.deployment.productisationRuns.normal = 20;
    model.flags["training:posture"] = "conservative";

    const experienced = quoteProductisation(state, content, {
      labId: lab.id,
      modelId: model.id,
      mode: "hardened",
    });

    expect(experienced.productQualityEstimate).toBeGreaterThan(
      opening.productQualityEstimate,
    );
    expect(experienced.reliabilityEstimate).toBeGreaterThan(opening.reliabilityEstimate);
    expect(experienced.productQualityEstimate).toBeGreaterThanOrEqual(75);
    expect(experienced.reliabilityEstimate).toBeGreaterThanOrEqual(75);
    expect(experienced.engineeringBreakdown?.frontierCapability).toBeCloseTo(88, 8);
    expect(experienced.engineeringBreakdown).toMatchObject({
      optimisationResearch: 80,
      launchExperience: 20,
      maximumLaunchExperience: 20,
      trainingPosture: "conservative",
    });
  });

  it("builds launch experience gradually across twenty completed launches", () => {
    const state = structuredClone(newState()) as DeepMutable<GameState>;
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    const model = modelId === undefined ? undefined : state.models[modelId];
    if (lab === undefined || model === undefined) {
      throw new Error("launch-experience fixture missing");
    }

    model.deployment.productisationRuns.normal = 5;
    const fiveLaunches = quoteProductisation(state, content, {
      labId: lab.id,
      modelId: model.id,
      mode: "normal",
    });
    model.deployment.productisationRuns.normal = 20;
    const twentyLaunches = quoteProductisation(state, content, {
      labId: lab.id,
      modelId: model.id,
      mode: "normal",
    });
    model.deployment.productisationRuns.normal = 25;

    expect(fiveLaunches.engineeringBreakdown?.launchExperience).toBe(5);
    expect(twentyLaunches.engineeringBreakdown?.launchExperience).toBe(20);
    expect(twentyLaunches.productQualityEstimate).toBeGreaterThan(
      fiveLaunches.productQualityEstimate,
    );
    expect(twentyLaunches.reliabilityEstimate).toBeGreaterThan(
      fiveLaunches.reliabilityEstimate,
    );
    expect(labLaunchExperience(state, lab.id)).toBe(20);
  });

  it("makes hardened engineering meaningfully stronger than normal and rush", () => {
    const state = newState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) {
      throw new Error("release posture fixture missing");
    }
    const quote = (mode: "normal" | "hardened" | "rush") =>
      quoteProductisation(state, content, { labId: lab.id, modelId, mode });

    expect(quote("hardened").productQualityEstimate).toBeGreaterThan(
      quote("normal").productQualityEstimate,
    );
    expect(quote("normal").productQualityEstimate).toBeGreaterThan(
      quote("rush").productQualityEstimate,
    );
    expect(quote("hardened").reliabilityEstimate).toBeGreaterThan(
      quote("normal").reliabilityEstimate,
    );
    expect(quote("normal").reliabilityEstimate).toBeGreaterThan(
      quote("rush").reliabilityEstimate,
    );
  });

  it("applies recurring modifiers to every authorised productisation project", () => {
    const state = newState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) {
      throw new Error("baseline productisation fixture missing");
    }

    const modifierTx = createTransaction(state);
    applyEffect(
      modifierTx,
      {
        kind: "add-modifier",
        target: "lab.product.durationWeeks",
        operation: "multiply",
        value: 0.5,
      },
      { kind: "researcher", id: "test:recurring-product-instinct" },
    );
    const modified = modifierTx.commit({
      description: "recurring product modifier",
    }).state;

    const first = quoteProductisation(modified, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    expect(first.durationWeeks).toBe(2);
    expect(first.blockers).toEqual([]);

    const startTx = createTransaction(modified);
    startProductisation(startTx, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    const started = startTx.commit({ description: "first productisation" }).state;

    const second = quoteProductisation(started, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    expect(second.durationWeeks).toBe(2);
  });

  it("applies first-project modifiers to exactly the first authorisation", () => {
    const state = newState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) {
      throw new Error("baseline productisation fixture missing");
    }

    const modifierTx = createTransaction(state);
    applyEffect(
      modifierTx,
      {
        kind: "add-modifier",
        target: "lab.product.firstProject.durationWeeks",
        operation: "multiply",
        value: 0.5,
      },
      { kind: "researcher", id: "test:first-product-instinct" },
    );
    const modified = modifierTx.commit({ description: "first product modifier" }).state;

    const first = quoteProductisation(modified, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    expect(first.durationWeeks).toBe(2);
    expect(first.blockers).toEqual([]);

    const startTx = createTransaction(modified);
    const firstProjectId = startProductisation(startTx, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    const started = startTx.commit({ description: "first productisation" }).state;
    expect(started.projects[firstProjectId]?.expectedDurationWeeks).toBe(2);

    const second = quoteProductisation(started, content, {
      labId: lab.id,
      modelId,
      mode: "normal",
    });
    expect(second.durationWeeks).toBe(4);
  });
});

describe("effects on launch time", () => {
  /** Every effect in the content that names one of the launch-time targets. */
  function launchTimeEffects(
    value: unknown,
    path = "",
  ): { readonly path: string; readonly operation: unknown; readonly value: unknown }[] {
    if (typeof value !== "object" || value === null) return [];
    const own =
      "target" in value &&
      typeof value.target === "string" &&
      /^lab\.product\.(?:firstProject\.)?durationWeeks$/.test(value.target)
        ? [
            {
              path,
              operation: "operation" in value ? value.operation : undefined,
              value: "value" in value ? value.value : undefined,
            },
          ]
        : [];
    return [
      ...own,
      ...Object.entries(value).flatMap(([key, child]) =>
        launchTimeEffects(child, `${path}/${key}`),
      ),
    ];
  }

  it("counts in whole weeks, because a share of a few weeks rounds away", () => {
    const effects = launchTimeEffects(rawBundle);
    expect(effects.length).toBeGreaterThan(20);
    expect(
      effects.filter(
        ({ operation, value }) =>
          operation !== "add" || !Number.isInteger(value) || value === 0,
      ),
    ).toEqual([]);
  });

  it("makes every kind of launch take the week longer that it promises", () => {
    const state = newState();
    const lab = state.labs[state.run.playerLabId];
    const modelId = lab?.models.currentModelId;
    if (lab === undefined || modelId === undefined) {
      throw new Error("launch time fixture missing");
    }
    const tx = createTransaction(state);
    applyEffect(
      tx,
      {
        kind: "add-modifier",
        target: "lab.product.durationWeeks",
        operation: "add",
        value: 1,
        durationWeeks: 52,
      },
      { kind: "event", id: "test:licence" },
    );
    const slowed = tx.commit({ description: "a licence" }).state;
    for (const mode of ["rush", "normal", "hardened"] as const) {
      const request = { labId: lab.id, modelId, mode };
      expect(quoteProductisation(slowed, content, request).durationWeeks).toBe(
        quoteProductisation(state, content, request).durationWeeks + 1,
      );
    }
  });
});
