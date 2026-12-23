import { expect, test, type Locator, type Page } from "@playwright/test";

import { importState, retentionState } from "./helpers/retention-save.ts";

/** Chrome can apply the new width's styles a frame before it lays the page out again. */
async function resizeTo(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 844 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** The window stays on screen, and nothing in it is cut off or scrolls sideways. */
async function expectWindowToFit(
  page: Page,
  window: Locator,
  width: number,
): Promise<void> {
  await resizeTo(page, width);
  const layout = await window.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    return {
      left,
      right,
      sideways: [element, ...element.querySelectorAll("*")]
        .filter(
          (item) =>
            (item === element ||
              ["auto", "scroll"].includes(getComputedStyle(item).overflowX)) &&
            item.scrollWidth > item.clientWidth + 1,
        )
        .map((item) => item.getAttribute("class")),
    };
  });
  expect(layout.left, `left edge at ${String(width)}`).toBeGreaterThanOrEqual(0);
  expect(layout.right, `right edge at ${String(width)}`).toBeLessThanOrEqual(width);
  expect(layout.sideways, `too wide inside at ${String(width)}`).toEqual([]);
}

test("the pause banner and the main windows fit phone and tablet screens", async ({
  page,
}) => {
  test.slow();
  await importState(page, retentionState());
  await page
    .getByLabel("Recent lab activity")
    .getByRole("button", { name: "Review counter-offer" })
    .click();

  const dossier = page.getByRole("dialog");
  for (const width of [320, 390]) {
    await expectWindowToFit(page, dossier, width);
    await expect(
      dossier.getByRole("button", { name: "Close researcher dossier" }),
    ).toBeInViewport({ ratio: 1 });
  }
  await dossier
    .getByRole("button", { name: /^Offer \$[\d.]+M$/ })
    .first()
    .click();
  await dossier.getByRole("button", { name: "Close researcher dossier" }).click();

  // The offer leaves time paused, and the banner names the researcher in its button.
  const banner = page.locator(".warning-banner");
  await expect(
    banner.getByRole("button", { name: /^Review .+'s rival approach$/ }),
  ).toBeVisible();
  for (const width of [320, 390, 561, 700, 820]) {
    await resizeTo(page, width);
    const layout = await banner.evaluate((element) => {
      const edge = element.getBoundingClientRect();
      return {
        pageOverflow:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
        buttonsOutside: [...element.querySelectorAll("button")].filter((button) => {
          const { left, right } = button.getBoundingClientRect();
          return left < edge.left || right > edge.right;
        }).length,
        textWidth: element.firstElementChild!.getBoundingClientRect().width,
      };
    });
    expect(layout, `banner at ${String(width)}`).toMatchObject({
      pageOverflow: 0,
      buttonsOutside: 0,
    });
    expect(layout.textWidth, `text at ${String(width)}`).toBeGreaterThanOrEqual(240);
  }

  await page
    .locator(".command-status-strip")
    .getByRole("button", { name: "Buy", exact: true })
    .click();
  const procurement = page.getByRole("dialog", { name: "Buy & sell GPUs" });
  for (const width of [320, 390]) {
    await expectWindowToFit(page, procurement, width);
  }
  await page.keyboard.press("Escape");

  await page
    .getByRole("navigation", { name: "Lab sections" })
    .getByRole("button", { name: /Models/ })
    .click();
  await page.getByRole("button", { name: "Configure first training run" }).click();
  const training = page.getByRole("dialog", {
    name: "Authorise a new model generation",
  });
  for (const width of [390, 561, 761, 820, 1000]) {
    await expectWindowToFit(page, training, width);
  }
});
