import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DomainEvent, EventQueueItemView, GameView } from "@neolab/sim/public";

import type { BrowserGameRuntime } from "../../runtime/index.ts";
import "../../styles/game.css";
import { OverlayHost } from "../overlays/overlay-host.tsx";
import { EventResultDialog, eventResult } from "./event-result-dialog.tsx";

vi.mock("../../app/runtime-provider.tsx", () => ({
  useGameSession: () => ({
    content: {
      copy: {
        messages: {
          "event.match.title": "{AI} could play the world champion",
          "event.match.book.label": "Book the champion",
          "event.match.book.outcome.lost": "It lost. {AI} has asked for a rematch.",
        },
      },
    },
  }),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const item = {
  instanceId: "event:1",
  titleKey: "event.match.title",
  tokens: { AI: "Aquarius" },
  options: [{ optionId: "book", labelKey: "event.match.book.label" }],
} as unknown as EventQueueItemView;

const resolved = (results: unknown): DomainEvent =>
  ({
    kind: "decision-event-resolved",
    instanceId: "event:1",
    optionId: "book",
    results,
  }) as unknown as DomainEvent;

describe("EventResultDialog", () => {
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

  const show = (results: unknown, onContinue = vi.fn()): void => {
    const result = eventResult(item, "book", [resolved(results)]);
    if (result === undefined) throw new Error("A gamble has a result");
    act(() => root.render(<EventResultDialog result={result} onContinue={onContinue} />));
  };

  it("says how the gamble went and what it changed", () => {
    const onContinue = vi.fn();
    show(
      [
        {
          textKey: "event.match.book.outcome.lost",
          settled: true,
          effects: [{ kind: "add-resource", resource: "aura-spendable", amount: -10 }],
        },
      ],
      onContinue,
    );
    expect(mount.querySelector("h2")?.textContent).toBe("Book the champion");
    expect(mount.textContent).toContain("HOW IT WENT // Aquarius could play");
    expect(mount.textContent).toContain("It lost. Aquarius has asked for a rematch.");
    expect(mount.textContent).toContain("−10 Aura");
    act(() => mount.querySelector("button")?.click());
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("is honest when it's too early to say", () => {
    show([{ textKey: "event.match.book.outcome.lost", settled: false, effects: [] }]);
    expect(mount.textContent).toContain("Nothing yet.");
  });

  it("doesn't call a secret nothing", () => {
    show([
      {
        textKey: "event.match.book.outcome.lost",
        settled: true,
        effects: [],
        keptSecret: true,
      },
    ]);
    expect(mount.textContent).toContain("somebody could tell it one day");
    expect(mount.textContent).not.toContain("Nothing else changes.");
  });

  it("follows straight on from the choice, and gives way when it's read", () => {
    const question = {
      ...item,
      definitionId: "base:event.match",
      severity: "decision",
      category: "research",
      bodyKey: "event.match.title",
      deadlineLabel: "",
      evidence: [],
      priority: 1,
      createdAtTick: 1,
      options: [
        {
          optionId: "book",
          labelKey: "event.match.book.label",
          previewKey: "event.match.title",
          enabled: true,
          blockers: [],
          knownCosts: [],
          immediateEffects: [],
          notes: [],
          uncertainty: "precommitted-checks",
          likelihoodPromises: [],
          stakes: [],
          confirmationRequired: false,
          isExpiryDefault: false,
        },
      ],
    } as unknown as EventQueueItemView;
    const runtime = {
      pause: vi.fn(),
      dispatch: () => ({
        domainEvents: [
          resolved([
            { textKey: "event.match.book.outcome.lost", settled: true, effects: [] },
          ]),
        ],
      }),
    } as unknown as BrowserGameRuntime;
    const render = (items: readonly EventQueueItemView[]) =>
      act(() =>
        root.render(
          <OverlayHost
            view={
              {
                meta: { tick: 1 },
                eventQueue: { items },
                endgame: { active: false },
                presentationQueue: [],
                world: { rivals: [] },
              } as unknown as GameView
            }
            runtime={runtime}
            deferredEventIds={new Set()}
            requestedEventId={undefined}
            exclusiveSequenceActive={false}
            userOverlay={undefined}
            onAcknowledgePresentation={vi.fn()}
            onDeferEvent={vi.fn()}
            onCloseRequestedEvent={vi.fn()}
            onEventResolved={vi.fn()}
            onResolveEndgameReturn={vi.fn()}
            onResolveArrival={vi.fn()}
            onInspectPresentation={vi.fn()}
            onProductisePresentation={vi.fn()}
          />,
        ),
      );
    const press = (label: string) =>
      act(() =>
        [...mount.querySelectorAll("button")]
          .find((button) => button.textContent === label)
          ?.click(),
      );
    render([question]);
    press("Book the champion");
    // The next thing in the queue waits until the player has read this one.
    render([{ ...question, instanceId: "event:2" }]);
    expect(mount.querySelector("[data-testid='event-result']")).not.toBeNull();
    expect(mount.querySelector("[data-testid='decision-event-decision']")).toBeNull();
    press("Back to work");
    expect(mount.querySelector("[data-testid='event-result']")).toBeNull();
    expect(mount.querySelector("[data-testid='decision-event-decision']")).not.toBeNull();
  });

  it("doesn't appear after an answer that was certain", () => {
    expect(eventResult(item, "book", [resolved([])])).toBeUndefined();
    expect(eventResult(item, "book", [])).toBeUndefined();
  });
});
