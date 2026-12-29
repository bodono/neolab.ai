import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import type {
  CandidateArrivalPresentationQueueItemView,
  GameView,
} from "@neolab/sim/public";
import { stateWithTwoCandidates } from "@neolab/testkit/endgame";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import { OverlayHost } from "./overlay-host.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function newRuntime(): BrowserGameRuntime {
  return new BrowserGameRuntime(stateWithTwoCandidates(content), content, {
    scheduler: {
      now: () => 0,
      requestFrame: () => 1,
      cancelFrame: () => undefined,
    },
  });
}

/** The same week with facts of the test's choosing. */
function withArrival(
  view: GameView,
  change: Partial<CandidateArrivalPresentationQueueItemView>,
): GameView {
  return {
    ...view,
    eventQueue: { ...view.eventQueue, items: [] },
    presentationQueue: view.presentationQueue
      .filter(({ kind }) => kind === "candidate-arrival")
      .map((item) => ({ ...item, ...change }) as typeof item),
  };
}

describe("the arrival of the player's own candidate", () => {
  let root: Root;
  let mount: HTMLDivElement;
  let runtime: BrowserGameRuntime;
  const onResolveArrival = vi.fn();

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
    runtime = newRuntime();
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.clearAllMocks();
  });

  function show(change: Partial<CandidateArrivalPresentationQueueItemView> = {}): {
    readonly item: CandidateArrivalPresentationQueueItemView;
  } {
    const view = withArrival(runtime.getView(), change);
    const item = view.presentationQueue[0];
    if (item?.kind !== "candidate-arrival") throw new Error("No arrival in the scenario");
    act(() =>
      root.render(
        <OverlayHost
          view={view}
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
          onResolveArrival={onResolveArrival}
          onInspectPresentation={vi.fn()}
          onProductisePresentation={vi.fn()}
        />,
      ),
    );
    return { item };
  }

  function button(label: string): HTMLButtonElement {
    const found = [...mount.querySelectorAll("button")].find((candidate) =>
      candidate.textContent.includes(label),
    );
    if (found === undefined) throw new Error(`No button says ${label}`);
    return found;
  }

  function text(label: string): string {
    return mount.querySelector(`[aria-label="${label}"]`)?.textContent ?? "";
  }

  it("tells a lab that tested nothing that it would be guessing", () => {
    const { item } = show();
    expect(mount.querySelector("h2")?.textContent).toBe(
      `${item.modelDisplayName} might be the one`,
    );
    expect(text("Is it real?")).toContain(item.genuineChance?.label);
    expect(text("What your tests say")).toContain("so you would be guessing");
    expect(text("What nobody knows")).toContain("Only a launch settles that");
    expect(text("What nobody knows")).toContain("Never tested: alignment");
    expect(text("The race")).toContain("No rival is preparing a launch yet.");
  });

  it("shows a lab that did test what each trait looks like, and what stays open", () => {
    show({
      safety: {
        headline: "Incomplete",
        measured: [
          { label: "Alignment", reading: "reassuring" },
          { label: "Corrigibility", reading: "uncertain" },
          { label: "Deceptive intent", reading: "concerning" },
        ],
        untested: ["Situational awareness"],
        caught: ["It wrote to an address outside the lab."],
      },
    });
    const tests = text("What your tests say");
    expect(tests).toContain(
      "What you have seen it do: It wrote to an address outside the lab.",
    );
    expect(tests).toContain("Alignment Looks good");
    expect(tests).toContain("Corrigibility Unclear");
    expect(tests).toContain("Deceptive intent Looks bad");
    const unknown = text("What nobody knows");
    expect(unknown).toContain("Never tested: situational awareness.");
    expect(unknown).toContain("One trait was tested and is still unclear.");
    // Good tests never empty this list: some of it stays open until the launch.
    expect(unknown).toContain("Only a launch settles that");
  });

  it("offers the next test at its real length and price, or says why it can't start", () => {
    const test = {
      displayName: "Independent Audit",
      quickestWeeks: 1,
      durationWeeks: 8,
      cashCostMillions: 0,
      auraCost: 0,
      testsRunning: 0,
    };
    show({ nextTest: test });
    expect(button("Test it first").textContent).toContain(
      "Independent Audit: 1 to 8 weeks, depending on the compute you give it.",
    );
    show({ nextTest: { ...test, quickestWeeks: 8 } });
    expect(button("Test it first").textContent).toContain(
      "Independent Audit: about 8 weeks.",
    );
    show({ nextTest: { ...test, blocker: "Insufficient cash" } });
    const blocked = button("Test it first").textContent;
    expect(blocked).toContain(
      "Independent Audit can't start this week. Insufficient cash.",
    );
    expect(blocked).not.toContain("8 weeks");
  });

  it("does not greet every waiting model with the same sentence", () => {
    const greetings = [0, 1, 2, 3].map((earlierArrivals) => {
      show({ justTrained: false, earlierArrivals });
      return mount
        .querySelector("h2")
        ?.closest("section")
        ?.querySelector("p:not(.eyebrow)")?.textContent;
    });
    expect(new Set(greetings).size).toBe(4);
  });

  it("says how long a shutdown would really take", () => {
    show({ shutdownWait: { weeks: 26, weeksIfResisted: 39, keepsAnother: false } });
    expect(mount.textContent).toContain(
      "The lab then has to recover for 26 weeks, or 39 if it resists.",
    );
    show({ shutdownWait: { weeks: 4, weeksIfResisted: 8, keepsAnother: true } });
    expect(mount.textContent).toContain(
      "The lab checks for copies for 4 weeks, or 8 if it resists, and then you can nominate another.",
    );
  });

  it("does not ask again whether a proven line is real", () => {
    show({
      lineageFinding: {
        genuine: true,
        resolutionTick: 1,
        confirmedBy: "launch",
      } as never,
    });
    expect(mount.querySelector("h2")?.textContent).toContain("is the real thing");
    expect(text("What nobody knows")).not.toContain("Only a launch settles that");
  });

  it("nominates through the formal order, and can go back from it", () => {
    const { item } = show({ othersOffered: 0 });
    act(() => button("Nominate it").click());
    expect(mount.textContent).toContain(`Nominate ${item.modelDisplayName}?`);
    act(() => button("Go back").click());
    expect(mount.textContent).toContain("might be the one");
    expect(onResolveArrival).not.toHaveBeenCalled();

    act(() => button("Nominate it").click());
    act(() => button(`Nominate ${item.modelDisplayName}`).click());
    expect(onResolveArrival).toHaveBeenCalledWith(item.key, item.modelId, "nominated");
    const { endgame, presentationQueue } = runtime.getView();
    expect(endgame.active && endgame.stage).toBe("confirmation");
    expect(presentationQueue.some(({ kind }) => kind === "candidate-arrival")).toBe(
      false,
    );
  });

  it("sends a lab with several candidates to compare them", () => {
    const { item } = show();
    expect(item.othersOffered).toBe(1);
    expect(mount.textContent).not.toContain("Nominate it");
    act(() => button("Compare your candidates").click());
    expect(onResolveArrival).toHaveBeenCalledWith(item.key, item.modelId, "compare");
  });

  it("offers to test, to shut down or to wait", () => {
    const { item } = show();
    act(() => button("Test it first").click());
    act(() => button("Shut it down").click());
    act(() => button("Decide later").click());
    expect(onResolveArrival.mock.calls).toEqual([
      [item.key, item.modelId, "test"],
      [item.key, item.modelId, "retire"],
      [item.key, item.modelId, "later"],
    ]);
  });

  it("offers no further test when the model has had them all", () => {
    show({ nextTest: undefined } as never);
    expect(mount.textContent).not.toContain("Test it first");
  });
});
