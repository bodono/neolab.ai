import { describe, expect, it } from "vitest";

import { heldBackText } from "./caretaker-return-dialog.tsx";

describe("what The Caretaker's window says held the model back", () => {
  it("answers the launch page's question, and says what would help", () => {
    const work = heldBackText({ kind: "would-not-work-with-us" });
    expect(work.answer).toContain("Will it work with you? Not quite.");
    expect(work.helps).toContain("Alignment research");

    const good = heldBackText({
      kind: "did-no-good",
      programmeName: "Medicine and biological discovery",
    });
    expect(good.answer).toContain("Will it do good? Not yet.");
    expect(good.answer).toContain("its work on medicine and biological discovery");
    expect(good.helps).toContain("readier programme");

    expect(heldBackText({ kind: "stayed-inside" }).answer).toContain("fortress");
  });
});
