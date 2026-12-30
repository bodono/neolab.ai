import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../audio/audio-control.tsx", () => ({ AudioControl: () => null }));

import type { BrowserPostRunAudit, GameView } from "../../runtime/index.ts";
import { EndingScreen } from "./ending-screen.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("ending screen", () => {
  let root: Root;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    root = createRoot(document.querySelector("#mount")!);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  function show(view: object): void {
    act(() =>
      root.render(
        <EndingScreen
          view={view as unknown as GameView}
          audit={
            {
              ending: {
                id: "base:ending.test-win",
                displayName: "A Future Worth Having",
                endingClass: "victory",
                consequence: "none",
                epilogue: "It worked.",
                aftermathTimeline: [],
                mechanicalCause: "The launch held.",
                endedAtWeek: 140,
              },
              mechanicalCauses: {
                weakestGates: [],
                evidenceAvailableBeforeFailure: [],
                irreducibleUncertainty: [],
                strategicAlternatives: [],
              },
              earlierAttempts: [],
            } as unknown as BrowserPostRunAudit
          }
          onRestart={() => Promise.resolve(undefined)}
          onHighScores={vi.fn()}
          highScoreBoards={{} as never}
          highScoreBusy={false}
          highScoreError={undefined}
          onDeleteHighScore={vi.fn()}
        />,
      ),
    );
  }

  it("shows a win at once, with no second waiting screen after the final callout", () => {
    // The game page was scrolled down when the run ended.
    const page = document.createElement("div");
    page.style.height = "5000px";
    document.body.append(page);
    window.scrollTo(0, 2285);
    expect(window.scrollY).toBeGreaterThan(1000);

    show({ meta: { status: "won" }, score: {} });

    const heading = document.querySelector("#ending-title");
    expect(heading?.textContent).toBe("A Future Worth Having");
    expect(document.body.textContent).not.toContain("The world is waiting");
    expect(document.activeElement).toBe(document.querySelector(".ending-screen"));
    expect(window.scrollY).toBe(0);
  });

  it("says what the ending did to the score, and drops multipliers below zero", () => {
    const score = (rawScore: number, adjustedScore: number, endingVerdict: string) => ({
      meta: { status: "lost" },
      finance: { valuation: { peakMarkLabel: "$12B" } },
      score: {
        categories: [],
        endingVerdict,
        final: {
          rawScore,
          adjustedScore,
          difficultyMultiplier: 1.5,
          victoryClassMultiplier: 0.5,
          leaderboardEligibility: "local-only",
        },
      },
    });
    const panel = (): string =>
      document.querySelector(".ending-score")?.textContent ?? "no score panel";

    show(score(100_000, 75_000, "The ending halves your score."));
    expect(panel()).toContain("75,000 points");
    expect(panel()).toContain("How it ended×0.50");
    expect(panel()).toContain("The ending halves your score.");

    show(score(-7_999_900_000, -7_999_900_000, "Nobody is left to count the points."));
    expect(panel()).toContain("-7,999,900,000 points");
    expect(panel()).not.toContain("How it ended");
    expect(panel()).toContain("Nobody is left to count the points.");
  });
});
