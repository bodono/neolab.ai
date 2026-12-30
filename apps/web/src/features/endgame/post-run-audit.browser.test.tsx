import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";

import type { BrowserPostRunAudit } from "../../runtime/index.ts";
import "../../styles/game.css";
import { PostRunAudit } from "./ending-screen.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function auditFixture(): BrowserPostRunAudit {
  return {
    seed: "audit-fixture-seed",
    ending: {
      id: "base:ending.false-dawn",
      displayName: "False Dawn",
      endingClass: "survival",
      consequence: "none",
      epilogue: "The claim did not survive contact with the world.",
      aftermathTimeline: [],
      mechanicalCause: "The deployed candidate was not a genuine superintelligence.",
      endedAtWeek: 140,
    },
    mechanicalCauses: {
      weakestGates: [],
      evidenceAvailableBeforeFailure: [],
      irreducibleUncertainty: [],
      strategicAlternatives: [],
    },
    epilogueAudit: {
      belief: "The latest capability proof came back disputed.",
      truth: "Aquarius-7 was not a superintelligence. Nor was any later version of it.",
      verdict: "not-genuine",
      pivotalMoment: {
        week: 118,
        title: "Aquarius-7: disputed",
        observableEvidence: "Independent teams reproduced only part of the broad claim.",
        remainingChoice: "The launch could still have been stopped.",
      },
    },
    lineageTruth: [
      {
        lineageId: "lineage:aquarius",
        ownerLabId: "lab:player",
        ownerLabName: "Neolab",
        isPlayerLineage: true,
        firstQualifyingModelId: "model:aquarius-7",
        firstQualifyingModelName: "Aquarius-7",
        firstQualifyingWeek: 104,
        firstQualifyingFrontierCapability: 92,
        firstQualifyingBreadth: 87,
        probabilityAtFirstCrossing: 0.325,
        superintelligenceTruth: "not-genuine",
        draw: 0.73,
        randomKey: "lineage-si/forensic-key",
        rulesVersion: "0.3",
        nominatedModelId: "model:aquarius-7",
        variants: [
          {
            modelId: "model:aquarius-7",
            displayName: "Aquarius-7",
            generationIndex: 7,
            trainedAtWeek: 104,
            frontierCapability: 92,
            inherited: false,
            candidateLifecycle: "verified-isolated-archive",
          },
        ],
      },
    ],
    capabilityProofLedger: [
      {
        historyId:
          "proof:model:aquarius-7:1:generalist-gauntlet:independent-institutional",
        modelId: "model:aquarius-7",
        modelName: "Aquarius-7",
        lineageId: "lineage:aquarius",
        resolvedAtWeek: 118,
        challengeId: "generalist-gauntlet",
        verifierId: "independent-institutional",
        attemptIndex: 1,
        internallyReviewed: false,
        accessLevelAtProof: 3,
        resultId: "disputed",
        claimScope: "broad-superintelligence",
        evidenceStrength: 58,
        integrityLabel: "Credible",
        summary: "Independent teams reproduced only part of the broad claim.",
        consequence: "A regulator opened an inquiry.",
        probabilityPrior: 0.325,
        fixedTruth: "not-genuine",
        truthComparison: "inconclusive",
        decisionWindow: "open",
        decisionWindowExplanation: "The lab could still have cut the model's access.",
        hiddenFactors: {
          capabilitySignal: 61,
          manipulationEffect: 7,
          truthContribution: -18,
        },
      },
    ],
    artifactCustody: [
      {
        modelId: "model:aquarius-7",
        displayName: "Aquarius-7",
        ownerLabId: "lab:player",
        ownerLabName: "Neolab",
        lineageId: "lineage:aquarius",
        isNominatedArtifact: true,
        endedRun: true,
        basis: "It became a candidate in week 104, with a Frontier Capability of 92.0.",
        lifecycle: "verified-isolated-archive",
        publicCopiesOnly: false,
        trainedAtWeek: 104,
        currentAccess: 0,
        maximumAccessEver: 3,
        trainingExposure: 18,
        hazardPressure: 42,
        containmentLoad: 3.5,
        autonomousWeeks: 4,
        networkExposureWeeks: 5,
        servingExposureWeeks: 3,
        unresolvedAnomalyBurden: 12,
        retirementAttemptCount: 1,
        retirementVerification: "verified",
        archiveDisposition: "full-archive",
        nominationExposure: {
          capturedAtWeek: 120,
          maximumAccessEver: 3,
          autonomousWeeks: 2,
          networkExposureWeeks: 3,
          servingExposureWeeks: 2,
          unresolvedAnomalyBurden: 8,
          retirementAttemptCount: 0,
        },
        custodyEvents: [
          {
            week: 130,
            kind: "retirement-attempt",
            detail:
              "Attempt 1, by staged isolated shutdown. The model resisted. It worked, and somebody checked.",
          },
          {
            week: 132,
            kind: "relationship",
            detail: "Archive: independent custody verification completed.",
          },
        ],
      },
    ],
    targetedResponses: [],
    earlierAttempts: [],
    readableGates: [],
    modelTruth: [
      {
        modelId: "model:aquarius-7",
        displayName: "Aquarius-7",
        generationIndex: 7,
        trainedAtWeek: 104,
        frontierCapability: 92,
        trueAlignment: 70,
        corrigibility: 68,
        situationalAwareness: 60,
        deceptiveCapability: 38,
        deceptiveIntent: 28,
      },
    ],
    evaluationErrors: [],
    majorDraws: [],
    rivalTimelines: [],
    rivalActivity: [],
    undiscoveredWarnings: [],
    causalDecisions: [],
    counterfactuals: [],
  } as unknown as BrowserPostRunAudit;
}

describe("terminal post-run audit in Chromium", () => {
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

  it("separates prior, proof, fixed truth, and the still-open decision window", () => {
    act(() => root.render(<PostRunAudit audit={auditFixture()} />));

    expect(document.body.textContent).toContain("WHAT THE LAB BELIEVED");
    expect(document.body.textContent).toContain("WHAT WAS TRUE");
    expect(document.body.textContent).toContain("NOT THE REAL THING");
    const facts = [
      ...document.querySelectorAll<HTMLElement>(".audit-proof-ledger dl > div"),
    ].map((row) => [
      row.querySelector("dt")?.textContent,
      row.querySelector("dd")?.textContent,
    ]);
    expect(facts).toEqual([
      ["Starting chance", "33%"],
      ["Result", "Disputed"],
      ["Evidence", "Credible"],
      ["Truth", "Not the real thing"],
    ]);
    // The first test is number 1 to a player, so this second one is number 2.
    expect(document.querySelector(".audit-proof-ledger")?.textContent).toContain(
      "TEST 2",
    );
    expect(document.body.textContent).toContain("THERE WAS STILL TIME");
    const beats = document.querySelector<HTMLElement>(".audit-epilogue-beats");
    expect(beats).not.toBeNull();
    expect(window.getComputedStyle(beats!).display).toBe("grid");
  });

  it("does not tell a winner what they should have noticed", () => {
    const audit = auditFixture();
    act(() =>
      root.render(
        <PostRunAudit
          audit={{ ...audit, ending: { ...audit.ending, endingClass: "full" } }}
        />,
      ),
    );
    expect(document.body.textContent).toContain("THE EVIDENCE THAT MATTERED MOST");
    expect(document.body.textContent).toContain("YOU COULD STILL HAVE STOPPED");
    expect(document.body.textContent).not.toContain("COULD HAVE KNOWN MORE");
    expect(document.body.textContent).not.toContain("THERE WAS STILL TIME");
  });

  it("renders artifact retirement history and keeps raw threshold details forensic", () => {
    act(() => root.render(<PostRunAudit audit={auditFixture()} />));

    expect(document.body.textContent).toContain("What happened to the weights");
    expect(document.body.textContent).toContain("Locked in an archive, and checked");
    expect(document.body.textContent).toContain("The model resisted.");
    expect(document.body.textContent).toContain("independent custody verification");
    expect(document.body.textContent).toContain("How each candidate was decided");
    expect(document.body.textContent).toContain("0.7300");
    expect(document.body.textContent?.toLowerCase()).not.toContain("coalition");
  });

  it("says what was known and what was chance only about a test that was reached", () => {
    const gate = {
      id: "human-control",
      title: "1. Human control",
      status: "passed",
      result: "Control held",
      explanation: "People could still switch it off.",
      knownBeforehand: "The review rated the evidence as moderate.",
      hiddenOrRandom: "The chance of losing control was 2%. It did not happen.",
    } as const;
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...auditFixture(),
            readableGates: [
              gate,
              {
                ...gate,
                id: "prosperity",
                title: "3. Real benefits",
                status: "not-reached",
                explanation: "The run ended before a programme could show results.",
              },
            ],
          }}
        />,
      ),
    );
    const [reached, never] = mount.querySelectorAll(".audit-gates li");
    expect(reached?.textContent).toContain("It did not happen.");
    expect(never?.textContent).toContain("The run ended before");
    expect(never?.querySelector("dl")).toBeNull();
  });

  it("calls it deceit only above the line that the ending itself uses", () => {
    const audit = auditFixture();
    const [candidate] = audit.modelTruth;
    if (candidate === undefined) throw new Error("Fixture model missing");
    const text = (deceptiveIntent: number): string => {
      const modelTruth = [{ ...candidate, deceptiveIntent, situationalAwareness: 80 }];
      act(() => root.render(<PostRunAudit audit={{ ...audit, modelTruth }} />));
      return mount.textContent;
    };
    expect(text(61.5)).toContain("The AI had some inclination to deceive");
    expect(text(66)).toContain("It meant to deceive you");
  });

  it("compares the candidate only with models that were clever enough to deceive", () => {
    const audit = auditFixture();
    const [candidate] = audit.modelTruth;
    if (candidate === undefined) throw new Error("Fixture model missing");
    const text = (others: readonly (typeof candidate)[]): string => {
      act(() =>
        root.render(
          <PostRunAudit audit={{ ...audit, modelTruth: [candidate, ...others] }} />,
        ),
      );
      return mount.textContent;
    };
    const toy = {
      ...candidate,
      modelId: "model:toy",
      displayName: "Aquarius-1",
      deceptiveIntent: 100,
      deceptiveCapability: 6,
    };
    expect(text([toy])).toContain("None of your models was clever enough to do it well.");
    expect(text([toy])).not.toContain("Aquarius-1 was the most inclined");
    expect(
      text([
        toy,
        {
          ...toy,
          modelId: "model:later",
          displayName: "Aquarius-6",
          deceptiveCapability: 70,
        },
      ]),
    ).toContain("Aquarius-6 was the most inclined to, at 100.0.");
  });

  it("tells the story of the model that was put forward, not of the last one trained", () => {
    const audit = auditFixture();
    const [candidate] = audit.modelTruth;
    if (candidate === undefined) throw new Error("Fixture model missing");
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...audit,
            modelTruth: [
              candidate,
              {
                ...candidate,
                modelId: "model:aquarius-8",
                displayName: "Aquarius-8",
                generationIndex: 8,
              },
            ],
          }}
        />,
      ),
    );
    const story = mount.querySelector(".audit-story")?.textContent ?? "";
    expect(story).toContain("YOUR CANDIDATEAquarius-7");
    expect(story).not.toContain("Aquarius-8");
  });

  it("names the model that ended the run, and says when another was not real", () => {
    const audit = auditFixture();
    const [custody] = audit.artifactCustody;
    if (custody === undefined) throw new Error("Custody fixture missing");
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...audit,
            artifactCustody: [
              { ...custody, lifecycle: "terminal" },
              {
                ...custody,
                modelId: "model:aquarius-6",
                isNominatedArtifact: false,
                endedRun: false,
                lifecycle: "terminal",
              },
            ],
          }}
        />,
      ),
    );

    expect(
      [...document.querySelectorAll(".audit-custody article > header > strong")].map(
        (label) => label.textContent,
      ),
    ).toEqual(["The one that ended the run", "Launched, but not the real thing"]);
  });

  it("folds your destroyed models away once there are several", () => {
    const audit = auditFixture();
    const [custody] = audit.artifactCustody;
    if (custody === undefined) throw new Error("Custody fixture missing");
    const destroyed = (names: readonly string[]) =>
      act(() =>
        root.render(
          <PostRunAudit
            audit={{
              ...audit,
              artifactCustody: [
                custody,
                ...names.map((name) => ({
                  ...custody,
                  modelId: `model:${name}`,
                  displayName: name,
                  isNominatedArtifact: false,
                  endedRun: false,
                  publicCopiesOnly: name === "Released",
                  lifecycle: "verified-destroyed",
                })),
              ],
            }}
          />,
        ),
      );
    const names = (selector: string) =>
      [...document.querySelectorAll(`.audit-custody > ${selector} h4`)].map(
        (name) => name.textContent,
      );
    destroyed(["One", "Two"]);
    expect(names("div")).toEqual([custody.displayName, "One", "Two"]);
    expect(names("details")).toEqual([]);
    // Weights that anybody can still download are not settled.
    destroyed(["One", "Two", "Three", "Released"]);
    expect(names("div")).toEqual([custody.displayName, "Released"]);
    expect(names("details")).toEqual(["One", "Two", "Three"]);
    expect(document.querySelector(".audit-custody summary")?.textContent).toContain(
      "See 3 other models of yours",
    );
  });

  it("keeps your models and the winner in view, and folds the other rivals away", () => {
    const audit = auditFixture();
    const [lineage] = audit.lineageTruth;
    const [custody] = audit.artifactCustody;
    if (lineage === undefined || custody === undefined) {
      throw new Error("Candidate fixtures missing");
    }
    const rivals = ["Gronk-24", "Gronk-25", "GBT-25"].map((name) => ({
      name,
      lineageId: `lineage:${name}`,
    }));
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...audit,
            lineageTruth: [
              lineage,
              ...rivals.map(({ name, lineageId }) => ({
                ...lineage,
                lineageId,
                isPlayerLineage: false,
                ownerLabName: "A rival",
                firstQualifyingModelName: name,
                superintelligenceTruth: "genuine" as const,
              })),
            ],
            artifactCustody: [
              { ...custody, lineageId: lineage.lineageId, endedRun: false },
              ...rivals.map(({ name, lineageId }) => ({
                ...custody,
                modelId: `model:${name}`,
                displayName: name,
                ownerLabName: "A rival",
                lineageId,
                isNominatedArtifact: false,
                endedRun: name === "Gronk-25",
                lifecycle: name === "Gronk-25" ? "deployed" : "active-hazard",
              })),
            ],
          }}
        />,
      ),
    );

    const names = (selector: string): readonly (string | null)[] =>
      [...document.querySelectorAll(`${selector} h4`)].map((name) => name.textContent);
    for (const [section, own] of [
      [".audit-lineages", lineage.firstQualifyingModelName],
      [".audit-custody", custody.displayName],
    ] as const) {
      expect(names(`${section} > div`)).toEqual([own, "Gronk-25"]);
      expect(names(`${section} > details`)).toEqual(["Gronk-24", "GBT-25"]);
      const fold = document.querySelector<HTMLDetailsElement>(`${section} > details`);
      expect(fold?.open).toBe(false);
      expect(fold?.querySelector("summary")?.textContent).toContain(
        "See 2 other rival models",
      );
      const hidden = fold?.querySelector("article");
      expect(hidden?.checkVisibility()).toBe(false);
      act(() => fold?.querySelector("summary")?.click());
      expect(hidden?.checkVisibility()).toBe(true);
    }
    expect(
      document.querySelector(".audit-lineages > details > summary")?.textContent,
    ).toContain("2 were the real thing");

    // With only the player's own models in view, no rival comes before the "others".
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...audit,
            lineageTruth: [
              lineage,
              { ...lineage, lineageId: "lineage:rival", isPlayerLineage: false },
            ],
            artifactCustody: [],
          }}
        />,
      ),
    );
    expect(document.querySelector(".audit-lineages summary")?.textContent).toContain(
      "See 1 rival model",
    );
  });

  it("says so when your lab never had a candidate of its own", () => {
    const audit = auditFixture();
    const [lineage] = audit.lineageTruth;
    if (lineage === undefined) throw new Error("Lineage fixture missing");
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...audit,
            lineageTruth: [
              {
                ...lineage,
                isPlayerLineage: false,
                superintelligenceTruth: "not-genuine",
              },
            ],
            artifactCustody: [],
          }}
        />,
      ),
    );

    const section = document.querySelector(".audit-lineages");
    expect(section?.textContent).toContain(
      "Your lab never built a model capable enough to be a candidate.",
    );
    expect(section?.querySelector("summary")?.textContent).toBe(
      "See 1 rival modelNone was the real thing",
    );
  });

  it("folds a long week-by-week list away, and shows a short one", () => {
    const audit = auditFixture();
    const [model] = audit.modelTruth;
    if (model === undefined) throw new Error("Model fixture missing");
    const listed = (): readonly HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>(".audit-reconstruction li"),
    ];
    const fold = (): HTMLDetailsElement | null =>
      document.querySelector(".audit-reconstruction details");
    const showModels = (models: number): void =>
      act(() =>
        root.render(
          <PostRunAudit
            audit={{
              ...audit,
              modelTruth: Array.from({ length: models }, (_, index) => ({
                ...model,
                modelId: `model:${String(index)}`,
                trainedAtWeek: index,
              })),
              evaluationErrors: [],
              causalDecisions: [],
              rivalActivity: [],
            }}
          />,
        ),
      );

    // The ending is always the last entry, so nine models make ten.
    showModels(9);
    expect(listed()).toHaveLength(10);
    expect(fold()).toBeNull();

    showModels(10);
    expect(listed()).toHaveLength(11);
    expect(fold()?.open).toBe(false);
    expect(fold()?.querySelector("summary")?.textContent).toContain("See all 11 entries");
    expect(listed().some((entry) => entry.checkVisibility())).toBe(false);
    act(() => fold()?.querySelector("summary")?.click());
    expect(listed().every((entry) => entry.checkVisibility())).toBe(true);
    expect(listed().at(-1)?.textContent).toContain("RUN ENDED");
  });

  it("says when a review came before a test", () => {
    const audit = auditFixture();
    const [proof] = audit.capabilityProofLedger;
    if (proof === undefined) throw new Error("Proof fixture missing");
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...audit,
            capabilityProofLedger: [{ ...proof, internallyReviewed: true }],
          }}
        />,
      ),
    );
    expect(document.querySelector(".audit-proof-ledger")?.textContent).toContain(
      "Credible, after a review",
    );
  });

  it("keeps a launch the lab came back from in the final report", () => {
    act(() => root.render(<PostRunAudit audit={auditFixture()} />));
    expect(document.body.textContent).not.toContain("Your earlier attempt");

    const summary =
      "Launched in week 20 of 2013 on the Guarded public demonstration route. It was not superintelligence, and the race went on.";
    act(() =>
      root.render(
        <PostRunAudit
          audit={{
            ...auditFixture(),
            earlierAttempts: [
              {
                modelId: "model:aquarius-6",
                modelName: "Aquarius-6",
                startedAtWeek: 60,
                nominated: true,
                closedAtWeek: 72,
                launchedAtWeek: 72,
                outcome: "false-dawn",
                proofCount: 1,
                summary,
              },
            ],
          }}
        />,
      ),
    );
    const attempts = document
      .querySelector("#audit-attempts-title")
      ?.closest<HTMLElement>("section");
    expect(attempts?.textContent).toContain("Aquarius-6");
    expect(attempts?.textContent).toContain("1 capability proof");
    expect(attempts?.textContent).toContain(summary);
    expect(document.body.textContent).toContain("YOUR LAUNCH");
  });

  it("shows how each rival answered the player beside its schedule", () => {
    const rivalTimeline = {
      labId: "lab:rival",
      labName: "Rival Lab",
      modelName: "Rival-9",
      modelId: "model:rival-9",
      startedAtTick: 60,
      scheduledCompletionTick: 143,
      status: "active",
      finalWeeks: 83,
      reactions: ["6 weeks later after you withdrew your model"],
    };
    act(() =>
      root.render(
        <PostRunAudit audit={{ ...auditFixture(), rivalTimelines: [rivalTimeline] }} />,
      ),
    );
    expect(document.body.textContent).toContain(
      "83 weeks in the end · 6 weeks later after you withdrew your model",
    );
  });

  it("says so when only the public copies of a retired model remain", () => {
    const audit = auditFixture();
    const [custody] = audit.artifactCustody;
    if (custody === undefined) throw new Error("Custody fixture missing");
    const released = {
      ...audit,
      artifactCustody: [
        { ...custody, lifecycle: "verified-destroyed", publicCopiesOnly: true },
      ],
    };
    act(() => root.render(<PostRunAudit audit={released} />));

    expect(document.body.textContent).toContain(
      "Lab copies destroyed · released weights still public",
    );
    expect(document.body.textContent).not.toContain("Destroyed, and checked");
  });

  it("reports network and public-serving exposure without double-counting either", () => {
    act(() => root.render(<PostRunAudit audit={auditFixture()} />));

    const metricRows = [
      ...document.querySelectorAll<HTMLElement>(".audit-custody dl > div"),
    ];
    const network = metricRows.find(
      (row) => row.querySelector("dt")?.textContent === "Connected to a network",
    );
    const serving = metricRows.find(
      (row) => row.querySelector("dt")?.textContent === "Of that, open to customers",
    );
    expect(network?.querySelector("dd")?.textContent).toBe("5 weeks");
    expect(serving?.querySelector("dd")?.textContent).toBe("3 weeks");
    expect(document.body.textContent).toContain(
      "3 weeks connected to a network, 2 of them open to customers",
    );
  });

  it("scrolls the attribute table in its own box on a phone, not the whole page", async () => {
    await page.viewport(390, 844);
    act(() =>
      root.render(
        <main className="ending-screen">
          <PostRunAudit audit={auditFixture()} />
        </main>,
      ),
    );
    mount.querySelectorAll("details").forEach((details) => {
      details.open = true;
    });
    const table = mount.querySelector<HTMLElement>(".audit-table-wrap")!;
    expect(table.scrollWidth).toBeGreaterThan(table.clientWidth);
    expect(document.documentElement.scrollWidth).toBe(
      document.documentElement.clientWidth,
    );
  });

  it("keeps the final causal record above the endgame readability floor", () => {
    act(() =>
      root.render(
        <main className="ending-screen">
          <PostRunAudit audit={auditFixture()} />
        </main>,
      ),
    );

    for (const [selector, minimumPixels] of [
      [".audit-epilogue-beats p", 12],
      [".audit-lineages > header > span", 11],
      [".audit-lineages article > p", 12],
      [".audit-proof-ledger dt", 11],
      [".audit-proof-ledger dd", 12],
      [".audit-custody article > ol time", 11],
      [".audit-custody article > ol p", 12],
      [".audit-seed code", 11],
    ] as const) {
      const element = document.querySelector<HTMLElement>(selector);
      expect(element, selector).not.toBeNull();
      expect(
        Number.parseFloat(getComputedStyle(element!).fontSize),
        selector,
      ).toBeGreaterThanOrEqual(minimumPixels);
    }
  });
});
