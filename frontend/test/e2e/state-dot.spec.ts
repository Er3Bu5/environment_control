/* Each zone's traffic light dot (#191): one dot left of the zone's name on Overview's card and on the zone's own page,
   judged on every counted sensor as well as the zone's combined figures, its state in words as its hover text and
   accessible name, and Overview's banners listing the same causes. Colours are compared with the theme's own tokens. */
import * as fs from "node:fs";
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, panelFrame } from "./helpers";

const BANDS = { temperature: [18, 20, null, 28, 30], humidity: [40, 50, null, 70, 80], vpd: [0.4, 0.6, null, 1.2, 1.4] };
type Reading = [number, number, number] | null;

/* Garden: one sensor critical on humidity while the zone's average is ideal, and a third sensor left out by choice reading
   far outside every limit. Veg: its one sensor outside ideal. Nursery: ideal. Spare, a fourth zone: one sensor ideal and
   one with no data at all. Readings can be replaced per sensor. */
async function fourZones(page: Page, over: Record<string, Reading> = {}, setupTargets?: string): Promise<Frame> {
  const readings: Record<string, Reading> = {
    g_left: [22, 85, 1], g_right: [22, 55, 1], g_under: [40, 99, 3], veg: [22, 75, 1], nursery: [22, 60, 1], spare_a: [22, 60, 1], spare_b: null, ...over,
  };
  await page.goto(PAGE);
  await page.evaluate(
    ([bands, readings, setupTargets]) => {
      const ha = (0, eval)("fakeHA");
      const cfg = JSON.parse(ha.disk);
      const ents = (id: string) => ({ temperature: `sensor.${id}_t`, humidity: `sensor.${id}_h`, vpd: `sensor.${id}_v` });
      const veg = cfg.zones.find((x: { id: string }) => x.id === "veg");
      const spare = JSON.parse(JSON.stringify(veg));
      Object.assign(spare, { id: "spare", name: "Spare" });
      delete spare.automations;
      delete spare.parent;
      spare.sensors = [
        { ...spare.sensors[0], id: "s-a", name: "Spare left" },
        { ...spare.sensors[0], id: "s-b", name: "Spare right" },
      ];
      cfg.zones.push(spare);
      const ids: Record<string, string[]> = { garden: ["g_left", "g_right", "g_under"], veg: ["veg"], nursery: ["nursery"], spare: ["spare_a", "spare_b"] };
      for (const z of cfg.zones) {
        z.linked = false;
        if (z.helpers) { delete z.helpers.bands; delete z.helpers.light; }
        z.bands = { day: bands, night: bands };
        z.sensors.forEach((s: Record<string, unknown>, i: number) => {
          s.entities = ents(ids[z.id][i]);
          delete s.leafEntity;
          s.avg = ids[z.id][i] !== "g_under";
        });
      }
      if (setupTargets) cfg.zones.find((x: { id: string }) => x.id === "garden").setup = { targets: setupTargets };
      const now = new Date().toISOString();
      for (const [id, r] of Object.entries(readings)) {
        if (!r) continue;
        r.forEach((v, i) => {
          const e = `${ents(id)[(["temperature", "humidity", "vpd"] as const)[i]]}`;
          ha.states[e] = { entity_id: e, state: String(v), attributes: {}, context: {}, last_updated: now };
        });
      }
      ha.disk = JSON.stringify(cfg);
      ha.config = cfg;
      ha.knobs.restartMs = 50;
      ha.restart();
    },
    [BANDS, readings, setupTargets] as const,
  );
  return panelFrame(page);
}

async function theme(frame: Frame, mode: "Dark" | "Light") {
  await goTo(frame, "Setup");
  await app(frame).getByRole("group", { name: "Appearance" }).getByRole("button", { name: mode, exact: true }).click();
  await expect.poll(() => frame.evaluate(() => document.documentElement.dataset.theme)).toBe(mode.toLowerCase());
}

const card = (frame: Frame, name: string) => app(frame).locator(".zone-card", { has: frame.locator(".card-head h2", { hasText: new RegExp(`^${name}$`) }) });

/* The dot and the name's own text as drawn, plus what each colour token resolves to on the same page. */
const dots = (frame: Frame, heading: string) =>
  app(frame).evaluate((el, heading) => {
    const root = el.shadowRoot!;
    const resolve = (value: string) => {
      const probe = document.createElement("i");
      probe.style.background = value;
      root.appendChild(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    };
    const token = Object.fromEntries(["ok", "warn", "crit", "dead"].map((t) => [t, resolve(`var(--${t})`)]));
    return {
      token,
      seen: [...root.querySelectorAll<HTMLElement>(heading)].map((h) => {
        const dot = h.querySelector<HTMLElement>(".zdot");
        const text = [...h.querySelectorAll("*"), h].flatMap((e) => [...e.childNodes]).find((n) => n.nodeType === 3 && n.textContent!.trim());
        const range = document.createRange();
        range.selectNodeContents(text!);
        const n = range.getBoundingClientRect(), d = dot?.getBoundingClientRect(), hb = h.getBoundingClientRect(), s = dot ? getComputedStyle(dot) : null;
        return {
          name: text!.textContent!.trim(),
          dots: h.querySelectorAll(".zdot").length,
          cls: dot?.className ?? "",
          role: dot?.getAttribute("role") ?? "",
          label: dot?.getAttribute("aria-label") ?? "",
          title: dot?.getAttribute("title") ?? "",
          fill: s?.backgroundColor ?? "",
          ring: s ? `${s.borderTopWidth} ${s.borderTopColor}` : "",
          gap: d ? n.left - d.right : NaN,
          level: d ? (d.top + d.bottom) / 2 - (n.top + n.bottom) / 2 : NaN,
          size: d ? [d.width, d.height] : [0, 0],
          offCentre: (n.left + n.right) / 2 - (hb.left + hb.right) / 2,
        };
      }),
    };
  }, heading);

for (const width of [390, 1280]) {
  test.describe(`state dot at ${width} px`, () => {
    test.beforeEach(async ({ page }) => page.setViewportSize({ width, height: 900 }));

    test("each Overview card has one dot left of its name, red for a critical or missing reading, amber or green by every sensor, its state in words", async ({ page }) => {
      const frame = await fourZones(page);
      await theme(frame, "Dark");
      await goTo(frame, "Overview");
      await expect(card(frame, "Spare")).toBeVisible();
      const { token, seen } = await dots(frame, ".zone-card .card-head h2");
      const by = Object.fromEntries(seen.map((s) => [s.name, s]));
      const want = {
        Garden: ["crit", "Critical: Environment left humidity"],
        Veg: ["warn", "Outside ideal zone"],
        Nursery: ["ok", "Ideal"],
        Spare: ["dead", "No data: Spare right"],
      };
      for (const [zone, [state, words]] of Object.entries(want)) {
        const s = by[zone];
        expect(s, zone).toMatchObject({ dots: 1, cls: `zdot ${state}`, role: "img", label: words, title: words });
        await expect(card(frame, zone).getByRole("img", { name: words, exact: true })).toBeVisible();
        /* #232: a missing reading is as red as a critical one. */
        expect(s.fill, zone).toBe(token[state === "dead" ? "crit" : state]);
        /* Left of the name, close to it and level with it. */
        expect(s.gap, `${zone}: gap`).toBeGreaterThanOrEqual(0);
        expect(s.gap, `${zone}: gap`).toBeLessThan(12);
        expect(Math.abs(s.level), `${zone}: level`).toBeLessThan(3);
        expect(s.size[0], zone).toBeGreaterThan(5);
      }
      /* The pills still judge only the combined figure, so Garden's rows stay ideal while one sensor alone is critical. */
      await expect(card(frame, "Garden").locator(".pillcell .pill")).toHaveText(["Ideal", "Ideal", "Ideal"]);
      if (process.env.DOT_SHOTS && width === 1280) {
        fs.mkdirSync(process.env.DOT_SHOTS, { recursive: true });
        await page.screenshot({ path: `${process.env.DOT_SHOTS}/overview-dark.png`, fullPage: true });
      }
    });

    /* Zones with no link icon; a linked zone's dot, name and icon are centred as one group (link-icon.spec.ts). */
    test("a zone's page has the dot left of its title, the title still centred", async ({ page }) => {
      const frame = await fourZones(page);
      await theme(frame, "Dark");
      for (const [zone, cls, words] of [["Garden", "crit", "Critical: Environment left humidity"], ["Spare", "dead", "No data: Spare right"]]) {
        await goTo(frame, zone);
        await expect(app(frame).locator(".pagehead h1 .zdot")).toHaveCount(1);
        const [s] = (await dots(frame, ".pagehead h1")).seen;
        expect(s, zone).toMatchObject({ name: zone, dots: 1, cls: `zdot ${cls}`, role: "img", label: words, title: words });
        await expect(app(frame).locator(".pagehead h1").getByRole("img", { name: words, exact: true })).toBeVisible();
        expect(s.gap, `${zone}: gap`).toBeGreaterThanOrEqual(0);
        expect(s.gap, `${zone}: gap`).toBeLessThan(14);
        expect(Math.abs(s.level), `${zone}: level`).toBeLessThan(3);
        expect(Math.abs(s.offCentre), `${zone}: centred`).toBeLessThan(1.5);
        if (process.env.DOT_SHOTS && width === 1280 && zone === "Garden") {
          fs.mkdirSync(process.env.DOT_SHOTS, { recursive: true });
          await app(frame).locator(".pagehead").screenshot({ path: `${process.env.DOT_SHOTS}/zone-heading-dark.png` });
        }
      }
    });
  });
}

test.describe("state dot", () => {
  test("a zone whose targets aren't confirmed is a ring saying no targets yet", async ({ page }) => {
    const frame = await fourZones(page, {}, "todo");
    await goTo(frame, "Overview");
    const dot = card(frame, "Garden").locator(".zdot");
    await expect(dot).toHaveClass("zdot unset");
    await expect(dot).toHaveAttribute("title", "No targets yet");
    await expect(card(frame, "Garden").getByRole("img", { name: "No targets yet", exact: true })).toBeVisible();
  });

  test("names several sensors and the readings each is out on", async ({ page }) => {
    const frame = await fourZones(page, { g_left: [29, 72, 1], g_right: [21, 55, 1.3] });
    await goTo(frame, "Overview");
    await expect(card(frame, "Garden").locator(".zdot")).toHaveAttribute("title", "Outside ideal zone: Environment left temperature and humidity, Environment right VPD");
  });

  const entries = (frame: Frame, title: string) => app(frame).locator(".notice", { has: frame.locator("strong", { hasText: new RegExp(`^${title}$`) }) }).locator(".fixlink");
  /* Spare right has no data at all, and since #232 that is listed under Critical, each reading with the sensor's name. */
  const spareRight = ["Temp", "RH", "VPD"].map((m) => `Spare Spare right ${m} no data ›`);

  test("Overview's banners list one sensor's problem with its name, and a combined one once", async ({ page }) => {
    const frame = await fourZones(page, { g_right: [22, 75, 1] });
    await goTo(frame, "Overview");
    /* Garden's average humidity (80) is High and Environment left alone is critical, while Environment right's High is the
       zone's own problem. Veg's one sensor is the zone's figure. */
    await expect(entries(frame, "Critical")).toHaveText(["Garden Environment left RH critical high ›", ...spareRight]);
    await expect(entries(frame, "Outside ideal zone")).toHaveText(["Garden RH high ›", "Veg RH high ›"]);
    await entries(frame, "Critical").first().click();
    await expect(app(frame).locator(".pagehead h1")).toHaveText("Garden");
  });

  test("a problem every sensor shares with the combined figure is listed once, as the zone's", async ({ page }) => {
    const frame = await fourZones(page, { g_left: [22, 85, 1], g_right: [22, 83, 1] });
    await goTo(frame, "Overview");
    await expect(entries(frame, "Critical")).toHaveText(["Garden RH critical high ›", ...spareRight]);
    await expect(card(frame, "Garden").locator(".zdot")).toHaveAttribute("title", "Critical");
  });

  test("a sensor with no data beside a reading outside ideal turns the dot red, saying No data, its readings under Critical (#232)", async ({ page }) => {
    const frame = await fourZones(page, { g_left: [22, 75, 1], g_right: null });
    await goTo(frame, "Overview");
    const dot = card(frame, "Garden").locator(".zdot");
    await expect(dot).toHaveClass("zdot dead");
    await expect(dot).toHaveAttribute("title", "No data: Environment right");
    await expect(card(frame, "Garden").locator(".pillcell .pill")).toHaveText(["Ideal", "High", "Ideal"]);
    await expect(entries(frame, "Critical")).toHaveText([...["Temp", "RH", "VPD"].map((m) => `Garden Environment right ${m} no data ›`), ...spareRight]);
    await expect(entries(frame, "Outside ideal zone")).toHaveText(["Garden RH high ›", "Veg RH high ›"]);
  });

  test("a zone whose targets aren't confirmed stays a grey ring with no reading at all, and isn't in the banners (#232)", async ({ page }) => {
    const frame = await fourZones(page, { g_left: null, g_right: null, g_under: null }, "todo");
    await goTo(frame, "Overview");
    const dot = card(frame, "Garden").locator(".zdot");
    await expect(dot).toHaveClass("zdot unset");
    await expect(dot).toHaveAttribute("title", "No targets yet");
    await expect(card(frame, "Garden").locator(".pillcell .pill")).toHaveText(["No targets yet", "No targets yet", "No targets yet"]);
    await expect(entries(frame, "Critical")).toHaveText(spareRight);
    const { token, seen } = await dots(frame, ".zone-card .card-head h2");
    const garden = seen.find((s) => s.name === "Garden")!;
    expect([garden.fill, garden.ring]).toEqual(["rgba(0, 0, 0, 0)", `2px ${token.dead}`]);
  });

  for (const mode of ["Dark", "Light"] as const) {
    test(`in ${mode.toLowerCase()} the Outside ideal zone entries take the warning colour and Critical's the critical colour`, async ({ page }) => {
      const frame = await fourZones(page);
      await theme(frame, mode);
      await goTo(frame, "Overview");
      await expect(entries(frame, "Outside ideal zone")).toHaveText(["Veg RH high ›"]);
      await expect(entries(frame, "Critical")).toHaveText(["Garden Environment left RH critical high ›", ...spareRight]);
      const seen = await app(frame).evaluate((el) => {
        const root = el.shadowRoot!;
        const resolve = (value: string) => {
          const probe = document.createElement("i");
          probe.style.color = value;
          root.appendChild(probe);
          const c = getComputedStyle(probe).color;
          probe.remove();
          return c;
        };
        const colours = (sel: string) => [...root.querySelectorAll(sel)].map((e) => getComputedStyle(e).color);
        return { warn: resolve("var(--warn)"), crit: resolve("var(--crit)"), primary: resolve("var(--primary)"), amber: colours(".notice.warn .fixlink"), critical: colours(".notice.critical .fixlink") };
      });
      expect(seen.amber.length).toBeGreaterThan(0);
      for (const c of seen.amber) expect(c).toBe(seen.warn);
      expect(seen.critical.length).toBeGreaterThan(0);
      for (const c of seen.critical) expect(c).toBe(seen.crit);
      expect(new Set([seen.warn, seen.crit, seen.primary]).size).toBe(3);
    });

    /* #232: Garden is critical on temperature so its Critical pill is there to compare with; Spare has no reading at all. A
       device that's down keeps the dashed grey pill, which isn't a reading. */
    test(`in ${mode.toLowerCase()} a zone with no reading at all is red, saying No data, its pills drawn as a Critical pill on Overview and its page`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 1400 });
      const frame = await fourZones(page, { g_left: [31, 60, 1], g_right: [31, 60, 1], spare_a: null, spare_b: null });
      await theme(frame, mode);
      await goTo(frame, "Overview");
      await expect(entries(frame, "Critical")).toHaveText(["Garden Temp critical high ›", ...["Temp", "RH", "VPD"].map((m) => `Spare ${m} no data ›`)]);
      await expect(card(frame, "Spare").locator(".pillcell .pill")).toHaveText(["No data", "No data", "No data"]);
      /* The Spare card's or the zone page's No data pills and dot, any Critical pill on Overview, and a device's down pill. */
      const looks = (heading: string) =>
        app(frame).evaluate((el, heading) => {
          const root = el.shadowRoot!;
          const probe = document.createElement("i");
          probe.style.background = "var(--crit)";
          root.appendChild(probe);
          const crit = getComputedStyle(probe).backgroundColor;
          probe.style.background = "";
          probe.className = "pill dead";
          const down = getComputedStyle(probe);
          const grey = [down.borderTopStyle, down.backgroundColor !== crit];
          probe.remove();
          const look = (e: Element) => { const c = getComputedStyle(e); return [c.backgroundColor, c.color, c.borderTopColor, c.borderTopStyle].join(" "); };
          const h = [...root.querySelectorAll(heading)].find((x) => x.textContent!.trim() === "Spare")!;
          const scope = h.closest(".zone-card") ?? root;
          const dot = h.querySelector(".zdot")!;
          return {
            crit,
            grey,
            critical: [...root.querySelectorAll(".zone-card .pill")].filter((p) => p.textContent === "Critical").map(look),
            noData: [...scope.querySelectorAll(".pill")].filter((p) => p.textContent === "No data").map(look),
            dot: [dot.className, dot.getAttribute("title"), getComputedStyle(dot).backgroundColor],
          };
        }, heading);
      const overview = await looks(".zone-card .card-head h2");
      expect(overview.critical.length).toBeGreaterThan(0);
      expect(overview.noData).toEqual([overview.critical[0], overview.critical[0], overview.critical[0]]);
      expect(overview.dot).toEqual(["zdot dead", "No data", overview.crit]);
      expect(overview.grey).toEqual(["dashed", true]);
      if (process.env.DOT_SHOTS) {
        fs.mkdirSync(process.env.DOT_SHOTS, { recursive: true });
        await page.screenshot({ path: `${process.env.DOT_SHOTS}/nodata-overview-${mode.toLowerCase()}.png`, fullPage: true });
      }
      await goTo(frame, "Spare");
      const zone = await looks(".pagehead h1");
      expect(zone.noData.length).toBeGreaterThanOrEqual(3);
      for (const l of zone.noData) expect(l).toBe(overview.critical[0]);
      expect(zone.dot).toEqual(["zdot dead", "No data", overview.crit]);
      if (process.env.DOT_SHOTS) await page.screenshot({ path: `${process.env.DOT_SHOTS}/nodata-zone-${mode.toLowerCase()}.png`, fullPage: true });
    });
  }
});
