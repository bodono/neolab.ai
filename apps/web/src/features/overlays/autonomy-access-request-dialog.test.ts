import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { AutonomyUnlockPresentationQueueItemView } from "@neolab/sim/public";

import {
  AutonomyAccessRequestDialog,
  successorRequest,
} from "./autonomy-access-request-dialog.tsx";

const request: AutonomyUnlockPresentationQueueItemView = {
  key: "autonomy-unlock:model:2",
  kind: "autonomy-unlock",
  attention: "modal",
  modelId: "model",
  createdAtTick: 12,
  modelDisplayName: "Aquarius-5",
  ownerLabId: "lab",
  ownerLabName: "Test Lab",
  ownerAiName: "Aquarius",
  isPlayerModel: true,
  level: 2,
  levelName: "Supervised research tools",
  unlockCapability: 20,
  benefitLabel: "Research output ×1.06, rising to ×1.2",
  safetyLabel:
    "Tool use begins hidden situational-awareness drift; an unsafe model may learn to conceal intent.",
  safetyTone: "elevated",
  exposedSystems: ["Sandboxed coding tools", "Approved research datasets"],
  previousRequests: 0,
  canHandOn: true,
  researchNow: "×1",
  safetyTests: 0,
};

describe("autonomy access request dialog", () => {
  it("gives the memo a heading of its own at every level", () => {
    const headings = [1, 2, 3, 4, 5].map((level) => {
      const markup = renderToStaticMarkup(
        createElement(AutonomyAccessRequestDialog, {
          crisisControlled: false,
          grantAvailable: true,
          item: { ...request, level: level as typeof request.level },
          onDecline: vi.fn(),
          onGrant: vi.fn(),
          onReview: vi.fn(),
        }),
      );
      return /Aquarius-5 would like [^<]+/.exec(markup)?.[0];
    });
    expect(headings).not.toContain(undefined);
    expect(new Set(headings).size).toBe(5);
  });

  it("pairs the model's comic request with the real benefit and safety warning", () => {
    const markup = renderToStaticMarkup(
      createElement(AutonomyAccessRequestDialog, {
        crisisControlled: false,
        grantAvailable: true,
        item: request,
        onDecline: vi.fn(),
        onGrant: vi.fn(),
        onReview: vi.fn(),
      }),
    );
    expect(markup).toContain("Aquarius-5 would like to do some of the typing");
    expect(markup).toContain("future-me problem");
    expect(markup).toContain("Research output ×1.06");
    expect(markup).toContain("Safety implication");
    expect(markup).toContain("unsafe model may learn to conceal intent");
    expect(markup).toContain("Grant Supervised research tools");
    expect(markup).toContain("autonomy-grant-elevated");
    expect(markup).toContain("Review the Autonomy Programme");
  });

  it.each([
    [1, "guarded", "Fixed evaluation sandbox"],
    [2, "elevated", "Supervised research tools"],
    [3, "high", "Internal research partner"],
    [4, "critical", "Laboratory operator"],
    [5, "critical", "Root and external network"],
  ] as const)(
    "gives level %i %s access an explicit severity treatment",
    (level, safetyTone, levelName) => {
      const markup = renderToStaticMarkup(
        createElement(AutonomyAccessRequestDialog, {
          crisisControlled: false,
          grantAvailable: true,
          item: {
            ...request,
            level,
            levelName,
            safetyTone,
          },
          onDecline: vi.fn(),
          onGrant: vi.fn(),
          onReview: vi.fn(),
        }),
      );

      expect(markup).toContain(`safety-${safetyTone} level-${String(level)}`);
      expect(markup).toContain(`autonomy-grant-${safetyTone}`);
      expect(markup).toContain(`Grant ${levelName}`);
      expect(markup).toContain("aria-describedby=");
    },
  );

  it("makes root access an unmistakable extreme-risk action", () => {
    const markup = renderToStaticMarkup(
      createElement(AutonomyAccessRequestDialog, {
        crisisControlled: false,
        grantAvailable: true,
        item: {
          ...request,
          level: 5,
          levelName: "Root and external network",
          safetyTone: "critical",
        },
        onDecline: vi.fn(),
        onGrant: vi.fn(),
        onReview: vi.fn(),
      }),
    );

    expect(markup).toContain("EXTREME RISK");
    expect(markup).toContain("autonomy-grant-critical autonomy-grant-root");
    expect(markup).toContain("Permissions take effect immediately");
  });

  it("disables the direct grant when the request is no longer actionable", () => {
    const markup = renderToStaticMarkup(
      createElement(AutonomyAccessRequestDialog, {
        crisisControlled: false,
        grantAvailable: false,
        grantBlocker: "the current model changed",
        item: request,
        onDecline: vi.fn(),
        onGrant: vi.fn(),
        onReview: vi.fn(),
      }),
    );
    expect(markup).toContain("disabled");
    expect(markup).toContain("the current model changed");
  });

  it("replaces a stale standing grant with a direct crisis-access route", () => {
    const markup = renderToStaticMarkup(
      createElement(AutonomyAccessRequestDialog, {
        crisisControlled: true,
        grantAvailable: false,
        grantBlocker:
          "During the Deployment Crisis, access is set on the Deployment Crisis page",
        item: {
          ...request,
          level: 5,
          levelName: "Root and external network",
          safetyTone: "critical",
        },
        onDecline: vi.fn(),
        onGrant: vi.fn(),
        onReview: vi.fn(),
      }),
    );

    expect(markup).toContain("superseded by the Deployment Crisis");
    expect(markup).toContain("Review crisis access controls");
    expect(markup).toContain("Dismiss old request");
    expect(markup).toContain("No access was granted");
    expect(markup).not.toContain("Grant Root and external network");
    expect(markup).not.toContain("Review the Autonomy Programme");
  });

  it("frames retained predecessor access as model-specific reauthorization", () => {
    const markup = renderToStaticMarkup(
      createElement(AutonomyAccessRequestDialog, {
        crisisControlled: false,
        grantAvailable: true,
        item: {
          ...request,
          modelDisplayName: "Aquarius-2",
          level: 1,
          levelName: "Fixed evaluation sandbox",
          unlockCapability: 14.05196406862016,
          previousAuthorisedModelDisplayName: "Aquarius-1",
          previousRequests: 1,
        },
        onDecline: vi.fn(),
        onGrant: vi.fn(),
        onReview: vi.fn(),
      }),
    );

    expect(markup).toContain("ACCESS REVIEW // NEW MODEL, OLD ARGUMENT");
    expect(markup).toContain("Aquarius-2 would like Aquarius-1");
    expect(markup).toContain("At capability 14.1");
    expect(markup).toContain("Aquarius-1&#x27;s access did not transfer");
    expect(markup).not.toContain("14.05196406862016");
    expect(markup).toContain("Re-authorise Fixed evaluation sandbox");
  });

  it("does not tell the same joke to two generations running", () => {
    const lines = Array.from({ length: 24 }, (_, index) =>
      successorRequest("Aquarius-1", index + 1),
    );
    expect(new Set(lines).size).toBe(lines.length);
    expect(successorRequest("Aquarius-1", 25)).toBe(lines[0]);
  });

  it("offers the keys that the last model had, when a new one asks for more", () => {
    const markup = (withUsual: boolean): string =>
      renderToStaticMarkup(
        createElement(AutonomyAccessRequestDialog, {
          crisisControlled: false,
          grantAvailable: true,
          item: {
            ...request,
            level: 5,
            levelName: "Root and external network",
            safetyTone: "critical",
            usualAccess: {
              level: 4,
              levelName: "Laboratory operator",
              modelDisplayName: "Aquarius-4",
              benefitLabel: "Research output ×2.5",
            },
          },
          onDecline: vi.fn(),
          onGrant: vi.fn(),
          onReview: vi.fn(),
          ...(withUsual ? { onGrantUsual: vi.fn() } : {}),
        }),
      );
    expect(markup(true)).toContain("Only Aquarius-4&#x27;s keys");
    expect(markup(true)).toContain("Access 4 · Research output ×2.5");
    expect(markup(false)).not.toContain("Only Aquarius-4");
  });
});
