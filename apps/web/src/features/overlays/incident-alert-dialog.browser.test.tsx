import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CandidateContainmentIncidentPresentationQueueItemView,
  ModelIncidentPresentationQueueItemView,
} from "@neolab/sim/public";

import "../../styles/game.css";
import {
  CandidateContainmentIncidentAlertDialog,
  ModelIncidentAlertDialog,
} from "./incident-alert-dialog.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ordinary: ModelIncidentPresentationQueueItemView = {
  key: "model-incident-result:test",
  kind: "model-incident-result",
  attention: "modal",
  modelId: "model:test",
  modelDisplayName: "Aquarius-6",
  createdAtTick: 120,
  category: "critical",
  severity: 79,
  contained: false,
  threatLabel: "COORDINATED CYBER ATTACK",
  headline: "The model probed critical infrastructure.",
  auraLoss: 18,
  fineMillions: 42,
  governmentTrustLost: 15,
  governmentAttentionAdded: 20,
  hardwareGpusDestroyed: 0,
  researchOutputReductionPercent: 4,
};

const candidate: CandidateContainmentIncidentPresentationQueueItemView = {
  key: "candidate-containment-incident:test",
  kind: "candidate-containment-incident",
  attention: "modal",
  modelId: "model:candidate",
  modelDisplayName: "Aquarius-7",
  incidentId: "candidate-incident:test",
  incidentClass: "local-containment-breach",
  incidentKind: "active-incident",
  origin: "weekly-pressure",
  createdAtTick: 140,
  classLabel: "CONTAINMENT BREACH",
  headline: "The candidate crossed a local containment boundary.",
  consequence: "Control and security have been damaged.",
  localBreach: true,
  sealed: false,
  deployed: false,
  otherCandidates: 0,
  closedBy: "retirement",
};

describe("incident alarm dialogs", () => {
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

  it("says that customers are still using the model, and what isolating it does", () => {
    const onSale =
      "Customers are still using it. Isolate it, and Aquarius-6 goes back on sale in its place.";
    const show = (item: CandidateContainmentIncidentPresentationQueueItemView) =>
      act(() =>
        root.render(
          <CandidateContainmentIncidentAlertDialog
            item={item}
            onReview={() => undefined}
            onAcknowledge={() => undefined}
          />,
        ),
      );
    show(candidate);
    expect(document.body.textContent).not.toContain("Customers are still using it");
    show({ ...candidate, onSale });
    expect(document.body.textContent).toContain(onSale);
    expect(document.body.textContent).not.toContain("What raises the risk");
    const strain = "The model has access level 4 of 5. Each level down helps.";
    show({ ...candidate, onSale, strain });
    expect(document.querySelector(".candidate-incident-strain")?.textContent).toBe(
      `What raises the risk ${strain}`,
    );
  });

  it("renders an ordinary incident as a severity-specific red alarm", () => {
    const acknowledge = vi.fn();
    const review = vi.fn();
    act(() =>
      root.render(
        <ModelIncidentAlertDialog
          item={ordinary}
          onAcknowledge={acknowledge}
          onReview={review}
        />,
      ),
    );

    const dialog = mount.querySelector<HTMLElement>("[role='alertdialog']")!;
    expect(dialog.classList).toContain("severity-critical");
    expect(dialog.textContent).toContain("COORDINATED CYBER ATTACK");
    expect(dialog.textContent).toContain("WARNING: Aquarius-6 caused an incident.");
    expect(dialog.textContent).toContain("−18 Aura");
    expect(dialog.textContent).toContain("$42M regulatory fine");
    expect(dialog.textContent).toContain("−15 Government trust");
    expect(dialog.textContent).toContain("+20 Government attention");
    expect(getComputedStyle(dialog).backgroundColor).toBe("rgb(13, 9, 9)");
    expect(getComputedStyle(dialog).boxShadow).not.toBe("none");

    const buttons = dialog.querySelectorAll<HTMLButtonElement>("button");
    act(() => buttons[1]?.click());
    expect(review).toHaveBeenCalledOnce();
  });

  it("counts what was lost in whole points", () => {
    act(() =>
      root.render(
        <ModelIncidentAlertDialog
          item={{
            ...ordinary,
            governmentTrustLost: 0.3,
            governmentAttentionAdded: 10.841692598021908,
          }}
          onAcknowledge={vi.fn()}
          onReview={vi.fn()}
        />,
      ),
    );
    const list = mount.querySelector("ul")?.textContent;
    expect(list).toContain("+11 Government attention");
    expect(list).not.toContain("Government trust");
  });

  it("does not suggest a sealed archive could be nominated or deployed", () => {
    const show = (sealed: boolean) => {
      act(() =>
        root.render(
          <CandidateContainmentIncidentAlertDialog
            item={{ ...candidate, sealed }}
            onAcknowledge={vi.fn()}
            onReview={vi.fn()}
          />,
        ),
      );
      return mount.querySelector("[role='alertdialog']")?.textContent ?? "";
    };
    expect(show(false)).toContain("Nomination and deployment are blocked");
    expect(show(true)).toContain("THE ARCHIVE STAYS SEALED");
    expect(show(true)).not.toMatch(/candidacy halted|nomination/i);
  });

  it("says that the lab's other candidate is not affected", () => {
    act(() =>
      root.render(
        <CandidateContainmentIncidentAlertDialog
          item={{ ...candidate, otherCandidates: 1 }}
          onAcknowledge={vi.fn()}
          onReview={vi.fn()}
        />,
      ),
    );
    const text = mount.querySelector("[role='alertdialog']")?.textContent ?? "";
    expect(text).toContain("Your other candidate is not affected");
    expect(text).not.toContain("CANDIDACY HALTED");
  });

  it("says that another model's launch goes on", () => {
    act(() =>
      root.render(
        <CandidateContainmentIncidentAlertDialog
          item={{ ...candidate, nominatedModelName: "Aquarius-29" }}
          onAcknowledge={vi.fn()}
          onReview={vi.fn()}
        />,
      ),
    );
    const text = mount.querySelector("[role='alertdialog']")?.textContent ?? "";
    expect(text).toContain("The launch of Aquarius-29 is not affected");
    expect(text).not.toContain("CANDIDACY HALTED");
    expect(text).not.toContain("deployment are blocked");
  });

  it("does not describe a deployed model as a halted candidate", () => {
    act(() =>
      root.render(
        <CandidateContainmentIncidentAlertDialog
          item={{ ...candidate, deployed: true }}
          onAcknowledge={vi.fn()}
          onReview={vi.fn()}
        />,
      ),
    );
    const shown = mount.querySelector("[role='alertdialog']")?.textContent;
    expect(shown).toContain("ALARM ON A DEPLOYED MODEL");
    expect(shown).not.toMatch(/candidacy halted|nomination/i);
  });

  it("asks for the step that closes the alarm: a review, or retiring the model", () => {
    const review = "Containment review is required";
    const retire = "This alarm stays open until the model is retired";
    for (const { closedBy, needs, not } of [
      { closedBy: "review", needs: review, not: retire },
      { closedBy: "retirement", needs: retire, not: review },
    ] as const) {
      act(() =>
        root.render(
          <CandidateContainmentIncidentAlertDialog
            item={{ ...candidate, closedBy }}
            onAcknowledge={vi.fn()}
            onReview={vi.fn()}
          />,
        ),
      );
      const shown = mount.querySelector("[role='alertdialog']")?.textContent;
      expect(shown).toContain(needs);
      expect(shown).not.toContain(not);
    }
  });

  it("names hardware destroyed by a successful emergency shutdown", () => {
    act(() =>
      root.render(
        <ModelIncidentAlertDialog
          item={{
            ...ordinary,
            contained: true,
            threatLabel: "EMERGENCY SHUTDOWN HELD",
            headline: "Physical breakers contained the model.",
            hardwareGpusDestroyed: 412_000,
            salesText: "GBT-26 goes back on sale in its place.",
          }}
          onAcknowledge={vi.fn()}
          onReview={vi.fn()}
        />,
      ),
    );

    expect(mount.textContent).toContain("412,000 installed GPUs destroyed");
    expect(mount.textContent).toContain("GBT-26 goes back on sale in its place.");
  });

  it("renders a candidate breach as a critical custody alarm", () => {
    act(() =>
      root.render(
        <CandidateContainmentIncidentAlertDialog
          item={candidate}
          onAcknowledge={vi.fn()}
          onReview={vi.fn()}
        />,
      ),
    );

    const dialog = mount.querySelector<HTMLElement>("[role='alertdialog']")!;
    expect(dialog.classList).toContain("local-breach");
    expect(dialog.textContent).toContain("CONTAINMENT ALERT: Aquarius-7");
    expect(dialog.textContent).toContain("CANDIDACY HALTED");
    expect(dialog.textContent).toContain("Control and security systems were damaged");
    expect(dialog.querySelector(".incident-alarm-mark")).not.toBeNull();
  });
});
