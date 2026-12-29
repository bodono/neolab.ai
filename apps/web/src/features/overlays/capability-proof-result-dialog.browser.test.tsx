import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CapabilityProofResultPresentationQueueItemView } from "@neolab/sim/public";

import "../../styles/game.css";
import { CapabilityProofResultDialog } from "./capability-proof-result-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const base: CapabilityProofResultPresentationQueueItemView = {
  key: "capability-proof-result:proof:aquarius:0",
  kind: "capability-proof-result",
  attention: "modal",
  historyId: "proof:aquarius:0",
  modelId: "model:aquarius-7",
  modelDisplayName: "Aquarius-7",
  createdAtTick: 36,
  attemptNumber: 1,
  resultId: "broadly-confirmed",
  outcome: "confirmed",
  challengeName: "Generalist gauntlet",
  verifierName: "Independent institutional verification",
  claimScope: "Broad superintelligence",
  accessLevelAtProof: 2,
  integrityLabel: "Durable",
  summary: "Novel generalist tasks support a broad superintelligence claim.",
  explanation: "Durable evidence. This supports capability, not safety.",
  genuineChance: {
    before: { minimumPercent: 12, maximumPercent: 34, label: "12–34%", proofCount: 0 },
    after: { minimumPercent: 25, maximumPercent: 52, label: "25–52%", proofCount: 1 },
  },
};

describe("CapabilityProofResultDialog", () => {
  let root: Root;
  let mount: HTMLDivElement;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    document.documentElement.removeAttribute("data-theme");
  });

  it.each(["light", "dark"] as const)(
    "keeps the result surface fully opaque in %s mode",
    (theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      act(() =>
        root.render(<CapabilityProofResultDialog item={base} onContinue={vi.fn()} />),
      );

      const dialog = mount.querySelector<HTMLElement>(".capability-proof-result-dialog");
      expect(dialog).not.toBeNull();
      expect(getComputedStyle(dialog!).backgroundColor).toBe("rgb(16, 28, 26)");
    },
  );

  it.each([
    ["broadly-confirmed", "confirmed", "Capability proof confirmed"],
    ["domain-confirmed", "confirmed", "Capability proof confirmed"],
    ["ambiguous", "inconclusive", "Capability proof inconclusive"],
    ["disputed", "disputed", "Capability claim disputed"],
    ["fabricated-or-unverifiable", "disputed", "Capability claim disputed"],
  ] as const)("renders %s as an explicit %s verdict", (resultId, outcome, title) => {
    const onContinue = vi.fn();
    const item: CapabilityProofResultPresentationQueueItemView = {
      ...base,
      resultId,
      outcome,
      ...(outcome === "confirmed"
        ? {}
        : { consequence: "The failed attempt increased external scrutiny." }),
    };
    act(() =>
      root.render(<CapabilityProofResultDialog item={item} onContinue={onContinue} />),
    );

    const dialog = document.querySelector<HTMLElement>("[role='dialog']");
    expect(dialog?.querySelector("h2")?.textContent).toBe(title);
    expect(dialog?.textContent).toContain("WHY THIS RESULT");
    expect(dialog?.textContent).toContain("Generalist gauntlet");
    expect(dialog?.textContent).toContain("Independent institutional verification");
    expect(dialog?.textContent).toContain("12–34% → 25–52%");
    expect(dialog?.textContent).toContain("more likely that the candidate is the real");
    expect(dialog?.textContent).not.toMatch(/\d\/100/);
    expect(dialog?.textContent).toContain("WHAT HAPPENS NEXT");
    expect(dialog?.textContent).toContain("Saved to the proof record.");

    const button = document.querySelector<HTMLButtonElement>("button");
    act(() => button?.click());
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it.each([
    [[25, 52], "12–34% → 25–52%", "makes it more likely"],
    [[14, 38], "12–34% → 14–38%", "makes it a little more likely"],
    [[8, 26], "12–34% → 8–26%", "makes it a little less likely"],
    [[3, 13], "12–34% → 3–13%", "makes it less likely"],
    [[12, 34], "12–34%", "tells the lab almost nothing new"],
    [[87, 97], "87–97%", "as sure as tests can make it"],
    [[3, 13], "3–13%", "as doubtful as tests can make it"],
  ] as const)("matches its words to a move to %s", ([low, high], shown, words) => {
    const after = {
      minimumPercent: low,
      maximumPercent: high,
      label: `${String(low)}–${String(high)}%`,
      proofCount: 1,
    };
    const before = shown.includes("→") ? base.genuineChance!.before : after;
    act(() =>
      root.render(
        <CapabilityProofResultDialog
          item={{ ...base, genuineChance: { before, after } }}
          onContinue={vi.fn()}
        />,
      ),
    );
    const chance = document.querySelector(".proof-result-chance");
    expect(chance?.querySelector("strong")?.textContent).toBe(shown);
    expect(chance?.textContent).toContain(words);
  });
});
