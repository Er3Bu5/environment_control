/* The host's own dialog before a save: what it asks about, and that nothing gets past it while it's open. Saves go
   through the panel's own way out to the host, as a raw request whatever its screens would send. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, hostButton, hostDialogOpen, hostDialogText, panelFrame, zoneHeading } from "./helpers";

type Answer = { ok: boolean; error?: string };
type Stored = { revision: number; zones: Record<string, unknown>[]; devices: Record<string, unknown>[]; room?: Record<string, unknown> };
const stored = (page: Page) => page.evaluate<Stored>("JSON.parse(JSON.stringify(fakeHA.config))");
const calls = (page: Page) => page.evaluate<{ domain: string; service: string; data: Record<string, unknown> }[]>("fakeHA.calls");
const ask = (frame: Frame, type: string, body: Record<string, unknown>) =>
  frame.evaluate(([t, b]) => (document.querySelector("ec-app") as unknown as { ask(t: string, b: unknown): Promise<Answer> }).ask(t, b), [type, body] as const);
const save = (frame: Frame, s: Stored, change: Partial<Stored>) => ask(frame, "save", { base: s.revision, config: { zones: s.zones, devices: s.devices, room: s.room, ...change } });
/* The answer, or "waiting" while the host is still asking. */
const settle = (p: Promise<Answer>, ms = 1500) => Promise.race([p, new Promise<"waiting">((r) => setTimeout(() => r("waiting"), ms))]);
const PUMP = "switch.reservoir_pump";
const pump = (zone: string) => ({ id: "pump", name: "Pump", type: "Heater", icon: "thermo", ctl: "switch", zones: [zone], entity: PUMP });
/* The spare plug, stored with no zone, mapped to Garden: a save the host asks about. */
const spareInGarden = (s: Stored) => s.devices.map((d) => (d.id === "spare-plug" ? { ...d, zones: ["garden"] } : d));
async function clickAllow(page: Page): Promise<void> {
  const b = await hostButton(page, "allow");
  await page.mouse.click(b!.x, b!.y);
}

for (const [list, zone] of [["lights", "garden"], ["redLights", "veg"]] as const) {
  test(`a switch a zone follows as its ${list}, mapped later as a device, waits for the host's own dialog; Escape stores nothing and the device can't be switched`, async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    let s = await stored(page);
    const zones = s.zones.map((z) => (z.id === zone ? { ...z, [list]: [...((z[list] as string[]) ?? []), PUMP] } : z));
    expect(await settle(save(frame, s, { zones }))).toEqual(expect.objectContaining({ ok: true }));
    s = await stored(page);
    const mapping = save(frame, s, { devices: [...s.devices, pump(zone)] });
    expect(await settle(mapping)).toBe("waiting");
    const text = await hostDialogText(page);
    expect(text).toContain(PUMP);
    expect(text).toContain("Reservoir Pump.");
    await page.keyboard.press("Escape");
    expect(await mapping).toEqual(expect.objectContaining({ ok: false, error: "Not allowed, so nothing was saved." }));
    expect(await stored(page)).toEqual(s);
    expect((await ask(frame, "device", { id: "pump", action: "turn_on" })).ok).toBe(false);
    expect(await calls(page)).toEqual([]);
  });
}

test("a save that maps a device and renames its zone to the device's area is asked about under the zone's stored name, and still flagged", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const zones = s.zones.map((z) => (z.id === "garden" ? { ...z, name: "Reservoir" } : z));
  const p = save(frame, s, { zones, devices: [...s.devices, pump("garden")] });
  await expect.poll(() => hostDialogOpen(page)).toBe(true);
  const text = await hostDialogText(page);
  expect(text).toContain("For the Garden zone.");
  expect(text).toContain("In the Reservoir area in Home Assistant, not in the Garden area.");
  await page.keyboard.press("Escape");
  expect((await p).ok).toBe(false);
  expect(await stored(page)).toEqual(s);
});

test("a zone new in the save goes by the name the save gives it, as one short line", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  for (const [name, shown] of [["Flower tent", "Flower tent"], ["Flower\u202e\n tent", "Flower tent"], ["x".repeat(400), "x".repeat(100)]]) {
    const p = save(frame, s, { zones: [...s.zones, { id: "tent", name, sensors: [] }], devices: [...s.devices, pump("tent")] });
    await expect.poll(() => hostDialogOpen(page)).toBe(true);
    expect(await hostDialogText(page)).toContain(`For the ${shown} zone. Allow`);
    await page.keyboard.press("Escape");
    expect((await p).ok).toBe(false);
  }
});

test("the dialog starts with the zones the save is for, or with none for the room's own helper", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page), rest = "Allow only what you meant to add: once allowed, the panel can control it from now on.";
  const cases: [Partial<Stored>, string][] = [
    [{ devices: [...s.devices, pump("garden")] }, `For the Garden zone. ${rest}`],
    [{ devices: [...s.devices, { ...pump("garden"), zones: ["garden", "veg"] }] }, `For the Garden and Veg zones. ${rest}`],
    [{ room: { alertRepeat: "input_number.spare_vpd_threshold" } }, rest],
  ];
  for (const [change, says] of cases) {
    const p = save(frame, s, change);
    await expect.poll(() => hostDialogOpen(page)).toBe(true);
    expect(await hostDialogText(page, "P")).toBe(says);
    await page.keyboard.press("Escape");
    expect((await p).ok).toBe(false);
  }
});

test("a zone and an area of the same name aren't flagged when both hold a character the dialog leaves out", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page), name = "\u200fReservoir";
  await page.evaluate(`fakeHA.registry.areas.reservoir.name = ${JSON.stringify(name)}; fakeHA.publish()`);
  const p = save(frame, s, { zones: [...s.zones, { id: "tent", name, sensors: [] }], devices: [...s.devices, pump("tent")] });
  await expect.poll(() => hostDialogOpen(page)).toBe(true);
  const text = await hostDialogText(page);
  expect(text).toContain("For the Reservoir zone.");
  expect(text).toContain("Reservoir Pump. tuya_local, Reservoir.");
  expect(await hostDialogText(page, "STRONG")).toBe("");
  await page.keyboard.press("Escape");
  expect((await p).ok).toBe(false);
});

test("a click on Allow in the dialog's first second does nothing, and the save keeps waiting", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const p = save(frame, s, { devices: spareInGarden(s) });
  await expect.poll(() => hostDialogOpen(page)).toBe(true);
  await clickAllow(page);
  expect(await hostDialogOpen(page)).toBe(true);
  expect(await settle(p, 300)).toBe("waiting");
  expect((await stored(page)).revision).toBe(s.revision);
  await page.keyboard.press("Escape");
  expect((await p).ok).toBe(false);
});

test("Back closes the dialog as a no, and the next Back reaches the panel again", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await goTo(frame, "Garden");
  /* The history entry the host keeps in front while the panel has somewhere to go back to. */
  const back = async () => {
    await expect.poll(() => page.evaluate(() => !!(history.state && (history.state as { ecBack?: boolean }).ecBack))).toBe(true);
    await page.evaluate(() => history.back());
  };
  const s = await stored(page);
  const p = save(frame, s, { devices: spareInGarden(s) });
  await expect.poll(() => hostDialogOpen(page)).toBe(true);
  await back();
  expect(await p).toEqual(expect.objectContaining({ ok: false, error: "Not allowed, so nothing was saved." }));
  expect(await hostDialogOpen(page)).toBe(false);
  await expect(zoneHeading(frame, "Garden")).toBeVisible();
  expect((await stored(page)).revision).toBe(s.revision);
  await back();
  await expect(app(frame).getByRole("heading", { level: 1, name: "Overview", exact: true })).toBeVisible();
});

test("while the dialog is open, a second save that adds something is refused, and the dialog still lists only the first", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const first = save(frame, s, { devices: spareInGarden(s) });
  expect(await settle(first)).toBe("waiting");
  const second = await settle(save(frame, s, { devices: [...s.devices, pump("garden")] }));
  expect(second).toEqual(expect.objectContaining({ ok: false, error: "Home Assistant is already asking you about another change." }));
  const text = await hostDialogText(page);
  expect(text).toContain("switch.spare_plug");
  expect(text).not.toContain(PUMP);
  await page.keyboard.press("Escape");
  expect((await first).ok).toBe(false);
  expect((await stored(page)).revision).toBe(s.revision);
});

test("a save that goes stale while its dialog is open is refused after Allow, and stores nothing of it", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const first = save(frame, s, { devices: spareInGarden(s) });
  expect(await settle(first)).toBe("waiting");
  /* Asks nothing, so it goes through while the dialog is open and moves the setup on. */
  const zones = s.zones.map((z) => (z.id === "garden" ? { ...z, description: "Changed meanwhile" } : z));
  expect(await settle(save(frame, s, { zones }))).toEqual(expect.objectContaining({ ok: true }));
  expect(await hostDialogOpen(page)).toBe(true);
  await page.waitForTimeout(1100);
  await clickAllow(page);
  await expect.poll(() => hostDialogOpen(page)).toBe(false);
  expect(await first).toEqual(expect.objectContaining({ ok: false, error: "Setup was saved from somewhere else since this was opened. Reopen the panel to see it." }));
  const after = await stored(page);
  expect(after.revision).toBe(s.revision + 1);
  expect(after.devices.find((d) => d.id === "spare-plug")?.zones).toEqual([]);
});
