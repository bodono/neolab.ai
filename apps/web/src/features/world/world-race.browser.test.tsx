import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadBrowserCompiledContent } from "@neolab/content/browser";
import {
  createNewGame,
  seed128,
  type GameView,
  type NewGameConfig,
} from "@neolab/sim/public";
import { withBaselineModels } from "@neolab/testkit/baseline";

import { BrowserGameRuntime } from "../../runtime/index.ts";
import { WorldWorkspace } from "./world-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

describe("the player's candidate on the World page", () => {
  let root: Root;
  let runtime: BrowserGameRuntime;

  beforeEach(() => {
    document.body.innerHTML = "<div id='mount'></div>";
    root = createRoot(document.querySelector<HTMLDivElement>("#mount")!);
    runtime = new BrowserGameRuntime(
      withBaselineModels(
        createNewGame(
          {
            seed: seed128("0123456789abcdef0123456789abcdef"),
            difficultyId: firstId(content.difficulties) as NewGameConfig["difficultyId"],
            leaderId: firstId(content.leaders) as NewGameConfig["leaderId"],
            mandateId: firstId(content.mandates) as NewGameConfig["mandateId"],
          },
          content,
        ),
        content,
      ),
      content,
      {
        scheduler: {
          now: () => 0,
          requestFrame: () => 1,
          cancelFrame: () => undefined,
        },
      },
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    document.body.replaceChildren();
  });

  function shown(
    playerCandidate: GameView["meta"]["raceEscalation"]["playerCandidate"],
    leader?: GameView["meta"]["raceEscalation"]["leader"],
  ): string {
    const view = runtime.getSnapshot().gameView;
    const race = { ...view.meta.raceEscalation };
    act(() =>
      root.render(
        <WorldWorkspace
          view={{
            ...view,
            meta: {
              ...view.meta,
              raceEscalation: {
                ...race,
                ...(playerCandidate === undefined ? {} : { playerCandidate }),
                ...(leader === undefined ? {} : { leader }),
              },
            },
          }}
          runtime={runtime}
          onOpenDecision={() => undefined}
        />,
      ),
    );
    return document.body.textContent ?? "";
  }

  it("names the stage it has really reached", () => {
    expect(shown(undefined)).not.toMatch(/candidate (is )?live/i);
    const proving = shown({ nominated: true, stageLabel: "proving the claim" });
    expect(proving).toContain("Candidate live · proving the claim");
    expect(proving).toContain("Your candidate is live: proving the claim");
    expect(proving).not.toMatch(/final review/i);
    const waiting = shown({ nominated: false, stageLabel: "ready to nominate" });
    expect(waiting).toContain("Ready to nominate");
    expect(waiting).not.toContain("Your candidate is live");
  });

  it("shows the nominated model, not the newest one", () => {
    const view = runtime.getSnapshot().gameView;
    const newest = view.models.cards.find(({ isCurrentModel }) => isCurrentModel);
    if (newest === undefined) throw new Error("The lab has no model");
    const nominee = {
      ...newest,
      modelId: "model:nominee",
      displayName: "Nominee-1",
      isCurrentModel: false,
    };
    act(() =>
      root.render(
        <WorldWorkspace
          view={{
            ...view,
            models: { ...view.models, cards: [newest, nominee] },
            meta: {
              ...view.meta,
              raceEscalation: {
                ...view.meta.raceEscalation,
                playerCandidate: {
                  nominated: true,
                  stageLabel: "proving the claim",
                  modelId: nominee.modelId,
                },
              },
            },
          }}
          runtime={runtime}
          onOpenDecision={() => undefined}
        />,
      ),
    );
    const card = document.querySelector(".player-score-card")?.textContent;
    expect(card).toContain("Nominee-1");
    expect(card).toContain("nominated model");
    expect(document.body.textContent).not.toContain("No lab has nominated a model yet");
  });

  it("sets the closest rival candidate beside the player's", () => {
    const { leader } = runtime.getSnapshot().gameView.meta.raceEscalation;
    if (leader === undefined) throw new Error("No rival is in the field");
    const text = shown(
      { nominated: true, stageLabel: "proving the claim" },
      { ...leader, phase: "countdown", countdownLabel: "2–18 weeks" },
    );
    expect(text).toContain(
      `Your candidate is live: proving the claim. ${leader.labName} has one too: 2–18 weeks`,
    );
  });

  it("says the player is in front only when no guess about the rival is higher", () => {
    const { leader } = runtime.getSnapshot().gameView.meta.raceEscalation;
    if (leader === undefined) throw new Error("No rival is in the field");
    const measured = {
      ...leader,
      phase: "capability",
      capabilityRange: [9, 30],
      capabilityConfidence: "low",
    } as const;
    const ahead = shown(undefined, { ...measured, playerCapability: 30.8 });
    expect(ahead).toContain(`You are out in front. ${leader.labName} is closest behind`);
    expect(ahead).toContain("Your best model measures 30.8");
    const unsure = shown(undefined, { ...measured, playerCapability: 29 });
    expect(unsure).toContain(`You and ${leader.labName} are neck and neck`);
    expect(unsure).not.toContain("out in front");
    const behind = shown(undefined, { ...measured, playerCapability: 12 });
    expect(behind).toContain(`${leader.labName} leads the field`);
    const unknown = shown(undefined, {
      labId: leader.labId,
      labName: leader.labName,
      phase: "capability",
      playerCapability: 1.4,
      worksComplete: 0,
      worksBuilding: 0,
      worksTotal: 4,
    });
    expect(unknown).toContain("Nobody outside the labs knows who is ahead");
    expect(unknown).not.toContain("leads the field");
  });

  it("says which former stars make a rival faster, and for how much longer", () => {
    const view = runtime.getSnapshot().gameView;
    const show = (formerStars: readonly { displayName: string; weeksLeft: number }[]) => {
      act(() =>
        root.render(
          <WorldWorkspace
            view={{
              ...view,
              world: {
                ...view.world,
                rivals: view.world.rivals.map((rival, index) =>
                  index === 0
                    ? {
                        ...rival,
                        formerStars,
                        formerStarsPercent: formerStars.length * 8,
                      }
                    : rival,
                ),
              },
            }}
            runtime={runtime}
            onOpenDecision={() => undefined}
          />,
        ),
      );
      return document.body.textContent ?? "";
    };
    expect(show([])).not.toContain("left you for this lab");
    expect(show([{ displayName: "Star One", weeksLeft: 40 }])).toContain(
      "Star One left you for this lab. It works 8% faster, for up to 40 more weeks.",
    );
    expect(
      show([
        { displayName: "Star Two", weeksLeft: 104 },
        { displayName: "Star One", weeksLeft: 40 },
      ]),
    ).toContain(
      "Star Two and Star One left you for this lab. It works 16% faster, for up to 104 more weeks.",
    );
  });
});
