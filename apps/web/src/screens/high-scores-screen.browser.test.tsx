import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import type { HighScoreEntry } from "@neolab/sim/public";

import "../styles/game.css";
import { HighScoresScreen } from "./high-scores-screen.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("high scores", () => {
  let root: Root;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    root = createRoot(document.querySelector("#mount")!);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it("keeps the longest score clear of its delete button on a phone", async () => {
    await page.viewport(360, 800);
    const extinct = {
      runId: "run:extinct",
      leaderName: "Stan Altmann",
      labName: "ClopenAI",
      endingName: "The Empty Patrol",
      difficultyId: "base:difficulty.unhinged-scaling",
      totalTicks: 653,
      rawScore: -7_999_934_100,
      adjustedScore: -7_999_934_100,
    } as unknown as HighScoreEntry;
    act(() =>
      root.render(
        <HighScoresScreen
          boards={{ "winning-runs": [extinct], "all-finished-runs": [extinct] }}
          busy={false}
          error={undefined}
          onBack={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );

    const row = document.querySelector<HTMLElement>(".high-score-list li")!;
    const score = row.querySelector(".high-score-total > strong")!;
    expect(score.textContent).toBe("-7,999,934,100");
    // Every computer brings its own fonts, and some are half as wide again.
    for (const spacing of ["normal", "6px"]) {
      row.style.letterSpacing = spacing;
      const text = document.createRange();
      text.selectNodeContents(row.querySelector(".high-score-total")!);
      expect(text.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        row.querySelector("button")!.getBoundingClientRect().top,
      );
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
    }
  });
});
