"use strict";
/* The panel element Home Assistant mounts, and the only code that holds your login. The whole UI runs in a sandboxed
   frame with its own origin, whose policy lets it fetch and load nothing, and this element is its only way to Home
   Assistant. It talks only to the page it built, over a channel that page alone holds, and removes the frame if that
   page is replaced. It hands the frame the states of
   mapped entities and runs the few actions in the v1 write table (devices, calibration, settings and automation switches), looking every entity up in the config it fetched
   itself. It asks a person first, in a dialog it draws itself, before a save lets the panel control anything new,
   before a failsafe is switched off and before a save takes one out of Failsafes. The frame sends ids, never an entity or a service, and anything not on the allowlist is dropped. The one list
   it hands over beyond mapped entities is HA's number and time helpers, read only, so Setup can offer them to link.
   It also hands over HA's theme colours, each checked to be a plain colour, so the panel can match your theme.
   Kept small and dependency-free on purpose, because it runs with full trust. */
(() => {
  const WRITE_DOMAINS = ["switch", "light", "fan", "humidifier"];
  const ACTIONS = ["turn_on", "turn_off", "brightness", "mode", "humidity"];
  /* Only what the UI draws. Anything else an integration puts in its attributes stays here. */
  /* Of an automation the UI draws only its name and when it last ran, so nothing else of it is handed over: not its id,
     and not its mode, which is on the list below for what a dehumidifier is set to. */
  const AUTOMATION_ATTRS = ["friendly_name", "last_triggered"];
  const ATTRS = ["friendly_name", "brightness", "supported_color_modes", "mode", "available_modes", "humidity", "current_humidity", "min_humidity", "max_humidity", "min", "max", "step", "unit_of_measurement"];
  const isId = (v) => typeof v === "string" && /^[a-z0-9_-]{1,64}$/.test(v);
  const isNum = (v) => typeof v === "number" && Number.isFinite(v);
  const ENTITY = /^(switch|light|fan|humidifier)\.[a-z0-9_]{1,200}$/;
  const HELPER = /^input_(number|datetime)\.[a-z0-9_]{1,200}$/;
  /* A zone's or an area's name as the dialog compares and says it: without control characters or any that turn the text
     after them. */
  const shownName = (name) => (typeof name === "string" ? name.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "") : null);
  /* Automations a zone links can be switched on and off, and nothing else: HA keeps running them. */
  const AUTOMATION = /^automation\.[a-z0-9_]{1,200}$/;
  /* Activity is asked for by zone and local day, never by entity. */
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  /* The real backend's Activity error codes, so the frame can tell what's worth another try from a refusal. */
  const ACTIVITY_CODES = ["unauthorized", "not_found", "invalid_format", "busy", "no_logbook", "timeout"];
  const HISTORY_METRICS = ["temperature", "humidity", "vpd", "light"], HISTORY_HOURS = [6, 24, 72, 168];
  const automationLinks = (z) => (Array.isArray(z.automations) ? z.automations : []).filter((a) => a && typeof a.entity === "string" && AUTOMATION.test(a.entity));
  /* The groups an automation can be linked in, by the names the panel shows them under. */
  const GROUPS = new Map([["alert_day", "Day alerts"], ["alert_night", "Night alerts"], ["alert_device", "Device alerts"], ["failsafe", "Failsafes"], ["control", "Control"]]);
  /* A name that says an automation is a failsafe, looked for in its entity id and in Home Assistant's name for it. */
  const FAILSAFE_NAME = /fail[ _-]?safe/i;
  const UNLINKED = "That zone doesn't link that automation.";
  /* The room's own settings: the one helper every alert's repeat rate comes from. */
  const roomHelper = (config) => { const e = config && config.room && config.room.alertRepeat; return typeof e === "string" && /^input_number\.[a-z0-9_]{1,200}$/.test(e) ? e : null; };
  /* The settings a zone can link to a helper. The frame names one of these, never an entity. */
  const SETTINGS = ["day", "night", "morning", "daylight", "evening", "light.dayMin", "light.nightMax",
    ...["day", "night"].flatMap((p) => ["temperature", "humidity", "vpd"].flatMap((k) => ["min", "target", "max"].map((slot) => `bands.${p}.${k}.${slot}`)))];
  const linkAt = (z, name) => name.split(".").reduce((o, key) => (o && typeof o === "object" ? o[key] : undefined), z.helpers || {});
  const helperLinks = (z) => SETTINGS.map((n) => linkAt(z, n)).filter((e) => typeof e === "string" && HELPER.test(e));
  /* The numbers the setup links as sensors' leaf temperature offsets, where in use: each is what a calibration writes. */
  const offsetLinks = (config) => ((config && config.zones) || []).flatMap((z) => (z && Array.isArray(z.sensors) ? z.sensors : []))
    .filter((x) => x && typeof x.leafEntity === "string" && !x.leafUnused).map((x) => x.leafEntity);
  /* HA's own theme colours, read from this element where HA's theme lands, each the first of its names that holds a plain
     colour. Anything else, such as a url() or a value carrying a semicolon, is left behind and the frame keeps its own. */
  const HA_COLORS = { primary: ["--primary-color"], bg: ["--primary-background-color"], card: ["--ha-card-background", "--card-background-color"],
    tile: ["--secondary-background-color"], fg: ["--primary-text-color"], muted: ["--secondary-text-color"], line: ["--divider-color"] };
  const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|[a-z]{3,20})$/i;
  /* Appearance is per device, as HA's own theme choice is, so it lives in this browser rather than in the panel's storage. */
  const APPEARANCES = ["ha", "light", "dark"], APPEARANCE_KEY = "environment-control-appearance";
  /* Dark text on a light primary colour, white on any other. */
  const onColor = (c) => {
    const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})/i.exec(c);
    const rgb = hex ? (hex[1].length === 3 ? [...hex[1]].map((d) => d + d) : hex[1].match(/../g)).map((x) => parseInt(x, 16))
      : ((/^rgba?\(([^)]*)\)/i.exec(c) || [])[1] || "").split(",").slice(0, 3).map(parseFloat);
    return rgb.length === 3 && rgb.every(Number.isFinite) && (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) / 255 > 0.6 ? "#111111" : "#FFFFFF";
  };
  /* What a request gets when it would need a question while another is open. */
  const ASKING = "Home Assistant is already asking you about another change.";
  /* The yes stays off this long after a dialog appears or comes back into view, so a tap aimed at something else can't land on it. */
  const ARM_MS = 1000;
  const STOPPED = "Environment Control stopped the panel because its page was replaced after it opened. Reload to open it again.";
  const CAN = { switch: "Can be switched on and off.", fan: "Can be switched on and off.", light: "Can be switched on and off and dimmed.", humidifier: "Can be switched on and off, and its mode and target humidity set." };
  /* HA's own test for a click it turns into a page change (isNavigationClick in its frontend): a plain left click on a
     same-origin link with no target. HA leaves a click alone once something has cancelled it, which is how this holds the
     page. Its sidebar entries are links like this, inside open shadow roots, so they show in the click's path. */
  const leavingVia = (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return null;
    const a = e.composedPath().find((n) => n.tagName === "A");
    if (!a || a.target || a.hasAttribute("download") || a.getAttribute("rel") === "external") return null;
    let url;
    try { url = new URL(a.href); } catch { return null; }
    if (url.origin !== location.origin) return null;
    return url.pathname + url.search + url.hash === location.pathname + location.search + location.hash ? null : a;
  };
  const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  /* What a dialog says under its title: the zones it's about, if any, then the rest. The room's own helper is about none. */
  const forZones = (zones, rest) => [zones.length ? `For the ${zones.join(" and ")} zone${zones.length > 1 ? "s" : ""}.` : "", rest].filter(Boolean).join(" ");
  /* An entity in a dialog's list: its id, then each line said of it. */
  const entry = (entity, ...lines) => { const li = make("li"); li.append(make("code", entity), ...lines); return li; };
  const DIALOG_CSS = `dialog{max-width:min(560px,calc(100vw - 32px));max-height:calc(100dvh - 32px);box-sizing:border-box;border:0;border-radius:16px;padding:20px;font:15px/1.45 Roboto,system-ui,sans-serif;background:#FFFFFF;color:#212121;box-shadow:0 12px 40px rgba(0,0,0,.35)}
    dialog.dark{background:#1C1C1C;color:#E1E1E1}dialog::backdrop{background:rgba(0,0,0,.55)}
    h2{margin:0 0 6px;font-size:19px;font-weight:500;outline:none}p{margin:0 0 12px;opacity:.8;font-size:14px}
    ul{list-style:none;margin:0 0 16px;padding:0;max-height:50dvh;overflow:auto}li{padding:10px 0;border-top:1px solid rgba(128,128,128,.3);display:flex;flex-direction:column;gap:2px}
    code{font:600 14px ui-monospace,monospace;overflow-wrap:anywhere}span{font-size:13px;opacity:.8}strong{font-size:13px;font-weight:500;color:#D32F2F}dialog.dark strong{color:#EF9A9A}
    .row{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}button{font:inherit;font-size:14px;min-height:40px;padding:0 16px;border-radius:20px;border:1px solid rgba(128,128,128,.5);background:none;color:inherit;cursor:pointer}
    summary{cursor:pointer;margin:0 0 8px;font-size:14px}details ul{max-height:30dvh}button.allow{background:var(--p,#03A9F4);border-color:var(--p,#03A9F4);color:var(--on-p,#FFFFFF)}button.leave{color:#D32F2F;border-color:#D32F2F}dialog.dark button.leave{color:#EF9A9A;border-color:#EF9A9A}button:disabled{opacity:.45;cursor:default}`;

  class EnvironmentControlPanel extends HTMLElement {
    constructor() {
      super();
      this.shadow = this.attachShadow({ mode: "closed" });
      this.forwarded = {};
      this.port = null;
      this.stopped = false;
      /* A sandboxed page can always load another page into its own frame, and no sandbox flag or policy prevents it. The
         page that replaced it has none of the built page's policy, so the first load is the only one this element serves. */
      this.loads = 0;
      this.onLoad = () => { if (++this.loads > 1) this.stop(); };
      /* Nothing tells this page when another window saves, and what may be switched or written goes by the setup held
         here. So what's stored is read again when the page comes back into view, and once a minute while it's in view,
         for a screen that was left on. */
      this.onSeen = () => { if (this.ready && !document.hidden) this.reload(true); };
      this.seenTimer = undefined;
      this.onMessage = this.onMessage.bind(this);
      this.onPort = this.onPort.bind(this);
      /* A real HA can take many seconds over a day of logbook, but past this the frame offers a retry rather than spin on. */
      this.activityTimeoutMs = 20000;
      /* The frame has no allow-modals, so it can't ask before the page closes. It says whether a draft is open, and this
         raises the browser's own leave prompt instead. The worst a compromised frame can do with that is ask needlessly. */
      this.onUnload = (e) => { if (this.draftOpen) { e.preventDefault(); e.returnValue = ""; } };
      /* HA's sidebar changes pages without unloading this one, so the browser never asks. A link click that would take HA
         elsewhere is held here first, before HA's own listener, and goes ahead only once you say so. */
      this.onClick = (e) => {
        if (!this.draftOpen || this.passing) return;
        const link = leavingVia(e);
        if (!link) return;
        e.preventDefault();
        if (this.asking) return;
        this.askLeave().then((go) => {
          if (!go) return;
          /* The same link clicked again, so HA changes page its own way. */
          this.passing = true;
          try { link.click(); } finally { this.passing = false; }
        });
      };
    }
    set hass(h) {
      const first = !this._hass;
      this._hass = h;
      if (first) this.start(); else this.forward();
    }
    get hass() { return this._hass; }
    disconnectedCallback() {
      window.removeEventListener("message", this.onMessage);
      if (this.port) { this.port.close(); this.port = null; }
      window.removeEventListener("beforeunload", this.onUnload);
      window.removeEventListener("click", this.onClick, true);
      this.draftOpen = false;
      if (this.onReady) this._hass.connection.removeEventListener("ready", this.onReady);
      document.removeEventListener("visibilitychange", this.onSeen);
      clearInterval(this.seenTimer);
    }

    async start() {
      if (!this._hass.user || !this._hass.user.is_admin) { this.shadow.textContent = "Environment Control is for admins."; return; }
      /* HA reconnects after a restart without reloading this page, so what's stored is read again then. */
      if (!this.onReady) { this.onReady = () => this.reload(); this._hass.connection.addEventListener("ready", this.onReady); }
      try {
        this.config = await this._hass.connection.sendMessagePromise({ type: "environment_control/config" });
      } catch {
        this.shadow.textContent = "Can't reach Home Assistant. This panel opens when it's back.";
        return;
      }
      this.shadow.textContent = "";
      const style = document.createElement("style");
      style.textContent = ":host{display:block;height:100%}iframe{display:block;width:100%;height:100%;border:0}";
      this.frame = document.createElement("iframe");
      /* allow-scripts alone: adding allow-same-origin would let the frame reach this page and undo the sandbox. */
      this.frame.setAttribute("sandbox", "allow-scripts");
      this.frame.setAttribute("title", "Environment Control");
      this.frame.srcdoc = this.ui;
      window.addEventListener("message", this.onMessage);
      window.addEventListener("beforeunload", this.onUnload);
      window.addEventListener("click", this.onClick, true);
      this.shadow.append(style, this.frame);
      this.frame.addEventListener("load", this.onLoad);
      document.addEventListener("visibilitychange", this.onSeen);
      this.seenTimer = setInterval(this.onSeen, 60000);
    }

    mapped() {
      const out = new Set();
      for (const d of this.config.devices) if (d.entity && d.zones.length) out.add(d.entity);
      for (const z of this.config.zones) for (const x of z.sensors || []) if (x && typeof x.leafEntity === "string" && /^number\.[a-z0-9_]{1,200}$/.test(x.leafEntity) && !x.leafUnused) out.add(x.leafEntity);
      for (const z of this.config.zones) for (const e of helperLinks(z)) out.add(e);
      for (const z of this.config.zones) for (const a of automationLinks(z)) out.add(a.entity);
      if (roomHelper(this.config)) out.add(roomHelper(this.config));
      return out;
    }
    pick(st, entity) {
      if (!st) return null;
      const attributes = {};
      for (const k of entity.startsWith("automation.") ? AUTOMATION_ATTRS : ATTRS) if (k in st.attributes) attributes[k] = st.attributes[k];
      const c = st.context || {};
      return { state: String(st.state), attributes, by: c.user_id ? "user" : c.parent_id ? "automation" : "device" };
    }
    appearance() {
      let v = this.picked;
      if (!v) try { v = localStorage.getItem(APPEARANCE_KEY); } catch { /* No storage, so Home Assistant until one is picked. */ }
      return APPEARANCES.includes(v) ? v : "ha";
    }
    /* Light and Dark are the panel's own palettes. Home Assistant takes HA's dark mode and HA's colours, so the panel matches
       whatever theme and primary colour you've picked there. */
    theme() {
      const appearance = this.appearance(), colors = {};
      if (appearance !== "ha") return { appearance, mode: appearance, colors };
      const css = getComputedStyle(this);
      for (const [k, names] of Object.entries(HA_COLORS)) {
        const c = names.map((n) => css.getPropertyValue(n).trim()).find(Boolean);
        if (c && COLOR.test(c)) colors[k] = c;
      }
      return { appearance, mode: this._hass.themes && this._hass.themes.darkMode ? "dark" : "light", colors };
    }
    setAppearance(m) {
      if (!APPEARANCES.includes(m.value)) { this.reply(m.req, false, "Not an appearance."); return; }
      /* Held here too, so a browser that blocks storage keeps the choice until the panel closes. */
      this.picked = m.value;
      try { localStorage.setItem(APPEARANCE_KEY, m.value); } catch { /* Kept for this visit only. */ }
      this.reply(m.req, true);
      this.sendTheme();
    }
    sendTheme(force) {
      const t = this.theme(), key = JSON.stringify(t);
      if (force || key !== this.sentTheme) { this.sentTheme = key; if (!force) this.post({ type: "theme", theme: t }); }
      return t;
    }
    post(msg) { if (this.port) this.port.postMessage({ v: 1, ...msg }); }

    init() {
      if (!this.frame || !this.frame.contentWindow) return;
      const channel = new MessageChannel();
      this.port = channel.port1;
      this.port.onmessage = this.onPort;
      const states = {};
      for (const e of this.mapped()) { states[e] = this.pick(this._hass.states[e], e); this.forwarded[e] = JSON.stringify(states[e]); }
      /* The only message sent to the frame's window. Whatever page is in the frame when it lands, nothing more reaches any
         page but the one holding the channel's other end. */
      this.frame.contentWindow.postMessage({ v: 1, type: "init", ...this.stored(), states, theme: this.sendTheme(true) }, "*", [channel.port2]);
      this.ready = true;
    }
    /* The frame now holds a page this element didn't build, so nothing more goes to it or comes from it. A dialog it asked
       for closes unanswered, so a request it made can't go through. */
    stop() {
      if (this.stopped) return;
      this.stopped = true;
      this.ready = false;
      this.draftOpen = false;
      if (this.port) { this.port.close(); this.port = null; }
      window.removeEventListener("message", this.onMessage);
      for (const d of this.shadow.querySelectorAll("dialog")) d.dispatchEvent(new Event("cancel", { cancelable: true }));
      if (this.frame) this.frame.removeEventListener("load", this.onLoad);
      this.frame = null;
      this.shadow.textContent = "";
      const note = make("p", STOPPED), reload = make("button", "Reload");
      note.setAttribute("role", "alert");
      reload.dataset.host = "reload";
      reload.addEventListener("click", () => location.reload());
      this.shadow.append(make("style", ":host{display:block;padding:24px 16px;font:15px/1.45 Roboto,system-ui,sans-serif}p{margin:0 0 12px}button{font:inherit;font-size:14px;min-height:40px;padding:0 16px;border-radius:20px;border:1px solid rgba(128,128,128,.5);background:none;color:inherit;cursor:pointer}"), note, reload);
    }
    stored() { return { revision: this.config.revision, zones: this.config.zones, devices: this.config.devices, room: this.config.room || {} }; }
    /* With moved, only a setup saved since is taken on; without it, whatever is stored is. */
    async reload(moved) {
      if (this.stopped) return;
      if (!this.frame) { this.start(); return; }
      let now;
      try { now = await this._hass.connection.sendMessagePromise({ type: "environment_control/config" }); } catch { return; }
      if (moved && now.revision === this.config.revision) return;
      this.config = now;
      if (this.ready) { this.post({ type: "config", ...this.stored() }); this.forward(); }
    }
    forward() {
      if (!this.ready) return;
      const changed = {};
      for (const e of this.mapped()) {
        const now = this.pick(this._hass.states[e], e), key = JSON.stringify(now);
        if (this.forwarded[e] !== key) { changed[e] = now; this.forwarded[e] = key; }
      }
      if (Object.keys(changed).length) this.post({ type: "states", states: changed });
      this.sendTheme();
    }

    /* The frame's window is heard for one thing, the built page's ready. Once the channel is handed over, the built page
       says everything on it, so a message on the window comes from a page that took its place, or from the built page
       misbehaving, and either way the frame is stopped. */
    onMessage(e) {
      if (!this.frame || e.source !== this.frame.contentWindow) return;
      const m = e.data;
      if (!m || typeof m !== "object" || m.v !== 1 || typeof m.type !== "string") return;
      if (this.port) this.stop();
      else if (m.type === "ready") this.init();
    }
    onPort(e) {
      const m = e.data;
      if (!m || typeof m !== "object" || m.v !== 1 || typeof m.type !== "string") return;
      if (m.type === "draft") { if (typeof m.open === "boolean") this.draftOpen = m.open; }
      else if (m.type === "device") this.device(m);
      else if (m.type === "save") this.save(m);
      else if (m.type === "calibrate") this.calibrate(m);
      else if (m.type === "setting") this.setting(m);
      else if (m.type === "helpers") this.helpers(m);
      else if (m.type === "automation") this.automation(m);
      else if (m.type === "automations") this.automations(m);
      else if (m.type === "activity") this.activity(m);
      else if (m.type === "history") this.history(m);
      else if (m.type === "appearance") this.setAppearance(m);
    }
    /* Setup's helper picker: number helpers and time-only date helpers, with only the allowlisted attributes. Reading the list
       links nothing. A helper becomes writable only once a save links it, and that save asks you first. */
    helpers(m) {
      if (!Number.isInteger(m.req)) return;
      const list = [];
      for (const [e, st] of Object.entries(this._hass.states)) {
        if (!HELPER.test(e) || !st) continue;
        const a = st.attributes || {};
        if (e.startsWith("input_datetime.") && !(a.has_time === true && a.has_date === false)) continue;
        const { state, attributes } = this.pick(st, e);
        list.push({ entity: e, state, attributes });
        if (list.length >= 2000) break;
      }
      this.post({ type: "result", req: m.req, ok: true, helpers: list });
    }
    /* The automation picker: every automation HA has, with its name, state, last run and area, read only. Like the helper
       list, reading it links nothing: switching one needs a save that links it, and that save asks you first. */
    automations(m) {
      if (!Number.isInteger(m.req)) return;
      const list = [], areas = this._hass.areas || {};
      for (const [e, st] of Object.entries(this._hass.states)) {
        if (!AUTOMATION.test(e) || !st) continue;
        const reg = (this._hass.entities || {})[e] || {}, area = reg.area_id && areas[reg.area_id] ? String(areas[reg.area_id].name) : "";
        const { state, attributes } = this.pick(st, e);
        list.push({ entity: e, state, attributes, area });
        if (list.length >= 2000) break;
      }
      this.post({ type: "result", req: m.req, ok: true, automations: list });
    }
    /* One zone's activity for one day. The zone must be one this element holds, so the frame can't use this to read the
       logbook for anything else. Busy and too slow come back as their own errors, so the frame can say which and retry. */
    async activity(m) {
      if (!Number.isInteger(m.req)) return;
      const zones = (this.config && Array.isArray(this.config.zones)) ? this.config.zones : [];
      if (typeof m.zone !== "string" || !zones.some((z) => z && z.id === m.zone) || typeof m.day !== "string" || !DAY.test(m.day)) return this.reply(m.req, false, "failed");
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error("timeout"), { code: "timeout" })), this.activityTimeoutMs); });
      try {
        const page = await Promise.race([this._hass.connection.sendMessagePromise({ type: "environment_control/activity", zone: m.zone, day: m.day }), late]);
        this.post({ type: "result", req: m.req, ok: true, page });
      } catch (e) {
        this.reply(m.req, false, e && ACTIVITY_CODES.includes(e.code) ? e.code : "failed");
      } finally { clearTimeout(timer); }
    }
    /* A zone's limits over a range, for the History chart. Asked by zone, metric and range, never by entity, and only the
       limits come back, so the frame can't use this to read anything else. The frame checks their shape before drawing. */
    async history(m) {
      if (!Number.isInteger(m.req)) return;
      const zones = (this.config && Array.isArray(this.config.zones)) ? this.config.zones : [];
      if (typeof m.zone !== "string" || !zones.some((z) => z && z.id === m.zone) || !HISTORY_METRICS.includes(m.metric) || !HISTORY_HOURS.includes(m.hours)) return this.reply(m.req, false, "failed");
      try {
        const answer = await this._hass.connection.sendMessagePromise({ type: "environment_control/history", zone: m.zone, metric: m.metric, hours: m.hours });
        this.post({ type: "result", req: m.req, ok: true, limits: answer && answer.limits });
      } catch { this.reply(m.req, false, "failed"); }
    }
    reply(req, ok, error, code) { if (Number.isInteger(req)) this.post({ type: "result", req, ok, ...(error ? { error } : {}), ...(code ? { code } : {}) }); }

    /* The v1 write table's device rows. Everything is checked against this element's own copy of the config and HA's
       own state, so a frame that names a device it shouldn't, or a value the device can't take, gets nothing sent. */
    async device(m) {
      const refuse = (why) => this.reply(m.req, false, why);
      if (!isId(m.id) || !ACTIONS.includes(m.action)) return refuse("Not a device or action this panel knows.");
      const d = this.config.devices.find((x) => x.id === m.id);
      if (!d || !d.entity || !d.zones.length) return refuse("That device isn't mapped to a zone.");
      const entity = d.entity, domain = entity.split(".")[0], st = this._hass.states[entity];
      if (!WRITE_DOMAINS.includes(domain)) return refuse("This panel doesn't control that kind of entity.");
      if (!st) return refuse(`Home Assistant has no ${entity}.`);
      if (st.state === "unavailable") return refuse("It's unavailable in Home Assistant.");
      const a = st.attributes, target = { entity_id: entity };
      let call = null;
      if (m.action === "turn_on" || m.action === "turn_off") call = [domain, m.action, target];
      else if (m.action === "brightness" && domain === "light" && (a.supported_color_modes || []).some((c) => c !== "onoff") && Number.isInteger(m.value) && m.value >= 1 && m.value <= 100) call = ["light", "turn_on", { ...target, brightness_pct: m.value }];
      else if (m.action === "mode" && domain === "humidifier" && typeof m.value === "string" && (a.available_modes || []).includes(m.value)) call = ["humidifier", "set_mode", { ...target, mode: m.value }];
      else if (m.action === "humidity" && domain === "humidifier" && isNum(m.value) && m.value >= a.min_humidity && m.value <= a.max_humidity) call = ["humidifier", "set_humidity", { ...target, humidity: m.value }];
      if (!call) return refuse("That value isn't one this device takes.");
      try {
        await this._hass.callService(...call);
        this.reply(m.req, true);
      } catch (err) {
        refuse(String((err && err.message) || err));
      }
    }

    /* The automation write: a zone and the id of one of its automation links, on or off. The automation is the one that zone
       links in this element's config, so a frame can switch only what a person allowed it to. One this element's config has
       as a failsafe goes off only once a person says yes here. Kept on, the answer says so by its code, since nothing went
       wrong. The frame is told when the call goes to HA, as a person can take their time. */
    async automation(m) {
      const refuse = (why) => this.reply(m.req, false, why);
      if (!isId(m.zone) || !isId(m.link) || typeof m.on !== "boolean") return refuse("Not an automation this panel knows.");
      const a = this.linkedAutomation(m.zone, m.link);
      if (typeof a === "string") return refuse(a);
      if (!m.on && this.failsafeIn(a.entity).length) {
        if (this.asking) return refuse(ASKING);
        if (!(await this.confirmOff(a.entity))) return this.reply(m.req, false, undefined, "kept");
        /* The setup can change while the question is open, and the yes was only for the automation it named. */
        const now = this.linkedAutomation(m.zone, m.link);
        if (typeof now === "string") return refuse(now);
        if (now.entity !== a.entity) return refuse(UNLINKED);
      }
      this.post({ type: "sent", req: m.req });
      try {
        await this._hass.callService("automation", m.on ? "turn_on" : "turn_off", { entity_id: a.entity });
        this.reply(m.req, true);
      } catch (err) {
        refuse(String((err && err.message) || err));
      }
    }

    /* A zone's automation link by its id, as this element's config has it now, or why it can't be switched. */
    linkedAutomation(zone, link) {
      const z = this.config.zones.find((x) => x && x.id === zone), a = z && automationLinks(z).find((x) => x.id === link);
      if (!a) return UNLINKED;
      const st = this._hass.states[a.entity];
      if (!st) return `Home Assistant has no ${a.entity}.`;
      return st.state === "unavailable" ? "It's unavailable in Home Assistant." : a;
    }
    /* The zones this element's config has an automation as a failsafe for. More than one only in a setup from before an
       automation belonged to one zone. */
    failsafeIn(entity) { return this.config.zones.filter((z) => automationLinks(z).some((a) => a.entity === entity && a.group === "failsafe")).map((z) => z.id); }

    /* The calibration write: the frame names a sensor and a value, never an entity. The entity is that sensor's own, from this
       element's config, and the value has to sit inside the entity's own limits and step. */
    async calibrate(m) {
      const refuse = (why) => this.reply(m.req, false, why);
      if (!isId(m.sensor) || !isNum(m.value)) return refuse("Not a sensor or value this panel knows.");
      const sensor = this.config.zones.flatMap((z) => z.sensors || []).find((x) => x && x.id === m.sensor);
      if (!sensor || typeof sensor.leafEntity !== "string" || sensor.leafUnused || !/^number\.[a-z0-9_]{1,200}$/.test(sensor.leafEntity)) return refuse("That sensor has no leaf temperature offset on its board.");
      const st = this._hass.states[sensor.leafEntity];
      if (!st) return refuse(`Home Assistant has no ${sensor.leafEntity}.`);
      if (st.state === "unavailable") return refuse("The board is offline.");
      const a = st.attributes || {}, steps = (m.value - a.min) / a.step;
      if (a.unit_of_measurement !== "°C") return refuse("That setting isn't in °C, so it isn't a leaf temperature offset.");
      if (!(m.value >= a.min && m.value <= a.max) || Math.abs(steps - Math.round(steps)) > 1e-6) return refuse(`It has to be between ${a.min} and ${a.max} °C, in steps of ${a.step}.`);
      try {
        await this._hass.callService("number", "set_value", { entity_id: sensor.leafEntity, value: m.value });
        this.reply(m.req, true);
      } catch (err) {
        refuse(String((err && err.message) || err));
      }
    }

    /* The setting write: a zone and the name of one of its linked settings. The helper is the one that zone links to in this
       element's config, and the value has to fit that helper's own limits and step, or be a time for a time helper. */
    async setting(m) {
      const refuse = (why) => this.reply(m.req, false, why);
      let entity;
      if (m.zone === undefined && m.name === "alertRepeat") {
        /* The one room setting: every alert's repeat rate, on the number helper the room links. */
        entity = roomHelper(this.config);
        if (!entity) return refuse("The alert repeat rate isn't linked to a helper.");
      } else {
        if (!isId(m.zone) || !SETTINGS.includes(m.name)) return refuse("Not a setting this panel knows.");
        const z = this.config.zones.find((x) => x && x.id === m.zone);
        entity = z && linkAt(z, m.name);
        if (typeof entity !== "string" || !HELPER.test(entity)) return refuse("That setting isn't linked to a helper.");
        if (/^(bands|light)\./.test(m.name) && z.linked !== true) return refuse("That zone's limits are set in Environment Control, not on its helpers.");
      }
      const st = this._hass.states[entity];
      if (!st || st.state === "unavailable") return refuse(`Home Assistant has no ${entity} it can set.`);
      let call;
      if (entity.startsWith("input_datetime.")) {
        if (typeof m.value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.value)) return refuse("That isn't a time.");
        call = ["input_datetime", "set_datetime", { entity_id: entity, time: `${m.value}:00` }];
      } else {
        const a = st.attributes || {}, steps = isNum(m.value) ? (m.value - a.min) / a.step : NaN;
        if (!isNum(m.value) || m.value < a.min || m.value > a.max || Math.abs(steps - Math.round(steps)) > 1e-6) return refuse(`It has to be between ${a.min} and ${a.max}, in steps of ${a.step}.`);
        call = ["input_number", "set_value", { entity_id: entity, value: m.value }];
      }
      try {
        await this._hass.callService(...call);
        this.reply(m.req, true);
      } catch (err) {
        refuse(String((err && err.message) || err));
      }
    }

    /* Setup changes only this integration's own storage, through its backend, which checks the whole config and the
       revision it was based on. The host keeps the backend's answer, never the frame's copy, as its config. */
    async save(m) {
      const refuse = (why) => this.reply(m.req, false, why);
      if (!Number.isInteger(m.base) || !m.config || typeof m.config !== "object") return refuse("That isn't a setup this panel can save.");
      if (JSON.stringify(m.config).length > 512 * 1024) return refuse("That setup is too large to save.");
      /* What a save makes newly controllable is worked out against the copy held here, so a frame that has seen a newer
         setup, saved in another window, would be checked against the wrong one. Read it again and hand it over instead. */
      if (m.base !== this.config.revision) { await this.reload(); return refuse("Setup was saved from somewhere else since this was opened. Reopen the panel to see it."); }
      /* Room settings ride along when the frame sends them. A frame that sends none keeps what's stored, so a save of
         something else can't drop them. */
      const room = m.config.room !== undefined ? m.config.room : this.config.room;
      const config = { zones: m.config.zones, devices: m.config.devices, ...(room === undefined ? {} : { room }) };
      /* A mapping decides what a button moves, so a device becomes controllable only once a person says yes here, outside the frame. */
      const added = this.newlyControlled(config);
      if (typeof added === "string") return refuse(added);
      /* Out of its group, a failsafe goes off with no question, so taking one out is asked about here too. */
      const moved = this.takenOut(config);
      if ((added.length || moved.length) && this.asking) return refuse(ASKING);
      if ((added.length && !(await this.confirm(added, config))) || (moved.length && !(await this.confirmOut(moved)))) return refuse("Not allowed, so nothing was saved.");
      try {
        this.config = await this._hass.connection.sendMessagePromise({ type: "environment_control/config/save", revision: m.base, config });
      } catch (err) {
        return refuse(String((err && err.message) || err));
      }
      this.post({ type: "result", req: m.req, ok: true, ...this.stored() });
      this.forward();
    }

    /* Entities this save would make controllable that aren't now. Removing one, or changing only its role or group,
       adds nothing; a failsafe changing group is asked about apart (`takenOut`). */
    newlyControlled(config) {
      if (!Array.isArray(config.devices) || !Array.isArray(config.zones)) return "That isn't a setup this panel can save.";
      /* Only a stored device spares an entity the question. A zone's lights are read, never switched, so one a zone already
         follows is asked about the first time it's mapped as a device. */
      const controlled = new Set(this.config.devices.filter((d) => d && typeof d.entity === "string" && Array.isArray(d.zones) && d.zones.length).map((d) => d.entity)), out = [];
      for (const d of config.devices) {
        if (!d || typeof d.entity !== "string" || !Array.isArray(d.zones) || !d.zones.length || controlled.has(d.entity) || out.some((x) => x.entity === d.entity)) continue;
        if (!ENTITY.test(d.entity)) return "That isn't something this panel can control.";
        if (!this._hass.states[d.entity]) return `Home Assistant has no ${d.entity}.`;
        out.push({ entity: d.entity, zones: d.zones });
      }
      /* Only a zone's own stored link spares it the question. One another zone links is asked about too: the backend
         refuses it, since an automation belongs to one zone. */
      const switched = new Set(this.config.zones.flatMap((z) => automationLinks(z).map((a) => `${z.id} ${a.entity}`)));
      for (const z of config.zones) for (const a of z && typeof z === "object" && Array.isArray(z.automations) ? z.automations : []) {
        if (!a || typeof a.entity !== "string") return "That isn't an automation this panel can switch.";
        if (!GROUPS.has(a.group)) return "That puts an automation in a group this panel doesn't know.";
        if (switched.has(`${z.id} ${a.entity}`)) continue;
        if (!AUTOMATION.test(a.entity)) return "That isn't an automation this panel can switch.";
        if (!this._hass.states[a.entity]) return `Home Assistant has no ${a.entity}.`;
        const had = out.find((x) => x.entity === a.entity);
        if (had) { had.zones.push(z.id); continue; }
        out.push({ entity: a.entity, zones: [z.id], automation: true, failsafe: a.group === "failsafe", to: GROUPS.get(a.group) });
      }
      /* A sensor's offset link decides which number a calibration writes, and the setup names the sensor, so the number is
         asked about by its own name and device the first time any sensor links it. It's elsewhere unless every sensor
         linking it has its id and all its readings on the number's own device, which is what the backend holds it to. */
      const offsets = new Set(offsetLinks(this.config));
      for (const z of config.zones) for (const x of z && typeof z === "object" && Array.isArray(z.sensors) ? z.sensors : []) {
        if (!x || typeof x.leafEntity !== "string" || x.leafUnused) continue;
        const e = x.leafEntity;
        if (!/^number\.[a-z0-9_]{1,200}$/.test(e)) return "That isn't a leaf temperature offset this panel can set.";
        if (offsets.has(e)) continue;
        if (!this._hass.states[e]) return `Home Assistant has no ${e}.`;
        const on = this.deviceOf(e), readings = Object.values(x.entities && typeof x.entities === "object" ? x.entities : {}).filter((r) => typeof r === "string");
        const elsewhere = !on || on !== x.id || !readings.length || readings.some((r) => this.deviceOf(r) !== on);
        const had = out.find((o) => o.entity === e);
        if (had) { if (!had.zones.includes(z.id)) had.zones.push(z.id); if (elsewhere) had.elsewhere = true; continue; }
        out.push({ entity: e, zones: [z.id], offset: true, elsewhere });
      }
      const linked = new Set([...this.config.zones.flatMap(helperLinks), ...(roomHelper(this.config) ? [roomHelper(this.config)] : [])]);
      for (const z of config.zones) for (const e of z && typeof z === "object" ? helperLinks(z) : []) {
        if (linked.has(e) || out.some((x) => x.entity === e)) continue;
        if (!this._hass.states[e]) return `Home Assistant has no ${e}.`;
        out.push({ entity: e, zones: [z.id], helper: true });
      }
      const repeat = config.room && config.room.alertRepeat;
      if (repeat !== undefined && !roomHelper(config)) return "The alert repeat rate can only link to a number helper.";
      /* Every alert waits as long as this one says, so it's asked about even when a zone links the helper already. */
      if (repeat !== undefined && repeat !== roomHelper(this.config)) {
        if (!this._hass.states[repeat]) return `Home Assistant has no ${repeat}.`;
        const had = out.find((x) => x.entity === repeat);
        if (had) had.room = true;
        else out.push({ entity: repeat, zones: [], helper: true, room: true });
      }
      return out;
    }
    /* Automations the stored setup has as failsafes that this save links in any other group, with the zones each is a
       failsafe for and the group it goes to. Judged by the automation, not the link, so a new id or another zone changes
       nothing. One the save unlinks isn't among them: the panel can't switch it any more. */
    takenOut(config) {
      const out = [];
      for (const z of config.zones) for (const a of automationLinks(z)) {
        const zones = a.group === "failsafe" || out.some((x) => x.entity === a.entity) ? [] : this.failsafeIn(a.entity);
        if (zones.length) out.push({ entity: a.entity, zones, automation: true, to: GROUPS.get(a.group) });
      }
      return out;
    }
    deviceOf(entity) { return ((this._hass.entities || {})[entity] || {}).device_id || null; }
    /* A zone's name as the dialog says it. A stored zone goes by its stored name, so a save can't word its own question
       by renaming the zone with it. A zone new in the save has only the name the save gives it. Either is held to one line
       that can't turn the text around it. */
    zoneShown(id, config) {
      const named = (c) => (c.zones || []).find((z) => z && z.id === id);
      return shownName((named(this.config) || named(config) || {}).name);
    }
    /* What an entity is, where it is and what it does comes from Home Assistant's own state and registries, never from the
       frame. Only a zone's name is the panel's own (`zoneShown`). All of it is set as text. */
    describe(item, config) {
      const st = this._hass.states[item.entity], reg = (this._hass.entities || {})[item.entity] || {}, areas = this._hass.areas || {};
      const area = reg.area_id && areas[reg.area_id] ? shownName(areas[reg.area_id].name) : null;
      /* A zone is matched to the area by its whole name, and said by the first 100 characters of it. */
      const names = item.zones.map((id) => this.zoneShown(id, config)).filter((n) => n !== null), zones = names.map((n) => n.slice(0, 100));
      const domain = item.entity.split(".")[0], a = (st && st.attributes) || {};
      /* An offset is named with the device HA has its number on, so a number on any other device shows for what it is. The
         line stands out only when that isn't the device its sensor's readings are on. */
      const device = item.offset ? (this._hass.devices || {})[reg.device_id] : null, deviceName = device && (device.name_by_user || device.name);
      const range = Number.isFinite(a.min) && Number.isFinite(a.max) ? `Its value can be set between ${a.min} and ${a.max}${a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ""}.` : "Its value can be set.";
      const can = item.offset ? `A leaf temperature offset. ${range}` : item.room ? "Its value can be changed. Every alert's repeat rate comes from it." : item.helper ? "Its value can be changed." : item.automation ? "Can be switched on and off. While it's off, Home Assistant doesn't run it." : domain === "light" && !(a.supported_color_modes || []).some((c) => c !== "onoff") ? CAN.switch : CAN[domain];
      /* Zone names are the user's own and can be a single letter, so each is named as an area or zone, and every line ends in
         a full stop, so a short name never reads as text cut off. */
      /* Automations rarely have an area, so only a failsafe is flagged, because switching one off stops it protecting hardware,
         and one only its name says is a failsafe, because it would go off with no question. */
      const flag = item.offset ? (deviceName ? `On the ${deviceName} device in Home Assistant.` : device ? "On a device with no name in Home Assistant." : "Isn't on a device in Home Assistant.")
        : item.automation ? (item.failsafe ? "Linked as a failsafe. Once allowed, the panel can switch it off." : FAILSAFE_NAME.test(`${item.entity} ${a.friendly_name}`) ? "Its name says it's a failsafe, but it isn't going under Failsafes. It could then be switched off without a question." : "") : item.helper ? "" : !area ? "Has no area in Home Assistant." : names.some((n) => n.toLowerCase() === area.toLowerCase()) ? "" : `In the ${area} area in Home Assistant, not in the ${zones.join(" or ")} area${zones.length > 1 ? "s" : ""}.`;
      const facts = [reg.platform, area].filter(Boolean).map(String).join(", ");
      return { name: String(a.friendly_name || item.entity), facts: facts ? `${facts}.` : "", can, flag, plain: !!item.offset && !item.elsewhere, zones };
    }
    /* The question before a save, listing everything it would let the panel control. */
    confirm(items, config) {
      const rows = items.map((it) => ({ it, ...this.describe(it, config) }));
      const zones = [...new Set(rows.flatMap((r) => r.zones))];
      const item = (r) => entry(r.it.entity, make("span", r.facts ? `${r.name}. ${r.facts}` : `${r.name}.`), ...(r.it.to ? [make("span", `Goes under ${r.it.to}.`)] : []), make("span", r.can), ...(r.flag ? [make(r.plain ? "span" : "strong", r.flag)] : []));
      /* Devices move hardware, an automation switched off stops doing its job, and an offset is written to whatever
         number it names, so all three are always listed. Helpers fold away under a count, since a new zone can bring many,
         and start open only when one is the room's alert repeat rate, which goes first: every alert follows that one. */
      const devices = rows.filter((r) => !r.it.helper && !r.it.automation && !r.it.offset), autos = rows.filter((r) => r.it.automation), offsets = rows.filter((r) => r.it.offset), helpers = [...rows.filter((r) => r.it.room), ...rows.filter((r) => r.it.helper && !r.it.room)], list = make("ul");
      list.append(...[...devices, ...autos, ...offsets].map(item));
      const fold = make("details"), hlist = make("ul");
      fold.append(make("summary", `${helpers.length} helper${helpers.length > 1 ? "s" : ""}: values can be changed.`), hlist);
      hlist.append(...helpers.map(item));
      fold.open = helpers.some((r) => r.it.room);
      const count = (n, word) => (n ? `${n} ${word}${n > 1 ? "s" : ""}` : "");
      const parts = [count(devices.length, "device"), count(autos.length, "automation"), count(offsets.length, "leaf offset"), count(helpers.length, "helper")].filter(Boolean);
      return this.question({
        title: "Allow Environment Control to control these?",
        text: forZones(zones, "Allow only what you meant to add: once allowed, the panel can control it from now on."),
        body: [...(list.childElementCount ? [list] : []), ...(helpers.length ? [fold] : [])],
        no: "Cancel", yes: `Allow ${parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts.join(" and ")}`, look: "allow",
      });
    }
    /* The question before a failsafe goes off: which one, in Home Assistant's own words, and what stops while it's off. */
    confirmOff(entity) {
      const { name, zones } = this.describe({ entity, zones: this.failsafeIn(entity), automation: true }, this.config), list = make("ul");
      list.append(entry(entity, make("span", `${name}.`), make("strong", "It puts hardware back when something goes wrong. While it's off, Home Assistant won't do that.")));
      return this.question({ title: "Switch off this failsafe?", text: forZones(zones, "You can switch it on again at any time."), body: [list], no: "Keep it on", yes: "Switch off", look: "leave" });
    }
    /* The question before a save takes failsafes out of their group, after which they switch off with no question. */
    confirmOut(items) {
      const rows = items.map((it) => ({ it, ...this.describe(it, this.config) })), list = make("ul"), one = items.length === 1;
      list.append(...rows.map((r) => entry(r.it.entity, make("span", `${r.name}.`), make("span", `Moves from Failsafes to ${r.it.to}.`), make("strong", "Once moved, it can be switched off without this question."))));
      return this.question({ title: `Take ${one ? "this" : "these"} out of Failsafes?`, text: forZones([...new Set(rows.flatMap((r) => r.zones))]), body: [list], no: `Keep ${one ? "it" : "them"} there`, yes: `Take ${one ? "it" : "them"} out`, look: "leave" });
    }
    /* Asks one thing and gives the answer. The yes stays off for ARM_MS after the dialog appears or comes back into view,
       and only a person's own click on it counts. Closed any other way, the answer is a no. One is open at a time, so a
       caller looks at `asking` first. */
    question(q) {
      this.asking = true;
      return new Promise((resolve) => {
        const t = this.theme(), dlg = make("dialog", undefined, t.mode);
        if (t.colors.primary) { dlg.style.setProperty("--p", t.colors.primary); dlg.style.setProperty("--on-p", onColor(t.colors.primary)); }
        dlg.setAttribute("aria-labelledby", "ec-confirm-title");
        const title = make("h2", q.title);
        title.id = "ec-confirm-title"; title.tabIndex = -1;
        const cancel = make("button", q.no), allow = make("button", q.yes, q.look);
        cancel.dataset.host = "cancel"; allow.dataset.host = "allow";
        const row = make("div", undefined, "row"); row.append(cancel, allow);
        dlg.append(make("style", DIALOG_CSS), title, make("p", q.text), ...q.body, row);
        let timer;
        const arm = () => { allow.disabled = true; clearTimeout(timer); timer = setTimeout(() => { allow.disabled = false; }, ARM_MS); };
        const seen = () => { if (document.visibilityState === "visible") arm(); };
        const finish = (yes) => {
          clearTimeout(timer);
          document.removeEventListener("visibilitychange", seen); window.removeEventListener("focus", arm);
          dlg.close(); dlg.remove(); this.asking = false;
          /* The dialog took the keyboard from the frame, and closing it doesn't give it back. */
          if (this.frame && !this.stopped) this.frame.focus({ preventScroll: true });
          resolve(yes);
        };
        allow.addEventListener("click", (e) => { if (e.isTrusted && !allow.disabled) finish(true); });
        cancel.addEventListener("click", () => finish(false));
        dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
        document.addEventListener("visibilitychange", seen); window.addEventListener("focus", arm);
        this.shadow.append(dlg);
        dlg.showModal();
        title.focus();
        arm();
      });
    }
    askLeave() {
      this.asking = true;
      return new Promise((resolve) => {
        const t = this.theme(), dlg = make("dialog", undefined, t.mode);
        dlg.setAttribute("aria-labelledby", "ec-leave-title");
        const title = make("h2", "Discard unsaved changes?");
        title.id = "ec-leave-title"; title.tabIndex = -1;
        const keep = make("button", "Keep editing"), leave = make("button", "Discard and leave", "leave");
        keep.dataset.host = "keep"; leave.dataset.host = "leave";
        const row = make("div", undefined, "row"); row.append(keep, leave);
        dlg.append(make("style", DIALOG_CSS), title, make("p", "Environment Control has changes you haven't applied. Leaving discards them, and nothing is sent to Home Assistant."), row);
        const finish = (yes) => { dlg.close(); dlg.remove(); this.asking = false; resolve(yes); };
        keep.addEventListener("click", () => finish(false));
        leave.addEventListener("click", () => finish(true));
        dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
        this.shadow.append(dlg);
        dlg.showModal();
        title.focus();
      });
    }
  }
  if (!customElements.get("environment-control-panel")) customElements.define("environment-control-panel", EnvironmentControlPanel);
})();
