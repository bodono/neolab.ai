import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutonomyUnlockPresentationQueueItemView } from "@neolab/sim/public";

import "../../styles/game.css";
import { AutonomyAccessRequestDialog } from "./autonomy-access-request-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const request: AutonomyUnlockPresentationQueueItemView = {
  key: "autonomy-unlock:model:1",
  kind: "autonomy-unlock",
  attention: "modal",
  modelId: "model",
  createdAtTick: 12,
  modelDisplayName: "Aquarius-5",
  ownerLabId: "lab",
  ownerLabName: "Test Lab",
  ownerAiName: "Aquarius",
  isPlayerModel: true,
  level: 1,
  levelName: "Fixed evaluation sandbox",
  unlockCapability: 24,
  benefitLabel: "+10 evaluation evidence quality",
  safetyLabel: "Repeated test access teaches the model what the lab measures.",
  safetyTone: "guarded",
  exposedSystems: ["Fixed evaluation sandbox", "Curated test data"],
  previousAuthorisedModelDisplayName: "Aquarius-4",
  previousRequests: 1,
  record: [],
  canHandOn: true,
  researchNow: "×1",
  safetyTests: 0,
};

describe("handing on low-level access", () => {
  let root: Root;
  let mount: HTMLDivElement;

  beforeEach(() => {
    mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
  });

  function show(
    item: AutonomyUnlockPresentationQueueItemView,
    onGrant: (grant: { readonly handOn?: boolean }) => void,
  ): void {
    act(() =>
      root.render(
        <AutonomyAccessRequestDialog
          crisisControlled={false}
          grantAvailable
          item={item}
          onDecline={vi.fn()}
          onGrant={onGrant}
          onReview={vi.fn()}
        />,
      ),
    );
  }

  const grantButton = (): HTMLButtonElement => {
    const button = [...mount.querySelectorAll("button")].find((candidate) =>
      candidate.textContent.includes("Re-authorise"),
    );
    if (button === undefined) throw new Error("grant button missing");
    return button;
  };

  it("gives lab control to a second model with one press, and says how well you know it", () => {
    const onGrant = vi.fn();
    show(
      {
        ...request,
        level: 4,
        levelName: "Lab operator",
        safetyTone: "critical",
        canHandOn: false,
        benefitLabel: "Research output ×1.9",
        safetyTests: 1,
        record: ["An alarm about it is still open."],
        previousSafetyTests: 6,
        previousRecord: ["It got out of the lab.", "A warning about it is still open."],
      },
      onGrant,
    );
    const brief = mount.querySelector(".autonomy-request-brief")?.textContent;
    expect(brief).toContain("Research runs at ×1 with the access it has now.");
    expect(brief).toContain(
      "Aquarius-5 has had 1 safety test. An alarm about it is still open.",
    );
    expect(brief).toContain(
      "Aquarius-4 has had 6 safety tests. It got out of the lab. A warning about it is still open.",
    );
    act(() => grantButton().click());
    expect(onGrant).toHaveBeenCalledOnce();
  });

  it("asks for one model unless the player ticks the box", () => {
    const onGrant = vi.fn();
    show(request, onGrant);
    act(() => grantButton().click());
    expect(onGrant).toHaveBeenLastCalledWith({ handOn: false });

    const box = mount.querySelector<HTMLInputElement>("input[type=checkbox]");
    expect(box?.checked).toBe(false);
    act(() => box?.click());
    act(() => grantButton().click());
    expect(onGrant).toHaveBeenLastCalledWith({ handOn: true });
  });

  it("offers no standing order for the riskier rungs", () => {
    show({ ...request, level: 3, safetyTone: "high", canHandOn: false }, vi.fn());
    expect(mount.querySelector("input[type=checkbox]")).toBeNull();
  });
});
