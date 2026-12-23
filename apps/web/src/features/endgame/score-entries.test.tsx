import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ScoreEntries } from "./ending-screen.tsx";

function entries(amounts: readonly number[]) {
  return amounts.map((amount, index) => ({
    key: `entry/${String(index)}`,
    tick: index,
    categoryId: "score.scientific-legacy" as const,
    amount,
    amountLabel: String(amount),
    explanation: `Award ${String(index)}`,
  }));
}

describe("the final score's entries", () => {
  it("shows a short list whole and in order", () => {
    const html = renderToStaticMarkup(<ScoreEntries entries={entries([50, 900, 10])} />);
    expect(html).not.toContain("<details>");
    expect(html.indexOf("Award 0")).toBeLessThan(html.indexOf("Award 1"));
  });

  it("puts the entries that moved a long list most first, and folds the rest", () => {
    const amounts = Array.from({ length: 40 }, (_, index) => index + 1);
    amounts[3] = -500;
    const html = renderToStaticMarkup(<ScoreEntries entries={entries(amounts)} />);
    const [shown = "", folded = ""] = html.split("<details>");
    expect(shown.match(/<li>/g)).toHaveLength(8);
    expect(shown.indexOf("Award 3<")).toBeLessThan(shown.indexOf("Award 39<"));
    expect(folded).toContain("32 smaller entries");
    expect(folded.match(/<li>/g)).toHaveLength(32);
  });
});
