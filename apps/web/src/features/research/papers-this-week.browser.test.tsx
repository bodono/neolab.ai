import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResearchPaperView } from "@neolab/sim/public";

import type { BrowserGameRuntime, GameView } from "../../runtime/index.ts";
import { PaperOrderSetting } from "./paper-order.tsx";
import { PaperDossierDialog, PapersThisWeekDialog } from "./research-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const papers = ["one", "two", "three"].map(
  (id, index) =>
    ({
      paperId: `paper:${id}`,
      title: `Paper ${id}`,
      playerSummary: `What paper ${id} found.`,
      publicationAuraAward: index + 1,
      publicationScoreAward: 600,
      unlockLabels: [],
    }) as unknown as ResearchPaperView,
);

describe("several papers in one week", () => {
  let root: Root;
  let mount: HTMLDivElement;
  const dispatch = vi.fn();
  const onDecided = vi.fn();
  const onRead = vi.fn();
  const view = {
    meta: { tick: 900 },
    identity: { labId: "lab:player" },
    research: { papers: [], pendingPublicationPaperIds: ["paper:one"] },
    politics: { office: {} },
  } as unknown as GameView;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    mount = document.querySelector<HTMLDivElement>("#mount")!;
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.clearAllMocks();
  });

  function show(allowed: boolean, week = papers, shown = view): HTMLButtonElement[] {
    const runtime = {
      dispatch,
      getView: () => shown,
      validate: () => ({ ok: allowed }),
    } as unknown as BrowserGameRuntime;
    act(() =>
      root.render(
        <PapersThisWeekDialog
          papers={week}
          runtime={runtime}
          view={shown}
          onDecided={onDecided}
          onRead={onRead}
        />,
      ),
    );
    return [...mount.querySelectorAll<HTMLButtonElement>("button")];
  }

  it("publishes them all with one press, and says what that brings", () => {
    const publish = show(true).at(-2);
    expect(mount.querySelector("h2")?.textContent).toBe("Three papers are waiting");
    expect(publish?.textContent).toBe("Publish all · +6 Aura · +1,800 score");
    act(() => publish?.click());
    expect(dispatch.mock.calls.map(([command]) => command as unknown)).toEqual(
      papers.map(
        ({ paperId }) =>
          expect.objectContaining({ paperId, policy: "publish-openly" }) as unknown,
      ),
    );
    expect(onDecided).toHaveBeenCalledWith(papers.map(({ paperId }) => paperId));
  });

  it("keeps them all secret with one press, and says what that risks", () => {
    const keep = show(true).at(-1);
    expect(keep?.textContent).toBe("Keep all secret");
    expect(mount.textContent).not.toContain("somebody could reveal");
    act(() => keep?.click());
    expect(dispatch.mock.calls.map(([command]) => command as unknown)).toEqual(
      papers.map(
        ({ paperId }) =>
          expect.objectContaining({ paperId, policy: "keep-secret" }) as unknown,
      ),
    );
    expect(onDecided).toHaveBeenCalledWith(papers.map(({ paperId }) => paperId));

    show(
      true,
      papers.map((paper) => ({ ...paper, secretIfKept: true })),
    );
    expect(mount.textContent).toContain("a secret that somebody could reveal");
  });

  it("offers one answer for every later paper, once the lab has met a few", () => {
    show(true);
    expect(mount.querySelector("input[type=checkbox]")).toBeNull();

    const settled = papers.map((paper) => ({
      ...paper,
      worldFirst: true,
      playerHasDiscovered: true,
      publicationPolicy: "publish-openly",
    }));
    const experienced = {
      ...view,
      research: { ...view.research, papers: settled },
    } as unknown as GameView;
    const publish = show(true, papers, experienced).at(-2);
    const box = mount.querySelector<HTMLInputElement>("input[type=checkbox]");
    expect(box?.compareDocumentPosition(publish as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    act(() => box?.click());
    expect(dispatch).not.toHaveBeenCalled();
    act(() => publish?.click());
    expect(dispatch).toHaveBeenCalledTimes(papers.length + 1);
    expect(dispatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "set-paper-order", order: "publish-openly" }),
    );
  });

  it("lets the Research page change that answer, or ask again", () => {
    const setting = (research: object, warnings = {}): void => {
      const changed = {
        ...view,
        research: { ...view.research, ...research },
        politics: { office: { promise: { warnings } } },
      } as unknown as GameView;
      act(() =>
        root.render(
          <PaperOrderSetting
            runtime={{ dispatch } as unknown as BrowserGameRuntime}
            view={changed}
          />,
        ),
      );
    };
    setting({});
    expect(mount.textContent).toBe("");
    setting({ paperOrder: "keep-secret" });
    const select = mount.querySelector("select");
    expect(select?.value).toBe("keep-secret");
    expect(mount.textContent).not.toContain("Hester Tarn");
    act(() => {
      if (select === null) return;
      select.value = "ask";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "set-paper-order", order: "ask" }),
    );
    setting({ paperOrder: "keep-secret" }, { secret: "It breaks your promise." });
    expect(mount.textContent).toContain("so new papers ask you first");
  });

  it("opens one paper on its own, where it can be kept secret", () => {
    const second = show(true)[1];
    act(() => second?.click());
    expect(onRead).toHaveBeenCalledWith("paper:two");
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not offer what the rules refuse", () => {
    expect(
      show(false)
        .slice(-2)
        .map(({ disabled }) => disabled),
    ).toEqual([true, true]);
  });

  it("says when keeping a paper to itself would be a secret", () => {
    const keptAs = (extra: Partial<ResearchPaperView>, promise?: object): string => {
      const shown = { ...view, politics: { office: { promise } } } as unknown as GameView;
      const paper = {
        ...papers[0],
        authors: [],
        archiveExplanation: "",
        insideBaseball: "",
        worldFirst: true,
        discoveredAtTick: 899,
        discovererLabName: "The lab",
        realWorldResearcherCredits: [],
        ...extra,
      } as unknown as ResearchPaperView;
      const runtime = {
        dispatch,
        getView: () => view,
        validate: () => ({ ok: true, preview: { summary: "" } }),
      } as unknown as BrowserGameRuntime;
      act(() =>
        root.render(
          <PaperDossierDialog
            paper={paper}
            runtime={runtime}
            view={shown}
            onClose={() => undefined}
            onOpenResearch={() => undefined}
            onInspectResearcher={() => undefined}
          />,
        ),
      );
      return mount.querySelector("[data-policy='keep-secret']")?.textContent ?? "";
    };
    expect(keptAs({})).toContain("Rivals must rediscover");
    expect(keptAs({})).not.toContain("somebody could reveal");
    expect(keptAs({ secretIfKept: true })).toContain(
      "Becomes a secret that somebody could reveal",
    );
    const secret = "That breaks your promise.";
    expect(keptAs({})).not.toContain(secret);
    expect(keptAs({}, { warnings: { secret } })).toContain(secret);
  });
});
