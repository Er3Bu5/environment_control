/* A sensor's offset link decides which number a calibration writes, so the host asks about a new one in its own dialog,
   by the number's own name and the device HA has it on, and the backend holds it to the device the sensor's readings are
   on. Saves go through the panel's own way out to the host, as a raw request whatever its screens would send. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, hostButton, hostDialogOpen, hostDialogText, panelFrame } from "./helpers";

type Answer = { ok: boolean; error?: string };
type Sensor = Record<string, unknown>;
type Stored = { revision: number; zones: Record<string, unknown>[]; devices: Record<string, unknown>[]; room?: Record<string, unknown> };
const stored = (page: Page) => page.evaluate<Stored>("JSON.parse(JSON.stringify(fakeHA.config))");
const calls = (page: Page) => page.evaluate<unknown[]>("fakeHA.calls");
const ask = (frame: Frame, type: string, body: Record<string, unknown>) =>
  frame.evaluate(([t, b]) => (document.querySelector("ec-app") as unknown as { ask(t: string, b: unknown): Promise<Answer> }).ask(t, b), [type, body] as const);
/* A save of what's stored with a zone Tent added, holding these sensors. */
const withTent = (frame: Frame, s: Stored, sensors: Sensor[]) =>
  ask(frame, "save", { base: s.revision, config: { zones: [...s.zones.filter((z) => z.id !== "tent"), { id: "tent", name: "Tent", sensors }], devices: s.devices, room: s.room } });
/* The answer, or "waiting" while the host is still asking. */
const settle = (p: Promise<Answer>, ms = 1500) => Promise.race([p, new Promise<"waiting">((r) => setTimeout(() => r("waiting"), ms))]);
async function allow(page: Page): Promise<void> {
  await expect.poll(() => hostDialogOpen(page)).toBe(true);
  await page.waitForTimeout(1100);
  const b = await hostButton(page, "allow");
  await page.mouse.click(b!.x, b!.y);
  await expect.poll(() => hostDialogOpen(page)).toBe(false);
}
const OFFSET = "number.environment_board_leaf_offset";
/* The catalog's environment board: its readings and its offset number are on one device, d-board. */
const board = (link: Partial<Sensor> = { leafEntity: OFFSET }): Sensor => ({ id: "d-board", name: "Environment board", kind: "env", entities: { temperature: "sensor.environment_board_air_temp", humidity: "sensor.environment_board_humidity" }, ...link });

test("a new offset link waits for the host's own dialog, naming the number, what it can be set to and the device HA has it on; Escape stores nothing and it can't be written", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const p = withTent(frame, s, [board()]);
  expect(await settle(p)).toBe("waiting");
  const text = await hostDialogText(page);
  for (const line of [OFFSET, "Leaf offset. esphome.", "A leaf temperature offset. Its value can be set between -5 and 2 °C.", "On the Environment board device in Home Assistant.", "Allow 1 leaf offset", "For the Tent zone.", "once allowed, the panel can control it from now on."]) expect(text).toContain(line);
  /* Its device is the one the sensor's readings are on, so nothing stands out. */
  expect(await hostDialogText(page, "STRONG")).toBe("");
  await page.keyboard.press("Escape");
  expect(await p).toEqual(expect.objectContaining({ ok: false, error: "Not allowed, so nothing was saved." }));
  expect(await stored(page)).toEqual(s);
  expect((await ask(frame, "calibrate", { sensor: "d-board", value: -1 })).ok).toBe(false);
  expect(await calls(page)).toEqual([]);
});

test("once allowed, an offset link is stored and written to, and is asked about again only once it was out of use", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  let s = await stored(page);
  const linking = withTent(frame, s, [board()]);
  await allow(page);
  expect(await linking).toEqual(expect.objectContaining({ ok: true }));
  expect((await ask(frame, "calibrate", { sensor: "d-board", value: -1 })).ok).toBe(true);
  /* Saved again as it is, or kept in Environment Control instead, it asks nothing. */
  s = await stored(page);
  expect(await settle(withTent(frame, s, [board()]))).toEqual(expect.objectContaining({ ok: true }));
  s = await stored(page);
  expect(await settle(withTent(frame, s, [board({ leafEntity: OFFSET, leafUnused: true, leaf: -1 })]))).toEqual(expect.objectContaining({ ok: true }));
  expect(await hostDialogOpen(page)).toBe(false);
  /* Back on the board, it's one a calibration can write again, so it's asked about again. */
  s = await stored(page);
  const back = withTent(frame, s, [board()]);
  expect(await settle(back)).toBe("waiting");
  expect(await hostDialogText(page)).toContain(OFFSET);
  await page.keyboard.press("Escape");
  expect((await back).ok).toBe(false);
});

test("a number on a device the setup names as a sensor is shown with that device standing out, and the backend refuses it after Allow; nothing is written", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const SETPOINT = "number.boiler_flow_setpoint";
  await page.evaluate(`(() => {
    const e = ${JSON.stringify(SETPOINT)};
    fakeHA.states[e] = { entity_id: e, state: "40", attributes: { friendly_name: "Boiler flow setpoint", min: 20, max: 80, step: 1, unit_of_measurement: "°C" }, context: { user_id: null, parent_id: null }, last_updated: new Date().toISOString() };
    fakeHA.registry.entities[e] = { entity_id: e, platform: "heating", area_id: null, device_id: "boiler" };
    fakeHA.registry.devices.boiler = { id: "boiler", name: "Boiler", area_id: null };
    fakeHA.publish();
  })()`);
  const s = await stored(page);
  for (const [sensor, why] of [
    [{ id: "boiler", name: "Boiler", kind: "env", leafEntity: SETPOINT }, `${SETPOINT} can't hold the offset of a sensor with no readings. Map its readings in Device identification first`],
    [{ ...board({ leafEntity: SETPOINT }), id: "boiler" }, `${SETPOINT} isn't on the same device as that sensor's readings`],
  ] as const) {
    const p = withTent(frame, s, [sensor]);
    expect(await settle(p)).toBe("waiting");
    const text = await hostDialogText(page);
    expect(text).toContain("A leaf temperature offset. Its value can be set between 20 and 80 °C.");
    expect(await hostDialogText(page, "STRONG")).toBe("On the Boiler device in Home Assistant.");
    await allow(page);
    expect(await p).toEqual(expect.objectContaining({ ok: false, error: why }));
  }
  expect(await stored(page)).toEqual(s);
  expect((await ask(frame, "calibrate", { sensor: "boiler", value: 80 })).ok).toBe(false);
  expect(await calls(page)).toEqual([]);
});

test("an offset link to something that isn't a number is refused before any dialog", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const r = await settle(withTent(frame, s, [board({ leafEntity: "switch.reservoir_pump" })]));
  expect(r).toEqual(expect.objectContaining({ ok: false, error: "That isn't a leaf temperature offset this panel can set." }));
  expect(await hostDialogOpen(page)).toBe(false);
  expect(await stored(page)).toEqual(s);
});

test("one sensor listed twice in a zone is refused, naming it and what to do", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  const s = await stored(page);
  const kept = board({ leafUnused: true, leaf: -1 });
  const r = await settle(withTent(frame, s, [kept, kept]));
  expect(r).toEqual(expect.objectContaining({ ok: false, error: "Environment board is in Zone: Tent twice. Take it out of Tent in Device identification, then add it back." }));
  expect(await stored(page)).toEqual(s);
});
