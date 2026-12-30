/* What the host sends the frame, checked before use. The host is trusted, but a message that isn't the right shape is
   dropped rather than half-used, so a host bug shows as nothing happening instead of a broken page. */
import { JUDGED, type Judged } from "./readings";

export interface Theme {
  appearance: "ha" | "light" | "dark";
  mode: "light" | "dark";
  colors: Record<string, string>;
}
/* Settings for the whole room rather than one zone: so far only the number helper every alert's repeat rate comes from. */
export interface Room {
  alertRepeat?: string;
}
/* room is left out when the host sent none, and a save then sends none either, so the host keeps what's stored rather
   than taking an empty room as an unlink. */
export interface Stored {
  revision: number;
  zones: unknown[];
  devices: unknown[];
  room?: Room;
}
export type LinkKind = "ethernet" | "wifi" | "zigbee" | "zwave" | "thread" | "bluetooth" | "derived" | "unknown";
export type PathKind = "local" | "cloud" | "derived" | "unknown";
export interface CatalogEntity {
  entity_id: string;
  name: string;
  domain: string;
  device_class: string | null;
  unit: string | null;
  state: string | null;
  category: string | null;
  area: string | null;
  /* A number's own limits, so Sensor Calibration can hold a value to them before the number is linked. */
  min?: number;
  max?: number;
  step?: number;
  /* A date and time helper's: lights on and off take a time-only one. */
  has_date?: boolean;
  has_time?: boolean;
}
export interface CatalogDevice {
  id: string;
  name: string;
  area: string | null;
  manufacturer: string | null;
  model: string | null;
  integration: string;
  family: string;
  link: LinkKind;
  path: PathKind;
  hub: string | null;
  entities: CatalogEntity[];
}
/* An automation as Link automations lists it: only its name, area, whether it's on and when it last ran. */
export interface CatalogAutomation {
  entity_id: string;
  name: string;
  state: string | null;
  area: string | null;
  last_triggered: string | null;
}
export interface Catalog {
  devices: CatalogDevice[];
  entities: (CatalogEntity & { integration: string; family: string })[];
  automations: CatalogAutomation[];
}
/* A chart's readings as the backend buckets them: per entity, each bucket's mean, low and high, or null where there
   was no live reading. */
export type Bucket = [number, number, number] | null;
export interface History {
  start: number;
  end: number;
  step: number;
  series: Record<string, { first: number | null; values: Bucket[] }>;
  /* Present when the chart named a zone and a reading: that zone's limits over the same range (#148). */
  limits?: Limits;
}
/* A zone's limits over a range, as the backend steps them: each limit's value at the start and then at each change,
   day and night apiece, and which of the two was in force. Times in seconds. A period of null is a source following
   switches while none of them reports. Before `knownFrom` the stored limits weren't recorded and are assumed. */
export type Slot = "min" | "low" | "target" | "high" | "max";
export type DayNight = "day" | "night";
export type Steps<V> = [number, V][];
export interface Limits {
  day: Record<Slot, Steps<number | null>>;
  night: Record<Slot, Steps<number | null>>;
  period: Steps<DayNight | null>;
  knownFrom: number | null;
}
/* A page of a zone's Activity as the host passes it on: newest first, times in seconds. `more` means this page stopped
   at the backend's row limit and the rest of the same span is read with `nextEnd` as its end. */
/* Where a climate row says the zone's reading went: back in its ideal zone, outside it, or critical. */
export const CLIMATE_LEVELS = ["ok", "low", "high", "critlow", "crithigh"] as const;
export type ClimateLevel = (typeof CLIMATE_LEVELS)[number];
export interface ActTrigger {
  kind: string;
  name: string;
}
export interface ActCause {
  type: string;
  name: string;
  entity: string;
  trigger: ActTrigger | null;
}
export type ActEntry =
  | { kind: "device" | "automation"; when: number; entity: string; name: string; state: string; cause: ActCause }
  | { kind: "run"; when: number; entity: string; name: string; trigger: ActTrigger; count: number; first: number; last: number }
  | { kind: "sensor"; when: number; sensor: string; name: string; reading: string; state: string; cause: ActCause }
  | { kind: "climate"; when: number; metric: Judged; level: ClimateLevel; value: number };
export interface ActivityPage {
  start: number;
  end: number;
  earliest: number | null;
  more: boolean;
  nextEnd: number | null;
  entries: ActEntry[];
}
export type HostMessage =
  | ({ type: "init"; states: Record<string, unknown>; theme: Theme; narrow: boolean } & Stored)
  | ({ type: "config" } & Stored)
  | { type: "states"; states: Record<string, unknown> }
  | { type: "theme"; theme: Theme }
  | { type: "narrow"; narrow: boolean }
  /* The back gesture or button, which the host hears and the frame can't. */
  | { type: "back" }
  /* An automation's call went to Home Assistant, a person having said yes first if the host had to ask. */
  | { type: "sent"; req: number }
  | { type: "result"; req: number; ok: boolean; error?: string; code?: string; catalog?: Catalog; stored?: Stored; history?: History; activity?: ActivityPage };

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|[a-z]{3,20})$/i;
const COLOR_KEYS = ["primary", "bg", "card", "tile", "fg", "muted", "line"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function readTheme(t: unknown): Theme | null {
  if (!isObj(t) || !["ha", "light", "dark"].includes(t.appearance as string) || !["light", "dark"].includes(t.mode as string)) return null;
  const colors: Record<string, string> = {};
  /* Checked again here: a colour lands in a style property, so only a plain colour gets through. */
  if (isObj(t.colors)) for (const k of COLOR_KEYS) if (typeof t.colors[k] === "string" && COLOR.test(t.colors[k] as string)) colors[k] = t.colors[k] as string;
  return { appearance: t.appearance as Theme["appearance"], mode: t.mode as Theme["mode"], colors };
}

const LINKS: readonly LinkKind[] = ["ethernet", "wifi", "zigbee", "zwave", "thread", "bluetooth", "derived", "unknown"];
const PATHS: readonly PathKind[] = ["local", "cloud", "derived", "unknown"];
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const ENTITY_ID = /^[a-z_]+\.[a-z0-9_]+$/;
export const AUTOMATION_ID = /^automation\.[a-z0-9_]{1,200}$/;
export const NUMBER_HELPER_ID = /^input_number\.[a-z0-9_]{1,200}$/;

function readEntity(e: unknown): CatalogEntity | null {
  if (!isObj(e) || typeof e.entity_id !== "string" || !ENTITY_ID.test(e.entity_id) || typeof e.domain !== "string") return null;
  return {
    entity_id: e.entity_id,
    name: str(e.name) ?? e.entity_id,
    domain: e.domain,
    device_class: str(e.device_class),
    unit: str(e.unit),
    state: str(e.state),
    category: str(e.category),
    area: str(e.area),
    ...Object.fromEntries((["min", "max", "step"] as const).filter((k) => typeof e[k] === "number" && Number.isFinite(e[k])).map((k) => [k, e[k] as number])),
    ...Object.fromEntries((["has_date", "has_time"] as const).filter((k) => typeof e[k] === "boolean").map((k) => [k, e[k] as boolean])),
  };
}

/* An item that isn't the right shape is left out on its own, so one odd device doesn't hide the rest. A link or path
   this frame doesn't know reads as unknown, never as a guess. */
export function readCatalog(c: unknown): Catalog | null {
  if (!isObj(c) || !Array.isArray(c.devices) || !Array.isArray(c.entities)) return null;
  const devices: CatalogDevice[] = [];
  for (const d of c.devices) {
    if (!isObj(d) || typeof d.id !== "string" || typeof d.name !== "string" || !Array.isArray(d.entities)) continue;
    devices.push({
      id: d.id,
      name: d.name,
      area: str(d.area),
      manufacturer: str(d.manufacturer),
      model: str(d.model),
      integration: str(d.integration) ?? "",
      family: str(d.family) ?? str(d.integration) ?? "",
      link: LINKS.includes(d.link as LinkKind) ? (d.link as LinkKind) : "unknown",
      path: PATHS.includes(d.path as PathKind) ? (d.path as PathKind) : "unknown",
      hub: str(d.hub),
      entities: d.entities.map(readEntity).filter((e): e is CatalogEntity => e !== null),
    });
  }
  const entities: Catalog["entities"] = [];
  for (const e of c.entities) {
    const read = readEntity(e);
    if (read && isObj(e)) entities.push({ ...read, integration: str(e.integration) ?? "", family: str(e.family) ?? "" });
  }
  /* A list that isn't one leaves only Link automations empty: devices and helpers are still worth having. */
  const automations: CatalogAutomation[] = [];
  for (const a of Array.isArray(c.automations) ? c.automations : []) {
    if (!isObj(a) || typeof a.entity_id !== "string" || !AUTOMATION_ID.test(a.entity_id)) continue;
    const ran = str(a.last_triggered);
    automations.push({ entity_id: a.entity_id, name: str(a.name) ?? a.entity_id, state: str(a.state), area: str(a.area), last_triggered: ran !== null && Number.isFinite(Date.parse(ran)) ? ran : null });
  }
  return { devices, entities, automations };
}

/* A room that isn't an object drops the whole message, as zones that aren't a list do. Inside it each setting is read on
   its own, and one that isn't the right shape is left out. */
function readRoom(r: unknown): Room | null {
  if (!isObj(r)) return null;
  return typeof r.alertRepeat === "string" && NUMBER_HELPER_ID.test(r.alertRepeat) ? { alertRepeat: r.alertRepeat } : {};
}

function readStored(m: Record<string, unknown>): Stored | null {
  if (!Number.isInteger(m.revision) || !Array.isArray(m.zones) || !Array.isArray(m.devices)) return null;
  if (!("room" in m)) return { revision: m.revision as number, zones: m.zones, devices: m.devices };
  const room = readRoom(m.room);
  return room ? { revision: m.revision as number, zones: m.zones, devices: m.devices, room } : null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/* Checked bucket by bucket: anything that isn't three numbers is no data, never a guess. Every series must have one
   bucket per step, or the whole answer is dropped rather than drawn against the wrong times. */
export function readHistory(h: unknown): History | null {
  if (!isObj(h) || !finite(h.start) || !finite(h.end) || !finite(h.step) || h.step <= 0 || h.end <= h.start || !isObj(h.series)) return null;
  const n = Math.round((h.end - h.start) / h.step);
  if (n < 1 || n > 1000) return null;
  const series: History["series"] = {};
  for (const [entity, raw] of Object.entries(h.series)) {
    if (!ENTITY_ID.test(entity) || !isObj(raw) || !Array.isArray(raw.values) || raw.values.length !== n) return null;
    const values = raw.values.map((b): Bucket => (Array.isArray(b) && b.length === 3 && b.every(finite) ? [b[0], b[1], b[2]] : null));
    series[entity] = { first: finite(raw.first) ? raw.first : null, values };
  }
  const limits = readLimits(h.limits);
  return { start: h.start, end: h.end, step: h.step, series, ...(limits ? { limits } : {}) };
}

export const SLOTS: readonly Slot[] = ["min", "low", "target", "high", "max"];
/* The backend keeps at most this many steps a series, dropping the oldest. */
export const MAX_LIMIT_STEPS = 200;
/* Anything off the backend's shape drops the limits whole, and the chart draws the limits as they are now instead. */
export function readLimits(l: unknown): Limits | null {
  const steps = <V>(ser: unknown, ok: (v: unknown) => v is V): Steps<V> | null =>
    Array.isArray(ser) && ser.length >= 1 && ser.length <= MAX_LIMIT_STEPS &&
    ser.every((x, i) => Array.isArray(x) && x.length === 2 && finite(x[0]) && (i === 0 || x[0] >= (ser[i - 1] as number[])[0]) && ok(x[1]))
      ? ser.map((x) => [x[0], x[1]] as [number, V])
      : null;
  const value = (v: unknown): v is number | null => v === null || finite(v);
  const period = (v: unknown): v is DayNight | null => v === null || v === "day" || v === "night";
  if (!isObj(l) || !(l.known_from === null || finite(l.known_from))) return null;
  const side = (raw: unknown): Record<Slot, Steps<number | null>> | null => {
    if (!isObj(raw)) return null;
    const out: Partial<Record<Slot, Steps<number | null>>> = {};
    for (const s of SLOTS) {
      const got = steps(raw[s], value);
      if (!got) return null;
      out[s] = got;
    }
    return out as Record<Slot, Steps<number | null>>;
  };
  const day = side(l.day), night = side(l.night), p = steps(l.period, period);
  return day && night && p ? { day, night, period: p, knownFrom: l.known_from as number | null } : null;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const readTrigger = (t: unknown): ActTrigger => (isObj(t) ? { kind: text(t.kind), name: text(t.name) } : { kind: "", name: "" });
const readCause = (c: unknown): ActCause =>
  isObj(c) ? { type: text(c.type), name: text(c.name), entity: text(c.entity), trigger: isObj(c.trigger) ? readTrigger(c.trigger) : null } : { type: "", name: "", entity: "", trigger: null };

function readEntry(e: unknown): ActEntry | null {
  if (!isObj(e) || !finite(e.when)) return null;
  if (e.kind === "device" || e.kind === "automation") return { kind: e.kind, when: e.when, entity: text(e.entity), name: text(e.name), state: text(e.state), cause: readCause(e.cause) };
  if (e.kind === "run") {
    const count = finite(e.count) && e.count >= 1 ? Math.floor(e.count) : 1;
    return { kind: "run", when: e.when, entity: text(e.entity), name: text(e.name), trigger: readTrigger(e.trigger), count, first: finite(e.first) ? e.first : e.when, last: finite(e.last) ? e.last : e.when };
  }
  if (e.kind === "sensor") return { kind: "sensor", when: e.when, sensor: text(e.sensor), name: text(e.name), reading: text(e.reading), state: text(e.state), cause: readCause(e.cause) };
  /* Its words are built from these, so a row with any of them unknown is left out rather than worded as a guess. */
  if (e.kind === "climate") {
    const metric = JUDGED.find((k) => k === e.metric), level = CLIMATE_LEVELS.find((l) => l === e.level);
    return metric && level && finite(e.value) ? { kind: "climate", when: e.when, metric, level, value: e.value } : null;
  }
  return null;
}

/* Entry by entry: one this panel can't read is left out rather than drawn as a guess, and the page still shows. */
export function readActivity(a: unknown): ActivityPage | null {
  if (!isObj(a) || !finite(a.start) || !finite(a.end) || !Array.isArray(a.entries)) return null;
  const entries = a.entries.map(readEntry).filter((e): e is ActEntry => e !== null);
  return { start: a.start, end: a.end, earliest: finite(a.earliest) ? a.earliest : null, more: a.more === true, nextEnd: finite(a.next_end) ? a.next_end : null, entries };
}

export function readHostMessage(data: unknown): HostMessage | null {
  if (!isObj(data) || data.v !== 1 || typeof data.type !== "string") return null;
  switch (data.type) {
    case "init": {
      const stored = readStored(data), theme = readTheme(data.theme);
      return stored && theme && isObj(data.states) ? { type: "init", ...stored, states: data.states, theme, narrow: data.narrow === true } : null;
    }
    case "config": {
      const stored = readStored(data);
      return stored ? { type: "config", ...stored } : null;
    }
    case "states":
      return isObj(data.states) ? { type: "states", states: data.states } : null;
    case "theme": {
      const theme = readTheme(data.theme);
      return theme ? { type: "theme", theme } : null;
    }
    case "narrow":
      return typeof data.narrow === "boolean" ? { type: "narrow", narrow: data.narrow } : null;
    case "back":
      return { type: "back" };
    case "sent":
      return Number.isInteger(data.req) ? { type: "sent", req: data.req as number } : null;
    case "result": {
      if (!Number.isInteger(data.req) || typeof data.ok !== "boolean") return null;
      const catalog = "catalog" in data ? readCatalog(data.catalog) : undefined;
      /* A save answers with what the backend stored, which replaces the frame's copy. */
      const stored = "revision" in data ? readStored(data) : null;
      const history = "history" in data ? readHistory(data.history) : null;
      const activity = "activity" in data ? readActivity(data.activity) : null;
      return {
        type: "result",
        req: data.req as number,
        ok: data.ok,
        ...(typeof data.error === "string" ? { error: data.error } : {}),
        ...(typeof data.code === "string" ? { code: data.code } : {}),
        ...(catalog ? { catalog } : {}),
        ...(stored ? { stored } : {}),
        ...(history ? { history } : {}),
        ...(activity ? { activity } : {}),
      };
    }
    default:
      return null;
  }
}
