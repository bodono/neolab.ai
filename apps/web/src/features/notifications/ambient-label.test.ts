import { describe, expect, it } from "vitest";

import type { GameView } from "@neolab/sim/public";

import { ambientLabel } from "./ambient-label.ts";

function label(
  id: string | undefined,
  kind = "system",
  category: "ambient" | "reaction" = "ambient",
): string {
  return ambientLabel({
    tick: 1,
    summary: "A line",
    category,
    ...(id === undefined ? {} : { source: { kind, id } }),
  } as unknown as GameView["decisionLog"][number]);
}

describe("ambient label", () => {
  it.each([
    ["ambient:research", "RESEARCH DESK"],
    ["ambient:customers", "CUSTOMER DESK"],
    ["ambient:machines", "MACHINE ROOM"],
    ["ambient:government", "GOVERNMENT"],
    ["ambient:office", "GOVERNMENT"],
    ["ambient:pact", "BETWEEN LABS"],
    ["ambient:world", "BETWEEN LABS"],
    ["ambient:rival", "RIVAL GOSSIP"],
  ])("says what a line from %s is about", (id, expected) => {
    expect(label(id)).toBe(expected);
  });

  it("still knows the rival gossip in an older save", () => {
    expect(label("ambient:rival:base:lab.deepsearch-ai")).toBe("RIVAL GOSSIP");
  });

  it("calls a colleague's line lab chat, and a reaction a reaction", () => {
    expect(label("base:researcher.percy-liang", "researcher")).toBe("LAB CHAT");
    expect(label(undefined)).toBe("LAB CHAT");
    expect(label("ambient:ai", "system", "reaction")).toBe("REACTION");
  });
});
