/* A zone's History bands are drawn as the limits were over the range (#148): they step where a limit changed and at each
   lights on and off, as the backend's answer has them, with night shading from the same answer. Every number is made up. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, app, goTo, openNav, panelFrame, tab } from "./helpers";

/* Garden's boards given temperature readings around 25, as a real setup maps them. */
async function garden(page: Page): Promise<Frame> {
  await page.goto(PAGE);
  await page.evaluate(`(() => {
    const now = new Date().toISOString();
    for (const [p, v] of [["gl", 25.2], ["gr", 25.6], ["gu", 24.8]]) fakeHA.states["sensor." + p + "_t"] = { entity_id: "sensor." + p + "_t", state: String(v), attributes: {}, context: {}, last_updated: now };
    const cfg = JSON.parse(fakeHA.disk), ids = { "g-left": "gl", "g-right": "gr", "g-under": "gu" };
    for (const s of cfg.zones[0].sensors) s.entities = { temperature: "sensor." + ids[s.id] + "_t" };
    fakeHA.disk = JSON.stringify(cfg);
    fakeHA.config = cfg;
    fakeHA.knobs.restartMs = 50;
    fakeHA.restart();
  })()`);
  const frame = await panelFrame(page);
  await openNav(frame);
  await expect(tab(frame, "Garden")).toBeVisible();
  return frame;
}

/* Replaces the backend's limits with the given function of the range's start and end, in seconds. The default is day all
   range long with a flat day Max of 29 and night Max of 24; `f` changes it. */
async function limits(page: Page, f: string): Promise<void> {
  await page.evaluate(`limitsFor = (msg, s, e) => {
    const flat = (v) => [[s, v]], at = (frac) => s + frac * (e - s);
    const l = { day: { min: flat(18), low: flat(22), target: flat(null), high: flat(26), max: flat(29) },
      night: { min: flat(15), low: flat(18), target: flat(null), high: flat(21), max: flat(24) },
      period: [[s, "day"]], known_from: null };
    return (${f})(l, s, e, at);
  }`);
}

const card = (frame: Frame) => app(frame).locator("section.card", { has: frame.getByRole("heading", { name: "History", exact: true }) });

/* The chart's geometry, read back from what it drew: the plot's left and right ends from a grid line, a value's y from
   the axis labels, and a time's x from the bucket times (the first and last bucket's middles are the plot's ends). */
async function geometry(frame: Frame, hours: number, buckets: number) {
  const g = await card(frame).locator(".chart svg").evaluate((svg) => {
    const grid = svg.querySelector('line[stroke="var(--line)"]')!, L = Number(grid.getAttribute("x1"));
    /* Only the y axis's own labels, just left of the plot: the newest time tick is end-anchored too when it falls near
       the right edge, which depends on the time of day. */
    const labels = [...svg.querySelectorAll('text[text-anchor="end"]')]
      .filter((t) => Math.abs(Number(t.getAttribute("x")) - (L - 6)) < 0.01)
      .map((t) => [Number(t.textContent), Number(t.getAttribute("y")) - 4]);
    return { L, right: Number(grid.getAttribute("x2")), labels };
  });
  const [[v0, y0], [v1, y1]] = [g.labels[0], g.labels[g.labels.length - 1]];
  return {
    ...g,
    Y: (v: number) => y0 + ((v - v0) * (y1 - y0)) / (v1 - v0),
    /* frac of the range from its start to its end */
    X: (frac: number) => g.L + ((frac * buckets - 0.5) / (buckets - 1)) * (g.right - g.L),
    hours,
  };
}

/* A band's or line's outline as subpaths of points, from its path's M, H and V commands. */
async function outline(frame: Frame, band: string): Promise<number[][][] | null> {
  const d = await card(frame).locator(`.chart svg path[data-band="${band}"]`).getAttribute("d", { timeout: 2000 }).catch(() => null);
  if (d === null) return null;
  const subs: number[][][] = [];
  let x = 0, y = 0, cur: number[][] | null = null;
  for (const [, k, a, b] of d.matchAll(/([MHVZ])([-\d.]*)\s*([-\d.]*)/g)) {
    if (k === "Z") { cur = null; continue; }
    if (k === "M") { x = +a; y = +b; subs.push((cur = [])); }
    else if (k === "H") x = +a;
    else y = +a;
    cur!.push([x, y]);
  }
  return subs;
}
/* The top edge of a band's first subpath, from its left end to the plot's right. */
const topEdge = (subs: number[][][], right: number) => {
  const top: number[][] = [];
  for (const q of subs[0]) { top.push(q); if (q[0] >= right - 0.01) break; }
  return top;
};
/* The x of every vertical in an edge, with the y it leaves and the y it reaches. */
const verticals = (pts: number[][]) => pts.flatMap((q, i) => (i > 0 && Math.abs(pts[i - 1][0] - q[0]) < 0.01 && pts[i - 1][1] !== q[1] ? [[q[0], pts[i - 1][1], q[1]]] : []));
const near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by;

async function open24(page: Page, f: string) {
  const frame = await garden(page);
  await limits(page, f);
  await goTo(frame, "Garden");
  await expect(card(frame).locator('.chart svg path[data-band="range"]')).toHaveCount(1);
  return { frame, g: await geometry(frame, 24, 288) };
}

test("a limit changed inside the range steps the band at that moment, and only that edge", async ({ page }) => {
  const { frame, g } = await open24(page, `(l, s, e, at) => { l.day.max = [[s, 29], [at(0.75), 28]]; return l; }`);
  const range = (await outline(frame, "range"))!, top = topEdge(range, g.right);
  const v = verticals(top);
  expect(v.length, JSON.stringify(top)).toBe(1);
  expect(near(v[0][0], g.X(0.75), 1.5), `${v[0][0]} vs ${g.X(0.75)}`).toBe(true);
  expect(near(v[0][1], g.Y(29), 0.6) && near(v[0][2], g.Y(28), 0.6), JSON.stringify(v)).toBe(true);
  const ideal = topEdge((await outline(frame, "ideal"))!, g.right);
  expect(verticals(ideal)).toEqual([]);
  expect(ideal.every((q) => near(q[1], g.Y(26), 0.6))).toBe(true);
  await expect(card(frame).locator(".key")).not.toContainText("Lights off");
});

test("a limit changed before the range is flat at the value it changed to, not at the zone's limit now", async ({ page }) => {
  const { frame, g } = await open24(page, `(l, s) => { l.day.max = [[s, 27.5]]; return l; }`);
  const top = topEdge((await outline(frame, "range"))!, g.right);
  expect(verticals(top)).toEqual([]);
  expect(top.every((q) => near(q[1], g.Y(27.5), 0.6)), JSON.stringify({ top, y: g.Y(27.5) })).toBe(true);
});

test("with no changes the bands step only where the answer says the lights went off, and the shading follows it", async ({ page }) => {
  const { frame, g } = await open24(page, `(l, s, e, at) => { l.period = [[s, "day"], [at(0.5), "night"]]; return l; }`);
  const top = topEdge((await outline(frame, "range"))!, g.right), v = verticals(top);
  expect(v.length, JSON.stringify(top)).toBe(1);
  expect(near(v[0][0], g.X(0.5), 1.5) && near(v[0][1], g.Y(29), 0.6) && near(v[0][2], g.Y(24), 0.6), JSON.stringify({ v, x: g.X(0.5) })).toBe(true);
  const shade = card(frame).locator('.chart svg rect[fill="var(--shade)"]');
  await expect(shade).toHaveCount(1);
  expect(near(Number(await shade.getAttribute("x")), g.X(0.5), 1.5)).toBe(true);
  expect(near(Number(await shade.getAttribute("x")) + Number(await shade.getAttribute("width")), g.right, 1)).toBe(true);
  await expect(card(frame).locator(".key")).toContainText("Lights off");
});

test("where day or night isn't known the bands stop, with no shading", async ({ page }) => {
  const { frame, g } = await open24(page, `(l, s, e, at) => { l.period = [[s, "day"], [at(0.5), null]]; return l; }`);
  const range = (await outline(frame, "range"))!;
  expect(range.length).toBe(1);
  const xs = range[0].map((q) => q[0]);
  expect(near(Math.max(...xs), g.X(0.5), 1.5) && near(Math.min(...xs), g.L, 1), JSON.stringify(xs)).toBe(true);
  await expect(card(frame).locator('.chart svg rect[fill="var(--shade)"]')).toHaveCount(0);
  await expect(card(frame).locator(".key")).not.toContainText("Lights off");
});

test("a removed target leaves a gap in its line", async ({ page }) => {
  const { frame, g } = await open24(page, `(l, s, e, at) => { l.day.target = [[s, 24], [at(0.25), null], [at(0.5), 24.5]]; return l; }`);
  const target = (await outline(frame, "target"))!;
  expect(target.length).toBe(2);
  expect(near(target[0][target[0].length - 1][0], g.X(0.25), 1.5) && near(target[1][0][0], g.X(0.5), 1.5), JSON.stringify(target)).toBe(true);
});

test("when the stored limits are known only from inside the range the key says so, and not otherwise", async ({ page }) => {
  const { frame } = await open24(page, `(l, s, e, at) => { l.known_from = at(0.25); return l; }`);
  const line = card(frame).locator("#chart-kf");
  await expect(line).toHaveText(/^Limits before (\d\d:\d\d) are shown as they were at \1\.$/);

  const page2 = await page.context().newPage();
  const f2 = await garden(page2);
  await limits(page2, `(l) => l`);
  await goTo(f2, "Garden");
  await expect(card(f2).locator('.chart svg path[data-band="range"]')).toHaveCount(1);
  await expect(card(f2).locator("#chart-kf")).toHaveCount(0);
});

test("limits the host drops leave the chart on the limits as they are now", async ({ page }) => {
  const frame = await garden(page);
  await limits(page, `(l) => { l.day.max = "28"; return l; }`);
  await goTo(frame, "Garden");
  await expect(card(frame).locator('.chart svg path[data-band="range"]')).toHaveCount(1);
  await expect(card(frame).locator('.chart svg path[data-band="ideal"]')).toHaveCount(1);
});

test("a linked zone sharing its parent's sensor draws the parent's limits, with its own day and night", async ({ page }) => {
  const frame = await garden(page);
  await page.evaluate(`(() => {
    const cfg = JSON.parse(fakeHA.disk), g = cfg.zones[0];
    cfg.zones.push({ ...JSON.parse(JSON.stringify(g)), id: "bench", name: "Bench", parent: "garden", sensors: [JSON.parse(JSON.stringify(g.sensors[0]))], automations: [] });
    fakeHA.disk = JSON.stringify(cfg);
    fakeHA.config = cfg;
    fakeHA.restart();
  })()`);
  await expect(tab(frame, "Bench")).toHaveCount(1);
  await limits(page, `(l, s, e, at) => { if (msg.zone === "garden") l.day.max = [[s, 29], [at(0.25), 28]]; else l.period = [[s, "day"], [at(0.5), "night"]]; return l; }`);
  await page.evaluate("historyCalls.length = 0");
  await goTo(frame, "Bench");
  /* Bench's day and night arrive on a request of their own, after the chart has first drawn with its times as they are
     now, so this waits for the steps that answer brings. */
  await expect(async () => {
    const g = await geometry(frame, 24, 288);
    const v = verticals(topEdge((await outline(frame, "range"))!, g.right));
    expect(v.length, JSON.stringify(v)).toBe(2);
    expect(near(v[0][0], g.X(0.25), 1.5) && near(v[0][1], g.Y(29), 0.6) && near(v[0][2], g.Y(28), 0.6), JSON.stringify(v)).toBe(true);
    expect(near(v[1][0], g.X(0.5), 1.5) && near(v[1][2], g.Y(24), 0.6), JSON.stringify(v)).toBe(true);
  }).toPass({ timeout: 5000 });
  await expect(card(frame).locator('.chart svg rect[fill="var(--shade)"]')).toHaveCount(1);
  const asked = await page.evaluate<{ zone?: string; metric?: string; buckets: number }[]>("historyCalls.filter((m) => m.zone).map((m) => ({ zone: m.zone, metric: m.metric, buckets: m.buckets }))");
  expect(asked).toEqual(expect.arrayContaining([{ zone: "garden", metric: "temperature", buckets: 288 }, { zone: "bench", metric: "temperature", buckets: 12 }]));
});
