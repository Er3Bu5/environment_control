/* A menu that drops from a button is as tall as its items need, up to the room between the button and the window's
   edge, and scrolls only when that runs out (#225): capped at 40% of the window like a list of matches, the page menu
   scrolled on a tall screen with room to spare. A helper search box's matches keep that cap, so a long list of them
   doesn't cover the page. The fake HA's page menu is about 270 px tall, so a 530 px frame is one where 40% of it is too
   little but the room below the button is plenty, and a 270 px frame has too little room for it either way. */
import { type Frame, type Locator, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, panelFrame } from "./helpers";

/* Sizes the frame's own window, which is what a dropped list is fixed to, not the page's: Home Assistant's bar sits
   above the frame. */
async function at(page: Page, height: number): Promise<Frame> {
  const width = page.viewportSize()?.width ?? 1280;
  await page.setViewportSize({ width, height });
  await page.goto(PAGE);
  let frame = await panelFrame(page);
  const chrome = height - (await frame.evaluate(() => window.innerHeight));
  await page.setViewportSize({ width, height: height + chrome });
  await page.goto(PAGE);
  frame = await panelFrame(page);
  expect(await frame.evaluate(() => window.innerHeight)).toBe(height);
  return frame;
}

async function pageMenu(frame: Frame): Promise<Locator> {
  const burger = app(frame).getByRole("navigation").getByRole("button", { name: "Menu", exact: true });
  await burger.click();
  const menu = app(frame).locator(`#${await burger.getAttribute("aria-controls")}`);
  await expect(menu).toBeVisible();
  return menu;
}

const measure = (l: Locator) =>
  l.evaluate((el) => ({ ...el.getBoundingClientRect().toJSON(), scroll: el.scrollHeight, client: el.clientHeight, view: window.innerHeight }));

test.describe("how tall a dropped list is", () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "window heights are a desktop matter: the phone project pins its own"));

  test("the page menu shows every item without scrolling on a tall window", async ({ page }) => {
    const frame = await at(page, 530);
    const box = await measure(await pageMenu(frame));
    expect(box.scroll, "the menu scrolls").toBeLessThanOrEqual(box.client);
    expect(box.height).toBeGreaterThan(box.view * 0.4);
    expect(box.bottom).toBeLessThanOrEqual(box.view - 8);
  });

  test("the page menu is capped to the room below its button on a short window, and scrolls", async ({ page }) => {
    const frame = await at(page, 270);
    const menu = await pageMenu(frame);
    const box = await measure(menu);
    const button = await app(frame).getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).evaluate((el) => el.getBoundingClientRect().bottom);
    expect(box.scroll, "the menu doesn't scroll").toBeGreaterThan(box.client);
    expect(box.top).toBeGreaterThan(button);
    expect(box.bottom).toBeLessThanOrEqual(box.view - 8 + 1);
    expect(box.bottom).toBeGreaterThan(box.view - 8 - 2);
  });

  test("a helper search box's matches keep their cap at 40% of the window", async ({ page }) => {
    const frame = await at(page, 530);
    await goTo(frame, "Setup");
    await app(frame).getByRole("button", { name: "Set up Garden" }).click();
    await app(frame).getByRole("menuitem", { name: "Targets, day and night" }).click();
    await app(frame).locator("#sh-on").getByRole("combobox").focus();
    const list = app(frame).locator("#sh-on").getByRole("listbox");
    await expect(list).toBeVisible();
    const box = await measure(list);
    expect(box.scroll, "the list has more matches than fit its cap").toBeGreaterThan(box.client);
    const row = await list.getByRole("option").first().evaluate((el) => (el as HTMLElement).offsetHeight);
    expect(box.height).toBeLessThanOrEqual(Math.max(box.view * 0.4, row * 4 + 10) + 1);
  });
});
