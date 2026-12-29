import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ResearcherPoachingDialog } from "./researcher-poaching-dialog.tsx";

type Item = Parameters<typeof ResearcherPoachingDialog>[0]["item"];

function markupFor(change: Partial<Item>): string {
  return renderToStaticMarkup(
    createElement(ResearcherPoachingDialog, {
      item: {
        key: "researcher-poaching:poaching:test",
        kind: "researcher-poaching",
        attention: "modal",
        researcherId: "researcher:test",
        researcherDisplayName: "Dr Test",
        poachingId: "poaching:test",
        rivalLabId: "lab:rival",
        rivalLabName: "xMind",
        stage: "rumour",
        earlierApproaches: 0,
        resolvesInWeeks: 1,
        responseRecorded: false,
        createdAtTick: 12,
        ...change,
      },
      onReview: vi.fn(),
      onDefer: vi.fn(),
    }),
  );
}

describe("researcher poaching dialog", () => {
  it("has new gossip each time that a rival comes recruiting", () => {
    const heard = Array.from({ length: 12 }, (_, earlierApproaches) =>
      markupFor({ earlierApproaches }),
    );
    expect(new Set(heard).size).toBe(12);
    const offers = Array.from({ length: 4 }, (_, earlierApproaches) =>
      markupFor({ earlierApproaches, stage: "counteroffer" }),
    );
    expect(new Set([...heard, ...offers]).size).toBe(16);
  });

  it("presents every rival approach as an explicit modal decision", () => {
    const markup = renderToStaticMarkup(
      createElement(ResearcherPoachingDialog, {
        item: {
          key: "researcher-poaching:poaching:test",
          kind: "researcher-poaching",
          attention: "modal",
          researcherId: "researcher:test",
          researcherDisplayName: "Dr Test",
          poachingId: "poaching:test",
          rivalLabId: "lab:rival",
          rivalLabName: "xMind",
          stage: "rumour",
          earlierApproaches: 0,
          resolvesInWeeks: 1,
          responseRecorded: false,
          leavePercent: 68,
          createdAtTick: 12,
        },
        ifTheyLeave: "If they leave, xMind works 5% faster for nearly two years.",
        onReview: vi.fn(),
        onDefer: vi.fn(),
      }),
    );

    expect(markup).toContain("RIVAL APPROACH // RETENTION DECISION");
    expect(markup).toContain("xMind is recruiting Dr Test");
    expect(markup).toContain("resolves in 1 week");
    expect(markup).toContain("the chance that they leave is about 68%");
    expect(markup).toContain("xMind works 5% faster for nearly two years");
    expect(markup).toContain("Review rival approach");
    expect(markup).toContain("Decide later");
  });
});
