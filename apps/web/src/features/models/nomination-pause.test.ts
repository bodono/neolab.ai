import { describe, expect, it } from "vitest";

import { provenCopyText } from "./nomination-pause.ts";

describe("provenCopyText", () => {
  it("gives a copy of The Caretaker its own, earlier date", () => {
    expect(
      provenCopyText({ untilTick: 152, remainingWeeks: 52, provenCopyFromTick: 126 }),
    ).toMatch(/may be nominated from /u);
    expect(
      provenCopyText({ untilTick: 152, remainingWeeks: 20, provenCopyFromTick: 126 }),
    ).toMatch(/may be nominated now\.$/u);
  });

  it("says nothing when no copy may return early", () => {
    expect(provenCopyText({ untilTick: 152, remainingWeeks: 52 })).toBeUndefined();
    expect(
      provenCopyText({ untilTick: 152, remainingWeeks: 52, provenCopyFromTick: 152 }),
    ).toBeUndefined();
  });
});
