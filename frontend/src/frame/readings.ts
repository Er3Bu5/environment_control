/* Live readings, as the plan's accuracy rules have them. A dead sensor is never a number: unknown, unavailable or
   anything that isn't one reads as no data, is left out of every combined reading and is named. A reading that hasn't
   updated for a while is stale and treated the same way, so an ESP that stops polling while it stays connected can't
   pass an old number off as the zone's. One function combines a zone's readings, so Overview, a zone's tiles and later
   its charts can never disagree. */
import type { Method } from "./mapping";

export interface HaState {
  state: string;
  attributes: Record<string, unknown>;
  at: string | null;
  /* Who made the last change, as the host reads HA's context: a person, an automation or the device itself. */
  by?: "user" | "automation" | "device";
}

/* The boards report every 10 seconds; one silent for this long has stopped, whatever it last said. */
export const STALE_MS = 10 * 60 * 1000;

export type Metric = "temperature" | "humidity" | "vpd" | "light";
export const METRIC = {
  temperature: { label: "Temperature", short: "Temp", unit: "°C", dp: 1 },
  humidity: { label: "Humidity", short: "RH", unit: "%", dp: 1 },
  vpd: { label: "VPD", short: "VPD", unit: "kPa", dp: 2 },
  light: { label: "Light", short: "Light", unit: "lx", dp: 0 },
} as const;

export type Health = "ok" | "dead" | "stale";

export function readState(raw: unknown): HaState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.state !== "string") return null;
  const attributes = typeof r.attributes === "object" && r.attributes !== null && !Array.isArray(r.attributes) ? (r.attributes as Record<string, unknown>) : {};
  const by = r.by === "user" || r.by === "automation" || r.by === "device" ? r.by : undefined;
  return { state: r.state, attributes, at: typeof r.at === "string" ? r.at : null, ...(by ? { by } : {}) };
}

/* A number from a state, or null for anything that isn't one. */
export function numberOf(st: HaState | null | undefined): number | null {
  if (!st || st.state.trim() === "") return null;
  const x = Number(st.state);
  return Number.isFinite(x) ? x : null;
}

export function healthOf(st: HaState | null | undefined, now: number): Health {
  if (numberOf(st) === null) return "dead";
  if (st?.at && now - Date.parse(st.at) > STALE_MS) return "stale";
  return "ok";
}

/* Leaf VPD by Tetens, the same sum the boards use. */
const svp = (t: number) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3));
export const calcVpd = (t: number, rh: number, leafOffset: number) => svp(t + leafOffset) - (rh / 100) * svp(t);
/* The same from a sensor's readings, or null where the formula has no answer: it divides by nothing at -237.3 °C and
   grows past any number just below. Only a failing sensor reports such a temperature. climate.py's `calc_vpd` agrees. */
export function readVpd(t: number, rh: number, leafOffset: number): number | null {
  if (Math.min(t, t + leafOffset) + 237.3 <= 0) return null;
  const v = calcVpd(t, rh, leafOffset);
  return Number.isFinite(v) ? v : null;
}

export interface SensorReading {
  id: string;
  name: string;
  counted: boolean;
  health: Health;
  values: Partial<Record<Metric, number | null>>;
  /* What it maps, so a reading it was never set up to give isn't taken for a missing one. */
  reads: Metric[];
  at: string | null;
}

export interface StoredSensor {
  id: string;
  name: string;
  kind: "env" | "soil";
  entities: Partial<Record<string, string>>;
  leafEntity?: string;
  leafUnused?: boolean;
  leaf?: number;
  avg: boolean;
}

/* A sensor's offset: what its board reports, or the one kept in Environment Control, 0 until either is set. */
export function leafOf(s: StoredSensor, states: Record<string, HaState>): number {
  if (s.leafEntity && !s.leafUnused) {
    const live = numberOf(states[s.leafEntity]);
    if (live !== null) return live;
  }
  return typeof s.leaf === "number" ? s.leaf : 0;
}

/* One environment sensor's readings. Its health is its temperature and humidity's, the two everything else rests on;
   VPD comes from its own VPD entity where it has one, and otherwise from its temperature, humidity and offset. */
export function readSensor(s: StoredSensor, states: Record<string, HaState>, now: number): SensorReading {
  const st = (k: string) => (s.entities[k] ? states[s.entities[k] as string] : undefined);
  const core = (["temperature", "humidity"] as const).filter((k) => s.entities[k]);
  const healths = core.map((k) => healthOf(st(k), now));
  const health: Health = healths.includes("dead") ? "dead" : healths.includes("stale") ? "stale" : core.length ? "ok" : healthOf(st("light") ?? st("vpd"), now);
  const usable = (k: Metric) => (s.entities[k] && healthOf(st(k), now) === "ok" ? numberOf(st(k)) : null);
  const t = usable("temperature"), h = usable("humidity");
  const vpd = s.entities.vpd ? usable("vpd") : t !== null && h !== null ? readVpd(t, h, leafOf(s, states)) : null;
  const ats = ["temperature", "humidity", "vpd", "light"].map((k) => st(k)?.at).filter((x): x is string => !!x).sort();
  return {
    id: s.id,
    name: s.name,
    counted: s.avg,
    health,
    values: { temperature: t, humidity: h, vpd, light: usable("light") },
    reads: (["temperature", "humidity", "vpd", "light"] as Metric[]).filter((k) => !!s.entities[k] || (k === "vpd" && !!s.entities.temperature && !!s.entities.humidity)),
    at: ats.length ? ats[ats.length - 1] : null,
  };
}

export function combine(method: Method, xs: number[]): number | null {
  if (!xs.length) return null;
  if (method === "highest") return Math.max(...xs);
  if (method === "lowest") return Math.min(...xs);
  if (method === "median") {
    const s = [...xs].sort((a, b) => a - b), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export interface ZoneReading {
  value: number | null;
  method: Method;
  used: SensorReading[];
  /* Counted sensors with no usable reading for this metric, named rather than averaged in as 0. */
  missing: SensorReading[];
  /* Sensors left out by choice. */
  notCounted: SensorReading[];
}

export function zoneReading(sensors: SensorReading[], k: Metric, method: Method): ZoneReading {
  const has = (s: SensorReading) => s.values[k] !== null && s.values[k] !== undefined;
  const counted = sensors.filter((s) => s.counted);
  const used = counted.filter(has);
  return {
    value: combine(method, used.map((s) => s.values[k] as number)),
    method,
    used,
    missing: counted.filter((s) => !has(s)),
    notCounted: sensors.filter((s) => !s.counted && has(s)),
  };
}

export const fmt = (k: Metric, v: number | null | undefined) =>
  v === null || v === undefined ? "--" : k === "light" ? Math.round(v).toLocaleString() : v.toFixed(METRIC[k].dp);

/* How long ago, in words a glance takes in. */
export function ago(at: string | null, now: number): string {
  if (!at) return "never reported";
  const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  if (s < 60) return `reported ${s} second${s === 1 ? "" : "s"} ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `reported ${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `reported ${h} hour${h === 1 ? "" : "s"} ago` : `reported ${Math.round(h / 24)} days ago`;
}

/* Wrap-safe: a photoperiod can cross midnight, as the veg's 16:00 to 10:00 does. Minutes from midnight. */
export function isDay(dayAt: number, nightAt: number, minute: number): boolean {
  const t = ((minute % 1440) + 1440) % 1440;
  return dayAt < nightAt ? t >= dayAt && t < nightAt : t >= dayAt || t < nightAt;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/* A zone's sensors as stored, read field by field. */
export function sensorsOf(z: Record<string, unknown> | undefined): StoredSensor[] {
  return (Array.isArray(z?.sensors) ? z.sensors.filter(isObj) : [])
    .filter((s) => typeof s.id === "string")
    .map((s) => ({
      id: s.id as string,
      name: typeof s.name === "string" ? s.name : (s.id as string),
      kind: s.kind === "soil" ? ("soil" as const) : ("env" as const),
      entities: isObj(s.entities) ? (Object.fromEntries(Object.entries(s.entities).filter(([, v]) => typeof v === "string")) as Record<string, string>) : {},
      ...(typeof s.leafEntity === "string" ? { leafEntity: s.leafEntity } : {}),
      ...(s.leafUnused === true ? { leafUnused: true } : {}),
      ...(typeof s.leaf === "number" ? { leaf: s.leaf } : {}),
      avg: s.avg !== false,
    }));
}

/* No light sensor is not darkness: a zone whose sensors map no light entity has no light reading at all, so nothing
   about light is drawn or judged for it. A light sensor that's offline is different and still shows as no data, and a
   zone with no sensors yet keeps its empty light card beside its other empty tiles, as does one whose sensors map
   nothing yet, which says nothing about what they can read. */
export function noLightSensor(sensors: StoredSensor[]): boolean {
  const env = sensors.filter((s) => s.kind === "env" && Object.keys(s.entities).length);
  return env.length > 0 && !env.some((s) => !!s.entities.light);
}

/* The graphs a zone's History offers, and the one it opens on: a zone set to open on Light has no Light graph once it
   has no light sensor, so it opens on Temperature. */
export const historyMetrics = (noLight: boolean): Metric[] => (["temperature", "humidity", "vpd", "light"] as Metric[]).filter((k) => k !== "light" || !noLight);
export const opensOn = (noLight: boolean, k: Metric): Metric => (historyMetrics(noLight).includes(k) ? k : "temperature");

/* A zone's limits for one period and metric: Min, Low, Target, High, Max, as stored. */
export function bandsOf(z: Record<string, unknown> | undefined, period: "day" | "night", k: Metric): (number | null)[] | null {
  const b = isObj(z?.bands) && isObj(z.bands[period]) ? (z.bands[period] as Record<string, unknown>)[k] : null;
  return Array.isArray(b) && b.length === 5 && b.every((x) => x === null || typeof x === "number") ? (b as (number | null)[]) : null;
}

export type BandState = "ok" | "low" | "high" | "critlow" | "crithigh" | "dead" | "unset";
export const BAND_WORDS: Record<BandState, string> = { ok: "Ideal", low: "Low", high: "High", critlow: "Critical", crithigh: "Critical", dead: "No data", unset: "No targets yet" };

/* Green between Low and High, grey to Min and Max where devices ramp up, red beyond. Only judged once Targets is
   confirmed: a new zone's limits are all 0, and judging against them would only cry critical. */
export function bandState(band: (number | null)[] | null, v: number | null, judged: boolean): BandState {
  if (!judged || !band) return "unset";
  if (v === null) return "dead";
  const [mn, lo, , hi, mx] = band.map((x) => x ?? 0);
  return v < mn ? "critlow" : v > mx ? "crithigh" : v < lo ? "low" : v > hi ? "high" : "ok";
}

/* The zone's dot is read off the same judgement as its rows' pills, so the two can't disagree, but it also judges each
   sensor counted in the zone's reading on its own: the stakeholder wants one sensor out of bounds to show even when the
   zone's combined figure is fine, and a reading that should be there and isn't to keep the zone off green (#191). A
   missing reading is red like a critical one (#232): the boards report on a timer, so one that has stopped is a board
   down and the zone is flying blind. The words still tell the two apart. A zone whose targets aren't set, or whose day
   or night can't be told, isn't judged at all, so it is the only grey. */
export type ZoneState = "crit" | "dead" | "warn" | "ok" | "unset";
export const ZONE_WORDS: Record<ZoneState, string> = { crit: "Critical", dead: "No data", warn: "Outside ideal zone", ok: "Ideal", unset: "No targets yet" };
export const JUDGED = ["temperature", "humidity", "vpd"] as const;
export type Judged = (typeof JUDGED)[number];
/* Overview's banner wording for one sensor's problem. */
export const ISSUE: Partial<Record<BandState, string>> = { low: "low", high: "high", critlow: "critical low", crithigh: "critical high", dead: "no data" };
const STATE_TEST: Record<"crit" | "dead" | "warn", (x: BandState) => boolean> = {
  crit: (x) => x === "critlow" || x === "crithigh",
  dead: (x) => x === "dead",
  warn: (x) => x === "low" || x === "high",
};
const WORST_FIRST = ["crit", "dead", "warn"] as const;
/* A problem Overview's banners list, and whether it goes under Critical. */
export const isProblem = (x: BandState) => WORST_FIRST.some((c) => STATE_TEST[c](x));
export const isRed = (x: BandState) => STATE_TEST.crit(x) || STATE_TEST.dead(x);
/* A sensor's problem that the zone's combined figure already has, or has worse the same way, is the zone's one problem. */
const COVERS: Partial<Record<BandState, BandState[]>> = { critlow: ["critlow", "low"], crithigh: ["crithigh", "high"], low: ["low"], high: ["high"], dead: ["dead"] };
const readingWord = (k: Judged) => (k === "vpd" ? METRIC.vpd.label : METRIC[k].label.toLowerCase());
const andWords = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export interface Cause {
  k: Judged;
  state: BandState;
  /* Null for the zone's combined figure. */
  sensor: SensorReading | null;
}
export interface ZoneVerdict {
  state: ZoneState;
  words: string;
  /* The combined figure's state for every judged reading, then each counted sensor's own problem the combined one
     doesn't already have, in the order Overview's banners list them. */
  causes: Cause[];
}

/* limits is the zone's stored limits with live helper values in; period is null when day or night can't be told, and
   then nothing is judged, as with the pills. */
export function zoneVerdict(sensors: SensorReading[], method: Method, limits: Record<string, unknown> | undefined, period: "day" | "night" | null, judged: boolean): ZoneVerdict {
  const band = (k: Judged) => (period ? bandsOf(limits, period, k) : null);
  const rows = JUDGED.map((k) => ({ k, value: zoneReading(sensors, k, method).value })).map(({ k, value }) => bandState(band(k), value, judged));
  /* A sensor left out of the zone's reading by choice isn't judged, nor is a reading it doesn't map. */
  const own = sensors.filter((s) => s.counted).map((s) => ({ s, st: JUDGED.map((k) => (s.reads.includes(k) ? bandState(band(k), s.values[k] ?? null, judged) : null)) }));
  const causes = JUDGED.flatMap((k, i): Cause[] => [
    { k, state: rows[i], sensor: null },
    ...own.flatMap(({ s, st }) => (st[i] && !(COVERS[rows[i]] ?? []).includes(st[i] as BandState) ? [{ k, state: st[i] as BandState, sensor: s }] : [])),
  ]);
  const all = [...rows, ...own.flatMap(({ st }) => st.filter((x): x is BandState => x !== null))];
  const found = WORST_FIRST.find((c) => all.some(STATE_TEST[c]));
  const state: ZoneState = found ?? (all.every((x) => x === "ok") ? "ok" : "unset");
  const word = ZONE_WORDS[state];
  /* The rows already show a cause on the zone's combined figures; one that only a single sensor has would leave the dot unexplained. */
  if (!found || rows.some(STATE_TEST[found])) return { state, words: word, causes };
  const parts = own
    .map(({ s, st }) => ({ s, ks: JUDGED.filter((_, i) => st[i] !== null && STATE_TEST[found](st[i] as BandState)) }))
    .filter(({ ks }) => ks.length)
    .map(({ s, ks }) => (found === "dead" && ks.length === judgedReads(s) ? s.name : `${s.name} ${andWords(ks.map(readingWord))}`));
  return { state, words: `${word}: ${parts.length > 2 ? `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more` : parts.join(", ")}`, causes };
}
const judgedReads = (s: SensorReading) => JUDGED.filter((k) => s.reads.includes(k)).length;
