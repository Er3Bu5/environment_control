/* A History chart may name a zone and a reading for that zone's limits over its range (#148). The host forwards them only
   when the zone is one it holds and the reading is one of the backend's, and hands the answer's limits to the frame only
   once rebuilt field by field, so neither a taken-over frame nor an odd answer gets anything through unchecked. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, panelFrame } from "./helpers";

type Answer = { ok: boolean; error?: string; history?: Record<string, unknown> & { limits?: unknown } };

/* Plays the backend's history command: records what reaches it, and answers with the readings and, given the source of
   a function of the range's start and end, the limits it returns. */
async function fakeHistory(page: Page, limits: string | null, always = false): Promise<void> {
  await page.evaluate(`(() => {
    window.limitsSent = [];
    window.goodLimits = ${goodLimits.toString()};
    const send = fakeHA.real || fakeHA.command.bind(fakeHA), limits = ${limits ?? "null"};
    fakeHA.real = send;
    fakeHA.command = async (msg) => {
      if (!msg || msg.type !== "environment_control/history" || !(${always} || "zone" in msg)) return send(msg);
      window.limitsSent.push(msg);
      const end = Math.floor(Date.now() / 1000), start = end - msg.hours * 3600;
      const series = Object.fromEntries(msg.entities.map((e) => [e, { first: start, values: Array.from({ length: msg.buckets }, () => [20, 19.5, 20.5]) }]));
      return { start, end, step: (end - start) / msg.buckets, series, ...(limits ? { limits: limits(start, end) } : {}) };
    };
  })()`);
}
const sent = (page: Page) => page.evaluate<Record<string, unknown>[]>("window.limitsSent");
/* Garden's first board given a temperature reading, as a real setup maps it, so a request gets past the entity check. */
const READING = "sensor.gl_t";
async function open(page: Page): Promise<Frame> {
  await page.goto(PAGE);
  await page.evaluate(`(() => {
    fakeHA.states["${READING}"] = { entity_id: "${READING}", state: "20", attributes: {}, context: {}, last_updated: new Date().toISOString() };
    const cfg = JSON.parse(fakeHA.disk);
    cfg.zones[0].sensors[0].entities = { temperature: "${READING}" };
    fakeHA.disk = JSON.stringify(cfg);
    fakeHA.config = cfg;
    fakeHA.knobs.restartMs = 50;
    fakeHA.restart();
  })()`);
  const frame = await panelFrame(page);
  /* The host reads the setup again after the restart: until then it doesn't hold the reading. */
  await expect.poll(async () => (await ask(frame, { entities: [READING], hours: 24, buckets: 288 })).ok).toBe(true);
  return frame;
}

let nextReq = 1900;
function ask(frame: Frame, msg: Record<string, unknown>): Promise<Answer> {
  const req = nextReq++;
  return frame.evaluate(
    ({ msg, req }) =>
      new Promise<Answer>((resolve) => {
        window.addEventListener("message", (e) => { if (e.data?.type === "result" && e.data.req === req) resolve(e.data); });
        parent.postMessage({ v: 1, type: "history", req, ...msg }, "*");
      }),
    { msg, req },
  );
}

/* Made-up limits over the range, in the backend's shape: day Max steps down an hour before the end. Sent into the page
   as source, so it names its hour itself. */
function goodLimits(start: number, end: number) {
  const HOUR = 3600, flat = (v: number | null) => [[start, v]];
  return {
    day: { min: flat(18), low: flat(21), target: flat(null), high: flat(25), max: [[start, 29], [end - HOUR, 28]] },
    night: { min: flat(16), low: flat(18), target: flat(19), high: flat(22), max: flat(24) },
    period: [[start, "night"], [start + 6 * HOUR, "day"], [start + 18 * HOUR, null]],
    known_from: start + 2 * HOUR,
  };
}

test("a zone and a reading reach the backend beside the readings, and good limits reach the frame as sent", async ({ page }) => {
  const frame = await open(page), e = READING;
  await fakeHistory(page, "(s, e) => goodLimits(s, e)");
  const answer = await ask(frame, { entities: [e], hours: 24, buckets: 288, zone: "garden", metric: "temperature", entity: "switch.anything" });
  expect(answer.ok).toBe(true);
  expect(await sent(page)).toEqual([{ type: "environment_control/history", entities: [e], hours: 24, buckets: 288, zone: "garden", metric: "temperature" }]);
  const h = answer.history!;
  expect(h.limits).toEqual(goodLimits(h.start as number, h.end as number));
});

test("without a zone and a reading the request and the answer are as before, and limits sent anyway are dropped", async ({ page }) => {
  const frame = await open(page), e = READING;
  await fakeHistory(page, "(s, e) => goodLimits(s, e)", true);
  const answer = await ask(frame, { entities: [e], hours: 24, buckets: 288 });
  expect(answer.ok).toBe(true);
  expect(await sent(page)).toEqual([{ type: "environment_control/history", entities: [e], hours: 24, buckets: 288 }]);
  expect(Object.keys(answer.history!).sort()).toEqual(["end", "series", "start", "step"]);
});

test("a zone or reading the host doesn't hold, or one without the other, is refused and nothing reaches the backend", async ({ page }) => {
  const frame = await open(page), e = READING;
  await fakeHistory(page, null, true);
  const base = { entities: [e], hours: 24, buckets: 288 };
  const bad: Record<string, unknown>[] = [
    { zone: "nowhere", metric: "temperature" },
    { zone: "garden" },
    { metric: "temperature" },
    { zone: "garden", metric: "pressure" },
    { zone: "garden", metric: null },
    { zone: ["garden"], metric: "temperature" },
    { zone: "garden", metric: ["temperature"] },
    { zone: null, metric: "temperature" },
    { zone: "switch.garden_heater", metric: "temperature" },
    { zone: "garden".repeat(2000), metric: "temperature" },
  ];
  for (const msg of bad) {
    const answer = await ask(frame, { ...base, ...msg });
    expect(answer.ok, JSON.stringify(msg).slice(0, 80)).toBe(false);
    expect(answer.error, JSON.stringify(msg).slice(0, 80)).toBeTruthy();
  }
  expect(await sent(page)).toEqual([]);
});

test("limits off the backend's shape, too many, out of range or with extra fields never reach the frame as sent", async ({ page }) => {
  const frame = await open(page), e = READING;
  /* Each case is a change to good limits, worked out against the answer's own range. */
  const cases: [string, string][] = [
    ["not an object", `() => "limits"`],
    ["a list", `() => []`],
    ["a side missing", `(l) => { delete l.night; return l; }`],
    ["a side as a list", `(l) => { l.day = [1, 2]; return l; }`],
    ["a slot missing", `(l) => { delete l.day.low; return l; }`],
    ["an empty series", `(l) => { l.day.min = []; return l; }`],
    ["201 steps", `(l, s, en) => { l.day.max = Array.from({ length: 201 }, (_, i) => [s + i, 20]); return l; }`],
    ["a step of three", `(l, s) => { l.day.max = [[s, 28, 1]]; return l; }`],
    ["a value as text", `(l, s) => { l.day.max = [[s, "28"]]; return l; }`],
    ["a value as an object", `(l, s) => { l.day.max = [[s, { v: 28 }]]; return l; }`],
    ["a huge value", `(l, s) => { l.day.max = [[s, 1e9]]; return l; }`],
    ["a time as text", `(l, s) => { l.day.max = [[String(s), 28]]; return l; }`],
    ["a time before the range", `(l, s) => { l.day.max = [[s - 10 * 3600, 28]]; return l; }`],
    ["a time after the range", `(l, s, en) => { l.day.max = [[s, 28], [en + 3600, 27]]; return l; }`],
    ["times out of order", `(l, s) => { l.day.max = [[s + 7200, 28], [s + 3600, 27]]; return l; }`],
    ["a period that isn't day or night", `(l, s) => { l.period = [[s, "dusk"]]; return l; }`],
    ["known_from as text", `(l) => { l.known_from = "yesterday"; return l; }`],
    ["known_from out of range", `(l, s) => { l.known_from = s - 86400 * 30; return l; }`],
    ["known_from missing", `(l) => { delete l.known_from; return l; }`],
  ];
  for (const [name, change] of cases) {
    await fakeHistory(page, `(s, e) => (${change})(goodLimits(s, e), s, e)`);
    const answer = await ask(frame, { entities: [e], hours: 24, buckets: 288, zone: "garden", metric: "temperature" });
    expect(answer.ok, name).toBe(true);
    expect(answer.history && "limits" in answer.history, name).toBe(false);
    expect(answer.history?.series, name).toBeTruthy();
  }
  /* A field the backend may add later is left behind, and the rest still reaches the frame. */
  await fakeHistory(page, `(s, e) => { const l = goodLimits(s, e); l.secret = "x"; l.day.extra = [[s, 1]]; l.zone = "garden"; return l; }`);
  const answer = await ask(frame, { entities: [e], hours: 24, buckets: 288, zone: "garden", metric: "temperature" });
  const h = answer.history!;
  expect(h.limits).toEqual(goodLimits(h.start as number, h.end as number));
});
