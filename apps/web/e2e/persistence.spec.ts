import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { expect, test } from "@playwright/test";

test("autosaves survive reload and corrupt loads stay safely on the title screen", async ({
  page,
}) => {
  await page.goto("/?campaign=classic");
  await page.getByRole("button", { name: "Start muted" }).click();
  await page.getByRole("radio", { name: /Stan Altmann/ }).click();
  await page.getByRole("button", { name: "Enter the lab" }).click();
  const deferBlockingEvent = async (): Promise<void> => {
    const dialog = page.getByRole("dialog").first();
    if (!(await dialog.isVisible())) return;
    const exit = dialog
      .getByRole("button", { name: /^(Decide later|Not now|Continue|Close)/ })
      .first();
    if (await exit.isVisible()) await exit.click();
  };
  for (let week = 0; week < 4; week += 1) {
    await page.getByRole("button", { name: "Step one week" }).click();
    await deferBlockingEvent();
  }

  await expect
    .poll(() =>
      page.evaluate(async () => {
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("neolab.ai-saves", 1);
          request.addEventListener("success", () => resolve(request.result));
          request.addEventListener("error", () =>
            reject(request.error ?? new Error("Could not open save database")),
          );
        });
        const transaction = database.transaction("save-slots", "readonly");
        const count = await new Promise<number>((resolve, reject) => {
          const request = transaction.objectStore("save-slots").count();
          request.addEventListener("success", () => resolve(request.result));
          request.addEventListener("error", () =>
            reject(request.error ?? new Error("Could not count save slots")),
          );
        });
        database.close();
        return count;
      }),
    )
    .toBe(1);

  await page.reload();
  await expect(page.getByRole("heading", { name: /neolab\.ai/i })).toBeVisible();
  const continueButton = page.getByRole("button", { name: "Continue" });
  await expect(continueButton).toBeVisible();

  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("neolab.ai-saves", 1);
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () =>
        reject(request.error ?? new Error("Could not open save database")),
      );
    });
    const transaction = database.transaction(["save-slots", "save-records"], "readwrite");
    const slots = transaction.objectStore("save-slots");
    const records = transaction.objectStore("save-records");
    const pointer = await new Promise<{ saveId: string; recordId: string }>(
      (resolve, reject) => {
        // Each run autosaves to its own slot; this run has exactly one.
        const request = slots.getAll();
        request.addEventListener("success", () =>
          resolve(
            (request.result as unknown as { saveId: string; recordId: string }[])[0] as {
              saveId: string;
              recordId: string;
            },
          ),
        );
        request.addEventListener("error", () =>
          reject(request.error ?? new Error("Could not read save pointer")),
        );
      },
    );
    const record = await new Promise<{
      recordId: string;
      envelope: { state: { run: { tick: number } } };
    }>((resolve, reject) => {
      const request = records.get(pointer.recordId);
      request.addEventListener("success", () => {
        // IndexedDB types the result as `any`. Widen it to `unknown` first so
        // the cast below is a checked narrowing rather than a no-op on `any`.
        const result: unknown = request.result;
        resolve(
          result as {
            recordId: string;
            envelope: { state: { run: { tick: number } } };
          },
        );
      });
      request.addEventListener("error", () =>
        reject(request.error ?? new Error("Could not read save record")),
      );
    });
    record.envelope.state.run.tick += 1;
    await new Promise<void>((resolve, reject) => {
      const request = records.put(record);
      request.addEventListener("success", () => resolve());
      request.addEventListener("error", () =>
        reject(request.error ?? new Error("Could not corrupt save fixture")),
      );
    });
    await new Promise<void>((resolve, reject) => {
      transaction.addEventListener("complete", () => resolve());
      transaction.addEventListener("abort", () =>
        reject(transaction.error ?? new Error("Corrupt fixture transaction aborted")),
      );
    });
    database.close();
  });

  await continueButton.click();
  await expect(page.getByRole("heading", { name: /neolab\.ai/i })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/checksum mismatch/i);
});

const archivedSave = (fixture: string): Buffer =>
  gunzipSync(
    readFileSync(
      new URL(
        `../../../packages/sim/src/persistence/__fixtures__/v0.0.19/${fixture}.json.gz`,
        import.meta.url,
      ),
    ),
  );

test("one save that cannot be opened neither hides the others nor stays for good", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "guided-garage.neolab-save.json",
    mimeType: "application/json",
    buffer: archivedSave("guided-garage"),
  });
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(1);
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("neolab.ai-saves", 1);
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () =>
        reject(request.error ?? new Error("Could not open save database")),
      );
    });
    const transaction = database.transaction(["save-slots", "save-records"], "readwrite");
    // A save written before the endgame redesign, left over from an old visit.
    transaction.objectStore("save-slots").put({ saveId: "old", recordId: "old" });
    transaction.objectStore("save-records").put({
      recordId: "old",
      envelope: {
        format: "neolab-save",
        saveVersion: 5,
        engineRulesVersion: "1",
        contentVersion: "1",
        contentHash: "old",
        randomContractVersion: 1,
        saveId: "old",
        slotType: "autosave",
        displayName: "Garage Relic",
        createdAtIso: "2026-01-01T00:00:00.000Z",
        updatedAtIso: "2026-01-01T00:00:00.000Z",
        checksum: "0".repeat(64),
        state: {},
      },
    });
    await new Promise<void>((resolve, reject) => {
      transaction.addEventListener("complete", () => resolve());
      transaction.addEventListener("abort", () =>
        reject(transaction.error ?? new Error("Old save fixture transaction aborted")),
      );
    });
    database.close();
  });
  await page.reload();

  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(1);
  const unreadable = page.getByRole("region", { name: "Saves that cannot be opened" });
  await expect(unreadable).toContainText("Garage Relic");
  await expect(unreadable).toContainText("predates the endgame redesign");
  await expect(unreadable.getByRole("button", { name: "Export" })).toBeVisible();

  await unreadable.getByRole("button", { name: "Delete Garage Relic" }).click();
  await expect(unreadable.getByRole("button", { name: "Keep" })).toBeFocused();
  await unreadable.getByRole("button", { name: "Keep" }).click();
  await expect(unreadable).toContainText("Garage Relic");
  await unreadable.getByRole("button", { name: "Delete Garage Relic" }).click();
  await unreadable
    .getByRole("button", { name: "Delete Garage Relic permanently" })
    .click();
  await expect(page.getByRole("status")).toContainText("Deleted Garage Relic");
  await expect(unreadable).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(1);
});

test("a run that cannot be saved says so and can still be exported or left", async ({
  page,
}) => {
  await page.goto("/?campaign=classic");
  await page.getByRole("button", { name: "Start muted" }).click();
  await page.getByRole("button", { name: "Enter the lab" }).click();
  await expect(page.locator(".game-shell")).toBeVisible();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("The storage quota is used up", "QuotaExceededError");
    };
  });

  await page.getByRole("button", { name: "Quit / new game" }).click();
  const dialog = page.getByRole("dialog", { name: "Return to the title screen?" });
  await dialog.getByRole("button", { name: "Save & return to title" }).click();
  await expect(dialog.getByRole("alert")).toContainText("The storage quota is used up");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export a copy" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.neolab-save\.json$/);

  await dialog.getByRole("button", { name: "Keep playing" }).click();
  const notice = page.getByRole("alert").filter({ hasText: "PROGRESS NOT SAVED" });
  await expect(notice).toContainText("The storage quota is used up");
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toHaveCount(0);

  await page.getByRole("button", { name: "Quit / new game" }).click();
  await dialog.getByRole("button", { name: "Save & return to title" }).click();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.getByRole("heading", { name: /neolab\.ai/i })).toBeVisible();
});

// Saves exported by the last public release must open in this build: a player
// returning to the site keeps their run. The archive is shared with the sim's
// save-compatibility test (docs/save-compatibility.md).
for (const fixture of ["classic-year-four", "guided-garage", "endgame-rollout"]) {
  test(`a v0.0.19 ${fixture} save opens and keeps running`, async ({ page }) => {
    // classic-year-four resumes with ten modals queued, and dismissing each
    // re-renders a four-year dashboard; WebKit on a CI runner needs more than
    // the default 30 seconds for that.
    test.slow();
    await page.goto("/?campaign=classic");
    await page.locator('input[type="file"]').setInputFiles({
      name: `${fixture}.neolab-save.json`,
      mimeType: "application/json",
      buffer: archivedSave(fixture),
    });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".game-shell")).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: /fault|crash/i })).toHaveCount(
      0,
    );
    // The run resumes with whatever alerts it had queued; clear them first.
    for (let guard = 0; guard < 10; guard += 1) {
      const modal = page.locator('[role="dialog"], [role="alertdialog"]').first();
      if (!(await modal.isVisible().catch(() => false))) break;
      // A trial that waits for an answer holds the clock until it gets one.
      const answer = modal.getByRole("button", { name: /Commit response/i }).first();
      if (await answer.isVisible().catch(() => false)) {
        await answer.click();
        continue;
      }
      const exit = modal
        .getByRole("button", {
          name: /^(Decide later|Not now|Continue|Close|Acknowledge|Understood|Dismiss|Open the garage)/,
        })
        .first();
      if (!(await exit.isVisible().catch(() => false))) break;
      await exit.click();
    }
    await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0);
    const week = await page.locator(".identity-header").textContent();
    await page.getByRole("button", { name: "Step one week" }).click();
    await expect(page.locator(".identity-header")).not.toHaveText(week ?? "");
  });
}

test("replaying from Crisis Start keeps the later autosave", async ({ page }) => {
  const dismissDialogs = async (): Promise<void> => {
    const dialog = page.getByRole("dialog").first();
    for (let guard = 0; guard < 8 && (await dialog.isVisible()); guard += 1) {
      await dialog
        .getByRole("button", { name: /^(Decide later|Not now|Continue|Close)/ })
        .first()
        .click();
    }
  };
  // Crisis Start is saved on nomination, so a replay declares again.
  const declareAndLeave = async (): Promise<void> => {
    await page.getByRole("button", { name: "Continue internal review" }).click();
    await dismissDialogs();
    await page.getByRole("button", { name: "Quit / new game" }).click();
    await page.getByRole("button", { name: "Save & return to title" }).click();
    await expect(savedLabs).toBeVisible();
  };
  const savedLabs = page.getByRole("region", { name: "Saved labs" });
  const savedLab = (name: RegExp) =>
    savedLabs.getByRole("listitem").filter({ hasText: name });

  await page.goto("/?scenario=endgame");
  await page.getByRole("button", { name: "Step one week" }).click();
  // The title screen would launch the scenario again if it were still in the URL.
  await page.evaluate(() => window.history.replaceState(null, "", "/"));
  await dismissDialogs();
  await page.getByRole("button", { name: "Deployment Crisis", exact: true }).click();
  await page.getByRole("button", { name: /^Nominate / }).click();
  await page
    .getByRole("dialog", { name: /Nominate .+\?/ })
    .getByRole("button", { name: /^Nominate / })
    .click();
  await declareAndLeave();
  const autosave = savedLab(/Autosave · /);
  await expect(autosave).toHaveCount(1);
  const laterSave = await autosave.innerText();

  await savedLab(/Crisis Start · /)
    .getByRole("button", { name: "Continue" })
    .click();
  await declareAndLeave();

  await expect(savedLab(/Replay · /)).toHaveCount(1);
  await expect(autosave).toHaveCount(1);
  expect(await autosave.innerText()).toBe(laterSave);
});
