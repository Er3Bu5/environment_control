/* A setup saved in another window reaches this one when its page comes back into view, or within a minute on a screen
   that was left on. What may be switched goes by it at once. A page being edited keeps the setup it opened on, so what it
   would save is refused rather than written over what the other window saved. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, askHost, goTo, holdsPort, openNav, panelFrame, serviceCalls, tab } from "./helpers";

type Link = { id: string; entity: string; group: string };
type Zone = { id: string; name: string; description?: string; automations?: Link[] };
type Stored = { revision: number; zones: Zone[]; devices: { id: string; zones: string[]; place?: Record<string, unknown> }[]; room?: Record<string, unknown> };
const stored = (page: Page) => page.evaluate<Stored>("JSON.parse(JSON.stringify(fakeHA.config))");
const CONFLICT = "Setup was saved from somewhere else since this was opened. Reopen the panel to see it.";
const HIGH = "automation.critical_garden_temperature_high_day";

/* What another window saves: the setup as it's stored, with one change. */
async function savedElsewhere(page: Page, change: (c: Stored) => void): Promise<Stored> {
  const { revision, ...config } = await stored(page);
  change(config as Stored);
  await page.evaluate(`fakeHA.command(${JSON.stringify({ type: "environment_control/config/save", revision, config })})`);
  const after = await stored(page);
  expect(after.revision).toBe(revision + 1);
  return after;
}
const zone = (c: Stored, id: string) => c.zones.find((z) => z.id === id)!;
/* The tab, or the phone, comes back to this page. With hidden, it goes away. */
const seen = (page: Page, hidden = false) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { value: h, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
/* How often the setup was asked for from here on, and the revisions the frame was handed. */
const countReads = (page: Page) =>
  page.evaluate(`window.reads = 0; (() => { const send = fakeHA.command.bind(fakeHA); fakeHA.command = (msg) => { if (msg.type === "environment_control/config") window.reads++; return send(msg); }; })()`);
const reads = (page: Page) => page.evaluate<number>("window.reads");
async function recordHanded(frame: Frame): Promise<void> {
  await holdsPort(frame);
  await frame.evaluate(() => {
    const w = window as unknown as { handed: number[] };
    w.handed = [];
    (document.querySelector("ec-app") as unknown as { port: MessagePort }).port.addEventListener("message", (e) => { if (e.data?.type === "config") w.handed.push(e.data.revision); });
  });
}
const handed = (frame: Frame) => frame.evaluate(() => (window as unknown as { handed: number[] }).handed);
async function openDetails(frame: Frame, name: string): Promise<void> {
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: `Set up ${name}` }).click();
  await app(frame).getByRole("menuitem", { name: "Zone details" }).click();
}

test("coming back to the page, what another window unlinked or unmapped can't be switched from here", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await recordHanded(frame);
  const before = await stored(page), link = zone(before, "garden").automations!.find((a) => a.entity === HIGH)!, device = before.devices.find((d) => d.zones.includes("garden"))!;
  const after = await savedElsewhere(page, (c) => {
    zone(c, "garden").automations = zone(c, "garden").automations!.filter((a) => a.entity !== HIGH);
    const d = c.devices.find((x) => x.id === device.id)!;
    d.zones = [];
    delete d.place;
  });
  await seen(page);
  await expect.poll(() => handed(frame)).toEqual([after.revision]);
  expect(await askHost(frame, { type: "automation", req: 901, zone: "garden", link: link.id, on: false })).toEqual(expect.objectContaining({ ok: false, error: "That zone doesn't link that automation." }));
  expect(await askHost(frame, { type: "device", req: 902, id: device.id, action: "turn_off" })).toEqual(expect.objectContaining({ ok: false, error: "That device isn't mapped to a zone." }));
  expect(await serviceCalls(page)).toBe(0);
});

test("a page left on the screen catches up within a minute, and a hidden one asks for nothing", async ({ page }) => {
  await page.clock.install();
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await recordHanded(frame);
  await countReads(page);
  await seen(page, true);
  const after = await savedElsewhere(page, (c) => { zone(c, "veg").name = "Veg tent"; });
  await page.clock.fastForward(61_000);
  expect(await reads(page)).toBe(0);
  await page.evaluate(() => Object.defineProperty(document, "hidden", { value: false, configurable: true }));
  await page.clock.fastForward(61_000);
  await expect.poll(() => handed(frame)).toEqual([after.revision]);
  await openNav(frame);
  await expect(tab(frame, "Veg tent")).toBeVisible();
});

test("with nothing saved since, the page is asked for nothing new and told nothing", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await recordHanded(frame);
  await countReads(page);
  await seen(page);
  await expect.poll(() => reads(page)).toBe(1);
  /* An answer the host gives after that read, so anything it had to hand over has arrived. */
  await askHost(frame, { type: "device", req: 903, id: "none", action: "turn_off" });
  expect(await handed(frame)).toEqual([]);
});

test("a page being edited keeps what it opened on, its save is refused, and closing it shows the newer setup", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await recordHanded(frame);
  await openDetails(frame, "Veg");
  const name = app(frame).getByLabel("Zone name"), what = app(frame).getByLabel("Description, optional");
  await expect(name).toHaveValue("Veg");
  const after = await savedElsewhere(page, (c) => { zone(c, "veg").name = "Veg tent"; });
  await seen(page);
  await expect.poll(() => handed(frame)).toEqual([after.revision]);
  /* Only what's typed here is a change: the other window's name isn't offered back as one. */
  await what.fill("By the window");
  await what.press("Tab");
  await app(frame).getByRole("button", { name: "Review and apply" }).click();
  const review = app(frame).getByRole("dialog");
  await review.getByRole("button", { name: "Apply 1 change" }).click();
  await expect(review).toContainText(CONFLICT);
  /* Asking again changes nothing. */
  await review.getByRole("button", { name: "Apply 1 change" }).click();
  await expect(review).toContainText(CONFLICT);
  expect(await stored(page)).toEqual(after);
  await review.getByRole("button", { name: "Back to editing" }).click();
  await goTo(frame, "Overview");
  await app(frame).getByRole("alertdialog").getByRole("button", { name: "Discard and continue" }).click();
  await openNav(frame);
  await expect(tab(frame, "Veg tent")).toBeVisible();
  await tab(frame, "Setup").click();
  await openDetails(frame, "Veg tent");
  await expect(name).toHaveValue("Veg tent");
});

test("a zone removed in another window takes the page editing it with it", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await openDetails(frame, "Nursery");
  await expect(app(frame).getByLabel("Zone name")).toHaveValue("Nursery");
  await savedElsewhere(page, (c) => {
    c.zones = c.zones.filter((z) => z.id !== "nursery");
    for (const d of c.devices) {
      d.zones = d.zones.filter((id) => id !== "nursery");
      if (d.place) delete d.place.nursery;
    }
  });
  await seen(page);
  await expect(app(frame).getByLabel("Zone name")).toHaveCount(0);
  await openNav(frame);
  await expect(tab(frame, "Nursery")).toHaveCount(0);
});

test("a zone isn't removed on a question asked before another window saved", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await recordHanded(frame);
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: "Set up Nursery" }).click();
  await app(frame).getByRole("menuitem", { name: "Remove zone" }).click();
  const after = await savedElsewhere(page, (c) => { zone(c, "nursery").description = "Seedlings are in"; });
  await seen(page);
  await expect.poll(() => handed(frame)).toEqual([after.revision]);
  const ask = app(frame).getByRole("alertdialog");
  await ask.getByLabel("Type Nursery to confirm").fill("Nursery");
  await ask.getByRole("button", { name: "Remove zone" }).click();
  await expect(app(frame).getByText(`Nursery wasn't removed. ${CONFLICT}`)).toBeVisible();
  expect(await stored(page)).toEqual(after);
});

test("Link automations takes a newer setup at once and keeps its own change", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await recordHanded(frame);
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: "Set up Garden" }).click();
  await app(frame).getByRole("menuitem", { name: "Automations", exact: true }).click();
  const tick = (name: string) => app(frame).locator(".pickwrap", { has: frame.locator(".pick-text strong", { hasText: new RegExp(`^${name}$`) }) }).locator(".pickrow");
  await tick("Garden Lights On").click();
  await expect(tick("Garden Lights On")).toHaveAttribute("aria-pressed", "false");
  await expect(tick("Critical Garden Temperature High Day")).toHaveAttribute("aria-pressed", "true");
  const after = await savedElsewhere(page, (c) => { zone(c, "garden").automations = zone(c, "garden").automations!.filter((a) => a.entity !== HIGH); });
  await seen(page);
  await expect.poll(() => handed(frame)).toEqual([after.revision]);
  await expect(tick("Critical Garden Temperature High Day")).toHaveAttribute("aria-pressed", "false");
  await expect(tick("Garden Lights On")).toHaveAttribute("aria-pressed", "false");
});

test("one ticked in Link automations that another window linked is unticked with its notice, without a restart", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: "Set up Garden", exact: true }).click();
  await app(frame).getByRole("menuitem", { name: "Automations", exact: true }).click();
  await app(frame).getByRole("searchbox", { name: "Search Home Assistant" }).fill("porch");
  await app(frame).locator(".pickwrap", { has: frame.locator(".pick-text strong", { hasText: /^Porch Light On$/ }) }).locator(".pickrow").click();
  await expect(app(frame).locator("#link-taken")).toHaveCount(0);
  await savedElsewhere(page, (c) => { zone(c, "veg").automations = [...(zone(c, "veg").automations ?? []), { id: "porch", entity: "automation.porch_light_on", group: "control" }]; });
  await seen(page);
  await expect(app(frame).locator("#link-taken")).toContainText("Porch Light On was just linked to Zone: Veg, so it's no longer ticked here.");
});
