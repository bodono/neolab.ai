import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnomalyInvestigationDialog, repairGains } from "./models-workspace.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type DialogProps = ComponentProps<typeof AnomalyInvestigationDialog>;

describe("AnomalyInvestigationDialog results in Chromium", () => {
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

  it("presents a resolved warning as a complete evidence record", () => {
    const onResume = vi.fn();
    const runtime = {
      validate: () => ({ ok: true, errors: [] }),
      dispatch: vi.fn(),
    } as unknown as DialogProps["runtime"];
    const view = {
      meta: { tick: 24 },
      identity: { labId: "lab:player" },
      models: { safetyPractice: { alwaysInvestigateWarnings: false } },
    } as unknown as DialogProps["view"];
    const anomaly = {
      anomalyId: "anomaly:test",
      sourceEvaluationId: "evaluation:test",
      underlyingCase: "alignment",
      observationCount: 1,
      createdAtTick: 18,
      observedSeverity: 78.4,
      severityLabel: "Critical",
      status: "resolved",
      investigationAttempts: 1,
      actionQuote: {
        cashCostMillions: 50,
        auraCost: 12,
        durationWeeks: 6,
        majorProjectSlots: 1,
        mitigationControlBonus: 5,
        mitigationSecurityBonus: 5,
        mitigationRoom: { control: 40, security: 40 },
      },
    } as DialogProps["anomaly"];
    const model = {
      modelId: "model:test",
      displayName: "DeepSearch-3",
      evaluations: [
        { evaluationId: "evaluation:test", displayName: "Alignment interview" },
      ],
    } as unknown as DialogProps["model"];

    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={anomaly}
          model={model}
          onDecided={vi.fn()}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={onResume}
          runtime={runtime}
          view={view}
        />,
      ),
    );

    const dialog = mount.querySelector<HTMLElement>(".anomaly-investigation-dialog");
    expect(dialog?.classList.contains("anomaly-status-resolved")).toBe(true);
    expect(dialog?.querySelector("h2")?.textContent).toBe("Follow-up complete");
    expect(dialog?.querySelector(".anomaly-result-badge")?.textContent).toBe(
      "False alarm",
    );
    expect(dialog?.querySelector(".anomaly-result-card")?.textContent).toContain(
      "The test was wrong, not the model",
    );
    expect(dialog?.textContent).toContain("DeepSearch-3");
    expect(dialog?.textContent).toContain("Alignment interview");
    expect(dialog?.textContent).toContain("2012 · WEEK 19");
    expect(dialog?.textContent).toContain("Critical · 78/100");
    expect(dialog?.textContent).toContain(
      "This false alarm is closed. It does not prove the model is safe.",
    );

    const continueButton = [
      ...dialog!.querySelectorAll<HTMLButtonElement>("button"),
    ].find((button) => button.textContent?.trim() === "Continue time");
    act(() => continueButton?.click());
    expect(onResume).toHaveBeenCalledOnce();
  });

  it("says what was confirmed, about which model, and what it means", () => {
    const onDecided = vi.fn();
    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={
            {
              anomalyId: "anomaly:test",
              sourceEvaluationId: "evaluation:test",
              underlyingCase: "deceptive-intent",
              observationCount: 1,
              createdAtTick: 18,
              observedSeverity: 78.4,
              severityLabel: "Critical",
              status: "confirmed",
              investigationAttempts: 1,
              actionQuote: {
                cashCostMillions: 50,
                auraCost: 12,
                durationWeeks: 6,
                majorProjectSlots: 1,
                mitigationControlBonus: 5,
                mitigationSecurityBonus: 5,
                mitigationRoom: { control: 40, security: 40 },
              },
            } as DialogProps["anomaly"]
          }
          model={
            {
              modelId: "model:test",
              displayName: "DeepSearch-3",
              evaluations: [],
            } as unknown as DialogProps["model"]
          }
          onDecided={onDecided}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={
            {
              validate: () => ({ ok: true, errors: [] }),
              dispatch: vi.fn(),
            } as unknown as DialogProps["runtime"]
          }
          view={
            {
              meta: { tick: 24 },
              identity: { labId: "lab:player" },
              models: { safetyPractice: { alwaysInvestigateWarnings: false } },
              facilities: { capacity: { slotsForNewWork: 1 } },
            } as unknown as DialogProps["view"]
          }
        />,
      ),
    );
    const dialog = mount.querySelector<HTMLElement>(".anomaly-investigation-dialog");
    expect(dialog?.querySelector("h2")?.textContent).toBe(
      "DeepSearch-3: the warning was real",
    );
    expect(dialog?.textContent).toContain("DECEPTIVE INTENT");
    expect(dialog?.textContent).toContain("Its private notes planned one thing");
    expect(dialog?.textContent).toContain("It misleads people on purpose");
    expect(dialog?.textContent).toContain("If you leave it:");
    expect(dialog?.textContent).toContain(
      "Lab-wide: +5 Practical Control · +5 Security Posture",
    );
    const later = [...dialog!.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Not now",
    );
    act(() => later?.click());
    expect(onDecided).toHaveBeenCalledOnce();
  });

  it("promises only the part of a repair's reward that the lab has room for", () => {
    const reward = (control: number, security: number): string =>
      repairGains({
        mitigationControlBonus: 4,
        mitigationSecurityBonus: 4,
        mitigationRoom: { control, security },
      });
    expect(reward(3, 40)).toBe(
      "The warning closes. Lab-wide: +3 Practical Control · +4 Security Posture",
    );
    expect(reward(0, 4)).toBe("The warning closes. Lab-wide: +4 Security Posture");
    expect(reward(0, 0)).toContain("are at 100 already");
  });

  it("keeps an inconclusive warning open and points to Evaluation quality", () => {
    const dispatch = vi.fn();
    const runtime = {
      validate: () => ({ ok: true, errors: [] }),
      dispatch,
    } as unknown as DialogProps["runtime"];
    const view = {
      meta: { tick: 24 },
      identity: { labId: "lab:player" },
      models: { safetyPractice: { alwaysInvestigateWarnings: false } },
    } as unknown as DialogProps["view"];
    const anomaly = {
      anomalyId: "anomaly:test",
      sourceEvaluationId: "evaluation:test",
      underlyingCase: "alignment",
      observationCount: 1,
      createdAtTick: 18,
      observedSeverity: 64,
      severityLabel: "Serious",
      status: "inconclusive",
      investigationAttempts: 1,
      actionQuote: {
        cashCostMillions: 25,
        auraCost: 20,
        durationWeeks: 6,
        majorProjectSlots: 1,
        mitigationControlBonus: 4,
        mitigationSecurityBonus: 4,
        mitigationRoom: { control: 40, security: 40 },
      },
    } as DialogProps["anomaly"];
    const model = {
      modelId: "model:test",
      displayName: "DeepSearch-3",
      evaluations: [
        { evaluationId: "evaluation:test", displayName: "Interpretability audit" },
      ],
    } as unknown as DialogProps["model"];

    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={anomaly}
          model={model}
          onDecided={vi.fn()}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={runtime}
          view={view}
        />,
      ),
    );

    const dialog = mount.querySelector<HTMLElement>(".anomaly-investigation-dialog");
    expect(dialog?.classList.contains("anomaly-status-inconclusive")).toBe(true);
    expect(dialog?.querySelector("h2")?.textContent).toBe(
      "Evidence remains inconclusive",
    );
    expect(dialog?.querySelector(".anomaly-result-badge")?.textContent).toBe(
      "Inconclusive",
    );
    expect(dialog?.textContent).toContain("This warning remains open");
    expect(dialog?.textContent).toContain("The better your Evaluation quality");
    expect(dialog?.textContent).toContain("Interpretability & Evals raise it");
    expect(dialog?.querySelector(".anomaly-retry-quote")?.textContent).toContain(
      "INVESTIGATE AGAIN // QUOTE",
    );
    expect(dialog?.querySelector(".anomaly-retry-quote")?.textContent).toContain("$25M");
    expect(dialog?.querySelector(".anomaly-retry-quote")?.textContent).toContain(
      "Aura20",
    );
    expect(dialog?.querySelector(".anomaly-retry-quote")?.textContent).toContain(
      "Duration6 weeks",
    );
    expect(dialog?.querySelector(".anomaly-retry-quote")?.textContent).toContain(
      "Major project1 slot while active",
    );
    expect(dialog?.textContent).not.toContain("proven safe");

    const retryButton = [...dialog!.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Investigate again",
    );
    act(() => retryButton?.click());
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("keeps the legal anomaly response usable when investigation is blocked", () => {
    const dispatch = vi.fn();
    const onDecided = vi.fn();
    const runtime = {
      validate: vi.fn((command: { kind: string }) =>
        command.kind === "investigate-anomaly"
          ? {
              ok: false,
              errors: [{ code: "insufficient-aura", message: "Insufficient Aura" }],
            }
          : { ok: true, errors: [] },
      ),
      dispatch,
    } as unknown as DialogProps["runtime"];
    const view = {
      meta: { tick: 12 },
      identity: { labId: "lab:player" },
      models: { safetyPractice: { alwaysInvestigateWarnings: false } },
      facilities: { capacity: { slotsForNewWork: 1 } },
    } as unknown as DialogProps["view"];
    const anomaly = {
      anomalyId: "anomaly:test",
      sourceEvaluationId: "evaluation:test",
      underlyingCase: "alignment",
      observationCount: 1,
      createdAtTick: 12,
      observedSeverity: 25,
      severityLabel: "Moderate",
      status: "unresolved",
      investigationAttempts: 0,
      actionQuote: {
        cashCostMillions: 10,
        auraCost: 12,
        durationWeeks: 4,
        majorProjectSlots: 1,
        clearAnswerChance: 0.5698,
        mitigationControlBonus: 2,
        mitigationSecurityBonus: 2,
        mitigationRoom: { control: 40, security: 40 },
      },
    } as DialogProps["anomaly"];
    const model = {
      modelId: "model:test",
      displayName: "Aquarius-1",
      evaluations: [
        { evaluationId: "evaluation:test", displayName: "Baseline evaluation" },
      ],
    } as unknown as DialogProps["model"];

    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={anomaly}
          model={model}
          onDecided={onDecided}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={runtime}
          view={view}
        />,
      ),
    );

    const buttons = [...mount.querySelectorAll<HTMLButtonElement>("button")];
    const investigateButton = buttons.find((button) =>
      button.textContent?.includes("investigation"),
    );
    const dismissButton = buttons.find(
      (button) => button.textContent?.trim() === "Dismiss warning",
    );
    expect(investigateButton?.disabled).toBe(true);
    expect(dismissButton?.disabled).toBe(false);
    expect(mount.textContent).toContain("Insufficient Aura");
    expect(mount.textContent).not.toContain("Cash scales with valuation");

    act(() => dismissButton?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "dismiss-anomaly" }),
    );
    expect(onDecided).toHaveBeenCalledOnce();

    // The odds of a clear answer are on the page before anything is paid.
    expect(mount.textContent).toContain("Chance of a clear answerAbout 57%");

    // Only a serious warning is worth a reporter's time.
    const secret = "If this model goes on sale, somebody may tell the world.";
    expect(mount.textContent).not.toContain(secret);
    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={{ ...anomaly, observedSeverity: 50, severityLabel: "Serious" }}
          model={model}
          onDecided={onDecided}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={runtime}
          view={view}
        />,
      ),
    );
    expect(mount.textContent).toContain(secret);
    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={{ ...anomaly, observedSeverity: 50, severityLabel: "Serious" }}
          model={{ ...model, isCommercialModel: true }}
          onDecided={onDecided}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={runtime}
          view={view}
        />,
      ),
    );
    expect(mount.textContent).not.toContain(secret);
    expect(mount.textContent).toContain("This model is on sale");

    // A model nobody uses costs nothing to leave alone, and nothing is recorded.
    dispatch.mockClear();
    onDecided.mockClear();
    const onLeave = vi.fn();
    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={{ ...anomaly, shelved: true }}
          model={model}
          onDecided={onDecided}
          onLeave={onLeave}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={runtime}
          view={view}
        />,
      ),
    );
    expect(mount.textContent).not.toContain("Dismiss");
    const leave = [...mount.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === "Leave it on the shelf",
    );
    act(() => leave?.click());
    expect(onLeave).toHaveBeenCalledOnce();
    expect(onDecided).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();

    // A lab that can't pay today can put the answer off, once.
    const later = () =>
      [...mount.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent?.trim() === "Decide later",
      );
    expect(later()).toBeUndefined();
    onLeave.mockClear();
    const show = (
      changes: Partial<DialogProps["anomaly"]>,
      withRuntime = runtime,
    ): void =>
      act(() =>
        root.render(
          <AnomalyInvestigationDialog
            anomaly={{ ...anomaly, ...changes }}
            model={model}
            onDecided={onDecided}
            onLeave={onLeave}
            onReviewEvidence={vi.fn()}
            onResume={vi.fn()}
            runtime={withRuntime}
            view={view}
          />,
        ),
      );
    show({ canWaitWeeks: 8 });
    expect(mount.textContent).toContain("asks again in 8 weeks");
    act(() => later()?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "defer-anomaly" }),
    );
    expect(onLeave).toHaveBeenCalledOnce();

    // Ordering the work closes the window without calling the matter settled, so the
    // warning can ask again if the work is called off.
    onLeave.mockClear();
    show({ canWaitWeeks: 8 }, {
      ...runtime,
      validate: () => ({ ok: true, errors: [] }),
    } as unknown as DialogProps["runtime"]);
    const commission = [...mount.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.startsWith("Commission investigation"),
    );
    act(() => commission?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "investigate-anomaly" }),
    );
    expect(onLeave).toHaveBeenCalledOnce();
    expect(onDecided).not.toHaveBeenCalled();

    show({ canWaitWeeks: 8, hasWaited: true });
    expect(mount.textContent).toContain("can't pay for an investigation yet");

    // One tick answers this kind of warning for the rest of the game.
    dispatch.mockClear();
    const order = mount.querySelector<HTMLInputElement>(
      ".autonomy-standing-order input[type=checkbox]",
    );
    expect(order?.checked).toBe(false);
    act(() => order?.click());
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "set-warning-order", alwaysInvestigate: true }),
    );

    // A warning that was called a false alarm says so when it comes back.
    expect(mount.textContent).not.toContain("You have paid for an answer before");
    show({
      investigationAttempts: 1,
      observationCount: 2,
      dismissalAlreadyCounted: true,
    });
    expect(mount.textContent).toContain("You have paid for an answer before");
    expect(mount.textContent).toContain("Safety cultureAlready paid");
  });

  it("attaches an inconclusive retry blocker to its full quote", () => {
    const runtime = {
      validate: () => ({
        ok: false,
        errors: [{ code: "insufficient-aura", message: "Insufficient Aura" }],
      }),
      dispatch: vi.fn(),
    } as unknown as DialogProps["runtime"];
    const view = {
      meta: { tick: 30 },
      identity: { labId: "lab:player" },
      models: { safetyPractice: { alwaysInvestigateWarnings: false } },
    } as unknown as DialogProps["view"];
    const anomaly = {
      anomalyId: "anomaly:retry",
      sourceEvaluationId: "evaluation:retry",
      underlyingCase: "alignment",
      observationCount: 2,
      createdAtTick: 18,
      observedSeverity: 58,
      severityLabel: "Serious",
      status: "inconclusive",
      investigationAttempts: 1,
      actionQuote: {
        cashCostMillions: 25,
        auraCost: 20,
        durationWeeks: 6,
        majorProjectSlots: 1,
        mitigationControlBonus: 4,
        mitigationSecurityBonus: 4,
        mitigationRoom: { control: 40, security: 40 },
      },
    } as DialogProps["anomaly"];
    const model = {
      modelId: "model:retry",
      displayName: "Gronk-12",
      evaluations: [
        { evaluationId: "evaluation:retry", displayName: "Alignment Interview" },
      ],
    } as unknown as DialogProps["model"];

    act(() =>
      root.render(
        <AnomalyInvestigationDialog
          anomaly={anomaly}
          model={model}
          onDecided={vi.fn()}
          onLeave={vi.fn()}
          onReviewEvidence={vi.fn()}
          onResume={vi.fn()}
          runtime={runtime}
          view={view}
        />,
      ),
    );

    const dialog = mount.querySelector<HTMLElement>(".anomaly-investigation-dialog");
    expect(dialog?.querySelector(".anomaly-retry-quote")?.textContent).toContain("$25M");
    expect(dialog?.querySelector(".evaluation-blocker")?.textContent).toBe(
      "Investigate again unavailable: Insufficient Aura",
    );
    expect(
      [...dialog!.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent?.trim() === "Investigate again",
      )?.disabled,
    ).toBe(true);
  });
});
