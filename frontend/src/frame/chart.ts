/* Charts: a zone's readings over a range, from the backend's buckets, by the same rules as its tiles. Every sensor gets
   a line, and with two or more the combined line is worked out bucket by bucket with the zone's own method. The last
   point is always now, taken from the live readings, so a chart ends on exactly the value its tile shows. */
import type { Method } from "./mapping";
import { type Bucket, type DayNight, type History, type Limits, MAX_LIMIT_STEPS, SLOTS, type Steps } from "./messages";
import { type HaState, type Metric, type StoredSensor, calcVpd, combine, isDay, leafOf } from "./readings";

/* The History card's ranges, in hours, with the bucket count each is drawn at: 5 minute steps up to a day, then 15
   and 30 minutes, as the mock has them. The light card's line is the last 4 hours in 5 minute steps. */
export const RANGES: { hours: number; label: string; buckets: number }[] = [
  { hours: 6, label: "6h", buckets: 72 },
  { hours: 24, label: "24h", buckets: 288 },
  { hours: 72, label: "72h", buckets: 288 },
  { hours: 168, label: "7d", buckets: 336 },
];
export const LIGHT_LINE = { hours: 4, buckets: 48 };

/* Sensor line colours, the mock's blue, orange and violet first, stepped and ordered so each neighbour stays apart
   for colour vision deficiency on each palette's card (checked with the dataviz palette validator). Red and green
   are left out: on this panel they mean critical and ideal. A seventh sensor and beyond is drawn grey rather than
   repeating a colour; the table under the chart names every line either way. */
export const LINE_COLORS = {
  light: ["#2A78D6", "#EB6834", "#6250D6", "#1BAF7A", "#EDA100", "#E87BA4"],
  dark: ["#3987E5", "#D95926", "#9085E9", "#199E70", "#C98500", "#D55181"],
} as const;
export const lineColor = (mode: "light" | "dark", i: number) => LINE_COLORS[mode][i] ?? "var(--muted)";

export interface Point {
  /* Seconds since the epoch, the middle of its bucket. */
  t: number;
  v: number | null;
  lo: number | null;
  hi: number | null;
}
const gap = (t: number): Point => ({ t, v: null, lo: null, hi: null });

/* What a metric needs from a sensor: its own entity, or, for VPD with none, its temperature and humidity. */
export function entitiesFor(s: StoredSensor, k: Metric): string[] {
  const e = s.entities;
  if (e[k]) return [e[k] as string];
  if (k === "vpd" && e.temperature && e.humidity) return [e.temperature, e.humidity];
  return [];
}

export const bucketCount = (h: History) => Math.round((h.end - h.start) / h.step);

/* One sensor's line. VPD worked out from temperature and humidity uses the sensor's offset as it is now, since the
   offset it had then isn't recorded, and is a line of means with no spread of its own. */
export function sensorLine(s: StoredSensor, k: Metric, h: History, states: Record<string, HaState>): Point[] | null {
  const n = bucketCount(h), at = (i: number) => h.start + (i + 0.5) * h.step;
  const point = (b: Bucket, i: number): Point => (b ? { t: at(i), v: b[0], lo: b[1], hi: b[2] } : gap(at(i)));
  const own = s.entities[k] ? h.series[s.entities[k] as string] : undefined;
  if (own) return own.values.slice(0, n).map(point);
  if (k !== "vpd" || !s.entities.temperature || !s.entities.humidity) return null;
  const T = h.series[s.entities.temperature], H = h.series[s.entities.humidity];
  if (!T || !H) return null;
  const leaf = leafOf(s, states);
  return T.values.slice(0, n).map((bt, i) => {
    const bh = H.values[i];
    if (!bt || !bh) return gap(at(i));
    const v = calcVpd(bt[0], bh[0], leaf);
    return { t: at(i), v, lo: v, hi: v };
  });
}

/* The last point is now: the live reading, or a gap when the sensor is dead or stale, exactly as its tile has it. */
export function endingNow(line: Point[], live: number | null | undefined): Point[] {
  if (!line.length) return line;
  const v = live ?? null;
  return [...line.slice(0, -1), { t: line[line.length - 1].t, v, lo: v, hi: v }];
}

/* The combined line, bucket by bucket over the counted sensors that have a reading there, by the zone's method. */
export function combinedLine(lines: Point[][], counted: boolean[], method: Method): Point[] {
  const used = lines.filter((_, i) => counted[i]);
  if (!used.length) return [];
  return used[0].map((p, i) => {
    const live = used.map((l) => l[i]).filter((x): x is Point & { v: number; lo: number; hi: number } => !!x && x.v !== null);
    if (!live.length) return gap(p.t);
    return { t: p.t, v: combine(method, live.map((x) => x.v)), lo: combine(method, live.map((x) => x.lo)), hi: combine(method, live.map((x) => x.hi)) };
  });
}

/* A range's Min and Max, from each bucket's own low and high so a spike still counts on a long range. */
export function extremes(line: Point[]): { min: { v: number; t: number } | null; max: { v: number; t: number } | null } {
  let min: { v: number; t: number } | null = null, max: { v: number; t: number } | null = null;
  for (const p of line) {
    if (p.v === null || p.lo === null || p.hi === null) continue;
    if (!min || p.lo < min.v) min = { v: p.lo, t: p.t };
    if (!max || p.hi > max.v) max = { v: p.hi, t: p.t };
  }
  return { min, max };
}

/* The y range to draw: every reading and, when the zone's limits are judged, its Min and Max, padded a little.
   Light never goes below 0. */
export function yRange(lines: Point[][], k: Metric, limits: number[]): [number, number] {
  const vals = [...lines.flat().flatMap((p) => (p.v === null ? [] : [p.v])), ...limits];
  if (!vals.length) return [0, 1];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || Math.max(Math.abs(hi) * 0.05, k === "vpd" ? 0.05 : 1);
  return [k === "light" ? Math.max(0, lo - pad) : lo - pad, hi + pad];
}

/* Round numbers to label the y axis with: steps of 1, 2 or 5 times a power of ten, about four of them, so the axis
   reads 0.6, 0.8, 1.0 and not 0.54, 0.76, 0.98. Each comes with the decimals its step needs. */
export function niceTicks(lo: number, hi: number, about = 4): { at: number[]; dp: number } {
  if (!(hi > lo)) return { at: [lo], dp: 0 };
  const raw = (hi - lo) / about, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
  const step = (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag, dp = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const at: number[] = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i++) at.push(Number((i * step).toFixed(dp)));
  return { at, dp };
}

/* The y axis numbers get a gutter only as wide as the widest of them, so a narrow axis (temperature) doesn't leave the
   left looking empty beside a plot that runs almost to the right edge. Both sides keep the same small inset, just enough
   that a hover dot at either end isn't cut off. Label widths are measured by the caller, which has the font. */
export const CHART_EDGE = 4, CHART_GAP = 6;
export function chartGutters(W: number, labelWidths: number[]): { L: number; R: number; PW: number } {
  const L = CHART_EDGE + Math.ceil(Math.max(0, ...labelWidths)) + CHART_GAP;
  return { L, R: CHART_EDGE, PW: W - L - CHART_EDGE };
}

/* Round clock times to label the x axis with: on the hour within a day, at midnight beyond, fewer on a narrow chart. */
export function timeTicks(from: number, to: number, hours: number, narrow: boolean): number[] {
  const stepH = hours <= 6 ? (narrow ? 2 : 1) : hours <= 24 ? (narrow ? 6 : 4) : hours <= 72 || !narrow ? 24 : 48;
  /* Counted back from the newest one, so today's midnight is always labelled, and stepped on the local clock, so a
     tick stays on the hour across a daylight saving change. */
  const d = new Date(to * 1000);
  d.setHours(stepH >= 24 ? 0 : Math.floor(d.getHours() / stepH) * stepH, 0, 0, 0);
  const out: number[] = [];
  for (let i = 0; i < 400 && d.getTime() / 1000 >= from; i++) {
    out.unshift(d.getTime() / 1000);
    d.setHours(d.getHours() - stepH);
  }
  return out;
}

/* Runs of buckets in one period, day or night, as [first, last] index pairs: limits change with the period, and the
   night runs are shaded. Times are minutes from midnight, local, wrap-safe like every day test here. */
export function periodRuns(points: Point[], dayAt: number, nightAt: number): { from: number; to: number; day: boolean }[] {
  const out: { from: number; to: number; day: boolean }[] = [];
  points.forEach((p, i) => {
    const d = new Date(p.t * 1000), day = isDay(dayAt, nightAt, d.getHours() * 60 + d.getMinutes());
    const last = out[out.length - 1];
    if (last && last.day === day) last.to = i;
    else out.push({ from: i, to: i, day });
  });
  return out;
}
export const nightRuns = (points: Point[], dayAt: number, nightAt: number): [number, number][] =>
  periodRuns(points, dayAt, nightAt).filter((r) => !r.day).map((r) => [r.from, r.to]);

/* The limits as they are now standing in for the whole range, which is all the chart had before the backend answered
   with their past, and what it draws when that answer is missing or dropped: flat at today's limits, switching with the
   zone's times as they are now, or no period at all for a zone following switches. */
export function limitsNow(points: Point[], bands: { day: (number | null)[] | null; night: (number | null)[] | null } | null, times: { dayAt: number; nightAt: number } | null): Limits {
  const t0 = points.length ? points[0].t : 0;
  const side = (b: (number | null)[] | null) => Object.fromEntries(SLOTS.map((s, i) => [s, [[t0, b?.[i] ?? null]]])) as Limits["day"];
  const period: Steps<DayNight | null> = times ? periodRuns(points, times.dayAt, times.nightAt).map((r) => [points[r.from].t, r.day ? "day" : "night"]) : [[t0, null]];
  return { day: side(bands?.day ?? null), night: side(bands?.night ?? null), period, knownFrom: null };
}

/* One stretch in which the period and all five limits in force hold, from t to end. vals are min, low, target, high and
   max, all null where day or night isn't known, since neither one's limits can be said to apply. */
export interface LimitStep {
  t: number;
  end: number;
  p: DayNight | null;
  vals: (number | null)[];
}
/* What a series held at t: its last step at or before t. Before its first step that is the first step's value, the value
   at the range's start, unless the backend dropped older steps to keep the series short; then it isn't known. */
function heldAt<V>(ser: Steps<V>, t: number, pos: { i: number }): V | null {
  while (pos.i + 1 < ser.length && ser[pos.i + 1][0] <= t) pos.i++;
  if (ser[pos.i][0] <= t || ser.length < MAX_LIMIT_STEPS) return ser[pos.i][1];
  return null;
}
/* The stretches from t0 to t1: one per change to the period or to any limit inside the range, with equal neighbours merged. */
export function limitSteps(lim: Limits, t0: number, t1: number): LimitStep[] {
  const limits = (["day", "night"] as const).flatMap((p) => SLOTS.map((s) => lim[p][s]));
  const cuts = [...new Set([lim.period, ...limits].flatMap((ser: Steps<unknown>) => ser.map(([t]) => t)).filter((t) => t > t0 && t < t1))].sort((a, b) => a - b);
  const pp = { i: 0 }, pos = limits.map(() => ({ i: 0 })), out: Omit<LimitStep, "end">[] = [];
  for (const t of [t0, ...cuts]) {
    const p = heldAt(lim.period, t, pp), cur = limits.map((ser, i) => heldAt(ser, t, pos[i]));
    const vals = SLOTS.map((_, j) => (p === null ? null : cur[(p === "day" ? 0 : 5) + j]));
    const last = out[out.length - 1];
    if (last && last.p === p && last.vals.every((v, j) => v === vals[j])) continue;
    out.push({ t, p, vals });
  }
  return out.map((st, i) => ({ ...st, end: i + 1 < out.length ? out[i + 1].t : t1 }));
}

/* Runs of stretches drawn without a break, each segment with its x span and the y values f gives it; f giving null
   breaks the run. Stretches narrower than half a pixel fold into the one before, so hundreds of changes over a week
   can't swell the path. */
export interface StepSeg { a: number; b: number; ys: number[] }
export function stepRuns(steps: LimitStep[], XT: (t: number) => number, f: (st: LimitStep) => number[] | null): StepSeg[][] {
  const runs: StepSeg[][] = [];
  let run: StepSeg[] | null = null;
  for (const st of steps) {
    const ys = f(st);
    if (!ys) { run = null; continue; }
    const seg = { a: XT(st.t), b: XT(st.end), ys }, last = run && run[run.length - 1];
    if (!run || !last) runs.push((run = [seg]));
    else if (last.ys.every((y, i) => y === ys[i]) || seg.b - seg.a < 0.5) last.b = seg.b;
    else run.push(seg);
  }
  return runs;
}
const n2 = (v: number) => +v.toFixed(2);
/* A step line along each run's first y, and a filled step band between its first and second. */
export const stepLine = (runs: StepSeg[][]): string =>
  runs.map((r) => `M${n2(r[0].a)} ${n2(r[0].ys[0])}` + r.map((g, i) => `${i && g.ys[0] !== r[i - 1].ys[0] ? `V${n2(g.ys[0])}` : ""}H${n2(g.b)}`).join("")).join("");
export const stepArea = (runs: StepSeg[][]): string =>
  runs
    .map((r) => stepLine([r]) + `V${n2(r[r.length - 1].ys[1])}` + [...r].reverse().map((g, i, all) => `${i && g.ys[1] !== all[i - 1].ys[1] ? `V${n2(g.ys[1])}` : ""}H${n2(g.a)}`).join("") + "Z")
    .join("");

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
/* A time in words a glance takes in: the clock within a day, the weekday and clock beyond. */
export function whenWords(t: number, hours: number): string {
  const d = new Date(t * 1000);
  return hours <= 24 ? hhmm(d) : `${DOW[d.getDay()]} ${hhmm(d)}`;
}
export function tickWords(t: number, hours: number): string {
  const d = new Date(t * 1000);
  return hours <= 24 ? hhmm(d) : `${d.getDate()} ${MON[d.getMonth()]}`;
}

/* Said when Home Assistant keeps less than the range asked for, so a short line isn't mistaken for a quiet one. */
export function keptNote(h: History, hours: number): string {
  const firsts = Object.values(h.series).map((s) => s.first).filter((x): x is number => x !== null);
  if (!firsts.length) return "Home Assistant has no recorded readings for this range.";
  const first = Math.min(...firsts);
  if (first <= h.start + h.step) return "";
  const held = (h.end - first) / 3600, d = new Date(first * 1000);
  const span = held >= 48 ? `${Math.floor(held / 24)} days` : held >= 1 ? `${Math.floor(held)} hours` : "under an hour";
  return `Home Assistant has kept ${span} of these readings, back to ${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]} ${hhmm(d)}, of the ${hours} hours asked for.`;
}
