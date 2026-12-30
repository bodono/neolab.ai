import { describe, expect, it } from "vitest";

import { loadCompiledContent } from "@neolab/content";
import {
  createNewGame,
  seed128,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import { buildAdvisoryRecommendations } from "./advisory-board.tsx";

type LabMaturity = NonNullable<GameView["meta"]["labMaturity"]>;

const content = loadCompiledContent();

function firstId<T>(record: Readonly<Record<string, T>>, label: string): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error(`No ${label} content is available`);
  return id;
}

function viewWithAnomaly(): GameView {
  const state = withBaselineModels(
    createNewGame(
      {
        seed: seed128("0123456789abcdef0123456789abcdef"),
        difficultyId: firstId(
          content.difficulties,
          "difficulty",
        ) as NewGameConfig["difficultyId"],
        leaderId: firstId(content.leaders, "leader") as NewGameConfig["leaderId"],
        mandateId: firstId(content.mandates, "mandate") as NewGameConfig["mandateId"],
      },
      content,
    ),
    content,
  );
  const runtime = new BrowserGameRuntime(state, content, {
    scheduler: {
      now: () => 0,
      requestFrame: () => 1,
      cancelFrame: () => undefined,
    },
  });
  const view = runtime.getView();
  return {
    ...view,
    models: {
      ...view.models,
      cards: view.models.cards.map((model) =>
        model.modelId === view.models.currentModelId
          ? {
              ...model,
              anomalies: [
                {
                  anomalyId: "anomaly:test",
                  sourceEvaluationId: "evaluation:test",
                  underlyingCase: "alignment" as const,
                  heldByCrisis: false,
                  shelved: false,
                  observationCount: 1,
                  createdAtTick: view.meta.tick,
                  observedSeverity: 80,
                  severityLabel: "Critical" as const,
                  status: "unresolved" as const,
                  investigationAttempts: 0,
                  dismissalAlreadyCounted: false,
                  followUpJustFinished: false,
                  actionQuote: {
                    cashCostMillions: 50,
                    auraCost: 36,
                    durationWeeks: 8,
                    majorProjectSlots: 1,
                    mitigationControlBonus: 5,
                    mitigationSecurityBonus: 5,
                    mitigationRoom: { control: 40, security: 40 },
                  },
                },
              ],
            }
          : model,
      ),
    },
  };
}

describe("advisory board navigation", () => {
  it("never sends a guided lab to a page that is still closed", () => {
    const base = viewWithAnomaly();
    const destinations = (visibleSections: LabMaturity["visibleSections"]) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          meta: {
            ...base.meta,
            // Only the pages matter here.
            labMaturity: {
              visibleSections,
              features: [] as const,
            } as unknown as LabMaturity,
          },
        },
        true,
      ).map(({ destination }) => destination);
    expect(destinations(["overview", "compute", "models", "evaluations"])).toContain(
      "evaluations",
    );
    const early = destinations(["overview", "compute"]);
    expect(early.length).toBeGreaterThan(0);
    for (const page of ["evaluations", "models", "research", "people", "world", "agi"]) {
      expect(early).not.toContain(page);
    }
  });

  it("says when one kind of research has nothing left to find", () => {
    const base = viewWithAnomaly();
    const advice = (
      capabilityLevel: number,
      safetyLevel: number,
      capabilityBasisPoints: number,
    ) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          compute: {
            ...base.compute,
            allocation: {
              ...base.compute.allocation,
              capabilities: {
                ...base.compute.allocation.capabilities,
                basisPoints: capabilityBasisPoints,
              },
            },
          },
          research: {
            ...base.research,
            capabilityDomains: base.research.capabilityDomains.map((programme) => ({
              ...programme,
              level: capabilityLevel,
            })),
            safetyPrograms: base.research.safetyPrograms.map((programme) => ({
              ...programme,
              level: safetyLevel,
            })),
          },
        },
        true,
      ).find((item) => item.id === "finished-research");
    expect(advice(99, 75, 7_000)).toBeUndefined();
    expect(advice(100, 75, 7_000)?.title).toBe(
      "There is no capability research left to do",
    );
    expect(advice(100, 75, 7_000)?.reason).toContain("70% of research compute");
    expect(advice(100, 75, 0)).toBeUndefined();
    expect(advice(80, 100, 7_000)?.reason).toContain("30% of research compute");
    expect(advice(100, 100, 7_000)).toBeUndefined();
  });

  it("has an answer for a lab below $0 that no investor can help in time", () => {
    const base = viewWithAnomaly();
    const [bridge] = base.fundraising.campaigns;
    if (bridge === undefined) throw new Error("No funding round is available");
    const advice = (
      round: Partial<typeof bridge>,
      sellablePhysicalGpus: number,
      spendable = 90,
    ) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          topBar: { ...base.topBar, aura: { ...base.topBar.aura, spendable } },
          compute: {
            ...base.compute,
            sellablePhysicalGpus,
            sellableValueMillions: sellablePhysicalGpus / 10,
          },
          market: { ...base.market, unservedRevenueMillionsPerCycle: 0 },
          fundraising: {
            ...base.fundraising,
            campaigns: [{ ...bridge, auraCost: 6, available: false, ...round }],
          },
          finance: {
            ...base.finance,
            balanceMillions: -20,
            netMillionsPerCycle: -8,
            runway: { ...base.finance.runway, band: "critical" },
            insolvencyClock: {
              ...base.finance.insolvencyClock,
              active: true,
              remainingWeeks: 41,
            },
          },
        },
        true,
      ).filter(({ id }) => id === "fundraise" || id === "money-without-investors");
    expect(advice({ available: true }, 1_000).map(({ id }) => id)).toEqual(["fundraise"]);
    const [short] = advice({}, 1_000, 3);
    expect(short?.title).toBe(
      "Nobody else can pay the bills, and there are 41 weeks left",
    );
    expect(short?.reason).toContain("costs 6 Aura and the lab has 3");
    expect(short?.destination).toBe("buy-compute");
    expect(short?.reason).toContain("Selling every free GPU would bring in $100M");
    // Forty old GPUs would cover half of one month, and leave the lab without them.
    expect(advice({}, 40, 3)[0]?.destination).not.toBe("buy-compute");
    // A round that ends after the bankruptcy is no help either.
    const [late] = advice({ available: true, bankruptcyFirstInWeeks: 2 }, 0);
    expect(late?.id).toBe("money-without-investors");
    expect(late?.destination).toBe("running-work");
    expect(late?.reason).toContain("called off for a refund");
  });

  it("tells a lab in the red to serve its customers before it looks for investors", () => {
    const base = viewWithAnomaly();
    const cfo = (unservedRevenueMillionsPerCycle: number) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          models: { ...base.models, commercialModelId: base.models.currentModelId! },
          market: {
            ...base.market,
            unmetTeraflops: 10,
            unservedRevenueMillionsPerCycle,
            servingDemandCap: {
              ...base.market.servingDemandCap,
              maximumPhysicalGpus: 500,
              fleetPhysicalGpus: 1_000,
            },
          },
          compute: {
            ...base.compute,
            allocation: {
              ...base.compute.allocation,
              serving: { ...base.compute.allocation.serving, basisPoints: 0 },
            },
          },
          finance: {
            ...base.finance,
            balanceMillions: -20,
            outgoingsMillionsPerCycle: 8,
            runway: { ...base.finance.runway, band: "critical", isInfinite: false },
            insolvencyClock: { ...base.finance.insolvencyClock, active: true },
          },
        },
        true,
      )
        .filter(({ adviser }) => adviser === "CFO")
        .sort((left, right) => right.score - left.score)[0];
    expect(cfo(1.87)).toMatchObject({ id: "serve-demand", destination: "compute" });
    expect(cfo(1.87)?.reason).toContain("$1.87M more every 4 weeks");
    // A few thousand dollars would not save anybody.
    expect(cfo(0.02)?.id).not.toBe("serve-demand");
  });

  it("hurries only a lab that needs the money to serve more customers", () => {
    const base = viewWithAnomaly();
    const fleet = base.compute.totalPhysicalGpus;
    const advice = (isInfinite: boolean) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          models: { ...base.models, commercialModelId: base.models.currentModelId! },
          finance: {
            ...base.finance,
            runway: { ...base.finance.runway, isInfinite },
          },
          market: {
            ...base.market,
            unmetTeraflops: 5,
            servingDemandCap: {
              ...base.market.servingDemandCap,
              maximumPhysicalGpus: fleet,
              fleetPhysicalGpus: fleet,
            },
          },
        },
        true,
      ).find(({ id }) => id === "serve-demand");
    expect(advice(false)?.urgency).toBe("now");
    expect(advice(true)?.urgency).toBe("next");
    expect(advice(true)?.reason).toContain("already earns more than it spends");
  });

  it("says so first when research has no GPUs, and asks for none for customers", () => {
    const base = viewWithAnomaly();
    const fleet = base.compute.totalPhysicalGpus;
    const advice = (customers: number, projects: number) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          models: {
            ...base.models,
            commercialModelId: base.models.currentModelId!,
          },
          market: {
            ...base.market,
            unmetTeraflops: 5,
            servingDemandCap: {
              ...base.market.servingDemandCap,
              maximumPhysicalGpus: fleet,
              fleetPhysicalGpus: fleet,
            },
          },
          compute: {
            ...base.compute,
            reservedPhysicalGpus: projects,
            allocation: {
              ...base.compute.allocation,
              serving: {
                ...base.compute.allocation.serving,
                basisPoints: 7_000,
                physicalGpusPerWeek: customers,
              },
              research: {
                ...base.compute.allocation.research,
                physicalGpusPerWeek: fleet - customers - projects,
              },
            },
          },
        },
        true,
      ).map(({ id }) => id);
    expect(advice(fleet / 2, 0)).toContain("serve-demand");
    expect(advice(fleet / 2, 0)).not.toContain("research-stopped");
    expect(advice(fleet / 2, fleet / 2)).toContain("research-stopped");
    expect(advice(fleet / 2, fleet / 2)).not.toContain("serve-demand");
  });

  it("mentions public programmes only when the lab would hardly miss the money", () => {
    const base = viewWithAnomaly();
    const suggested = (balanceMillions: number): boolean => {
      const [first, ...others] = base.prosperity.programmes;
      if (first === undefined) throw new Error("no programmes");
      const view: GameView = {
        ...base,
        finance: { ...base.finance, balanceMillions },
        prosperity: {
          ...base.prosperity,
          publicWorksOpen: true,
          programmes: [
            { ...first, publicWorks: { steps: first.publicWorks.steps } },
            ...others,
          ],
        },
        // A quiet week: customers are served, nobody to assign or hire, nothing to build.
        market: {
          ...base.market,
          servingDemandCap: { ...base.market.servingDemandCap, maximumPhysicalGpus: 0 },
        },
        facilities: { ...base.facilities, catalogue: [] },
        people: {
          ...base.people,
          roster: [],
          slots: { ...base.people.slots, vacant: 0 },
        },
        models: {
          ...base.models,
          cards: base.models.cards.map((model) => ({ ...model, anomalies: [] })),
        },
      };
      return buildAdvisoryRecommendations(view, true).some(
        (item) => item.id === "public-programmes" && item.destination === "world",
      );
    };
    expect(suggested(99_999)).toBe(false);
    expect(suggested(100_000)).toBe(true);
  });

  it("asks to assign a star only while some programme has room for one", () => {
    const base = viewWithAnomaly();
    const programmes = [
      ...base.research.capabilityDomains,
      ...base.research.safetyPrograms,
    ];
    const advised = (led: number): boolean => {
      const [person] = base.people.roster;
      const roster = [
        { ...person, researcherId: "star:idle", displayName: "A Star" },
        ...programmes.slice(0, led).map(({ programId }) => ({
          ...person,
          researcherId: `star:${programId}`,
          assignment: { targetId: programId },
        })),
      ] as unknown as GameView["people"]["roster"];
      return buildAdvisoryRecommendations(
        {
          ...base,
          people: { ...base.people, roster },
          models: {
            ...base.models,
            cards: base.models.cards.map((model) => ({ ...model, anomalies: [] })),
          },
        },
        true,
      ).some(({ id }) => id === "assign-researcher:star:idle");
    };
    expect(advised(programmes.length - 1)).toBe(true);
    expect(advised(programmes.length)).toBe(false);
  });

  it("reminds the lab of an alarm that nobody has looked into", () => {
    const base = viewWithAnomaly();
    const advice = (signal: object, extra: object = {}) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          models: {
            ...base.models,
            candidateCustody: {
              ...base.models.candidateCustody,
              artifacts: [
                {
                  modelId: "model:old",
                  displayName: "Gronk-31",
                  gone: false,
                  ...signal,
                  ...extra,
                },
              ] as unknown as GameView["models"]["candidateCustody"]["artifacts"],
            },
          },
        },
        true,
      ).find(({ id }) => id === "custody-alarm");
    const wentOff = (weeksAgo: number) => ({
      activeSignal: { triggeredAtTick: base.meta.tick - weeksAgo },
    });
    expect(advice(wentOff(74))?.title).toBe(
      "Nobody has looked into the alarm about Gronk-31",
    );
    expect(advice(wentOff(74))?.reason).toContain("74 weeks ago");
    expect(advice(wentOff(0))?.reason).toContain("a moment ago");
    expect(advice({})).toBeUndefined();
    expect(advice(wentOff(3), { gone: true })).toBeUndefined();
  });

  it("mentions hurrying a big building only when the money would hardly be missed", () => {
    const base = viewWithAnomaly();
    const advice = (cash: number, blocker?: string): string | undefined =>
      buildAdvisoryRecommendations(
        {
          ...base,
          finance: { ...base.finance, balanceMillions: cash },
          market: {
            ...base.market,
            servingDemandCap: { ...base.market.servingDemandCap, maximumPhysicalGpus: 0 },
          },
          people: {
            ...base.people,
            roster: [],
            slots: { ...base.people.slots, vacant: 0 },
          },
          facilities: {
            ...base.facilities,
            catalogue: [],
            projects: [
              {
                displayName: "Time Sphere",
                kind: "construction",
                status: "active",
                roundTheClock: {
                  on: false,
                  costMillions: 65_000,
                  weeksSaved: 13,
                  weeksLeftAfter: 39,
                  controlCost: 3,
                  ...(blocker === undefined ? {} : { blocker }),
                },
              } as unknown as GameView["facilities"]["projects"][number],
            ],
          },
          models: {
            ...base.models,
            cards: base.models.cards.map((model) => ({ ...model, anomalies: [] })),
          },
        },
        true,
      ).find(({ id }) => id === "build-round-the-clock")?.reason;
    expect(advice(200_000)).toBeUndefined();
    expect(advice(1_700_000, "There are no checks left to skip")).toBeUndefined();
    expect(advice(1_700_000)).toContain("13 weeks sooner, for $65B");
  });

  it("suggests a first safety test until one has been run or is under way", () => {
    const base = viewWithAnomaly();
    const view: GameView = {
      ...base,
      models: {
        ...base.models,
        cards: base.models.cards.map((model) => ({ ...model, anomalies: [] })),
      },
    };
    const model = view.models.cards.find(
      ({ modelId }) => modelId === view.models.currentModelId,
    );
    if (model === undefined) throw new Error("no current model");
    const suggested = (shown: GameView): boolean =>
      buildAdvisoryRecommendations(shown, true).some(
        (item) => item.id === "test-model" && item.destination === "evaluations",
      );
    const withReports = (programmes: readonly string[]): GameView => ({
      ...view,
      models: {
        ...view.models,
        cards: view.models.cards.map((card) =>
          card.modelId === model.modelId
            ? {
                ...card,
                evaluations: programmes.map(
                  (programme) => ({ programme }) as (typeof card.evaluations)[number],
                ),
              }
            : card,
        ),
      },
    });
    expect(suggested(withReports(["baseline"]))).toBe(true);
    expect(suggested(withReports(["baseline", "internal"]))).toBe(false);
    const testing = {
      ...withReports(["baseline"]),
      facilities: {
        ...view.facilities,
        projects: [
          { kind: "evaluation", status: "active" },
        ] as unknown as GameView["facilities"]["projects"],
      },
    };
    expect(suggested(testing)).toBe(false);
  });

  it("points out an AGI work that could begin today", () => {
    const base = viewWithAnomaly();
    const { candidateProgramme } = base.models;
    const withWork = (status: "locked" | "available", blockers: readonly string[]) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          models: {
            ...base.models,
            candidateProgramme: {
              ...candidateProgramme,
              components: candidateProgramme.components.map((component, index) =>
                index === 1
                  ? { ...component, status, blockers }
                  : { ...component, status: "locked", blockers: ["Not yet"] },
              ),
            },
          },
        },
        true,
      ).find((item) => item.destination === "agi");
    expect(withWork("locked", ["Requires a building"])).toBeUndefined();
    expect(withWork("available", ["Not enough cash"])).toBeUndefined();
    const name = candidateProgramme.components[1]?.displayName;
    expect(withWork("available", [])?.title).toBe(`${String(name)} can begin`);
  });

  it("asks about a warning only while it waits for the player", () => {
    const base = viewWithAnomaly();
    const advice = (
      status: "unresolved" | "investigating" | "confirmed" | "mitigating",
    ) =>
      buildAdvisoryRecommendations(
        {
          ...base,
          models: {
            ...base.models,
            cards: base.models.cards.map((model) => ({
              ...model,
              anomalies: model.anomalies.map((anomaly) => ({ ...anomaly, status })),
            })),
          },
        },
        true,
      ).find((item) => item.id === "investigate-anomalies");
    expect(advice("unresolved")?.title).toMatch(
      /^A warning about .+ is waiting for you$/,
    );
    expect(advice("investigating")).toBeUndefined();
    expect(advice("mitigating")).toBeUndefined();
    expect(advice("confirmed")?.title).toMatch(/was real, and nobody is repairing it$/);
    expect(advice("confirmed")?.reason).toContain("What it wants is not quite");
  });

  it("routes the Open evaluations recommendation to the evaluations workspace", () => {
    const recommendation = buildAdvisoryRecommendations(viewWithAnomaly(), true).find(
      (item) => item.id === "investigate-anomalies",
    );

    expect(recommendation).toMatchObject({
      actionLabel: "Open evaluations",
      destination: "evaluations",
    });
  });

  it("asks for a new model, not a launch, when the only weights were destroyed", () => {
    const view = viewWithAnomaly();
    const { currentModelId: _gone, ...models } = view.models;
    const recommendations = buildAdvisoryRecommendations(
      {
        ...view,
        models: {
          ...models,
          cards: models.cards.map((card) => ({
            ...card,
            isCurrentModel: false,
            retiredAs: "destroyed",
          })),
        },
      },
      true,
    );
    expect(recommendations.find((item) => item.id === "first-model")?.title).toBe(
      `Train a new ${view.identity.aiName} model`,
    );
    expect(
      recommendations.filter((item) =>
        ["productise-model", "deploy-model", "investigate-anomalies"].includes(item.id),
      ),
    ).toEqual([]);
  });

  it("asks for the promised test before a launch, and never for a worse product", () => {
    const base = viewWithAnomaly();
    const [current] = base.models.cards.filter(
      ({ modelId }) => modelId === base.models.currentModelId,
    );
    if (current === undefined) throw new Error("No current model");
    const ids = (options: { readonly promise?: string; readonly onSaleFc?: number }) => {
      const fresh = {
        ...current,
        anomalies: [],
        deployment: {
          ...current.deployment,
          productisationRuns: {} as never,
          ...(options.promise === undefined
            ? {}
            : { launchPromiseWarning: options.promise }),
        },
      };
      const onSale = {
        ...current,
        modelId: "model:on-sale",
        frontierCapabilityEstimate: options.onSaleFc ?? 0,
      };
      return buildAdvisoryRecommendations(
        {
          ...base,
          models: {
            ...base.models,
            commercialModelId: "model:on-sale",
            cards: [fresh, onSale],
          },
        },
        true,
      ).map(({ id }) => id);
    };
    expect(ids({})).toContain("productise-model");
    const promised = ids({ promise: "Launching now breaks your promise." });
    expect(promised).toContain("test-before-launch");
    expect(promised).not.toContain("productise-model");
    const worse = ids({ onSaleFc: current.frontierCapabilityEstimate + 1 });
    expect(worse).not.toContain("productise-model");
    expect(worse).not.toContain("deploy-model");
  });

  it("does not advise selling a model that may be superintelligence", () => {
    const withProduct = viewWithAnomaly();
    const modelId = withProduct.models.currentModelId;
    const view: GameView = {
      ...withProduct,
      models: {
        ...withProduct.models,
        cards: withProduct.models.cards.map((card) => ({
          ...card,
          deployment: { ...card.deployment, productisationRuns: {} as never },
        })),
      },
    };
    const productise = (shown: GameView) =>
      buildAdvisoryRecommendations(shown, true).some(
        ({ id }) => id === "productise-model",
      );
    expect(productise(view)).toBe(true);
    expect(
      productise({
        ...view,
        models: {
          ...view.models,
          candidateCustody: {
            ...view.models.candidateCustody,
            artifacts: [{ modelId }] as never,
          },
        },
      }),
    ).toBe(false);
  });
});
