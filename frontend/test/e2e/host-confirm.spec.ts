/* The host's own dialog before a save: what it asks about, and that nothing gets past it while it's open. Saves go
   through the panel's own way out to the host, as a raw request whatever its screens would send. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, hostDialogText, panelFrame } from "./helpers";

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
