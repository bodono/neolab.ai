import { expect, test } from "@playwright/test";

import { importState, retentionState } from "./helpers/retention-save.ts";

test("the Lab feed preserves a rival approach and opens its retention response", async ({
  page,
}) => {
  // Importing a full save envelope through the file input is slow enough on
  // WebKit under Linux to exhaust the thirty-second default, which made this
  // test flaky on the weekly three-engine run.
  test.slow();
  await importState(page, retentionState());

  const feed = page.getByLabel("Recent lab activity");
  await expect(feed).toContainText("COUNTER-OFFER");
  await expect(feed).toContainText(/is recruiting .+/i);
  await expect(feed).toContainText("No retention offer submitted");
  await expect(feed).toContainText("3 weeks remaining");
  await feed.getByRole("button", { name: "Review counter-offer" }).click();

  const dossier = page.getByRole("dialog");
  await expect(dossier).toContainText("FORMAL OFFER REPORTED");
  await expect(dossier).toContainText(/is recruiting .+/i);
  await expect(dossier).toContainText("resolves in 3 weeks");
  await expect(dossier).toContainText("a researcher can be steady");
  await expect(dossier).toContainText("No retention offer submitted");
  await expect(dossier).toContainText(/Annual market review [+-]\d+%/);
  await dossier
    .getByRole("button", { name: /^Offer \$[\d.]+M$/ })
    .first()
    .click();
  await expect(dossier).toContainText("Immediate reassurance recorded");
});
