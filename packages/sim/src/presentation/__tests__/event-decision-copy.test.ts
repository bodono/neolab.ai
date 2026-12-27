import { describe, expect, it } from "vitest";

import { readableEventDecision } from "../event-decision-copy.ts";

describe("readableEventDecision", () => {
  it("turns the stored line into a question and an answer", () => {
    expect(readableEventDecision("Event decision: A quiet offer / Take the call.")).toBe(
      "A quiet offer. You chose: Take the call.",
    );
    expect(readableEventDecision("Event expired to: Who left this on? / Say it.")).toBe(
      "Who left this on? Nobody answered in time, so: Say it.",
    );
  });

  it("does not double a full stop the answer brought with it", () => {
    expect(readableEventDecision("Event decision: Lunch / Yes. All of it..")).toBe(
      "Lunch. You chose: Yes. All of it.",
    );
  });

  it("leaves every other line alone", () => {
    const line = "Staff Commons called off before it began; $12M returned.";
    expect(readableEventDecision(line)).toBe(line);
  });
});
