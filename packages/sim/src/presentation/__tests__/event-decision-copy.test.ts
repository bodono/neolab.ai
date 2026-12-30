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

  it("does not put a full stop after a title that is a question", () => {
    expect(readableEventDecision("Event opened: Who left this on?.")).toBe(
      "Event opened: Who left this on?",
    );
    expect(readableEventDecision("Event opened: A quiet offer.")).toBe(
      "Event opened: A quiet offer.",
    );
  });

  it("leaves every other line alone", () => {
    const line = "Staff Commons called off before it began; $12M returned.";
    expect(readableEventDecision(line)).toBe(line);
  });
});
