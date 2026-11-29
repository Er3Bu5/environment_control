/* A zone's View activity dialog, read against a stand-in for the backend's Activity command: the shared fake Home
   Assistant only answers the design mock's request by day, so this plays the real one, a page of a local day by its
   start and end in seconds, newest first, cut at a row limit with the rest read up to next_end. The clock is UTC so each
   entry's time on the page is its place in the day. */
import { mkdirSync, readFileSync } from "node:fs";
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, moreButton, panelFrame, zoneMenu } from "./helpers";

test.use({ timezoneId: "UTC" });

const H = 3600, M = 60, DAY = 86400;
type Spec = { days: Record<number, Record<string, unknown>[]>; earliestDays?: number; limit?: Record<number, number> };

/* Each entry's `at` is seconds after its day's midnight, and a run's `firstAt` its first; `days` is keyed by how many days
   before today. A page holds every row of its last second, as the backend's does, so next_end never splits a second. */
async function fakeActivity(page: Page, spec: Spec): Promise<void> {
  await page.evaluate(`(() => {
    window.activitySent = [];
    window.actSpec = ${JSON.stringify(spec)};
    const send = fakeHA.command.bind(fakeHA);
    fakeHA.command = async (msg) => {
      if (!msg || msg.type !== "environment_control/activity") return send(msg);
      window.activitySent.push(msg);
      const s = window.actSpec;
      if (s.delayMs) await new Promise((r) => setTimeout(r, s.delayMs));
      if (s.hold) return new Promise(() => {});
      if (s.fail) { const e = new Error(s.fail.message); e.code = s.fail.code; throw e; }
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const t0 = today.getTime() / 1000, back = Math.round((t0 - msg.start) / 86400), earliest = t0 - (s.earliestDays ?? 2) * 86400 + 6 * 3600;
      const all = (s.days[back] || []).map(({ at, firstAt, ...e }) => ({ ...e, when: msg.start + at, ...(e.kind === "run" ? { first: msg.start + (firstAt ?? at), last: msg.start + at } : {}) }))
        .sort((a, b) => b.when - a.when).filter((e) => e.when < msg.end);
      let n = Math.min(all.length, (s.limit || {})[back] ?? Infinity);
      while (n > 0 && n < all.length && all[n].when === all[n - 1].when) n++;
      const entries = all.slice(0, n), more = all.length > n;
      return { zone: msg.zone, start: msg.start, end: msg.end, earliest, more, next_end: more ? entries[entries.length - 1].when : null, entries };
    };
  })()`);
}
const sent = (page: Page) => page.evaluate<{ zone: string; start: number; end: number }[]>("window.activitySent");
const setSpec = (page: Page, patch: Record<string, unknown>) => page.evaluate((p) => Object.assign((window as unknown as { actSpec: object }).actSpec, p), patch);

const at = (h: number, m = 0, s = 0) => h * H + m * M + s;
const timer = { kind: "time_pattern" }, setTime = { kind: "time" }, humidity = { kind: "numeric_state", name: "Garden Environment Average Humidity" };
const device = (entity: string, name: string, state: string, when: number, cause: Record<string, unknown>) => ({ kind: "device", at: when, entity, name, state, cause });
const lightsOn = { type: "automation", name: "Garden Lights On", entity: "automation.garden_lights_on", trigger: setTime };
const TODAY = [
  { kind: "run", at: at(13, 28), entity: "automation.failsafe_garden_lights_recovery", name: "Failsafe Garden Lights Recovery", trigger: timer, count: 405, firstAt: 0 },
  device("switch.air_conditioner_exhaust_fan", "AC Exhaust", "unavailable", at(12), { type: "none" }),
  device("humidifier.garden_dehumidifier", "Garden Dehumidifier", "on", at(11), { type: "automation", name: "Day Humidity Upper Limit", trigger: humidity }),
  { kind: "sensor", at: at(10, 30), sensor: "s1", name: "Environment under", reading: "all", state: "back", since: 0 },
  { kind: "sensor", at: at(10), sensor: "s1", name: "Environment under", reading: "humidity", state: "stopped" },
  { kind: "automation", at: at(9, 20), entity: "automation.critical_garden_humidity_low_day", name: "Critical Garden Humidity Low Day", state: "off", cause: { type: "person", name: "Sam" } },
  { kind: "run", at: at(9, 14), entity: "automation.critical_garden_humidity_low_day", name: "Critical Garden Humidity Low Day", trigger: humidity, count: 790, firstAt: at(7, 2) },
  ...["light.garden_light_controller_overhead", "switch.garden_lights_1", "switch.garden_lights_2", "light.garden_light_controller_under_canopy"].map((e) => device(e, e, "on", at(7), lightsOn)),
];
const YESTERDAY = [
  device("switch.heater_mains", "Heater Mains", "off", at(20), { type: "none" }),
  { kind: "sensor", at: at(3, 1), sensor: "s1", name: "Environment under", reading: "all", state: "stopped", cause: { type: "startup" } },
  device("switch.garden_lights_red", "Red", "on", at(6), { type: "person", name: "Sam" }),
];
const EARLIEST = [{ kind: "run", at: at(8), entity: "automation.garden_lights_on", name: "Garden Lights On", trigger: setTime, count: 1 }];
/* The local midnight the panel asks from, in the test's UTC clock. */
function todayStart(): number {
  const n = new Date();
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) / 1000;
}
const SPEC: Spec = { days: { 0: TODAY, 1: YESTERDAY, 2: EARLIEST } };

const dialog = (frame: Frame) => app(frame).getByRole("dialog");
const rows = (frame: Frame) =>
  dialog(frame).evaluate((d) =>
    [...d.querySelectorAll("#act-body .act-row")].map((r) => ({
      day: r.closest(".act-day")?.querySelector("h3")?.textContent ?? "",
      kind: (r as HTMLElement).dataset.kind,
      time: r.querySelector(".act-time")?.textContent,
      text: r.querySelector(".act-text")?.textContent,
      by: r.querySelector(".act-by")?.textContent ?? "",
      un: r.classList.contains("unavail"),
    })),
  );
const headings = (frame: Frame) => dialog(frame).locator(".act-day h3").allTextContents();

async function open(page: Page, spec: Spec): Promise<Frame> {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await fakeActivity(page, spec);
  await goTo(frame, "Garden");
  await zoneMenu(frame, "View activity");
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  return frame;
}

test("View activity opens the zone's day, newest first, each entry naming its cause, and Close hands focus back", async ({ page }) => {
  const frame = await open(page, SPEC);
  await expect(dialog(frame).getByRole("heading", { name: "Activity: Garden", exact: true })).toBeVisible();
  await expect(dialog(frame).getByRole("group", { name: "Activity type" }).getByRole("button")).toHaveText(["All", "Devices", "Lights", "Automations", "Climate", "Sensors"]);
  await expect(dialog(frame).locator(".dlgfoot").getByRole("button")).toHaveText(["Close"]);
  const t0 = todayStart();
  expect(await sent(page)).toEqual([{ type: "environment_control/activity", zone: "garden", start: t0, end: t0 + DAY }]);
  expect(await headings(frame)).toEqual(["Today"]);
  const r = await rows(frame);
  expect(r.map((x) => [x.time, x.text, x.by])).toEqual([
    ["13:28", "Failsafe Garden Lights Recovery ran 405 times, 00:00 to 13:28", "On a timer"],
    ["12:00", "Air conditioner exhaust fan went unavailable", "No cause recorded"],
    ["11:00", "Dehumidifier turned on", "By Day Humidity Upper Limit, when Garden Environment Average Humidity crossed a limit"],
    ["10:30", "Environment under came back", ""],
    ["10:00", "Environment under humidity stopped reporting", ""],
    ["09:20", "Critical Garden Humidity Low Day switched off", "By Sam"],
    ["09:14", "Critical Garden Humidity Low Day fired 790 times, 07:02 to 09:14", "When Garden Environment Average Humidity crossed a limit"],
    ["07:00", "Lights on: 4 devices", "By Garden Lights On, at a set time"],
  ]);
  /* A device going unavailable is its own style: a dashed rule and the faded colour, on that row only. */
  expect(r.filter((x) => x.un).map((x) => x.text)).toEqual(["Air conditioner exhaust fan went unavailable"]);
  const gone = dialog(frame).locator(".act-row.unavail");
  expect(await gone.evaluate((el) => getComputedStyle(el).borderLeftStyle)).toBe("dashed");
  /* Lights switched on in one second by one cause are one row that opens to list each, and keeps focus. */
  const group = dialog(frame).locator("[data-agroup]");
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(group).toBeFocused();
  await expect(dialog(frame).locator(".act-part")).toHaveText(["Overhead light controller turned on", "Overhead lights 1 turned on", "Overhead lights 2 turned on", "Under canopy light controller turned on"]);
  await group.click();
  await expect(dialog(frame).locator(".act-part")).toHaveCount(0);
  await dialog(frame).getByRole("button", { name: "Close" }).click();
  await expect(dialog(frame)).toHaveCount(0);
  await expect(moreButton(frame)).toBeFocused();
});

test("Earlier reads the rest of a day cut off at the row limit under the same heading, then the day before, back to the earliest", async ({ page }) => {
  const frame = await open(page, { ...SPEC, limit: { 0: 3 } });
  const t0 = todayStart();
  expect((await rows(frame)).map((x) => x.time)).toEqual(["13:28", "12:00", "11:00"]);
  await setSpec(page, { delayMs: 400 });
  const earlier = dialog(frame).getByRole("button", { name: "Earlier", exact: true });
  await earlier.click();
  await expect(dialog(frame).getByRole("status")).toHaveText("Reading more of today from Home Assistant...");
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  expect(await headings(frame)).toEqual(["Today"]);
  expect((await rows(frame)).map((x) => x.time)).toEqual(["13:28", "12:00", "11:00", "10:30", "10:00", "09:20"]);
  /* Focus goes to the first row the page added, so the list doesn't jump back up to the day's heading. */
  await expect(dialog(frame).locator("[data-fresh]")).toBeFocused();
  await expect(dialog(frame).locator("[data-fresh] .act-time")).toHaveText("10:30");
  await earlier.click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  await earlier.click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  expect(await headings(frame)).toEqual(["Today", "Yesterday"]);
  await expect(dialog(frame).locator('.act-day h3').last()).toBeFocused();
  await earlier.click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  const h = await headings(frame);
  expect(h.slice(0, 2)).toEqual(["Today", "Yesterday"]);
  expect(h[2]).toMatch(/^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+$/);
  await expect(earlier).toHaveCount(0);
  await expect(dialog(frame).locator("#act-end")).toHaveText(new RegExp(`^History goes no further back\\. Home Assistant keeps it from ${h[2]} at 06:00\\.$`));
  const asked = await sent(page);
  expect(asked.map((m) => [m.start - t0, m.end - t0])).toEqual([
    [0, DAY],
    [0, at(11)],
    [0, at(9, 20)],
    [-DAY, 0],
    [-2 * DAY, -DAY],
  ]);
  const r = await rows(frame);
  expect(r.filter((x) => x.day === "Yesterday").map((x) => [x.text, x.by])).toEqual([
    ["Heater turned off", "No cause recorded"],
    ["Red lights turned on", "By Sam"],
    ["Environment under stopped reporting", "After a restart"],
  ]);
  expect(r.filter((x) => x.day === h[2]).map((x) => x.text)).toEqual(["Garden Lights On ran at 08:00"]);
});

test("each filter chip shows only its kind across every day read, keeps focus, and says when a day has none", async ({ page }) => {
  const frame = await open(page, SPEC);
  const earlier = dialog(frame).getByRole("button", { name: "Earlier", exact: true });
  for (let i = 0; i < 2; i++) {
    await earlier.click();
    await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  }
  expect(await headings(frame)).toHaveLength(3);
  for (const [kind, label] of [["device", "Devices"], ["lights", "Lights"], ["automation", "Automations"], ["sensor", "Sensors"]]) {
    const chip = dialog(frame).getByRole("button", { name: label, exact: true });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(chip).toBeFocused();
    const r = await rows(frame);
    expect(r.length, label).toBeGreaterThan(0);
    expect(r.every((x) => x.kind === kind), label).toBe(true);
    expect(await headings(frame), label).toHaveLength(3);
  }
  await dialog(frame).getByRole("button", { name: "Lights", exact: true }).click();
  await expect(dialog(frame).locator(".act-day").last().locator("p")).toHaveText("Nothing of this kind on this day.");
  /* None of these days has a climate row, so Climate is empty on every one, and says so. */
  const climate = dialog(frame).getByRole("button", { name: "Climate", exact: true });
  await climate.click();
  await expect(climate).toBeFocused();
  await expect(dialog(frame).locator(".act-row")).toHaveCount(0);
  await expect(dialog(frame).locator(".act-day p")).toHaveText(Array(3).fill("Nothing of this kind on this day."));
  await dialog(frame).getByRole("button", { name: "All", exact: true }).click();
  expect((await rows(frame)).length).toBe(12);
});

test("a day with nothing in it says so, under its heading", async ({ page }) => {
  const frame = await open(page, { days: {} });
  expect(await headings(frame)).toEqual(["Today"]);
  await expect(dialog(frame).locator(".act-day p")).toHaveText("Nothing recorded on this day.");
  await expect(dialog(frame).getByRole("button", { name: "Earlier", exact: true })).toBeVisible();
});

test("the recorder being busy, slow or unable to answer says so, with Try again, which then reads the day", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await fakeActivity(page, SPEC);
  await setSpec(page, { fail: { code: "busy", message: "The logbook is busy" } });
  await goTo(frame, "Garden");
  await zoneMenu(frame, "View activity");
  const notice = dialog(frame).getByRole("alert");
  await expect(notice).toContainText("Home Assistant was busy and couldn't read today.");
  expect(await headings(frame)).toEqual([]);
  await setSpec(page, { fail: { code: "unknown_error", message: "Something went wrong" } });
  const retry = dialog(frame).getByRole("button", { name: "Try again" });
  await retry.click();
  await expect(notice).toContainText("Today couldn't be read from Home Assistant.");
  await expect(retry).toBeFocused();
  await setSpec(page, { fail: null });
  await retry.click();
  await expect(dialog(frame).locator(".act-row")).toHaveCount(8);
  await expect(dialog(frame).locator(".act-day h3")).toBeFocused();
  /* No answer at all in time is a retry too, under the days already read. */
  await app(frame).evaluate((el) => ((el as unknown as { activityTimeoutMs: number }).activityTimeoutMs = 300));
  await setSpec(page, { hold: true });
  await dialog(frame).getByRole("button", { name: "Earlier", exact: true }).click();
  await expect(notice).toContainText("Home Assistant took too long to read yesterday.");
  expect(await headings(frame)).toEqual(["Today"]);
  await setSpec(page, { hold: false });
  await retry.click();
  await expect.poll(() => headings(frame)).toEqual(["Today", "Yesterday"]);
});

/* #226: a refusal that asking again can never turn into a page says so in plain words, and offers nothing to retry. */
test("a day older than Home Assistant keeps says it's as far back as Activity goes, with no Try again, and takes focus", async ({ page }) => {
  const frame = await open(page, SPEC);
  await setSpec(page, { fail: { code: "invalid_format", message: "Activity doesn't reach back that far." } });
  await dialog(frame).getByRole("button", { name: "Earlier", exact: true }).click();
  const notice = dialog(frame).getByRole("alert");
  await expect(notice).toHaveText("This is as far back as Activity goes on this Home Assistant: it keeps no history from yesterday.");
  await expect(notice).toBeFocused();
  await expect(dialog(frame).getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(dialog(frame).getByRole("button", { name: "Earlier", exact: true })).toHaveCount(0);
  expect(await headings(frame)).toEqual(["Today"]);
});

for (const [code, words] of [
  ["not_found", "This zone is no longer in the setup, so it has no Activity to read."],
  ["unauthorized", "Only an administrator can read Activity."],
  ["no_logbook", "Home Assistant's logbook isn't running, so there's no Activity to read."],
]) {
  test(`${code} says why in plain words, with no Try again`, async ({ page }) => {
    const frame = await open(page, { ...SPEC, fail: { code, message: "Refused" } } as Spec);
    await expect(dialog(frame).getByRole("alert")).toHaveText(words);
    await expect(dialog(frame).getByRole("button", { name: "Try again" })).toHaveCount(0);
    expect(await headings(frame)).toEqual([]);
  });
}

test("a device's, a person's and an automation's name from Home Assistant is drawn as text, never as markup", async ({ page }) => {
  const evil = '<img src=x onerror="window.pwned=1"><b>Bold</b>';
  const frame = await open(page, {
    days: {
      0: [
        device("switch.not_in_setup", evil, "on", at(9), { type: "person", name: "<i>Eve</i>" }),
        device("switch.also_not_in_setup", "Plug", "off", at(8), { type: "automation", name: "<script>window.pwned=2</script>", trigger: { kind: "state", name: "<u>x</u>" } }),
        { kind: "run", at: at(7), entity: "automation.not_linked", name: "<em>Run</em>", trigger: setTime, count: 1 },
      ],
    },
  });
  expect((await rows(frame)).map((x) => [x.text, x.by])).toEqual([
    [`${evil} turned on`, "By <i>Eve</i>"],
    ["Plug turned off", "By <script>window.pwned=2</script>, when <u>x</u> changed"],
    ["<em>Run</em> ran at 07:00", "At a set time"],
  ]);
  expect(await dialog(frame).evaluate((d) => d.querySelectorAll("#act-body img, #act-body b, #act-body i, #act-body script, #act-body u, #act-body em").length)).toBe(0);
  expect(await frame.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
});

/* Each opening's reads are numbered on from the last one's, so an answer for a read an earlier opening started can't
   pass for the current one, even when both asked for the same day of the same zone. */
test("closing and opening again while a read is pending, or changing zone or filter, draws the day once", async ({ page }) => {
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await fakeActivity(page, SPEC);
  await setSpec(page, { delayMs: 400 });
  await goTo(frame, "Garden");
  const settle = async () => {
    await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
    await page.waitForTimeout(800);
  };
  const reopen = async (zone: string) => {
    await zoneMenu(frame, "View activity");
    await expect(dialog(frame).getByRole("status")).toHaveText("Reading today from Home Assistant...");
    await page.keyboard.press("Escape");
    await expect(dialog(frame)).toHaveCount(0);
    if (zone !== "Garden") await goTo(frame, zone);
    await zoneMenu(frame, "View activity");
    await settle();
  };
  await reopen("Garden");
  expect(await headings(frame)).toEqual(["Today"]);
  expect(await rows(frame)).toHaveLength(8);
  await page.keyboard.press("Escape");
  await reopen("Veg");
  await expect(dialog(frame).getByRole("heading", { name: "Activity: Veg", exact: true })).toBeVisible();
  expect(await headings(frame)).toEqual(["Today"]);
  expect(await rows(frame)).toHaveLength(8);
  /* A filter chip only redraws what has been read, so the answer that was pending lands once, under that chip. */
  await page.keyboard.press("Escape");
  await zoneMenu(frame, "View activity");
  await dialog(frame).getByRole("button", { name: "Devices", exact: true }).click();
  await settle();
  expect(await headings(frame)).toEqual(["Today"]);
  expect((await rows(frame)).map((x) => x.kind)).toEqual(["device", "device"]);
  await dialog(frame).getByRole("button", { name: "All", exact: true }).click();
  expect(await rows(frame)).toHaveLength(8);
});

test("reading the rest of a second cut-off day moves focus to that day's first added row, not an earlier day's", async ({ page }) => {
  const frame = await open(page, { ...SPEC, limit: { 0: 3, 1: 1 } });
  const earlier = dialog(frame).getByRole("button", { name: "Earlier", exact: true });
  for (let i = 0; i < 3; i++) {
    await earlier.click();
    await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  }
  expect(await headings(frame)).toEqual(["Today", "Yesterday"]);
  await earlier.click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  const focused = () => app(frame).evaluate((el) => {
    const f = el.shadowRoot?.activeElement;
    return { day: f?.closest(".act-day")?.querySelector("h3")?.textContent ?? "", time: f?.querySelector(".act-time")?.textContent ?? "", inList: !!f?.closest("#act-body") };
  });
  expect(await focused()).toEqual({ day: "Yesterday", time: "06:00", inList: true });
});

test("when the filter hides the first row a page added, focus goes to the first one it shows and stays in the list", async ({ page }) => {
  const frame = await open(page, { ...SPEC, limit: { 0: 3 } });
  await dialog(frame).getByRole("button", { name: "Automations", exact: true }).click();
  await dialog(frame).getByRole("button", { name: "Earlier", exact: true }).click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  const f = await app(frame).evaluate((el) => {
    const a = el.shadowRoot?.activeElement;
    return { time: a?.querySelector(".act-time")?.textContent ?? "", inList: !!a?.closest("#act-body") };
  });
  expect(f).toEqual({ time: "09:20", inList: true });
});

test("a sensor row names its reading as the rest of the panel does", async ({ page }) => {
  const sensor = (when: number, name: string, reading: string, state: string) => ({ kind: "sensor", at: when, sensor: "s1", name, reading, state });
  const frame = await open(page, {
    days: {
      0: [
        sensor(at(9), "Environment under", "vpd", "stopped"),
        sensor(at(8), "Soil 1", "ec", "back"),
        sensor(at(7), "Soil 1", "moisture", "stopped"),
        sensor(at(6), "Environment under", "humidity", "back"),
        sensor(at(5), "Environment under", "some_reading", "stopped"),
      ],
    },
  });
  expect((await rows(frame)).map((x) => x.text)).toEqual([
    "Environment under VPD stopped reporting",
    "Soil 1 pwEC came back",
    "Soil 1 moisture (VWC) stopped reporting",
    "Environment under humidity came back",
    "Environment under some reading stopped reporting",
  ]);
});

test("the Climate chip shows when the zone's reading crossed a limit, worded as the mock words it, among the other rows", async ({ page }) => {
  const climate = (when: number, metric: string, level: string, value: number) => ({ kind: "climate", at: when, metric, level, value, limit: "high", limit_value: 70, period: "day" });
  const frame = await open(page, {
    days: {
      0: [
        climate(at(11, 22), "humidity", "ok", 66.8),
        device("humidifier.garden_dehumidifier", "Garden Dehumidifier", "on", at(11), { type: "automation", name: "Day Humidity Upper Limit", trigger: humidity }),
        climate(at(10, 58), "humidity", "high", 67.4),
        climate(at(9, 40), "temperature", "crithigh", 31.2),
        climate(at(9, 30), "temperature", "dead", 31.2),
        climate(at(8, 5), "vpd", "low", 0.91),
        climate(at(7, 50), "temperature", "critlow", 15),
      ],
    },
  });
  const all = await rows(frame);
  expect(all.map((x) => [x.time, x.kind, x.text, x.by])).toEqual([
    ["11:22", "climate", "Humidity back in ideal zone at 66.8%", ""],
    ["11:00", "device", "Dehumidifier turned on", "By Day Humidity Upper Limit, when Garden Environment Average Humidity crossed a limit"],
    ["10:58", "climate", "Humidity above ideal zone at 67.4%", ""],
    ["09:40", "climate", "Temperature critical high at 31.2 °C", ""],
    ["08:05", "climate", "VPD below ideal zone at 0.91 kPa", ""],
    ["07:50", "climate", "Temperature critical low at 15.0 °C", ""],
  ]);
  const chip = dialog(frame).getByRole("button", { name: "Climate", exact: true });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  expect((await rows(frame)).map((x) => x.text)).toEqual(all.filter((x) => x.kind === "climate").map((x) => x.text));
  /* In its kind's colour and icon, as the mock draws a climate row. */
  const looks = await dialog(frame).evaluate((d) =>
    [...d.querySelectorAll("#act-body .act-row")].map((r) => {
      const ic = r.querySelector(".ic") as HTMLElement;
      return [ic.querySelector("path")?.getAttribute("d") ?? "", ic.style.getPropertyValue("--c"), r.classList.contains("unavail")];
    }),
  );
  expect(looks.map(([d, c, un]) => [ICON_BY_PATH[d as string], c, un])).toEqual(Array(5).fill(["gauge", "var(--vpd)", false]));
  await dialog(frame).getByRole("button", { name: "Sensors", exact: true }).click();
  await expect(dialog(frame).locator(".act-day p")).toHaveText("Nothing of this kind on this day.");
});

/* For a look by eye: ACT_SHOTS=<folder> saves the dialog with the Climate chip on, in the dark theme. */
test("the Climate chip in the dark theme, saved for a look", async ({ page }, info) => {
  test.skip(!process.env.ACT_SHOTS || info.project.name !== "desktop", "only when asked, once");
  const climate = (when: number, metric: string, level: string, value: number) => ({ kind: "climate", at: when, metric, level, value });
  await page.goto(PAGE);
  const frame = await panelFrame(page);
  await fakeActivity(page, { days: { 0: [...TODAY, climate(at(11, 22), "humidity", "ok", 66.8), climate(at(10, 58), "humidity", "high", 67.4), climate(at(9, 40), "temperature", "crithigh", 31.2), climate(at(8, 5), "vpd", "low", 0.91)] } });
  await goTo(frame, "Setup");
  await app(frame).getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Dark", exact: true }).click();
  await goTo(frame, "Garden");
  await zoneMenu(frame, "View activity");
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  await dialog(frame).getByRole("button", { name: "Climate", exact: true }).click();
  mkdirSync(process.env.ACT_SHOTS as string, { recursive: true });
  await page.screenshot({ path: `${process.env.ACT_SHOTS}/climate.png` });
});

/* The panel's icons by their drawn path, so a row's icon can be named. */
const ICON_BY_PATH = Object.fromEntries([...readFileSync(new URL("../../src/frame/icons.ts", import.meta.url), "utf8").matchAll(/^\s+(\w+): "([^"]+)"/gm)].map(([, name, d]) => [d, name]));

test("a device row shows the icon the rest of the panel gives that device's type, faded when it went unavailable", async ({ page }) => {
  const frame = await open(page, {
    days: { ...SPEC.days, 0: [...TODAY, device("switch.not_in_setup", "Mystery plug", "on", at(6), { type: "none" })] },
  });
  await dialog(frame).getByRole("button", { name: "Earlier", exact: true }).click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  const icons = await dialog(frame).evaluate((d) =>
    [...d.querySelectorAll("#act-body .act-row")].map((r) => {
      const ic = r.querySelector(".ic") as HTMLElement;
      return [r.querySelector(".act-text")?.textContent, ic.querySelector("path")?.getAttribute("d") ?? "", ic.style.getPropertyValue("--c")];
    }),
  );
  expect(icons.map(([text, d, c]) => [text, ICON_BY_PATH[d as string], c]).filter(([text]) => !/ ran | fired | reporting| came back|switched/.test(` ${text}`))).toEqual([
    ["Air conditioner exhaust fan went unavailable", "fan", "var(--dead)"],
    ["Dehumidifier turned on", "drop", "var(--primary)"],
    ["Lights on: 4 devices", "sun", "var(--sun)"],
    ["Mystery plug turned on", "plug", "var(--primary)"],
    ["Heater turned off", "thermo", "var(--primary)"],
    ["Red lights turned on", "sun", "var(--sun)"],
  ]);
});

test("a group opened under All stays open when a chip that still shows it is chosen", async ({ page }) => {
  const frame = await open(page, SPEC);
  const group = dialog(frame).locator("[data-agroup]");
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await dialog(frame).getByRole("button", { name: "Lights", exact: true }).click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(dialog(frame).locator(".act-part")).toHaveCount(4);
});

test("a read the frame gave up on leaves no request waiting behind it", async ({ page }) => {
  const frame = await open(page, SPEC);
  const waiting = () => app(frame).evaluate((el) => (el as unknown as { waiting: Map<number, unknown> }).waiting.size);
  const before = await waiting();
  await app(frame).evaluate((el) => ((el as unknown as { activityTimeoutMs: number }).activityTimeoutMs = 300));
  await setSpec(page, { hold: true });
  await dialog(frame).getByRole("button", { name: "Earlier", exact: true }).click();
  await expect(dialog(frame).getByRole("alert")).toContainText("Home Assistant took too long to read yesterday.");
  await dialog(frame).getByRole("button", { name: "Try again" }).click();
  await expect(dialog(frame).locator(".act-loading")).toHaveCount(0);
  await expect(dialog(frame).getByRole("alert")).toBeVisible();
  expect(await waiting()).toBe(before);
});
