import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ShutdownResultDialog } from "./shutdown-result-dialog.tsx";

const shutdown: ComponentProps<typeof ShutdownResultDialog>["shutdown"] = {
  modelId: "model:one",
  displayName: "GBT-7",
  tick: 700,
  resisted: false,
  count: 1,
  report: "GBT-7 has been switched off, and every copy accounted for.",
  recovering: false,
  pauseOpen: false,
};

function markup(change: Partial<typeof shutdown> = {}): string {
  return renderToStaticMarkup(
    <ShutdownResultDialog
      shutdown={{ ...shutdown, ...change }}
      onContinue={() => undefined}
      onOpenRecovery={() => undefined}
    />,
  );
}

describe("the window that closes a shutdown", () => {
  it("says that it is over, and how it went", () => {
    expect(markup()).toContain("GBT-7 is off");
    expect(markup()).toContain("It went without a fuss.");
    expect(markup()).toContain("every copy accounted for");
    expect(markup({ resisted: true })).toContain("It didn&#x27;t want to go.");
  });

  it("never says goodbye in the same words twice, for as many as a lab shuts down", () => {
    const words = (resisted: boolean): Set<string> =>
      new Set([1, 2, 3, 4, 5, 6, 7, 8].map((count) => markup({ resisted, count })));
    expect(words(false).size).toBe(8);
    expect(words(true).size).toBe(8);
  });

  it("doesn't say that a model went without a fuss when it fought the first order", () => {
    const gaveIn = markup({ resistedBefore: true });
    expect(gaveIn).toContain("It had fought the last order.");
    expect(gaveIn).not.toContain("without a fuss");
  });

  it("says that the lab may ask everybody to stop, from today", () => {
    const words = "You can ask every other lab to stop too, from today.";
    expect(markup({ recovering: true, pauseOpen: true })).toContain(words);
    expect(markup({ recovering: true })).not.toContain(words);
  });

  it("offers the recovery only when there is one", () => {
    expect(markup()).not.toContain("See the recovery");
    expect(markup({ recovering: true })).toContain("See the recovery");
  });
});
