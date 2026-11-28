/* A menu stays inside the window however narrow it is (#103): at 320 px the zone's Setup menu opened partly off the
   left edge. Measured at the narrowest width and a few above it, against the frame's own window, which is what a
   dropped list is fixed to. */
import { type Frame, type Locator, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, moreButton, panelFrame } from "./helpers";

const WIDTHS = [320, 360, 414, 600, 1024];

async function inside(frame: Frame, menu: Locator): Promise<void> {
  await expect(menu).toBeVisible();
  const box = await menu.evaluate((el) => ({ ...el.getBoundingClientRect().toJSON(), w: document.documentElement.clientWidth }));
  expect(box.left, `left edge at ${box.w} px`).toBeGreaterThanOrEqual(0);
  expect(box.right, `right edge at ${box.w} px`).toBeLessThanOrEqual(box.w);
}

async function at(page: Page, width: number): Promise<Frame> {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(PAGE);
  return panelFrame(page);
}

test.describe("menus at narrow widths", () => {
  for (const width of WIDTHS) {
    test(`a zone's Setup menu stays inside the window at ${width} px`, async ({ page }) => {
      const frame = await at(page, width);
      await goTo(frame, "Setup");
      const burger = app(frame).getByRole("button", { name: "Set up Garden", exact: true });
      await burger.click();
      await inside(frame, app(frame).locator(`#${await burger.getAttribute("aria-controls")}`));
    });

    test(`a zone's More menu stays inside the window at ${width} px`, async ({ page }) => {
      const frame = await at(page, width);
      await goTo(frame, "Garden");
      await moreButton(frame).click();
      await inside(frame, app(frame).locator(`#${await moreButton(frame).getAttribute("aria-controls")}`));
    });
  }
});
