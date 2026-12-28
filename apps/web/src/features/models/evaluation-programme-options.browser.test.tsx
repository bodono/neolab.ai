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

import { evaluationCommand } from "../../app/command-builders.ts";
import { BrowserGameRuntime } from "../../runtime/index.ts";
import { EvaluationProgrammeOptions } from "./models-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const content = loadBrowserCompiledContent();

function firstId(record: Readonly<Record<string, unknown>>): string {
  const id = Object.keys(record)[0];
  if (id === undefined) throw new Error("Required content is missing");
  return id;
}

describe("the list of tests a model can take", () => {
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
        scheduler: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined },
      },
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    runtime.dispose();
    document.body.replaceChildren();
  });

  it("asks for a speed only when a slower one would spare real compute", () => {
    const view = runtime.getSnapshot().gameView;
    const model = view.models.cards[0];
    const test = Object.values(content.evaluations.definitions).find(
      (definition) => definition.playerStartable && definition.ladderRung === 1,
    );
    const quoted =
      test === undefined ? undefined : model?.evaluationCommitments?.[test.id];
    const [option] = quoted?.pacingOptions ?? [];
    if (
      model === undefined ||
      test === undefined ||
      quoted === undefined ||
      option === undefined
    ) {
      throw new Error("fixture incomplete");
    }
    const pressed = (
      ...paces: readonly (readonly [weeks: number, share: number])[]
    ): number | "asks" => {
      let answer: number | "asks" | undefined;
      const pacingOptions = paces.map(([durationWeeks, share]) => ({
        ...option,
        durationWeeks,
        availableTeraflops: 100,
        requiredTeraflops: share,
        feasible: share <= 100,
      }));
      act(() =>
        root.render(
          <EvaluationProgrammeOptions
            content={content}
            onChoose={(_, weeks) => {
              answer = weeks ?? "asks";
            }}
            runtime={runtime}
            selected={{
              ...model,
              evaluationCommitments: {
                ...model.evaluationCommitments,
                [test.id]: {
                  ...quoted,
                  totalFlopLabel: "4.28 zettaFLOP",
                  pacingOptions,
                },
              },
            }}
            view={view}
          />,
        ),
      );
      const card = [...document.querySelectorAll("article")].find(
        (article) => article.querySelector("h3")?.textContent === test.displayName,
      );
      act(() => card?.querySelector("button")?.click());
      if (answer === undefined) throw new Error("the test could not be pressed");
      // The bill only offers a choice of speed to a player who will be asked for one.
      const bill = card?.querySelector("dl")?.textContent ?? "";
      expect(bill.includes("choose 1–16 weeks")).toBe(answer === "asks");
      return answer;
    };
    expect(pressed([4, 2], [1, 8])).toBe(1);
    expect(pressed([1, 40], [4, 10])).toBe("asks");
    expect(pressed([1, 140], [4, 35])).toBe("asks");
    expect(pressed([3, 40])).toBe(3);
  });

  it("only calls a test used once its report is in", () => {
    const view = runtime.getSnapshot().gameView;
    const model = view.models.cards[0];
    const test = Object.values(content.evaluations.definitions).find(
      (definition) => definition.playerStartable && definition.ladderRung === 1,
    );
    if (model === undefined || test === undefined) throw new Error("fixture incomplete");
    const read = (selected: GameView["models"]["cards"][number]): string => {
      act(() =>
        root.render(
          <EvaluationProgrammeOptions
            content={content}
            onChoose={() => undefined}
            runtime={runtime}
            selected={selected}
            view={runtime.getSnapshot().gameView}
          />,
        ),
      );
      const card = [...document.querySelectorAll("article")].find(
        (article) => article.querySelector("h3")?.textContent === test.displayName,
      );
      return card?.querySelector("button")?.textContent ?? "no such test";
    };
    expect(read(model)).toMatch(/^(Run|Add) /u);

    const receipt = runtime.dispatch(evaluationCommand(view, model.modelId, test.id));
    expect(receipt.fault).toBeUndefined();
    expect(read(model)).toBe("Under way, or in the queue");

    // The list only asks which test a report came from.
    const report = {
      definitionId: test.id,
    } as unknown as (typeof model.evaluations)[number];
    expect(read({ ...model, evaluations: [report] })).toBe("Already used for this model");
  });
});
