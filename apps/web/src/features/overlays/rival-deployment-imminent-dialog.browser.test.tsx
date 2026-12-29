import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../styles/game.css";
import { RivalDeploymentImminentDialog } from "./rival-deployment-imminent-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("RivalDeploymentImminentDialog", () => {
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
  });

  it("names the rival, candidate, uncertain window, and four possible outcomes", () => {
    const onContinue = vi.fn();
    const onOpenRivalWatch = vi.fn();
    act(() =>
      root.render(
        <RivalDeploymentImminentDialog
          warning={{
            labName: "Humanic",
            modelName: "Maude-9",
            estimateLabel: "2–4 weeks",
            latestWeeks: 4,
            confidence: "medium",
            earlierWarnings: { thisModel: 0, inAll: 0 },
          }}
          onContinue={onContinue}
          onOpenRivalWatch={onOpenRivalWatch}
        />,
      ),
    );

    const dialog = mount.querySelector<HTMLElement>("[role='alertdialog']")!;
    expect(dialog.textContent).toContain("RIVAL DEPLOYMENT IMMINENT");
    expect(dialog.textContent).toContain("Humanic");
    expect(dialog.textContent).toContain("Maude-9");
    expect(dialog.textContent).toContain("2–4 weeks");
    expect(dialog.textContent).toContain("medium confidence");
    for (const outcome of [
      "Rival ascendancy",
      "Global catastrophe",
      "Containment delay",
      "False Dawn",
    ]) {
      expect(dialog.textContent).toContain(outcome);
    }

    expect(dialog.textContent).not.toContain("Your own launch");

    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>("button")];
    act(() => buttons[0]?.click());
    expect(onContinue).toHaveBeenCalledOnce();
    act(() => buttons[1]?.click());
    expect(onOpenRivalWatch).toHaveBeenCalledOnce();
  });

  it("does not read the same warning out again when a launch was only put off", () => {
    const show = (ownLaunchWeeks: number): void =>
      act(() =>
        root.render(
          <RivalDeploymentImminentDialog
            warning={{
              labName: "Humanic",
              modelName: "Maude-9",
              estimateLabel: "13–17 weeks",
              latestWeeks: 17,
              confidence: "medium",
              earlierWarnings: { thisModel: 1, inAll: 2 },
              ownLaunchWeeks,
            }}
            onContinue={vi.fn()}
            onOpenRivalWatch={vi.fn()}
          />,
        ),
      );
    show(0);
    expect(mount.textContent).toContain("Your own launch ends this week.");
    show(1);
    const text = mount.querySelector("[role='alertdialog']")?.textContent;
    expect(text).toContain("RIVAL DEPLOYMENT AHEAD");
    expect(text).toContain("had put off the launch of Maude-9. It is back on.");
    expect(text).toContain("Your own launch will be over in 1 week.");
    expect(text).not.toContain("POSSIBLE OUTCOMES");
  });

  it("says something new at every launch warning", () => {
    const told = [0, 1, 2, 3, 4, 5].map((inAll) => {
      act(() =>
        root.render(
          <RivalDeploymentImminentDialog
            warning={{
              labName: "Humanic",
              modelName: "Maude-9",
              estimateLabel: "13–17 weeks",
              latestWeeks: 17,
              confidence: "medium",
              earlierWarnings: { thisModel: 0, inAll },
            }}
            onContinue={vi.fn()}
            onOpenRivalWatch={vi.fn()}
          />,
        ),
      );
      return mount.querySelector(".rival-deployment-imminent-warning")?.textContent;
    });
    expect(told).not.toContain(undefined);
    expect(new Set(told).size).toBe(6);
  });

  it("does not count down a launch that an alarm holds back", () => {
    act(() =>
      root.render(
        <RivalDeploymentImminentDialog
          warning={{
            labName: "Humanic",
            modelName: "Maude-9",
            estimateLabel: "7–9 weeks",
            latestWeeks: 9,
            confidence: "medium",
            earlierWarnings: { thisModel: 0, inAll: 1 },
            ownLaunchWeeks: 1,
            ownLaunchHeld: true,
          }}
          onContinue={vi.fn()}
          onOpenRivalWatch={vi.fn()}
        />,
      ),
    );
    const text = mount.querySelector("[role='alertdialog']")?.textContent;
    expect(text).toContain("Your own launch is blocked until you deal with its alarm.");
    expect(text).not.toContain("over in 1 week");
  });
});
