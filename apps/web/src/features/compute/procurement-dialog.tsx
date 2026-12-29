import { useEffect, useState, type ReactElement } from "react";

import {
  formatTeraflops,
  formatValuation,
  generationTeraflopsPerGpu,
  type GameView,
} from "@neolab/sim/public";

import { buyGpusCommand, sellGpusCommand } from "../../app/command-builders.ts";
import type { BrowserContent } from "../../app/runtime-provider.tsx";
import type { BrowserGameRuntime } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";
import {
  planReplacement,
  SHARE_TAKEN_FROM_RESEARCH,
  type OldGpus,
  type ReplacementPlan,
} from "./replace-old-gpus.ts";
import { whatARunLeaves } from "./research-gpus.ts";

interface ProcurementDialogProps {
  readonly content: BrowserContent;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
  readonly onClose: () => void;
}

const WEEKS_PER_CYCLE = 4;

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export function formatProcurementMoney(millions: number): string {
  return formatValuation(millions);
}

function parseUnits(value: string, maximum: number): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= maximum
    ? parsed
    : undefined;
}

/** One button for what takes a sale per old generation and an order by hand. */
function ReplaceOldGpus({
  content,
  runtime,
  view,
  freeSlots,
  overfull,
  onDone,
}: {
  readonly content: BrowserContent;
  readonly runtime: BrowserGameRuntime;
  readonly view: GameView;
  readonly freeSlots: number;
  readonly overfull: boolean;
  readonly onDone: (notice: string) => void;
}): ReactElement | null {
  const [newestId, ...olderIds] = view.compute.unlockedGenerationIds;
  const newest = newestId === undefined ? undefined : content.gpuGenerations[newestId];
  const terms = newestId === undefined ? undefined : view.compute.purchaseTerms[newestId];
  if (newestId === undefined || newest === undefined || terms === undefined) return null;
  const power = (generationId: string): number => {
    const generation = content.gpuGenerations[generationId];
    return generation === undefined ? 0 : generationTeraflopsPerGpu(generation);
  };
  const ratedTeraflops = view.compute.generationMix.reduce(
    (sum, line) => sum + line.physicalGpus * power(line.generationId),
    0,
  );
  const older = olderIds.flatMap((generationId): OldGpus[] => {
    const generation = content.gpuGenerations[generationId];
    const mix = view.compute.generationMix.find(
      (line) => line.generationId === generationId,
    );
    if (generation === undefined || mix === undefined) return [];
    return [
      {
        generationId,
        displayName: generation.displayName,
        teraflopsPerGpu: power(generationId),
        sellablePhysicalGpus: mix.sellablePhysicalGpus,
      },
    ];
  });
  const plan = planReplacement(older, ratedTeraflops);
  // With room for the new ones there is no reason to part with the old.
  if (plan === undefined || freeSlots >= plan.thousandUnits * 1_000) return null;
  // An overfull data centre would sell the old ones and then refuse the order.
  if (overfull) return null;
  // Bonuses and outages change what a GPU really does; every screen counts that.
  const effect = ratedTeraflops === 0 ? 1 : view.compute.totalTeraflops / ratedTeraflops;
  const free = view.compute.unreservedTeraflops;
  const freeGpus = view.compute.allocatablePhysicalGpus;
  /** Old GPUs do less than new ones, so what goes is counted by what it could do. */
  const whatItLeaves = ({ teraflopsRemoved }: ReplacementPlan) =>
    whatARunLeaves(
      view,
      free <= 0
        ? freeGpus
        : Math.min(freeGpus, Math.round((freeGpus * teraflopsRemoved * effect) / free)),
      "the new ones arrive",
    );
  const research = Math.max(0, view.compute.allocation.research.physicalGpusPerWeek);
  const gentle =
    (whatItLeaves(plan)?.lostSalesMillionsPerCycle ?? 0) === 0 || freeGpus <= 0
      ? undefined
      : planReplacement(
          older,
          ratedTeraflops,
          ((free * research) / freeGpus / effect) * SHARE_TAKEN_FROM_RESEARCH,
        );
  const offer = (which: ReplacementPlan, title: string, main: boolean): ReactElement => {
    const proceeds = which.parts.reduce((sum, part) => {
      const sale = runtime.validate(
        sellGpusCommand(view, part.generationId, part.thousandUnits),
      );
      return sum + (sale.ok ? (sale.preview.gpuSaleQuote?.cashProceedsMillions ?? 0) : 0);
    }, 0);
    const price = which.thousandUnits * terms.bulkCostMillionsPerThousand;
    const affordable = view.finance.balanceMillions + proceeds >= price;
    const removed = which.teraflopsRemoved * effect;
    const added = which.thousandUnits * 1_000 * power(newestId) * effect;
    const leaves = whatItLeaves(which);
    const lostSales =
      ((leaves?.lostSalesMillionsPerCycle ?? 0) * terms.deliveryWeeks) / WEEKS_PER_CYCLE;
    return (
      <section className="replace-old-gpus" aria-label={title} key={title}>
        <div>
          <strong>{title}</strong>
          <p>
            {which.parts
              .map(
                (part) =>
                  `${formatCount(part.thousandUnits * 1_000)} ${part.displayName}`,
              )
              .join(", ")}{" "}
            sell for {formatProcurementMoney(proceeds)}. You run{" "}
            {formatTeraflops(removed)} short for {String(terms.deliveryWeeks)}{" "}
            {terms.deliveryWeeks === 1 ? "week" : "weeks"}, and end up{" "}
            {formatTeraflops(added - removed)} ahead of today.
          </p>
          {leaves === undefined ? null : (
            <p className={leaves.stopsSomething ? "training-takes-gpus" : ""}>
              {leaves.text}
              {lostSales === 0
                ? ""
                : ` Counting those, the swap costs about ${formatProcurementMoney(price - proceeds + lostSales)}.`}
            </p>
          )}
        </div>
        <button
          className={main ? "primary" : "secondary"}
          type="button"
          disabled={!affordable}
          onClick={() => {
            for (const part of which.parts) {
              runtime.dispatch(
                sellGpusCommand(
                  runtime.getSnapshot().gameView,
                  part.generationId,
                  part.thousandUnits,
                ),
              );
            }
            runtime.dispatch(
              buyGpusCommand(
                runtime.getSnapshot().gameView,
                newestId,
                which.thousandUnits,
              ),
            );
            onDone(
              `${formatCount(which.thousandUnits * 1_000)} ${newest.displayName} ordered. They arrive in ${String(terms.deliveryWeeks)} ${terms.deliveryWeeks === 1 ? "week" : "weeks"}.`,
            );
          }}
        >
          {affordable
            ? `Swap · ${formatProcurementMoney(price - proceeds)}`
            : `Costs ${formatProcurementMoney(price - proceeds)}`}
        </button>
      </section>
    );
  };
  const count = (which: ReplacementPlan): string =>
    formatCount(which.thousandUnits * 1_000);
  return (
    <>
      {gentle === undefined
        ? null
        : offer(
            gentle,
            `Swap ${count(gentle)} for ${newest.displayName}, and leave the customers theirs`,
            true,
          )}
      {offer(
        plan,
        `Swap ${count(plan)} ${plan.leavesSome ? "of your old GPUs" : "old GPUs"} for ${newest.displayName}`,
        gentle === undefined,
      )}
    </>
  );
}

export function ProcurementDialog({
  content,
  runtime,
  view,
  onClose,
}: ProcurementDialogProps): ReactElement {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  // One quantity (in 1,000-GPU units) per generation row.
  // Keep the draft as text so the field can be temporarily empty while the
  // player replaces its value.
  const [unitDrafts, setUnitDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string>();

  const availabilityByGeneration = new Map(
    view.compute.generationMix.map((line) => [line.generationId, line]),
  );
  const supported = view.facilities.capacity.supportedOwnedGpuCount;
  const incoming = view.compute.pendingDeliveries.reduce(
    (sum, delivery) => sum + delivery.physicalGpus,
    0,
  );
  const occupied = view.compute.totalOwnedPhysicalGpus + incoming;
  const spare = Math.max(0, supported - occupied);

  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog procurement-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-title"
      >
        <header className="panel-heading">
          <div>
            <p className="eyebrow">PROCUREMENT WINDOW // ALL GENERATIONS</p>
            <h2 id="purchase-title">Buy & sell GPUs</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close GPU procurement"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="procurement-capacity" role="status">
          <strong>
            Capacity: {formatCount(occupied)} / {formatCount(supported)} GPUs
          </strong>
          <span>
            {formatCount(spare)} slots free
            {incoming > 0 ? ` · ${formatCount(incoming)} in transit` : ""} ·{" "}
            {formatTeraflops(view.compute.totalTeraflops)} online
          </span>
          {view.compute.nextGeneration === undefined ? null : (
            <span className="procurement-next-generation">
              Next: {view.compute.nextGeneration.displayName}, once the best model in the
              world reaches FC{" "}
              {String(view.compute.nextGeneration.unlockAtWorldFrontierCapability)}. It is
              at {String(view.compute.nextGeneration.worldFrontierCapability)}.
            </span>
          )}
          <div className="procurement-capacity-footer">
            <span className="procurement-sellable-total">
              {formatCount(view.compute.sellablePhysicalGpus)} GPUs sellable now
            </span>
            <MechanicHelp label="Buying and selling GPUs">
              GPUs reserved by active or queued work cannot be sold. Sales use blocks of
              1,000 and return 25% of the catalogue price.
            </MechanicHelp>
          </div>
        </div>
        <ReplaceOldGpus
          content={content}
          runtime={runtime}
          view={view}
          freeSlots={spare}
          overfull={occupied > supported}
          onDone={setNotice}
        />
        <div className="procurement-list">
          {view.compute.unlockedGenerationIds.map((generationId) => {
            const generation = content.gpuGenerations[generationId];
            if (generation === undefined) return null;
            const availability = availabilityByGeneration.get(generationId);
            const owned = availability?.ownedPhysicalGpus ?? 0;
            const sellable = availability?.sellablePhysicalGpus ?? 0;
            const maximumUnits = Math.max(
              1,
              Math.floor(Math.max(spare, sellable) / 1000),
            );
            const unitDraft = unitDrafts[generationId] ?? "1";
            const rowUnits = parseUnits(unitDraft, maximumUnits);
            const buyCommand =
              rowUnits === undefined
                ? undefined
                : buyGpusCommand(view, generationId, rowUnits);
            const sellCommand =
              rowUnits === undefined
                ? undefined
                : sellGpusCommand(view, generationId, rowUnits);
            const buyValidation =
              buyCommand === undefined ? undefined : runtime.validate(buyCommand);
            const sellValidation =
              sellCommand === undefined ? undefined : runtime.validate(sellCommand);
            const buyBlocker =
              buyValidation === undefined
                ? `Enter a whole number from 1 to ${formatCount(maximumUnits)}.`
                : buyValidation.ok
                  ? undefined
                  : buyValidation.errors.map((error) => error.message).join(" · ");
            const perGpu = generationTeraflopsPerGpu(generation);
            const terms = view.compute.purchaseTerms[generationId];
            if (terms === undefined) return null;
            return (
              <article key={generationId} className="procurement-row">
                <div className="procurement-row-title">
                  <strong>{generation.displayName}</strong>
                  <span>
                    {generation.historicity === "fictional" ? "FICTIONAL · " : ""}
                    {formatTeraflops(perGpu)} per GPU · reliability{" "}
                    {generation.reliability}
                  </span>
                  <small>
                    {formatProcurementMoney(terms.upfrontCostMillionsPerThousand)} per
                    1,000 ·{" "}
                    {formatProcurementMoney(
                      terms.recurringCostMillionsPerThousandPerCycle,
                    )}
                    /cycle · delivery {terms.deliveryWeeks}w
                  </small>
                  <small className="procurement-row-availability">
                    Owned {formatCount(owned)} ·{" "}
                    <strong>sellable now {formatCount(sellable)}</strong>
                  </small>
                  {buyBlocker === undefined || unitDraft === "" ? null : (
                    <small className="procurement-row-blocker">
                      Can&apos;t buy: {buyBlocker}
                    </small>
                  )}
                </div>
                <div className="procurement-row-controls">
                  <label>
                    <span>×1,000</span>
                    <input
                      type="number"
                      min={1}
                      max={maximumUnits}
                      step={1}
                      value={unitDraft}
                      onChange={(event) => {
                        const next = event.target.value;
                        setUnitDrafts((current) => ({
                          ...current,
                          [generationId]: next,
                        }));
                      }}
                      onBlur={() => {
                        if (rowUnits !== undefined) return;
                        setUnitDrafts((current) => ({
                          ...current,
                          [generationId]: "1",
                        }));
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="primary"
                    data-tutorial-target="buy-gpus"
                    disabled={buyValidation?.ok !== true}
                    title={buyBlocker}
                    onClick={() => {
                      if (buyCommand === undefined || rowUnits === undefined) return;
                      runtime.dispatch(buyCommand);
                      setNotice(
                        `${formatCount(rowUnits * 1000)} ${generation.displayName} ordered — arrives in ${String(terms.deliveryWeeks)} week${terms.deliveryWeeks === 1 ? "" : "s"}.`,
                      );
                    }}
                  >
                    Buy ·{" "}
                    {buyValidation?.ok === true && buyValidation.preview.gpuPurchaseQuote
                      ? formatProcurementMoney(
                          buyValidation.preview.gpuPurchaseQuote.upfrontCostMillions,
                        )
                      : rowUnits === undefined
                        ? "—"
                        : formatProcurementMoney(
                            Math.round(
                              rowUnits * terms.bulkCostMillionsPerThousand * 100,
                            ) / 100,
                          )}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={sellValidation?.ok !== true}
                    title={
                      rowUnits === undefined
                        ? `Enter a whole number from 1 to ${formatCount(maximumUnits)}.`
                        : sellValidation?.ok === true
                          ? undefined
                          : sellValidation?.errors
                              .map((error) => error.message)
                              .join(" · ")
                    }
                    onClick={() => {
                      if (sellCommand === undefined || rowUnits === undefined) return;
                      runtime.dispatch(sellCommand);
                      setNotice(
                        `${formatCount(rowUnits * 1000)} ${generation.displayName} sold.`,
                      );
                    }}
                  >
                    Sell ·{" "}
                    {sellValidation?.ok === true && sellValidation.preview.gpuSaleQuote
                      ? `+${formatProcurementMoney(
                          sellValidation.preview.gpuSaleQuote.cashProceedsMillions,
                        )}`
                      : `25% back`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        {notice === undefined ? null : (
          <p className="procurement-notice" role="status">
            {notice}
          </p>
        )}
      </section>
    </div>
  );
}
