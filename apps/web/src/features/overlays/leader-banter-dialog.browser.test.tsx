import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LeaderBanterPresentationQueueItemView } from "@neolab/sim/public";

import "../../styles/game.css";
import { LeaderBanterDialog } from "./leader-banter-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const scene: LeaderBanterPresentationQueueItemView = {
  key: "leader-banter:example",
  kind: "leader-banter",
  attention: "modal",
  tone: "tease",
  venue: "podcast",
  venueLabel: "The Swarkesh Podcast",
  headline: "Two leaders are asked who has the best slides",
  lines: [
    { by: { role: "host" }, text: "Who has the best slides?" },
    {
      by: {
        role: "leader",
        leaderId: "base:leader.sam-altmann",
        name: "Stan Altmann",
        labName: "ClopenAI",
      },
      text: "We do not use slides. We use a single very confident sentence.",
    },
    { by: { role: "narrator" }, text: "He is reading it from a slide." },
  ],
  note: "The episode is four hours long.",
  createdAtTick: 60,
};

describe("LeaderBanterDialog", () => {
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

  it("shows who said what and offers nothing to choose", () => {
    const onAcknowledge = vi.fn();
    act(() =>
      root.render(<LeaderBanterDialog item={scene} onAcknowledge={onAcknowledge} />),
    );

    const dialog = mount.querySelector<HTMLElement>("[role='dialog']")!;
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)).toBe(
      dialog.querySelector("h2"),
    );
    expect(dialog.textContent).toContain("The Swarkesh Podcast");
    expect(dialog.textContent).toContain("Just talk. Nothing in the game changes.");
    const lines = [...dialog.querySelectorAll("li")];
    expect(lines.map((line) => line.querySelectorAll("svg").length > 0)).toEqual([
      false,
      true,
      false,
    ]);
    expect(lines[1]?.textContent).toContain("Stan Altmann ClopenAI");

    const buttons = dialog.querySelectorAll("button");
    expect(buttons).toHaveLength(1);
    act(() => buttons[0]?.click());
    expect(onAcknowledge).toHaveBeenCalledOnce();
  });
});
