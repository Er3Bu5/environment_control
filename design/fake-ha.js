"use strict";
/* Stands in for Home Assistant on a dev machine, so the panel can be proven before it touches a real room.
   It hands the panel element a hass object shaped like the real one: states, callService and a connection for the
   panel's own commands. It behaves like this room where that matters: devices report a moment after a command,
   a Tuya plug can drop one silently, failsafes put some devices back, and a service refuses what HA would refuse. */
class FakeHA {
  constructor(seed) {
    this.states = JSON.parse(JSON.stringify(seed.states));
    this.config = JSON.parse(JSON.stringify(seed.config));
    this.failsafes = seed.failsafes || {};
    this.registry = seed.registry || { entities: {}, areas: {} };
    /* HA's device registry: an entity with no area of its own is in its device's. */
    this.registry.devices = this.registry.devices || {};
    this.activity = seed.activity || { now: new Date().toISOString(), earliest: {}, entries: {} };
    this.activityCalls = [];
    /* Each zone's limits and day and night as they changed, for the history answer's limits (#148). */
    this.limitsLog = seed.limitsLog || null;
    this.historyCalls = [];
    this.knobs = { reportMs: 600, dropNext: false, dropAll: false, activityMs: 300, activity: null, failsafeMs: 1000, watchdogMs: 3000, cutPower: false, restartMs: 1500, ignore: new Set(), steps: {}, targetModes: {} };
    this.calls = [];
    this.saves = [];
    this.panels = new Set();
    this.listeners = new Set();
    this.statusListeners = new Set();
    this.readyListeners = new Set();
    this.darkMode = false;
    this.running = true;
    /* .storage/environment_control. A save replaces it whole or not at all, as HA's atomic writes do. */
    this.disk = JSON.stringify(this.config);
    const ha = this;
    this.connection = {
      sendMessagePromise: (msg) => ha.command(msg),
      addEventListener: (type, fn) => { if (type === "ready") ha.readyListeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === "ready") ha.readyListeners.delete(fn); },
    };
  }

  attach(panel) { this.panels.add(panel); panel.hass = this.hass(); }
  detach(panel) { this.panels.delete(panel); }
  onCall(fn) { this.listeners.add(fn); }
  onStatus(fn) { this.statusListeners.add(fn); }
  status(text) { for (const fn of this.statusListeners) fn(text); }
  hass() {
    return {
      states: this.states,
      user: { is_admin: true },
      themes: { darkMode: this.darkMode },
      entities: this.registry.entities,
      areas: this.registry.areas,
      devices: this.registry.devices,
      callService: (domain, service, data) => this.callService(domain, service, data),
      connection: this.connection,
    };
  }
  /* HA gives the panel a new hass object on every change, never a mutated one. */
  publish() { this.states = { ...this.states }; for (const p of this.panels) p.hass = this.hass(); }
  setState(entity, state, attributes, context) {
    const was = this.states[entity];
    this.states[entity] = { entity_id: entity, state, attributes: { ...(was ? was.attributes : {}), ...(attributes || {}) }, context: context || { user_id: null, parent_id: null } };
    this.publish();
    this.watch(entity, was && was.state);
  }
  setDark(dark) { this.darkMode = dark; this.publish(); }

  /* A failsafe here acts within seconds, where yours take 1 second (mains and fans) or up to 2 minutes (the light watchdogs). */
  watch(entity, was) {
    const f = this.failsafes[entity], now = this.states[entity];
    if (!f || !now || now.state === f.want || now.state === "unavailable" || was === now.state) return;
    clearTimeout(f.timer);
    f.timer = setTimeout(() => {
      const s = this.states[entity];
      if (s && s.state !== f.want && s.state !== "unavailable") this.setState(entity, f.want, f.want === "off" && entity.startsWith("light.") ? { brightness: null } : {}, { user_id: null, parent_id: f.by });
    }, f.kind === "watchdog" ? this.knobs.watchdogMs : this.knobs.failsafeMs);
  }

  fail(msg) { const e = new Error(msg); e.code = "invalid_format"; throw e; }
  /* What HA itself checks before a service runs. The panel's host checks first, so reaching one of these is a host bug. */
  validate(domain, service, data) {
    const entity = data && data.entity_id, s = this.states[entity];
    if (typeof entity !== "string" || !s) this.fail(`Entity ${entity} not found`);
    if (entity.split(".")[0] !== domain) this.fail(`${domain}.${service} can't act on ${entity}`);
    const a = s.attributes, num = (v) => typeof v === "number" && Number.isFinite(v);
    const key = `${domain}.${service}`;
    const known = ["automation.turn_on", "automation.turn_off", "switch.turn_on", "switch.turn_off", "fan.turn_on", "fan.turn_off", "light.turn_on", "light.turn_off", "humidifier.turn_on", "humidifier.turn_off", "humidifier.set_mode", "humidifier.set_humidity", "number.set_value", "input_number.set_value", "input_datetime.set_datetime"];
    if (!known.includes(key)) this.fail(`Service ${key} not found`);
    if (key === "light.turn_on" && data.brightness_pct !== undefined && !(num(data.brightness_pct) && data.brightness_pct >= 0 && data.brightness_pct <= 100)) this.fail(`Value ${data.brightness_pct} for brightness_pct is out of range`);
    if (key === "humidifier.set_mode" && !(a.available_modes || []).includes(data.mode)) this.fail(`Mode ${data.mode} is not one of ${(a.available_modes || []).join(", ")}`);
    if (key === "humidifier.set_humidity" && !(num(data.humidity) && data.humidity >= a.min_humidity && data.humidity <= a.max_humidity)) this.fail(`Humidity ${data.humidity} is outside ${a.min_humidity} to ${a.max_humidity}`);
    if (key.endsWith(".set_value")) {
      const v = data.value, off = num(v) ? Math.abs(((v - a.min) / a.step) - Math.round((v - a.min) / a.step)) : 1;
      if (!num(v) || v < a.min || v > a.max || off > 1e-6) this.fail(`Value ${v} for ${entity} must be ${a.min} to ${a.max} in steps of ${a.step}`);
    }
    if (key === "input_datetime.set_datetime" && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(data.time))) this.fail(`Time ${data.time} is not valid`);
  }
  /* A light controller can round to its own steps on the device, as yours do to 5% with a floor: it then only ever
     reports the rounded number, never the one asked. knobs.steps[entity] = { step, floor }, in percent. */
  snapped(entity, pct) {
    const k = this.knobs.steps[entity];
    return k ? Math.max(k.floor || 0, Math.round(pct / k.step) * k.step) : pct;
  }
  outcome(domain, service, data, s) {
    const a = s.attributes;
    switch (`${domain}.${service}`) {
      case "light.turn_on": return ["on", { brightness: data.brightness_pct === undefined ? (a.brightness || 255) : Math.round((this.snapped(data.entity_id, data.brightness_pct) / 100) * 255) }];
      case "light.turn_off": return ["off", { brightness: null }];
      case "humidifier.set_mode": return [s.state, { mode: data.mode }];
      /* Some dehumidifiers drop into a mode of their own whenever their target changes, one their integration can't
         ask for by name: knobs.targetModes[entity] = that mode. */
      case "humidifier.set_humidity": return [s.state, { humidity: data.humidity, ...(this.knobs.targetModes[data.entity_id] ? { mode: this.knobs.targetModes[data.entity_id] } : {}) }];
      case "input_datetime.set_datetime": return [String(data.time).length === 5 ? `${data.time}:00` : String(data.time), {}];
      case "number.set_value": return [Number(data.value).toFixed(1), {}];
      default: return service === "turn_on" ? ["on", {}] : service === "turn_off" ? ["off", {}] : [String(data.value), {}];
    }
  }
  down() { const e = new Error("Lost connection to Home Assistant"); e.code = "connection_lost"; throw e; }
  async callService(domain, service, data) {
    if (!this.running) this.down();
    this.validate(domain, service, data);
    const entity = data.entity_id, s = this.states[entity];
    if (s.state === "unavailable") { const e = new Error(`${entity} is unavailable`); e.code = "home_assistant_error"; throw e; }
    const call = { domain, service, data: { ...data }, dropped: this.knobs.dropAll || this.knobs.dropNext || this.knobs.ignore.has(entity) };
    this.calls.push(call); this.knobs.dropNext = false;
    for (const fn of this.listeners) fn(call);
    /* HA accepts a call a Tuya plug then ignores, so a dropped command still returns success. */
    if (call.dropped) return { context: { id: `c${this.calls.length}` } };
    const [state, attrs] = this.outcome(domain, service, data, s);
    setTimeout(() => { if (this.states[entity].state !== "unavailable") this.setState(entity, state, attrs, { user_id: "you", parent_id: null }); }, this.knobs.reportMs);
    return { context: { id: `c${this.calls.length}` } };
  }

  /* The panel's own backend commands. */
  async command(msg) {
    if (!this.running) this.down();
    if (!msg || typeof msg.type !== "string") this.fail("Bad message");
    if (msg.type === "environment_control/config") return JSON.parse(JSON.stringify(this.config));
    if (msg.type === "environment_control/config/save") return this.save(msg);
    if (msg.type === "environment_control/activity") return this.activityPage(msg);
    if (msg.type === "environment_control/history") return this.historyPage(msg);
    this.fail(`Unknown command ${msg.type}`);
  }
  /* One zone's activity for one local day, newest first, in the shape the backend's command returns. A real HA takes seconds
     to read a day from the logbook and can refuse while it's busy or never answer, which the knobs stand in for. It is asked
     by zone, never by entity, so a frame can only read what a zone holds. */
  async activityPage(msg) {
    this.activityCalls.push(JSON.parse(JSON.stringify(msg)));
    if (Object.keys(msg).some((k) => !["type", "zone", "day"].includes(k))) this.fail("Activity is asked for by zone and day only");
    if (!this.config.zones.some((z) => z.id === msg.zone)) this.fail(`Zone ${msg.zone} not found`);
    if (typeof msg.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(msg.day)) this.fail("A day is YYYY-MM-DD");
    await new Promise((r) => setTimeout(r, this.knobs.activityMs));
    if (this.knobs.activity === "timeout") return new Promise(() => {});
    if (this.knobs.activity) { const e = new Error(`Refused: ${this.knobs.activity}`); e.code = this.knobs.activity; throw e; }
    const [y, m, d] = msg.day.split("-").map(Number), from = new Date(y, m - 1, d).getTime(), now = Date.parse(this.activity.now);
    const to = Math.min(new Date(y, m - 1, d + 1).getTime(), now);
    /* A zone added since has no history of its own: it starts today. */
    const earliest = Date.parse(this.activity.earliest[msg.zone] || "") || new Date(now).setHours(0, 0, 0, 0);
    const day = (this.activity.entries[msg.zone] || []).filter((e) => { const t = Date.parse(e.when); return t >= from && t < to && t >= earliest; })
      .sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
    /* Runs collapse as the backend collapses them: a streak is one automation on one trigger, each run within the room's
       alert repeat time (its helper, in minutes) of the one before it, with no change of that automation in between. With
       no helper giving a number above 0 it is 10 minutes. A seed's run may already be a streak, and joins as one. Rows are
       built afresh, so a seed's `source` (HA's own wording of the trigger, which tells apart triggers that read alike)
       never leaves. */
    const helper = this.config.room && this.config.room.alertRepeat, minutes = Number(helper && this.states[helper] ? this.states[helper].state : NaN);
    const gapMs = (Number.isFinite(minutes) && minutes > 0 ? minutes : 10) * 60000, open = new Map(), entries = [];
    for (const e of day) {
      if (e.kind === "automation") open.delete(e.entity);
      if (e.kind !== "run") { entries.push(e); continue; }
      const streaks = open.get(e.entity) || new Map(), key = e.source ?? JSON.stringify(e.trigger), streak = streaks.get(key);
      if (streak && Date.parse(streak.first) - Date.parse(e.last) <= gapMs) { streak.count += e.count; streak.first = e.first; continue; }
      const row = { kind: "run", when: e.when, entity: e.entity, name: e.name, trigger: e.trigger, count: e.count, first: e.first, last: e.last };
      streaks.set(key, row); open.set(e.entity, streaks); entries.push(row);
    }
    const iso = (t) => new Date(t).toISOString();
    return JSON.parse(JSON.stringify({ zone: msg.zone, start: iso(Math.max(from, earliest)), end: iso(Math.max(to, from)), earliest: iso(earliest), more: from > earliest, next_end: iso(from), entries }));
  }
  /* What the backend's history command adds for a zone, a metric and a range: each limit as it was at the start of the
     range and then each change, day and night apiece, and which of the two was in force, in unix seconds. The readings
     themselves the mock draws from its own data. A limit with no recorded past is flat at what the zone holds now, and one
     the log ends short of now ends at it, so a change saved in the mock steps at the right-hand edge. */
  async historyPage(msg) {
    this.historyCalls.push(JSON.parse(JSON.stringify(msg)));
    if (Object.keys(msg).some((k) => !["type", "zone", "metric", "hours"].includes(k))) this.fail("History is asked for by zone, metric and range only");
    const z = this.config.zones.find((o) => o.id === msg.zone);
    if (!z) this.fail(`Zone ${msg.zone} not found`);
    if (!["temperature", "humidity", "vpd", "light"].includes(msg.metric)) this.fail(`No metric ${msg.metric}`);
    if (![6, 24, 72, 168].includes(msg.hours)) this.fail("A range is 6, 24, 72 or 168 hours");
    const L = this.limitsLog || {}, log = (L.zones || {})[z.id] || {}, now = L.now || Math.floor(Date.now() / 1000), start = now - msg.hours * 3600;
    const slice = (changes, current) => {
      const out = [[start, changes.length ? changes[0][1] : current]];
      for (const [t, v] of changes) { if (t <= start) out[0][1] = v; else if (t <= now && v !== out[out.length - 1][1]) out.push([t, v]); }
      if (current !== undefined && out[out.length - 1][1] !== current) out.push([now, current]);
      return out;
    };
    const light = { day: { min: z.lightLimits && z.lightLimits.dayMin }, night: { max: z.lightLimits && z.lightLimits.nightMax } };
    const limits = { known_from: log.knownFrom > start ? log.knownFrom : null, period: slice(this.periodSwitches(z, start, now, L.offsetMin || 0)) };
    for (const p of ["day", "night"]) {
      limits[p] = {};
      ["min", "low", "target", "high", "max"].forEach((s, i) => {
        const current = msg.metric === "light" ? light[p][s] ?? null : (((z.bands || {})[p] || {})[msg.metric] || [])[i] ?? null;
        limits[p][s] = slice((((log[p] || {})[msg.metric] || {})[s]) || [], current);
      });
    }
    return JSON.parse(JSON.stringify({ zone: z.id, metric: msg.metric, hours: msg.hours, limits }));
  }
  /* Lights on and off at the zone's times, day by local day, across midnight where the times wrap. */
  periodSwitches(z, start, now, offsetMin) {
    const on = (z.dayAt ?? 0) * 60, off = (z.nightAt ?? 0) * 60, shift = offsetMin * 60, events = [];
    for (let d = Math.floor((start + shift) / 86400) - 1; d <= Math.floor((now + shift) / 86400) + 1; d++) {
      const midnight = d * 86400 - shift;
      events.push([midnight + on, "day"], [midnight + off, "night"]);
    }
    return events.sort((a, b) => a[0] - b[0]);
  }
  /* The real backend checks every field against a schema. This checks enough to catch a host that forwards junk. */
  checkConfig(c, before) {
    /* A spot on a zone's map is on the half-steps, from outside the wall on one side to outside it on the other. */
    const spotOk = (p, L) => !!L && Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isInteger(x * 2)) && p[0] >= -1 && p[0] <= L.rows && p[1] >= -1 && p[1] <= L.cols;
    const ok = c && Array.isArray(c.zones) && Array.isArray(c.devices) && c.zones.length <= 20 && c.devices.length <= 200;
    if (!ok) this.fail("Config isn't zones and devices");
    /* A setup read back from storage carries its revision, which a save sets itself. Nothing else is a setup's to hold. */
    if (Object.keys(c).some((k) => !["zones", "devices", "room", "revision"].includes(k))) this.fail("Config holds something other than zones, devices and room settings");
    /* No setup nests anywhere near this far, and checks that call themselves could run out of stack on one that did. */
    let level = [c];
    for (let i = 0; i < 20 && level.length; i++) level = level.flatMap((x) => Object.values(x).filter((v) => v && typeof v === "object"));
    if (level.length) this.fail("That setup is nested too deeply to save");
    /* Settings for the whole room rather than one zone: so far only the helper every alert's repeat rate comes from. */
    if (c.room !== undefined) {
      const room = c.room, keys = room && typeof room === "object" && !Array.isArray(room) ? Object.keys(room) : null;
      if (!keys || keys.some((k) => k !== "alertRepeat")) this.fail("Room settings hold only the alert repeat rate");
      if (room.alertRepeat !== undefined && !(typeof room.alertRepeat === "string" && /^input_number\.[a-z0-9_]+$/.test(room.alertRepeat))) this.fail("The alert repeat rate links to something that isn't a number helper");
    }
    /* Automations a zone switches: an automation entity, a group, an id the frame names it by, and optionally a name of the
       panel's own, as long as a device's. Nothing else. One
       automation belongs to one zone, as the real backend has it. */
    const GROUPS = ["alert_day", "alert_night", "alert_device", "failsafe", "control"];
    const linked = new Set();
    for (const z of c.zones) {
      if (z.automations === undefined) continue;
      if (!Array.isArray(z.automations) || z.automations.length > 200) this.fail(`${z.id} links automations that aren't a short list`);
      const aids = new Set(), ents = new Set();
      for (const a of z.automations) {
        const keys = a && typeof a === "object" ? Object.keys(a).sort().join() : "";
        if (keys !== "entity,group,id" && keys !== "entity,group,id,name") this.fail(`${z.id} links an automation with something other than an id, an entity, a group and a name`);
        if (a.name !== undefined && !(typeof a.name === "string" && a.name.length <= 100 && a.name.trim() === a.name && /^[^\u0000-\u001f\u007f]+$/.test(a.name))) this.fail(`${z.id} gives an automation a name that isn't short text`);
        if (typeof a.id !== "string" || !/^[a-z0-9_-]{1,64}$/.test(a.id) || aids.has(a.id)) this.fail(`${z.id} has automation links without unique ids`);
        if (typeof a.entity !== "string" || !/^automation\.[a-z0-9_]+$/.test(a.entity) || ents.has(a.entity)) this.fail(`${z.id} links something that isn't an automation, or one twice`);
        if (!GROUPS.includes(a.group)) this.fail(`${z.id} puts an automation in a group this panel doesn't know`);
        if (linked.has(a.entity)) this.fail("An automation can only be linked to one zone.");
        aids.add(a.id); ents.add(a.entity);
      }
      for (const e of ents) linked.add(e);
    }
    const ids = new Set(c.zones.map((z) => z.id));
    if (ids.size !== c.zones.length || c.zones.some((z) => typeof z.id !== "string" || !/^[a-z0-9_]{1,40}$/.test(z.id))) this.fail("Zone ids must be unique slugs");
    for (const z of c.zones) this.checkZoneName(z);
    /* A linked zone shows what its parent runs, so a parent has to be a plain zone: one level, never itself. The reason
       is told from the side of the zone whose link just changed. */
    const moved = (z) => ((before?.zones || []).find((o) => o.id === z.id) || {}).parent !== z.parent;
    for (const z of [...c.zones].sort((a, b) => moved(b) - moved(a))) {
      if (z.parent === undefined) continue;
      const parent = c.zones.find((o) => o.id === z.parent);
      if (typeof z.parent !== "string" || !parent) this.fail(`${z.id} is linked to a zone that doesn't exist`);
      if (parent === z) this.fail(`${z.id} can't be linked to itself`);
      if (c.zones.some((o) => o.parent === z.id)) this.fail(`${z.id} has zones linked to it, so it can't be linked to another`);
      if (parent.parent !== undefined) this.fail(`${z.id} is linked to a zone that is itself linked to another`);
      /* One to one for now (#189). */
      if (c.zones.some((o) => o !== z && o.parent === z.parent)) this.fail(`Zone: ${parent.name || parent.id} already has a linked zone. For now a zone can have only one.`);
    }
    /* One sensor listed twice in a zone could carry two offset links, and the host writes the first while a check by id
       would see one: each sensor is listed once, so both always mean the same one. */
    for (const z of c.zones) {
      const listed = new Set(), here = z.name || z.id;
      for (const x of Array.isArray(z.sensors) ? z.sensors : []) {
        if (!x || typeof x.id !== "string") continue;
        if (listed.has(x.id)) this.fail(`${x.name || x.id} is in Zone: ${here} twice. Take it out of ${here} in Device identification, then add it back.`);
        listed.add(x.id);
      }
    }
    /* A sensor in two zones shows one zone's readings in another, which only a parent link may do: every zone a sensor is
       in is one family, a parent and the zones linked to it. Breaking a link a sensor is shared across names the sensor. */
    const holders = new Map(), held = new Map(), was = new Map((before?.zones || []).map((z) => [z.id, z.parent]));
    for (const z of before?.zones || []) for (const x of Array.isArray(z.sensors) ? z.sensors : []) if (x && typeof x.id === "string") held.set(x.id, new Set([...(held.get(x.id) || []), z.id]));
    for (const z of c.zones) for (const x of Array.isArray(z.sensors) ? z.sensors : []) if (x && typeof x.id === "string") holders.set(x.id, [...(holders.get(x.id) || []), { z, name: x.name || x.id }]);
    const root = (z) => z.parent || z.id, rootBefore = (id) => was.get(id) || id, named = (z) => z.name || z.id;
    for (const [sid, list] of holders) {
      if (new Set(list.map((h) => root(h.z))).size === 1) continue;
      /* A setup stored before this rule can hold a sensor in several unrelated zones, and the panel saves one zone at a
         time, so such a share is let through while it only shrinks: no zone joins it and no linked pair in it comes apart. */
      const had = held.get(sid) || new Set();
      if (list.every((h) => had.has(h.z.id)) && list.every((a) => list.every((b) => root(a.z) === root(b.z) || rootBefore(a.z.id) !== rootBefore(b.z.id)))) continue;
      /* A link this save leaves in place isn't being broken, so that pair isn't what the save got wrong. */
      for (const a of list) for (const b of list) {
        const [child, other] = was.get(a.z.id) === b.z.id ? [a.z, b.z] : [b.z, a.z];
        if (a !== b && was.get(child.id) === other.id && child.parent !== other.id) this.fail(`${a.name} is in both ${named(a.z)} and ${named(b.z)}. Take it out of ${named(child)} before unlinking it.`);
      }
      const zones = [...new Set(list.map((h) => h.z))].map(named);
      this.fail(`${list[0].name} is in Zone: ${zones.length === 1 ? zones[0] : `${zones.slice(0, -1).join(", ")} and ${zones.at(-1)}`}. A sensor can only be shared between a zone and the zones linked to it.`);
    }
    /* A link left empty, as null, is no link. */
    const helper = (v) => v === undefined || v === null || (typeof v === "string" && /^input_(number|datetime)\.[a-z0-9_]+$/.test(v)) || (typeof v === "object" && !Array.isArray(v) && Object.values(v).every(helper));
    for (const z of c.zones) if (z.helpers !== undefined && !helper(z.helpers)) this.fail(`${z.id} links a setting to something that isn't a helper`);
    const flat = (v) => (v === undefined || v === null ? [] : typeof v === "string" ? [v] : Object.values(v).flatMap(flat));
    const linksTo = (e, kind) => e === undefined || e === null || (typeof e === "string" && e.startsWith(`${kind}.`));
    const group = (v) => !!v && typeof v === "object" && !Array.isArray(v);
    for (const z of c.zones) {
      const h = z.helpers || {};
      if (![h.day, h.night].every((e) => linksTo(e, "input_datetime"))) this.fail(`${z.id} links lights on or off to something that isn't a time helper`);
      if (![h.morning, h.daylight, h.evening, ...flat(h.bands), ...flat(h.light)].every((e) => linksTo(e, "input_number"))) this.fail(`${z.id} links a number setting to something that isn't a number helper`);
      /* Limits are linked by day or night, then by reading, then by limit. */
      if (h.bands !== undefined && h.bands !== null && !(group(h.bands) && Object.values(h.bands).every((per) => group(per) && Object.values(per).every(group)))) this.fail(`${z.id} links its limits to helpers by something other than day or night, reading and limit`);
    }
    /* Each reading's limits run Min <= Low <= Target <= High <= Max, equal neighbours allowed, judged at the values the
       save sends: the panel writes a linked Min, Target or Max to its helper straight after, and a stored copy of a
       helper's value is only the last known. Only a reading whose limits this save changes is judged, so a helper moved
       in HA can't make an unrelated save, such as a rename, fail. */
    const AT = { min: 0, target: 2, max: 4 }, PERIOD = { day: "Day", night: "Night" }, METRIC = { temperature: "Temperature", humidity: "Humidity", vpd: "VPD" };
    for (const z of c.zones) {
      const old = (before?.zones || []).find((o) => o.id === z.id);
      for (const p of Object.keys(PERIOD)) for (const k of Object.keys(METRIC)) {
        const b = z.bands?.[p]?.[k], was = old?.bands?.[p]?.[k], links = (z.linked && z.helpers?.bands?.[p]?.[k]) || {}, wasLinks = (old?.linked && old?.helpers?.bands?.[p]?.[k]) || {};
        if (!Array.isArray(b) || b.length !== 5) continue;
        /* A newly linked helper is only read, never written by the save that links it, so what it holds is in force. */
        const newly = (i) => { const slot = Object.keys(AT).find((s) => AT[s] === i); return slot && typeof links[slot] === "string" && links[slot] !== wasLinks[slot] ? links[slot] : null; };
        const held = (i) => { const st = newly(i) && this.states[newly(i)], n = st ? Number(st.state) : NaN; return Number.isFinite(n) ? n : null; };
        if (JSON.stringify(b) === JSON.stringify(was) && ![0, 2, 4].some(newly)) continue;
        const [mn, lo, tg, hi, mx] = b.map((x, i) => (x === null || held(i) === null ? x : held(i)));
        if (![mn, lo, hi, mx].every(Number.isFinite)) continue;
        const named = `Zone: ${z.name || z.id}'s ${PERIOD[p]} ${METRIC[k]}`;
        if (lo < mn || lo > (tg ?? mx)) this.fail(`${named} Low has to be between Min and ${tg === null ? "Max" : "Target"}. They run Min, Low, Target, High, Max.`);
        if (hi > mx || hi < (tg ?? lo)) this.fail(`${named} High has to be between ${tg === null ? "Low" : "Target"} and Max. They run Min, Low, Target, High, Max.`);
      }
    }
    const onOff = (list) => list === undefined || (Array.isArray(list) && list.length <= 20 && list.every((e) => typeof e === "string" && /^(switch|light|input_boolean)\.[a-z0-9_]+$/.test(e)));
    for (const z of c.zones) {
      if (z.emersonMode !== undefined && !["none", "helper", "fixed", "detected"].includes(z.emersonMode)) this.fail(`${z.id} has a red light source this panel doesn't know`);
      if (z.emersonMode === "fixed" && !["morning", "daylight", "evening"].every((k) => { const n = (z.emerson || {})[k]; return Number.isInteger(n) && n >= 0 && n <= 59; })) this.fail(`${z.id} has red light extensions outside 0 to 59 minutes`);
      if (!onOff(z.lights) || !onOff(z.redLights)) this.fail(`${z.id} follows something that isn't an on or off entity`);
    }
    for (const z of c.zones) if (z.description !== undefined && (typeof z.description !== "string" || !z.description.trim() || z.description.length > 200)) this.fail(`${z.id} has a description that isn't short text`);
    /* A sensor's and a device's name is mostly as Home Assistant has it, so it may be empty, but it goes into refusals and
       dialogs: short, with no control character. Counted by character, as the real backend counts it. One already stored
       for the same id passes as it is, or an old name would block every save, whatever the save changes. */
    const listOf = (v) => (Array.isArray(v) ? v : []);
    const nameOk = ({ id, name: n }, stored) => n === undefined || n === null || (typeof n === "string" && [...n].length <= 100 && /^[^\u0000-\u001f\u007f]*$/.test(n))
      || stored.some((x) => x && x.id === id && JSON.stringify(x.name) === JSON.stringify(n));
    const storedSensors = listOf(before?.zones).flatMap((z) => listOf(z?.sensors)), storedDevices = listOf(before?.devices);
    const METHODS = ["mean", "median", "highest", "lowest"];
    for (const z of c.zones) {
      const by = z.combine;
      if (by !== undefined && by !== null && !(typeof by === "object" && !Array.isArray(by) && Object.entries(by).every(([k, m]) => ["env", "soil"].includes(k) && METHODS.includes(m)))) this.fail(`${z.id} combines its sensors in a way this panel doesn't know`);
      for (const x of z.sensors || []) if (!nameOk(x, storedSensors)) this.fail(`${x.id} has a name that isn't short text`);
    }
    for (const z of c.zones) for (const x of z.sensors || []) if (x.leafEntity !== undefined && !/^number\.[a-z0-9_]+$/.test(x.leafEntity)) this.fail(`${x.id} has a leaf temperature offset that isn't a number entity`);
    /* The host finds a device by its id and takes the first, so each id is one device's. */
    const dids = new Set();
    for (const d of c.devices) {
      if (dids.has(d.id)) this.fail(`Two devices have the id ${d.id}`);
      dids.add(d.id);
      if (!nameOk(d, storedDevices)) this.fail(`${d.id} has a name that isn't short text`);
      if (!Array.isArray(d.zones) || d.zones.some((z) => !ids.has(z))) this.fail(`${d.id} is in a zone that doesn't exist`);
      if (d.entity !== undefined && !/^(switch|light|fan|humidifier)\.[a-z0-9_]+$/.test(d.entity)) this.fail(`${d.id} has an entity this panel can't control`);
      /* A device's spot on each zone's map: half-steps, from the wall gap on one side to the wall gap on the other. */
      if (d.place === undefined) continue;
      if (!d.place || typeof d.place !== "object" || Array.isArray(d.place)) this.fail(`${d.id} has a placement that isn't per zone`);
      for (const [zid, p] of Object.entries(d.place)) {
        const z = c.zones.find((x) => x.id === zid), L = z && z.layout;
        if (!d.zones.includes(zid) || !L) this.fail(`${d.id} is placed in a zone it isn't in`);
        if (!spotOk(p, L)) this.fail(`${d.id} is placed outside ${zid}'s map`);
      }
    }
    /* Virtual devices are only drawn: a name and a spot, nothing that names an entity. */
    for (const z of c.zones) {
      if (z.virtual === undefined) continue;
      if (!Array.isArray(z.virtual) || z.virtual.length > 30) this.fail(`${z.id} has virtual devices that aren't a short list`);
      const vids = new Set();
      for (const v of z.virtual) {
        const shape = v && typeof v === "object" && Object.keys(v).every((k) => ["id", "name", "pos", "type"].includes(k));
        if (!shape || typeof v.id !== "string" || !/^v-[a-z0-9_]{1,40}$/.test(v.id) || vids.has(v.id) || typeof v.name !== "string" || !v.name.trim() || v.name.length > 40) this.fail(`${z.id} has a virtual device that isn't a name and a spot`);
        vids.add(v.id);
        /* One added in Device identification has no spot until Device placement gives it one. */
        if (v.pos != null && !spotOk(v.pos, z.layout)) this.fail(`${v.id} is placed outside ${z.id}'s map`);
      }
    }
    /* A new or changed offset link decides what a calibration writes, so, as the real backend checks it against HA's
       registry, it has to be a °C number on the device every one of its sensor's readings is on. Each zone's link of a
       shared sensor is checked, since the host writes the first it finds. Links already stored stay as they are. */
    const links = (cfg) => ((cfg && cfg.zones) || []).flatMap((z) => (z && Array.isArray(z.sensors) ? z.sensors : []).filter((x) => x && typeof x.leafEntity === "string" && !x.leafUnused)
      .map((x) => ({ sensor: String(x.id), entity: x.leafEntity, readings: Object.values(x.entities && typeof x.entities === "object" ? x.entities : {}).filter((e) => typeof e === "string") })));
    const kept = new Set(links(before).map((l) => `${l.sensor} ${l.entity}`)), reg = this.registry.entities;
    for (const { sensor, entity, readings } of links(c)) {
      if (kept.has(`${sensor} ${entity}`)) continue;
      const entry = reg[entity];
      if (!entry || !entity.startsWith("number.")) this.fail(`${entity} isn't a number entity in Home Assistant, so it can't hold an offset`);
      if (!readings.length) this.fail(`${entity} can't hold the offset of a sensor with no readings. Map its readings in Device identification first`);
      const on = new Set(readings.map((e) => (reg[e] && reg[e].device_id) || null));
      if (!entry.device_id || entry.device_id !== sensor || on.size !== 1 || !on.has(entry.device_id)) this.fail(`${entity} isn't on the same device as that sensor's readings`);
      const st = this.states[entity], unit = (st && st.attributes.unit_of_measurement) || entry.unit_of_measurement;
      if (!["°C", "℃"].includes(unit)) this.fail(`${entity} isn't in °C, so it isn't a leaf temperature offset`);
    }
  }
  /* A zone's name goes into refusals, so it is held to a link's name: short text with no control characters. */
  checkZoneName(z) {
    if (z.name !== undefined && z.name !== null && !(typeof z.name === "string" && z.name.trim() && z.name.length <= 100 && /^[^\u0000-\u001f\u007f]+$/.test(z.name))) this.fail(`${z.id} has a name that isn't short text`);
  }
  /* Revision-checked, so a save made from a stale copy can't undo someone else's. */
  save(msg) {
    if (msg.revision !== this.config.revision) this.fail("Setup was saved from somewhere else since this was opened. Reopen the panel to see it.");
    if (!msg.config || typeof msg.config !== "object") this.checkConfig(msg.config);
    const next = { ...JSON.parse(JSON.stringify(msg.config)), revision: this.config.revision + 1 };
    /* Removing a parent zone unlinks the zones linked to it, which stay, unless one still has a sensor of the parent's. A
       parent no setup ever had is still refused. */
    const kept = new Set((Array.isArray(next.zones) ? next.zones : []).map((z) => z && z.id));
    const removed = (this.config.zones || []).filter((z) => !kept.has(z.id));
    for (const z of Array.isArray(next.zones) ? next.zones : []) {
      if (!z || typeof z.id !== "string" || !/^[a-z0-9_]{1,40}$/.test(z.id)) continue;
      const was = ((this.config.zones || []).find((o) => o.id === z.id) || {}).parent;
      for (const gone of removed.filter((p) => p.id === z.parent || p.id === was)) {
        const shared = (gone.sensors || []).find((x) => (Array.isArray(z.sensors) ? z.sensors : []).some((y) => y && y.id === x.id));
        if (!shared) continue;
        this.checkZoneName(z);
        const here = z.name || z.id, there = gone.name || gone.id;
        this.fail(`${shared.name || shared.id} is in both ${there} and ${here}. Take it out of ${here} before removing ${there}.`);
      }
      /* Only a link to a removed zone goes: a zone relinked to one that stays keeps its new parent. */
      if (removed.some((p) => p.id === z.parent)) delete z.parent;
    }
    this.checkConfig(next, this.config);
    this.saves.push({ revision: next.revision, cut: this.knobs.cutPower });
    if (this.knobs.cutPower) {
      /* The power goes before the new file lands, so the old one is what HA finds when it comes back. */
      this.knobs.cutPower = false;
      this.powerCut();
      this.down();
    }
    this.config = next;
    this.disk = JSON.stringify(next);
    return JSON.parse(this.disk);
  }
  /* What HA has in memory goes, and what's on disk comes back. Device states survive, as HA restores them. */
  restart() {
    this.running = false;
    this.status("Home Assistant is restarting");
    setTimeout(() => this.boot(), this.knobs.restartMs);
  }
  powerCut() {
    this.running = false;
    this.status("Power cut. Home Assistant is starting up again");
    setTimeout(() => this.boot(), this.knobs.restartMs);
  }
  boot() {
    this.config = JSON.parse(this.disk);
    this.running = true;
    this.status("");
    this.publish();
    for (const fn of this.readyListeners) fn();
  }

  offline(entity, down) {
    const s = this.states[entity]; if (!s) return;
    this.held = this.held || {};
    if (down) { if (s.state !== "unavailable") this.held[entity] = s.state; this.setState(entity, "unavailable"); }
    else if (s.state === "unavailable") this.setState(entity, this.held[entity] || "off");
  }
}
