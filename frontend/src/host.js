// @ts-check
/* The panel element Home Assistant mounts, and the only code that holds your login. The whole UI runs in a sandboxed
   frame with its own origin, whose policy lets it fetch and load nothing, and this element is its only way to Home
   Assistant. It talks only to the page it built, over a channel that page alone holds, and removes the frame if that
   page is replaced. It hands the frame the stored setup, the states of mapped entities with allowlisted attributes, HA's
   theme colours, each checked to be a plain colour, and, when Setup asks, the backend's catalog of what HA has, which
   carries no hardware identifiers, addresses or serials. Anything the frame sends that isn't on the allowlist is dropped.

   It saves Setup to the integration's own storage through the backend, and asks you first, in a dialog it draws itself,
   before a save makes any device controllable, links a helper, links an automation or links a number as a sensor's leaf
   offset. It asks the same way before a failsafe is switched off, and before a save takes one out of Failsafes. It is
   the only code that calls a service, and only for its fixed write table: a mapped device on or off, its brightness,
   mode or target humidity; a sensor's leaf temperature offset; a zone's linked helper, or the room's; a zone's linked
   automation on or off. Each is checked here against the setup this element fetched itself and HA's own state, never the
   frame's copy, and the frame never names an entity or a service.
   Kept small and dependency-free on purpose, because it runs with full trust, and shipped exactly as written. */
import FRAME_HTML from "./frame.js";

/* Only what the UI draws. Anything else an integration puts in its attributes stays here. */
const ATTRS = ["friendly_name", "brightness", "supported_color_modes", "mode", "available_modes", "humidity", "current_humidity", "min_humidity", "max_humidity", "target_humidity_step", "min", "max", "step", "unit_of_measurement"];
const HELPER = /^input_(number|datetime)\.[a-z0-9_]{1,200}$/;
const SENSOR = /^sensor\.[a-z0-9_]{1,200}$/;
/* On and off entities a zone can follow for day and night or for red lights: read, never switched from here. */
const ON_OFF = /^(switch|light|input_boolean)\.[a-z0-9_]{1,200}$/;
const ENTITY = /^(switch|light|fan|humidifier)\.[a-z0-9_]{1,200}$/;
const NUMBER = /^number\.[a-z0-9_]{1,200}$/;
/* Characters a name can't bring into the host's dialog: control characters, and those that turn the text after them. */
const UNSHOWN = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/* A zone's or an area's name as the dialog compares and says it: without those. */
/** @param {any} name @returns {string | null} */
const shownName = (name) => (typeof name === "string" ? name.replace(UNSHOWN, "") : null);
const ITEM_ID = /^[A-Za-z0-9_-]{1,64}$/;
/* Automations a zone links can be switched on and off, and nothing else: Home Assistant keeps running them. Of an
   automation the UI draws only its name and when it last ran, so nothing else of it is handed over: not its id, and
   not its mode, which is on the list above for what a dehumidifier is set to. */
const AUTOMATION_ATTRS = ["friendly_name", "last_triggered"];
const AUTOMATION = /^automation\.[a-z0-9_]{1,200}$/;
const LINK_ID = /^[a-z0-9_-]{1,64}$/;
const NUMBER_HELPER = /^input_number\.[a-z0-9_]{1,200}$/;
/** @param {any} z @returns {{id: string, entity: string, group?: unknown}[]} */
const automationLinks = (z) => (z && Array.isArray(z.automations) ? z.automations : []).filter((/** @type {any} */ a) => a && typeof a.id === "string" && LINK_ID.test(a.id) && typeof a.entity === "string" && AUTOMATION.test(a.entity));
/* The groups an automation can be linked in, by the names the panel shows them under. */
/** @type {Map<unknown, string>} */
const GROUPS = new Map([["alert_day", "Day alerts"], ["alert_night", "Night alerts"], ["alert_device", "Device alerts"], ["failsafe", "Failsafes"], ["control", "Control"]]);
/* A name that says an automation is a failsafe, looked for in its entity id and in Home Assistant's name for it. */
const FAILSAFE_NAME = /fail[ _-]?safe/i;
const UNLINKED = "That zone doesn't link that automation.";
/* The room's own setting: the number helper every alert's repeat rate comes from. */
/** @param {any} config @returns {string | null} */
const roomHelper = (config) => { const e = config && config.room && config.room.alertRepeat; return typeof e === "string" && NUMBER_HELPER.test(e) ? e : null; };
const CELSIUS = ["°C", "℃"];
/* What a device's control can ask for, and the roles a control is shown for. A device whose role isn't said, or is
   Other, has no control in the panel, so nothing is sent to it either. */
const ACTIONS = ["turn_on", "turn_off", "brightness", "mode", "humidity"];
/* A device that says its target moves in steps takes only a target on one of them: this room's dehumidifiers step by 5
   and take anything between without a word, changing nothing. One that names no step takes any whole percent. */
/** @param {number} value @param {number} min @param {unknown} step */
const onStep = (value, min, step) => !(typeof step === "number" && Number.isFinite(step) && step > 0) || Math.abs((value - min) / step - Math.round((value - min) / step)) < 1e-9;
const CONTROL_ROLES = ["Dehumidifier", "Humidifier", "Air conditioner", "Heater", "Fan", "Light"];
/* The ranges the panel draws: the light card's 4 hours and the History card's four. The backend holds the same list. */
const HISTORY_HOURS = [4, 6, 24, 72, 168];
/* The readings a zone's limits can be asked for over a range, the backend's reading slots. */
const READINGS = ["temperature", "humidity", "vpd", "light", "moisture", "ec"];
/* A history answer's limits are rebuilt from the backend's shape: each limit day and night, and day or night itself, as
   steps of a time in the range and a value, no more of them than the backend keeps. A limit far past any reading is
   junk, and anything off this shape drops the limits whole, so the chart falls back to the limits as they are now. */
const LIMIT_SLOTS = ["min", "low", "target", "high", "max"];
const LIMIT_STEPS = 200;
const LIMIT_ABS = 1e6;
/** @param {any} l @param {unknown} start @param {unknown} end */
function limitsAnswer(l, start, end) {
  if (!l || typeof l !== "object" || typeof start !== "number" || typeof end !== "number" || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  /* A second either side, for times the backend rounds. */
  /** @param {unknown} t */
  const inRange = (t) => typeof t === "number" && Number.isFinite(t) && t >= start - 1 && t <= end + 1;
  /** @param {unknown} s @param {(v: unknown) => boolean} ok @returns {[number, unknown][] | null} */
  const steps = (s, ok) =>
    Array.isArray(s) && s.length >= 1 && s.length <= LIMIT_STEPS && s.every((x, i) => Array.isArray(x) && x.length === 2 && inRange(x[0]) && (i === 0 || x[0] >= s[i - 1][0]) && ok(x[1]))
      ? s.map((x) => [x[0], x[1]])
      : null;
  /** @param {unknown} v */
  const value = (v) => v === null || (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= LIMIT_ABS);
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const p of ["day", "night"]) {
    const side = l[p];
    if (!side || typeof side !== "object" || Array.isArray(side)) return null;
    /** @type {Record<string, unknown>} */
    const slots = {};
    for (const s of LIMIT_SLOTS) {
      const got = steps(side[s], value);
      if (!got) return null;
      slots[s] = got;
    }
    out[p] = slots;
  }
  const period = steps(l.period, (v) => v === null || v === "day" || v === "night");
  if (!period || !(l.known_from === null || inRange(l.known_from))) return null;
  return { ...out, period, known_from: l.known_from };
}
/* The backend's own limits on a page of Activity: a local day, which is 25 hours across a clock change, of at most 500
   rows. A page may end as far ahead as a day can, because the frame asks for today whole. */
const ACTIVITY_HOURS = 25;
const ACTIVITY_ROWS = 500;
/* The Activity command's error codes. They reach the frame so it can tell a busy or slow logbook, worth another try,
   from a refusal. */
const ACTIVITY_CODES = ["unauthorized", "not_found", "invalid_format", "busy", "no_logbook", "timeout"];
/* An Activity answer is copied key by key, so whatever a later backend adds reaches the frame only once it is named here. */
/** @param {any} o @param {string[]} keys */
const copy = (o, keys) => Object.fromEntries(keys.filter((k) => o && (o[k] === null || ["string", "number", "boolean"].includes(typeof o[k]))).map((k) => [k, o[k]]));
/** @param {any} t */
const copyTrigger = (t) => copy(t, ["kind", "name"]);
/** @param {any} e */
function activityEntry(e) {
  if (e && e.kind === "run") return { ...copy(e, ["kind", "when", "entity", "name", "count", "first", "last"]), trigger: copyTrigger(e.trigger) };
  if (e && e.kind === "sensor") return { ...copy(e, ["kind", "when", "sensor", "name", "reading", "state", "since"]), ...(e.cause ? { cause: copy(e.cause, ["type"]) } : {}) };
  if (!e || (e.kind !== "device" && e.kind !== "automation")) return null;
  const c = e.cause || {};
  return { ...copy(e, ["kind", "when", "entity", "name", "state"]), cause: { ...copy(c, ["type", "name", "entity"]), ...(c.trigger ? { trigger: copyTrigger(c.trigger) } : {}) } };
}
/* A climate row is worded from its metric, level and value, so each is checked against what the panel words and a row
   that fails is dropped whole, as is one timed outside the page asked for. The limit and period ride along only when
   they are of the right kind. */
const CLIMATE_METRICS = ["temperature", "humidity", "vpd"];
const CLIMATE_LEVELS = ["ok", "low", "high", "critlow", "crithigh"];
const CLIMATE_LIMITS = ["min", "low", "high", "max"];
/** @param {unknown} v @returns {v is number} */
const finiteNumber = (v) => typeof v === "number" && Number.isFinite(v);
/** @param {any} e @param {number} start @param {number} end */
function climateEntry(e, start, end) {
  if (!finiteNumber(e.when) || e.when < start || e.when >= end || !finiteNumber(e.value)) return null;
  if (!CLIMATE_METRICS.includes(e.metric) || !CLIMATE_LEVELS.includes(e.level)) return null;
  return {
    kind: "climate", when: e.when, metric: e.metric, level: e.level, value: e.value,
    ...(CLIMATE_LIMITS.includes(e.limit) && finiteNumber(e.limit_value) ? { limit: e.limit, limit_value: e.limit_value } : {}),
    ...(e.period === "day" || e.period === "night" ? { period: e.period } : {}),
  };
}
/* The backend's own limit, checked here too so a frame can't make this element send something huge. */
const MAX_CONFIG_BYTES = 512 * 1024;
/* The backend's answer to a save built on an older setup than it holds, word for word, so the frame treats both alike. */
const CONFLICT = "Setup was saved from somewhere else since this was opened. Reopen the panel to see it.";
/* What a request gets when it would need a question while another is open. */
const ASKING = "Home Assistant is already asking you about another change.";
/* The yes stays off this long after a dialog appears or comes back into view, so a tap aimed at something else can't land on it. */
const ARM_MS = 1000;
const STOPPED = "Environment Control stopped the panel because its page was replaced after it opened. Reload to open it again.";
/** @type {Record<string, string>} */
const CAN = { switch: "Can be switched on and off.", fan: "Can be switched on and off.", light: "Can be switched on and off and dimmed.", humidifier: "Can be switched on and off, and its mode and target humidity set." };
/* The settings a zone can link to a helper. */
const SETTINGS = ["day", "night", "morning", "daylight", "evening", "light.dayMin", "light.nightMax",
  ...["day", "night"].flatMap((p) => ["temperature", "humidity", "vpd"].flatMap((k) => ["min", "target", "max"].map((slot) => `bands.${p}.${k}.${slot}`)))];
/** @param {any} z @param {string} name */
const linkAt = (z, name) => name.split(".").reduce((o, key) => (o && typeof o === "object" ? o[key] : undefined), z.helpers || {});
/** @param {any} z */
const helperLinks = (z) => SETTINGS.map((n) => linkAt(z, n)).filter((e) => typeof e === "string" && HELPER.test(e));
/* The numbers the setup links as sensors' leaf temperature offsets, where in use: each is what a calibration writes. */
/** @param {any} config @returns {string[]} */
const offsetLinks = (config) => ((config && config.zones) || []).flatMap((/** @type {any} */ z) => (z && Array.isArray(z.sensors) ? z.sensors : []))
  .filter((/** @type {any} */ x) => x && typeof x.leafEntity === "string" && !x.leafUnused).map((/** @type {any} */ x) => x.leafEntity);
/* HA's own theme colours, read from this element where HA's theme lands, each the first of its names that holds a plain
   colour. Anything else, such as a url() or a value carrying a semicolon, is left behind and the frame keeps its own. */
/** @type {Record<string, string[]>} */
const HA_COLORS = { primary: ["--primary-color"], bg: ["--primary-background-color"], card: ["--ha-card-background", "--card-background-color"],
  tile: ["--secondary-background-color"], fg: ["--primary-text-color"], muted: ["--secondary-text-color"], line: ["--divider-color"] };
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|[a-z]{3,20})$/i;
/* Appearance is per device, as HA's own theme choice is, so it lives in this browser rather than in the panel's storage. */
const APPEARANCES = ["ha", "light", "dark"], APPEARANCE_KEY = "environment-control-appearance";
/* HA's own test for a click it turns into a page change (isNavigationClick in its frontend): a plain left click on a
   same-origin link with no target. HA leaves a click alone once something has cancelled it, which is how this holds the
   page. Its sidebar entries are links like this, inside open shadow roots, so they show in the click's path. */
/** @param {MouseEvent} e @returns {HTMLAnchorElement | null} */
const leavingVia = (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return null;
  const a = /** @type {HTMLAnchorElement | undefined} */ (e.composedPath().find((n) => /** @type {Element} */ (n).tagName === "A"));
  if (!a || a.target || a.hasAttribute("download") || a.getAttribute("rel") === "external") return null;
  let url;
  try { url = new URL(a.href); } catch { return null; }
  if (url.origin !== location.origin) return null;
  return url.pathname + url.search + url.hash === location.pathname + location.search + location.hash ? null : a;
};
/* Dark text on a light primary colour, white on any other. */
/** @param {string} c */
const onColor = (c) => {
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})/i.exec(c);
  const rgb = hex ? (hex[1].length === 3 ? [...hex[1]].map((d) => d + d) : /** @type {string[]} */ (hex[1].match(/../g))).map((x) => parseInt(x, 16))
    : ((/^rgba?\(([^)]*)\)/i.exec(c) || [])[1] || "").split(",").slice(0, 3).map(parseFloat);
  return rgb.length === 3 && rgb.every(Number.isFinite) && (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) / 255 > 0.6 ? "#111111" : "#FFFFFF";
};
/* A reload turned down with Later isn't asked for again for this long. */
const RELOAD_QUIET_MS = 10 * 60_000;
/* The browser's Navigation API, where it has one. */
/** @returns {any} */
const navigation = () => /** @type {any} */ (window).navigation;
/** @param {string} tag @param {string} [text] @param {string} [cls] */
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
/* What a dialog says under its title: the zones it's about, if any, then the rest. The room's own helper is about none. */
/** @param {string[]} zones @param {string} [rest] */
const forZones = (zones, rest) => [zones.length ? `For the ${zones.join(" and ")} zone${zones.length > 1 ? "s" : ""}.` : "", rest].filter(Boolean).join(" ");
/* An entity in a dialog's list: its id, then each line said of it. */
/** @param {string} entity @param {HTMLElement[]} lines */
const entry = (entity, ...lines) => { const li = make("li"); li.append(make("code", entity), ...lines); return li; };
const DIALOG_CSS = `dialog{max-width:min(560px,calc(100vw - 32px));max-height:calc(100dvh - 32px);box-sizing:border-box;border:0;border-radius:16px;padding:20px;font:15px/1.45 Roboto,system-ui,sans-serif;background:#FFFFFF;color:#212121;box-shadow:0 12px 40px rgba(0,0,0,.35)}
  dialog.dark{background:#1C1C1C;color:#E1E1E1}dialog::backdrop{background:rgba(0,0,0,.55)}
  h2{margin:0 0 6px;font-size:19px;font-weight:500;outline:none}p{margin:0 0 12px;opacity:.8;font-size:14px}
  ul{list-style:none;margin:0 0 16px;padding:0;max-height:50dvh;overflow:auto}li{padding:10px 0;border-top:1px solid rgba(128,128,128,.3);display:flex;flex-direction:column;gap:2px}
  code{font:600 14px ui-monospace,monospace;overflow-wrap:anywhere}span{font-size:13px;opacity:.8}strong{font-size:13px;font-weight:500;color:#D32F2F}dialog.dark strong{color:#EF9A9A}
  .row{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}button{font:inherit;font-size:14px;min-height:40px;padding:0 16px;border-radius:20px;border:1px solid rgba(128,128,128,.5);background:none;color:inherit;cursor:pointer}
  summary{cursor:pointer;margin:0 0 8px;font-size:14px}details ul{max-height:30dvh}button.allow{background:var(--p,#03A9F4);border-color:var(--p,#03A9F4);color:var(--on-p,#FFFFFF)}
  button.leave{color:#D32F2F;border-color:#D32F2F}dialog.dark button.leave{color:#EF9A9A;border-color:#EF9A9A}button:disabled{opacity:.45;cursor:default}`;

/* Something a save would let the panel move, switch or set, which a person is asked about first. */
/** @typedef {{entity: string, zones: string[], helper?: boolean, automation?: boolean, failsafe?: boolean, room?: boolean, offset?: boolean, elsewhere?: boolean, to?: string}} Asked */

class EnvironmentControlPanel extends HTMLElement {
  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: "closed" });
    /** @type {Record<string, string>} */
    this.forwarded = {};
    /** @type {any} */
    this._hass = null;
    /** @type {any} */
    this.config = null;
    /** @type {HTMLIFrameElement | null} */
    this.frame = null;
    /** @type {MessagePort | null} */
    this.port = null;
    this.ready = false;
    this.stopped = false;
    /* A sandboxed page can always load another page into its own frame, and no sandbox flag or policy prevents it. The
       page that replaced it has none of the built page's policy, so the first load is the only one this element serves. */
    this.loads = 0;
    this.onLoad = () => { if (++this.loads > 1) this.stop(); };
    this.draftOpen = false;
    this.passing = false;
    /** @type {string | null} */
    this.passUrl = null;
    this.asking = false;
    /** @type {string | null} */
    this.picked = null;
    /** @type {string | undefined} */
    this.sentTheme = undefined;
    /** @type {(() => void) | null} */
    this.onReady = null;
    this._narrow = false;
    /* Until when a reload turned down with Later stays quiet. */
    this.reloadQuietUntil = 0;
    /* Back inside the panel. The frame's pages aren't in the browser's history, so a back gesture left the panel, and
       on Android the app. While the frame has somewhere to go back to, one history entry of this page's own is kept in
       front. Going back from it is heard here and passed to the frame, which steps back and says whether to keep one. */
    this.backArmed = false;
    this.backSkips = 0;
    /** @param {PopStateEvent} e */
    this.onPop = (e) => {
      if (this.backSkips > 0) { this.backSkips--; return; }
      if (!this.backArmed || (e.state && e.state.ecBack)) return;
      this.backArmed = false;
      /* A dialog of this element's own is in front of the frame, so it's what a step back closes, as Escape does. */
      if (this.asking) { this.closeDialogs(); this.armBack(true); }
      else if (this.ready) this.post({ type: "back" });
    };
    /* Nothing tells this page when another window saves, and what may be switched or written goes by the setup held here.
       So what's stored is read again when the page comes back into view, and once a minute while it's in view, for a
       screen that was left on. */
    this.onSeen = () => { if (this.ready && !document.hidden) this.reload(true); };
    /** @type {ReturnType<typeof setInterval> | undefined} */
    this.seenTimer = undefined;
    this.onMessage = this.onMessage.bind(this);
    this.onPort = this.onPort.bind(this);
    /* The frame has no allow-modals, so it can't ask before the page closes. It says whether a draft is open, and this
       raises the browser's own leave prompt instead. The worst a compromised frame can do with that is ask needlessly. */
    /** @param {BeforeUnloadEvent} e */
    this.onUnload = (e) => { if (this.draftOpen) { e.preventDefault(); e.returnValue = ""; } };
    /* HA's sidebar changes pages without unloading this one, so the browser never asks. A link click that would take HA
       elsewhere is held here first, before HA's own listener, and goes ahead only once you say so. */
    /** @param {MouseEvent} e */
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
    /* Navigation with no click to hold: the back gesture, a notification tap, the quick bar, a Companion app command.
       Only the browser's Navigation API sees these, and the panel is used in the Companion app, whose Android WebView has
       it. Each is held while a draft is open and goes ahead only once you say so, the way HA's own navigate() does it:
       history first, then location-changed for its router, or the same history step again for back and forward. A
       navigation the browser won't let a page cancel goes ahead, and the leave prompt covers one that unloads the page. */
    /** @param {any} e */
    this.onNavigate = (e) => {
      if (!this.draftOpen || !e.cancelable || !e.destination.sameDocument) return;
      const url = String(e.destination.url);
      if (this.passing || url === this.passUrl) { this.passUrl = null; return; }
      if (url === location.href) return;
      e.preventDefault();
      if (this.asking) return;
      const type = e.navigationType, key = e.destination.key;
      this.askLeave().then((go) => {
        if (!go) return;
        this.passUrl = url;
        if (type === "traverse") { navigation().traverseTo(key); return; }
        const replace = type === "replace";
        if (replace) history.replaceState(null, "", url); else history.pushState(null, "", url);
        window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace } }));
      });
    };
  }
  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first) this.start(); else this.forward();
    if (this.frame && this.stale()) this.askReload();
  }
  /* After an update HA serves the new release from a new path and registers the panel there, but a page that stayed
     open, a browser tab or the Companion app, keeps this element: a custom element can't be defined twice, so HA goes on
     building the panel from the old code until the page reloads. HA's panel list says where the panel now comes from;
     when that isn't where this element was loaded from, an update has happened behind an open page. */
  stale() {
    const panel = this._hass && this._hass.panels && this._hass.panels["environment-control"];
    const url = panel && panel.config && panel.config._panel_custom && panel.config._panel_custom.module_url;
    if (typeof url !== "string") return false;
    try { return new URL(url, location.origin).pathname !== new URL(import.meta.url).pathname; } catch { return false; }
  }
  /* Only a yes or a no is taken from the frame. The worst a compromised frame can do with it is hold one back gesture,
     which the next one gets past, since an entry is only ever added once per answer. */
  /** @param {boolean} on */
  armBack(on) {
    if (on && !this.backArmed) {
      this.backArmed = true;
      history.pushState({ ecBack: true }, "", location.href);
    } else if (!on && this.backArmed) {
      this.backArmed = false;
      if (history.state && history.state.ecBack) { this.backSkips++; history.back(); }
    }
  }

  /* Asks in a dialog of its own, over the page, since a bar across the top was easy to miss. Later keeps the old panel
     in use, so a draft can still be applied before reloading, and it's asked again after a while. */
  askReload() {
    if (this.asking || Date.now() < this.reloadQuietUntil) return;
    this.asking = true;
    const t = this.theme(), dlg = /** @type {HTMLDialogElement} */ (make("dialog", undefined, t.mode));
    if (t.colors.primary) { dlg.style.setProperty("--p", t.colors.primary); dlg.style.setProperty("--on-p", onColor(t.colors.primary)); }
    dlg.setAttribute("aria-labelledby", "ec-reload-title");
    const title = make("h2", "Environment Control was updated");
    title.id = "ec-reload-title"; title.tabIndex = -1;
    const text = this.draftOpen
      ? "Reload to use the new version. You have changes that aren't applied yet, and reloading discards them: choose Later to apply them first."
      : "Reload to use the new version.";
    const later = make("button", "Later"), reload = make("button", "Reload", "allow");
    later.dataset.host = "later"; reload.dataset.host = "reload";
    const row = make("div", undefined, "row"); row.append(later, reload);
    dlg.append(make("style", DIALOG_CSS), title, make("p", text), row);
    const close = () => { dlg.close(); dlg.remove(); this.asking = false; };
    const wait = () => { this.reloadQuietUntil = Date.now() + RELOAD_QUIET_MS; close(); };
    later.addEventListener("click", wait);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); wait(); });
    /* Said yes to losing the draft above, so the browser's own leave prompt would only ask again. */
    reload.addEventListener("click", () => { this.draftOpen = false; close(); location.reload(); });
    this.shadow.append(dlg);
    dlg.showModal();
    title.focus();
  }
  get hass() { return this._hass; }
  /* HA hides its sidebar in a narrow window, the Fold folded for one, and a panel then has to offer a way to open it. */
  set narrow(v) {
    const now = v === true;
    if (now === this._narrow) return;
    this._narrow = now;
    if (this.ready) this.post({ type: "narrow", narrow: now });
  }
  get narrow() { return this._narrow; }
  disconnectedCallback() {
    window.removeEventListener("message", this.onMessage);
    if (this.port) { this.port.close(); this.port = null; }
    window.removeEventListener("beforeunload", this.onUnload);
    window.removeEventListener("popstate", this.onPop);
    window.removeEventListener("click", this.onClick, true);
    if (navigation()) navigation().removeEventListener("navigate", this.onNavigate);
    this.draftOpen = false;
    if (this.onReady) this._hass.connection.removeEventListener("ready", this.onReady);
    document.removeEventListener("visibilitychange", this.onSeen);
    clearInterval(this.seenTimer);
  }

  async start() {
    if (!this._hass.user || !this._hass.user.is_admin) { this.shadow.textContent = "Environment Control is for admins."; return; }
    /* HA reconnects after a restart without reloading this page, so what's stored is read again then. */
    if (!this.onReady) { this.onReady = () => { this.reload(); }; this._hass.connection.addEventListener("ready", this.onReady); }
    try {
      this.config = await this._hass.connection.sendMessagePromise({ type: "environment_control/config" });
    } catch {
      this.shadow.textContent = "Can't reach Home Assistant. This panel opens when it's back.";
      return;
    }
    this.shadow.textContent = "";
    const style = document.createElement("style");
    /* HA mounts a panel in a container with no height of its own, padded for the safe areas, so the panel sizes itself
       to the window less that padding. A height of 100% would resolve to nothing and leave the frame at 150px. */
    style.textContent = ":host{display:flex;flex-direction:column;height:calc(100dvh - var(--safe-area-inset-top, 0px) - var(--safe-area-inset-bottom, 0px))}iframe{display:block;width:100%;flex:1;min-height:0;border:0}";
    this.frame = document.createElement("iframe");
    /* allow-scripts alone: adding allow-same-origin would let the frame reach this page and undo the sandbox. */
    this.frame.setAttribute("sandbox", "allow-scripts");
    this.frame.setAttribute("title", "Environment Control");
    this.frame.srcdoc = FRAME_HTML;
    window.addEventListener("message", this.onMessage);
    window.addEventListener("beforeunload", this.onUnload);
    window.addEventListener("popstate", this.onPop);
    window.addEventListener("click", this.onClick, true);
    if (navigation()) navigation().addEventListener("navigate", this.onNavigate);
    this.shadow.append(style, this.frame);
    this.frame.addEventListener("load", this.onLoad);
    document.addEventListener("visibilitychange", this.onSeen);
    this.seenTimer = setInterval(this.onSeen, 60000);
  }

  mapped() {
    const out = new Set();
    for (const d of this.config.devices || []) if (d && typeof d.entity === "string" && Array.isArray(d.zones) && d.zones.length) out.add(d.entity);
    for (const z of this.config.zones || []) for (const x of z.sensors || []) if (x && typeof x.leafEntity === "string" && NUMBER.test(x.leafEntity) && !x.leafUnused) out.add(x.leafEntity);
    for (const e of this.readings()) out.add(e);
    for (const z of this.config.zones || []) for (const e of [...((z && z.lights) || []), ...((z && z.redLights) || [])]) if (typeof e === "string" && ON_OFF.test(e)) out.add(e);
    for (const z of this.config.zones || []) for (const e of helperLinks(z)) out.add(e);
    for (const z of this.config.zones || []) for (const a of automationLinks(z)) out.add(a.entity);
    const repeat = roomHelper(this.config);
    if (repeat) out.add(repeat);
    return out;
  }
  /* A mapped sensor's readings, which the panel draws. Only sensor entities, as the backend only stores those. */
  readings() {
    const out = new Set();
    for (const z of this.config.zones || []) for (const x of z.sensors || []) for (const e of Object.values((x && x.entities) || {})) if (typeof e === "string" && SENSOR.test(e)) out.add(e);
    return out;
  }
  /** @param {any} st @param {string} entity */
  pick(st, entity) {
    if (!st) return null;
    /** @type {Record<string, unknown>} */
    const attributes = {};
    for (const k of entity.startsWith("automation.") ? AUTOMATION_ATTRS : ATTRS) if (k in st.attributes) attributes[k] = st.attributes[k];
    const c = st.context || {};
    /* When it last updated, so a reading that stopped can be marked stale rather than shown as current. */
    const at = typeof st.last_updated === "string" ? st.last_updated : null;
    return { state: String(st.state), attributes, by: c.user_id ? "user" : c.parent_id ? "automation" : "device", at };
  }
  appearance() {
    let v = this.picked;
    if (!v) try { v = localStorage.getItem(APPEARANCE_KEY); } catch { /* No storage, so Home Assistant until one is picked. */ }
    return v && APPEARANCES.includes(v) ? v : "ha";
  }
  /* Light and Dark are the panel's own palettes. Home Assistant takes HA's dark mode and HA's colours, so the panel matches
     whatever theme and primary colour you've picked there. */
  theme() {
    const appearance = this.appearance();
    /** @type {Record<string, string>} */
    const colors = {};
    if (appearance !== "ha") return { appearance, mode: appearance, colors };
    const css = getComputedStyle(this);
    for (const [k, names] of Object.entries(HA_COLORS)) {
      const c = names.map((n) => css.getPropertyValue(n).trim()).find(Boolean);
      if (c && COLOR.test(c)) colors[k] = c;
    }
    return { appearance, mode: this._hass.themes && this._hass.themes.darkMode ? "dark" : "light", colors };
  }
  /** @param {any} m */
  setAppearance(m) {
    if (!APPEARANCES.includes(m.value)) { this.reply(m.req, false, "Not an appearance."); return; }
    /* Held here too, so a browser that blocks storage keeps the choice until the panel closes. */
    this.picked = m.value;
    try { localStorage.setItem(APPEARANCE_KEY, m.value); } catch { /* Kept for this visit only. */ }
    this.reply(m.req, true);
    this.sendTheme();
  }
  /** @param {boolean} [force] */
  sendTheme(force) {
    const t = this.theme(), key = JSON.stringify(t);
    if (force || key !== this.sentTheme) { this.sentTheme = key; if (!force) this.post({ type: "theme", theme: t }); }
    return t;
  }
  /** @param {Record<string, unknown>} msg */
  post(msg) { if (this.port) this.port.postMessage({ v: 1, ...msg }); }

  init() {
    if (!this.frame || !this.frame.contentWindow) return;
    const channel = new MessageChannel();
    this.port = channel.port1;
    this.port.onmessage = this.onPort;
    /** @type {Record<string, unknown>} */
    const states = {};
    for (const e of this.mapped()) { states[e] = this.pick(this._hass.states[e], e); this.forwarded[e] = JSON.stringify(states[e]); }
    /* The only message sent to the frame's window. Whatever page is in the frame when it lands, nothing more reaches any
       page but the one holding the channel's other end. */
    this.frame.contentWindow.postMessage({ v: 1, type: "init", ...this.stored(), states, theme: this.sendTheme(true), narrow: this._narrow }, "*", [channel.port2]);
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
    this.closeDialogs();
    if (this.frame) this.frame.removeEventListener("load", this.onLoad);
    this.frame = null;
    this.shadow.textContent = "";
    const note = make("p", STOPPED), reload = make("button", "Reload");
    note.setAttribute("role", "alert");
    reload.dataset.host = "reload";
    reload.addEventListener("click", () => location.reload());
    this.shadow.append(make("style", ":host{display:block;padding:24px 16px;font:15px/1.45 Roboto,system-ui,sans-serif}p{margin:0 0 12px}button{font:inherit;font-size:14px;min-height:40px;padding:0 16px;border-radius:20px;border:1px solid rgba(128,128,128,.5);background:none;color:inherit;cursor:pointer}"), note, reload);
  }
  /* Closes a dialog of this element's own unanswered, which is a no. */
  closeDialogs() { for (const d of this.shadow.querySelectorAll("dialog")) d.dispatchEvent(new Event("cancel", { cancelable: true })); }
  stored() { return { revision: this.config.revision, zones: this.config.zones, devices: this.config.devices, room: this.config.room || {} }; }
  /** @param {boolean} [moved] Only a setup saved since is taken on; without it, whatever is stored is. */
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
    /** @type {Record<string, unknown>} */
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
  /** @param {MessageEvent} e */
  onMessage(e) {
    if (!this.frame || e.source !== this.frame.contentWindow) return;
    const m = e.data;
    if (!m || typeof m !== "object" || m.v !== 1 || typeof m.type !== "string") return;
    if (this.port) this.stop();
    else if (m.type === "ready") this.init();
  }
  /** @param {MessageEvent} e */
  onPort(e) {
    const m = e.data;
    if (!m || typeof m !== "object" || m.v !== 1 || typeof m.type !== "string") return;
    if (m.type === "draft") { if (typeof m.open === "boolean") this.draftOpen = m.open; }
    else if (m.type === "nav") { if (typeof m.back === "boolean") this.armBack(m.back); }
    else if (m.type === "appearance") this.setAppearance(m);
    else if (m.type === "catalog") this.catalog(m);
    else if (m.type === "save") this.save(m);
    else if (m.type === "calibrate") this.calibrate(m);
    else if (m.type === "history") this.history(m);
    else if (m.type === "activity") this.activity(m);
    else if (m.type === "setting") this.setting(m);
    else if (m.type === "device") this.device(m);
    else if (m.type === "automation") this.automation(m);
    /* HA's own event for opening its sidebar, the one its panels fire from their menu button. It carries nothing. */
    else if (m.type === "sidebar") this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true }));
  }
  /* Setup's picker: the devices and entities HA has, with how each device is connected, as the backend lists them. Reading
     it links nothing and makes nothing controllable; that takes a save, which asks you first. */
  /** @param {any} m */
  async catalog(m) {
    if (!Number.isInteger(m.req)) return;
    try {
      const catalog = await this._hass.connection.sendMessagePromise({ type: "environment_control/catalog" });
      this.post({ type: "result", req: m.req, ok: true, catalog });
    } catch {
      this.reply(m.req, false, "Home Assistant couldn't list its devices. Try again in a moment.");
    }
  }
  /* The setting write: a zone and the name of one of its settings, never an entity. The helper is the one the stored
     setup links that zone to for that setting, which a person said yes to when the link was saved. The alert repeat
     rate is the one setting with no zone: its helper is the one the stored setup links for the whole room. Lights on and off
     go to a time-only date and time helper as a time; everything else goes to a number helper, inside its own limits
     and step. A yes means HA took the call: the frame waits for the helper to report the value. */
  /** @param {any} m */
  async setting(m) {
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    /** @type {unknown} */
    let entity;
    /* The one setting that belongs to the room, not a zone: every alert's repeat rate, on the helper the room links. */
    const room = m.zone === undefined && m.name === "alertRepeat";
    if (room) {
      entity = roomHelper(this.config);
      if (!entity) return refuse("The alert repeat rate isn't linked to a helper.");
    } else {
      if (typeof m.zone !== "string" || !ITEM_ID.test(m.zone) || !SETTINGS.includes(m.name)) return refuse("Not a setting this panel knows.");
      /** @type {any[]} */
      const zones = this.config.zones || [];
      const z = zones.find((x) => x && x.id === m.zone);
      entity = z && linkAt(z, m.name);
    }
    if (typeof entity !== "string" || !HELPER.test(entity)) return refuse("That setting isn't linked to a helper.");
    const time = m.name === "day" || m.name === "night";
    if (entity.startsWith("input_datetime.") !== time) return refuse("That helper isn't the right kind for that setting.");
    const st = this._hass.states[entity];
    if (!st || st.state === "unavailable" || st.state === "unknown") return refuse(`Home Assistant has no ${entity} it can set.`);
    const a = st.attributes || {};
    /** @type {[string, string, Record<string, unknown>]} */
    let call;
    if (time) {
      if (a.has_date !== false || a.has_time !== true) return refuse("That helper holds a date as well as a time.");
      if (typeof m.value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.value)) return refuse("That isn't a time.");
      call = ["input_datetime", "set_datetime", { entity_id: entity, time: `${m.value}:00` }];
    } else {
      const num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
      if (!num(m.value)) return refuse("That isn't a number.");
      if (!num(a.min) || !num(a.max) || !num(a.step) || a.step <= 0) return refuse("That helper doesn't say its limits.");
      const steps = (m.value - a.min) / a.step;
      if (m.value < a.min || m.value > a.max || Math.abs(steps - Math.round(steps)) > 1e-6) return refuse(`It has to be between ${a.min} and ${a.max}, in steps of ${a.step}.`);
      call = ["input_number", "set_value", { entity_id: entity, value: m.value }];
    }
    try {
      await this._hass.callService(...call);
    } catch (err) {
      return refuse(String((err && /** @type {any} */ (err).message) || err));
    }
    this.reply(m.req, true);
  }
  /* The device write: a device id and an action, never an entity or a service. The entity is the one the stored setup
     maps to a zone, which a person said yes to when it was saved, and the action has to be one that entity takes by HA's
     own account: brightness only on a light that dims, a mode from the humidifier's own list, a target inside its own
     limits. A yes means HA took the call, not that the device did it: the frame waits for the device to report. */
  /** @param {any} m */
  async device(m) {
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    if (typeof m.id !== "string" || !ITEM_ID.test(m.id) || !ACTIONS.includes(m.action)) return refuse("Not a device or action this panel knows.");
    /** @type {any[]} */
    const devices = this.config.devices || [], zones = this.config.zones || [];
    const d = devices.find((x) => x && x.id === m.id);
    const mapped = d && typeof d.entity === "string" && ENTITY.test(d.entity) && Array.isArray(d.zones) && d.zones.some((/** @type {unknown} */ id) => zones.some((/** @type {any} */ z) => z && z.id === id));
    if (!mapped) return refuse("That device isn't mapped to a zone.");
    if (!CONTROL_ROLES.includes(d.type)) return refuse("Say what that device is in Device identification first.");
    const entity = d.entity, domain = entity.split(".")[0], st = this._hass.states[entity];
    if (!st) return refuse(`Home Assistant has no ${entity}.`);
    if (st.state === "unavailable") return refuse("It's unavailable in Home Assistant.");
    const a = st.attributes || {}, target = { entity_id: entity }, num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
    /** @type {[string, string, Record<string, unknown>] | null} */
    let call = null;
    if (m.action === "turn_on" || m.action === "turn_off") call = [domain, m.action, target];
    else if (m.action === "brightness") {
      const dims = domain === "light" && Array.isArray(a.supported_color_modes) && a.supported_color_modes.some((/** @type {unknown} */ c) => c !== "onoff");
      if (dims && Number.isInteger(m.value) && m.value >= 1 && m.value <= 100) call = ["light", "turn_on", { ...target, brightness_pct: m.value }];
    } else if (m.action === "mode") {
      if (domain === "humidifier" && typeof m.value === "string" && Array.isArray(a.available_modes) && a.available_modes.includes(m.value)) call = ["humidifier", "set_mode", { ...target, mode: m.value }];
    } else if (domain === "humidifier" && Number.isInteger(m.value) && num(a.min_humidity) && num(a.max_humidity) && m.value >= a.min_humidity && m.value <= a.max_humidity && onStep(m.value, a.min_humidity, a.target_humidity_step)) {
      call = ["humidifier", "set_humidity", { ...target, humidity: m.value }];
    }
    if (!call) return refuse("That isn't something this device takes.");
    try {
      await this._hass.callService(...call);
    } catch (err) {
      return refuse(String((err && /** @type {any} */ (err).message) || err));
    }
    this.reply(m.req, true);
  }
  /* The automation write: a zone, the id of one of its automation links, and on or off, never an entity or a service.
     The automation is the one the stored setup links that zone to under that id, which a person said yes to when the
     link was saved. Home Assistant keeps running it; this only switches it on or off, as its own toggle in HA does. A
     yes means HA took the call: the frame waits for the automation to report its new state.
     One the stored setup has as a failsafe goes off only once a person says yes here. Kept on, the answer says so by its
     code, since nothing went wrong. The frame is told when the call goes to HA, as a person can take their time. */
  /** @param {any} m */
  async automation(m) {
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    if (typeof m.zone !== "string" || !ITEM_ID.test(m.zone) || typeof m.link !== "string" || !LINK_ID.test(m.link) || typeof m.on !== "boolean") return refuse("Not an automation this panel knows.");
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
    } catch (err) {
      return refuse(String((err && /** @type {any} */ (err).message) || err));
    }
    this.reply(m.req, true);
  }
  /* A zone's automation link by its id, as the stored setup has it now, or why it can't be switched. */
  /** @param {string} zone @param {string} link */
  linkedAutomation(zone, link) {
    const a = automationLinks((this.config.zones || []).find((/** @type {any} */ x) => x && x.id === zone)).find((x) => x.id === link);
    if (!a) return UNLINKED;
    const st = this._hass.states[a.entity];
    if (!st) return `Home Assistant has no ${a.entity}.`;
    return st.state === "unavailable" ? "It's unavailable in Home Assistant." : a;
  }
  /* The zones the stored setup has an automation as a failsafe for. More than one only in a setup from before an
     automation belonged to one zone. */
  /** @param {string} entity @returns {string[]} */
  failsafeIn(entity) {
    return (this.config.zones || []).filter((/** @type {any} */ z) => automationLinks(z).some((a) => a.entity === entity && a.group === "failsafe")).map((/** @type {any} */ z) => z.id);
  }
  /* A chart's readings: only a mapped sensor's own readings, over a range the panel draws. The backend checks both again
     and buckets them, so a week of 10 second readings never reaches the frame. A chart may also name a zone and a
     reading, both or neither, for that zone's limits over the same range; those come back only once rebuilt here. */
  /** @param {any} m */
  async history(m) {
    if (!Number.isInteger(m.req)) return;
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    const readings = this.readings();
    if (!Array.isArray(m.entities) || !m.entities.length || m.entities.length > 24 || !m.entities.every((/** @type {unknown} */ e) => typeof e === "string" && readings.has(e)))
      return refuse("History is only for the readings of a sensor in a zone.");
    if (!HISTORY_HOURS.includes(m.hours) || !Number.isInteger(m.buckets) || m.buckets < 12 || m.buckets > 1000) return refuse("That isn't a range this panel draws.");
    const zoned = m.zone !== undefined || m.metric !== undefined;
    if (zoned && (typeof m.zone !== "string" || !(this.config.zones || []).some((/** @type {any} */ z) => z && z.id === m.zone) || !READINGS.includes(m.metric)))
      return refuse("That isn't a zone and reading this panel draws.");
    try {
      const answer = await this._hass.connection.sendMessagePromise({ type: "environment_control/history", entities: m.entities, hours: m.hours, buckets: m.buckets, ...(zoned ? { zone: m.zone, metric: m.metric } : {}) });
      const { limits, ...history } = answer && typeof answer === "object" ? answer : /** @type {any} */ ({});
      const checked = zoned ? limitsAnswer(limits, history.start, history.end) : null;
      this.post({ type: "result", req: m.req, ok: true, history: checked ? { ...history, limits: checked } : history });
    } catch (err) {
      refuse(String((err && /** @type {any} */ (err).message) || err));
    }
  }
  /* A zone's Activity, a page at a time. The frame names a zone and a time, never an entity: the backend works out the
     zone's entities from the stored setup. */
  /** @param {any} m */
  async activity(m) {
    if (!Number.isInteger(m.req)) return;
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    if (typeof m.zone !== "string" || !(this.config.zones || []).some((/** @type {any} */ z) => z && z.id === m.zone)) return refuse("That zone isn't in the setup.");
    const { start, end } = m;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > ACTIVITY_HOURS * 3600 || end > Date.now() / 1000 + ACTIVITY_HOURS * 3600)
      return refuse("That isn't a page of Activity this panel draws.");
    try {
      const a = await this._hass.connection.sendMessagePromise({ type: "environment_control/activity", zone: m.zone, start, end });
      const entries = (a && Array.isArray(a.entries) ? a.entries : []).slice(0, ACTIVITY_ROWS).map((/** @type {any} */ e) => (e && e.kind === "climate" ? climateEntry(e, start, end) : activityEntry(e))).filter(Boolean);
      this.post({ type: "result", req: m.req, ok: true, activity: { ...copy(a, ["zone", "start", "end", "earliest", "more", "next_end"]), entries } });
    } catch (err) {
      const code = err && /** @type {any} */ (err).code;
      this.reply(m.req, false, String((err && /** @type {any} */ (err).message) || err), ACTIVITY_CODES.includes(code) ? code : undefined);
    }
  }
  /** @param {unknown} req @param {boolean} ok @param {string} [error] @param {string} [code] */
  reply(req, ok, error, code) { if (Number.isInteger(req)) this.post({ type: "result", req, ok, ...(error ? { error } : {}), ...(code ? { code } : {}) }); }

  /* Setup changes only this integration's own storage, through its backend, which checks the whole config and the
     revision it was based on. The host keeps the backend's answer, never the frame's copy, as its config. */
  /** @param {any} m */
  async save(m) {
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    if (!Number.isInteger(m.base) || !m.config || typeof m.config !== "object") return refuse("That isn't a setup this panel can save.");
    if (JSON.stringify(m.config).length > MAX_CONFIG_BYTES) return refuse("That setup is too large to save.");
    /* What a save makes newly controllable is worked out against the copy held here, so a frame that has seen a newer
       setup, saved in another window, would be checked against the wrong one. Read it again and hand it over instead. */
    if (m.base !== this.config.revision) { await this.reload(); return refuse(CONFLICT); }
    /* Room settings ride along when the frame sends them. A frame that sends none, as one from before they existed does,
       keeps what's stored, so a save of something else can't drop them. */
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
      return refuse(String((err && /** @type {any} */ (err).message) || err));
    }
    this.post({ type: "result", req: m.req, ok: true, ...this.stored() });
    this.forward();
  }
  /* The calibration write: a sensor's leaf temperature offset, on its own board. The frame names a sensor and a value,
     never an entity. The entity is the one the stored setup links that sensor to, which a person allowed here and the
     backend only accepts as a °C number on the device the sensor's readings are on. That it's in °C and on the sensor's
     device is checked again here against HA's registry, since a link stored by an earlier release wasn't checked when
     it was saved. The value has to sit inside the entity's own limits and step. A
     yes here means HA accepted the call, not that the board took it: the frame waits for the board to report it. */
  /** @param {any} m */
  async calibrate(m) {
    /** @param {string} why */
    const refuse = (why) => this.reply(m.req, false, why);
    if (typeof m.sensor !== "string" || !ITEM_ID.test(m.sensor) || typeof m.value !== "number" || !Number.isFinite(m.value)) return refuse("Not a sensor or value this panel knows.");
    /** @type {any[]} */
    const zones = this.config.zones || [];
    const sensor = zones.flatMap((z) => (z && Array.isArray(z.sensors) ? z.sensors : [])).find((x) => x && x.id === m.sensor);
    const entity = sensor && !sensor.leafUnused && typeof sensor.leafEntity === "string" && NUMBER.test(sensor.leafEntity) ? sensor.leafEntity : null;
    if (!entity) return refuse("That sensor has no leaf temperature offset on its board.");
    const entry = this._hass.entities && this._hass.entities[entity];
    if (!entry || entry.device_id !== m.sensor) return refuse(`Home Assistant doesn't list ${entity} on that sensor's own device.`);
    const st = this._hass.states[entity];
    if (!st) return refuse(`Home Assistant has no ${entity}.`);
    if (st.state === "unavailable") return refuse("The board is offline.");
    const a = st.attributes || {}, num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
    if (!CELSIUS.includes(a.unit_of_measurement)) return refuse("That setting isn't in °C, so it isn't a leaf temperature offset.");
    if (!num(a.min) || !num(a.max) || !num(a.step) || a.step <= 0) return refuse("That setting doesn't say its limits.");
    const steps = (m.value - a.min) / a.step;
    if (m.value < a.min || m.value > a.max || Math.abs(steps - Math.round(steps)) > 1e-6) return refuse(`It has to be between ${a.min} and ${a.max} °C, in steps of ${a.step}.`);
    try {
      await this._hass.callService("number", "set_value", { entity_id: entity, value: m.value });
    } catch (err) {
      return refuse(String((err && /** @type {any} */ (err).message) || err));
    }
    this.reply(m.req, true);
  }
  /* Entities this save would make controllable, helpers it would link, automations it would let the panel switch, or
     numbers it would let a calibration write, that aren't now. Removing one, or changing only its role or group, adds
     nothing, except that a helper taken for the room's alert repeat rate is asked about again. A failsafe changing group
     is asked about apart (`takenOut`). */
  /** @param {any} config @returns {string | Asked[]} */
  newlyControlled(config) {
    if (!Array.isArray(config.devices) || !Array.isArray(config.zones)) return "That isn't a setup this panel can save.";
    /* Only a stored device spares an entity the question. A zone's lights are read, never switched, so one a zone already
       follows is asked about the first time it's mapped as a device. */
    const controlled = new Set((this.config.devices || []).filter((/** @type {any} */ d) => d && typeof d.entity === "string" && Array.isArray(d.zones) && d.zones.length).map((/** @type {any} */ d) => d.entity));
    /** @type {Asked[]} */
    const out = [];
    for (const d of config.devices) {
      if (!d || typeof d.entity !== "string" || !Array.isArray(d.zones) || !d.zones.length || controlled.has(d.entity) || out.some((x) => x.entity === d.entity)) continue;
      if (!ENTITY.test(d.entity)) return "That isn't something this panel can control.";
      if (!this._hass.states[d.entity]) return `Home Assistant has no ${d.entity}.`;
      out.push({ entity: d.entity, zones: d.zones });
    }
    /* Only a zone's own stored link spares it the question. One another zone links is asked about too: the backend
       refuses it, since an automation belongs to one zone. */
    const switched = new Set((this.config.zones || []).flatMap((/** @type {any} */ z) => automationLinks(z).map((a) => `${z.id} ${a.entity}`)));
    for (const z of config.zones) for (const a of z && typeof z === "object" && Array.isArray(z.automations) ? z.automations : []) {
      if (!a || typeof a.entity !== "string" || !AUTOMATION.test(a.entity)) return "That isn't an automation this panel can switch.";
      if (!GROUPS.has(a.group)) return "That puts an automation in a group this panel doesn't know.";
      if (switched.has(`${z.id} ${a.entity}`)) continue;
      if (!this._hass.states[a.entity]) return `Home Assistant has no ${a.entity}.`;
      const had = out.find((x) => x.entity === a.entity);
      if (had) { if (!had.zones.includes(z.id)) had.zones.push(z.id); continue; }
      out.push({ entity: a.entity, zones: [z.id], automation: true, failsafe: a.group === "failsafe", to: GROUPS.get(a.group) });
    }
    /* A sensor's offset link decides which number a calibration writes, and the setup names the sensor, so the number is
       asked about by its own name and device the first time any sensor links it. It's elsewhere unless every sensor linking
       it has its id and all its readings on the number's own device, which is what the backend goes on to hold it to. */
    const offsets = new Set(offsetLinks(this.config));
    for (const z of config.zones) for (const x of z && typeof z === "object" && Array.isArray(z.sensors) ? z.sensors : []) {
      if (!x || typeof x.leafEntity !== "string" || x.leafUnused) continue;
      const e = x.leafEntity;
      if (!NUMBER.test(e)) return "That isn't a leaf temperature offset this panel can set.";
      if (offsets.has(e)) continue;
      if (!this._hass.states[e]) return `Home Assistant has no ${e}.`;
      const on = this.deviceOf(e), readings = Object.values(x.entities && typeof x.entities === "object" ? x.entities : {}).filter((r) => typeof r === "string");
      const elsewhere = !on || on !== x.id || !readings.length || readings.some((r) => this.deviceOf(r) !== on);
      const had = out.find((o) => o.entity === e);
      if (had) { if (!had.zones.includes(z.id)) had.zones.push(z.id); if (elsewhere) had.elsewhere = true; continue; }
      out.push({ entity: e, zones: [z.id], offset: true, elsewhere });
    }
    const stored = roomHelper(this.config), linked = new Set([...this.config.zones.flatMap(helperLinks), ...(stored ? [stored] : [])]);
    for (const z of config.zones) for (const e of z && typeof z === "object" ? helperLinks(z) : []) {
      if (linked.has(e) || out.some((x) => x.entity === e)) continue;
      if (!this._hass.states[e]) return `Home Assistant has no ${e}.`;
      out.push({ entity: e, zones: [z.id], helper: true });
    }
    if (config.room !== undefined) {
      const r = config.room, repeat = r && typeof r === "object" ? r.alertRepeat : undefined;
      if (repeat !== undefined && !roomHelper(config)) return "The alert repeat rate can only link to a number helper.";
      /* Every alert waits as long as this one says, so it's asked about even when a zone links the helper already. */
      if (typeof repeat === "string" && repeat !== stored) {
        if (!this._hass.states[repeat]) return `Home Assistant has no ${repeat}.`;
        const had = out.find((x) => x.entity === repeat);
        if (had) had.room = true;
        else out.push({ entity: repeat, zones: [], helper: true, room: true });
      }
    }
    return out;
  }
  /* Automations the stored setup has as failsafes that this save links in any other group, with the zones each is a
     failsafe for and the group it goes to. Judged by the automation, not the link, so a new id or another zone changes
     nothing. One the save unlinks isn't among them: the panel can't switch it any more. */
  /** @param {any} config @returns {Asked[]} */
  takenOut(config) {
    /** @type {Asked[]} */
    const out = [];
    for (const z of config.zones) for (const a of automationLinks(z)) {
      const zones = a.group === "failsafe" || out.some((x) => x.entity === a.entity) ? [] : this.failsafeIn(a.entity);
      if (zones.length) out.push({ entity: a.entity, zones, automation: true, to: GROUPS.get(a.group) });
    }
    return out;
  }
  /** @param {string} entity @returns {string | null} */
  deviceOf(entity) { return ((this._hass.entities || {})[entity] || {}).device_id || null; }
  /* A zone's name as the dialog says it. A stored zone goes by its stored name, so a save can't word its own question by
     renaming the zone with it. A zone new in the save has only the name the save gives it. Either is held to one line
     that can't turn the text around it. */
  /** @param {string} id @param {any} config @returns {string | null} */
  zoneShown(id, config) {
    /** @param {any} c */
    const named = (c) => (c.zones || []).find((/** @type {any} */ z) => z && z.id === id);
    return shownName((named(this.config) || named(config) || {}).name);
  }
  /* What an entity is, where it is and what it does comes from Home Assistant's own state and registries, never from the
     frame. Only a zone's name is the panel's own (`zoneShown`). All of it is set as text. */
  /** @param {Asked} item @param {any} config */
  describe(item, config) {
    const st = this._hass.states[item.entity], reg = (this._hass.entities || {})[item.entity] || {}, areas = this._hass.areas || {};
    /* An entity with no area of its own is in its device's area, which is where HA keeps it for most hardware. */
    const areaId = reg.area_id || ((this._hass.devices || {})[reg.device_id] || {}).area_id;
    const area = areaId && areas[areaId] ? shownName(areas[areaId].name) : null;
    /* A zone is matched to the area by its whole name, and said by the first 100 characters of it. */
    /** @type {string[]} */
    const names = item.zones.map((id) => this.zoneShown(id, config)).filter((n) => n !== null);
    const zones = names.map((n) => n.slice(0, 100));
    const domain = item.entity.split(".")[0], a = (st && st.attributes) || {};
    /* An offset is named with the device HA has its number on, so a number on any other device shows for what it is. The
       line stands out only when that isn't the device its sensor's readings are on. */
    const device = item.offset ? (this._hass.devices || {})[reg.device_id] : null, deviceName = device && (device.name_by_user || device.name);
    const range = Number.isFinite(a.min) && Number.isFinite(a.max) ? `Its value can be set between ${a.min} and ${a.max}${a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ""}.` : "Its value can be set.";
    const can = item.offset ? `A leaf temperature offset. ${range}` : item.room ? "Its value can be changed. Every alert's repeat rate comes from it." : item.helper ? "Its value can be changed."
      : item.automation ? "Can be switched on and off. While it's off, Home Assistant doesn't run it." : domain === "light" && !(a.supported_color_modes || []).some((/** @type {string} */ c) => c !== "onoff") ? CAN.switch : CAN[domain];
    /* Zone names are the user's own and can be a single letter, so each is named as an area or zone, and every line ends in
       a full stop, so a short name never reads as text cut off. */
    /* An automation rarely has an area, so none is flagged for that. One linked as a failsafe is said to be one, since
       switching it off stops it protecting hardware, and so is one only its name says is, since it would go off with no
       question. The group is the panel's word; the entity and its name are HA's. */
    const flag = item.offset ? (deviceName ? `On the ${deviceName} device in Home Assistant.` : device ? "On a device with no name in Home Assistant." : "Isn't on a device in Home Assistant.")
      : item.automation ? (item.failsafe ? "Linked as a failsafe. Once allowed, the panel can switch it off." : FAILSAFE_NAME.test(`${item.entity} ${a.friendly_name}`) ? "Its name says it's a failsafe, but it isn't going under Failsafes. It could then be switched off without a question." : "") : item.helper ? "" : !area ? "Has no area in Home Assistant." : names.some((n) => n.toLowerCase() === area.toLowerCase()) ? "" : `In the ${area} area in Home Assistant, not in the ${zones.join(" or ")} area${zones.length > 1 ? "s" : ""}.`;
    const facts = [reg.platform, area].filter(Boolean).map(String).join(", ");
    return { name: String(a.friendly_name || item.entity), facts: facts ? `${facts}.` : "", can, flag, plain: !!item.offset && !item.elsewhere, zones };
  }
  /* The question before a save, listing everything it would let the panel control. */
  /** @param {Asked[]} items @param {any} config */
  confirm(items, config) {
    const rows = items.map((it) => ({ it, ...this.describe(it, config) }));
    const zones = [...new Set(rows.flatMap((r) => r.zones))];
    /** @param {typeof rows[number]} r */
    const item = (r) => entry(r.it.entity, make("span", r.facts ? `${r.name}. ${r.facts}` : `${r.name}.`), ...(r.it.to ? [make("span", `Goes under ${r.it.to}.`)] : []), make("span", r.can), ...(r.flag ? [make(r.plain ? "span" : "strong", r.flag)] : []));
    /* Devices move hardware, an automation switched off stops doing its job, and an offset is written to whatever
       number it names, so all three are always listed. Helpers fold away under a count, since a new zone can bring many,
       and start open only when one is the room's alert repeat rate, which goes first: every alert follows that one. */
    const devices = rows.filter((r) => !r.it.helper && !r.it.automation && !r.it.offset), autos = rows.filter((r) => r.it.automation), offsets = rows.filter((r) => r.it.offset), helpers = [...rows.filter((r) => r.it.room), ...rows.filter((r) => r.it.helper && !r.it.room)], list = make("ul");
    list.append(...[...devices, ...autos, ...offsets].map(item));
    const fold = /** @type {HTMLDetailsElement} */ (make("details")), hlist = make("ul");
    fold.append(make("summary", `${helpers.length} helper${helpers.length > 1 ? "s" : ""}: values can be changed.`), hlist);
    hlist.append(...helpers.map(item));
    fold.open = helpers.some((r) => r.it.room);
    /** @param {number} n @param {string} word */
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
  /** @param {string} entity */
  confirmOff(entity) {
    const { name, zones } = this.describe({ entity, zones: this.failsafeIn(entity), automation: true }, this.config), list = make("ul");
    list.append(entry(entity, make("span", `${name}.`), make("strong", "It puts hardware back when something goes wrong. While it's off, Home Assistant won't do that.")));
    return this.question({ title: "Switch off this failsafe?", text: forZones(zones, "You can switch it on again at any time."), body: [list], no: "Keep it on", yes: "Switch off", look: "leave" });
  }
  /* The question before a save takes failsafes out of their group, after which they switch off with no question. */
  /** @param {Asked[]} items */
  confirmOut(items) {
    const rows = items.map((it) => ({ it, ...this.describe(it, this.config) })), list = make("ul"), one = items.length === 1;
    list.append(...rows.map((r) => entry(r.it.entity, make("span", `${r.name}.`), make("span", `Moves from Failsafes to ${r.it.to}.`), make("strong", "Once moved, it can be switched off without this question."))));
    return this.question({ title: `Take ${one ? "this" : "these"} out of Failsafes?`, text: forZones([...new Set(rows.flatMap((r) => r.zones))]), body: [list], no: `Keep ${one ? "it" : "them"} there`, yes: `Take ${one ? "it" : "them"} out`, look: "leave" });
  }
  /* Asks one thing and gives the answer. The yes stays off for ARM_MS after the dialog appears or comes back into view,
     and only a person's own click on it counts. Closed any other way, the answer is a no. One is open at a time, so a
     caller looks at `asking` first. */
  /** @param {{title: string, text: string, body: HTMLElement[], no: string, yes: string, look: string}} q @returns {Promise<boolean>} */
  question(q) {
    this.asking = true;
    return new Promise((resolve) => {
      const t = this.theme(), dlg = /** @type {HTMLDialogElement} */ (make("dialog", undefined, t.mode));
      if (t.colors.primary) { dlg.style.setProperty("--p", t.colors.primary); dlg.style.setProperty("--on-p", onColor(t.colors.primary)); }
      dlg.setAttribute("aria-labelledby", "ec-confirm-title");
      const title = make("h2", q.title);
      title.id = "ec-confirm-title"; title.tabIndex = -1;
      const cancel = make("button", q.no), allow = /** @type {HTMLButtonElement} */ (make("button", q.yes, q.look));
      cancel.dataset.host = "cancel"; allow.dataset.host = "allow";
      const row = make("div", undefined, "row"); row.append(cancel, allow);
      dlg.append(make("style", DIALOG_CSS), title, make("p", q.text), ...q.body, row);
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      const arm = () => { allow.disabled = true; clearTimeout(timer); timer = setTimeout(() => { allow.disabled = false; }, ARM_MS); };
      const seen = () => { if (document.visibilityState === "visible") arm(); };
      /** @param {boolean} yes */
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

  /** @returns {Promise<boolean>} */
  askLeave() {
    this.asking = true;
    return new Promise((resolve) => {
      const t = this.theme(), dlg = /** @type {HTMLDialogElement} */ (make("dialog", undefined, t.mode));
      dlg.setAttribute("aria-labelledby", "ec-leave-title");
      const title = make("h2", "Discard unsaved changes?");
      title.id = "ec-leave-title"; title.tabIndex = -1;
      const keep = make("button", "Keep editing"), leave = make("button", "Discard and leave", "leave");
      keep.dataset.host = "keep"; leave.dataset.host = "leave";
      const row = make("div", undefined, "row"); row.append(keep, leave);
      dlg.append(make("style", DIALOG_CSS), title, make("p", "Environment Control has changes you haven't applied. Leaving discards them, and nothing is sent to Home Assistant."), row);
      /** @param {boolean} yes */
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
