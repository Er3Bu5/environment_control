/* A history answer's limits (#148) turned into the stretches the History chart draws its bands over. Made-up numbers. */
import { describe, expect, it } from "vitest";
import { type Point, limitSteps, limitsNow, stepArea, stepLine, stepRuns } from "../../src/frame/chart";
import { type Limits, MAX_LIMIT_STEPS, readHistory, readLimits } from "../../src/frame/messages";

const S = 1_000_000, E = S + 6 * 3600;
const flat = (v: number | null): [number, number | null][] => [[S, v]];
const side = (min: number, low: number, target: number | null, high: number, max: number) => ({ min: flat(min), low: flat(low), target: flat(target), high: flat(high), max: flat(max) });
const base = (): Limits => ({ day: side(18, 22, null, 26, 29), night: side(15, 18, null, 21, 24), period: [[S, "day"]], knownFrom: null });
const raw = (l: Limits) => ({ day: l.day, night: l.night, period: l.period, known_from: l.knownFrom });

describe("reading the answer's limits", () => {
  it("takes the backend's shape, known_from becoming knownFrom", () => {
    const l = { ...base(), knownFrom: S + 60 };
    expect(readLimits(raw(l))).toEqual(l);
  });
  it("drops the whole of anything off that shape", () => {
    const bad: unknown[] = [
      null,
      [],
      { ...raw(base()), known_from: "x" },
      { ...raw(base()), period: [] },
      { ...raw(base()), period: [[S, "dusk"]] },
      { ...raw(base()), day: { ...base().day, max: [[S, "29"]] } },
      { ...raw(base()), day: { ...base().day, max: [[S + 10, 29], [S, 28]] } },
      { ...raw(base()), night: undefined },
      { ...raw(base()), day: { ...base().day, max: Array.from({ length: MAX_LIMIT_STEPS + 1 }, (_, i) => [S + i, 29]) } },
    ];
    for (const b of bad) expect(readLimits(b), JSON.stringify(b)?.slice(0, 80)).toBeNull();
  });
  it("rides on the history answer, which still reads without it", () => {
    const h = { start: S, end: E, step: 1800, series: {} };
    expect(readHistory({ ...h, limits: raw(base()) })?.limits).toEqual(base());
    expect(readHistory({ ...h, limits: "junk" })).toEqual(h);
  });
});

describe("the stretches a chart draws", () => {
  it("are one stretch when nothing changes", () => {
    expect(limitSteps(base(), S, E)).toEqual([{ t: S, end: E, p: "day", vals: [18, 22, null, 26, 29] }]);
  });
  it("step where a limit changed inside the range", () => {
    const l = base();
    l.day.max = [[S, 29], [S + 3600, 28]];
    expect(limitSteps(l, S, E).map((st) => [st.t, st.end, st.vals[4]])).toEqual([[S, S + 3600, 29], [S + 3600, E, 28]]);
  });
  it("step at lights on and off to the other period's limits", () => {
    const l = base();
    l.period = [[S, "night"], [S + 7200, "day"]];
    expect(limitSteps(l, S, E).map((st) => [st.t, st.p, st.vals[4]])).toEqual([[S, "night", 24], [S + 7200, "day", 29]]);
  });
  it("ignore a change to the period not in force", () => {
    const l = base();
    l.night.max = [[S, 24], [S + 3600, 23]];
    expect(limitSteps(l, S, E)).toHaveLength(1);
  });
  it("hold no limits while day or night isn't known", () => {
    const l = base();
    l.period = [[S, "day"], [S + 3600, null]];
    expect(limitSteps(l, S, E).map((st) => [st.p, st.vals])).toEqual([["day", [18, 22, null, 26, 29]], [null, [null, null, null, null, null]]]);
  });
  it("start at the chart's first point and leave out changes outside it", () => {
    const l = base();
    l.day.max = [[S, 29], [S + 600, 28], [E + 600, 27]];
    expect(limitSteps(l, S + 1800, E).map((st) => [st.t, st.vals[4]])).toEqual([[S + 1800, 28]]);
  });
  it("treat a series cut short by the backend as unknown before its first step", () => {
    const l = base();
    l.day.max = Array.from({ length: MAX_LIMIT_STEPS }, (_, i): [number, number] => [S + 3600 + i, i % 2 ? 28 : 29]);
    const first = limitSteps(l, S, E)[0];
    expect([first.t, first.vals[4]]).toEqual([S, null]);
    l.day.max = l.day.max.slice(1);
    expect(limitSteps(l, S, E)[0].vals[4]).toBe(28);
  });
});

describe("the limits as they are now", () => {
  const points: Point[] = Array.from({ length: 4 }, (_, i) => ({ t: S + i * 3600, v: 1, lo: 1, hi: 1 }));
  it("are flat at today's limits, with no period for a zone following switches", () => {
    const l = limitsNow(points, { day: [1, 2, 3, 4, 5], night: null }, null);
    expect(l.day.max).toEqual([[S, 5]]);
    expect(l.night.max).toEqual([[S, null]]);
    expect(l.period).toEqual([[S, null]]);
  });
  it("switch day and night at the zone's times on the local clock", () => {
    const d = new Date(S * 1000), m = d.getHours() * 60 + d.getMinutes();
    const l = limitsNow(points, null, { dayAt: (m + 90) % 1440, nightAt: (m + 150) % 1440 });
    expect(l.period).toEqual([[S, "night"], [S + 2 * 3600, "day"], [S + 3 * 3600, "night"]]);
  });
});

describe("drawing the stretches", () => {
  const XT = (t: number) => (t - S) / 60;
  it("draws a band that steps, and breaks it where a value is missing", () => {
    const l = base();
    l.day.max = [[S, 29], [S + 3600, 28], [S + 7200, null]];
    const runs = stepRuns(limitSteps(l, S, E), XT, (st) => (st.vals[4] === null ? null : [st.vals[4], st.vals[0] as number]));
    expect(runs).toEqual([[{ a: 0, b: 60, ys: [29, 18] }, { a: 60, b: 120, ys: [28, 18] }]]);
    expect(stepLine(runs)).toBe("M0 29H60V28H120");
    expect(stepArea(runs)).toBe("M0 29H60V28H120V18H60H0Z");
  });
  it("folds a stretch narrower than half a pixel into the one before", () => {
    const l = base();
    l.day.max = [[S, 29], [S + 3600, 28], [S + 3610, 27]];
    const runs = stepRuns(limitSteps(l, S, E), XT, (st) => [st.vals[4] as number]);
    expect(runs[0].map((g) => g.ys[0])).toEqual([29, 27]);
  });
});
