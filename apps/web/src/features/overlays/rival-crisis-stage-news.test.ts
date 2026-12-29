import { describe, expect, it } from "vitest";

import type { GameView } from "../../runtime/index.ts";
import {
  earlierRivalCrisisNews,
  rivalCrisisStageKey,
  rivalDeploymentWarningKey,
  rivalCrisisStagesSeenAtLoad,
  rivalStageOpensWindow,
} from "./rival-crisis-stage-news.ts";

type Announcement = GameView["world"]["crisisStageAnnouncements"][number];

const announcement = (stage: string, tick: number): Announcement =>
  ({
    labId: "lab:rival",
    modelId: "model:rival",
    kind: "advance",
    stage,
    tick,
  }) as unknown as Announcement;

const old = announcement("confirmation", 97);
const latest = announcement("final-review", 99);

const loaded = (autoPauseReasons: readonly string[]): GameView =>
  ({
    meta: { tick: 100 },
    eventQueue: { autoPauseReasons },
    world: { crisisStageAnnouncements: [old, latest] },
  }) as unknown as GameView;

describe("rival news in a loaded game", () => {
  it("does not show again what was closed before the save", () => {
    expect(rivalCrisisStagesSeenAtLoad(loaded([]))).toEqual(
      new Set([rivalCrisisStageKey(old), rivalCrisisStageKey(latest)]),
    );
  });

  it("still shows news whose pause was never answered", () => {
    expect(rivalCrisisStagesSeenAtLoad(loaded(["rival-crisis-stage"]))).toEqual(
      new Set([rivalCrisisStageKey(old)]),
    );
  });

  it("starts empty before there is a game", () => {
    expect(rivalCrisisStagesSeenAtLoad(undefined)).toEqual(new Set());
  });
});

describe("the warning that a rival launch is close", () => {
  const rival = (labId: string, warnedAt: number) =>
    ({
      labId,
      candidateCountdown: {
        modelName: "GBT-23",
        finalDeploymentWarningAtTick: warnedAt,
      },
    }) as unknown as GameView["world"]["rivals"][number];

  it("comes once for each rival, and again only when its launch comes close again", () => {
    const first = rivalDeploymentWarningKey(rival("lab:one", 90));
    expect(rivalDeploymentWarningKey(rival("lab:one", 90))).toBe(first);
    expect(rivalDeploymentWarningKey(rival("lab:two", 90))).not.toBe(first);
    expect(rivalDeploymentWarningKey(rival("lab:one", 110))).not.toBe(first);
  });
});

describe("how often such news has come before", () => {
  it("tells two labs that reach it in the same week apart", () => {
    const entered = (labId: string, tick: number): Announcement => ({
      ...announcement("confirmation", tick),
      labId,
      kind: "entered",
    });
    const first = entered("lab:one", 90);
    const second = entered("lab:two", 90);
    const third = entered("lab:three", 95);
    const between: Announcement = { ...latest, kind: "advanced" };
    const all = [first, between, second, third];
    expect(all.map((news) => earlierRivalCrisisNews(all, news))).toEqual([0, 0, 1, 2]);
  });
});

describe("which rival news opens a window", () => {
  it("is the start and the end, not the stages between them", () => {
    const opens = (kind: string) =>
      rivalStageOpensWindow({ ...latest, kind } as unknown as Announcement);
    expect(opens("entered")).toBe(true);
    expect(opens("completed")).toBe(true);
    expect(opens("advanced")).toBe(false);
  });
});
