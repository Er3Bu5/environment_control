/* A zone's link on its own page (#189): no line of words under the name, only the link icon beside it, a button whose
   hover text and name are the sentence the line said, and which opens the other end of the link. The sample room has
   Nursery linked to Veg, and Garden on its own. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, panelFrame } from "./helpers";

const linkIcon = (frame: Frame) => app(frame).locator(".pagehead .zlink");
const title = (frame: Frame, name: string) => app(frame).getByRole("heading", { level: 1, name, exact: true });
const focused = (frame: Frame) => app(frame).evaluate((el) => {
  const f = el.shadowRoot?.activeElement;
  return f ? `${f.tagName}:${f.textContent?.trim()}` : "";
});

async function zonePage(page: Page, name: string): Promise<Frame> {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await goTo(frame, name);
  await expect(title(frame, name)).toBeVisible();
  return frame;
}

test.describe("a zone's link icon", () => {
  test("sits beside the name on both ends of a link, saying the old line as hover text and name, with no line under the name", async ({ page }) => {
    const frame = await zonePage(page, "Nursery");
    for (const [name, said] of [["Nursery", "Linked to Zone: Veg"], ["Veg", "Zone: Nursery is linked to this zone"]] as const) {
      if (name === "Veg") await goTo(frame, "Veg");
      await expect(title(frame, name)).toBeVisible();
      await expect(app(frame).locator(".pagehead .zlinked")).toHaveCount(0);
      await expect(app(frame).locator(".pagehead")).not.toContainText(said);
      const button = app(frame).locator(".pagehead").getByRole("button", { name: said, exact: true });
      await expect(button).toHaveCount(1);
      await expect(button).toHaveAttribute("title", said);
      await expect(button.locator("svg")).toHaveCount(1);
      const h = (await title(frame, name).boundingBox())!, b = (await button.boundingBox())!;
      expect(b.x, "right of the name").toBeGreaterThanOrEqual(h.x + h.width);
      expect(b.y, "on the name's line").toBeLessThan(h.y + h.height);
      expect(b.y + b.height, "on the name's line").toBeGreaterThan(h.y);
    }
    await goTo(frame, "Garden");
    await expect(title(frame, "Garden")).toBeVisible();
    await expect(linkIcon(frame)).toHaveCount(0);
    await expect(app(frame).locator(".pagehead .zlinked")).toHaveCount(0);
  });

  test("opens the parent from the linked zone and the linked zone from the parent, focus on the new page's heading", async ({ page }) => {
    const frame = await zonePage(page, "Nursery");
    await linkIcon(frame).click();
    await expect(title(frame, "Veg")).toBeVisible();
    await expect.poll(() => focused(frame)).toBe("H1:Veg");
    await expect(linkIcon(frame)).toHaveAttribute("aria-label", "Zone: Nursery is linked to this zone");
    /* From the keyboard too. */
    await linkIcon(frame).focus();
    await page.keyboard.press("Enter");
    await expect(title(frame, "Nursery")).toBeVisible();
    await expect.poll(() => focused(frame)).toBe("H1:Nursery");
  });

  test("leaves the name centred on the heading row, at 390px and at 1280px", async ({ page, isMobile }) => {
    test.skip(isMobile, "window widths are a desktop matter: the phone project pins its own");
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const frame = await zonePage(page, "Nursery");
      const off = await app(frame).evaluate((el) => {
        const root = el.shadowRoot!, h = root.querySelector(".pagehead h1")!.getBoundingClientRect(), main = root.querySelector("main")!.getBoundingClientRect();
        const b = root.querySelector(".pagehead .zlink")!.getBoundingClientRect();
        return { centre: h.left + h.width / 2 - (main.left + main.width / 2), clear: b.left >= h.right, inside: b.right <= main.right };
      });
      expect(Math.abs(off.centre), `${width}px: name centred`).toBeLessThanOrEqual(1);
      expect(off.clear, `${width}px: icon clear of the name`).toBe(true);
      expect(off.inside, `${width}px: icon inside the page`).toBe(true);
    }
  });
});
