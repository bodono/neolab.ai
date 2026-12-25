import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../styles/game.css";
import { AudioEventNotices } from "./audio-event-notices.tsx";
import type { GameAudioNotice } from "./use-game-audio.ts";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const notices = ["Oldest", "Middle", "Newest"].map((title): GameAudioNotice => ({
  cueId: "paper-discovered",
  occurrenceKey: title,
  notice: {
    title: `${title}: Humanoid Robots Now Exceed Human Skilled Trades`,
    detail: "Your lab has made a research discovery. Publishing it can wait.",
    tone: "positive",
  },
}));

describe("a stack of event cards", () => {
  let root: Root;

  function show(raceOn: boolean): void {
    act(() =>
      root.render(
        <main className="game-shell">
          {raceOn ? <section className="race-bar">THE RACE</section> : null}
          <AudioEventNotices
            notices={notices}
            onDismiss={vi.fn()}
            onDismissAll={vi.fn()}
          />
        </main>,
      ),
    );
  }

  const cards = (): HTMLElement[] =>
    [...document.querySelectorAll<HTMLElement>(".audio-event-notice")].filter(
      (card) => card.getBoundingClientRect().height > 0,
    );
  const detailOf = (card: HTMLElement | undefined): number =>
    card?.querySelector("p")?.getBoundingClientRect().height ?? 0;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    root = createRoot(document.querySelector("#mount")!);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("shows the newest in full and the others by title", () => {
    show(false);
    const [newest, ...older] = cards();
    expect(newest?.textContent).toContain("Newest");
    expect(detailOf(newest)).toBeGreaterThan(0);
    expect(older).toHaveLength(2);
    for (const card of older) {
      expect(detailOf(card)).toBe(0);
      expect(
        card.querySelector("button")?.getBoundingClientRect().height,
      ).toBeGreaterThan(0);
      expect(card.offsetHeight).toBeLessThan((newest?.offsetHeight ?? 0) * 0.7);
    }
  });

  it("shows only the newest while the race strip is on screen", () => {
    show(true);
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.textContent).toContain("Newest");
    expect(document.querySelector(".audio-event-notices-toolbar")?.textContent).toContain(
      "3 NOTIFICATIONS",
    );
  });
});
