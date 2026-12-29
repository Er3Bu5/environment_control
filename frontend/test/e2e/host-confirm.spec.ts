/* The host's own dialog before a save: what it asks about, and that nothing gets past it while it's open. Saves go
   through the panel's own way out to the host, as a raw request whatever its screens would send. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, hostButton, hostDialogOpen, hostDialogText, panelFrame } from "./helpers";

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
