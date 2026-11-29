/* A reading's range bar, its marker and its pill read the traffic light colours in both themes: green in the ideal zone,
   the warning colour outside it, red where it is critical (#192). Compared with the theme's own tokens rather than
   numbers, so the check holds whatever a palette sets them to. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, panelFrame } from "./helpers";

type Seen = {
  token: Record<string, string>;
  bars: { crit: string; warn: string; ideal: string }[];
  dots: { state: string; fill: string; ring: string }[];
  pills: { state: string; text: string; fill: string; edge: string }[];
};

/* Every bar, marker and state pill under `scope`, with what each token resolves to on the same page. */
const seen = (frame: Frame, scope: string) =>
  app(frame).evaluate((el, scope) => {
    const root = el.shadowRoot!;
    const resolve = (value: string) => {
      const probe = document.createElement("i");
      probe.style.background = value;
      root.appendChild(probe);
      const c = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return c;
    };
    const token = {
      warn: resolve("var(--warn)"),
      tnom: resolve("var(--tnom)"),
      tcrit: resolve("var(--tcrit)"),
      crit: resolve("var(--crit)"),
      card: resolve("var(--card)"),
      fg: resolve("var(--fg)"),
      warnPill: resolve("color-mix(in srgb, var(--warn) 22%, var(--card))"),
    };
    const bg = (e: Element | null) => (e ? getComputedStyle(e).backgroundColor : "");
    const within = [...root.querySelectorAll(scope)];
    const all = (sel: string) => within.flatMap((s) => [...s.querySelectorAll(sel)]);
    return {
      token,
      bars: all(".track:not(.unset)").map((t) => ({ crit: bg(t.querySelector(".bandc")), warn: bg(t.querySelector(".bandr")), ideal: bg(t.querySelector(".bandi")) })),
      dots: all(".track .dot").map((d) => ({ state: [...d.classList].find((c) => c !== "dot") ?? "", fill: bg(d), ring: getComputedStyle(d).borderTopColor })),
      pills: all(".pill.ok, .pill.low, .pill.high, .pill.critlow, .pill.crithigh").map((p) => {
        const s = getComputedStyle(p);
        return { state: [...p.classList].find((c) => c !== "pill") ?? "", text: s.color, fill: s.backgroundColor, edge: s.borderTopColor };
      }),
    } as Seen;
  }, scope);

function holdsTrafficLight(s: Seen, where: string) {
  expect(s.bars.length, `${where}: bars drawn`).toBeGreaterThan(0);
  for (const b of s.bars) expect(b, `${where}: bar`).toEqual({ crit: s.token.tcrit, warn: s.token.warn, ideal: s.token.tnom });
  /* The warning colour is not grey any more, and differs from both ends of the bar. */
  expect(new Set([s.token.warn, s.token.tnom, s.token.tcrit]).size).toBe(3);
  const fill = { ok: s.token.tnom, low: s.token.warn, high: s.token.warn, critlow: s.token.crit, crithigh: s.token.crit } as Record<string, string>;
  const outside = s.dots.filter((d) => d.state === "low" || d.state === "high");
  expect(outside.length, `${where}: a marker outside the ideal zone`).toBeGreaterThan(0);
  for (const d of s.dots.filter((d) => d.state in fill)) {
    expect(d.fill, `${where}: ${d.state} marker`).toBe(fill[d.state]);
    /* Ringed in the card's colour, so a marker stays visible on a band of its own colour. */
    expect(d.ring, `${where}: ${d.state} marker ring`).toBe(s.token.card);
  }
  const amber = s.pills.filter((p) => p.state === "low" || p.state === "high");
  expect(amber.length, `${where}: a pill outside the ideal zone`).toBeGreaterThan(0);
  for (const p of amber) expect(p, `${where}: ${p.state} pill`).toEqual({ state: p.state, text: s.token.fg, fill: s.token.warnPill, edge: s.token.warn });
}

/* Veg on limits of its own, reading one metric in each state: temperature ideal, humidity High, VPD critical. */
async function threeStates(page: Page): Promise<Frame> {
  await page.goto(PAGE);
  await page.evaluate(`(() => {
    const cfg = JSON.parse(fakeHA.disk), veg = cfg.zones.find((x) => x.id === "veg");
    const bands = { temperature: [10, 12, null, 30, 35], humidity: [40, 50, null, 70, 80], vpd: [0.4, 0.6, null, 1.2, 1.4] };
    veg.linked = false;
    if (veg.helpers) { delete veg.helpers.bands; delete veg.helpers.light; }
    veg.bands = { day: bands, night: bands };
    veg.sensors[0].entities = { temperature: "sensor.veg_t", humidity: "sensor.veg_h", vpd: "sensor.veg_v" };
    const now = new Date().toISOString();
    for (const [e, v] of [["sensor.veg_t", 21], ["sensor.veg_h", 75], ["sensor.veg_v", 1.6]])
      fakeHA.states[e] = { entity_id: e, state: String(v), attributes: {}, context: {}, last_updated: now };
    fakeHA.disk = JSON.stringify(cfg);
    fakeHA.config = cfg;
    fakeHA.knobs.restartMs = 50;
    fakeHA.restart();
  })()`);
  return panelFrame(page);
}

test.describe("range colours", () => {
  for (const mode of ["Dark", "Light"] as const) {
    test(`in ${mode.toLowerCase()} a bar, an outside-ideal marker and its pill take the theme's traffic light tokens on Overview and a zone's page`, async ({ page }) => {
      const frame = await threeStates(page);
      await goTo(frame, "Setup");
      await app(frame).getByRole("group", { name: "Appearance" }).getByRole("button", { name: mode, exact: true }).click();
      await expect.poll(() => frame.evaluate(() => document.documentElement.dataset.theme)).toBe(mode.toLowerCase());
      await goTo(frame, "Overview");
      const veg = app(frame).locator(".zone-card", { has: frame.locator("h2", { hasText: /^Veg$/ }) });
      await expect(veg.locator(".track .dot")).toHaveCount(3);
      await expect(veg.locator(".pillcell .pill")).toHaveText(["Ideal", "High", "Critical"]);
      const overview = await seen(frame, ".zone-card");
      holdsTrafficLight(overview, "Overview");
      expect(overview.dots.map((d) => d.state)).toEqual(expect.arrayContaining(["ok", "high", "crithigh"]));
      /* A zone's own reading tiles draw the same bar and pills as its card. */
      await goTo(frame, "Veg");
      await expect(app(frame).locator(".tile .track .dot")).toHaveCount(3);
      holdsTrafficLight(await seen(frame, ".tile"), "Veg's page");
      /* And so does the Controls card's line of readings, which has no bar of its own. */
      const controls = await seen(frame, ".ctl-reading");
      const high = controls.pills.filter((p) => p.state === "high");
      expect(high.length, "a High pill on the Controls card").toBeGreaterThan(0);
      for (const p of high) expect(p).toEqual({ state: "high", text: controls.token.fg, fill: controls.token.warnPill, edge: controls.token.warn });
    });
  }
});
