import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";

import {
  facilitiesUnlockedByHardware,
  GpuGenerationDialog,
} from "./gpu-generation-dialog.tsx";

const content = loadBrowserCompiledContent();

describe("GpuGenerationDialog", () => {
  it("announces the facility tier unlocked by Rubin hardware", () => {
    const facilities = facilitiesUnlockedByHardware(content, "base:gpu.rubin");
    expect(facilities.length).toBeGreaterThan(0);
    const markup = renderToStaticMarkup(
      createElement(GpuGenerationDialog, {
        generationId: "base:gpu.rubin",
        content,
        terms: {
          upfrontCostMillionsPerThousand: 7_300,
          bulkCostMillionsPerThousand: 7_300,
          recurringCostMillionsPerThousandPerCycle: 5,
          deliveryWeeks: 1,
        },
        onContinue: vi.fn(),
        onOpenProcurement: vi.fn(),
        onOpenFacilities: vi.fn(),
      }),
    );
    expect(markup).toContain("FACILITIES // NEW PLANS UNLOCKED");
    expect(markup).toContain("Open facilities");
    // The lab's own terms, not the hardware's list price.
    expect(markup).toContain("$7.3B per 1,000 GPUs, delivery in 1 week.");
    for (const facility of facilities) expect(markup).toContain(facility);
  });

  it("has other news of the jacket at every keynote", () => {
    const captions = Object.keys(content.gpuGenerations).map((generationId) => {
      const markup = renderToStaticMarkup(
        createElement(GpuGenerationDialog, {
          generationId,
          content,
          terms: undefined,
          onContinue: vi.fn(),
          onOpenProcurement: vi.fn(),
          onOpenFacilities: vi.fn(),
        }),
      );
      return /The Keynote Eternal · ([^<]+)</.exec(markup)?.[1];
    });
    expect(captions).not.toContain(undefined);
    expect(new Set(captions).size).toBe(captions.length);
  });

  it("announces the buildings that arrive before the rest of their tier", () => {
    expect(facilitiesUnlockedByHardware(content, "base:gpu.turing")).toEqual([
      "The Embedding Space",
    ]);
    expect(facilitiesUnlockedByHardware(content, "base:gpu.ampere")).toEqual([
      "Power and Cooling III — Private Grid",
    ]);
    expect(facilitiesUnlockedByHardware(content, "base:gpu.volta")).toEqual([]);
  });

  it("announces the facility tier unlocked by Markov hardware", () => {
    expect(
      facilitiesUnlockedByHardware(content, "base:gpu.markov").length,
    ).toBeGreaterThan(0);
  });
});
