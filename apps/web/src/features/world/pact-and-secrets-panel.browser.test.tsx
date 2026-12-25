import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { PactAndSecretsPanel } from "./pact-and-secrets-panel.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Pact = NonNullable<GameView["pact"]>;
type Secrets = GameView["secrets"];

const pact: Pact = {
  weeksLeft: 20,
  weeksTotal: 26,
  slowdownPercent: 40,
  player: "keeping",
  signatories: ["DeepBrain", "Humanic"],
};
const nothing: Secrets = {
  items: [],
  yearlyChancePercent: 0,
  route: "either",
  rule: "none",
  heard: 0,
};
const toaster: Secrets["items"][number] = {
  id: "secret-toaster",
  text: "a sticker once turned your model into a toaster",
  weeksKept: 1,
  livePact: false,
  auraCost: 3,
  trustChange: 2,
};

describe("PactAndSecretsPanel in Chromium", () => {
  let root: Root;
  let mount: HTMLDivElement;
  const dispatch = vi.fn();

  function show(view: Partial<Pick<GameView, "pact" | "secrets">>): void {
    act(() =>
      root.render(
        <PactAndSecretsPanel
          view={
            {
              meta: { revision: 7, tick: 620 },
              identity: { labId: "lab.player" },
              secrets: nothing,
              ...view,
            } as unknown as GameView
          }
          runtime={{ dispatch } as unknown as BrowserGameRuntime}
        />,
      ),
    );
  }

  beforeEach(() => {
    dispatch.mockClear();
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("stays away until there is a pact or something to hide", () => {
    show({});
    expect(mount.textContent).toBe("");
  });

  it("shows who signed and how long is left, but not who means it", () => {
    show({ pact });
    expect(mount.textContent).toContain("You did.");
    expect(mount.textContent).toContain("40% slower");
    expect(mount.textContent).toContain("20 weeks left.");
    expect(mount.textContent).toContain("Signed by you, DeepBrain and Humanic.");
    const bar = mount.querySelector("[role=progressbar]");
    expect(bar?.getAttribute("aria-valuenow")).toBe("6");
    expect(mount.querySelector(".pact-status.failing")).toBeNull();
    expect(mount.textContent).toContain("Nothing. It's a good feeling");
  });

  it("reminds a player who only pretends", () => {
    show({ pact: { ...pact, player: "pretending" } });
    expect(mount.textContent).toContain("You said it too, and carried on.");
    expect(mount.querySelector(".pact-status.failing")).not.toBeNull();
  });

  it("lets the player own up, at the price on the button", () => {
    show({ secrets: { ...nothing, items: [toaster], yearlyChancePercent: 10 } });
    expect(mount.textContent).toContain("within a year: about 10%");
    expect(mount.textContent).toContain("Kept for 1 week");
    const button = mount.querySelector<HTMLButtonElement>(".lab-secrets li button")!;
    expect(button.textContent).toBe("Own up · Aura −3 · trust +2");
    act(() => button.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "own-up-to-secret", secretId: "secret-toaster" }),
    );
  });

  it("says that owning up to a false signature ends the pact", () => {
    show({
      pact: { ...pact, player: "pretending" },
      secrets: { ...nothing, items: [{ ...toaster, livePact: true, trustChange: -4 }] },
    });
    expect(mount.querySelector(".lab-secrets li button")?.textContent).toBe(
      "Own up and leave the pact · Aura −3 · trust −4",
    );
  });

  it("says why it is too late, and disables the button", () => {
    show({
      secrets: {
        ...nothing,
        rule: "silenced",
        route: "outside",
        items: [{ ...toaster, blocker: "Somebody has already spoken up" }],
      },
    });
    expect(mount.textContent).toContain("Somebody has already spoken up");
    expect(mount.textContent).toContain("straight to a newspaper");
    expect(mount.textContent).toContain("told to keep quiet");
    expect(
      mount.querySelector<HTMLButtonElement>(".lab-secrets li button")?.disabled,
    ).toBe(true);
  });

  it("fits a narrow phone without scrolling sideways", () => {
    mount.style.width = "320px";
    show({ pact, secrets: { ...nothing, items: [toaster], yearlyChancePercent: 10 } });
    const panel = mount.querySelector<HTMLElement>(".pact-and-secrets")!;
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  });
});
