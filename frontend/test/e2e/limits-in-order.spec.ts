/* #202: each reading's limits run Min, Low, Target, High, Max. Only Min, Target and Max can sit on helpers, so a helper
   moved in HA past a stored Low or High sets it to that limit, stored at once. Made-up numbers around the faked seed. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, hostButton, hostDialogOpen, panelFrame, zoneMenu } from "./helpers";

const H = (p: string, slot: string) => `input_number.garden_${p}_temperature_${slot === "target" ? "target" : `${slot}_threshold`}`;
const setHelper = (page: Page, entity: string, value: string) => page.evaluate(`fakeHA.setState(${JSON.stringify(entity)}, ${JSON.stringify(value)})`);
const storedTemperature = (page: Page) =>
  page.evaluate<{ day: number[]; night: number[] }>(`(() => { const z = JSON.parse(fakeHA.disk).zones.find((x) => x.id === "garden"); return { day: z.bands.day.temperature, night: z.bands.night.temperature }; })()`);
const saves = (page: Page) => page.evaluate<number>("fakeHA.saves.length");
/* The seed's Garden sensors name no entities, so its bars would have no marker: one is given a temperature and a
   humidity reading before the page starts. */
async function openWithReadings(page: Page): Promise<Frame> {
  await page.route("**/design/sample-seed.js", async (route) => {
    const body = await (await route.fetch()).text();
    const add = `;(() => {
      SEED.config.zones.find((z) => z.id === "garden").sensors[0].entities = { temperature: "sensor.garden_test_temp", humidity: "sensor.garden_test_rh" };
      for (const [e, v] of [["sensor.garden_test_temp", "26.8"], ["sensor.garden_test_rh", "63"]])
        SEED.states[e] = { entity_id: e, state: v, attributes: {}, context: { user_id: null, parent_id: null }, last_updated: new Date().toISOString() };
    })();`;
    await route.fulfill({ response: await route.fetch(), body: body + add });
  });
  await page.goto(PAGE);
  return panelFrame(page);
}
const dialog = (frame: Frame) => app(frame).getByRole("dialog");
const row = (frame: Frame, period: "Day" | "Night", reading: string) =>
  app(frame).locator(".tbl-wrap table", { has: frame.locator("th", { hasText: new RegExp(`^${period}$`) }) }).locator("tr", { hasText: reading }).locator("td");

/* Every bar on show: grey (Min to Max) holds green (Low to High), and the marker sits on the colour its pill names. */
async function barsInOrder(frame: Frame, where: string): Promise<void> {
  const bars = await app(frame)
    .locator(".mrow, .tile")
    .filter({ has: frame.locator(".track:not(.unset) .dot") })
    .evaluateAll((rows) =>
      rows.map((r) => {
        const box = (s: string) => r.querySelector(s)!.getBoundingClientRect(), grey = box(".bandr"), green = box(".bandi"), dot = box(".dot");
        const state = [...r.querySelector(".dot")!.classList].find((c) => c !== "dot") ?? "";
        const pill = [...(r.querySelector(".pill")?.classList ?? [])].find((c) => c !== "pill") ?? state;
        return { grey: [grey.left, grey.right], green: [green.left, green.right], x: dot.left + dot.width / 2, state, pill };
      }),
    );
  expect(bars.length, where).toBeGreaterThan(0);
  for (const b of bars) {
    const [gl, gr] = b.grey, [il, ir] = b.green, at = `${where}: ${JSON.stringify(b)}`;
    expect(b.pill, at).toBe(b.state);
    if (ir > il) expect(il >= gl - 0.5 && ir <= gr + 0.5, at).toBe(true);
    const on = { ok: b.x >= il - 1 && b.x <= ir + 1, low: b.x >= gl - 1 && b.x <= il + 1, high: b.x >= ir - 1 && b.x <= gr + 1, critlow: b.x <= gl + 1, crithigh: b.x >= gr - 1 }[b.state];
    expect(on, at).toBe(true);
  }
}

test("a helper moved past a stored Low or High sets it to that limit and stores it, on every screen", async ({ page }) => {
  const frame = await openWithReadings(page);
  /* Day [23, 24, 25, 27, 28] and night [16, 20, 23, 25, 26] as seeded. */
  await setHelper(page, H("day", "min"), "24.5");
  await setHelper(page, H("day", "max"), "26.5");
  await setHelper(page, H("night", "min"), "21");
  await setHelper(page, H("night", "max"), "24");
  await expect.poll(() => storedTemperature(page)).toEqual({ day: [24.5, 24.5, 25, 26.5, 26.5], night: [21, 21, 23, 24, 24] });
  await barsInOrder(frame, "Overview");
  await goTo(frame, "Garden");
  await barsInOrder(frame, "Garden");
  await zoneMenu(frame, "View targets");
  await expect(row(frame, "Day", "Temperature")).toHaveText([/^Temperature/, "24.5", "24.5", "25", "26.5", "26.5"]);
  await expect(row(frame, "Night", "Temperature")).toHaveText([/^Temperature/, "21", "21", "23", "24", "24"]);
  /* Put back, the helpers no longer hold the Low and High there: what shows now is what was stored. */
  await setHelper(page, H("day", "min"), "23");
  await setHelper(page, H("day", "max"), "28");
  await expect(row(frame, "Day", "Temperature")).toHaveText([/^Temperature/, "23", "24.5", "25", "26.5", "28"]);
  await dialog(frame).getByRole("button", { name: "Close" }).click();
  /* HA restarting reads the setup back from disk. */
  await page.evaluate("fakeHA.restart()");
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: "Set up Garden" }).click();
  await app(frame).getByRole("menuitem", { name: "Targets, day and night" }).click();
  const card = app(frame).locator("#td-targets");
  await card.getByRole("group", { name: "Period" }).getByRole("button", { name: "Day", exact: true }).click();
  await expect(card.getByLabel("Temperature Low", { exact: true })).toHaveValue("24.5");
  await expect(card.getByLabel("Temperature High", { exact: true })).toHaveValue("26.5");
  await card.getByRole("group", { name: "Period" }).getByRole("button", { name: "Night", exact: true }).click();
  await expect(card.getByLabel("Temperature Low", { exact: true })).toHaveValue("21");
  await expect(card.getByLabel("Temperature High", { exact: true })).toHaveValue("24");
});

test("a Target moved past the Low or High under it sets them to the Target", async ({ page }) => {
  const frame = await openWithReadings(page);
  await setHelper(page, H("day", "target"), "23.5");
  await expect.poll(() => storedTemperature(page)).toEqual(expect.objectContaining({ day: [23, 23.5, 23.5, 27, 28] }));
  await setHelper(page, H("day", "target"), "27.5");
  await expect.poll(() => storedTemperature(page)).toEqual(expect.objectContaining({ day: [23, 23.5, 27.5, 27.5, 28] }));
  await barsInOrder(frame, "Overview");
});

test("opening the panel saves nothing when every limit is in order", async ({ page }) => {
  const frame = await openWithReadings(page);
  await barsInOrder(frame, "Overview");
  await goTo(frame, "Garden");
  await page.waitForTimeout(500);
  expect(await saves(page)).toBe(0);
});

test("helpers out of order themselves store nothing, and the bar draws all critical with its pill", async ({ page }) => {
  const frame = await openWithReadings(page);
  await setHelper(page, H("day", "min"), "29");
  await setHelper(page, H("night", "min"), "27");
  const temperature = app(frame).locator(".zone-card", { hasText: "Garden" }).first().locator(".mrow", { hasText: "Temperature" });
  await expect(temperature.locator(".pill")).toHaveText("Critical");
  const widths = await temperature.locator(".track").evaluate((t) => [".bandr", ".bandi"].map((s) => t.querySelector(s)!.getBoundingClientRect().width));
  expect(widths).toEqual([0, 0]);
  await barsInOrder(frame, "Overview");
  expect(await saves(page)).toBe(0);
});

/* A Targets apply saves first and then writes its helpers, which report one by one. A helper that reports early must not
   set the Low against a helper still on its old value: with Min's report held back, Target lands first, and the Low
   applied under the new Min has to survive. */
test("a Targets apply keeps its Low when its helpers report out of order", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: "Set up Garden" }).click();
  await app(frame).getByRole("menuitem", { name: "Targets, day and night" }).click();
  const card = app(frame).locator("#td-targets"), box = (label: string) => card.getByLabel(label, { exact: true });
  const type = async (label: string, value: string) => {
    await box(label).fill(value);
    await box(label).press("Enter");
  };
  await card.getByRole("group", { name: "Period" }).getByRole("button", { name: "Day", exact: true }).click();
  await type("Temperature Min", "21");
  await type("Temperature Low", "22");
  await type("Temperature Target", "24.5");
  await page.evaluate(`fakeHA.knobs.ignore.add(${JSON.stringify(H("day", "min"))})`);
  await app(frame).getByRole("region", { name: "Unsaved changes" }).getByRole("button", { name: "Review and apply" }).click();
  await dialog(frame).getByRole("button", { name: /^Apply \d+ changes$/ }).click();
  await expect.poll(() => page.evaluate<string>(`fakeHA.states[${JSON.stringify(H("day", "target"))}].state`)).toBe("24.5");
  await page.waitForTimeout(500);
  await setHelper(page, H("day", "min"), "21");
  await expect(dialog(frame)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect((await storedTemperature(page)).day).toEqual([21, 22, 24.5, 27, 28]);
});

/* The editor judges a newly linked helper at what HA's list said when Targets opened; the save is judged at what the
   helper holds by then. One that moved below the High in between gets the save refused, and the panel says why. */
test("a save past the editor with limits out of order is refused, and the refusal is shown", async ({ page }) => {
  const spare = "input_number.nursery_day_temperature_max_threshold";
  await page.goto(PAGE);
  await page.evaluate(`(() => { fakeHA.states[${JSON.stringify(spare)}].state = "29"; CATALOG.entities.find((e) => e.entity_id === ${JSON.stringify(spare)}).state = "29"; })()`);
  const frame = await panelFrame(page);
  await goTo(frame, "Setup");
  await app(frame).getByRole("button", { name: "Set up Garden" }).click();
  await app(frame).getByRole("menuitem", { name: "Targets, day and night" }).click();
  const card = app(frame).locator("#td-targets");
  await card.getByRole("group", { name: "Period" }).getByRole("button", { name: "Day", exact: true }).click();
  await card.locator("#tl-bands-day-temperature-max-q").fill("nursery day temperature max");
  await card.locator("#tl-bands-day-temperature-max").getByRole("option", { name: /nursery_day_temperature_max_threshold\s*29/ }).click();
  await expect(card.getByLabel("Temperature Max", { exact: true })).toHaveValue("29");
  await page.evaluate(`fakeHA.states[${JSON.stringify(spare)}].state = "26"`);
  await app(frame).getByRole("region", { name: "Unsaved changes" }).getByRole("button", { name: "Review and apply" }).click();
  await dialog(frame).getByRole("button", { name: /^Apply \d+ changes?$/ }).click();
  await expect.poll(() => hostDialogOpen(page)).toBe(true);
  /* Allow is off for a second after the dialog appears, so a stray tap can't land on it. */
  await page.waitForTimeout(1100);
  const allow = await hostButton(page, "allow");
  await page.mouse.click(allow!.x, allow!.y);
  await expect(dialog(frame)).toContainText("Zone: Garden's Day Temperature High has to be between Target and Max. They run Min, Low, Target, High, Max.");
  expect((await storedTemperature(page)).day).toEqual([23, 24, 25, 27, 28]);
});
