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

  it("shows a win at once, with no second waiting screen after the final callout", () => {
    // The game page was scrolled down when the run ended.
    const page = document.createElement("div");
    page.style.height = "5000px";
    document.body.append(page);
    window.scrollTo(0, 2285);
    expect(window.scrollY).toBeGreaterThan(1000);

    act(() =>
      root.render(
        <EndingScreen
          view={{ meta: { status: "won" }, score: {} } as unknown as GameView}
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

    const heading = document.querySelector("#ending-title");
    expect(heading?.textContent).toBe("A Future Worth Having");
    expect(document.body.textContent).not.toContain("The world is waiting");
    expect(document.activeElement).toBe(document.querySelector(".ending-screen"));
    expect(window.scrollY).toBe(0);
  });
});
