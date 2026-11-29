/* A zone's link on its own page (#189): no line of words under the name, only the link icon beside it, a button whose
   hover text and name are the sentence the line said, and which opens the other end of the link. The sample room has
   Nursery linked to Veg, and Garden on its own. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, panelFrame, zoneHeading } from "./helpers";

const linkIcon = (frame: Frame) => app(frame).locator(".pagehead .zlink");
const title = zoneHeading;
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

  test("centres dot, name and icon as one group on the heading row, the icon as close to the name as the dot, at 390px and at 1280px", async ({ page, isMobile }) => {
    test.skip(isMobile, "window widths are a desktop matter: the phone project pins its own");
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const frame = await zonePage(page, "Nursery");
      const off = await app(frame).evaluate((el) => {
        const root = el.shadowRoot!, h = root.querySelector(".pagehead h1")!, main = root.querySelector("main")!.getBoundingClientRect();
        const b = root.querySelector(".pagehead .zlink")!.getBoundingClientRect(), d = h.querySelector(".zdot")!.getBoundingClientRect();
        const text = [...h.querySelectorAll("*"), h].flatMap((e) => [...e.childNodes]).find((n) => n.nodeType === 3 && n.textContent!.trim())!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const t = range.getBoundingClientRect();
        return { centre: (d.left + b.right) / 2 - (main.left + main.width / 2), dotGap: t.left - d.right, iconGap: b.left - t.right, inside: b.right <= main.right };
      });
      /* The mock's rule since the dot came (#191): the group is centred, not the name, so the icon sits tight against it. */
      expect(Math.abs(off.centre), `${width}px: dot, name and icon centred`).toBeLessThanOrEqual(1);
      expect(off.dotGap, `${width}px: dot clear of the name`).toBeGreaterThan(0);
      expect(Math.abs(off.iconGap - off.dotGap), `${width}px: icon as close to the name as the dot`).toBeLessThanOrEqual(2);
      expect(off.inside, `${width}px: icon inside the page`).toBe(true);
    }
  });
});
