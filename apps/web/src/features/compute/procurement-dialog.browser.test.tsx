import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import {
  createNewGame,
  generationTeraflopsPerGpu,
  seed128,
  type GameCommand,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";

import type { AnimationFrameScheduler } from "../../runtime/index.ts";
import { BrowserGameRuntime } from "../../runtime/index.ts";
import { formatProcurementMoney, ProcurementDialog } from "./procurement-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();
const inertScheduler: AnimationFrameScheduler = {
  now: () => 0,
  requestFrame: () => 1,
  cancelFrame: () => undefined,
};

function firstId<T>(record: Readonly<Record<string, T>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

function config(): NewGameConfig {
  return {
    seed: seed128("0123456789abcdef0123456789abcdef"),
    difficultyId: firstId(content.difficulties) as NewGameConfig["difficultyId"],
    leaderId: firstId(content.leaders) as NewGameConfig["leaderId"],
    mandateId: firstId(content.mandates) as NewGameConfig["mandateId"],
  };
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.bind(input);
  if (setter === undefined) throw new Error("HTML input value setter is unavailable");
  act(() => {
    setter(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("GPU procurement quantities in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
    runtime = BrowserGameRuntime.createNew(config(), content, {
      scheduler: inertScheduler,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("formats procurement cash in M, B, T, and Q notation", () => {
    expect(formatProcurementMoney(0.9)).toBe("$0.9M");
    expect(formatProcurementMoney(425)).toBe("$425M");
    expect(formatProcurementMoney(25_000)).toBe("$25B");
    expect(formatProcurementMoney(4_200)).toBe("$4.2B");
    expect(formatProcurementMoney(1_100_000)).toBe("$1.1T");
    expect(formatProcurementMoney(1_100_000_000)).toBe("$1.1Q");
  });

  it("allows the default 1 to be cleared and replaced before validating", () => {
    const view = runtime.getSnapshot().gameView;
    const generationId = view.compute.unlockedGenerationIds[0];
    if (generationId === undefined) throw new Error("No GPU generation is unlocked");
    const validate = vi.spyOn(runtime, "validate");

    act(() =>
      root.render(
        <ProcurementDialog
          content={content}
          runtime={runtime}
          view={view}
          onClose={vi.fn()}
        />,
      ),
    );

    const row = mount.querySelector<HTMLElement>(".procurement-row");
    const input = row?.querySelector<HTMLInputElement>('input[type="number"]');
    const actions = [...(row?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    if (input === undefined || input === null) {
      throw new Error("GPU quantity input is missing");
    }

    expect(mount.querySelector(".procurement-sellable-total")?.textContent).toMatch(
      /0 GPUs sellable now/,
    );
    const help = mount.querySelector<HTMLDetailsElement>(
      ".procurement-capacity-footer .mechanic-help",
    );
    expect(help?.open).toBe(false);
    act(() => help?.querySelector("summary")?.click());
    expect(help?.open).toBe(true);
    expect(help?.textContent).toContain(
      "GPUs reserved by active or queued work cannot be sold",
    );
    expect(mount.textContent).not.toContain(
      "Purchases go into any free datacentre space",
    );
    expect(row?.querySelector(".procurement-row-availability")?.textContent).toMatch(
      /Owned 0 · sellable now 0/,
    );
    expect(input.value).toBe("1");
    setInputValue(input, "");
    expect(input.value).toBe("");
    expect(actions).toHaveLength(2);
    expect(actions.every((button) => button.disabled)).toBe(true);

    // A greyed-out Buy says why on the page, and stays quiet while the box is empty.
    const reason = (): string | undefined =>
      row?.querySelector(".procurement-row-blocker")?.textContent;
    expect(reason()).toBeUndefined();
    setInputValue(input, String(Number(input.max) + 1));
    expect(reason()).toBe(
      `Can't buy: Enter a whole number from 1 to ${Number(input.max).toLocaleString("en-GB")}.`,
    );

    validate.mockClear();
    const replacementUnits = Math.min(30, Number(input.max));
    setInputValue(input, String(replacementUnits));
    expect(input.value).toBe(String(replacementUnits));
    expect(
      validate.mock.calls.some(([command]: [GameCommand]) => {
        return (
          command.kind === "buy-gpus" &&
          command.generationId === generationId &&
          command.thousandUnits === replacementUnits
        );
      }),
    ).toBe(true);

    setInputValue(input, "");
    act(() => {
      input.focus();
      input.blur();
    });
    expect(input.value).toBe("1");
  });

  it("allows Basilica-scale transactions instead of stopping at 999,000 GPUs", () => {
    const view = runtime.getSnapshot().gameView;
    const generationId = view.compute.unlockedGenerationIds[0];
    if (generationId === undefined) throw new Error("No GPU generation is unlocked");
    const basilicaView = {
      ...view,
      compute: {
        ...view.compute,
        totalOwnedPhysicalGpus: 0,
        sellablePhysicalGpus: 0,
        pendingDeliveries: [],
        generationMix: view.compute.generationMix.map((generation) => ({
          ...generation,
          physicalGpus: 0,
          ownedPhysicalGpus: 0,
          sellablePhysicalGpus: 0,
          onlinePhysicalGpus: 0,
        })),
      },
      facilities: {
        ...view.facilities,
        capacity: {
          ...view.facilities.capacity,
          supportedOwnedGpuCount: 2_500_000,
        },
      },
    };
    const validate = vi.spyOn(runtime, "validate");

    act(() =>
      root.render(
        <ProcurementDialog
          content={content}
          runtime={runtime}
          view={basilicaView}
          onClose={vi.fn()}
        />,
      ),
    );

    const row = mount.querySelector<HTMLElement>(".procurement-row");
    const input = row?.querySelector<HTMLInputElement>('input[type="number"]');
    if (input === undefined || input === null) {
      throw new Error("GPU quantity input is missing");
    }

    expect(input.max).toBe("2500");
    setInputValue(input, "1700");
    expect(input.value).toBe("1700");
    // 1.7 million Kepler at this leader's 5% premium over the $0.9M list price.
    expect(row?.querySelector<HTMLButtonElement>("button.primary")?.textContent).toMatch(
      /Buy · \$1\.6B/,
    );
    expect(
      validate.mock.calls.some(([command]: [GameCommand]) => {
        return command.kind === "buy-gpus" && command.thousandUnits === 1700;
      }),
    ).toBe(true);
  });

  it("lists the lab's own price, running cost and delivery", () => {
    const view = runtime.getSnapshot().gameView;
    const generationId = view.compute.currentGenerationId;
    act(() =>
      root.render(
        <ProcurementDialog
          content={content}
          runtime={runtime}
          view={{
            ...view,
            compute: {
              ...view.compute,
              unlockedGenerationIds: [generationId],
              purchaseTerms: {
                [generationId]: {
                  upfrontCostMillionsPerThousand: 0.72,
                  bulkCostMillionsPerThousand: 0.72,
                  recurringCostMillionsPerThousandPerCycle: 0.07,
                  deliveryWeeks: 4,
                },
              },
            },
          }}
          onClose={vi.fn()}
        />,
      ),
    );
    const terms = mount.querySelector(".procurement-row-title small")?.textContent;
    expect(terms).toContain(`${formatProcurementMoney(0.72)} per 1,000`);
    expect(terms).toContain(`${formatProcurementMoney(0.07)}/cycle · delivery 4w`);
  });

  it("says when the next GPUs go on sale", () => {
    const view = runtime.getSnapshot().gameView;
    const show = (compute: object) =>
      act(() =>
        root.render(
          <ProcurementDialog
            content={content}
            runtime={runtime}
            view={{ ...view, compute: { ...view.compute, ...compute } }}
            onClose={vi.fn()}
          />,
        ),
      );
    show({
      nextGeneration: {
        displayName: "Turing",
        unlockAtWorldFrontierCapability: 48,
        ownBestCapability: 41,
      },
    });
    expect(mount.querySelector(".procurement-next-generation")?.textContent).toBe(
      "Next: Turing, once the best model in the world reaches FC 48. Yours is the best, at 41.",
    );
    show({ nextGeneration: undefined });
    expect(mount.querySelector(".procurement-next-generation")).toBeNull();
  });

  describe("with old GPUs to replace", () => {
    function labWithOldGpus(cashMillions: number, physicalCount = 4_000): void {
      runtime.dispose();
      const state = structuredClone(createNewGame(config(), content)) as unknown as {
        run: { playerLabId: string };
        world: { currentGpuGenerationId: string };
        labs: Record<
          string,
          {
            finance: { cash: number };
            compute: { lots: object[] };
          }
        >;
      };
      const lab = state.labs[state.run.playerLabId];
      if (lab === undefined) throw new Error("fixture missing");
      state.world.currentGpuGenerationId = "base:gpu.maxwell";
      lab.finance.cash = cashMillions;
      lab.compute.lots = [
        {
          id: "gpu-lot:test-old",
          generationId: "base:gpu.kepler",
          ownership: "owned",
          physicalCount,
          reliability: 62,
          acquisitionCostMillions: 3.6,
          resaleFraction: 0.25,
          recurringCostMillionsPerCycle: 0.16,
          availableFraction: 1,
        },
      ];
      runtime = new BrowserGameRuntime(
        state as unknown as ConstructorParameters<typeof BrowserGameRuntime>[0],
        content,
        { scheduler: inertScheduler },
      );
    }
    const show = (change = (view: GameView): GameView => view): void => {
      act(() =>
        root.render(
          <ProcurementDialog
            content={content}
            runtime={runtime}
            view={change(runtime.getSnapshot().gameView)}
            onClose={vi.fn()}
          />,
        ),
      );
    };
    /** Customers use most of the 4,000 GPUs, and pay $400M every 4 weeks for it. */
    const withCustomers = (view: GameView): GameView => ({
      ...view,
      market: { ...view.market, projectedRevenueMillionsPerCycle: 400 },
      compute: {
        ...view.compute,
        allocation: {
          ...view.compute.allocation,
          serving: { ...view.compute.allocation.serving, physicalGpusPerWeek: 2_600 },
          research: { ...view.compute.allocation.research, physicalGpusPerWeek: 1_400 },
        },
      },
    });
    const swap = (): HTMLButtonElement | null =>
      mount.querySelector<HTMLButtonElement>(".replace-old-gpus button");

    it("sells the old ones and orders the new ones with one press", () => {
      labWithOldGpus(100);
      show();
      const before = runtime.getSnapshot().gameView;
      const swapPrice = Number(swap()?.textContent.match(/\$([\d.]+)M/)?.[1]);
      expect(mount.querySelector(".replace-old-gpus")?.textContent).toContain(
        "Swap 2,000 of your old GPUs for Maxwell",
      );
      // The old ones leave weeks before the new ones come, and research goes short.
      expect(mount.querySelector(".replace-old-gpus")?.textContent).toContain(
        "Until the new ones arrive, research has 50% of the GPUs that it has now.",
      );
      // What the swap is worth is the difference, not all that arrives.
      const offer = mount.querySelector(".replace-old-gpus p")?.textContent ?? "";
      const worth =
        /You run ([\d.]+) \S+ short .* and end up ([\d.]+) \S+ ahead of today/;
      const [, short, ahead] = offer.match(worth) ?? [];
      const power = (id: string) => {
        const generation = content.gpuGenerations[id];
        return generation === undefined ? 0 : generationTeraflopsPerGpu(generation);
      };
      expect(Number(ahead) / Number(short)).toBeCloseTo(
        power("base:gpu.maxwell") / power("base:gpu.kepler") - 1,
        1,
      );
      act(() => swap()?.click());
      const after = runtime.getSnapshot().gameView;
      expect(after.compute.totalOwnedPhysicalGpus).toBe(2_000);
      expect(
        after.compute.pendingDeliveries.map((delivery) => delivery.physicalGpus),
      ).toEqual([2_000]);
      const paid = before.finance.balanceMillions - after.finance.balanceMillions;
      expect(swapPrice).toBeCloseTo(paid, 1);
    });

    it("counts the sales that a swap loses, and offers one that spares the customers", () => {
      labWithOldGpus(1_000);
      show(withCustomers);
      const [gentle, full] = [...mount.querySelectorAll(".replace-old-gpus")];
      expect(gentle?.textContent).toContain(
        "Swap 1,000 for Maxwell, and leave the customers theirs",
      );
      expect(gentle?.textContent).not.toContain("customers get");
      // Half the fleet goes. Research had 1,400 of it, and customers lose the rest.
      expect(full?.textContent).toContain("Swap 2,000 of your old GPUs for Maxwell");
      expect(full?.textContent).toContain("customers get 23% fewer.");
      expect(full?.textContent).toContain("That loses sales of about $92M every 4 weeks");
      const price = Number(
        full?.querySelector("button")?.textContent.match(/\$([\d.]+)M/)?.[1],
      );
      const real = Number(
        full?.textContent.match(/the swap costs about \$([\d.]+)M/)?.[1],
      );
      const weeks =
        runtime.getSnapshot().gameView.compute.purchaseTerms["base:gpu.maxwell"]
          ?.deliveryWeeks ?? 0;
      expect(real).toBeCloseTo(price + (92 * weeks) / 4, 0);

      act(() => gentle?.querySelector("button")?.click());
      const { compute } = runtime.getSnapshot().gameView;
      expect(compute.totalOwnedPhysicalGpus).toBe(3_000);
      expect(compute.pendingDeliveries.map((each) => each.physicalGpus)).toEqual([1_000]);
    });

    it("offers no swap in an overfull data centre, which would refuse the order", () => {
      labWithOldGpus(1_000, 10_000);
      show();
      expect(swap()).toBeNull();
    });

    it("keeps quiet while there is room for new ones beside the old", () => {
      labWithOldGpus(100, 2_000);
      show();
      expect(swap()).toBeNull();
    });

    it("says what it costs when the lab cannot pay", () => {
      labWithOldGpus(0.5);
      show();
      expect(swap()?.disabled).toBe(true);
      expect(swap()?.textContent).toContain("Costs $");
    });
  });
});
