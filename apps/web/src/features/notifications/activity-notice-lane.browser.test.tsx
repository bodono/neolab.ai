import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { warningStory } from "../models/warning-story.ts";
import { ActivityNoticeLane } from "./activity-notice-lane.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function rivalProjectView(completed = 2): GameView {
  return {
    meta: { tick: 12 },
    people: { roster: [] },
    presentationQueue: [],
    decisionLog: [],
    models: { autonomy: {}, candidateProgramme: { components: [] }, safetyPractice: {} },
    facilities: {},
    world: {
      rivals: [
        { labId: "lab:rival:humanic", candidateWorks: { building: 0, completed } },
      ],
      componentAnnouncements: [
        {
          labId: "lab:rival:humanic",
          labName: "Humanic",
          componentType: "project-panopticon",
          componentName: "Project Panopticon",
          kind: "completed",
          tick: 12,
        },
      ],
    },
  } as unknown as GameView;
}

describe("ActivityNoticeLane", () => {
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

  it("says once that a great work can begin, and leads to it", () => {
    const base = rivalProjectView();
    const work = (status: string, blockers: readonly string[]) =>
      ({
        ...base,
        models: {
          ...base.models,
          candidateProgramme: {
            components: [
              {
                componentType: "world-engine",
                displayName: "The World Engine",
                durationWeeks: 26,
                status,
                blockers,
              },
            ],
          },
        },
      }) as unknown as GameView;
    const onInspectWorks = vi.fn();
    const show = (view: GameView): void =>
      act(() => {
        root.render(
          <ActivityNoticeLane
            view={view}
            suppressed={false}
            onAcknowledgePresentation={vi.fn()}
            onInspectAccess={vi.fn()}
            onInspectWarnings={vi.fn()}
            onInspectRival={vi.fn()}
            onInspectResearcher={vi.fn()}
            onInspectWorks={onInspectWorks}
            onPutFirst={vi.fn()}
            onReviewDecision={vi.fn()}
          />,
        );
      });
    show(work("locked", ["Requires Time Sphere"]));
    expect(mount.textContent).not.toContain("The World Engine can begin");
    show(work("available", []));
    expect(mount.textContent).toContain("The World Engine can begin");
    act(() => mount.querySelector<HTMLButtonElement>(".notice-action")?.click());
    expect(onInspectWorks).toHaveBeenCalledOnce();
    show(work("available", []));
    expect(mount.textContent).not.toContain("The World Engine can begin");
  });

  it("says that the pact is over and who kept it, until it is dismissed", () => {
    const pactNews = { key: "pact:12", text: "The pact has run its course. Cards came." };
    act(() => {
      root.render(
        <ActivityNoticeLane
          view={{ ...rivalProjectView(), pactNews }}
          suppressed={false}
          onAcknowledgePresentation={vi.fn()}
          onInspectAccess={vi.fn()}
          onInspectWarnings={vi.fn()}
          onInspectRival={vi.fn()}
          onInspectResearcher={vi.fn()}
          onInspectWorks={vi.fn()}
          onPutFirst={vi.fn()}
          onReviewDecision={vi.fn()}
        />,
      );
    });
    const notice = mount.querySelector(".pact-news");
    expect(notice?.textContent).toContain("Every lab is back at full speed");
    expect(notice?.textContent).toContain("Cards came.");
    act(() => notice?.querySelector("button")?.click());
    expect(mount.querySelector(".pact-news")).toBeNull();
    // The next notice was waiting behind it.
    expect(mount.querySelector(".rival-component-update")).not.toBeNull();
  });

  it("shows rival AGI project updates as a side notice", () => {
    const onInspectRival = vi.fn();
    act(() => {
      root.render(
        <ActivityNoticeLane
          view={rivalProjectView()}
          suppressed={false}
          onAcknowledgePresentation={vi.fn()}
          onInspectAccess={vi.fn()}
          onInspectWarnings={vi.fn()}
          onInspectRival={onInspectRival}
          onInspectResearcher={vi.fn()}
          onInspectWorks={vi.fn()}
          onPutFirst={vi.fn()}
          onReviewDecision={vi.fn()}
        />,
      );
    });

    const notice = mount.querySelector<HTMLElement>(".rival-component-update")!;
    expect(notice).not.toBeNull();
    expect(mount.querySelector("[role='dialog']")).toBeNull();
    expect(notice.textContent).toContain("RIVAL AGI PROGRAMME");
    expect(notice.textContent).toContain("Humanic completed Project Panopticon");
    expect(notice.textContent).toContain("That makes two of its four AGI works.");

    const openButton = [...notice.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.includes("Open rival intelligence"),
    );
    act(() => openButton?.click());
    expect(onInspectRival).toHaveBeenCalledWith("lab:rival:humanic");
  });

  it("says so when a rival has finished the last of its four works", () => {
    act(() => {
      root.render(
        <ActivityNoticeLane
          view={rivalProjectView(4)}
          suppressed={false}
          onAcknowledgePresentation={vi.fn()}
          onInspectAccess={vi.fn()}
          onInspectWarnings={vi.fn()}
          onInspectRival={vi.fn()}
          onInspectResearcher={vi.fn()}
          onInspectWorks={vi.fn()}
          onPutFirst={vi.fn()}
          onReviewDecision={vi.fn()}
        />,
      );
    });
    expect(mount.querySelector(".rival-component-update")?.textContent).toContain(
      "The next strong model it trains could start its clock.",
    );
  });

  it("offers new work the front of the queue, with what that costs", () => {
    const onPutFirst = vi.fn();
    const view = {
      ...rivalProjectView(),
      facilities: {
        queueAdvice: {
          projectId: "project:launch",
          displayName: "Standard launch",
          startsInWeeks: 36,
          firstStartsInWeeks: 1,
          delayed: { displayName: "Fusion Reactor Array", weeks: 4 },
        },
      },
    } as unknown as GameView;
    act(() => {
      root.render(
        <ActivityNoticeLane
          view={view}
          suppressed={false}
          onAcknowledgePresentation={vi.fn()}
          onInspectAccess={vi.fn()}
          onInspectWarnings={vi.fn()}
          onInspectRival={vi.fn()}
          onInspectResearcher={vi.fn()}
          onInspectWorks={vi.fn()}
          onPutFirst={onPutFirst}
          onReviewDecision={vi.fn()}
        />,
      );
    });
    const notice = mount.querySelector<HTMLElement>(".queue-advice");
    expect(notice?.textContent).toContain("Standard launch starts in about 36 weeks");
    expect(notice?.textContent).toContain(
      "Put first, it starts in about 1 week. Fusion Reactor Array then starts 4 weeks later.",
    );
    act(() => notice?.querySelector<HTMLButtonElement>(".notice-action")?.click());
    expect(onPutFirst).toHaveBeenCalledWith("project:launch");
    expect(mount.querySelector(".queue-advice")).toBeNull();
  });

  it("says what the standing order on warnings costs, and leads to its switch", () => {
    const warning = (
      anomalyId: string,
      underlyingCase: "alignment" | "corrigibility" | "deceptive-intent",
      createdAtTick: number,
    ) => ({
      anomalyId,
      underlyingCase,
      createdAtTick,
      severityLabel: "Weak" as const,
      status: "investigating" as const,
      investigationAttempts: 0,
    });
    const onInspectWarnings = vi.fn();
    const text =
      "The team is looking into a warning about Maude-32, for $18B and 20 Aura.";
    const view = {
      ...rivalProjectView(),
      models: {
        autonomy: {},
        candidateProgramme: { components: [] },
        safetyPractice: { warningOrderNews: { key: "warnings:12", text } },
        cards: [
          { displayName: "Maude-3", anomalies: [warning("old", "alignment", 0)] },
          {
            displayName: "Maude-32",
            anomalies: [
              warning("earlier", "corrigibility", 1),
              warning("this", "deceptive-intent", 40),
            ],
          },
        ],
      },
      meta: { ...rivalProjectView().meta, tick: 40 },
    } as unknown as GameView;
    act(() => {
      root.render(
        <ActivityNoticeLane
          view={view}
          suppressed={false}
          onAcknowledgePresentation={vi.fn()}
          onInspectAccess={vi.fn()}
          onInspectWarnings={onInspectWarnings}
          onInspectRival={vi.fn()}
          onInspectResearcher={vi.fn()}
          onInspectWorks={vi.fn()}
          onPutFirst={vi.fn()}
          onReviewDecision={vi.fn()}
        />,
      );
    });
    const notice = mount.querySelector(".warning-order-news");
    expect(notice?.textContent).toContain(text);
    // The order answered at once, so this is where the player reads what it was.
    const { seen } = warningStory({}, warning("this", "deceptive-intent", 40));
    expect(notice?.textContent).toContain(seen);
    act(() => notice?.querySelector<HTMLButtonElement>(".notice-action")?.click());
    expect(onInspectWarnings).toHaveBeenCalledOnce();
    expect(mount.querySelector(".warning-order-news")).toBeNull();
  });

  it("says what a model's access has become, once, and leads back to it", () => {
    vi.useFakeTimers();
    const onInspectAccess = vi.fn();
    const show = (key: string): void => {
      const view = {
        ...rivalProjectView(),
        models: {
          candidateProgramme: { components: [] },
          safetyPractice: {},
          autonomy: {
            latestChange: {
              key,
              summary: "Maude-12 now has access level 2: Supervised research tools.",
            },
          },
        },
      } as unknown as GameView;
      act(() => {
        root.render(
          <ActivityNoticeLane
            view={view}
            suppressed={false}
            onAcknowledgePresentation={vi.fn()}
            onInspectAccess={onInspectAccess}
            onInspectWarnings={vi.fn()}
            onInspectRival={vi.fn()}
            onInspectResearcher={vi.fn()}
            onInspectWorks={vi.fn()}
            onPutFirst={vi.fn()}
            onReviewDecision={vi.fn()}
          />,
        );
      });
    };
    const notice = (): HTMLElement | null =>
      mount.querySelector<HTMLElement>(".access-change");
    try {
      show("access:4");
      expect(notice()?.textContent).toContain("Maude-12 now has access level 2");
      // It leaves by itself, and the older news behind it gets its turn.
      act(() => {
        vi.advanceTimersByTime(12_000);
      });
      expect(notice()).toBeNull();
      expect(mount.querySelector(".rival-component-update")).not.toBeNull();

      show("access:5");
      act(() => notice()?.querySelector<HTMLButtonElement>(".notice-action")?.click());
      expect(onInspectAccess).toHaveBeenCalledOnce();
      expect(notice()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks once more before a decision closes, and says what nobody's answer was", () => {
    const onReviewDecision = vi.fn();
    const show = (view: Partial<GameView>, weeksLeft?: number): void => {
      act(() =>
        root.render(
          <ActivityNoticeLane
            view={{ ...rivalProjectView(), ...view }}
            closing={
              weeksLeft === undefined
                ? undefined
                : {
                    instanceId: "event:letter",
                    title: "A letter from a desk",
                    weeksLeft,
                    otherwise: "Send the brochure with the sunrise",
                  }
            }
            suppressed={false}
            onAcknowledgePresentation={vi.fn()}
            onInspectAccess={vi.fn()}
            onInspectWarnings={vi.fn()}
            onInspectRival={vi.fn()}
            onInspectResearcher={vi.fn()}
            onInspectWorks={vi.fn()}
            onPutFirst={vi.fn()}
            onReviewDecision={onReviewDecision}
          />,
        ),
      );
    };
    const notice = (): HTMLElement | null =>
      mount.querySelector<HTMLElement>(".decision-news");
    show({}, 2);
    expect(notice()?.textContent).toContain("2 WEEKS LEFT TO ANSWER");
    expect(notice()?.textContent).toContain(
      "If nobody answers: Send the brochure with the sunrise",
    );
    act(() => notice()?.querySelector<HTMLButtonElement>(".notice-action")?.click());
    expect(onReviewDecision).toHaveBeenCalledWith("event:letter");
    act(() => notice()?.querySelector<HTMLButtonElement>("header button")?.click());
    show({}, 1);
    expect(notice()).toBeNull();

    const line = {
      tick: 12,
      summary:
        "A letter from a desk. Nobody answered in time, so: Send the brochure with the sunrise.",
      category: "event-resolved",
      relatedIds: [],
    };
    // An answer that the player gave is no news to the player.
    show({ decisionLog: [line] });
    expect(notice()).toBeNull();
    show({ decisionLog: [{ ...line, unanswered: true }] });
    expect(notice()?.textContent).toContain("DECIDED WITHOUT YOU");
    expect(notice()?.textContent).toContain("so: Send the brochure with the sunrise.");
    act(() => notice()?.querySelector<HTMLButtonElement>("header button")?.click());
    expect(notice()).toBeNull();
  });
});
