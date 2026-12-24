import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const manager = vi.hoisted(() => ({
  playCue: vi.fn(),
  setMusicState: vi.fn(),
  suggestLaboratoryTrack: vi.fn(),
}));
const audio = vi.hoisted((): { value: unknown } => ({ value: undefined }));

vi.mock("./audio-provider.tsx", () => ({ useAudio: () => audio.value }));
vi.mock("./audio-presentation.ts", () => ({
  alarmCueForVisiblePresentation: () => undefined,
  cuesForDomainEvents: (events: unknown) => events,
  musicSuggestionForDomainEvent: () => undefined,
  resolveMusicState: () => ({ kind: "laboratory" }),
}));

import type { BrowserGameRuntime } from "../runtime/index.ts";
import { AudioEventNotices } from "./audio-event-notices.tsx";
import { useGameAudio } from "./use-game-audio.ts";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Listener = (snapshot: unknown) => void;

function request(name: string, hasOwnWindow = false): Record<string, unknown> {
  return {
    cueId: `cue-${name}`,
    occurrenceKey: name,
    ...(hasOwnWindow ? { hasOwnWindow: true } : {}),
    notice: { title: name, detail: `${name} detail`, tone: "neutral" },
  };
}

describe("event cards and sounds", () => {
  let root: Root;
  let listener: Listener | undefined;
  let runtime: BrowserGameRuntime;

  function Harness(): ReactElement {
    const { notices, dismissNotice, dismissAllNotices } = useGameAudio(
      runtime,
      undefined,
      "lab",
    );
    return (
      <AudioEventNotices
        notices={notices}
        onDismiss={dismissNotice}
        onDismissAll={dismissAllNotices}
      />
    );
  }

  function receive(requests: readonly unknown[], status = "active"): void {
    act(() =>
      listener?.({
        gameView: { meta: { status } },
        lastReceipt: { domainEvents: requests, tick: 1 },
      }),
    );
  }

  function titles(): string[] {
    return [...document.querySelectorAll(".audio-event-notice > strong")].map(
      (title) => title.textContent,
    );
  }

  function playedCues(): unknown[] {
    return manager.playCue.mock.calls.map(([cue]) => cue as unknown);
  }

  function wait(milliseconds: number): void {
    act(() => {
      vi.advanceTimersByTime(milliseconds);
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    audio.value = {
      manager,
      playbackState: "playing",
      setMusicState: vi.fn(),
    };
    document.body.innerHTML = "<div id='mount'></div>";
    runtime = {
      subscribe: (next: Listener) => {
        listener = next;
        return () => undefined;
      },
    } as unknown as BrowserGameRuntime;
    root = createRoot(document.querySelector("#mount")!);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.documentElement.removeAttribute("data-modal-open");
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it("keeps the newest three cards", () => {
    receive([request("one"), request("two")]);
    receive([request("three"), request("four")]);
    expect(titles()).toEqual(["four", "three", "two"]);
  });

  it("lets a card leave by itself once it has been readable for a while", () => {
    receive([request("one")]);
    wait(8_000);
    receive([request("two")]);
    wait(7_000);
    expect(titles()).toEqual(["two"]);
    wait(8_000);
    expect(titles()).toEqual([]);
  });

  it("does not age a card behind an open window", () => {
    receive([request("one")]);
    document.documentElement.setAttribute("data-modal-open", "true");
    wait(60_000);
    expect(titles()).toEqual(["one"]);
    document.documentElement.removeAttribute("data-modal-open");
    wait(15_000);
    expect(titles()).toEqual([]);
  });

  it("plays one sound at a time, and only for a card still on screen", () => {
    receive([request("one"), request("two"), request("three"), request("four")]);
    expect(playedCues()).toEqual(["cue-two"]);
    wait(3_900);
    expect(playedCues()).toEqual(["cue-two"]);
    wait(200);
    expect(playedCues()).toEqual(["cue-two", "cue-three"]);
    wait(4_000);
    expect(playedCues()).toEqual(["cue-two", "cue-three", "cue-four"]);
  });

  it("sounds an event that has its own window without adding a card", () => {
    receive([request("window", true)]);
    expect(playedCues()).toEqual(["cue-window"]);
    expect(titles()).toEqual([]);
  });

  it("clears the cards when the run ends, and sounds the ending at once", () => {
    receive([request("one"), request("two")]);
    receive([request("ending")], "won");
    expect(titles()).toEqual([]);
    expect(playedCues()).toEqual(["cue-one", "cue-ending"]);
    wait(20_000);
    expect(playedCues()).toEqual(["cue-one", "cue-ending"]);
  });
});
