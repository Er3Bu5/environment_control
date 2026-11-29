/* Activity: what a zone's devices, automations and sensors did, as the backend reads it from Home Assistant's logbook, a
   local day at a time, worded as the design mock words it. Pure: main.ts holds what has been read and asks the host,
   and activity-view.ts draws it. */
import { GROUP, suggestGroup } from "./automations";
import type { IconName } from "./icons";
import { look } from "./map-view";
import { SLOT_NAME } from "./mapping";
import type { ActCause, ActEntry, ActTrigger, ClimateLevel } from "./messages";
import type { AutomationGroup } from "./model";
import { METRIC } from "./readings";

/* Lights and devices are told apart by the panel's own device type, not by the entity's domain: a light plug is a switch. */
export const ACT_KIND = {
  device: { icon: "plug", c: "var(--primary)", label: "Devices" },
  lights: { icon: "sun", c: "var(--sun)", label: "Lights" },
  automation: { icon: "clock", c: "var(--muted)", label: "Automations" },
  climate: { icon: "gauge", c: "var(--vpd)", label: "Climate" },
  sensor: { icon: "thermo", c: "var(--dead)", label: "Sensors" },
} as const satisfies Record<string, { icon: IconName; c: string; label: string }>;
export type ActKind = keyof typeof ACT_KIND;
export type ActChip = "all" | ActKind;
export const ACT_CHIPS: ActChip[] = ["all", ...(Object.keys(ACT_KIND) as ActKind[])];

/* What the dialog needs to know of the zone: a device by its entity, from the panel's own setup, and an automation the
   zone (or its parent) links, under the panel's name for it. A cause in the log that names no entity is matched on Home
   Assistant's name, which is all it carries. */
export interface ActContext {
  device: (entity: string) => { name: string; type: string } | undefined;
  link: (entity: string, haName: string) => { name: string; group: AutomationGroup } | undefined;
}

/* One local day as it has been read: its own bounds, asked for by the frame, and what came back. `more` means the last
   page stopped at the backend's row limit, and the rest of the day is read up to `nextEnd`. */
export interface ActDay {
  day: string;
  start: number;
  end: number;
  earliest: number | null;
  more: boolean;
  nextEnd: number | null;
  entries: ActEntry[];
  /* Where the latest page read for this day begins among its entries, so focus can go to what it added. */
  fresh: number;
}
/* A read the dialog is waiting for or failed on: a whole day, or the rest of one that was cut off. */
export interface ActWant {
  day: string;
  start: number;
  end: number;
  rest: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (t: number): string => {
  const d = new Date(t * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const dayDate = (day: string, plus = 0): Date => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + plus);
};
/* A local day runs midnight to midnight, which is 23 or 25 hours across a clock change, and the backend takes either. */
export function dayWant(day: string, rest = false): ActWant {
  return { day, start: dayDate(day).getTime() / 1000, end: dayDate(day, 1).getTime() / 1000, rest };
}
export const prevDay = (day: string): string => dayKey(dayDate(day, -1).getTime() / 1000);
export const atClock = (t: number): string => {
  const d = new Date(t * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export function longDate(t: number): string {
  const d = new Date(t * 1000);
  return `${d.toLocaleDateString("en-NZ", { weekday: "long" })} ${d.getDate()} ${d.toLocaleDateString("en-NZ", { month: "long" })}`;
}
export function dayHeading(day: string, nowMs: number): string {
  const back = Math.round((new Date(nowMs).setHours(0, 0, 0, 0) - dayDate(day).getTime()) / 864e5);
  return back === 0 ? "Today" : back === 1 ? "Yesterday" : longDate(dayDate(day).getTime() / 1000);
}
export const dayWords = (day: string, nowMs: number): string => {
  const h = dayHeading(day, nowMs);
  return h === "Today" || h === "Yesterday" ? h.toLowerCase() : h;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* A trigger as the logbook names it, in plain words. A state trigger names what it watched when the log says. */
const TRIGGER_WORDS: Record<string, string> = {
  time_pattern: "on a timer",
  time: "at a set time",
  homeassistant: "when Home Assistant started",
  sun: "at sunrise or sunset",
  template: "when a condition came true",
  event: "when an event arrived",
  webhook: "from a webhook",
  device: "from a device",
  mqtt: "from an MQTT message",
  calendar: "from a calendar",
  zone: "when someone came or went",
  action: "when started by hand",
};
export function triggerWords(t: ActTrigger | null): string {
  const k = t?.kind ?? "", n = t?.name ?? "";
  if (k === "state") return n ? `when ${n} changed` : "when a reading changed";
  if (k === "numeric_state") return n ? `when ${n} crossed a limit` : "when a reading crossed a limit";
  return Object.hasOwn(TRIGGER_WORDS, k) ? TRIGGER_WORDS[k] : "for a reason not recorded";
}
/* Who or what the log says caused a change. Never which app or screen: the log doesn't know. Where a schedule and a
   failsafe act in the same second the log credits whichever got there first, and this says what the log says. */
export function causeWords(ctx: ActContext, c: ActCause): string {
  if (c.type === "automation") return `By ${ctx.link(c.entity, c.name)?.name || c.name || "an automation"}, ${triggerWords(c.trigger)}`;
  if (c.type === "person") return `By ${c.name || "a person"}`;
  if (c.type === "startup") return "After a restart";
  if (c.type === "reconnect") return "Came back online";
  return "No cause recorded";
}

export function actKind(ctx: ActContext, e: ActEntry): ActKind {
  if (e.kind === "device") return ctx.device(e.entity)?.type === "Light" ? "lights" : "device";
  return e.kind === "run" ? "automation" : e.kind;
}
/* An alert re-fires on every update while its limit is breached, so its streak "fired". Anything else "ran". */
function runVerb(ctx: ActContext, e: ActEntry): string {
  const entity = "entity" in e ? e.entity : null;
  const g = ctx.link(entity ?? "", "")?.group ?? (entity === null ? null : suggestGroup(entity));
  return g && GROUP[g].chip === "alert" ? "fired" : "ran";
}
function actName(ctx: ActContext, e: ActEntry): string {
  if (e.kind === "climate") return METRIC[e.metric].label;
  if (e.kind === "sensor") return e.name || "A sensor";
  const named = e.kind === "device" ? ctx.device(e.entity)?.name : ctx.link(e.entity, "")?.name;
  return named || e.name || e.entity;
}
const STATE_WORDS: Record<string, string> = { on: "turned on", off: "turned off", unavailable: "went unavailable" };
const CLIMATE_WORDS: Record<ClimateLevel, string> = { ok: "back in ideal zone", low: "below ideal zone", high: "above ideal zone", critlow: "critical low", crithigh: "critical high" };
/* Which reading a sensor row is about, under the name the panel gives it everywhere else, mid-sentence: VPD and pwEC
   keep their capitals. All of them at once is the board itself dropping off, so it reads as the sensor. */
function readingWords(r: string): string {
  const n: string = Object.hasOwn(SLOT_NAME, r) ? SLOT_NAME[r as keyof typeof SLOT_NAME] : "";
  if (!n) return r.replace(/_/g, " ");
  return /^.[a-z]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n;
}
export function actText(ctx: ActContext, e: ActEntry): string {
  if (e.kind === "device") return `${actName(ctx, e)} ${Object.hasOwn(STATE_WORDS, e.state) ? STATE_WORDS[e.state] : e.state}`;
  if (e.kind === "automation") return `${actName(ctx, e)} switched ${e.state === "on" ? "on" : "off"}`;
  if (e.kind === "run") {
    const verb = runVerb(ctx, e);
    return e.count === 1 ? `${actName(ctx, e)} ${verb} at ${atClock(e.first)}` : `${actName(ctx, e)} ${verb} ${e.count.toLocaleString("en-NZ")} times, ${atClock(e.first)} to ${atClock(e.last)}`;
  }
  if (e.kind === "climate") {
    const m = METRIC[e.metric];
    return `${m.label} ${CLIMATE_WORDS[e.level]} at ${e.value.toFixed(m.dp)}${m.unit === "%" ? "%" : ` ${m.unit}`}`;
  }
  if (e.kind !== "sensor") return "";
  const which = e.reading && e.reading !== "all" ? ` ${readingWords(e.reading)}` : "";
  return `${actName(ctx, e)}${which} ${e.state === "back" ? "came back" : "stopped reporting"}`;
}
export function actSub(ctx: ActContext, e: ActEntry): string {
  if (e.kind === "run") return cap(triggerWords(e.trigger));
  if (e.kind === "sensor") return e.cause.type === "startup" ? causeWords(ctx, e.cause) : "";
  if (e.kind === "climate") return "";
  return causeWords(ctx, e.cause);
}
export const unavailable = (e: ActEntry) => e.kind === "device" && e.state === "unavailable";
/* A device row shows the icon the panel gives the device's type everywhere else, as the mock does, in its kind's colour. */
export function actIcon(ctx: ActContext, e: ActEntry, k: ActKind): { icon: IconName; c: string } {
  const own = e.kind === "device" ? look({ id: e.entity, name: "", kind: "device", pos: null, type: ctx.device(e.entity)?.type }).icon : ACT_KIND[k].icon;
  return { icon: own, c: unavailable(e) ? "var(--dead)" : ACT_KIND[k].c };
}

/* One action is often many entries in one second: lights on is every plug and controller at once. Device changes in the
   same second with the same cause are one row that opens to show its parts. `at` is each part's place in the day. */
export interface ActGroup {
  e: ActEntry;
  k: ActKind;
  parts: { e: ActEntry; k: ActKind; at: number }[];
}
export function actGroups(ctx: ActContext, entries: ActEntry[], chip: ActChip): ActGroup[] {
  const out: ActGroup[] = [];
  entries.forEach((e, at) => {
    const k = actKind(ctx, e);
    if (chip !== "all" && k !== chip) return;
    const last = out[out.length - 1];
    const same = last && e.kind === "device" && last.e.kind === "device" && Math.floor(last.e.when) === Math.floor(e.when) && JSON.stringify(last.e.cause) === JSON.stringify(e.cause);
    if (same) last.parts.push({ e, k, at });
    else out.push({ e, k, parts: [{ e, k, at }] });
  });
  return out;
}
export function groupText(g: ActGroup): string {
  const states = new Set(g.parts.map((p) => (p.e.kind === "device" ? p.e.state : ""))), lights = g.parts.every((p) => p.k === "lights"), n = g.parts.length;
  const st = states.size === 1 ? [...states][0] : "";
  return st ? `${lights ? "Lights" : "Devices"} ${st}: ${n} devices` : `${n} devices changed`;
}

/* Earlier reads the rest of a day the backend cut off at its row limit first, then the day before, back to the start of
   what Home Assistant keeps. */
export function earlierWant(last: ActDay | undefined): ActWant | null {
  if (!last) return null;
  if (last.more && last.nextEnd !== null && last.nextEnd > last.start) return { day: last.day, start: last.start, end: last.nextEnd, rest: true };
  return last.earliest !== null && last.start > last.earliest ? dayWant(prevDay(last.day)) : null;
}
const ERROR_WORDS: Record<string, (want: string) => string> = {
  busy: (want) => `Home Assistant was busy and couldn't read ${want}.`,
  timeout: (want) => `Home Assistant took too long to read ${want}.`,
};
/* Refusals that asking again can never turn into a page, so they offer no Try again. Too old comes back as
   invalid_format, the only way a page the host has already checked can still be refused. */
const FINAL_WORDS: Record<string, (want: string) => string> = {
  invalid_format: (want) => `This is as far back as Activity goes on this Home Assistant: it keeps no history from ${want}.`,
  not_found: () => "This zone is no longer in the setup, so it has no Activity to read.",
  unauthorized: () => "Only an administrator can read Activity.",
  no_logbook: () => "Home Assistant's logbook isn't running, so there's no Activity to read.",
};
export const isFinalError = (code: string): boolean => Object.hasOwn(FINAL_WORDS, code);
export const errorWords = (code: string, want: string): string => (isFinalError(code) ? FINAL_WORDS[code](want) : Object.hasOwn(ERROR_WORDS, code) ? ERROR_WORDS[code](want) : `${cap(want)} couldn't be read from Home Assistant.`);
export const loadingWords = (want: ActWant, nowMs: number): string => `Reading ${want.rest ? "more of " : ""}${dayWords(want.day, nowMs)} from Home Assistant...`;
export const endWords = (earliest: number): string => `History goes no further back. Home Assistant keeps it from ${longDate(earliest)} at ${atClock(earliest)}.`;
