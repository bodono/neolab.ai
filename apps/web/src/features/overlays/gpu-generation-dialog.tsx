import type { ReactElement } from "react";

import {
  agiComponentsBeyondFacility,
  formatTeraflops,
  formatValuation,
  generationTeraflopsPerGpu,
} from "@neolab/sim/public";

import type { BrowserContent } from "../../app/runtime-provider.tsx";
import type { GameView } from "../../runtime/index.ts";
import { MechanicHelp } from "../help/mechanic-help.tsx";
import { PixelPortrait } from "../portraits/pixel-portrait.tsx";

/**
 * The hardware keynote's eternal presenter. Fictionalised in the same way as
 * the playable leaders: a satirical portrayal of a public figure, no
 * endorsement implied.
 */
const PRESENTER = {
  subjectId: "jensen-hwang",
  name: "Jensen Hwang",
  epithet: "The Keynote Eternal",
} as const;

/** One for each keynote, in order, for the players who go to all of them. */
const JACKET_NEWS = [
  "the jacket is load-bearing",
  "the jacket has its own chair",
  "the jacket was ready before the chips were",
  "the jacket would like to thank its family",
  "the jacket is water-cooled now",
  "the jacket comes in one size, which is larger",
  "the jacket has been benchmarked",
  "the jacket sold out in four minutes",
  "the jacket is now sold by the rack",
  "the jacket needs its own power station",
  "it is still the same jacket",
] as const;

const FACILITY_TIER_BY_HARDWARE: Readonly<Record<string, number>> = {
  "base:gpu.rubin": 4,
  "base:gpu.markov": 5,
};

/** A building opens with its whole tier, or before it with a generation of its own. */
function opensWithHardware(
  facility: BrowserContent["facilities"][string],
  generationId: string,
): boolean {
  return facility.opensWithGpuGenerationId === undefined
    ? facility.tier === FACILITY_TIER_BY_HARDWARE[generationId]
    : facility.opensWithGpuGenerationId === generationId;
}

export function facilitiesUnlockedByHardware(
  content: BrowserContent,
  generationId: string,
): readonly string[] {
  return Object.values(content.facilities)
    .filter((facility) => opensWithHardware(facility, generationId))
    .map((facility) => facility.displayName)
    .sort((left, right) => left.localeCompare(right));
}

/** Of those plans, the ones an AGI cannot be built without. */
export function agiFacilitiesUnlockedByHardware(
  content: BrowserContent,
  generationId: string,
): readonly string[] {
  return Object.values(content.facilities)
    .filter(
      (facility) =>
        opensWithHardware(facility, generationId) &&
        agiComponentsBeyondFacility(content, facility.id).length > 0,
    )
    .map((facility) => facility.displayName)
    .sort((left, right) => left.localeCompare(right));
}

export function GpuGenerationDialog({
  generationId,
  content,
  terms,
  onOpenProcurement,
  onOpenFacilities,
  onContinue,
}: {
  readonly generationId: string;
  readonly content: BrowserContent;
  /** This lab's price and delivery, not the list price. */
  readonly terms: GameView["compute"]["purchaseTerms"][string] | undefined;
  readonly onOpenProcurement: () => void;
  readonly onOpenFacilities: () => void;
  readonly onContinue: () => void;
}): ReactElement | null {
  const generation = content.gpuGenerations[generationId];
  if (generation === undefined) return null;
  const predecessors = Object.values(content.gpuGenerations)
    .filter((candidate) => candidate.nominalYear < generation.nominalYear)
    .sort((left, right) => right.nominalYear - left.nominalYear);
  const predecessor = predecessors[0];
  const jacketNews = JACKET_NEWS[predecessors.length % JACKET_NEWS.length];
  const improvement =
    predecessor === undefined
      ? undefined
      : generation.trainingFactor / predecessor.trainingFactor;
  const perGpu = generationTeraflopsPerGpu(generation);
  const unlockedFacilities = facilitiesUnlockedByHardware(content, generationId);
  const agiFacilities = agiFacilitiesUnlockedByHardware(content, generationId);
  return (
    <div className="modal-backdrop">
      <section
        className="purchase-dialog gpu-generation-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gpu-generation-title"
      >
        <p className="eyebrow">
          LIVE FROM THE KEYNOTE // {generation.manufacturer.toUpperCase()}
          {generation.historicity === "fictional" ? " · FICTIONAL HARDWARE" : ""}
        </p>
        <header className="gpu-keynote-header">
          <PixelPortrait
            className="gpu-keynote-portrait"
            subjectId={PRESENTER.subjectId}
            name={PRESENTER.name}
            altText={`Pixel portrait of ${PRESENTER.name} in a black leather jacket`}
          />
          <div>
            <h2 id="gpu-generation-title">
              {PRESENTER.name} announces {generation.displayName}
            </h2>
            <small>
              {PRESENTER.epithet} · {jacketNews}
            </small>
          </div>
        </header>
        <blockquote className="gpu-keynote-quote">“{generation.announcement}”</blockquote>
        <p>
          <strong>{formatTeraflops(perGpu)} per GPU</strong>
          {improvement === undefined
            ? ""
            : ` — ${improvement.toFixed(1)}× the training compute of ${predecessor?.displayName ?? "the last generation"}`}
          .
          {terms === undefined
            ? ""
            : ` ${formatValuation(terms.upfrontCostMillionsPerThousand)} per 1,000 GPUs, delivery in ${String(terms.deliveryWeeks)} week${terms.deliveryWeeks === 1 ? "" : "s"}.`}
        </p>
        <MechanicHelp label={`${generation.displayName} notes`}>
          {generation.education}
        </MechanicHelp>
        <p className="phase-transition-next">
          Older GPUs remain available. New hardware delivers{" "}
          {improvement === undefined ? "more" : `${improvement.toFixed(1)}×`} compute per
          rack slot.
        </p>
        {unlockedFacilities.length > 0 ? (
          <section className="phase-transition-unlocks" aria-label="New facility plans">
            <div>
              <p className="eyebrow">FACILITIES // NEW PLANS UNLOCKED</p>
              <strong>
                {unlockedFacilities.length} new facility
                {unlockedFacilities.length === 1 ? " plan is" : " plans are"} now
                available
              </strong>
              <p>{unlockedFacilities.join(" · ")}</p>
              {agiFacilities.length === 0 ? null : (
                <p>
                  <strong>Needed for an AGI:</strong> {agiFacilities.join(" · ")}. Each
                  takes months or years, so an early start counts.
                </p>
              )}
            </div>
          </section>
        ) : null}
        <div className="exit-dialog-actions">
          <button className="secondary" type="button" onClick={onContinue}>
            Continue
          </button>
          <button className="primary" type="button" autoFocus onClick={onOpenProcurement}>
            Open procurement
          </button>
          {unlockedFacilities.length > 0 ? (
            <button className="primary" type="button" onClick={onOpenFacilities}>
              Open facilities
            </button>
          ) : null}
        </div>
        <small className="gpu-keynote-disclaimer">
          Fictionalised satire · no endorsement
        </small>
      </section>
    </div>
  );
}
