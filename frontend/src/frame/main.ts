/* The UI, inside the host's sandboxed frame. It has its own origin and a policy that lets it fetch and load nothing, so
   all it can do is draw and send the host, over the channel the host hands it, one of the few messages the host accepts.
   Screens follow the design mock, rebuilt here: Overview, a tab per zone, Devices and Setup, where zones are added,
   named, followed through their setup and removed. Editing only ever changes a draft; nothing is saved until it has been
   reviewed and applied, and leaving with a draft open asks first. */
import { LitElement, type PropertyValues, html, nothing, svg, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { icon } from "./icons";
import { familyOrder, familyRuns, linkText, linkedTo, linkedZones, moveWords, oneLinkOnly, parentChoices, parentOf, setParent, takenParents } from "./family";
import { editIn, effectiveZone, notHereWords, takesOf, type Takes } from "./inherit";
import { inOrder, moveFamily, moveZone, orderZones } from "./sort";
import {
  type Catalog,
  type CatalogDevice,
  type CatalogEntity,
  type History,
  type Limits,
  type HostMessage,
  type LinkKind,
  type PathKind,
  type Room,
  type Stored,
  type Theme,
  readHostMessage,
} from "./messages";
import {
  HISTORY_DEFAULT,
  type HistoryView,
  MAX_DESCRIPTION,
  MAX_ZONE_NAME,
  type RawConfig,
  SETUP_STEPS,
  type ShareAsk,
  STEP_TEXT,
  STEP_TITLE,
  type SetupStep,
  type Device,
  type AutomationLink,
  type Zone,
  addZone,
  copyConfig,
  markStep,
  readDevices,
  readZones,
  removeZone,
  confirmLink,
  setAlertRepeat,
  setDetails,
  setHistory,
  andList,
  shareAsk,
  stepsLeft,
  unknownLinks,
  zoneNameIssue,
} from "./model";
import {
  type ControlCandidate,
  type Issue,
  type MapDraft,
  CLASSES,
  CLASS_SLOTS,
  type SensorClass,
  classSlots,
  METHODS,
  optionLabel,
  type Method,
  ROLES,
  type Role,
  SLOTS,
  SLOT_NAME,
  type SensorCandidate,
  type Slot,
  applyMap,
  controlCandidates,
  controlTarget,
  countedSensors,
  deviceElsewhere,
  mapChanges,
  mapIssues,
  nameIt,
  openMap,
  removeVirtual,
  seedSlots,
  sensorCandidates,
  sensorShare,
  sensorTarget,
  shownName,
  swapControl,
  takesExtraMode, toggleMode,
  MAX_MODE_NAME,
  addVirtual,
  virtualTarget,
} from "./mapping";
import {
  type Item,
  type LayoutDraft,
  LEVELS,
  type Level,
  type Spot,
  applyLayout,
  carryPlacement,
  devsOff,
  firstToPlace,
  noHeight,
  MAX_VIRTUAL,
  VIRTUAL_TYPES,
  type VirtualType,
  fits,
  flowOf,
  itemOf,
  labelUnit,
  layoutOf,
  MAX_UNIT_LABEL,
  layoutChanges,
  layoutIssues,
  onMapOnly,
  openLayout,
  posText,
  storedLayout,
  stranded,
  suggestGrid,
  typed,
  zoneItems,
  MAX_GRID,
} from "./layout";
import { CLASS_LOOK, keyView, look, mapView, mk } from "./map-view";
import { type Action, type ControlDevice, type Ctl, CTL_GIVE_UP_MS, ctlLine, deviceView, DIAL_SETTLE_MS, DIAL_STEP, dialArc, dialAt, dialT, dialValue, choiceDown, choiceUp, humidityChoices, inNameOrder, modeChoices, nearestChoice, nudgeTargets, onReport, stepDown, stepUp, valueOf, wanted, wantOf, zoneControls } from "./controls";
import {
  BAND_KEYS,
  type BandKey,
  LIGHT_LIMIT,
  type Period,
  SLOT_NAME as LIMIT_NAME,
  STAGES,
  type TargetIssue,
  type TargetsDraft,
  VNAME,
  VUNIT,
  applyStage,
  applyTargetsConfig,
  bandName,
  canNudge,
  followLeaf,
  hasTarget,
  lightName,
  limitHelpers,
  linkLabel,
  linkTarget,
  linksInUse,
  liveBands,
  limitEntities,
  chartAxes,
  moveOnChart,
  nudge,
  openTargets,
  orderLimits,
  pickLink,
  setSource,
  setTarget,
  storedLinks,
  targetChanges,
  targetIssues,
  targetSends,
  typeBox,
  vGeom,
  type Axes,
  withLiveLimits,
  zoneLeaf,
} from "./targets";
import { vpdChart } from "./targets-view";
import {
  BAND_WORDS,
  type BandState,
  type HaState,
  ISSUE,
  METRIC,
  type Metric,
  type SensorReading,
  type ZoneReading,
  type ZoneVerdict,
  ago,
  bandState,
  bandsOf,
  fmt,
  healthOf,
  historyMetrics,
  isProblem,
  isRed,
  leafOf,
  noLightSensor,
  numberOf,
  opensOn,
  readSensor,
  readState,
  sensorsOf,
  zoneReading,
  zoneVerdict,
} from "./readings";
import { onColor } from "./colour";
import { levelledHeights, rowShifts } from "./heads";
import { PALETTES, styles } from "./styles";
import {
  KEPT,
  LEAF_GIVE_UP_MS,
  type Home,
  type LeafDraft,
  applyLeafConfig,
  basisOf,
  boardSends,
  chartLeaf,
  countedOf,
  envSensors,
  homesOf,
  leafChanges,
  leafIssues,
  leafValue,
  limitsOf,
  openLeaf,
  phrase,
  pickSrc,
  placesOf,
  previewText,
  seedRows,
  typeInto,
  zoneVpdAt,
} from "./calibration";
import {
  EM_KEYS,
  EM_LIMITS,
  EM_MODES,
  EM_NAME,
  type EmMode,
  PERIOD_MODES,
  type PeriodMode,
  type SchedDraft,
  applySchedConfig,
  dayLength,
  emersonApplies,
  emersonLine,
  helperSends,
  minuteHelpers,
  onOffChoices,
  openSched,
  periodOf,
  reports,
  reseed,
  schedChanges,
  schedIssues,
  sharing,
  timeHelpers,
  timesApply,
  timesOf,
  toMin,
} from "./schedule";
import {
  type AutoChip,
  type AutoCtl,
  type AutosPage,
  type LinkDraft,
  type LinkRow,
  REPEAT_LIKELY,
  SAID,
  alertsCardText,
  applyLinks,
  autoAnswered,
  autoGiveUp,
  autoAsk,
  asksFirst,
  autoRow,
  autoSend,
  autoState,
  autosLinked,
  autosReported,
  chipViews,
  autoName,
  linkName,
  notHereText,
  parentFailsafeNotice,
  parentHasAutos,
  parentLinks,
  roRow,
  failsafeNotice,
  failsafesOff,
  groupViews,
  linkChanges,
  linkIssue,
  linkList,
  linkNote,
  openLinks,
  rebaseLinks,
  removeRow,
  repeatCard,
  repeatChanges,
  repeatHelperOptions,
  repeatKept,
  repeatNote,
  repeatRefused,
  repeatStuck,
  repeatValue,
  setLinkGroup,
  setLinkName,
  takenLines,
  otherZoneText,
  toggleLink,
} from "./automations";
import { type ActChip, type ActContext, type ActDay, type ActWant, dayKey, dayWant, earlierWant } from "./activity";
import { activityDialog } from "./activity-view";
import { alertsCard, automationsDialog, failsafeNoticeView, linkPage, parentFailsafeNoticeView } from "./automations-view";
import { placeOpenDrop } from "./droplist";
import { LIGHT_LINE, RANGES, type Point, chartGutters, combinedLine, endingNow, entitiesFor, extremes, keptNote, limitSteps, limitsNow, lineColor, niceTicks, sensorLine, stepArea, stepLine, stepRuns, tickWords, timeTicks, whenWords, yRange } from "./chart";

declare const __VERSION__: string;

type Screen = "overview" | "zone" | "devices" | "setup";
type Appearance = Theme["appearance"];
type Result = Extract<HostMessage, { type: "result" }>;
interface Change {
  label: string;
  before: string;
  after: string;
  /* Drawn under the label: the automation the change is for, which its name alone may not say. */
  entity?: string;
}
/* Zone details: a new zone has no id until it's saved. fromGuide says where Cancel and Finish go back to. */
interface Wizard {
  id: string | null;
  name: string;
  desc: string;
  fromGuide: boolean;
  /* The tick box, kept apart from the parent so ticking it shows the choice before one is made. */
  linked: boolean;
  parent: string;
}
interface Guard {
  kind: "guard";
  title: string;
  text: string;
  /* A second paragraph of the question itself, before any rows. */
  more?: string;
  rows?: [string, string][];
  note?: string;
  confirm?: string;
  keep: string;
  go: string;
  /* Going on loses nothing, so its button is the usual one and not the red one. */
  safe?: boolean;
  /* It explains and asks nothing: one button, go, which only closes it. */
  only?: boolean;
  action: () => void;
}
interface Review {
  kind: "review";
  changes: Change[];
  /* What the changes reach, when that isn't simply a zone's own settings. */
  affects?: string;
  note: string;
  busy: boolean;
  error: string;
  apply: () => Promise<Result>;
  after: () => void;
  /* Said while applying: a write to a board waits for the board to report it. */
  busyText?: string;
  /* What's left after a partial failure, worked out again, so only that is tried again. */
  refresh?: () => Change[];
}

interface TargetsView {
  kind: "targets";
  zoneId: string;
}

/* What the Activity dialog has read, a day at a time, newest first. Each day is asked for only when it's wanted: a real
   Home Assistant takes seconds to read one from its logbook. */
interface ActivityView {
  kind: "activity";
  zoneId: string;
  days: ActDay[];
  status: "" | "loading" | "error";
  error: string;
  want: ActWant | null;
  open: Record<string, boolean>;
}

/* The page menu's own id among the menus. A zone's id is letters, digits and underscores, so it can't be one. */
const NAV = "-nav";
/* The zone page's own menu, for the same reason. */
const MORE = "-more";

/* Steps this release can open. The others say when they arrive rather than offering a button that does nothing. */
const BUILT: ReadonlySet<SetupStep> = new Set(["details", "devices", "layout", "place", "calibrate", "targets"]);

const APPEARANCES: [Appearance, "home" | "sun" | "moon", string][] = [
  ["ha", "home", "Home Assistant"],
  ["light", "sun", "Light"],
  ["dark", "moon", "Dark"],
];
const APPEARANCE_SAYS: Record<Appearance, string> = {
  ha: "Matching your Home Assistant theme, its colours and dark mode included, and following it when it changes.",
  light: "Light, whatever Home Assistant uses.",
  dark: "Dark, whatever Home Assistant uses.",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const LINK_LABEL: Record<LinkKind, string> = {
  ethernet: "Ethernet",
  wifi: "WiFi",
  zigbee: "Zigbee",
  zwave: "Z-Wave",
  thread: "Thread",
  bluetooth: "Bluetooth",
  derived: "Made from other entities",
  unknown: "Link not known",
};
const PATH_LABEL: Record<PathKind, string> = { local: "Local", cloud: "Cloud", derived: "", unknown: "Local or cloud not known" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* A chart's readings as last fetched. They're fetched again after a while; the last point is live either way. */
interface HistEntry {
  h: History | null;
  at: number;
  error: string;
  loading: boolean;
  /* For a chart that asked for a zone's limits: the setup's revision and that zone's limits and times as they were when
     asked. A change to any of them is asked for again at once, rather than drawn stale for minutes. */
  sig?: string;
}
const HISTORY_REFRESH_MS = 5 * 60 * 1000;
const NO_LIGHT_LIMITS = "No light sensor in this zone, so it has no light limits.";
/* A graph and a range in words, as the History card's offer and its review say them: Humidity, 72h. */
const historyWords = (v: HistoryView) => `${METRIC[v.metric].label}, ${RANGES.find((r) => r.hours === v.hours)?.label ?? `${v.hours}h`}`;

/* Plain properties rather than decorators, so the same source builds under any compiler setting. */
export class EcApp extends LitElement {
  static properties = {
    stored: { state: true },
    theme: { state: true },
    narrow: { state: true },
    catalog: { state: true },
    catalogError: { state: true },
    screen: { state: true },
    zoneId: { state: true },
    wiz: { state: true },
    mapw: { state: true },
    lay: { state: true },
    leafw: { state: true },
    sched: { state: true },
    tgt: { state: true },
    pickQ: { state: true },
    typing: { state: true },
    metric: { state: true },
    range: { state: true },
    hist: { state: true },
    chartAt: { state: true },
    chartW: { state: true },
    states: { state: true },
    now: { state: true },
    picked: { state: true },
    linkFilter: { state: true },
    actChip: { state: true },
    moreOpen: { state: true },
    guide: { state: true },
    modal: { state: true },
    menu: { state: true },
    toastText: { state: true },
    toastLeaving: { state: true },
    confirmText: { state: true },
    ctl: { state: true },
    ctlDrag: { state: true },
    autos: { state: true },
    sorting: { state: true },
    linkw: { state: true },
    autoCtl: { state: true },
    repeatPick: { state: true },
    repeatBusy: { state: true },
  };
  static styles = styles;
  declare private stored: Stored | null;
  declare private theme: Theme | null;
  declare private narrow: boolean;
  declare private catalog: Catalog | null;
  declare private catalogError: string | null;
  declare private screen: Screen;
  declare private zoneId: string | null;
  declare private wiz: Wizard | null;
  declare private mapw: MapDraft | null;
  declare private lay: LayoutDraft | null;
  declare private leafw: LeafDraft | null;
  declare private sched: SchedDraft | null;
  declare private tgt: TargetsDraft | null;
  /* The helper search box open now, what's typed in it, and the highlighted match. */
  declare private pickQ: { id: string; q: string; active: number } | null;
  private vdrag = false;
  /* The chart's axes hold still from press to release: rescaling under the pointer would run the line away from it. */
  private vheld: Axes | null = null;
  private vgrab = { dx: 0, dy: 0 };
  private leafBefore = 0;
  private schedBack: { screen: Screen; zoneId: string | null } = { screen: "setup", zoneId: null };
  private schedQ = { lights: "", red: "" };
  declare private typing: boolean;
  declare private metric: Metric;
  declare private range: number;
  declare private hist: Record<string, HistEntry>;
  declare private chartAt: number | null;
  declare private chartW: number;
  private chartGeom: { W: number; L: number; PW: number; n: number } | null = null;
  private chartPen: CanvasRenderingContext2D | null = null;
  /* Measured at the chart's own 11px label size; a rough per-character width stands in where there's no canvas. */
  private labelWidth(text: string): number {
    this.chartPen ??= document.createElement("canvas").getContext("2d");
    if (!this.chartPen) return text.length * 6.5;
    this.chartPen.font = `11px ${getComputedStyle(this.chartEl ?? this).fontFamily}`;
    return this.chartPen.measureText(text).width;
  }
  private chartEl: Element | null = null;
  private chartRO: ResizeObserver | null = null;
  private zoneGrid: Element | null = null;
  private zoneGridW = 0;
  /* Only a change of width can move a line break; the heights levelHeads sets change the grid's height, and must not set it
     off again. */
  private zoneGridRO = new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w !== this.zoneGridW) {
      this.zoneGridW = w;
      this.levelHeads();
      this.centreRows();
    }
  });
  private leafBack: { screen: Screen; zoneId: string | null } = { screen: "setup", zoneId: null };
  declare private states: Record<string, HaState>;
  declare private now: number;
  declare private picked: string | null;
  declare private linkFilter: string;
  declare private actChip: ActChip;
  /* An Activity read with no answer by then shows a retry rather than waiting for ever. */
  activityTimeoutMs = 20_000;
  /* Numbers each Activity read so an answer for one that has since moved on is dropped. It outlives the dialog: the
     backend joins two reads of the same day into one, so a read from before a close and reopen still answers. */
  private actSeq = 0;
  private clock: ReturnType<typeof setInterval> | undefined;
  private layFromGuide = false;
  declare private moreOpen: Set<string>;
  private mapFromGuide = false;
  private mapToPlace: { back: { screen: Screen; zoneId: string | null }; fromGuide: boolean; draft: LayoutDraft } | null = null;
  declare private guide: string | null;
  declare private modal: Guard | Review | TargetsView | ActivityView | null;
  declare private menu: string | null;
  declare private toastText: string;
  declare private toastLeaving: boolean;
  declare private confirmText: string;
  /* What each used control is waiting for or last heard, by device id, and a slider's value while it's being dragged. */
  declare private ctl: Record<string, Ctl>;
  declare private ctlDrag: Record<string, number>;
  /* A zone's Automations dialog while it's open, Link automations while it's open, and what each automation's switch is
     waiting for or last heard, by automation. */
  declare private autos: AutosPage | null;
  /* Sort on Overview while it's open: the order as it's been moved so far, by zone id. */
  declare private sorting: { order: string[] } | null;
  declare private linkw: LinkDraft | null;
  declare private autoCtl: Record<string, AutoCtl>;
  private linkBack: { screen: Screen; zoneId: string | null } = { screen: "setup", zoneId: null };
  /* Setup's Alerts card: whether its helper search box is open, and a link or unlink being saved. */
  declare private repeatPick: boolean;
  declare private repeatBusy: boolean;
  private dialTimers: Record<string, number> = {};
  private nextReq = 1;
  private waiting = new Map<number, { answer: (r: Result) => void; sent?: () => void }>();
  /* The host's channel, handed over with init. Only this page holds it, so it's the only way anything reaches the host
     once the panel is open: a page that took this one's place in the frame never has it. What's said before it arrives
     waits for it. */
  private port: MessagePort | null = null;
  private unsent: Record<string, unknown>[] = [];
  private draftHeld = false;
  /* The newer setup that came while a page was open for editing, offered again on each update until it's taken. */
  private newer: unknown = null;
  private modalOpener: Element | null = null;
  private autosOpener: Element | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.stored = null;
    this.theme = null;
    this.narrow = false;
    this.catalog = null;
    this.catalogError = null;
    this.screen = "overview";
    this.zoneId = null;
    this.wiz = null;
    this.mapw = null;
    this.lay = null;
    this.leafw = null;
    this.sched = null;
    this.tgt = null;
    this.pickQ = null;
    this.typing = false;
    this.metric = "temperature";
    this.range = 24;
    this.hist = {};
    this.chartAt = null;
    this.chartW = 0;
    this.states = {};
    this.now = Date.now();
    this.picked = null;
    this.linkFilter = "all";
    this.actChip = "all";
    this.moreOpen = new Set();
    this.guide = null;
    this.modal = null;
    this.menu = null;
    this.toastText = "";
    this.toastLeaving = false;
    this.confirmText = "";
    this.ctl = {};
    this.ctlDrag = {};
    this.autos = null;
    this.sorting = null;
    this.linkw = null;
    this.autoCtl = {};
    this.repeatPick = false;
    this.repeatBusy = false;
  }

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("message", this.onMessage);
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("click", this.onOutsideClick);
    document.addEventListener("pointerdown", this.onDropPress, true);
    this.renderRoot.addEventListener("focusout", this.onDropLeave as EventListener);
    window.addEventListener("scroll", this.onDropScroll, true);
    this.renderRoot.addEventListener("scroll", this.onDropScroll, true);
    window.visualViewport?.addEventListener("resize", this.onDropMove);
    window.visualViewport?.addEventListener("scroll", this.onDropMove);
    /* On the shadow root, not the element: focus moving between two things inside the panel never reaches the element. */
    this.renderRoot.addEventListener("focusin", this.onFocus as EventListener);
    this.renderRoot.addEventListener("focusout", this.onFocus as EventListener);
    window.addEventListener("resize", this.onResize);
    /* Staleness and "reported ago" move with time even when nothing new arrives. */
    this.clock = setInterval(() => (this.now = Date.now()), 15_000);
    /* The one thing said to the host's window: everything after goes over the channel init brings. */
    if (!this.port) parent.postMessage({ v: 1, type: "ready" }, "*");
  }

  disconnectedCallback(): void {
    window.removeEventListener("message", this.onMessage);
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("click", this.onOutsideClick);
    document.removeEventListener("pointerdown", this.onDropPress, true);
    this.renderRoot.removeEventListener("focusout", this.onDropLeave as EventListener);
    window.removeEventListener("scroll", this.onDropScroll, true);
    this.renderRoot.removeEventListener("scroll", this.onDropScroll, true);
    window.visualViewport?.removeEventListener("resize", this.onDropMove);
    window.visualViewport?.removeEventListener("scroll", this.onDropMove);
    this.renderRoot.removeEventListener("focusin", this.onFocus as EventListener);
    this.renderRoot.removeEventListener("focusout", this.onFocus as EventListener);
    window.removeEventListener("resize", this.onResize);
    clearInterval(this.clock);
    this.chartRO?.disconnect();
    this.zoneGridRO.disconnect();
    this.zoneGrid = null;
    super.disconnectedCallback();
  }

  private get zones(): Zone[] {
    return this.stored ? readZones(this.stored.zones) : [];
  }

  private get devices(): Device[] {
    return this.stored ? readDevices(this.stored.devices) : [];
  }

  private zoneById(id: string | null): Zone | undefined {
    return this.zones.find((z) => z.id === id);
  }

  /* The frame's only way to the host. */
  private tell(msg: Record<string, unknown>): void {
    if (this.port) this.port.postMessage({ v: 1, ...msg });
    else this.unsent.push(msg);
  }

  /* The host answers each request by number, and says when an automation's call goes to Home Assistant. */
  private ask(type: string, body: Record<string, unknown> = {}, sent?: () => void): Promise<Result> {
    const req = this.nextReq++;
    return new Promise((resolve) => {
      this.waiting.set(req, { answer: resolve, sent });
      this.tell({ type, req, ...body });
    });
  }

  /* The window is heard once, for init and the channel it carries; the host says everything after over the channel. */
  private onMessage = (e: MessageEvent): void => {
    if (e.source !== parent || this.port) return;
    const port = e.ports[0], m = readHostMessage(e.data);
    if (!port || m?.type !== "init") return;
    window.removeEventListener("message", this.onMessage);
    this.port = port;
    port.onmessage = (p: MessageEvent) => this.onHost(p.data);
    this.onHost(e.data);
    for (const msg of this.unsent.splice(0)) this.tell(msg);
  };

  private onHost = (data: unknown): void => {
    const m = readHostMessage(data);
    if (!m) return;
    if (m.type === "config" && m.revision !== this.stored?.revision && this.waits(m.zones)) {
      this.newer = data;
      return;
    }
    if (m.type === "init" || m.type === "config") {
      this.newer = null;
      this.stored = { revision: m.revision, zones: familyOrder(m.zones), devices: m.devices, ...(m.room ? { room: m.room } : {}) };
    }
    if (m.type === "init" || m.type === "states") {
      const next: Record<string, HaState> = m.type === "init" ? {} : { ...this.states };
      for (const [e, raw] of Object.entries(m.states)) {
        const st = readState(raw);
        if (st) next[e] = st;
        else delete next[e];
      }
      const helpers = m.type === "init" ? null : limitEntities(this.stored?.zones ?? []);
      const helperMoved = !helpers || Object.keys(m.states).some((e) => helpers.has(e) && numberOf(this.states[e]) !== numberOf(next[e]));
      const repeat = this.autos ? repeatKept(this.room, this.states, next, this.autos.repeat) : undefined;
      if (this.autos && repeat !== this.autos.repeat) this.autos = { ...this.autos, repeat };
      [this.states, this.now] = [next, Date.now()];
      if (helperMoved) this.keepLimitsInOrder();
    }
    if (m.type === "states") this.controlsReported(Object.keys(m.states));
    if (m.type === "states") {
      const settled = autosReported(this.autoCtl, this.states, Object.keys(m.states));
      if (settled) this.autoCtl = settled;
    }
    if (m.type === "init" || m.type === "theme") this.applyTheme(m.theme);
    if (m.type === "init" || m.type === "narrow") this.narrow = m.narrow;
    /* The host used up its history entry to tell us, so it's told afresh whether there's still somewhere to go back to. */
    if (m.type === "back") {
      this.back();
      void this.updateComplete.then(() => this.sayBack());
    }
    if (m.type === "init" && !this.catalog) void this.askCatalog();
    if (m.type === "sent") this.waiting.get(m.req)?.sent?.();
    if (m.type === "result") {
      const request = this.waiting.get(m.req);
      this.waiting.delete(m.req);
      request?.answer(m);
    }
    /* A zone removed elsewhere takes its tab, its guide and its open details with it. */
    if (this.screen === "zone" && !this.zoneById(this.zoneId)) this.go("overview");
    if (this.guide && !this.zoneById(this.guide)) this.guide = null;
    if (this.wiz?.id && !this.zoneById(this.wiz.id)) this.wiz = null;
    if (this.mapw && !this.zoneById(this.mapw.zoneId)) this.mapw = null;
    if (this.lay && !this.zoneById(this.lay.zoneId)) this.lay = null;
    if (this.leafw && !this.zoneById(this.leafw.zoneId)) this.leafw = null;
    if (this.sched && !this.zoneById(this.sched.zoneId)) [this.sched, this.tgt] = [null, null];
    if (this.linkw && !this.zoneById(this.linkw.zoneId)) this.linkw = null;
  };

  /* What Home Assistant has: asked when the panel opens, and again each time a setup page that picks from it opens, so
     a device or helper made since shows up and a helper's value is what it holds now. */
  private askCatalog = async (): Promise<void> => {
    this.catalogError = null;
    const r = await this.ask("catalog");
    if (r.ok && r.catalog) [this.catalog, this.catalogError] = [r.catalog, null];
    /* A list already in hand stays usable when looking again fails; only having none at all is a problem to show. */
    else if (!this.catalog) this.catalogError = r.error ?? "Home Assistant couldn't list its devices.";
    /* Sensor Calibration waits for this list, since it says which boards have somewhere to hold an offset. */
    const d = this.leafw;
    if (d && !d.seeded && this.catalog) this.leafw = { ...d, rows: seedRows(this.raw(d.zoneId), this.catalog, this.states), seeded: true };
    /* Targets, day and night waits for it too: it says which helpers there are and what each holds. */
    const s = this.sched;
    if (s && !s.seeded && this.catalog) {
      this.sched = openSched(this.raw(s.zoneId), s.zoneId, this.catalog, this.states, s.fromGuide);
      this.tgt = this.openTgt(s.zoneId);
    }
  };

  /* On a touch screen the box being typed in sits just above the keyboard, which is where the draft bar would land. */
  private onFocus = (e: FocusEvent): void => {
    const el = e.composedPath()[0];
    const field = el instanceof HTMLInputElement && el.type === "text";
    this.typing = e.type === "focusin" && field && matchMedia("(pointer: coarse)").matches;
    this.viewH = window.innerHeight;
    /* A typed number box also moves up to sit just above the keyboard, as the mock has it, so the chart or row it
       belongs to stays in view. The page gets room below to scroll into while it does. */
    const box = this.typing && el instanceof HTMLInputElement && !!el.dataset.lin;
    const search = this.typing && el instanceof HTMLInputElement && el.dataset.pick !== undefined;
    this.classList.toggle("revealing", box || search);
    if (box) setTimeout(() => this.reveal(el as HTMLInputElement), 300);
    /* A box typed in inside a dialog keeps the whole dialog above the keyboard, so its buttons stay in reach. It stays
       there until the dialog closes: moving back as the box loses focus would move the button being tapped from under
       the finger. */
    if (this.typing && el instanceof Element && el.closest(".dialog")) {
      this.classList.add("dlgkeys");
      this.style.setProperty("--keys-at", `${this.keysAt()}px`);
      setTimeout(() => {
        this.style.setProperty("--keys-at", `${this.keysAt()}px`);
        if (this.shadowRoot?.activeElement === el) (el.closest(".field") ?? el).scrollIntoView({ block: "nearest" });
      }, 300);
    }
    /* A helper search box goes to the top instead, so its matches have room below it, above the keyboard. */
    if (search)
      setTimeout(() => {
        const input = el as HTMLInputElement;
        if (this.shadowRoot?.activeElement !== input) return;
        window.scrollBy(0, (input.closest(".field") ?? input).getBoundingClientRect().top - 8);
      }, 300);
  };

  /* The keyboard put away with the box still focused, as Android's back gesture does, brings the bar back: the window
     grows again. Where the app lays the keyboard over the page nothing changes size, and a tap outside the box does it. */
  private viewH = 0;
  private onResize = (): void => {
    this.onDropMove();
    const grew = window.innerHeight - this.viewH;
    this.viewH = window.innerHeight;
    if (this.typing && grew > 120) this.typing = false;
  };

  /* Tallest height seen at this width, so a window shrunk by the keyboard can be told from a rotation. */
  private fullView = { w: 0, h: 0 };

  /* When the app resizes the window for the keyboard, that edge is measured. When it lays the keyboard over the page
     nothing can be measured, so the keyboard's largest usual share of the screen is assumed. */
  private keysAt(): number {
    const vv = window.visualViewport, h = vv ? Math.min(vv.height, window.innerHeight) : window.innerHeight;
    if (window.innerWidth !== this.fullView.w || h > this.fullView.h) this.fullView = { w: window.innerWidth, h };
    const assumed = window.innerHeight * (window.innerHeight > window.innerWidth ? 0.5 : 0.38);
    return h < this.fullView.h * 0.8 ? h : assumed;
  }

  private reveal(input: HTMLInputElement): void {
    if (this.shadowRoot?.activeElement !== input) return;
    const row = (input.closest(".vrow, .lfield, .field") ?? input).getBoundingClientRect(), edge = this.keysAt();
    window.scrollBy(0, row.top - Math.max(8, edge - row.height - 8));
  }

  private applyTheme(t: Theme): void {
    this.theme = t;
    const colors: Record<string, string> = { ...PALETTES[t.mode], ...t.colors };
    // HA's primary can be any CSS colour, so the browser resolves it before the text colour on it is chosen.
    const probe = document.createElement("i");
    probe.style.color = colors.primary;
    document.body.append(probe);
    colors["on-primary"] = onColor(getComputedStyle(probe).color || colors.primary);
    // The accent as text on the card: the accent alone can fall short of 4.5:1 there, so it leans toward the text colour.
    colors["primary-text"] = "color-mix(in srgb, var(--primary) 60%, var(--fg))";
    probe.remove();
    for (const [k, v] of Object.entries(colors)) this.style.setProperty(`--${k}`, v);
    document.documentElement.dataset.theme = t.mode;
    document.documentElement.style.colorScheme = t.mode;
  }

  /* Saving: the change is made on a copy of what is stored, the host checks it and asks you about anything it would make
     controllable, and the backend stores it. Only the backend's answer is kept. */
  private async save(change: (c: RawConfig) => void): Promise<Result> {
    if (!this.stored) return { type: "result", req: 0, ok: false, error: "Home Assistant hasn't answered yet." };
    const c = copyConfig(this.stored.zones, this.stored.devices, this.stored.room);
    change(c);
    c.zones = familyOrder(c.zones);
    const r = await this.ask("save", { base: this.stored.revision, config: c });
    if (r.ok && r.stored) this.stored = { ...r.stored, zones: familyOrder(r.stored.zones) };
    return r;
  }

  /* A helper moved past a stored Low or High sets it to that limit and stores it, also once at load for values already
     past. Only a helper's change asks, so a Targets apply that lowers a Min and the Low under it together isn't undone
     before its helper write reports. One save at a time: helpers often move together, and a second save from the same
     revision would be refused. While a Targets apply's helper writes are out, a helper that reports first would be
     judged against helpers still on their old values and undo what was just applied, so it waits for them all. */
  private ordering = false;
  private orderAgain = false;
  private applying = false;
  private keepLimitsInOrder(): void {
    if (this.ordering || this.applying) {
      this.orderAgain = true;
      return;
    }
    if (!this.stored || !orderLimits(this.config, this.states)) return;
    [this.ordering, this.orderAgain] = [true, false];
    void this.save((c) => void orderLimits(c, this.states)).finally(() => {
      this.ordering = false;
      if (this.orderAgain) this.keepLimitsInOrder();
    });
  }

  private toast(text: string): void {
    this.toastText = text;
    this.toastLeaving = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastLeaving = true;
      // With reduced motion there is no slide to wait for.
      this.toastTimer = setTimeout(() => { this.toastText = ""; this.toastLeaving = false; }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200);
    }, 2800);
  }

  /* Drafts. Zone details is the only one so far: what it would change, worked out against what's saved. */
  private wizChanges(w: Wizard): Change[] {
    const z = this.zoneById(w.id), out: Change[] = [];
    const add = (label: string, before: string, after: string) => before !== after && out.push({ label, before, after });
    add("Zone name", z ? z.name : "New zone", w.name.trim());
    add("Description", z?.description || "None", w.desc.trim() || "None");
    const linkWords = (id: string | null | undefined) => (id && this.zoneById(id) ? `Zone: ${this.zoneById(id)?.name}` : "Not linked");
    add("Linked to", linkWords(z?.parent), linkWords(w.linked ? w.parent : ""));
    return out;
  }

  private get sensorsFound(): SensorCandidate[] {
    return this.catalog ? sensorCandidates(this.catalog) : [];
  }

  private get controlsFound(): ControlCandidate[] {
    return this.catalog ? controlCandidates(this.catalog) : [];
  }

  private get config() {
    return this.stored ? copyConfig(this.stored.zones, this.stored.devices, this.stored.room) : { zones: [], devices: [] };
  }

  private mapChangeList(m: MapDraft): Change[] {
    return mapChanges(m, this.config, this.sensorsFound, this.controlsFound);
  }

  private get draftCount(): number {
    if (this.sortOn) return this.sortChangeList().length;
    if (this.wiz) return this.wizChanges(this.wiz).length;
    /* Opened from Device placement, it holds that draft underneath, and leaving loses both. */
    if (this.mapw) return this.mapChangeList(this.mapw).length + (this.mapToPlace ? layoutChanges(this.mapToPlace.draft, this.config).length : 0);
    if (this.lay) return layoutChanges(this.lay, this.config).length;
    /* Sensor Calibration opened from the chart keeps the page's own draft underneath, and leaving loses both. */
    if (this.leafw) return this.leafChangeList(this.leafw).length + (this.sched ? this.schedChangeList(this.sched).length : 0);
    if (this.sched) return this.schedChangeList(this.sched).length;
    if (this.linkw) return this.linkChangeList(this.linkw).length;
    if (this.autos) return this.repeatChangeList().length;
    return 0;
  }

  /* A page being edited, or a question being asked, goes by the setup it opened on. A save is made on the setup held
     here, so taking on a newer one underneath would let Apply write over what another window saved, where holding it back
     has the save refused. Link automations and a zone order carry their own changes onto a newer one, so they don't
     wait, and a zone removed elsewhere takes the page editing it with it. */
  private waits(zones: unknown[]): boolean {
    if (this.modal) return !this.linkw;
    if (this.wiz && !this.wiz.id) return true;
    const id = this.wiz?.id ?? (this.mapw ?? this.lay ?? this.leafw ?? this.sched)?.zoneId;
    return !!id && readZones(zones).some((z) => z.id === id);
  }

  /* However the setup changed, from a save here or another window's, Link automations' draft is carried onto it and a
     switch's line goes with its link. */
  protected willUpdate(changed: PropertyValues): void {
    if (this.newer) this.onHost(this.newer);
    if (!changed.has("stored")) return;
    const d = this.linkw, z = d && this.zoneById(d.zoneId);
    if (d && z) {
      const now = (this.linkw = rebaseLinks(d, this.zones)), m = this.modal;
      /* A review open on one just unticked closes onto the notice, so it's read before anything is applied. One already
         sending can't, and lists only what's left should that be refused. */
      if (m?.kind === "review" && now.taken.some((e) => !d.taken.includes(e))) {
        if (m.busy) this.modal = { ...m, changes: this.linkChangeList(now), note: linkNote(now) };
        else {
          [this.modal, this.appliedFocus] = [null, true];
          void this.jumpToTarget("link-taken");
        }
      }
    }
    const ctl = autosLinked(this.autoCtl, this.zones);
    if (ctl) this.autoCtl = ctl;
  }

  /* The frame can't raise the browser's leave prompt or stop HA's sidebar, so it tells the host whether leaving now would
     lose anything, and only when that changes. */
  protected updated(changed: PropertyValues): void {
    this.fetchWanted();
    if (!placeOpenDrop(this.renderRoot)) this.closeDrop();
    const chart = this.shadowRoot?.querySelector(".chart") ?? null;
    if (chart !== this.chartEl) {
      this.chartRO?.disconnect();
      this.chartEl = chart;
      if (chart) {
        this.chartRO = new ResizeObserver(([e]) => {
          const w = Math.round(e.contentRect.width);
          if (w && w !== this.chartW) this.chartW = w;
        });
        this.chartRO.observe(chart);
      }
    }
    const zoneGrid = this.shadowRoot?.querySelector(".cards.zones") ?? null;
    if (zoneGrid !== this.zoneGrid) {
      this.zoneGridRO.disconnect();
      this.zoneGrid = zoneGrid;
      this.zoneGridW = 0;
      if (zoneGrid) this.zoneGridRO.observe(zoneGrid);
    }
    if (zoneGrid) {
      this.levelHeads();
      this.centreRows();
    }
    const held = this.draftCount > 0;
    this.classList.toggle("drafting", (this.screen === "setup" && !!(this.leafw || this.sched || this.wiz || this.mapw || this.lay || this.guide || this.linkw)) || this.sortOn);
    this.classList.toggle("typing", this.typing);
    if (held !== this.draftHeld) {
      this.draftHeld = held;
      this.tell({ type: "draft", open: held });
    }
    if (this.canGoBack !== this.backSaid) this.sayBack();
    const focus = (sel: string) => (this.shadowRoot?.querySelector(sel) as HTMLElement | null)?.focus({ preventScroll: true });
    /* A control that asked can be gone, hidden or busy by the time its question closes: focus then goes to the
       Automations dialog's title, so it stays in the dialog. */
    const usable = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el.isConnected && !el.hidden && !(el as HTMLButtonElement).disabled;
    if (changed.has("autos") && !!this.autos !== !!changed.get("autos")) {
      if (this.autos) {
        this.autosOpener = this.shadowRoot?.activeElement ?? null;
        focus("#autos-title");
      } else if (usable(this.autosOpener)) this.autosOpener.focus({ preventScroll: true });
      /* A notice that opened it can be gone by the time it closes, its failsafe switched back on in it. */
      else focus(`[data-zmenu="${MORE}"]`);
    }
    if (changed.has("modal")) {
      const before = changed.get("modal");
      if (this.modal && !before) {
        this.modalOpener = this.shadowRoot?.activeElement ?? null;
        focus("#dlg-title");
      } else if (!this.modal && before) {
        if (usable(this.modalOpener) && this.modalOpener.offsetParent) this.modalOpener.focus({ preventScroll: true });
        else if (this.appliedFocus && !this.autos) this.focusAfterApply()?.focus({ preventScroll: true });
        else if (usable(this.modalOpener)) this.modalOpener.focus({ preventScroll: true });
        else if (this.autos) focus("#autos-title");
      }
      this.appliedFocus = false;
      if (!this.modal) this.classList.remove("dlgkeys");
    }
  }

  /* A page that stays after applying redraws its bar, so the Review and apply button that opened the review can be gone.
     Focus goes to the wizard's going-on button in its place, or else the page's heading. */
  private appliedFocus = false;

  private focusAfterApply(): HTMLElement | null {
    const root = this.shadowRoot;
    const next = root?.querySelector("main .wizbar .draft-review:not([disabled])") as HTMLElement | null;
    if (next) return next;
    const h = root?.querySelector("main h1") as HTMLElement | null;
    if (h && !h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
    return h;
  }

  /* Leaving drops a draft, so it asks first. */
  private guarded(action: () => void, count?: number): void {
    const n = count ?? this.draftCount;
    if (!n) return action();
    const zone = (this.sortOn && "Overview") || (this.wiz && (this.zoneById(this.wiz.id)?.name ?? this.wiz.name.trim())) || (this.mapw && this.zoneById(this.mapw.zoneId)?.name) || (this.lay && this.zoneById(this.lay.zoneId)?.name) || (this.leafw && this.zoneById(this.leafw.zoneId)?.name) || (this.sched && this.zoneById(this.sched.zoneId)?.name) || (this.linkw && this.zoneById(this.linkw.zoneId)?.name) || (this.autos && this.zoneById(this.autos.zoneId)?.name) || "this zone";
    this.modal = {
      kind: "guard",
      title: "Discard unsaved changes?",
      text: `You have ${plural(n, "unsaved change")} in ${zone}. Leaving will discard ${n === 1 ? "it" : "them"}.`,
      keep: "Keep editing",
      go: "Discard and continue",
      action,
    };
  }

  /* Pages come from here, in order, so Back has somewhere to go. Going to the page before this one steps back along it
     and going anywhere else adds to it, so opening an editor and closing it leaves no trace. */
  private trail: { screen: Screen; zoneId: string | null }[] = [];
  private backSaid: boolean | null = null;

  private go(screen: Screen, zoneId: string | null = null): void {
    const same = (a: { screen: Screen; zoneId: string | null }, b: { screen: Screen; zoneId: string | null }) => a.screen === b.screen && (a.screen !== "zone" || a.zoneId === b.zoneId);
    const here = { screen: this.screen, zoneId: this.zoneId }, to = { screen, zoneId }, before = this.trail[this.trail.length - 1];
    if (!same(here, to)) {
      if (before && same(before, to)) this.trail.pop();
      else this.trail = [...this.trail, here].slice(-30);
      /* A zone's page opens with its History on the graph and range chosen for that zone. */
      if (screen === "zone") ({ metric: this.metric, hours: this.range } = this.zoneById(zoneId)?.history ?? HISTORY_DEFAULT);
    }
    this.screen = screen;
    this.zoneId = zoneId;
    this.menu = null;
    this.chartAt = null;
    if (screen !== "overview") this.sorting = null;
    /* The Automations dialog sits over the zone's page, so leaving the page closes it. */
    this.autos = null;
    window.scrollTo(0, 0);
  }

  /* Whether Back has anything to do here. The host is told, because the back gesture reaches it and not the frame. */
  private get canGoBack(): boolean {
    return !!(this.modal || this.menu || this.sortOn || this.wiz || this.mapw || this.lay || this.leafw || this.sched || this.linkw || this.autos || this.guide || this.trail.length);
  }

  /* One step back, whatever is in front: a dialog or a menu closes, an editor does what its own Back or Cancel does,
     its guard for unsaved changes included, and otherwise the page before this one comes back. */
  private back(): void {
    if (this.modal) return void this.closeModal();
    if (this.autos) return void this.autosBack();
    if (this.menu) return void (this.menu = null);
    if (this.sortOn) return void this.sortBack();
    if (this.wiz) return void this.cancelWizard();
    if (this.mapw) return void this.mapBack();
    if (this.lay) return void this.layBack();
    if (this.leafw) return void this.leafExit();
    if (this.sched) return void this.schedExit();
    if (this.linkw) return void this.linkExit();
    const before = this.trail[this.trail.length - 1];
    if (this.guide) return void this.leaveTo(before?.screen ?? "setup", before?.zoneId ?? null);
    if (before) this.go(before.screen, before.zoneId);
  }

  private leaveTo(screen: Screen, zoneId: string | null = null): void {
    this.guarded(() => {
      this.wiz = null;
      this.mapw = null;
      this.lay = null;
      this.leafw = null;
      this.sched = null;
      this.tgt = null;
      this.linkw = null;
      this.guide = null;
      this.sorting = null;
      this.go(screen, zoneId);
    });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    if (this.modal) {
      e.preventDefault();
      this.closeModal();
    } else if (this.autos) {
      e.preventDefault();
      this.autosBack();
    } else if (this.menu) {
      const id = this.menu;
      this.menu = null;
      void this.updateComplete.then(() => (this.shadowRoot?.querySelector(`[data-zmenu="${id}"]`) as HTMLElement | null)?.focus());
    }
  };

  private onOutsideClick = (e: MouseEvent): void => {
    if (this.menu && !e.composedPath().some((n) => n instanceof HTMLElement && n.classList.contains("zmenu"))) this.menu = null;
    /* A point read on a touch screen stays until a tap elsewhere. */
    if (this.chartAt !== null && !e.composedPath().some((n) => n instanceof Element && n.classList.contains("chart"))) this.chartAt = null;
  };

  /* The one list dropped from a control that may be open: a helper search box's matches (pickQ) or a menu. Opening
     either closes the other, so there's never more than one, and every way out of one goes through here. */
  private closeDrop(): void {
    this.pickQ = null;
    this.menu = null;
  }

  private openPick(id: string, q: string): void {
    this.menu = null;
    this.pickQ = { id, q, active: -1 };
  }

  private onDropMove = (): void => {
    if (!placeOpenDrop(this.renderRoot)) this.closeDrop();
  };

  private onDropScroll = (e: Event): void => {
    const list = e.composedPath()[0];
    if (list instanceof HTMLElement && list.classList.contains("drop")) return;
    if (!placeOpenDrop(this.renderRoot, true)) this.closeDrop();
  };

  /* A press outside the open list and its control closes it. Seen from the document a press inside the shadow root lands
     on the host, so where it landed is read from composedPath. A press inside a list of matches leaves focus in its box,
     so a phone's keyboard stays up. */
  private onDropPress = (e: PointerEvent): void => {
    if (!this.pickQ && !this.menu) return;
    const path = e.composedPath();
    const inside = (n: EventTarget) => n instanceof HTMLElement && (n.classList.contains("drop") || n.getAttribute("aria-controls") === this.dropId());
    const list = path.find((n) => n instanceof HTMLElement && n.classList.contains("drop"));
    if (list instanceof HTMLElement && list.getAttribute("role") === "listbox") e.preventDefault();
    if (!path.some(inside)) this.closeDrop();
  };

  /* Tabbing out of a menu closes it. A press that takes focus nowhere, as a tap on a button does in Safari, is left to
     the press itself, or the menu would close under the item being tapped. Search boxes close on their own blur. */
  private onDropLeave = (e: FocusEvent): void => {
    if (!this.menu || !e.relatedTarget) return;
    const menu = this.renderRoot.querySelector(`#zmenu-${CSS.escape(this.menu)}`)?.closest(".zmenu");
    if (menu && !menu.contains(e.relatedTarget as Node)) this.menu = null;
  };

  private dropId(): string | null {
    return this.pickQ ? `${this.pickQ.id}-list` : this.menu ? `zmenu-${this.menu}` : null;
  }

  private closeModal(): void {
    if (this.modal?.kind === "review" && this.modal.busy) return;
    this.modal = null;
    this.confirmText = "";
  }

  /* Zones: add, details, guide, remove. */
  private openNewZone = (): void => {
    this.guarded(() => {
      this.guide = null;
      this.mapw = null;
      this.lay = null;
      this.leafw = null;
      this.sched = null;
      this.tgt = null;
      this.wiz = { id: null, name: "", desc: "", fromGuide: false, linked: false, parent: "" };
      this.go("setup");
    });
  };

  /* Where a setup editor was opened from, so finishing or cancelling returns there: Setup from its zone menu, the zone's
     page from a link on it. One opened from the setup guide returns to the guide. */
  private editBack: { screen: Screen; zoneId: string | null } = { screen: "setup", zoneId: null };

  private backFromEditor(zoneId: string | null, fromGuide: boolean): void {
    if (fromGuide && zoneId) {
      this.guide = zoneId;
      return;
    }
    this.go(this.editBack.screen, this.editBack.zoneId);
  }

  private openDetails(id: string, fromGuide = false): void {
    const z = this.zoneById(id);
    if (!z) return;
    this.editBack = { screen: this.screen, zoneId: this.zoneId };
    this.wiz = { id, name: z.name, desc: z.description ?? "", fromGuide, linked: !!z.parent, parent: z.parent ?? "" };
    this.menu = null;
    this.go("setup");
  }

  private cancelWizard = (): void => {
    const w = this.wiz;
    this.guarded(() => {
      this.wiz = null;
      this.backFromEditor(w?.id ?? null, !!w?.fromGuide);
    });
  };

  private finishWizard = (): void => {
    const w = this.wiz;
    if (!w || zoneNameIssue(w.name, this.zones, w.id) || this.parentIssue(w)) return;
    const changes = this.wizChanges(w), parent = w.linked ? w.parent : "";
    const self = this.zoneById(w.id) ?? { id: "", name: "", parent: null }, moving = moveWords(this.zones, self, parent, w.name.trim());
    if (changes.length) {
      let created = "";
      this.modal = {
        kind: "review",
        changes,
        note: [moving, w.id ? "This only changes Environment Control. Nothing in Home Assistant changes." : "It starts at 1.2 x 1.2 m with 4 units until you set its layout. Nothing in Home Assistant changes."].filter(Boolean).join(" "),
        busy: false,
        error: "",
        apply: () =>
          this.save((c) => {
            if (w.id) {
              setDetails(c, w.id, w.name, w.desc);
              markStep(c, w.id, "details", "done");
            } else created = addZone(c, w.name, w.desc);
            setParent(c, w.id ?? created, parent);
          }),
        /* Applying stays on the step, with nothing left to apply, so Finish or Cancel leaves (#156). A new zone has no
           pages to stay on, so it opens its setup guide. */
        after: () => {
          if (created) {
            this.wiz = null;
            this.guide = created;
            this.toast(`${w.name.trim()} created.`);
            return;
          }
          const z = this.zoneById(w.id);
          this.wiz = z ? { id: z.id, name: z.name, desc: z.description ?? "", fromGuide: w.fromGuide, linked: !!z.parent, parent: z.parent ?? "" } : null;
          this.toast("Zone details saved.");
        },
      };
      return;
    }
    /* Finish with nothing changed still confirms the step, which is how a step opened from the guide counts as done. */
    this.wiz = null;
    if (w.id && w.fromGuide) void this.mark(w.id, "details", "done");
    this.backFromEditor(w.id, w.fromGuide);
  };

  private applyReview = async (): Promise<void> => {
    const r = this.modal;
    if (!r || r.kind !== "review" || r.busy) return;
    this.modal = { ...r, busy: true, error: "" };
    const result = await r.apply();
    if (!result.ok) {
      const now = this.modal?.kind === "review" ? this.modal : r, changes = r.refresh ? r.refresh() : now.changes;
      this.modal = changes.length ? { ...now, changes, busy: false, error: result.error ?? "Not saved." } : null;
      if (!changes.length) this.toast(result.error ?? "Not saved.");
      return;
    }
    this.modal = null;
    this.appliedFocus = true;
    r.after();
  };

  private async mark(id: string, step: SetupStep, state: "done" | "later"): Promise<void> {
    const z = this.zoneById(id);
    if (!z || z.setup[step] === state || (state === "later" && z.setup[step] === "done")) return;
    const r = await this.save((c) => markStep(c, id, step, state));
    if (!r.ok) this.toast(`Not saved. ${r.error ?? ""}`.trim());
  }

  private openGuide(id: string): void {
    this.guarded(() => {
      this.wiz = null;
      this.mapw = null;
      this.lay = null;
      this.leafw = null;
      this.sched = null;
      this.tgt = null;
      this.guide = id;
      this.go("setup");
    });
  }

  /* Device identification: a draft of which sensors and devices a zone has, against the backend's catalog of what HA has. */
  private openMapDevices(id: string, fromGuide = false): void {
    this.guarded(() => {
      this.mapToPlace = null;
      this.wiz = null;
      this.lay = null;
      this.leafw = null;
      this.sched = null;
      this.tgt = null;
      this.menu = null;
      this.editBack = { screen: this.screen, zoneId: this.zoneId };
      this.mapw = openMap(this.config, id);
      this.mapFromGuide = fromGuide;
      void this.askCatalog();
      this.go("setup");
    });
  }

  /* From Device placement, to add or edit a device. What's been placed so far isn't lost: the placement draft is held
     while Device identification is open, and comes back, with the devices as they then are, when it closes. */
  private editDevicesFromPlacement(): void {
    const d = this.lay;
    if (!d) return;
    this.mapToPlace = { back: this.editBack, fromGuide: this.layFromGuide, draft: d };
    this.lay = null;
    this.mapw = { ...openMap(this.config, d.zoneId), step: 2 };
    this.mapFromGuide = false;
    void this.askCatalog();
    window.scrollTo(0, 0);
  }

  private setMap(change: (m: MapDraft) => void): void {
    if (!this.mapw) return;
    const m = structuredClone(this.mapw);
    change(m);
    this.mapw = m;
  }

  private toggleSensor(s: SensorCandidate): void {
    const m = this.mapw, z = m && this.zoneById(m.zoneId);
    if (!m || !z) return;
    if (s.id in m.sensors)
      return this.setMap((d) => {
        delete d.sensors[s.id];
        delete d.cls[s.id];
      });
    const add = () =>
      this.setMap((d) => {
        if (s.id in d.sensors) return;
        d.cls[s.id] = s.detected;
        d.sensors[s.id] = seedSlots(s);
      });
    const { others, refusal } = sensorShare(this.config, z.id, s.id);
    /* Explains and asks nothing, and never takes you to Zone details: the link is made there on purpose or not at all. */
    if (refusal) this.modal = { kind: "guard", title: s.name, text: refusal, keep: "", go: "OK", only: true, safe: true, action: () => {} };
    else if (others.length) this.askShare(shareAsk("sensor", s.name, others), add);
    else add();
  }

  private toggleControl(c: ControlCandidate): void {
    const m = this.mapw, z = m && this.zoneById(m.zoneId);
    if (!m || !z) return;
    if (c.entity in m.controls) return this.setMap((d) => delete d.controls[c.entity]);
    const add = () => this.setMap((d) => (d.controls[c.entity] ??= c.detected));
    const others = deviceElsewhere(this.config, z.id, c.entity);
    if (others.length) this.askShare(shareAsk("device", c.name, others), add);
    else add();
  }

  /* Only ticks it in the draft: the review, and the host's own question about anything newly controllable, still follow. */
  private askShare(ask: ShareAsk, add: () => void): void {
    this.modal = { kind: "guard", ...ask, safe: true, action: add };
  }

  private async jumpTo(issue: Issue): Promise<void> {
    this.setMap((m) => (m.step = issue.step));
    await this.updateComplete;
    const el = this.shadowRoot?.querySelector(`#${issue.target}`) as HTMLElement | null;
    el?.scrollIntoView({ block: "center" });
    (el?.matches("input, button") ? el : (el?.querySelector("button, input") as HTMLElement | null))?.focus({ preventScroll: true });
  }

  /* A wizard's steps, each a button that goes to it. Going back is always open. Going forward passes through the same
     checks as pressing Next, so it stops at the first step with something left to answer. */
  private stepsHead(names: string[], at: number, go: (i: number) => void) {
    return html`<ol class="steps">
      ${names.map((n, i) => html`<li aria-current=${i === at ? "step" : nothing}>${i === at ? html`${i + 1}. ${n}` : html`<button @click=${() => go(i)}>${i + 1}. ${n}</button>`}</li>`)}
    </ol>`;
  }

  private mapGo(step: 1 | 2 | 3): void {
    const m = this.mapw;
    if (!m || !this.catalog || step === m.step) return;
    if (step > m.step) {
      const issues = mapIssues(m, this.sensorsFound, this.controlsFound);
      const stop = issues.find((i) => i.step >= m.step && i.step < step);
      if (stop) return void this.jumpTo(stop);
    }
    this.setMap((d) => (d.step = step));
    window.scrollTo(0, 0);
  }

  private layGo(step: 1 | 2 | 3): void {
    const d = this.lay;
    if (!d || step === d.step) return;
    const flow = flowOf(d), from = flow.indexOf(d.step), to = flow.indexOf(step);
    if (to < 0) return;
    let land = step;
    if (to > from) {
      const issues = layoutIssues(d);
      /* The first step on the way whose Next would be off is as far as it goes. */
      const held = flow.slice(from, to).find((n) => (n === 1 && issues.some((i) => i.startsWith("Width"))) || (n === 2 && issues.length > 0));
      if (held === d.step) return;
      if (held) land = held;
    }
    this.setLay((x) => {
      x.step = land;
      if (land === 3 && d.step !== 3) x.pick = firstToPlace(x);
    });
    window.scrollTo(0, 0);
  }

  private mapBack = (): void => {
    const m = this.mapw;
    if (!m) return;
    if (m.step > 1) {
      this.setMap((d) => (d.step = (d.step - 1) as 1 | 2));
      window.scrollTo(0, 0);
      return;
    }
    this.guarded(() => this.mapDone(m.zoneId));
  };

  private mapDone(zoneId: string): void {
    this.mapw = null;
    const place = this.mapToPlace;
    this.mapToPlace = null;
    if (place && this.zoneById(zoneId)) {
      this.editBack = place.back;
      this.lay = carryPlacement(openLayout(this.config, zoneId, [3]), place.draft);
      this.layFromGuide = place.fromGuide;
      window.scrollTo(0, 0);
      return;
    }
    this.backFromEditor(zoneId, this.mapFromGuide);
  }

  private mapNext = (): void => {
    const m = this.mapw;
    if (!m) return;
    const sensors = this.sensorsFound, controls = this.controlsFound, issues = mapIssues(m, sensors, controls);
    if (m.step < 3) {
      const here = issues.find((i) => i.step === m.step);
      if (here) return void this.jumpTo(here);
      this.setMap((d) => (d.step = (d.step + 1) as 2 | 3));
      window.scrollTo(0, 0);
      return;
    }
    if (issues.length) return void this.jumpTo(issues[0]);
    const changes = this.mapChangeList(m);
    if (!changes.length) {
      void this.mark(m.zoneId, "devices", "done");
      this.mapDone(m.zoneId);
      return;
    }
    const added = Object.keys(m.controls).filter((e) => !this.devices.some((d) => d.zones.length && this.storedEntity(d.id) === e)).length;
    this.modal = {
      kind: "review",
      changes,
      note: `This only changes Environment Control. Nothing in Home Assistant changes.${added ? " Home Assistant asks you before any device becomes controllable." : ""}`,
      busy: false,
      error: "",
      apply: () =>
        this.save((c) => {
          applyMap(c, m, sensors, controls);
          markStep(c, m.zoneId, "devices", "done");
        }),
      /* Applying stays on the step it was applied from (#156), unless Placement sent you: its draft is held for the way
         back, and what was just added is there to be placed. */
      after: () => {
        this.toast("Mapping saved.");
        if (this.mapToPlace || !this.mapw) return void this.mapDone(m.zoneId);
        this.mapw = { ...openMap(this.config, m.zoneId), step: this.mapw.step };
      },
    };
  };

  private storedEntity(deviceId: string): string | undefined {
    const raw = this.stored?.devices.find((d) => typeof d === "object" && d !== null && (d as { id?: unknown }).id === deviceId) as { entity?: unknown } | undefined;
    return typeof raw?.entity === "string" ? raw.entity : undefined;
  }

  private async answerLink(id: string, link: "ethernet" | "wifi"): Promise<void> {
    const r = await this.save((c) => confirmLink(c, id, link));
    this.toast(r.ok ? "Saved." : `Not saved. ${r.error ?? ""}`.trim());
  }

  /* Zone layout and Placement: one wizard opened at different steps, as the mock has it. Zone layout is size then units,
     and carries on to the map when the new grid strands something; Placement is the map. */
  private openLayoutWizard(id: string, flow: (1 | 2 | 3)[], fromGuide = false): void {
    this.guarded(() => {
      this.wiz = null;
      this.mapw = null;
      this.leafw = null;
      this.sched = null;
      this.tgt = null;
      this.menu = null;
      this.editBack = { screen: this.screen, zoneId: this.zoneId };
      this.lay = openLayout(this.config, id, flow);
      this.layFromGuide = fromGuide;
      this.go("setup");
    });
  }

  private setLay(change: (d: LayoutDraft) => void): void {
    if (!this.lay) return;
    const d = structuredClone(this.lay);
    change(d);
    this.lay = d;
  }

  private layItems(d: LayoutDraft): Item[] {
    return [...d.sensors, ...d.devs, ...d.virt];
  }

  /* The list can be long, so a pick brings the map into view for the tap that places it. */
  private pickItem(id: string): void {
    this.setLay((d) => (d.pick = id));
    void this.updateComplete.then(() => this.shadowRoot?.querySelector(".map")?.scrollIntoView({ block: "nearest" }));
  }

  /* A tap on a sensor or device, in the list or on the map: it picks it, and a tap on the one already picked lets go
     of it, so nothing is left armed for the next tap on the map. */
  private tapItem(id: string): void {
    if (this.lay?.pick === id) this.setLay((d) => (d.pick = null));
    else this.pickItem(id);
  }

  private placeAt(p: Spot): void {
    this.setLay((d) => {
      const s = itemOf(d, d.pick);
      if (s) s.pos = [p[0], p[1]];
    });
  }

  private layBack = (): void => {
    const d = this.lay;
    if (!d) return;
    const flow = flowOf(d), at = flow.indexOf(d.step);
    if (at > 0) {
      this.setLay((x) => (x.step = flow[at - 1]));
      window.scrollTo(0, 0);
      return;
    }
    this.guarded(() => {
      this.lay = null;
      this.backFromEditor(d.zoneId, this.layFromGuide);
    });
  };

  private layDone(zoneId: string): void {
    this.lay = null;
    this.backFromEditor(zoneId, this.layFromGuide);
  }

  private layNext = (): void => {
    const d = this.lay;
    if (!d) return;
    const flow = flowOf(d), at = flow.indexOf(d.step);
    if (at < flow.length - 1) {
      this.setLay((x) => {
        x.step = flow[at + 1];
        if (x.step === 3) x.pick = firstToPlace(x);
      });
      window.scrollTo(0, 0);
      return;
    }
    if (layoutIssues(d).length || (d.step === 3 && (stranded(d).length || noHeight(d).length))) return;
    const step: SetupStep = d.flow[0] === 3 ? "place" : "layout";
    const changes = layoutChanges(d, this.config);
    if (!changes.length) {
      void this.mark(d.zoneId, step, "done");
      this.layDone(d.zoneId);
      return;
    }
    const left = devsOff(d);
    this.modal = {
      kind: "review",
      changes,
      note: `${left.length ? `Not on the map: ${left.map((x) => x.name).join(", ")}. Placing a device is optional. ` : ""}This only changes Environment Control. Nothing in Home Assistant changes.`,
      busy: false,
      error: "",
      apply: () =>
        this.save((c) => {
          applyLayout(c, d);
          markStep(c, d.zoneId, step, "done");
        }),
      /* Applying stays on the step it was applied from, so the last button reads Finish again (#156). */
      after: () => {
        this.toast(step === "place" ? "Device placement saved." : "Zone layout saved.");
        const now = this.lay;
        if (now) this.lay = { ...openLayout(this.config, now.zoneId, now.flow), step: now.step, pick: now.pick };
      },
    };
  };

  /* Sensor Calibration: a page edited freely, so a draft bar rather than a last button. Opened from the guide, the zone
     menu, the VPD tile or a sensor on the map, and Back returns wherever it was opened from. */
  private openCalibration(id: string, fromGuide = false, keep = false): void {
    const open = () => {
      const back = { screen: this.screen, zoneId: this.zoneId };
      this.wiz = null;
      this.mapw = null;
      this.lay = null;
      this.menu = null;
      this.guide = null;
      if (!keep) [this.sched, this.tgt] = [null, null];
      this.leafBefore = zoneLeaf(this.raw(id), this.states);
      this.leafw = openLeaf(this.raw(id), id, this.catalog, this.states, fromGuide);
      this.leafBack = back;
      void this.askCatalog();
      this.go("setup");
    };
    /* From the VPD chart the Targets page's own draft is kept for the way back, so there is nothing to ask about. */
    if (keep) {
      this.commitTyped();
      open();
    } else this.guarded(open);
  }

  /* Back on the chart after its offsets: a changed offset gives the target a new VPD, and moves it if it must. */
  private backToChart(): boolean {
    const d = this.sched;
    if (!d) return false;
    const leaf = zoneLeaf(this.raw(d.zoneId), this.states);
    let moved = false;
    if (leaf !== this.leafBefore) this.setTgt((t) => (moved = followLeaf(t, leaf)));
    void this.jumpToTarget("td-targets");
    return moved;
  }

  private leafCtx(zoneId: string) {
    const raw = this.raw(zoneId), sensors = envSensors(raw);
    const homesBy: Record<string, Home[]> = Object.fromEntries(sensors.map((s) => [s.id, homesOf(s, this.catalog, this.states)]));
    return { raw, sensors, homesBy, storedBasis: typeof raw?.leafBasis === "string" ? raw.leafBasis : "" };
  }

  private leafChangeList(d: LeafDraft) {
    if (!d.seeded) return [];
    const { sensors, homesBy, storedBasis } = this.leafCtx(d.zoneId);
    return leafChanges(d, sensors, homesBy, storedBasis);
  }

  private setLeaf(change: (d: LeafDraft) => void): void {
    if (!this.leafw) return;
    const d = structuredClone(this.leafw);
    change(d);
    this.leafw = d;
  }

  private leafDone(d: LeafDraft): void {
    this.leafw = null;
    if (this.sched) {
      if (this.backToChart()) this.toast("Target moved to stay in the ideal zone.");
      return;
    }
    if (d.fromGuide) this.guide = d.zoneId;
    else this.go(this.leafBack.screen, this.leafBack.zoneId);
  }

  private sayBack(): void {
    this.backSaid = this.canGoBack;
    this.tell({ type: "nav", back: this.backSaid });
  }

  private leafExit = (): void => {
    const d = this.leafw;
    if (!d || d.sending) return;
    /* Opened from the chart, Back only discards the offsets; the chart's own draft survives. */
    this.guarded(() => this.leafDone(d), this.sched ? this.leafChangeList(d).length : undefined);
  };

  private leafDiscard = (): void => {
    const d = this.leafw;
    if (!d || d.sending) return;
    this.leafw = openLeaf(this.raw(d.zoneId), d.zoneId, this.catalog, this.states, d.fromGuide);
  };

  /* Confirming as it stands is how the step counts as done when nothing needed changing. */
  private leafConfirm = async (): Promise<void> => {
    const d = this.leafw;
    if (!d) return;
    await this.mark(d.zoneId, "calibrate", "done");
    this.toast("Sensor Calibration confirmed.");
    if (d.fromGuide) this.leafDone(d);
  };

  /* A box being typed in keeps what's typed until it's left, so a tap on Review commits it first. */
  private commitTyped(): void {
    const el = this.shadowRoot?.activeElement;
    if (el instanceof HTMLInputElement && el.dataset.lin) el.blur();
  }

  private async jumpToTarget(target: string): Promise<void> {
    await this.updateComplete;
    const el = this.shadowRoot?.querySelector(`#${target}`) as HTMLElement | null;
    el?.scrollIntoView({ block: "center" });
    (el?.matches("input, button") ? el : (el?.querySelector("input, button") as HTMLElement | null))?.focus({ preventScroll: true });
  }

  private leafReview = (): void => {
    this.commitTyped();
    const d = this.leafw;
    if (!d || d.sending) return;
    const { sensors, homesBy } = this.leafCtx(d.zoneId);
    const issues = leafIssues(d, sensors, homesBy);
    if (issues.length) return void this.jumpToTarget(issues[0].target);
    const changes = this.leafChangeList(d);
    if (!changes.length) return;
    const boards = changes.some((c) => c.kind === "board"), here = changes.some((c) => c.kind !== "board");
    this.modal = {
      kind: "review",
      changes,
      note: [
        boards ? "Offsets on a board are written to the board, and count once it reports them. Its VPD, and anything reading it such as your alerts, follow straight away." : "",
        here ? "The rest is saved in Environment Control. Nothing else in Home Assistant changes." : "",
      ].filter(Boolean).join(" "),
      busy: false,
      error: "",
      busyText: boards ? "Applying and verifying..." : "Saving...",
      apply: () => this.applyLeaf(d),
      refresh: () => (this.leafw ? this.leafChangeList(this.leafw) : []),
      /* It stays on the page so the result can be read where it was set, the chart's Change link included (#156). The
         chart's target follows the new offset now, so Back finds the chart's draft as it was with only that moved. */
      after: () => {
        const now = this.leafw, said = boards ? "Leaf temperature offsets saved on the boards." : "Leaf temperature offsets saved.";
        if (!now) return void this.toast(said);
        let moved = false;
        if (this.sched) {
          const leaf = zoneLeaf(this.raw(now.zoneId), this.states);
          if (leaf !== this.leafBefore) this.setTgt((t) => (moved = followLeaf(t, leaf)));
          this.leafBefore = leaf;
        }
        this.leafw = openLeaf(this.raw(now.zoneId), now.zoneId, this.catalog, this.states, now.fromGuide);
        this.toast(moved ? `${said} Target moved to stay in the ideal zone.` : said);
      },
    };
  };

  /* Environment Control's own record first, then each board that holds something different, each counting only once the
     board reports the new value. Nothing assumes a write landed. */
  private async applyLeaf(d: LeafDraft): Promise<Result> {
    const { sensors, homesBy, storedBasis } = this.leafCtx(d.zoneId);
    const changes = leafChanges(d, sensors, homesBy, storedBasis), sends = boardSends(d, sensors, homesBy);
    if (changes.some((c) => c.kind !== "board")) {
      const r = await this.save((c) => {
        applyLeafConfig(c, d, sensors, homesBy);
        if (!sends.length) markStep(c, d.zoneId, "calibrate", "done");
      });
      if (!r.ok) return r;
    }
    if (!sends.length) return { type: "result", req: 0, ok: true };
    this.setLeaf((x) => {
      x.sending = true;
      for (const s of sends) if (x.rows[s.sensor.id]) x.rows[s.sensor.id].status = "sending";
    });
    const outcomes = await Promise.all(
      sends.map(async (s) => {
        const r = await this.ask("calibrate", { sensor: s.sensor.id, value: s.value });
        return { s, landed: r.ok && (await this.untilReported(s.entity, s.value)), error: r.ok ? "" : (r.error ?? "") };
      }),
    );
    this.setLeaf((x) => {
      x.sending = false;
      for (const o of outcomes) if (x.rows[o.s.sensor.id]) x.rows[o.s.sensor.id].status = o.landed ? "" : "stuck";
    });
    const stuck = outcomes.filter((o) => !o.landed);
    if (stuck.length)
      return {
        type: "result",
        req: 0,
        ok: false,
        error: stuck.map((o) => `${o.s.sensor.name}: ${o.error ? `not sent. ${o.error}` : `not confirmed. The board still reports ${this.reported(o.s.entity)}.`}`).join("\n"),
      };
    await this.mark(d.zoneId, "calibrate", "done");
    return { type: "result", req: 0, ok: true };
  }

  private reported(entity: string): string {
    const v = numberOf(this.states[entity]);
    if (v === null) return "nothing";
    return Math.abs(v) < 1e-9 ? "the same as air" : phrase(v);
  }

  /* Waits for HA to report the board holding the value, and gives up after a while rather than calling it saved. */
  private untilReported(entity: string, value: number): Promise<boolean> {
    const hit = () => {
      const v = numberOf(this.states[entity]);
      return v !== null && Math.abs(v - value) < 1e-6;
    };
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = setInterval(() => {
        if (hit() || Date.now() - start > LEAF_GIVE_UP_MS) {
          clearInterval(tick);
          resolve(hit());
        }
      }, 100);
    });
  }

  /* Targets, day and night: where a zone's times and red lights come from and what they are. A page edited freely, so
     the draft bar rather than a last button. Its limits arrive with the next step, and the setup step is confirmed
     then, so readings are never judged against limits still at 0. */
  private openSchedule(id: string, fromGuide = false): void {
    this.guarded(() => {
      const back = { screen: this.screen, zoneId: this.zoneId };
      this.wiz = null;
      this.mapw = null;
      this.lay = null;
      this.leafw = null;
      this.menu = null;
      this.guide = null;
      this.sched = openSched(this.raw(id), id, this.catalog, this.states, fromGuide);
      this.tgt = this.openTgt(id);
      this.schedBack = back;
      this.schedQ = { lights: "", red: "" };
      void this.askCatalog();
      this.go("setup");
    });
  }

  private openTgt(id: string): TargetsDraft {
    const z = this.zoneById(id);
    return openTargets(this.raw(id), id, this.states, this.catalog, (z && this.periodNow(z)) ?? "day");
  }

  private setTgt(change: (t: TargetsDraft) => void): void {
    if (!this.tgt) return;
    const t = structuredClone(this.tgt);
    change(t);
    this.tgt = t;
  }

  /* Everything the page would change: its sources, times and red lights, then its limits. One list, one review. */
  private schedChangeList(d: SchedDraft) {
    if (!d.seeded) return [];
    const raw = this.raw(d.zoneId), t = this.ownTgt(d.zoneId);
    return [...this.ownSchedChanges(d), ...(t ? targetChanges(t, raw, this.states, this.catalog) : [])];
  }

  /* What on the page is the zone's own: a part it takes from its parent is shown, never checked, changed or saved. */
  private ownTgt(id: string): TargetsDraft | null {
    return this.takes(id).sensor ? null : this.tgt;
  }

  private ownSchedChanges(d: SchedDraft) {
    return this.takes(d.zoneId).lights ? [] : schedChanges(d, this.raw(d.zoneId), this.states, this.catalog);
  }

  private pageIssues(d: SchedDraft): TargetIssue[] {
    const t = this.ownTgt(d.zoneId);
    return [...(this.takes(d.zoneId).lights ? [] : schedIssues(d, this.states, this.catalog)), ...(t ? targetIssues(t, this.states, this.catalog, zoneLeaf(this.raw(d.zoneId), this.states), !this.noLight(d.zoneId)) : [])];
  }

  /* Every problem takes you to its fix: the box or picker, the other period, or Sensor Calibration for the offset. */
  private fixIssue(i: TargetIssue): void {
    const d = this.sched;
    if (!d) return;
    if (i.calibrate) return this.openCalibration(d.zoneId, false, true);
    const { switchTo, edit, slot, target } = i;
    if (switchTo) {
      this.setTgt((t) => Object.assign(t, { period: switchTo, sel: null, stage: null }));
      return void this.jumpToTarget("td-targets");
    }
    if (edit && edit !== "light") this.setTgt((t) => Object.assign(t, slot === 2 ? { edit: "target", sel: null } : { edit, sel: slot ?? null }));
    if (target) void this.jumpToTarget(target);
  }

  private setSched(change: (d: SchedDraft) => void): void {
    if (!this.sched) return;
    const d = structuredClone(this.sched);
    change(d);
    this.sched = d;
  }

  private schedDone(d: SchedDraft, applied: boolean): void {
    this.sched = null;
    this.tgt = null;
    if (d.fromGuide) this.guide = d.zoneId;
    else this.go(this.schedBack.screen, this.schedBack.zoneId);
  }

  private schedExit = (): void => {
    const d = this.sched;
    if (!d || d.sending) return;
    this.guarded(() => this.schedDone(d, false));
  };

  private schedDiscard = (): void => {
    const d = this.sched;
    if (!d || d.sending) return;
    const period = this.tgt?.period;
    this.sched = openSched(this.raw(d.zoneId), d.zoneId, this.catalog, this.states, d.fromGuide);
    this.tgt = { ...this.openTgt(d.zoneId), ...(period ? { period } : {}) };
  };

  /* Confirming as it stands is how the step counts as done when nothing needed changing. It turns judging on. */
  private schedConfirm = async (): Promise<void> => {
    const d = this.sched;
    if (!d || d.sending || this.pageIssues(d).length) return;
    await this.mark(d.zoneId, "targets", "done");
    this.toast("Targets, day and night confirmed.");
    this.schedDone(d, true);
  };

  private schedReview = (): void => {
    this.commitTyped();
    const d = this.sched;
    if (!d || d.sending) return;
    const issues = this.pageIssues(d);
    if (issues.length) return this.fixIssue(issues[0]);
    const changes = this.schedChangeList(d), tg = this.ownTgt(d.zoneId), mine = !this.takes(d.zoneId).lights;
    if (!changes.length) return;
    const z = this.zoneById(d.zoneId), others = sharing(this.config.zones, d.zoneId).map((o) => String(o.name ?? o.id));
    const raw = this.raw(d.zoneId), sc = this.ownSchedChanges(d);
    const timesOnHelpers = sc.some((c) => c.kind === "helper"), onHelpers = changes.some((c) => c.kind === "helper");
    const deep = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "object" && v !== null ? Object.values(v).flatMap(deep) : []);
    const links = new Set(this.config.zones.flatMap((o) => deep(o.helpers)));
    const wanted = [mine && d.period === "helper" ? [d.onHelper, d.offHelper] : [], mine && d.em === "helper" ? EM_KEYS.map((k) => d.emHelpers[k]) : [], tg ? linksInUse(tg).map((n) => tg.links[n]) : []].flat();
    const fresh = wanted.some((e) => e && !links.has(e));
    const t = timesOf(raw, this.states), moved = mine && timesApply(d) && (!t || toMin(d.day) !== t.dayAt || toMin(d.night) !== t.nightAt);
    const open = z?.setup.targets === "todo" || z?.setup.targets === "later";
    const note = [
      moved && t ? `Light goes from ${dayLength(t.dayAt, t.nightAt)} to ${dayLength(toMin(d.day), toMin(d.night))} a day.` : "",
      emersonApplies(d) && timesApply(d) && sc.length ? `${emersonLine(d.day, d.night, d.emerson)}.` : "",
      moved && others.length && d.period === "helper" ? `${andList(others)} use${others.length > 1 ? "" : "s"} the same helpers, so ${others.length > 1 ? "they move" : "it moves"} too.` : "",
      timesOnHelpers
        ? "Values on your helpers change there, and anything reading them, like your alerts and light automations, follows straight away, so lights can switch within minutes."
        : onHelpers
          ? "Values on your helpers change there, and anything reading them, like your alerts, follows straight away."
          : "",
      fresh ? "Home Assistant asks you to allow each helper this panel hasn't linked before." : "",
      changes.some((c) => c.kind !== "helper") ? "Where they come from, and anything set here, is saved in Environment Control." : "",
      open ? `Applying confirms this step, and ${z?.name ?? "the zone"}'s readings are judged against these limits from then on.` : "",
    ].filter(Boolean).join(" ");
    this.modal = {
      kind: "review",
      changes,
      note,
      busy: false,
      error: "",
      busyText: onHelpers ? "Applying and verifying..." : "Saving...",
      apply: () => this.applySched(d),
      refresh: () => (this.sched ? this.schedChangeList(this.sched) : []),
      /* Applying stays here, so what was saved can be read where it was set (#156). Back goes wherever it was opened from. */
      after: () => {
        const now = this.sched, period = this.tgt?.period;
        if (now) {
          this.sched = openSched(this.raw(now.zoneId), now.zoneId, this.catalog, this.states, now.fromGuide);
          this.tgt = { ...this.openTgt(now.zoneId), ...(period ? { period } : {}) };
        }
        this.toast(onHelpers ? `${z?.name ?? "Zone"} saved, on your helpers too.` : `${z?.name ?? "Zone"} saved.`);
      },
    };
  };

  /* Environment Control's own record first, so the values after it land on whatever they now come from; then each helper
     holding something different, counting only once HA reports it. With everything in, the step is confirmed. */
  private async applySched(d: SchedDraft): Promise<Result> {
    this.applying = true;
    try {
      return await this.applySchedHeld(d);
    } finally {
      this.applying = false;
      if (this.orderAgain) {
        this.orderAgain = false;
        this.keepLimitsInOrder();
      }
    }
  }

  private async applySchedHeld(d: SchedDraft): Promise<Result> {
    const raw = this.raw(d.zoneId), tg = this.ownTgt(d.zoneId), changes = this.schedChangeList(d), z = this.zoneById(d.zoneId), mine = !this.takes(d.zoneId).lights;
    const names: Record<string, string> = { day: "Lights on", night: "Lights off", ...EM_NAME };
    const sends = [
      ...(mine ? helperSends(d, raw, this.states, this.catalog) : []).map((x) => ({ ...x, label: names[x.name] ?? x.name })),
      ...(tg ? targetSends(tg, this.states, this.catalog) : []),
    ];
    const open = z?.setup.targets === "todo" || z?.setup.targets === "later";
    if (changes.some((c) => c.kind !== "helper")) {
      const r = await this.save((c) => {
        if (mine) applySchedConfig(c, d);
        if (tg) applyTargetsConfig(c, tg);
        if (open && !sends.length) markStep(c, d.zoneId, "targets", "done");
      });
      if (!r.ok) return r;
    }
    if (!sends.length) return { type: "result", req: 0, ok: true };
    this.setSched((x) => (x.sending = true));
    const outcomes = await Promise.all(
      sends.map(async (x) => {
        const r = await this.ask("setting", { zone: d.zoneId, name: x.name, value: x.value });
        return { x, landed: r.ok && (await this.until(() => reports(x.entity, x.value, this.states))), error: r.ok ? "" : (r.error ?? "") };
      }),
    );
    this.setSched((x) => (x.sending = false));
    const stuck = outcomes.filter((o) => !o.landed);
    if (!stuck.length) {
      if (open) await this.mark(d.zoneId, "targets", "done");
      return { type: "result", req: 0, ok: true };
    }
    const said = (e: string) => this.states[e]?.state?.slice(0, /^\d\d:\d\d/.test(this.states[e]?.state ?? "") ? 5 : undefined) ?? "nothing";
    return {
      type: "result",
      req: 0,
      ok: false,
      error: stuck.map((o) => `${o.x.label}: ${o.error ? `not sent. ${o.error}` : `not confirmed. Home Assistant still reports ${said(o.x.entity)}.`}`).join("\n"),
    };
  }

  /* The VPD chart: a press picks the nearest line of the kind being edited and a drag moves it; the arrow keys nudge. */
  private vAt(e: PointerEvent, start: boolean): void {
    const el = (e.currentTarget as HTMLElement).querySelector("svg"), d = this.sched;
    if (!el || !d) return;
    const leaf = zoneLeaf(this.raw(d.zoneId), this.states), tg = this.tgt;
    if (!tg) return;
    if (start) this.vheld = chartAxes(tg.bands[tg.period], leaf);
    const axes = this.vheld ?? chartAxes(tg.bands[tg.period], leaf), r = el.getBoundingClientRect(), scale = vGeom(axes).W / r.width;
    this.setTgt((t) => moveOnChart(t, leaf, (e.clientX - r.left) * scale, (e.clientY - r.top) * scale, start, axes, this.vgrab));
  }

  private vDown = (e: PointerEvent): void => {
    if (e.button || this.sched?.sending) return;
    e.preventDefault();
    const wrap = e.currentTarget as HTMLElement;
    this.commitTyped();
    wrap.setPointerCapture(e.pointerId);
    wrap.focus({ preventScroll: true });
    this.vdrag = true;
    this.vAt(e, true);
  };

  private vMove = (e: PointerEvent): void => {
    if (this.vdrag) this.vAt(e, false);
  };

  private vUp = (): void => {
    this.vdrag = false;
    this.vheld = null;
    this.requestUpdate();
  };

  private vKey = (e: KeyboardEvent): void => {
    const d = this.sched, keys: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] };
    if (!d || d.sending || !this.tgt || !(e.key in keys)) return;
    e.preventDefault();
    const [dx, dy] = keys[e.key], leaf = zoneLeaf(this.raw(d.zoneId), this.states);
    this.setTgt((t) => {
      const b = t.bands[t.period], T = b.temperature[2], RH = b.humidity[2], axes = chartAxes(b, leaf), g = vGeom(axes);
      if (t.edit !== "target") nudge(t, dx || dy);
      else if (T !== null && RH !== null) moveOnChart(t, leaf, g.X(T + dx * 0.5), g.Y(RH + dy), false, axes, { dx: 0, dy: 0 });
    });
  };

  /* Waits for HA to report something, and gives up after a while rather than calling it saved. */
  private until(hit: () => boolean): Promise<boolean> {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = setInterval(() => {
        if (hit() || Date.now() - start > LEAF_GIVE_UP_MS) {
          clearInterval(tick);
          resolve(hit());
        }
      }, 100);
    });
  }

  private askRemove(id: string): void {
    const z = this.zoneById(id);
    if (!z) return;
    this.menu = null;
    const inZone = this.devices.filter((d) => d.zones.includes(id));
    const alone = inZone.filter((d) => d.zones.length === 1), shared = inZone.filter((d) => d.zones.length > 1);
    const others = this.zones.filter((o) => o.id !== id && shared.some((d) => d.zones.includes(o.id))).map((o) => o.name);
    const kids = linkedZones(this.zones, id);
    const devicesWord = [alone.length ? `${alone.length} unmapped` : "", shared.length ? `${shared.length} stay in ${andList(others)}` : ""].filter(Boolean).join(", ");
    const rows: [string, string][] = [
      ["Layout", z.layout ? `${z.layout.w} x ${z.layout.d} m, ${plural(z.layout.units, "unit")}` : ""],
      ["Sensors", z.sensors.length ? `${z.sensors.length} unmapped` : ""],
      ["Devices", devicesWord],
      ["Targets", "Day and night values kept here"],
      removeRow(z),
      ["Linked zone", kids.length ? `${kids[0].name} is unlinked` : ""],
    ];
    this.confirmText = "";
    this.modal = {
      kind: "guard",
      title: `Remove ${z.name}?`,
      text: "This removes the zone from Environment Control and can't be undone. Nothing in Home Assistant changes.",
      rows: rows.filter(([, text]) => text),
      note: "Its sensors and devices can be mapped to another zone. Anything set on a board stays there. Getting this zone back means setting it up again.",
      confirm: z.name,
      keep: "Keep zone",
      go: "Remove zone",
      action: () => void this.removeNow(id, z.name),
    };
  }

  private async removeNow(id: string, name: string): Promise<void> {
    const r = await this.save((c) => removeZone(c, id));
    if (!r.ok) {
      this.toast(`${name} wasn't removed. ${r.error ?? ""}`.trim());
      return;
    }
    if (this.guide === id) this.guide = null;
    if (this.zoneId === id) this.go("setup");
    this.toast(`${name} removed.`);
  }

  private guardGo = (): void => {
    const g = this.modal;
    if (!g || g.kind !== "guard" || (g.confirm && this.confirmText !== g.confirm)) return;
    this.modal = null;
    this.confirmText = "";
    g.action();
  };

  private get room(): Room | undefined {
    return this.stored?.room;
  }

  /* Automations: a zone's Home Assistant automations, switched in a dialog over its page. HA keeps running them. */
  private openAutos(zoneId: string, chip: AutoChip): void {
    this.menu = null;
    this.autos = { zoneId, chip };
  }

  /* Closing drops an alert repeat draft, so it asks first. */
  private autosBack = (): void => {
    if (this.autos) this.guarded(() => (this.autos = null));
  };

  /* Each chip's rows start at the top; a question over the dialog leaves its scroll as it was. */
  private pickChip(chip: AutoChip): void {
    if (!this.autos || this.autos.chip === chip) return;
    this.guarded(() => {
      this.autos = this.autos && { ...this.autos, chip, repeat: undefined };
      void this.updateComplete.then(() => {
        const rows = this.shadowRoot?.querySelector("#autos-scroll");
        if (rows) rows.scrollTop = 0;
      });
    });
  }

  private setAutoCtl(entity: string, c: AutoCtl | undefined): void {
    const next = { ...this.autoCtl };
    if (c) next[entity] = c;
    else delete next[entity];
    this.autoCtl = next;
  }

  /* The frame names a zone and one of its links, never the automation: the host looks it up in the setup it fetched.
     A yes from the host means HA took the call, so the switch waits for HA to report the automation on or off. */
  private async sendAuto(z: Zone, a: AutomationLink, on: boolean): Promise<void> {
    const asks = asksFirst(this.zones, a.entity, on);
    let mine = autoAsk(on);
    const sent = () => {
      if (this.autoCtl[a.entity] !== mine || mine.status !== "asking") return;
      const c = (mine = autoSend(on));
      this.setAutoCtl(a.entity, c);
      /* Timed from the send, not the answer: a host that never answers must still end on Not confirmed. */
      setTimeout(() => {
        if (this.autoCtl[a.entity] === c) this.setAutoCtl(a.entity, (mine = autoGiveUp(c)));
      }, CTL_GIVE_UP_MS);
      if (asks) this.refocusAuto(a.entity);
    };
    this.setAutoCtl(a.entity, mine);
    /* A person can take any time over the host's question, so then it counts as sent only once the host says so. */
    if (!asks) sent();
    const r = await this.ask("automation", { zone: z.id, link: a.id, on }, sent);
    if (this.autoCtl[a.entity] === mine) {
      const next = autoAnswered(mine, r, this.states[a.entity]);
      if (next !== mine) this.setAutoCtl(a.entity, next);
    }
    if (mine.status === "asking") this.refocusAuto(a.entity);
  }

  /* The host's question took the focus from the switch that raised it. It goes back there once that's answered, or to
     the dialog's title while the switch is busy, so it stays in the dialog. */
  private refocusAuto(entity: string): void {
    const find = (sel: string) => this.shadowRoot?.querySelector<HTMLElement>(sel);
    void this.updateComplete.then(() => (find(`[data-auto="${entity}"] .sw:not(:disabled)`) ?? find("#autos-title"))?.focus({ preventScroll: true }));
  }

  /* Sort on Overview. The order is a draft until it's applied, as every other edit is, and saving it reorders the stored
     zones, which is the order they're shown in everywhere. It ends by itself if Overview is left or fewer than two zones
     are left to sort. */
  private get sortOn(): boolean {
    return !!this.sorting && this.screen === "overview" && this.zones.length >= 2;
  }

  private get sortedZones(): Zone[] {
    return this.sortOn && this.sorting ? inOrder(this.zones, this.sorting.order) : this.zones;
  }

  private sortChangeList(): Change[] {
    const was = this.zones, now = this.sortedZones, names = (list: Zone[]) => list.map((z) => z.name).join(", ");
    return now.some((z, i) => z.id !== was[i]?.id) ? [{ label: "Zone order", before: names(was), after: names(now) }] : [];
  }

  private startSort = (): void => {
    this.sorting = { order: this.zones.map((z) => z.id) };
    void this.updateComplete.then(() => (this.shadowRoot?.querySelector("#sort-note") as HTMLElement | null)?.focus());
  };

  private moveCard(id: string, by: -1 | 1): void {
    if (!this.sorting) return;
    this.sorting = { order: moveZone(this.sortedZones.map((z) => z.id), id, by, this.zones) };
    /* Focus stays on the arrow used, so it can be pressed again, or on the other one once the card has reached the end. */
    void this.updateComplete.then(() => {
      const arrow = (b: number) => this.shadowRoot?.querySelector(`[data-move="${CSS.escape(id)}"][data-by="${b}"]`) as HTMLButtonElement | null;
      const used = arrow(by);
      (used?.disabled ? arrow(-by) : used)?.focus({ preventScroll: true });
      used?.closest(".zone-card")?.scrollIntoView({ block: "nearest" });
    });
  }

  /* A family moves as one block by its own arrows, so it's never split. */
  private moveBlock(root: string, by: -1 | 1): void {
    if (!this.sorting) return;
    this.sorting = { order: moveFamily(this.sortedZones.map((z) => z.id), root, by, this.zones) };
    void this.updateComplete.then(() => {
      const arrow = (b: number) => this.shadowRoot?.querySelector(`[data-moveblock="${CSS.escape(root)}"][data-by="${b}"]`) as HTMLButtonElement | null;
      const used = arrow(by);
      (used?.disabled ? arrow(-by) : used)?.focus({ preventScroll: true });
      used?.closest(".fam")?.scrollIntoView({ block: "nearest" });
    });
  }

  private sortDiscard = (): void => {
    if (this.sorting) this.sorting = { order: this.zones.map((z) => z.id) };
  };

  private sortBack = (): void => this.guarded(() => this.leaveSort());

  private leaveSort(): void {
    this.sorting = null;
    void this.updateComplete.then(() => (this.shadowRoot?.querySelector("[data-sort]") as HTMLElement | null)?.focus());
  }

  private sortReview = (): void => {
    const changes = this.sortChangeList(), order = this.sortedZones.map((z) => z.id);
    if (!changes.length) return;
    this.modal = {
      kind: "review",
      changes,
      affects: "This changes only the order zones are listed in.",
      note: "This is the order zones are shown in on Overview, in the menu and on Setup, on every device. Nothing in Home Assistant changes.",
      busy: false,
      error: "",
      apply: () => this.save((c) => orderZones(c, order)),
      after: () => {
        this.toast("Zone order saved.");
        this.leaveSort();
      },
    };
  };

  private repeatChangeList() {
    return this.autos ? repeatChanges(this.room, this.states, this.autos.repeat) : [];
  }

  private repeatDiscard = (): void => {
    if (this.autos) this.autos = { ...this.autos, repeat: undefined };
  };

  private repeatReview = (): void => {
    this.commitTyped();
    const a = this.autos, entity = this.room?.alertRepeat, changes = this.repeatChangeList();
    if (!a || !entity || a.repeat === undefined || !changes.length) return;
    const card = repeatCard(this.room, this.states, a.repeat), typed = a.repeat;
    if (card.kind !== "ready" || card.problem) return;
    this.modal = {
      kind: "review",
      changes,
      note: repeatNote(entity),
      busy: false,
      error: "",
      busyText: "Applying and verifying...",
      apply: () => this.applyRepeat(entity, typed),
      refresh: () => this.repeatChangeList(),
      after: () => {
        this.repeatDiscard();
        this.toast(SAID.repeatChanged);
      },
    };
  };

  /* The helper is written, and counts only once HA reports it holding the value. */
  private async applyRepeat(entity: string, typed: string): Promise<Result> {
    const value = repeatValue(typed);
    const r = await this.ask("setting", { name: "alertRepeat", value });
    if (!r.ok) return { type: "result", req: 0, ok: false, error: repeatRefused(r.error ?? "").trim() };
    if (await this.until(() => reports(entity, value, this.states))) return { type: "result", req: 0, ok: true };
    return { type: "result", req: 0, ok: false, error: repeatStuck(this.states[entity]) };
  }

  /* Link automations: from a zone's menu on Setup, coming back to Setup. */
  private openLinkAutos(zoneId: string): void {
    this.guarded(() => {
      const z = this.zoneById(zoneId);
      if (!z) return;
      this.linkBack = { screen: this.screen, zoneId: this.zoneId };
      this.menu = null;
      this.linkw = openLinks(z, null);
      void this.askCatalog();
      this.go("setup");
    });
  }

  private setLink(change: (d: LinkDraft) => void): void {
    if (!this.linkw) return;
    const d = structuredClone(this.linkw);
    change(d);
    this.linkw = d;
  }

  private linkChangeList(d: LinkDraft) {
    return linkChanges(d, this.catalog?.automations ?? [], this.states);
  }

  private linkDone(d: LinkDraft): void {
    this.linkw = null;
    this.go(this.linkBack.screen, this.linkBack.zoneId);
  }

  private linkExit = (): void => {
    const d = this.linkw;
    if (d) this.guarded(() => this.linkDone(d));
  };

  private linkDiscard = (): void => {
    const d = this.linkw, z = d && this.zoneById(d.zoneId);
    if (d && z) this.linkw = { ...openLinks(z, d.from), q: d.q, others: d.others };
  };

  /* Another zone's can't be ticked: a tap says so. */
  private tickLink(r: LinkRow): void {
    if (r.other !== null) {
      this.modal = { kind: "guard", title: r.name, text: otherZoneText(r.other), keep: "", go: "OK", only: true, safe: true, action: () => {} };
      return;
    }
    this.setLink((x) => toggleLink(x, r.entity));
  }

  private linkReview = (): void => {
    const d = this.linkw, z = d && this.zoneById(d.zoneId);
    if (!d || !z) return;
    const changes = this.linkChangeList(d);
    if (!changes.length || linkIssue(d, this.catalog?.automations ?? [], this.states)) return;
    this.modal = {
      kind: "review",
      changes,
      note: linkNote(d),
      busy: false,
      error: "",
      apply: () => this.save((c) => applyLinks(c, this.linkw ?? d)),
      /* Applying stays here, so what was linked can be read where it was set (#156). */
      after: () => {
        this.toast(SAID.linksSaved(z.name));
        const now = this.linkw, saved = this.zoneById(d.zoneId);
        if (now && saved) this.linkw = { ...openLinks(saved, now.from), q: now.q };
      },
    };
  };

  /* Setup's Alerts card links the room's one helper straight away, since linking changes no value anywhere. The host
     asks before a helper this panel hasn't linked becomes writable. */
  private async linkRepeat(entity: string): Promise<void> {
    if (!entity || entity === this.room?.alertRepeat) return void (this.repeatPick = false);
    this.repeatBusy = true;
    const r = await this.save((c) => setAlertRepeat(c, entity));
    this.repeatBusy = false;
    if (r.ok) this.repeatPick = false;
    this.toast(r.ok ? SAID.repeatLinked : `Not saved. ${r.error ?? ""}`.trim());
  }

  private async unlinkRepeat(): Promise<void> {
    this.repeatBusy = true;
    const r = await this.save((c) => setAlertRepeat(c, null));
    this.repeatBusy = false;
    this.toast(r.ok ? SAID.repeatUnlinked : `Not saved. ${r.error ?? ""}`.trim());
  }

  /* Drawing. */
  /* Where to go: one button that opens the list of pages, in place of a title bar and a row of tabs. Every zone is in
     it, so a new zone appears there as soon as it's added. With Home Assistant's own sidebar hidden, as on a phone, the
     way to open that is here too. */
  private navMenu() {
    const open = this.menu === NAV;
    const item = (label: string, screen: Screen, zoneId: string | null = null) => {
      const current = this.screen === screen && (screen !== "zone" || this.zoneId === zoneId);
      return html`<button role="menuitem" aria-current=${current ? "page" : nothing} @click=${() => { this.menu = null; this.leaveTo(screen, zoneId); }}>${label}</button>`;
    };
    return html`<nav class="zmenu navmenu" aria-label="Environment Control">
      <button class="btn burger" data-zmenu=${NAV} aria-haspopup="menu" aria-expanded=${open ? "true" : "false"} aria-controls="zmenu-${NAV}" aria-label="Menu" @click=${() => this.toggleMenu(NAV)}>
        ${icon("menu")}
      </button>
      <div class="menu drop" id="zmenu-${NAV}" role="menu" ?hidden=${!open}>
        ${item("Overview", "overview")}
        ${this.zones.length ? html`<hr />${this.zones.map((z) => item(z.name, "zone", z.id))}` : nothing}
        <hr />
        ${item("Devices", "devices")}${item("Setup", "setup")}
        ${this.narrow
          ? html`<hr /><button role="menuitem" aria-label="Open Home Assistant's sidebar" @click=${() => { this.menu = null; this.tell({ type: "sidebar" }); }}>Home Assistant</button>`
          : nothing}
      </div>
    </nav>`;
  }

  private addButton(label: string) {
    return html`<button class="btn primary add" @click=${this.openNewZone}>${icon("plus")}${label}</button>`;
  }

  /* History. Each chart asks the host for exactly the readings it draws, over its range, bucketed by the backend. */
  private envOf(id: string) {
    return sensorsOf(this.raw(id)).filter((s) => s.kind === "env");
  }

  private noLight(id: string): boolean {
    return noLightSensor(sensorsOf(this.raw(id)));
  }

  private histWant(id: string, k: Metric, hours: number, buckets: number, limitsOf: string | null = null) {
    const entities = [...new Set(this.envOf(id).flatMap((s) => entitiesFor(s, k)))];
    if (!entities.length) return null;
    const lim = limitsOf ? { zone: limitsOf, metric: k } : null;
    return { key: `${hours}|${buckets}|${lim ? `${lim.zone}|${k}|` : ""}${entities.join(",")}`, entities, hours, buckets, lim, sig: lim ? this.limitsSig(lim.zone, k) : undefined };
  }

  private limitsSig(zoneId: string, k: Metric): string {
    const raw = this.raw(zoneId), live = withLiveLimits(raw, this.states);
    return JSON.stringify([this.stored?.revision ?? null, bandsOf(live, "day", k), bandsOf(live, "night", k), timesOf(raw, this.states)]);
  }

  /* Which zone's limits a zone's chart is judged by, and which zone's day and night it follows: its own, or its parent's
     where it shares that hardware (#91). The backend answers for the zone asked about, so the chart asks for those. */
  private limitZones(id: string): { targets: string; schedule: string } {
    const t = this.takes(id), p = t.parent ? String(t.parent.id) : id;
    return { targets: t.sensor ? p : id, schedule: t.lights ? p : id };
  }

  private chartWant(id: string) {
    const r = RANGES.find((x) => x.hours === this.range) ?? RANGES[1], k = opensOn(this.noLight(id), this.metric);
    return this.histWant(id, k, r.hours, r.buckets, k === "light" ? null : this.limitZones(id).targets);
  }

  /* A zone following another zone's day and night than the one its limits come from asks for that zone's period apart,
     at the fewest buckets the backend takes, since only its limits are read. */
  private periodWant(id: string) {
    const r = RANGES.find((x) => x.hours === this.range) ?? RANGES[1], k = opensOn(this.noLight(id), this.metric), lz = this.limitZones(id);
    return k === "light" || lz.schedule === lz.targets ? null : this.histWant(id, k, r.hours, 12, lz.schedule);
  }

  private lightWant(id: string) {
    return this.histWant(id, "light", LIGHT_LINE.hours, LIGHT_LINE.buckets);
  }

  /* What the screen draws: a zone's chart and light line, or every zone's light line on Overview. */
  private fetchWanted(): void {
    if (!this.stored) return;
    const ids = this.screen === "zone" && this.zoneId ? [this.zoneId] : this.screen === "overview" ? this.zones.map((z) => z.id) : [];
    const wants = ids.flatMap((id) => [this.lightWant(id), ...(this.screen === "zone" ? [this.chartWant(id), this.periodWant(id)] : [])]);
    for (const w of wants) {
      if (!w) continue;
      const e = this.hist[w.key];
      if (e && (e.loading || (this.now - e.at < HISTORY_REFRESH_MS && e.sig === w.sig))) continue;
      this.hist = { ...this.hist, [w.key]: { h: e?.h ?? null, at: this.now, error: "", loading: true, sig: w.sig } };
      void this.ask("history", { entities: w.entities, hours: w.hours, buckets: w.buckets, ...(w.lim ?? {}) }).then((r) => {
        const h = r.ok && r.history ? r.history : null;
        this.hist = { ...this.hist, [w.key]: { h: h ?? e?.h ?? null, at: Date.now(), error: h ? "" : (r.error ?? "Home Assistant sent something this panel can't read."), loading: false, sig: w.sig } };
      });
    }
  }

  /* Every sensor's line ending on its live reading, and with two or more the combined line, by the zone's method. */
  private chartRows(z: Zone, k: Metric, h: History) {
    const sensors = this.envOf(z.id), mode = this.theme?.mode ?? "light", n = Math.round((h.end - h.start) / h.step);
    const blank = Array.from({ length: n }, (_, i): Point => ({ t: h.start + (i + 0.5) * h.step, v: null, lo: null, hi: null }));
    const lines = sensors.map((s) => endingNow(sensorLine(s, k, h, this.states) ?? blank, readSensor(s, this.states, this.now).values[k]));
    const method = this.methodOf(z.id);
    const rows = sensors.map((s, i) => ({ name: s.name, line: lines[i], color: lineColor(mode, i), width: 1 }));
    if (sensors.length < 2) return rows;
    return [{ name: METHODS[method], line: combinedLine(lines, sensors.map((s) => s.avg), method), color: "var(--fg)", width: 1.5 }, ...rows];
  }

  private chartKey = (e: KeyboardEvent): void => {
    const g = this.chartGeom;
    if (!g) return;
    const at = this.chartAt ?? g.n;
    const next: Record<string, number | null> = { ArrowLeft: Math.max(0, at - 1), ArrowRight: at + 1 >= g.n ? null : at + 1, Home: 0, End: null, Escape: null };
    if (!(e.key in next)) return;
    e.preventDefault();
    this.chartAt = next[e.key];
  };

  private chartPointer = (e: PointerEvent): void => {
    const g = this.chartGeom, el = e.currentTarget as Element | null;
    if (!g || !el) return;
    const box = el.getBoundingClientRect(), x = (e.clientX - box.left) * (g.W / box.width);
    this.chartAt = Math.round(Math.min(1, Math.max(0, (x - g.L) / g.PW)) * g.n);
  };

  private historyCard(z: Zone) {
    const dark = this.noLight(z.id), k = opensOn(dark, this.metric), R = RANGES.find((x) => x.hours === this.range) ?? RANGES[1];
    const seg = (label: string, items: [string, string][], cur: string, pick: (v: string) => void) =>
      html`<div class="seg" role="group" aria-label=${label}>${items.map(([v, l]) => html`<button aria-pressed=${cur === v ? "true" : "false"} @click=${() => pick(v)}>${l}</button>`)}</div>`;
    const head = html`<div class="card-head">
      <h2>History</h2>
      <div class="row segs">
        ${seg("Metric", historyMetrics(dark).map((m) => [m, METRIC[m].short]), k, (v) => ([this.metric, this.chartAt] = [v as Metric, null]))}
        ${seg("Range", RANGES.map((r) => [String(r.hours), r.label]), String(R.hours), (v) => ([this.range, this.chartAt] = [Number(v), null]))}
      </div>
    </div>`;
    /* What's showing can be made what this zone's History opens on. It's offered at the foot of the card, where its
       coming and going doesn't move the chart. */
    const opens = z.history ?? HISTORY_DEFAULT, showing: HistoryView = { metric: k, hours: R.hours };
    const setDefault =
      opensOn(dark, opens.metric) === k && opens.hours === R.hours
        ? nothing
        : html`<div class="row"><button class="fixlink" @click=${() => this.historyDefault(z, showing)}>Always open on ${historyWords(showing)} &rsaquo;</button></div>`;
    const want = this.chartWant(z.id), e = want ? this.hist[want.key] : undefined;
    if (!this.envOf(z.id).length) return html`<section class="card">${head}<p class="small muted">No environment sensors in ${z.name} yet.</p></section>`;
    if (!want) return html`<section class="card">${head}<p class="small muted">No sensor in ${z.name} reads ${METRIC[k].label.toLowerCase()}.</p></section>`;
    /* While a new metric or range loads, or when it can't, the chart's frame and the table's rows hold their place, so
       the page doesn't get shorter under you and scroll away from the card. */
    if (!e?.h) {
      const W = Math.max(300, this.chartW || 300), H = W < 520 ? 210 : 260, sensors = this.envOf(z.id), extremesShown = k !== "light";
      const names = [...(sensors.length > 1 ? [METHODS[this.methodOf(z.id)]] : []), ...sensors.map((s) => s.name)];
      const words = e?.error ? `Couldn't read the history. ${e.error}` : "Reading the history from Home Assistant.";
      const blank = html`<td>--<span class="sub">&nbsp;</span></td>`;
      return html`<section class="card">
        ${head}
        <div class="chart">
          <svg viewBox="0 0 ${W} ${H}" role="img" aria-label=${words}><text x=${W / 2} y=${H / 2} text-anchor="middle">${words}</text></svg>
        </div>
        <div class="tbl-wrap">
          <table class="cstats">
            <thead>
              <tr>
                <th>${METRIC[k].unit}</th>
                <th>Now</th>
                ${extremesShown ? html`<th>Min</th><th>Max</th>` : nothing}
              </tr>
            </thead>
            <tbody>
              ${names.map((n) => html`<tr><td>${n}</td><td>--</td>${extremesShown ? html`${blank}${blank}` : nothing}</tr>`)}
            </tbody>
          </table>
        </div>
        <div class="key"><span>&nbsp;</span></div>
        ${setDefault}
      </section>`;
    }
    const h = e.h, rows = this.chartRows(z, k, h), n = rows[0].line.length - 1;
    const raw = this.eff(z.id), judged = this.judged(z), times = this.judged(z, "schedule") ? timesOf(raw, this.states) : null;
    const live = withLiveLimits(raw, this.states);
    const bands = judged && k !== "light" ? { day: bandsOf(live, "day", k), night: bandsOf(live, "night", k) } : null;
    const t0 = rows[0].line[0].t, t1 = rows[0].line[n].t;
    const lim = this.chartLimits(z, k, rows[0].line, bands, times), steps = limitSteps(lim, t0, t1);
    const limits = bands ? [bands.day, bands.night, ...steps.map((st) => st.vals)].flatMap((b) => (b ? [b[0], b[4]].filter((x): x is number => x !== null) : [])) : [];
    const [lo, hi] = yRange(rows.map((r) => r.line), k, limits);
    /* Both axes are labelled at round numbers and round clock times, wherever those fall inside the plot. */
    const yt = niceTicks(lo, hi);
    const axis = (v: number) => (k === "light" ? (hi < 8000 ? Math.round(v).toLocaleString() : `${Math.round(v / 1000)}k`) : v.toFixed(yt.dp));
    const W = Math.max(300, this.chartW || 300), H = W < 520 ? 210 : 260, T = 8, B = 22, PH = H - T - B;
    const { L, R: Rm, PW } = chartGutters(W, yt.at.map((v) => this.labelWidth(axis(v))));
    this.chartGeom = { W, L, PW, n };
    const X = (i: number) => L + (n ? i / n : 0) * PW, Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * PH;
    /* Night shading and the bands step on the same moments: each lights on and off, and each change to a limit. */
    const XT = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * PW;
    const parts: TemplateResult[] = [];
    const nights = stepRuns(steps, XT, (st) => (st.p === "night" ? [0] : null));
    for (const r of nights) parts.push(svg`<rect x=${r[0].a} y=${T} width=${r[r.length - 1].b - r[0].a} height=${PH} fill="var(--shade)"></rect>`);
    if (bands) {
      const pair = (top: number, bottom: number) => (st: { vals: (number | null)[] }) => {
        const a = st.vals[top], b = st.vals[bottom];
        return a === null || b === null ? null : [Y(a), Y(b)];
      };
      parts.push(svg`<path data-band="range" d=${stepArea(stepRuns(steps, XT, pair(4, 0)))} fill="var(--band)"></path><path data-band="ideal" d=${stepArea(stepRuns(steps, XT, pair(3, 1)))} fill="var(--ideal)"></path>`);
      const tg = stepLine(stepRuns(steps, XT, (st) => (st.vals[2] === null ? null : [Y(st.vals[2])])));
      if (tg) parts.push(svg`<path data-band="target" d=${tg} fill="none" stroke="var(--muted)" stroke-dasharray="3 3"></path>`);
    }
    for (const v of yt.at) {
      const y = Y(v);
      parts.push(svg`<line x1=${L} x2=${W - Rm} y1=${y} y2=${y} stroke="var(--line)"></line><text x=${L - 6} y=${y + 4} text-anchor="end">${axis(v)}</text>`);
    }
    for (const t of n ? timeTicks(t0, t1, R.hours, W < 520) : []) {
      const x = L + ((t - t0) / (t1 - t0)) * PW;
      parts.push(svg`<line x1=${x} x2=${x} y1=${T + PH} y2=${T + PH + 4} stroke="var(--line)"></line><text x=${x} y=${H - 6} text-anchor=${x < L + 18 ? "start" : x > W - Rm - 18 ? "end" : "middle"}>${tickWords(t, R.hours)}</text>`);
    }
    const path = (line: Point[]) => {
      let d = "", pen = false;
      line.forEach((p, i) => {
        if (p.v === null) return void (pen = false);
        d += `${pen ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`;
        pen = true;
      });
      return d;
    };
    /* Every line at full strength: faded, a sensor's 1px line vanished into the ideal band in dark mode. The combined line
       is told apart by its weight and colour, and it's drawn last, on top. */
    for (const r of [...rows].reverse()) parts.push(svg`<path d=${path(r.line)} fill="none" stroke=${r.color} stroke-width=${r.width}></path>`);
    const at = this.chartAt, shown = at ?? n;
    if (at !== null) {
      parts.push(svg`<line x1=${X(at)} x2=${X(at)} y1=${T} y2=${T + PH} stroke="var(--muted)"></line>`);
      for (const r of rows) if (r.line[at].v !== null) parts.push(svg`<circle cx=${X(at)} cy=${Y(r.line[at].v as number)} r="3" fill=${r.color}></circle>`);
    }
    const showExtremes = k !== "light";
    const cell = (m: { v: number; t: number } | null) => (m ? html`${fmt(k, m.v)}<span class="sub">${whenWords(m.t, R.hours)}</span>` : "--");
    const note = keptNote(h, R.hours);
    /* Said only when the record of stored limits starts inside the range drawn: before it they're assumed. */
    const known = bands && lim.knownFrom !== null && lim.knownFrom > t0 && lim.knownFrom < t1 ? whenWords(Math.round(lim.knownFrom), R.hours) : "";
    return html`<section class="card">
      ${head}
      <div class="chart">
        <svg
          viewBox="0 0 ${W} ${H}"
          tabindex="0"
          role="img"
          aria-label="${METRIC[k].label} over the last ${R.label} for ${z.name}. Move across it, or use the left and right arrows, to read a point in time."
          @pointerdown=${this.chartPointer}
          @pointermove=${this.chartPointer}
          @pointerleave=${(ev: PointerEvent) => ev.pointerType === "mouse" && (this.chartAt = null)}
          @keydown=${this.chartKey}
        >
          ${parts}
        </svg>
      </div>
      <div class="tbl-wrap">
        <table class="cstats">
          <thead>
            <tr>
              <th>${METRIC[k].unit}</th>
              <th>${at === null ? "Now" : whenWords(rows[0].line[at].t, R.hours)}</th>
              ${showExtremes ? html`<th>Min</th><th>Max</th>` : nothing}
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const ex = extremes(r.line);
              return html`<tr>
                <td><i style="background:${r.color}"></i>${r.name}</td>
                <td>${fmt(k, r.line[shown].v)}</td>
                ${showExtremes ? html`<td>${cell(ex.min)}</td><td>${cell(ex.max)}</td>` : nothing}
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      ${note ? html`<p class="chart-note">${note}</p>` : nothing}
      <div class="key">
        ${bands ? html`<span><i style="background:var(--ideal)"></i>Ideal zone</span><span><i style="background:var(--band);outline:1px solid var(--line)"></i>Min to max</span>` : nothing}
        ${nights.length ? html`<span><i style="background:var(--shade);outline:1px solid var(--line)"></i>Lights off</span>` : nothing}
        ${known ? html`<span class="keyline" id="chart-kf">Limits before ${known} are shown as they were at ${known}.</span>` : nothing}
      </div>
      ${setDefault}
    </section>`;
  }

  /* The limits as they were over the chart's range, from the history answers: the targets zone's limits, and the period
     of the zone whose day and night it follows. Until an answer arrives, or where it was dropped, the limits as they are
     now stand in. A zone whose day and night aren't judged yet draws no period, so no bands, as before. */
  private chartLimits(z: Zone, k: Metric, points: Point[], bands: { day: (number | null)[] | null; night: (number | null)[] | null } | null, times: { dayAt: number; nightAt: number } | null): Limits {
    const now = limitsNow(points, bands, times);
    if (k === "light") return now;
    const answer = (w: { key: string } | null) => (w ? this.hist[w.key]?.h?.limits : undefined);
    const a = answer(this.chartWant(z.id)), pw = this.periodWant(z.id), b = pw ? answer(pw) : a;
    const period = this.judged(z, "schedule") ? (b ?? now).period : now.period;
    return { day: (a ?? now).day, night: (a ?? now).night, period, knownFrom: a?.knownFrom ?? null };
  }

  /* Stored with the zone, so it's the same on every screen the panel is opened on, and reviewed like any other change. */
  private historyDefault(z: Zone, view: HistoryView): void {
    this.modal = {
      kind: "review",
      changes: [{ label: `${z.name}'s History opens on`, before: historyWords(z.history ?? HISTORY_DEFAULT), after: historyWords(view) }],
      note: "This only changes Environment Control. Nothing in Home Assistant changes.",
      busy: false,
      error: "",
      apply: () => this.save((c) => setHistory(c, z.id, view)),
      after: () => this.toast(`${z.name}'s History now opens on ${historyWords(view)}.`),
    };
  }

  /* The zone's combined light over the last 4 hours, as the HA dashboard draws it: black to yellow between 1210 and
     2120 lx. The zone's light card and its Overview card draw the same line. */
  private lightSpark(z: Zone, height: number, cls: string) {
    const want = this.lightWant(z.id), h = want ? this.hist[want.key]?.h : null;
    if (!h) return nothing;
    const rows = this.chartRows(z, "light", h), pts = rows[0].line, n = pts.length - 1;
    const vals = pts.flatMap((p) => (p.v === null ? [] : [p.v]));
    if (!vals.length) return nothing;
    const W = 300, max = Math.max(...vals, 2120) * 1.05, X = (i: number) => (n ? i / n : 0) * W, Y = (v: number) => height - 3 - (v / max) * (height - 6);
    let d = "", pen = false;
    pts.forEach((p, i) => {
      if (p.v === null) return void (pen = false);
      d += `${pen ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`;
      pen = true;
    });
    const id = `lg-${cls}-${z.id}`, name = rows.length > 1 ? `Light (${rows[0].name})` : "Light";
    return html`<svg class=${cls} viewBox="0 0 ${W} ${height}" preserveAspectRatio="none" role="img" aria-label="${name} in ${z.name} over the last 4 hours">
      ${svg`<defs><linearGradient id=${id} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1=${Y(2120)} y2=${Y(1210)}><stop offset="0" style="stop-color:var(--lhigh)"></stop><stop offset="1" style="stop-color:var(--llow)"></stop></linearGradient></defs>
      <path d=${d} fill="none" stroke="url(#${id})" stroke-width="2" vector-effect="non-scaling-stroke"></path>`}
    </svg>`;
  }

  /* Live readings. */
  private raw(id: string | null): Record<string, unknown> | undefined {
    return this.config.zones.find((z) => z.id === id);
  }

  /* The zone as it's judged and shown: the parent's limits, or day and night, where it shares that hardware (#91).
     Read only: anything saved goes by raw(). */
  private eff(id: string | null): Record<string, unknown> | undefined {
    return effectiveZone(this.config.zones, this.config.devices, this.raw(id));
  }

  private takes(id: string | null): Takes {
    return takesOf(this.config.zones, this.config.devices, this.raw(id));
  }

  private notHere(kind: keyof typeof notHereWords, title: string, t: Takes): void {
    const p = String(t.parent?.name ?? t.parent?.id ?? "");
    this.modal = { kind: "guard", title, text: notHereWords[kind](p), keep: "", go: "OK", only: true, safe: true, action: () => {} };
  }

  private methodOf(id: string): Method {
    const c = this.raw(id)?.combine as Record<string, unknown> | undefined;
    return c && typeof c.env === "string" && c.env in METHODS ? (c.env as Method) : "mean";
  }

  private readingsOf(id: string): SensorReading[] {
    return sensorsOf(this.raw(id)).filter((s) => s.kind === "env").map((s) => readSensor(s, this.states, this.now));
  }

  private zoneNow(id: string, k: Metric): ZoneReading {
    return zoneReading(this.readingsOf(id), k, this.methodOf(id));
  }

  /* A zone made before setup steps were recorded counts as having its targets; a new one waits for Targets. */
  /* A linked zone judged by its parent's limits, or following its parent's day and night, waits for the parent's. */
  private judged(z: Zone, what: "targets" | "schedule" = "targets"): boolean {
    const t = this.takes(z.id), from = t.parent && (what === "targets" ? t.sensor : t.lights) ? (this.zoneById(String(t.parent.id)) ?? z) : z;
    return from.setup.targets === undefined || from.setup.targets === "done";
  }

  private minuteNow(): number {
    const d = new Date(this.now);
    return d.getHours() * 60 + d.getMinutes();
  }

  /* Day or night by the zone's own source: its helpers' live times, times set here, or the switches it follows. Null
     when it follows switches and none of them is reporting, and then nothing is judged. */
  private periodNow(z: Zone): "day" | "night" | null {
    return periodOf(this.eff(z.id), this.states, this.minuteNow());
  }

  private bandNow(z: Zone, k: Metric) {
    const p = this.periodNow(z);
    return p ? bandsOf(withLiveLimits(this.eff(z.id), this.states), p, k) : null;
  }

  private stateOf(z: Zone, k: Metric): BandState {
    if (k === "light") return "unset";
    return bandState(this.bandNow(z, k), this.zoneNow(z.id, k).value, this.judged(z));
  }

  private verdictOf(z: Zone): ZoneVerdict {
    return zoneVerdict(this.readingsOf(z.id), this.methodOf(z.id), withLiveLimits(this.eff(z.id), this.states), this.periodNow(z), this.judged(z));
  }

  /* Inside the heading and after the name, so a screen reader meets the name first, but drawn on its left (the
     stakeholder's call). Not carried by colour alone: the words are its hover text and its name. */
  private stateDot(z: Zone) {
    const { state, words } = this.verdictOf(z);
    return html`<span class="zdot ${state}" role="img" aria-label=${words} title=${words}></span>`;
  }

  private pill(state: BandState) {
    return html`<span class="pill ${state === "unset" ? "plain" : state === "dead" ? "nodata" : state}">${BAND_WORDS[state]}</span>`;
  }

  private ic(name: "thermo" | "drop" | "gauge" | "sun" | "link", color: string) {
    return html`<span class="ic" style="--c:${color}">${icon(name)}</span>`;
  }

  private track(z: Zone, k: Metric) {
    const band = this.bandNow(z, k), v = this.zoneNow(z.id, k).value;
    if (!this.judged(z) || !band) return html`<div class="track unset" aria-hidden="true"><span class="bandc"></span></div>`;
    /* Min and Max can be helpers set in HA in either order. The scale runs low to high whichever they are, so a Min above
       Max, where nothing is ideal and every reading is critical, draws all red instead of mirrored, and an equal pair
       still has width. */
    const [mn, lo, tg, hi, mx] = band.map((x) => x ?? 0), pad = (Math.abs(mx - mn) || 1) * 0.35, a = Math.min(mn, mx) - pad, b = Math.max(mn, mx) + pad;
    const x = (n: number) => Math.min(100, Math.max(0, ((n - a) / (b - a)) * 100)), w = (from: number, to: number) => Math.max(0, x(to) - x(from));
    return html`<div class="track" aria-hidden="true">
      <span class="bandc"></span><span class="bandr" style="left:${x(mn)}%;width:${w(mn, mx)}%"></span><span class="bandi" style="left:${x(lo)}%;width:${w(lo, hi)}%"></span>
      ${band[2] === null ? nothing : html`<span class="tick" style="left:${x(tg)}%"></span>`}${v === null ? nothing : html`<span class="dot ${this.stateOf(z, k)}" style="left:${x(v)}%"></span>`}
    </div>`;
  }

  private periodBlock(z: Zone) {
    const r = this.eff(z.id), light = this.zoneNow(z.id, "light").value;
    if (!this.judged(z, "schedule")) return html`<div class="period"><div class="period-top"><span><strong>Day and night not set up</strong></span><span class="muted">Set with Targets, day and night</span></div></div>`;
    const period = this.periodNow(z), times = timesOf(r, this.states), lux = light === null ? nothing : html`<span class="lux">${fmt("light", light)} lx</span>`;
    /* Following switches has no times and no countdown: it's day when they say so. */
    if (!times)
      return html`<div class="period"><div class="period-top">
        <span><strong>${period === "day" ? "Lights on" : period === "night" ? "Lights off" : "Lights not reporting"}</strong>${lux}</span>
        <span class="muted">${period ? "Following its light switches" : "None of its light switches is reporting, so nothing is judged"}</span>
      </div></div>`;
    const { dayAt, nightAt } = times, day = period === "day", now = this.minuteNow();
    const seg = (a: number, b: number) => html`<i style="left:${a / 14.4}%;width:${(b - a) / 14.4}%"></i>`;
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const left = ((((day ? nightAt : dayAt) - now) % 1440) + 1440) % 1440;
    return html`<div class="period">
      <div class="period-top">
        <span><strong>${day ? "Lights on" : "Lights off"}</strong>${light === null ? nothing : html`<span class="lux">${fmt("light", light)} lx</span>`}</span>
        <span class="muted">${hhmm(dayAt)} - ${hhmm(nightAt)}, ${Math.floor(left / 60)}h ${String(left % 60).padStart(2, "0")}m left</span>
      </div>
      <div class="strip" role="img" aria-label="Lights on ${hhmm(dayAt)} to ${hhmm(nightAt)}, time now ${hhmm(now)}">
        ${dayAt < nightAt ? seg(dayAt, nightAt) : html`${seg(dayAt, 1440)}${seg(0, nightAt)}`}<b style="left:${now / 14.4}%"></b>
      </div>
    </div>`;
  }

  private static readonly LOOKS: Record<Metric, ["thermo" | "drop" | "gauge" | "sun", string]> = {
    temperature: ["thermo", "var(--temp)"],
    humidity: ["drop", "var(--hum)"],
    vpd: ["gauge", "var(--vpd)"],
    light: ["sun", "var(--sun)"],
  };

  /* Which sensors made a reading, and which were left out and why, so a combined number never hides a dead sensor. */
  private combinedWords(id: string, k: Metric): string {
    const r = this.zoneNow(id, k), all = this.readingsOf(id);
    if (all.length < 2) return r.missing.length ? `${r.missing[0].name} has no data.` : "";
    const parts = r.used.map((s) => `${s.name} ${fmt(k, s.values[k])}`);
    const out = [`${METHODS[r.method]} of ${r.used.length}${parts.length ? `: ${parts.join(", ")}` : ""}`];
    for (const s of r.missing) out.push(`${s.name} ${s.health === "stale" ? "is stale" : "has no data"}, left out`);
    if (r.notCounted.length) out.push(`${r.notCounted.map((s) => s.name).join(", ")} not counted`);
    return `${out.join(". ")}.`;
  }

  private overview() {
    if (!this.stored) return html`<div><h1>Overview</h1></div><p class="muted">Waiting for Home Assistant.</p>`;
    if (!this.zones.length)
      return html`<div><h1>Overview</h1></div><section class="card">
        <h2>No zones yet</h2>
        <p class="muted">Add a zone, then map its sensors and devices from Home Assistant.</p>
        <div class="row">${this.addButton("Add a zone")}</div>
      </section>`;
    const METRICS: Metric[] = ["temperature", "humidity", "vpd"];
    /* The banners list the causes the dots are judged on, so a red dot always has its line under Critical (#191). A
       problem only a single sensor has names the sensor, worded as the zone's own would be, critical high or low. A
       reading with no data is listed under Critical with the critical ones, a single sensor's too, since it turns the
       dot red (#232), and a zone left with no sensors is listed as well. With one sensor the zone's figure is that
       sensor's, so naming it would only repeat the zone. */
    const issues = this.zones
      .filter((z) => this.judged(z))
      .flatMap((z) => {
        const many = this.readingsOf(z.id).filter((s) => s.counted).length > 1;
        const lines = this.verdictOf(z)
          .causes.filter((c) => isProblem(c.state))
          .map((c) => ({
            z,
            crit: isRed(c.state),
            text: `${z.name} ${c.sensor && many ? `${c.sensor.name} ` : ""}${METRIC[c.k].short} ${ISSUE[c.state]}`,
          }));
        return lines.filter((l, i) => lines.findIndex((m) => m.text === l.text) === i);
      });
    const group = (list: typeof issues, title: string, cls: string) =>
      list.length
        ? html`<div class="notice ${cls}">
            <strong>${title}</strong>${list.map((x) => html`<button class="fixlink" @click=${() => this.go("zone", x.z.id)}>${x.text} &rsaquo;</button>`)}
          </div>`
        : nothing;
    const judgedAny = this.zones.some((z) => this.judged(z) && this.readingsOf(z.id).length);
    const sorting = this.sortOn, shown = this.sortedZones;
    const head = html`<div class="pagehead">
      <div><h1>Overview</h1>${sorting ? html`<p class="muted small" id="sort-note" tabindex="-1">Sorting the cards: move them with the arrows.</p>` : nothing}</div>
      ${this.zones.length >= 2 && !sorting ? html`<button class="btn headbtn" data-sort @click=${this.startSort}>Sort</button>` : nothing}
    </div>`;
    /* While sorting, a card is no button, so a tap on it can't open its zone and lose the order. A family moves as one
       block, by its own arrows, and a card in it moves only inside it, so a family is never split (#91). */
    const runs = familyRuns(shown), runOf = (z: Zone) => runs.findIndex((r) => r.zones.includes(z));
    const arrows = (kind: "move" | "block", id: string, label: string, first: boolean, last: boolean, inner = false) =>
      html`<div class="arrows">${([[-1, "up", "to previous", first], [1, "down", "to next", last]] as const).map(
        ([by, look, word, off]) =>
          html`<button
            class="btn move${inner ? " inner" : ""}"
            data-move=${kind === "move" ? id : nothing}
            data-moveblock=${kind === "block" ? id : nothing}
            data-by=${by}
            aria-label="Move ${label} ${word}${inner ? " in its group" : ""}"
            ?disabled=${off}
            @click=${() => (kind === "block" ? this.moveBlock(id, by) : this.moveCard(id, by))}
          >${icon(look)}</button>`,
      )}</div>`;
    const cardArrows = (z: Zone) => {
      const at = runOf(z), r = runs[at], j = r.zones.indexOf(z);
      return r.zones.length === 1 ? arrows("move", z.id, z.name, at === 0, at === runs.length - 1) : arrows("move", z.id, z.name, j === 0, j === r.zones.length - 1, true);
    };
    /* The link tab sits on the seam between a linked zone and its neighbour on the parent's side, so each seam has one. */
    const tab = (z: Zone) => {
      const r = runs[runOf(z)], p = parentOf(shown, z);
      if (!p || r.zones.length < 2 || !r.zones.includes(p)) return nothing;
      const said = `Zone: ${z.name} is linked to Zone: ${p.name}`;
      return html`<span class="linktab ${r.zones.indexOf(z) < r.zones.indexOf(p) ? "after" : "before"}" role="img" aria-label=${said} title=${said}>${icon("link")}</span>`;
    };
    const card = (z: Zone, body: TemplateResult) =>
      sorting
        ? html`<div class="card zone-card sorting" data-sortcard=${z.id}>${tab(z)}${body}</div>`
        : html`<button class="card zone-card" @click=${() => this.go("zone", z.id)}>${tab(z)}${body}</button>`;
    const zoneCard = (z: Zone) => {
      const n = this.readingsOf(z.id).filter((s) => s.counted && s.health === "ok").length, light = this.zoneNow(z.id, "light").value;
      /* The stakeholder (#189): the link's words are only the link tab's hover text, so a linked card's head carries none. */
      const parts = [[n >= 2 ? `${METHODS[this.methodOf(z.id)]} of ${n} sensors` : "", "zcombined"]].filter(([t]) => t);
      const note = parts.length
        ? html`<span class="small muted cardnote">${parts.map(([t, c], i) => html`${i ? html`<span aria-hidden="true"> · </span>` : nothing}<span class=${c}>${t}</span>`)}</span>`
        : nothing;
      return card(z, html`
        <div class="card-head"><h2>${z.name}${this.stateDot(z)}</h2>${note}${stepsLeft(z).length ? html`<span class="pill warn">Not set up</span>` : nothing}${sorting ? cardArrows(z) : nothing}</div>
        ${this.periodBlock(z)}
        <div class="rows">
          ${METRICS.map(
            (k) => html`<div class="mrow">
              ${this.ic(...EcApp.LOOKS[k])}
              <div><div class="t1">${METRIC[k].label}</div><div class="t2">${fmt(k, this.zoneNow(z.id, k).value)}<span>${METRIC[k].unit}</span></div></div>
              ${this.track(z, k)}
              <div class="pillcell">${this.pill(this.stateOf(z, k))}</div>
            </div>`,
          )}
          ${this.noLight(z.id)
            ? nothing
            : html`<div class="mrow">
                ${this.ic(...EcApp.LOOKS.light)}
                <div><div class="t1">Light</div><div class="t2">${fmt("light", light)}<span>lx</span></div></div>
                ${this.lightSpark(z, 34, "lspark")}
              </div>`}
        </div>
        <p class="small muted">${this.zoneCounts(z)}</p>`);
    };
    /* A family is drawn as one joined card. Stacked, it takes a row per card, so the zones beside it fill in round it. */
    const family = (r: (typeof runs)[number], i: number) => {
      if (r.zones.length === 1) return zoneCard(r.zones[0]);
      const names = andList(r.zones.map((z) => z.name));
      const bar = sorting
        ? html`<div class="fambar">${this.ic("link", "var(--muted)")}<span class="small">${names}</span>${arrows("block", r.root, names, i === 0, i === runs.length - 1)}</div>`
        : nothing;
      return html`<div class="fam n${Math.min(r.zones.length, 4)}${sorting ? " sorting" : ""}" role="group" aria-label="${names}, linked" data-family=${r.root} style="--n:${r.zones.length}">
        ${bar}<div class="famcards">${repeat(r.zones, (z) => z.id, zoneCard)}</div>
      </div>`;
    };
    return html`${head}${sorting
        ? nothing
        : issues.length
          ? html`${group(issues.filter((x) => x.crit), "Critical", "critical")}${group(issues.filter((x) => !x.crit), "Outside ideal zone", "warn")}`
          : judgedAny
            ? html`<div class="notice calm"><strong>All zones ideal</strong></div>`
            : nothing}
      <div class="cards zones">${repeat(runs, (r) => (r.zones.length > 1 ? `fam:${r.root}` : r.root), family)}</div>`;
  }

  /* A card whose combine note wraps under its name would start its day strip and tracks lower than its neighbour's, so
     every head in a row takes the tallest one's height. */
  private levelHeads(): void {
    const heads = [...(this.zoneGrid?.querySelectorAll<HTMLElement>(".zone-card > .card-head") ?? [])];
    for (const h of heads) h.style.minHeight = "";
    const wanted = levelledHeights(heads.map((h) => h.getBoundingClientRect()));
    heads.forEach((h, i) => {
      const t = wanted[i];
      if (t !== null) h.style.minHeight = `${t}px`;
    });
  }

  /* After levelHeads, whose heights can move the rows below. Cards are moved with a relative offset, so no card's place in
     the grid changes and the next read starts from where the grid put them. */
  private centreRows(): void {
    const grid = this.zoneGrid as HTMLElement | null;
    if (!grid) return;
    const items = [...grid.children] as HTMLElement[];
    for (const it of items) it.style.removeProperty("--rowshift");
    if (getComputedStyle(grid).gridTemplateColumns.split(" ").length < 2) return;
    const shifts = rowShifts(grid.getBoundingClientRect(), items.map((it) => it.getBoundingClientRect()));
    items.forEach((it, i) => {
      const shift = shifts[i];
      if (shift !== null) it.style.setProperty("--rowshift", `${shift}px`);
    });
  }

  private tile(z: Zone, k: Metric) {
    const r = this.zoneNow(z.id, k), band = this.bandNow(z, k), words = this.combinedWords(z.id, k);
    return html`<div class="tile">
      <div class="tile-top">${this.ic(...EcApp.LOOKS[k])}<div><div class="name">${METRIC[k].label}</div><div class="val">${fmt(k, r.value)} <small>${METRIC[k].unit}</small></div></div></div>
      <div class="tnotes">
        ${words ? html`<div class="tavg">${words}</div>` : nothing}
        ${k === "vpd" && this.readingsOf(z.id).length
          ? html`<div class="tavg">${this.leafLine(z)} <button class="fixlink small" @click=${() => this.openCalibration(z.id)}>Change &rsaquo;</button></div>`
          : nothing}
      </div>
      ${this.track(z, k)}
      ${this.judged(z) && band
        ? html`<div class="range">${["Min", "Low", "Target", "High", "Max"].map((l, i) => html`<span><b>${band[i] === null ? "-" : band[i]}</b>${l}</span>`)}</div>
            <div>${this.pill(this.stateOf(z, k))}</div>`
        : html`<div><button class="fixlink small" @click=${() => this.openSchedule(z.id)}>Targets not set up yet &rsaquo;</button></div>
            <div></div>`}
    </div>`;
  }

  /* The offset each VPD uses, said once when every sensor shares one. */
  private leafLine(z: Zone): string {
    const offsets = new Set(sensorsOf(this.raw(z.id)).filter((s) => s.kind === "env").map((s) => leafOf(s, this.states)));
    if (offsets.size !== 1) return "Leaf temperature offset per sensor.";
    const x = [...offsets][0];
    return `Leaf temperature offset ${x > 0 ? "+" : ""}${x.toFixed(1)} °C.`;
  }

  private lightCard(z: Zone) {
    const r = this.zoneNow(z.id, "light"), all = this.readingsOf(z.id);
    return html`<div class="lcard">
      <div class="name">${all.length >= 2 ? `Light (${METHODS[r.method]})` : "Light"}</div>
      <div class="val">${fmt("light", r.value)} <small>lx</small></div>
      ${this.lightSpark(z, 60, "lline")}
    </div>`;
  }

  /* What tapping a mark tells: where it is, its height, its reading and when it last reported. */
  private markDetail(z: Zone) {
    const c = this.config, items = zoneItems(c, z.id), L = storedLayout(this.raw(z.id));
    const it = [...items.sensors, ...items.devs, ...items.virt].find((x) => x.id === this.picked && x.pos);
    if (!it) return html`<div class="detail muted">Tap a sensor or device to see where it is and how it's doing.</div>`;
    const where = posText(it.pos as Spot, L);
    if (it.kind === "virtual") return html`<div class="detail"><strong>${it.name}</strong><span>${where}.</span><span class="muted">Virtual device. Home Assistant doesn't have it, so it's only shown on the map.</span></div>`;
    if (it.kind === "device") {
      const entity = this.storedEntity(it.id), st = entity ? this.states[entity] : undefined;
      const state = !st || st.state === "unavailable" || st.state === "unknown" ? "Unavailable" : st.state === "on" ? "On" : st.state === "off" ? "Off" : st.state;
      return html`<div class="detail"><strong>${it.name}</strong><span>${where}. ${it.type ?? "Unknown device type"}.</span><span>${state}.</span><span class="muted">${entity ?? ""}</span></div>`;
    }
    const s = sensorsOf(this.raw(z.id)).find((x) => x.id === it.id);
    if (!s) return nothing;
    if (s.kind === "soil") {
      const v = (k: string, unit: string) => {
        const e = s.entities[k], n = e ? numberOf(this.states[e]) : null;
        return n === null ? "--" : `${n.toFixed(k === "ec" ? 2 : 1)} ${unit}`;
      };
      return html`<div class="detail"><strong>${it.name}</strong><span>${where}.</span><span>Moisture ${v("moisture", "%")}, pwEC ${v("ec", "mS/cm")}, ${v("temperature", "°C")}.</span><span class="muted">Soil probe readings arrive in full with irrigation.</span></div>`;
    }
    const r = readSensor(s, this.states, this.now);
    const reading = r.health === "dead" ? "No data. Left out of the zone's readings." : r.health === "stale" ? "Stale. Left out of the zone's readings." : `${fmt("temperature", r.values.temperature)} °C, ${fmt("humidity", r.values.humidity)} % RH, VPD ${fmt("vpd", r.values.vpd)} kPa${s.avg ? "" : ". Not counted in the zone's readings"}`;
    const x = leafOf(s, this.states);
    return html`<div class="detail">
      <strong>${it.name}</strong><span>${where}. ${it.level ? LEVELS[it.level] : "Height not set"}.</span><span>${reading}.</span>
      <span class="muted">${ago(r.at, this.now)}</span>
      <span class="muted"
        >${x === 0 ? "Leaf the same as air" : `Leaf ${Math.abs(x).toFixed(1)} °C ${x < 0 ? "below" : "above"} air`}, from ${s.leafEntity && !s.leafUnused ? "the board" : "Environment Control"}.
        <button class="fixlink small" @click=${() => this.openCalibration(z.id)}>Change &rsaquo;</button></span
      >
    </div>`;
  }

  /* The zone's map as it's placed, with a height filter. Devices have no height, so they show only under All. */
  private zoneMap(z: Zone) {
    const c = this.config, L = storedLayout(this.raw(z.id)), items = zoneItems(c, z.id);
    const shown = [...items.sensors, ...items.devs.filter((x) => x.pos), ...items.virt];
    const left = items.devs.filter((x) => !x.pos);
    return html`<section class="card">
      <div class="card-head"><h2>Zone map</h2></div>
      ${mapView(L, { items: shown, picked: this.picked, onPick: (id) => (this.picked = this.picked === id ? null : id), label: `Units, sensors and devices in ${z.name}` })}
      ${keyView}
      ${left.length
        ? html`<p class="small muted">
            ${plural(left.length, "device")} ${left.length > 1 ? "aren't" : "isn't"} on the map: ${left.map((x) => x.name).join(", ")}. They don't need to be, but only placed devices show
            here. <button class="fixlink" @click=${() => this.openLayoutWizard(z.id, [3])}>Place devices &rsaquo;</button>
          </p>`
        : nothing}
      ${this.markDetail(z)}
    </section>`;
  }

  private zoneCounts(z: Zone): string {
    const devices = this.devices.filter((d) => d.zones.includes(z.id)).length, placed = z.sensors.filter((s) => s.placed).length;
    return `${plural(devices, "device")}. ${placed} of ${plural(z.sensors.length, "sensor")} placed.`;
  }

  /* A report from HA for a device whose control was used: a sent command counts once the device reports it, and a
     confirmed one undone straight after says it was put back. */
  private controlsReported(entities: string[]): void {
    let next: Record<string, Ctl> | null = null;
    for (const d of this.config.devices) {
      const id = typeof d.id === "string" ? d.id : "", e = typeof d.entity === "string" ? d.entity : "";
      const was = this.ctl[id];
      if (!was || !entities.includes(e)) continue;
      const st = this.states[e], now = onReport(was, st, st?.by, Date.now());
      if (now && now !== was) (next ??= { ...this.ctl })[id] = now;
    }
    if (next) this.ctl = next;
  }

  /* The frame names a device and what to do, never an entity or a service: the host looks the device up in the setup it
     fetched itself and checks the action against what HA says the entity takes. A yes from the host means HA took the
     call, not that the device did it, so the row waits for the device to report. */
  private async control(d: ControlDevice, action: Action, value?: number | string, note?: string): Promise<void> {
    const want = wantOf(action, value), from = valueOf(this.states[d.entity], want);
    const c: Ctl = { status: "sending", want, since: Date.now(), from, ...(note ? { note } : {}) };
    const drag = { ...this.ctlDrag };
    delete drag[`${d.id}:${action}`];
    [this.ctl, this.ctlDrag] = [{ ...this.ctl, [d.id]: c }, drag];
    let mine: Ctl = c;
    /* Timed from the send, not the answer: a host that never answers must still end on Not confirmed. */
    setTimeout(() => {
      if (this.ctl[d.id] === c) this.ctl = { ...this.ctl, [d.id]: (mine = { status: "stuck", want, from }) };
    }, CTL_GIVE_UP_MS);
    const r = await this.ask("device", { id: d.id, action, ...(value === undefined ? {} : { value }) });
    if (this.ctl[d.id] !== mine) return;
    if (!r.ok) {
      this.ctl = { ...this.ctl, [d.id]: { status: "error", error: r.error ?? "Home Assistant didn't take it." } };
      return;
    }
    const reported = onReport(mine, this.states[d.entity], undefined, Date.now());
    if (reported && reported !== mine) this.ctl = { ...this.ctl, [d.id]: reported };
  }

  /* Waits for the device to answer the command just sent: true once it has, false if it didn't or wasn't sent. */
  private async answered(d: ControlDevice): Promise<boolean> {
    for (let i = 0; i < (CTL_GIVE_UP_MS + 2000) / 100; i++) {
      const c = this.ctl[d.id];
      if (!c || c.status === "done") return true;
      if (c.status !== "sending") return false;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  /* The device's extra mode, which Home Assistant can't ask for by name. It's reached the way it is by hand: the target
     humidity is moved one step and put back, each a command the device answers before the next is sent, and then the
     device is given time to report the mode. Nothing is assumed: if it never reports it, the row says so. */
  private async reachExtraMode(d: ControlDevice): Promise<void> {
    const steps = nudgeTargets(deviceView(d.entity, this.states[d.entity])), mode = d.extraMode;
    if (!steps) {
      this.ctl = { ...this.ctl, [d.id]: { status: "error", error: `${d.name} has no target humidity to move, which is how ${mode} mode is reached.` } };
      return;
    }
    const note = `Moving the target one step and back, which puts ${d.name} in ${mode} mode.`;
    /* Already asked for, the same steps aren't sent twice over each other. */
    if (this.ctl[d.id]?.status === "sending") return;
    for (const target of steps) {
      await this.control(d, "humidity", target, note);
      if (!(await this.answered(d))) return;
    }
    const want = { mode }, c: Ctl = { status: "sending", want, since: Date.now(), note };
    if (wanted(this.states[d.entity], want)) {
      this.ctl = { ...this.ctl, [d.id]: { status: "done", want, at: Date.now() } };
      return;
    }
    this.ctl = { ...this.ctl, [d.id]: c };
    setTimeout(() => {
      if (this.ctl[d.id] === c) this.ctl = { ...this.ctl, [d.id]: { status: "stuck", want } };
    }, CTL_GIVE_UP_MS);
  }

  /* The device reports a mode Home Assistant doesn't list: Device identification, at that device, with the mode filled
     in as its extra one, to be reviewed and applied like any other change. */
  private async addExtraMode(zoneId: string, entity: string, mode: string): Promise<void> {
    await this.fixRole(zoneId, entity);
    this.setMap((m) => (m.extra[entity] = mode));
  }

  /* A dial being turned: the number chosen so far, which nothing is sent for until the finger lifts or the buttons and
     keys are left alone. */
  private dialTo(key: string, n: number): void {
    if (this.ctlDrag[key] !== n) this.ctlDrag = { ...this.ctlDrag, [key]: n };
  }

  private dialDrop(key: string): void {
    clearTimeout(this.dialTimers[key]);
    const drag = { ...this.ctlDrag };
    delete drag[key];
    this.ctlDrag = drag;
  }

  private dialSend(d: ControlDevice, action: "brightness" | "humidity"): void {
    const key = `${d.id}:${action}`, n = this.ctlDrag[key];
    clearTimeout(this.dialTimers[key]);
    if (n === undefined) return;
    /* Turned back to where the device already is, there's nothing to ask for. */
    if (wanted(this.states[d.entity], wantOf(action, n))) this.dialDrop(key);
    else void this.control(d, action, n);
  }

  private dialSettle(d: ControlDevice, action: "brightness" | "humidity"): void {
    const key = `${d.id}:${action}`;
    clearTimeout(this.dialTimers[key]);
    this.dialTimers[key] = window.setTimeout(() => this.dialSend(d, action), DIAL_SETTLE_MS);
  }

  /* A device whose role isn't said yet: Device identification, at that device. The list waits for HA's catalog. */
  private async fixRole(zoneId: string, entity: string): Promise<void> {
    this.openMapDevices(zoneId);
    const target = controlTarget(entity);
    for (let i = 0; i < 50 && this.mapw && !this.shadowRoot?.querySelector(`#${target}`); i++) {
      this.setMap((m) => (m.step = 2));
      await this.updateComplete;
      if (!this.shadowRoot?.querySelector(`#${target}`)) await new Promise((r) => setTimeout(r, 100));
    }
    if (this.mapw) await this.jumpTo({ step: 2, target, text: "" });
  }

  private deviceControl(z: Zone, d: ControlDevice, cls: string) {
    /* A device the zone shares with its parent runs on the parent's automations, so it's switched only there (#91). It
       keeps its look but every control on it answers a tap with where it's changed, and nothing is sent from here. */
    const takes = this.takes(z.id), ro = takes.devices.has(d.id), owner = String(takes.parent?.name ?? "");
    const roCtl = ro ? "device" : nothing, roTitle = ro ? editIn(owner) : nothing, roAria = ro ? "true" : nothing;
    const st = this.states[d.entity], v = deviceView(d.entity, st), c = ro ? undefined : this.ctl[d.id], busy = v.down || c?.status === "sending";
    const lk = CLASS_LOOK[cls], line = ctlLine(c, d, v);
    const others = this.zones.filter((o) => o.id !== z.id && d.zones.includes(o.id)).map((o) => o.name);
    const extra = [
      v.kind === "humidifier" && !v.down && v.unitRh !== null ? `Unit RH ${v.unitRh}%.` : "",
      v.offList && v.mode && v.mode !== d.extraMode ? `${cap(v.mode)} isn't in its mode list.` : "",
      ro ? `Runs on Zone: ${owner}'s automations. Edit in ${owner}.` : others.length ? `Shared with ${andList(others)}.` : "",
    ].filter(Boolean).join(" ");
    /* A number is set on a dial. The thumb and the number in the middle are what the device reports, and move ahead of
       it only while a finger, a key or a button is choosing. The dot is the unit's own reading, where it has one. */
    /* only: the numbers the device takes, where it takes only some, as a dehumidifier whose target moves in steps of
       5 does. The dial, its buttons and its keys then land on those and nothing between. */
    /* off: a device that's off but still holds its number, as a dehumidifier does its target. The arc goes grey and the
       middle says Off, as a light's does, with the number kept in the caption so it can still be set before switching on. */
    const dial = (action: "brightness" | "humidity", label: string, caption: string, min: number, max: number, at: number | null, dot: number | null, only: number[] | null = null, off = false) => {
      const key = `${d.id}:${action}`, shown = this.ctlDrag[key] ?? at, step = DIAL_STEP[action];
      const t = shown === null ? null : dialT(shown, min, max), [tx, ty] = dialAt(t ?? 0);
      const snap = (n: number) => (only ? nearestChoice(only, n) : n);
      const up = (n: number) => (only ? choiceUp(only, n) : stepUp(n, step, max)), down = (n: number) => (only ? choiceDown(only, n) : stepDown(n, step, min));
      const under = (e: PointerEvent) => {
        const box = ((e.currentTarget as Element).closest("svg") as SVGSVGElement).getBoundingClientRect();
        return snap(dialValue(((e.clientX - box.left) / box.width) * 120, ((e.clientY - box.top) / box.height) * 120, min, max));
      };
      const held = (e: PointerEvent) => (e.currentTarget as Element).hasPointerCapture(e.pointerId);
      const [dx, dy] = dot === null || dot < min || dot > max ? [null, null] : dialAt(dialT(dot, min, max));
      return html`<div class="dial ${busy ? "busy" : ""}" style="--c:${off ? "var(--off)" : lk.c}">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path class="trk" d=${dialArc(0, 1)}></path>
          ${t === null ? nothing : svg`<path class="fil" d=${dialArc(0, t)}></path>`}
          ${dx === null ? nothing : svg`<circle class="unit-dot" cx=${dx} cy=${dy} r="2.6"></circle>`}
          ${t === null ? nothing : svg`<circle class="thumb" cx=${tx} cy=${ty} r="6.5"></circle>`}
          <path class="hit" d=${dialArc(0, 1)}
            @pointerdown=${(e: PointerEvent) => {
              if (busy || ro) return;
              e.preventDefault();
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
              this.dialTo(key, under(e));
            }}
            @pointermove=${(e: PointerEvent) => !ro && held(e) && this.dialTo(key, under(e))}
            @pointerup=${(e: PointerEvent) => held(e) && this.dialSend(d, action)}
            @pointercancel=${() => this.dialDrop(key)}></path>
        </svg>
        <div class="dial-mid"><span class="dial-cap">${off && shown !== null ? `${caption} ${shown}%` : caption}</span><span class="dial-num">${off || shown === null ? "Off" : html`${shown}<small>%</small>`}</span></div>
        <input class="sr" type="range" aria-label=${label} min=${min} max=${max} step=${only && only.length > 1 ? only[1] - only[0] : 1} .value=${live(String(shown ?? max))} ?disabled=${busy || ro}
          @input=${(e: Event) => !ro && this.dialTo(key, snap(Number((e.target as HTMLInputElement).value)))}
          @change=${() => !ro && this.dialSettle(d, action)} />
        <div class="dial-steps">
          ${ro
            ? html`<button aria-label="Lower ${label}" data-roctl=${roCtl} title=${roTitle} aria-disabled=${roAria}>&minus;</button>
                <button aria-label="Raise ${label}" data-roctl=${roCtl} title=${roTitle} aria-disabled=${roAria}>+</button>`
            : html`<button aria-label="Lower ${label}" ?disabled=${busy || shown === null || shown <= min} @click=${() => { this.dialTo(key, down(shown ?? min)); this.dialSettle(d, action); }}>&minus;</button>
                <button aria-label="Raise ${label}" ?disabled=${busy || (shown !== null && shown >= max)} @click=${() => { this.dialTo(key, up(shown ?? 0)); this.dialSettle(d, action); }}>+</button>`}
        </div>
      </div>`;
    };
    /* Modes sit in the middle of the row, between the device's name and its dial, so a row is as tall as its dial. */
    let controls: unknown = nothing, modes: unknown = nothing;
    if (!v.down && v.kind === "dimmer") {
      controls = dial("brightness", `${d.name} brightness`, "Brightness", 1, 100, v.brightness, null);
    } else if (!v.down && v.kind === "humidifier") {
      const choices = humidityChoices(v);
      const offered = modeChoices(v, d.extraMode, d.hiddenModes);
      modes = offered.length
          ? html`<fieldset class="chips ctl-modes">
              <legend class="sr">${d.name} mode</legend>
              <div class="chiprow">
                ${offered.map(
                  (m) => html`<label class="chip"
                    ><input type="radio" name=${`mode-${d.id}`} .checked=${live(v.mode === m)} ?disabled=${busy && !ro} data-roctl=${roCtl} title=${roTitle} aria-disabled=${roAria}
                      @click=${(e: Event) => ro && e.preventDefault()}
                      @change=${() => void (ro ? undefined : v.modes.includes(m) ? this.control(d, "mode", m) : this.reachExtraMode(d))} />${cap(m)}</label
                  >`,
                )}
              </div>
            </fieldset>`
          : nothing;
      controls = choices.length > 1 && v.setpoint !== null ? dial("humidity", `${d.name} target humidity`, "Target", choices[0], choices[choices.length - 1], v.setpoint, v.unitRh, v.stepRh === null ? null : choices, !v.on) : nothing;
    }
    return html`<div class="dev ${ro ? "ro" : ""}" data-device=${d.id}
      @click=${(e: Event) => ro && !(e.target as Element).closest(".fixlink") && !String(getSelection()) && this.notHere("device", d.name, takes)}>
      <span class="ic" style="--c:${v.on ? lk.c : "var(--off)"}">${icon(lk.icon)}</span>
      <div class="dev-text">
        <div class="dev-name">${d.name}</div>
        <div class="dev-sub">${v.down ? html`<span class="pill dead">${v.text}</span>` : `${v.text}.`} ${extra}</div>
        <div class="dev-sub">${[d.family, LINK_LABEL[d.link as LinkKind]].filter(Boolean).join(", ")}</div>
        ${v.offList && v.mode && v.mode !== d.extraMode
          ? html`<button class="fixlink" @click=${() => void this.addExtraMode(z.id, d.entity, v.mode as string)}>Add ${cap(v.mode)} as a mode &rsaquo;</button>`
          : nothing}
      </div>
      ${modes === nothing ? nothing : html`<div class="dev-modes">${modes}</div>`}
      <div class="dev-ctl">
        ${controls}
        ${ro
          ? html`<button class="sw ${v.on ? "on" : ""}" role="switch" aria-checked=${v.on ? "true" : "false"} aria-label=${d.name} data-roctl="device" title=${editIn(owner)} aria-disabled="true"><i></i></button>`
          : html`<button class="sw ${v.on ? "on" : ""}" role="switch" aria-checked=${v.on ? "true" : "false"} aria-label=${d.name} ?disabled=${busy}
          @click=${() => void this.control(d, v.on ? "turn_off" : "turn_on")}><i></i></button>`}
      </div>
      ${line ? html`<div class="ctl-status ${line.tone}" role="status">${line.text}</div>` : nothing}
    </div>`;
  }

  /* The zone's climate hardware and lights, grouped as the map's key groups them, each group beside the reading it moves. */
  private controlsCard(z: Zone) {
    const { groups, unknown } = zoneControls(this.config, z.id), sensed = this.readingsOf(z.id).length > 0;
    const reading = (k: Metric) =>
      html`<span class="ctl-reading">${fmt(k, this.zoneNow(z.id, k).value)} ${METRIC[k].unit}${k !== "light" && this.judged(z) && this.bandNow(z, k) ? this.pill(this.stateOf(z, k)) : nothing}</span>`;
    return html`<section class="card" id="controls">
      <div><h2>Controls</h2><p class="muted small">A tap is sent to Home Assistant, and a control only moves once the device reports back.</p></div>
      ${unknown.map(
        (d) => html`<button class="notice fix" @click=${() => void this.fixRole(z.id, d.entity)}>
          <span>${d.name} isn't shown until you say what it is.</span><span class="fixgo">Fix &rsaquo;</span>
        </button>`,
      )}
      ${groups.map(
        (g) => html`<div class="cgroup">
          <div class="card-head"><h3>${g.title}</h3>${g.metric && sensed ? reading(g.metric as Metric) : nothing}</div>
          <div class="devs">${repeat(g.devices, (d) => d.id, (d) => this.deviceControl(z, d, g.key))}</div>
        </div>`,
      )}
      ${groups.length || unknown.length
        ? nothing
        : html`<p class="small muted">No devices in ${z.name} yet.</p>
            <div class="row"><button class="btn" @click=${() => this.openMapDevices(z.id)}>Device identification</button></div>`}
    </section>`;
  }

  private zone() {
    const z = this.zoneById(this.zoneId);
    if (!z) return nothing;
    const left = stepsLeft(z), L = storedLayout(this.raw(z.id));
    return html`<div class="pagehead">
        <div>
          ${this.titleWithLink(z)}
          ${z.description ? html`<p class="muted">${z.description}</p>` : nothing}
          <p class="muted small">${L.w} x ${L.d} m, ${plural(L.units, "unit")}</p>
        </div>
        ${this.zoneMore(z)}
      </div>
      ${left.length
        ? html`<button class="notice fix" @click=${() => this.openGuide(z.id)}>
            <span>Not set up yet. Still to confirm: ${left.map((k) => STEP_TITLE[k]).join(", ")}.</span><span class="fixgo">Continue setup &rsaquo;</span>
          </button>`
        : nothing}
      ${failsafeNoticeView(failsafeNotice(failsafesOff(z, this.states)), () => this.openAutos(z.id, "failsafe"))}
      ${this.parentFailsafe(z)}
      ${this.periodBlock(z)}
      <div class="tiles">${(["temperature", "humidity", "vpd"] as Metric[]).map((k) => this.tile(z, k))}${this.noLight(z.id) ? nothing : this.lightCard(z)}</div>
      ${this.historyCard(z)}
      <div class="split">${this.zoneMap(z)}${this.controlsCard(z)}</div>`;
  }

  /* What's looked up now and then about a zone, behind one button so the heading stays a heading. */
  private zoneMore(z: Zone) {
    const open = this.menu === MORE;
    /* Focus moves to the button first, so a dialog opened from the menu hands it back there and not to a hidden item. */
    const item = (label: string, act: () => void) =>
      html`<button role="menuitem" @click=${() => { this.menu = null; (this.shadowRoot?.querySelector(`[data-zmenu="${MORE}"]`) as HTMLElement | null)?.focus(); act(); }}>${label}</button>`;
    return html`<div class="zmenu">
      <button class="btn burger" data-zmenu=${MORE} aria-haspopup="menu" aria-expanded=${open ? "true" : "false"} aria-controls="zmenu-${MORE}" aria-label="More" @click=${() => this.toggleMenu(MORE)}>
        ${icon("dots")}
      </button>
      <div class="menu drop" id="zmenu-${MORE}" role="menu" data-align="end" ?hidden=${!open}>
        ${item("View targets", () => this.viewTargets(z.id))}
        ${item("View activity", () => this.openActivity(z.id))}
        ${item("View automations", () => this.openAutos(z.id, "alert"))}
      </div>
    </div>`;
  }

  private parentFailsafe(z: Zone) {
    const p = parentOf(this.zones, z);
    return p ? parentFailsafeNoticeView(parentFailsafeNotice(p.name, failsafesOff(p, this.states))) : nothing;
  }

  private autosDialog() {
    const a = this.autos, z = a && this.zoneById(a.zoneId);
    if (!a || !z) return nothing;
    const p = parentOf(this.zones, z);
    return automationsDialog({
      zone: z,
      chip: a.chip,
      chips: chipViews(z, this.states, this.zones),
      from: p
        ? { name: p.name, links: parentLinks(this.zones, z, a.chip, this.states), starred: parentHasAutos(this.zones, z), hidden: !!a.hideFrom, row: (l) => roRow(l, this.states[l.entity], this.now) }
        : null,
      onFromToggle: () => (this.autos = this.autos && { ...this.autos, hideFrom: !this.autos.hideFrom }),
      /* The one-button dialog Link automations answers with: it never sends, and never takes you to the parent. */
      onNotHere: (l) => {
        const st = this.states[l.entity];
        if (p) this.modal = { kind: "guard", title: linkName(l, st), text: notHereText(p.name), keep: "", go: "OK", only: true, safe: true, action: () => {} };
      },
      groups: groupViews(z, a.chip, this.states),
      row: (l) => autoRow(l, this.states[l.entity], this.autoCtl[l.entity], this.now),
      repeat: repeatCard(this.room, this.states, a.repeat),
      icon,
      onChip: (c) => this.pickChip(c),
      onTap: (l) => void this.sendAuto(z, l, autoState(this.states[l.entity]) !== "on"),
      repeatChanged: this.repeatChangeList().length > 0,
      covered: !!this.modal,
      onReview: this.repeatReview,
      onClose: this.autosBack,
      onRepeat: (v) => (this.autos = this.autos && { ...this.autos, repeat: v }),
      onLinkOnSetup: () => {
        this.leaveTo("setup");
        void this.jumpToTarget("room-alerts");
      },
    });
  }

  private linkAutosPage(d: LinkDraft) {
    const z = this.zoneById(d.zoneId);
    if (!z) return nothing;
    return linkPage({
      zone: z,
      list: this.catalog ? linkList(d, this.zones, this.catalog.automations, this.states) : null,
      error: this.catalogError,
      q: d.q,
      others: d.others,
      taken: takenLines(d, this.zones, this.catalog?.automations ?? [], this.states),
      chips: (legend, name, options, current, pick) => this.chips(legend, name, options, current, pick),
      onRetry: this.askCatalog,
      onOthers: () => this.setLink((x) => (x.others = !x.others)),
      onQuery: (q) => this.setLink((x) => (x.q = q)),
      onTick: (r) => this.tickLink(r),
      onGroup: (entity, group) => this.setLink((x) => setLinkGroup(x, entity, group)),
      onName: (entity, typed) => this.setLink((x) => setLinkName(x, entity, typed)),
      resetIcon: icon("reset"),
    });
  }

  private roomAlertsCard() {
    const e = this.room?.alertRepeat ?? null;
    const picker = this.catalog
      ? this.helperChips("Alert repeat window helper", "repeat-helper", repeatHelperOptions(this.catalog), e ?? "", REPEAT_LIKELY, (x) => void this.linkRepeat(x), this.repeatBusy)
      : this.catalogError
        ? html`<div class="notice"><span>${this.catalogError}</span><button class="btn" @click=${this.askCatalog}>Try again</button></div>`
        : html`<p class="muted small">Reading Home Assistant's helpers.</p>`;
    return alertsCard({
      entity: e,
      text: e ? alertsCardText(e, this.states[e]) : "",
      picking: this.repeatPick,
      busy: this.repeatBusy,
      picker,
      onPick: () => {
        this.repeatPick = !this.repeatPick;
        if (this.repeatPick) void this.askCatalog();
      },
      onUnlink: () => void this.unlinkRepeat(),
    });
  }

  private entityRow(e: CatalogEntity) {
    const reading = e.state === null ? "" : e.unit ? `${e.state} ${e.unit}` : e.state;
    return html`<li class="entity">
      <span>${e.name}<br /><span class="eid">${e.entity_id}${e.device_class ? ` · ${e.device_class}` : ""}</span></span>
      <span class="state">${reading}</span>
    </li>`;
  }

  private deviceRow(d: CatalogDevice) {
    const chips = [d.family, LINK_LABEL[d.link], PATH_LABEL[d.path], d.hub ? `Through ${d.hub}` : ""].filter(Boolean);
    return html`<li class="device">
      <div class="name">${d.name}</div>
      <div class="facts">
        ${chips.map((c) => html`<span class="pill ${c === LINK_LABEL.unknown || c === PATH_LABEL.unknown ? "dashed" : "plain"}">${c}</span>`)}
      </div>
      <details>
        <summary>${plural(d.entities.length, "entity", "entities")}</summary>
        <ul>${d.entities.map((e) => this.entityRow(e))}</ul>
      </details>
    </li>`;
  }

  /* Every mapped device and sensor: what it is and how it reaches Home Assistant, as the mock's Devices has it. */
  private devicesScreen() {
    const c = this.config, zoneName = (id: string) => this.zones.find((z) => z.id === id)?.name ?? id;
    type Row = { name: string; zones: string[]; role: string; family: string; link: LinkKind; source: string; path: string; hub: string; state: string; down: boolean };
    const rows: Row[] = [];
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    /* Overview's order, as every other list of zones. */
    const order = c.zones.map((z) => z.id), inZoneOrder = (ids: string[]) => [...ids].sort((a, b) => (order.indexOf(a) + 1 || Infinity) - (order.indexOf(b) + 1 || Infinity));
    for (const d of c.devices) {
      if (!Array.isArray(d.zones) || !d.zones.length) continue;
      const st = typeof d.entity === "string" ? this.states[d.entity] : undefined, down = !st || st.state === "unavailable" || st.state === "unknown";
      const bri = st && typeof st.attributes.brightness === "number" ? `, ${Math.round((st.attributes.brightness / 255) * 100)}%` : "";
      const mode = st && typeof st.attributes.mode === "string" ? `, ${st.attributes.mode} mode` : "";
      rows.push({
        name: str(d.name) || str(d.entity), zones: inZoneOrder(d.zones as string[]), role: str(d.type), family: str(d.family), link: (str(d.link) || "unknown") as LinkKind, source: str(d.linkSource),
        path: str(d.path), hub: str(d.hub), state: down ? "Unavailable" : st.state === "on" ? `On${bri}${mode}` : st.state === "off" ? "Off" : st.state, down,
      });
    }
    const seen = new Set<string>();
    for (const z of c.zones)
      for (const s of sensorsOf(z)) {
        const raw = (Array.isArray(z.sensors) ? z.sensors : []).find((x) => typeof x === "object" && x !== null && (x as { id?: unknown }).id === s.id) as Record<string, unknown>;
        if (seen.has(s.id)) {
          rows.find((r) => r.name === s.name)?.zones.push(z.id as string);
          continue;
        }
        seen.add(s.id);
        const h = s.kind === "env" ? readSensor(s, this.states, this.now).health : healthOf(this.states[s.entities.moisture ?? s.entities.temperature ?? ""], this.now);
        rows.push({
          name: s.name, zones: [z.id as string], role: s.kind === "soil" ? "Soil probe" : "Environment sensor", family: str(raw?.family), link: (str(raw?.link) || "unknown") as LinkKind,
          source: str(raw?.linkSource), path: "", hub: "", state: h === "ok" ? "Online" : h === "stale" ? "Stale" : "No data", down: h !== "ok",
        });
      }
    const filters: [string, string][] = [["all", "All"], ["ethernet", "Ethernet"], ["wifi", "WiFi"], ["zigbee", "Zigbee"], ["cloud", "Cloud"], ["unknown", "Not known"]];
    const shown = rows.filter((r) => this.linkFilter === "all" || (this.linkFilter === "cloud" ? r.path === "cloud" : r.link === this.linkFilter));
    const src: Record<string, string> = { detected: "Detected", confirmed: "You confirmed" };
    return html`<div><h1>Devices</h1><p class="muted small">What each mapped device and sensor is, and how it reaches Home Assistant.</p></div>
      <section class="card">
        ${this.chips("Link", "link-filter", filters.map(([value, label]) => ({ value, label })), this.linkFilter, (v) => (this.linkFilter = v))}
        <div class="tbl-wrap">
          <table style="min-width:640px">
            <thead><tr><th>Device</th><th>Role</th><th>Integration</th><th>Link</th><th>Path</th><th>State</th></tr></thead>
            <tbody>
              ${shown.length
                ? shown.map(
                    (r) => html`<tr>
                      <td>${r.name}<span class="sub">${r.zones.map(zoneName).join(", ")}</span></td>
                      <td>${r.role || html`<span class="pill dead">Not known yet</span>`}</td>
                      <td>${r.family}</td>
                      <td><span class="pill ${r.link === "unknown" ? "dead" : "plain"}">${LINK_LABEL[r.link]}</span><span class="sub">${r.link === "unknown" ? "Setup will ask" : (src[r.source] ?? "")}</span></td>
                      <td>${PATH_LABEL[r.path as PathKind] ?? ""}${r.hub ? html`<span class="sub">via ${r.hub}</span>` : nothing}</td>
                      <td>${r.down ? html`<span class="pill dead">${r.state}</span>` : r.state}</td>
                    </tr>`,
                  )
                : html`<tr><td colspan="6" class="muted">${this.linkFilter === "all" ? "Nothing is in a zone yet. Device identification adds them." : "Nothing on this link."}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
      <section class="card">
        <details>
          <summary>Everything in Home Assistant</summary>
          ${this.catalogList()}
        </details>
      </section>`;
  }

  private catalogList() {
    if (this.catalogError) return html`<p>${this.catalogError}</p><div class="row"><button class="btn" @click=${this.askCatalog}>Try again</button></div>`;
    if (!this.catalog) return html`<p class="muted">Asking Home Assistant.</p>`;
    const byArea = new Map<string, CatalogDevice[]>();
    for (const d of this.catalog.devices) byArea.set(d.area ?? "No area", [...(byArea.get(d.area ?? "No area") ?? []), d]);
    const loose = this.catalog.entities;
    return html`<p class="small muted">
        ${plural(this.catalog.devices.length, "device")} in Home Assistant. How each is connected is read from Home Assistant, and anything it can't tell says not known.
      </p>
      ${[...byArea].map(([area, list]) => html`<h3>${area}</h3><ul>${list.map((d) => this.deviceRow(d))}</ul>`)}
      ${loose.length
        ? html`<h3>Belonging to no device</h3>
            <details>
              <summary>${loose.length === 1 ? "1 entity, such as a helper or template" : `${loose.length} entities, such as helpers and templates`}</summary>
              <ul>${loose.map((e) => this.entityRow(e))}</ul>
            </details>`
        : nothing}`;
  }

  private wizard(w: Wizard) {
    const issue = zoneNameIssue(w.name, this.zones, w.id), typed = !!w.name.trim(), pick = this.parentIssue(w);
    const changes = this.wizChanges(w).length;
    /* A name that can't be used is said under its box as well as in the bar: on a touch screen the bar is out of the
       way while the box is typed in, which is exactly when the name goes wrong. */
    return html`<div><h1>${w.id ? "Zone details" : "Add zone"}</h1></div>
      <section class="card">
        <label class="field" for="wiz-name"
          >Zone name<input
            id="wiz-name"
            type="text"
            maxlength=${MAX_ZONE_NAME}
            enterkeyhint="next"
            autocomplete="off"
            .value=${w.name}
            aria-invalid=${issue && typed ? "true" : "false"}
            aria-describedby="wiz-name-why"
            @input=${(e: Event) => (this.wiz = { ...w, name: (e.target as HTMLInputElement).value })}
            @keydown=${(e: KeyboardEvent) => e.key === "Enter" && (this.shadowRoot?.querySelector("#wiz-desc") as HTMLElement | null)?.focus()}
        /></label>
        <div class="lstatus" id="wiz-name-why" role="status">${issue && typed ? issue : nothing}</div>
        <label class="field" for="wiz-desc"
          >Description, optional<textarea
            id="wiz-desc"
            rows="3"
            maxlength=${MAX_DESCRIPTION}
            enterkeyhint="done"
            placeholder="For example Flowering tent by the window"
            .value=${w.desc}
            @input=${(e: Event) => (this.wiz = { ...w, desc: (e.target as HTMLTextAreaElement).value })}
          ></textarea></label>
        ${this.linkedBox(w)}
        ${w.id ? nothing : html`<p class="small muted">Size and units come later, after its devices are mapped.</p>`}
        ${this.wizBar({
          label: "Page buttons",
          back: "Cancel",
          onBack: this.cancelWizard,
          next: changes ? "Review and apply" : "Finish",
          onNext: this.finishWizard,
          blocked: !!issue || !!pick,
          changes,
          fix: issue
            ? html`<button class="fixlink" @click=${() => (this.shadowRoot?.querySelector("#wiz-name") as HTMLElement | null)?.focus()}>${issue} &rsaquo;</button>`
            : pick
              ? html`<button class="fixlink" @click=${() => (this.shadowRoot?.querySelector("#wiz-linked input[type=radio]") as HTMLElement | null)?.focus()}>${pick} &rsaquo;</button>`
              : nothing,
        })}
      </section>`;
  }

  /* Ticked, a linked zone needs its parent before it can go on. */
  private parentIssue(w: Wizard): string {
    return w.linked && !w.parent ? "Pick the zone it's linked to" : "";
  }

  /* One level only (#91): a zone with zones linked to it can't be given a parent, so it says which instead of offering
     a box that would be refused. */
  private linkedBox(w: Wizard) {
    const kids = w.id ? linkedZones(this.zones, w.id) : [];
    if (kids.length)
      return html`<p class="small" id="wiz-linked">Zone: ${kids[0].name} is linked to this zone, so it can't be linked to another.</p>`;
    return html`<div id="wiz-linked">
      <label class="inavg"
        ><input type="checkbox" id="wiz-linkme" .checked=${live(w.linked)} @change=${(e: Event) => {
          const on = (e.target as HTMLInputElement).checked;
          this.wiz = { ...w, linked: on, parent: on ? w.parent : "" };
        }} />This is a linked zone</label
      >
      ${w.linked ? this.parentChips(w) : nothing}
      <p class="small muted">A linked zone is part of the same space as its parent. What it shares with the parent is set in the parent.</p>
    </div>`;
  }

  /* One to one for now (the stakeholder, #189): a zone that already has a linked zone stays in the list, so the list reads
     the same each time, but can't be picked. Pressing it opens the dialog that says why, as a refused automation does in
     Link automations, so it stays reachable and pressable (aria-disabled, not disabled), and the line under the chips
     stays as its cue. */
  private parentChips(w: Wizard) {
    const zones = this.zones, taken = takenParents(zones, w.id), names = taken.map((o) => o.name);
    const why = !taken.length ? "" : taken.length === 1 ? `Zone: ${oneLinkOnly(names[0])}` : `Zone: ${andList(names)} each already have a linked zone. For now a zone can have only one.`;
    const refuse = (e: Event, o: Zone) => {
      e.preventDefault();
      this.modal = { kind: "guard", title: `Zone: ${o.name}`, text: `Zone: ${oneLinkOnly(o.name)}`, keep: "", go: "OK", only: true, safe: true, action: () => {} };
    };
    return html`<fieldset class="chips">
      <legend>Linked to</legend>
      <div class="chiprow">
        ${parentChoices(zones, w.id).map((o) => {
          const off = taken.includes(o);
          return html`<label class="chip ${off ? "taken" : ""}"
            ><input type="radio" name="wiz-parent" .value=${o.id} .checked=${live(w.parent === o.id)} aria-disabled=${off ? "true" : nothing} ?data-wtaken=${off}
              aria-describedby=${off ? "wiz-parent-why" : nothing} @click=${(e: Event) => off && refuse(e, o)}
              @change=${(e: Event) => {
                /* An arrow key can tick it without a click, so the change is undone and says why too. */
                if (off) ((e.target as HTMLInputElement).checked = false), refuse(e, o);
                else this.wiz = { ...w, parent: o.id };
              }} />Zone: ${o.name}</label
          >`;
        })}
      </div>
      ${why ? html`<p class="small muted" id="wiz-parent-why">${why}</p>` : nothing}
    </fieldset>`;
  }

  /* A step that can't be done yet says why rather than offering a button that does nothing. */
  private stepBlocked(z: Zone, k: SetupStep): string {
    if (k === "calibrate") return envSensors(this.raw(z.id)).length ? "" : "Needs sensors from Device identification";
    if (k !== "place") return "";
    const items = zoneItems(this.config, z.id);
    return items.sensors.length || items.devs.length || items.virt.length ? "" : "Needs sensors from Device identification";
  }

  private openStep(id: string, k: SetupStep): void {
    if (k === "details") this.openDetails(id, true);
    else if (k === "devices") this.openMapDevices(id, true);
    else if (k === "layout") this.openLayoutWizard(id, [1, 2], true);
    else if (k === "place") this.openLayoutWizard(id, [3], true);
    else if (k === "calibrate") this.openCalibration(id, true);
    else if (k === "targets") this.openSchedule(id, true);
  }

  private guideScreen(id: string) {
    const z = this.zoneById(id);
    if (!z) return nothing;
    const next = SETUP_STEPS.find((k) => BUILT.has(k) && z.setup[k] !== "done" && !this.stepBlocked(z, k));
    return html`<div>
        <h1>Set up ${z.name}</h1>
        <p class="muted small">
          ${z.name} is saved, with everything at 0 and marked not set up. Each step counts as done once you've been through it and confirmed it, even if you
          change nothing. Any step can wait: what's left shows on Setup and on its page.
        </p>
      </div>
      <section class="card">
        <div>
          ${SETUP_STEPS.map((k, i) => {
            const state = z.setup[k], built = BUILT.has(k), blocked = built && this.stepBlocked(z, k);
            const pill =
              state === "done"
                ? html`<span class="pill ok">Done</span>`
                : !built
                  ? html`<span class="pill dashed">In a later release</span>`
                  : blocked
                    ? html`<span class="pill dashed">${blocked}</span>`
                    : state === "later"
                      ? html`<span class="pill plain">Later</span>`
                      : nothing;
            return html`<div class="task" id="g-${k}" aria-current=${k === next ? "step" : nothing}>
              <div><strong>${i + 1}. ${STEP_TITLE[k]}</strong><p class="small muted">${STEP_TEXT[k]}</p></div>
              <div class="row">
                ${pill}
                ${built
                  ? html`<button class="btn ${k === next ? "primary" : ""}" ?disabled=${!!blocked} @click=${() => this.openStep(z.id, k)}>${STEP_TITLE[k]}</button>`
                  : nothing}
                ${built && state === "todo" ? html`<button class="btn" @click=${() => this.mark(z.id, k, "later")}>Later</button>` : nothing}
              </div>
            </div>`;
          })}
        </div>
        ${this.wizBar({
          label: "Page buttons",
          back: stepsLeft(z).length ? "Finish for now" : "Done",
          onBack: () => this.leaveTo("zone", z.id),
          ...(next ? { next: "Continue", onNext: () => this.openStep(z.id, next) } : {}),
        })}
      </section>`;
  }

  private chips(legend: string, name: string, options: { value: string; label: string; wait?: boolean }[], current: string, pick: (v: string) => void) {
    return html`<fieldset class="chips">
      <legend>${legend}</legend>
      <div class="chiprow">
        ${options.map(
          (o) => html`<label class="chip ${o.wait ? "wait" : ""}"
            ><input type="radio" name=${name} .value=${o.value} .checked=${live(current === o.value)} @change=${() => pick(o.value)} />${o.label}</label
          >`,
        )}
      </div>
    </fieldset>`;
  }

  /* A reading offers what HA's device classes suggest, Not used, and then, on request, every other sensor on the device,
     so any of them can be put to any reading. A pick from that list stays in view once it closes. */
  private slotChoice(m: MapDraft, s: SensorCandidate, k: Slot) {
    const cur = m.sensors[s.id][k], key = `${s.id}:${k}`, open = this.moreOpen.has(key);
    const shown = [...s.slots[k]];
    const picked = s.all.find((o) => o.entity === cur);
    if (picked && !shown.some((o) => o.entity === cur)) shown.push(picked);
    const more = s.all.filter((o) => !shown.some((x) => x.entity === o.entity));
    const options = [...shown.map((o) => ({ value: o.entity, label: optionLabel(o) })), { value: "none", label: "Not used" }];
    if (open) options.push(...more.map((o) => ({ value: o.entity, label: optionLabel(o) })));
    return html`${this.chips(`${SLOT_NAME[k]}${cur === "" ? ", pick one" : ""}`, `${s.id}-${k}`, options, cur, (v) => {
        this.setMap((d) => (d.sensors[s.id][k] = v));
        this.toggleMore(key, false);
      })}
      ${more.length
        ? html`<button class="fixlink small" aria-expanded=${open ? "true" : "false"} @click=${() => this.toggleMore(key, !open)}>
            ${open ? "Fewer" : `From this device: ${plural(more.length, "more sensor")}`} &rsaquo;
          </button>`
        : nothing}`;
  }

  private toggleMore(key: string, open: boolean): void {
    const next = new Set(this.moreOpen);
    if (open) next.add(key);
    else next.delete(key);
    this.moreOpen = next;
  }

  private nearZone(z: Zone, area: string | null): boolean {
    return !!area && area.toLowerCase() === z.name.toLowerCase();
  }

  private setClass(s: SensorCandidate, cls: SensorClass): void {
    this.setMap((m) => {
      m.cls[s.id] = cls;
      m.sensors[s.id] = seedSlots(s, cls, m.sensors[s.id]);
    });
  }

  /* A sensor's or device's name in this panel. It starts as Home Assistant's and follows it; typed over, it's kept
     here and HA's name is left alone. The arrow puts HA's name back. */
  private nameField(id: string, key: string, haName: string, m: MapDraft) {
    const own = key in m.names;
    return html`<div class="field">
      <label for=${id}>Name</label>
      <span class="resettable"
        ><input
          id=${id}
          type="text"
          maxlength="100"
          autocomplete="off"
          enterkeyhint="done"
          aria-invalid=${own && !m.names[key].trim() ? "true" : "false"}
          .value=${live(shownName(m, key, haName))}
          @input=${(e: Event) => this.setMap((d) => nameIt(d, key, (e.target as HTMLInputElement).value, haName))}
          @keydown=${(e: KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />${own
          ? html`<button class="reset" aria-label="Put back Home Assistant's name, ${haName}" title="Put back ${haName}" @click=${() => this.setMap((d) => delete d.names[key])}>${icon("reset")}</button>`
          : nothing}</span
      >
      ${own ? html`<span class="small muted">Home Assistant calls it ${haName}. Its name there isn't changed.</span>` : nothing}
    </div>`;
  }

  private sensorRow(m: MapDraft, z: Zone, s: SensorCandidate) {
    const on = s.id in m.sensors, cls = m.cls[s.id] ?? s.detected, waiting = on && classSlots(m, s.id).some((k) => m.sensors[s.id][k] === "");
    const elsewhere = this.zones.filter((o) => o.id !== z.id && o.sensors.some((x) => x.id === s.id)).map((o) => o.name);
    const pill = waiting
      ? html`<span class="pill high">Pick one</span>`
      : this.nearZone(z, s.area)
        ? html`<span class="pill plain">Suggested</span>`
        : elsewhere.length
          ? html`<span class="pill plain">In ${elsewhere[0]}</span>`
          : nothing;
    const has = CLASS_SLOTS[s.detected].filter((k) => s.slots[k].length).map((k) => SLOT_NAME[k]).join(", ");
    return html`<div class="pickwrap" id=${sensorTarget(s.id)}>
      <button class="pickrow" aria-pressed=${on ? "true" : "false"} @click=${() => this.toggleSensor(s)}>
        <span class="tick">${on ? "✓" : ""}</span>
        <span class="pick-text"><strong>${on ? shownName(m, s.id, s.name).trim() || s.name : s.name}</strong><span class="dev-sub">${s.family}, ${LINK_LABEL[s.link]}. ${CLASSES[s.detected]}: ${has}</span></span>${pill}
      </button>
      ${on
        ? html`<div class="ents">
            ${this.nameField(`name-${sensorTarget(s.id)}`, s.id, s.name, m)}
            ${this.chips(
              "Class",
              `class-${s.id}`,
              (Object.keys(CLASSES) as SensorClass[]).map((k) => ({ value: k, label: k === s.detected ? `${CLASSES[k]}, detected` : CLASSES[k] })),
              cls,
              (v) => this.setClass(s, v as SensorClass),
            )}
            ${repeat(CLASS_SLOTS[cls], (k) => k, (k) => this.slotChoice(m, s, k))}
            <label class="inavg"
              ><input type="checkbox" .checked=${m.avg[s.id] === false} @change=${(e: Event) => this.setMap((d) => (d.avg[s.id] = !(e.target as HTMLInputElement).checked))} />
              Exclude from average</label
            >
          </div>`
        : nothing}
    </div>`;
  }

  private controlRow(m: MapDraft, z: Zone, c: ControlCandidate) {
    const on = c.entity in m.controls, role = m.controls[c.entity] ?? "";
    const others = this.devices.filter((d) => this.storedEntity(d.id) === c.entity).flatMap((d) => d.zones).filter((id) => id !== z.id);
    const otherNames = this.zones.filter((o) => others.includes(o.id)).map((o) => o.name);
    const pill = on && !role ? html`<span class="pill high">What is it?</span>` : this.nearZone(z, c.area) ? html`<span class="pill plain">Suggested</span>` : nothing;
    return html`<div class="pickwrap" id=${controlTarget(c.entity)}>
      <button class="pickrow" aria-pressed=${on ? "true" : "false"} @click=${() => this.toggleControl(c)}>
        <span class="tick">${on ? "✓" : ""}</span>
        <span class="pick-text"><strong>${on ? shownName(m, c.entity, c.name).trim() || c.name : c.name}</strong><span class="dev-sub">${c.family}, ${LINK_LABEL[c.link]}. ${c.entity}</span></span>${pill}
      </button>
      ${on
        ? html`<div class="ents">
            ${this.nameField(`name-${controlTarget(c.entity)}`, c.entity, c.name, m)}
            ${this.chips(
              role ? "This is a" : "This is a, pick one",
              `role-${c.entity}`,
              ROLES.map((r) => ({ value: r, label: r })),
              role,
              (v) => this.setMap((d) => (d.controls[c.entity] = v as Role)),
            )}
            ${otherNames.length ? html`<p class="dev-sub">Shared. Also in ${otherNames.join(", ")}.</p>` : nothing}
            ${this.helperChips(
              "Home Assistant entity",
              `swap-${controlTarget(c.entity)}`,
              /* Anything not already a device here or in another zone, and the one it's on now. */
              this.controlsFound.filter((o) => o.entity === c.entity || (!(o.entity in m.controls) && !this.devices.some((d) => this.storedEntity(d.id) === o.entity))).map((o) => ({ entity: o.entity, name: o.name, state: null })),
              c.entity,
              [],
              (e) => e && this.setMap((d) => swapControl(d, c.entity, e)),
              false,
              { find: "Search to move it to another entity", said: "On", plain: true },
            )}
            ${takesExtraMode(c.entity)
              ? html`<label class="field" for="extra-${controlTarget(c.entity)}"
                  >Extra mode, optional<input
                    id="extra-${controlTarget(c.entity)}"
                    type="text"
                    maxlength=${MAX_MODE_NAME}
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck="false"
                    enterkeyhint="done"
                    placeholder="For example normal"
                    .value=${live(m.extra[c.entity] ?? "")}
                    @input=${(e: Event) => this.setMap((d) => { const typed = (e.target as HTMLInputElement).value; if (typed.trim()) d.extra[c.entity] = typed; else delete d.extra[c.entity]; })}
                  /><span class="small muted"
                    >A mode the device has that Home Assistant doesn't list, named as the device reports it. Controls offers it, and reaches it by moving the target humidity one step and back.</span
                  ></label
                >`
              : nothing}
            ${this.modesOffered(m, c.entity)}
            <p class="dev-sub">Moved to another entity, it keeps its name, its type and its place on the map${otherNames.length ? `, in ${andList(otherNames)} too` : ""}.</p>
          </div>`
        : nothing}
    </div>`;
  }

  /* Which of a humidifier's or dehumidifier's modes its Controls row offers: every one it has, ticked until it's left
     out. Only the row gets shorter. The device keeps the mode, and one it's in is shown whatever is chosen here. */
  private modesOffered(m: MapDraft, entity: string) {
    if (!takesExtraMode(entity)) return nothing;
    const extra = m.extra[entity]?.trim() ?? "", hidden = m.hide[entity] ?? [];
    const all = inNameOrder([...new Set([...deviceView(entity, this.states[entity]).modes, ...(extra ? [extra] : []), ...hidden])]);
    if (!all.length) return nothing;
    return html`<fieldset class="chips" id="modes-${controlTarget(entity)}">
      <legend>Modes offered in Controls</legend>
      <div class="chiprow">
        ${all.map(
          (mode) => html`<label class="chip"
            ><input type="checkbox" .checked=${live(!hidden.includes(mode))} @change=${() => this.setMap((d) => toggleMode(d, entity, mode))} />${cap(mode)}</label
          >`,
        )}
      </div>
      <span class="small muted">Untick a mode you don't use to keep the row short. The device still has it, and the mode it's in always shows.</span>
    </fieldset>`;
  }

  /* A virtual device, something worth seeing on the map that Home Assistant doesn't have: its name, its type and
     whether it stays. It's only drawn, so there's nothing else to say about it. */
  private virtualRow(m: MapDraft, v: MapDraft["virt"][number]) {
    const id = virtualTarget(v.id), name = v.name.trim();
    const taken = !!name && m.virt.some((x) => x.id !== v.id && x.name.trim().toLowerCase() === name.toLowerCase());
    return html`<div class="pickwrap virt" id=${id}>
      <div class="pickrow">
        <span class="pick-text"><strong>${name || "New virtual device"}</strong><span class="dev-sub">Virtual, ${v.type}. Only drawn on the map.</span></span>
        ${!name ? html`<span class="pill high">Name it</span>` : taken ? html`<span class="pill high">Name taken</span>` : nothing}
      </div>
      <div class="ents">
        <label class="field" for="${id}-name"
          >Name<input
            id="${id}-name"
            type="text"
            maxlength="40"
            autocomplete="off"
            enterkeyhint="done"
            placeholder="For example Drain tank"
            aria-invalid=${!name || taken ? "true" : "false"}
            .value=${live(v.name)}
            @input=${(e: Event) => this.setMap((d) => { const x = d.virt.find((y) => y.id === v.id); if (x) x.name = (e.target as HTMLInputElement).value; })}
            @keydown=${(e: KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        /></label>
        ${this.chips(`Type of ${name || "this virtual device"}`, `vtype-${v.id}`, VIRTUAL_TYPES.map((t) => ({ value: t, label: t })), v.type, (t) => this.setMap((d) => { const x = d.virt.find((y) => y.id === v.id); if (x) x.type = t as VirtualType; }))}
        <div class="row"><button class="btn danger" @click=${() => this.setMap((d) => removeVirtual(d, v.id))}>Remove ${name || "this virtual device"}</button></div>
      </div>
    </div>`;
  }

  private async addVirtualDevice(): Promise<void> {
    let id: string | null = null;
    this.setMap((d) => (id = addVirtual(d)));
    if (!id) return;
    await this.updateComplete;
    const box = this.shadowRoot?.querySelector(`#${virtualTarget(id)}-name`) as HTMLElement | null;
    box?.scrollIntoView({ block: "center" });
    box?.focus({ preventScroll: true });
  }

  private mapList<T>(items: T[], near: (x: T) => boolean, row: (x: T) => unknown, empty: string) {
    if (!items.length) return html`<p class="small muted">${empty}</p>`;
    const close = items.filter(near), rest = items.filter((x) => !near(x));
    return html`${close.map(row)}${rest.length ? html`<p class="small muted">${close.length ? "Everything else in Home Assistant" : "Everything in Home Assistant"}</p>${rest.map(row)}` : nothing}`;
  }

  private mapWizard(m: MapDraft) {
    const z = this.zoneById(m.zoneId);
    if (!z) return nothing;
    const steps = this.stepsHead(["Sensors", "Devices", "Check"], m.step - 1, (i) => this.mapGo((i + 1) as 1 | 2 | 3));
    const head = html`<div><h1>Device identification: ${z.name}</h1></div>`;
    if (!this.catalog)
      return html`${head}<section class="card">
          ${steps}${this.catalogError
            ? html`<p>${this.catalogError}</p>
                <div class="row"><button class="btn" @click=${this.askCatalog}>Try again</button></div>`
            : html`<p class="muted">Asking Home Assistant what it has.</p>`}
          ${this.wizBar({ back: "Cancel", onBack: this.mapBack })}
        </section>`;
    const sensors = this.sensorsFound, controls = this.controlsFound, issues = mapIssues(m, sensors, controls);
    const here = issues.filter((i) => i.step === m.step), blocked = m.step === 3 ? issues.length > 0 : here.length > 0;
    const q = m.q.trim().toLowerCase(), hit = (t: string) => !q || t.toLowerCase().includes(q);
    const search = html`<label class="field" for="map-q"
      >Search Home Assistant<input
        id="map-q"
        type="search"
        placeholder="Name, entity or integration"
        .value=${m.q}
        @input=${(e: Event) => this.setMap((d) => (d.q = (e.target as HTMLInputElement).value))}
    /></label>`;
    let body: unknown = nothing;
    if (m.step === 1) {
      const shown = sensors.filter((s) => hit(`${s.name} ${s.family} ${SLOTS.flatMap((k) => s.slots[k].map((o) => o.entity)).join(" ")}`));
      const gone = Object.keys(m.sensors).filter((id) => !sensors.some((s) => s.id === id));
      const combine = (Object.keys(CLASSES) as SensorClass[]).map((cls) => [cls, countedSensors(m, cls)] as const).filter(([, n]) => n >= 2);
      body = html`<p class="muted">
          Pick the sensors in ${z.name}. Each one is a physical device. Its readings are suggested by what Home Assistant says each entity measures, and any
          sensor on the device can be put to any reading.
        </p>
        ${search}
        <div class="picklist">
          ${gone.map(
            (id) => html`<div class="pickwrap" id=${sensorTarget(id)}>
              <button class="pickrow" aria-pressed="true" @click=${() => this.setMap((d) => delete d.sensors[id])}>
                <span class="tick">✓</span><span class="pick-text"><strong>${id}</strong><span class="dev-sub">Mapped, but Home Assistant no longer has it.</span></span
                ><span class="pill dashed">Not in Home Assistant</span>
              </button>
            </div>`,
          )}
          ${this.mapList(shown, (s) => this.nearZone(z, s.area) || s.id in m.sensors, (s) => this.sensorRow(m, z, s), q ? "Nothing matches that search." : "Home Assistant has no sensors to map.")}
        </div>
        ${combine.map(
          ([cls, n]) => html`<div class="combine">
            ${this.chips(
              `How should these ${n} ${CLASSES[cls].toLowerCase()} sensors combine into the zone's reading?`,
              `combine-${cls}`,
              Object.entries(METHODS).map(([value, label]) => ({ value, label })),
              m.combine[cls],
              (v) => this.setMap((d) => (d.combine[cls] = v as Method)),
            )}
          </div>`,
        )}`;
    }
    if (m.step === 2) {
      const shown = controls.filter((c) => hit(`${c.name} ${c.family} ${c.entity}`));
      const gone = Object.keys(m.controls).filter((e) => !controls.some((c) => c.entity === e));
      /* Adding one is at the top, where it's found without scrolling past everything Home Assistant has. The new one
         is drawn with the other virtual devices, under the list, and the page goes to it. */
      body = html`<div class="row">
          <button class="btn primary add" ?disabled=${m.virt.length >= MAX_VIRTUAL} @click=${() => void this.addVirtualDevice()}>${icon("plus")}Add a virtual device</button>
          ${m.virt.length >= MAX_VIRTUAL ? html`<span class="small muted">A zone can have up to ${MAX_VIRTUAL} virtual devices.</span>` : nothing}
        </div>
        <p class="muted">Pick what runs in ${z.name}: climate hardware and lights. Shared hardware can be in several zones.</p>
        ${search}
        <div class="picklist">
          ${gone.map(
            (e) => html`<div class="pickwrap" id=${controlTarget(e)}>
              <button class="pickrow" aria-pressed="true" @click=${() => this.setMap((d) => delete d.controls[e])}>
                <span class="tick">✓</span><span class="pick-text"><strong>${e}</strong><span class="dev-sub">Mapped, but Home Assistant no longer has it.</span></span
                ><span class="pill dashed">Not in Home Assistant</span>
              </button>
            </div>`,
          )}
          ${this.mapList(shown, (c) => this.nearZone(z, c.area) || c.entity in m.controls, (c) => this.controlRow(m, z, c), q ? "Nothing matches that search." : "Home Assistant has no switches, lights, fans or humidifiers.")}
        </div>
        <div class="virt-head">
          <h2>Virtual devices</h2>
          <p class="small muted">Something worth seeing on ${z.name}'s map that Home Assistant doesn't have, like a drain tank. It's only drawn: nothing reads or controls it.</p>
        </div>
        ${m.virt.length
          ? html`<div class="picklist">${repeat(m.virt, (v) => v.id, (v) => this.virtualRow(m, v))}</div>`
          : html`<p class="small muted">None yet. Add one with the button at the top of this step.</p>`}`;
    }
    if (m.step === 3) {
      const ss = Object.keys(m.sensors).map((id) => `${shownName(m, id, sensors.find((s) => s.id === id)?.name ?? id).trim() || id} (${CLASSES[m.cls[id] ?? "env"].toLowerCase()})`);
      const cs = Object.entries(m.controls).map(([e, role]) => `${shownName(m, e, controls.find((c) => c.entity === e)?.name ?? e).trim() || e} (${role || "not set"})`);
      const vs = m.virt.map((v) => `${v.name.trim() || "not named"} (${v.type.toLowerCase()})`);
      body = html`<div class="review">
          <div><strong>${plural(ss.length, "sensor")}</strong><p class="small muted">${ss.join(", ") || "None"}</p></div>
          <div><strong>${plural(cs.length, "device")}</strong><p class="small muted">${cs.join(", ") || "None"}</p></div>
          ${vs.length ? html`<div><strong>${plural(vs.length, "virtual device")}</strong><p class="small muted">${vs.join(", ")}</p></div>` : nothing}
        </div>
        ${issues.map((i) => html`<button class="notice fix" @click=${() => this.jumpTo(i)}><span>${i.text}</span><span class="fixgo">Fix &rsaquo;</span></button>`)}
        <p class="small muted">Applying only changes Environment Control. Home Assistant asks you before any device becomes controllable.</p>`;
    }
    const last = m.step === 3, changes = this.mapChangeList(m).length;
    return html`${head}<section class="card">
        ${steps}${body}
        ${this.wizBar({
          where: `Step ${m.step} of 3`,
          back: m.step === 1 ? "Cancel" : "Back",
          onBack: this.mapBack,
          next: last ? (changes ? "Review and apply" : "Finish") : "Next",
          onNext: this.mapNext,
          blocked,
          changes,
          fix: here.length ? html`<button class="fixlink" @click=${() => this.jumpTo(here[0])}>${here[0].text} &rsaquo;</button>` : nothing,
        })}
      </section>`;
  }

  private questions() {
    const asks = unknownLinks(this.config);
    if (!asks.length) return nothing;
    return html`<section class="card">
      <h2>Questions for you</h2>
      <div>
        ${asks.map(
          (a) => html`<div class="task">
            <div>
              <strong>${a.name}</strong>
              <p class="small muted">Home Assistant doesn't say whether this ${a.kind === "sensor" ? "board" : "device"} is wired or on WiFi. How is it connected?</p>
            </div>
            <div class="row">
              <button class="btn" @click=${() => this.answerLink(a.id, "ethernet")}>Ethernet</button><button class="btn" @click=${() => this.answerLink(a.id, "wifi")}>WiFi</button>
            </div>
          </div>`,
        )}
      </div>
    </section>`;
  }

  private number(id: string, label: string, value: number, attrs: { min: number; max: number; step: number }, set: (v: number) => void) {
    return html`<label class="field" for=${id}
      >${label}<input
        id=${id}
        type="number"
        inputmode="decimal"
        min=${attrs.min}
        max=${attrs.max}
        step=${attrs.step}
        .value=${Number.isFinite(value) ? String(value) : ""}
        @input=${(e: Event) => set(Number.parseFloat((e.target as HTMLInputElement).value))}
    /></label>`;
  }

  private layWizard(d: LayoutDraft) {
    const z = this.zoneById(d.zoneId);
    if (!z) return nothing;
    const flow = flowOf(d), at = flow.indexOf(d.step), last = at === flow.length - 1;
    const NAMES = { 1: "Size", 2: "Units and labels", 3: "Sensors and devices" } as const;
    const steps = flow.length > 1 ? this.stepsHead(flow.map((n) => NAMES[n]), at, (i) => this.layGo(flow[i])) : nothing;
    const issues = layoutIssues(d), lost = stranded(d), changes = layoutChanges(d, this.config).length;
    let body: unknown = nothing;
    if (d.step === 1)
      body = html`<p class="muted">Measure the inside of the zone.</p>
        <div class="fields">
          ${this.number("lay-w", "Width in metres", d.w, { min: 0.1, max: 100, step: 0.1 }, (v) => this.setLay((x) => typed(x, "w", v)))}
          ${this.number("lay-d", "Depth in metres", d.d, { min: 0.1, max: 100, step: 0.1 }, (v) => this.setLay((x) => typed(x, "d", v)))}
        </div>`;
    if (d.step === 2) {
      const L = layoutOf(d);
      const lostSensors = lost.filter((s) => s.pos && s.kind !== "virtual"), lostVirt = lost.filter((s) => s.pos && s.kind === "virtual");
      const movedOff = d.devs.filter((x) => x.pos && !fits(x, L));
      const notice = (list: Item[], what: string, then: string) =>
        list.length
          ? html`<div class="notice"><strong>${plural(list.length, what)} no longer ${list.length > 1 ? "fit" : "fits"}</strong><span>${list.map((x) => x.name).join(", ")}. ${then}</span></div>`
          : nothing;
      const stepper = (key: "rows" | "cols", label: string) => html`<span class="small muted">${label}</span>
        <span class="stepper"
          ><button aria-label="Fewer ${label.toLowerCase()}" @click=${() => this.setLay((x) => (x[key] = Math.max(1, x[key] - 1)))}>-</button><span>${d[key]}</span
          ><button aria-label="More ${label.toLowerCase()}" @click=${() => this.setLay((x) => (x[key] = Math.min(MAX_GRID, x[key] + 1)))}>+</button></span
        >`;
      body = html`<div class="fields">${this.number("lay-u", "Units", d.units, { min: 1, max: 200, step: 1 }, (v) => this.setLay((x) => typed(x, "units", v)))}</div>
        <div class="row">
          ${stepper("cols", "Columns")}${stepper("rows", "Rows")}
          <button class="btn" ?disabled=${!(d.units >= 1)} @click=${() => this.setLay((x) => ([x.rows, x.cols] = suggestGrid(Math.round(x.units), x.w, x.d)))}>Suggest a grid</button>
        </div>
        ${Number.isFinite(d.w) && d.rows && d.cols ? html`<p class="small muted">Each circle is one unit. Units sit about ${(d.w / d.cols).toFixed(2)} x ${(d.d / d.rows).toFixed(2)} m apart.</p>` : nothing}
        ${d.units >= 1 && d.units <= 200 ? mapView(L, { items: [], label: `${plural(d.units, "unit")} in ${plural(d.rows, "row")}` }) : nothing}
        ${d.units >= 1 && d.units <= 200 && d.rows * d.cols >= d.units
          ? html`<div class="ulabels">
              <h2>Unit labels</h2>
              <p class="small muted">Optional. Type a short name for a unit, such as the plant in it, into the box with its number. The map shows it in place of the number.</p>
              <div class="ugrid-wrap">
                <div class="ugrid" style="grid-template-columns:repeat(${d.cols}, minmax(72px, 1fr))">
                  ${Array.from({ length: d.rows * d.cols }, (_, i) => i + 1).map((n) =>
                    n > d.units
                      ? html`<span></span>`
                      : html`<input
                          type="text"
                          aria-label="Label for unit ${n}"
                          placeholder=${n}
                          maxlength=${MAX_UNIT_LABEL}
                          autocomplete="off"
                          enterkeyhint="next"
                          .value=${live(d.labels?.[n] ?? "")}
                          @input=${(e: Event) => this.setLay((x) => labelUnit(x, n, (e.target as HTMLInputElement).value))}
                          @keydown=${(e: KeyboardEvent) => {
                            /* The keyboard's Next goes to the next unit, and leaves the last one, which puts the keyboard away. */
                            if (e.key !== "Enter") return;
                            const box = e.target as HTMLInputElement, after = box.nextElementSibling;
                            if (after instanceof HTMLInputElement) after.focus();
                            else box.blur();
                          }}
                        />`,
                  )}
                </div>
              </div>
            </div>`
          : nothing}
        ${issues.map((i) => html`<div class="notice"><span>${i}</span></div>`)}
        ${notice(lostSensors, "sensor", `You'll place ${lostSensors.length > 1 ? "them" : "it"} again in the next step.`)}
        ${notice(lostVirt, "virtual device", `You'll place ${lostVirt.length > 1 ? "them" : "it"} again in the next step.`)}
        ${notice(movedOff, "device", `${movedOff.length > 1 ? "They come" : "It comes"} off the map unless you place ${movedOff.length > 1 ? "them" : "it"} again in the next step.`)}`;
    }
    if (d.step === 3) body = this.placement(d, z);
    const heightless = d.step === 3 ? noHeight(d) : [];
    const blocked = (d.step === 1 && issues.some((i) => i.startsWith("Width"))) || (d.step === 2 && issues.length > 0) || (d.step === 3 && (lost.length > 0 || heightless.length > 0));
    const title = { 1: "Zone layout", 3: "Device placement" }[d.flow[0] === 3 ? 3 : 1];
    return html`<div><h1>${title}: ${z.name}</h1></div>
      <section class="card">
        ${steps}${body}
        ${this.wizBar({
          where: flow.length > 1 ? `Step ${at + 1} of ${flow.length}` : "",
          back: at === 0 ? "Cancel" : "Back",
          onBack: this.layBack,
          next: last ? (changes ? "Review and apply" : "Finish") : "Next",
          onNext: this.layNext,
          blocked,
          changes,
          fix:
            d.step === 3 && lost.length
              ? html`<button class="fixlink" @click=${() => this.pickItem(lost[0].id)}>Place ${lost[0].name} to save &rsaquo;</button>`
              : heightless.length
                ? html`<button class="fixlink" @click=${() => this.pickItem(heightless[0].id)}>Set ${heightless[0].name}'s height to save &rsaquo;</button>`
                : nothing,
        })}
      </section>`;
  }

  private placement(d: LayoutDraft, z: Zone) {
    const L = layoutOf(d);
    const sel = itemOf(d, d.pick) ?? null;
    const where = (s: Item, missing: unknown) =>
      !fits(s, L) ? missing : s.kind === "env" && !s.level ? html`<span class="pill high">Needs a height</span>` : html`<span class="small muted">${posText(s.pos as Spot, L)}</span>`;
    const opt = (s: Item, missing: unknown) => html`<button class="sensor-opt" aria-pressed=${d.pick === s.id ? "true" : "false"} @click=${() => this.tapItem(s.id)}>
      <span class="opt-name">${mk(look(s))}${s.name}${s.kind === "virtual" ? html` <span class="small muted">${s.type ?? "Other"}</span>` : nothing}</span>${where(s, missing)}
    </button>`;
    const needs = html`<span class="pill high">Needs placing</span>`;
    const prompt = !sel
      ? "Pick a sensor or device."
      : sel.kind === "soil"
        ? `Tap the unit ${sel.name} is in.`
        : onMapOnly(sel.kind)
          ? `Tap a unit or any +, inside the wall or outside it, for ${sel.name}.`
          : `Tap a unit or any + inside the wall for ${sel.name}.`;
    const left = devsOff(d);
    return html`${d.sensors.length
        ? html`<div class="small muted">Sensors</div>
            <div class="sensor-list">${d.sensors.map((s) => opt(s, needs))}</div>`
        : html`<div class="notice"><strong>No sensors yet</strong><span>Device identification picks ${z.name}'s sensors from Home Assistant. Devices can be placed now.</span></div>`}
      ${d.devs.length
        ? html`<div class="small muted">Devices, optional</div>
            <div class="sensor-list">${d.devs.map((x) => opt(x, html`<span class="pill plain">Not placed</span>`))}</div>`
        : nothing}
      ${d.virt.length
        ? html`<div class="small muted">Virtual devices, not in Home Assistant</div>
            <div class="sensor-list">${d.virt.map((v) => opt(v, needs))}</div>`
        : nothing}
      <div class="row">
        <button class="btn standout" @click=${() => this.editDevicesFromPlacement()}>Add or edit devices</button>
        <span class="small muted">Sensors, devices and virtual devices are added, named and removed in Device identification.</span>
      </div>
      <div class="now"><strong>${prompt}</strong></div>
      ${mapView(L, {
        items: this.layItems(d),
        picked: d.pick,
        placing: sel,
        onSpot: (p) => this.placeAt(p),
        onPick: (id) => this.tapItem(id),
        outer: true,
        label: sel ? `Places for ${sel.name}` : "Places for a sensor or device",
      })}
      ${sel?.kind === "env"
        ? html`<div class="now">
            ${this.chips(
              `Height of ${sel.name}`,
              `level-${sel.id}`,
              (Object.keys(LEVELS) as Level[]).map((k) => ({ value: k, label: LEVELS[k] })),
              sel.level ?? "",
              (v) => this.setLay((x) => {
                const s = itemOf(x, sel.id);
                if (s) s.level = v as Level;
              }),
            )}
          </div>`
        : nothing}
      ${sel?.kind === "device" && fits(sel, L)
        ? html`<div class="now"><strong>On the map</strong><button class="btn" @click=${() => this.setLay((x) => { const s = itemOf(x, sel.id); if (s) s.pos = null; })}>Take ${sel.name} off the map</button></div>`
        : nothing}
      ${keyView}
      ${left.length
        ? html`<div class="notice"><strong>${plural(left.length, "device")} ${left.length > 1 ? "aren't" : "isn't"} on the map</strong><span>${left.map((x) => x.name).join(", ")}. They don't need to be: placing a device is optional, and only placed devices show on ${z.name}'s map.</span></div>`
        : nothing}`;
  }

  private calibration(d: LeafDraft) {
    const z = this.zoneById(d.zoneId);
    if (!z) return nothing;
    const { raw, sensors, homesBy } = this.leafCtx(d.zoneId);
    const head = html`<div><h1>Sensor Calibration: ${z.name}</h1></div>`;
    if (!sensors.length)
      return html`${head}<section class="card">
          <p class="muted">${z.name} has no environment sensors yet, and only those have a leaf temperature offset.</p>
          <div class="row"><button class="btn" @click=${() => this.openMapDevices(z.id)}>Device identification</button></div>
        </section>`;
    if (!d.seeded)
      return html`${head}<section class="card">
          ${this.catalogError
            ? html`<div class="notice"><span>${this.catalogError}</span><button class="btn" @click=${this.askCatalog}>Try again</button></div>`
            : html`<p class="muted">Looking up ${z.name}'s boards in Home Assistant.</p>`}
        </section>`;
    const issues = leafIssues(d, sensors, homesBy), changes = this.leafChangeList(d).length;
    const open = z.setup.calibrate === "todo" || z.setup.calibrate === "later";
    const onBoard = sensors.some((s) => (homesBy[s.id] ?? []).length);
    const vpd = zoneVpdAt(d, sensors, this.methodOf(z.id), this.states, this.now), saved = this.zoneNow(z.id, "vpd").value;
    const level = (id: string) => {
      const x = (Array.isArray(raw?.sensors) ? raw.sensors : []).find((v) => typeof v === "object" && v !== null && (v as { id?: unknown }).id === id) as { level?: unknown } | undefined;
      return typeof x?.level === "string" && x.level in LEVELS ? LEVELS[x.level as Level] : "Height not set";
    };
    const counted = countedOf(sensors), basis = basisOf(sensors, d.basis);
    const chartAt = chartLeaf(d, sensors), at = Math.abs(chartAt) < 1e-9 ? "the leaf the same as air" : phrase(chartAt);
    const same = new Set(counted.map((s) => (d.rows[s.id] ? leafValue(d.rows[s.id]) : 0))).size === 1;
    return html`${head}
      ${open
        ? html`<div class="notice">
            Not confirmed yet. ${onBoard ? "Check each sensor's offset, then Confirm. A board keeps the offset it already holds, and one kept here starts at 0." : "Each offset starts at 0. Check them, then Confirm."}
            Applying a change confirms it too.
          </div>`
        : nothing}
      <section class="card" id="cal-leaf">
        <div>
          <h2>Leaf temperature offset</h2>
          <p class="muted small">How far leaf temperature sits from air temperature at each sensor. Only VPD uses it.</p>
        </div>
        <div class="now">
          <strong>${z.name} VPD ${vpd === null ? "--" : `${fmt("vpd", vpd)} kPa`}</strong>${vpd !== null && fmt("vpd", vpd) !== fmt("vpd", saved) ? html`<span class="small muted">Now ${fmt("vpd", saved)} kPa</span>` : nothing}
        </div>
        <div class="lrows">${repeat(sensors, (s) => s.id, (s) => this.leafRow(d, s, homesBy[s.id] ?? [], issues, level(s.id)))}</div>
        <div class="issues">
          ${issues.map((i) => html`<button class="notice fix" @click=${() => this.jumpToTarget(i.target)}><span>${i.text}</span><span class="fixgo">Fix &rsaquo;</span></button>`)}
        </div>
        ${counted.length >= 2
          ? html`<div class="lbasis">
              ${this.chips("VPD chart uses", `lbasis-${z.id}`, [{ value: "", label: "Average" }, ...counted.map((s) => ({ value: s.id, label: s.name }))], basis, (v) => this.setLeaf((x) => (x.basis = v)))}
              <div class="small muted">${same ? `Every sensor matches, so the chart is drawn at ${at}.` : `Drawn at ${at}. Each sensor's own VPD still uses its own offset.`}</div>
            </div>`
          : nothing}
        ${onBoard ? html`<p class="small muted">Offsets on a board are changed on the board itself. Its VPD, and anything reading it such as your alerts, follow straight away.</p>` : nothing}
      </section>`;
  }

  private leafRow(d: LeafDraft, s: ReturnType<typeof envSensors>[number], homes: Home[], issues: { id: string; target: string }[], height: string) {
    const r = d.rows[s.id];
    if (!r) return nothing;
    const h = homes.find((x) => x.entity === r.src), offline = !!h?.offline, locked = d.sending || offline || r.src === "";
    const L = limitsOf(r.src, homes), places = placesOf(L.step), bad = issues.some((i) => i.target === `lin-${s.id}`);
    const commit = (e: Event) => {
      const input = e.target as HTMLInputElement;
      this.setLeaf((x) => typeInto(x.rows[s.id], input.value));
      input.value = (this.leafw?.rows[s.id]?.mag ?? r.mag).toFixed(places);
    };
    const dir = (to: -1 | 1, label: string) =>
      html`<button aria-pressed=${r.dir === to ? "true" : "false"} ?disabled=${locked} @click=${() => this.setLeaf((x) => (x.rows[s.id].dir = to))}>${label}</button>`;
    const status = offline
      ? "This board is offline, so its offset can't change until it's back."
      : r.status === "sending"
        ? "Sending to the board..."
        : r.status === "stuck" && h
          ? `Not confirmed. The board still reports ${this.reported(h.entity)}.`
          : "";
    return html`<div class="lrow" id="lr-${s.id}">
      <div class="lrow-top"><strong>${s.name}</strong><span class="pill plain">${height}</span></div>
      ${homes.length
        ? html`<div id="lsrc-${s.id}">
            ${this.chips(
              `Where ${s.name}'s offset is held${r.src === "" ? ", pick one" : ""}`,
              `lsrc-${s.id}`,
              [...homes.map((x) => ({ value: x.entity, label: `On the board, ${x.name}` })), { value: KEPT, label: "Kept in Environment Control" }],
              r.src,
              (v) => this.setLeaf((x) => pickSrc(x.rows[s.id], s, v, homes)),
            )}
          </div>`
        : html`<div class="small muted">This sensor has nowhere to hold an offset, so it's kept in Environment Control.</div>`}
      <div class="lfield">
        <label class="lcell"
          ><input
            id="lin-${s.id}"
            data-lin=${s.id}
            type="text"
            inputmode="decimal"
            enterkeyhint="done"
            autocomplete="off"
            .value=${r.mag.toFixed(places)}
            aria-label="${s.name} degrees from air"
            aria-invalid=${bad ? "true" : "false"}
            ?disabled=${locked}
            @change=${commit}
            @keydown=${(e: KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          /><span>°C</span></label
        >
        <div class="seg" role="group" aria-label="${s.name} leaf against air">${dir(-1, "Below air")}${dir(1, "Above air")}</div>
      </div>
      <div class="small muted">${previewText(s, leafValue(r), this.states, this.now)}</div>
      ${r.src !== "" ? html`<div class="small muted">${h && h.name !== h.entity ? `${h.entity}. ` : ""}Between ${-L.min} °C below and ${L.max} °C above air, in steps of ${L.step}.</div>` : nothing}
      <div class="lstatus" role="status">${status}</div>
    </div>`;
  }

  /* Pinned to the foot of the window on a page edited freely, while anything differs from what's saved. */
  /* Every setup page's own buttons ride in one bar pinned to the foot of the window: a wizard's Back and Next, a page's
     Back and Confirm, and Review and apply. So no page is scrolled to its end to move on, and they are always found in
     the same place. The bar says how much is unsaved, or what has to be put right first. */
  private wizBar(o: { where?: string; back: string; onBack: () => void; next?: string; onNext?: () => void; blocked?: boolean; changes?: number; fix?: unknown; label?: string }) {
    const fix = o.fix !== undefined && o.fix !== nothing, changes = o.changes ?? 0;
    const text = fix
      ? o.fix
      : changes
        ? html`<strong>${plural(changes, "unsaved change")}</strong><span class="draft-why"> · nothing changes until you apply</span>`
        : (o.where ?? "");
    return html`<div class="draftbar wizbar" role="region" aria-label=${o.label ?? "Steps"} ?inert=${!!this.modal} ?data-blocked=${fix} ?data-bare=${!fix && !changes}>
      ${changes && !fix ? html`<span class="draft-count">${changes}</span>` : nothing}
      <span class="draft-text">${text}</span>
      <button class="draft-discard" @click=${o.onBack}>${o.back}</button>
      ${o.next ? html`<button class="draft-review" ?disabled=${!!o.blocked} @click=${o.onNext}>${o.next}</button>` : nothing}
    </div>`;
  }

  /* Sensor Calibration and Targets are edited freely, so their bar is always there: Back, and Confirm while the step
     hasn't been confirmed, until something differs from what's saved, and then the count, Discard and Review and apply
     beside Back. */
  private draftBar() {
    if (this.screen !== "setup" && !this.sortOn) return nothing;
    let bar: { zoneId: string; where?: string; changes: { label: string }[]; issue: string | undefined; sending: boolean; back: () => void; discard: () => void; review: () => void; confirm: (() => void) | null } | null = null;
    if (this.sortOn) {
      bar = { zoneId: "", where: "Overview", changes: this.sortChangeList(), issue: undefined, sending: false, back: this.sortBack, discard: this.sortDiscard, review: this.sortReview, confirm: null };
    } else if (this.leafw) {
      const d = this.leafw, { sensors, homesBy } = this.leafCtx(d.zoneId), z = this.zoneById(d.zoneId);
      const open = !!z && d.seeded && sensors.length > 0 && (z.setup.calibrate === "todo" || z.setup.calibrate === "later");
      bar = { zoneId: d.zoneId, changes: this.leafChangeList(d), issue: leafIssues(d, sensors, homesBy)[0]?.text, sending: d.sending, back: this.leafExit, discard: this.leafDiscard, review: this.leafReview, confirm: open ? this.leafConfirm : null };
    } else if (this.sched) {
      const d = this.sched, z = this.zoneById(d.zoneId);
      const open = !!z && d.seeded && (z.setup.targets === "todo" || z.setup.targets === "later");
      bar = { zoneId: d.zoneId, changes: this.schedChangeList(d), issue: this.pageIssues(d)[0]?.text, sending: d.sending, back: this.schedExit, discard: this.schedDiscard, review: this.schedReview, confirm: open ? this.schedConfirm : null };
    } else if (this.linkw) {
      const d = this.linkw;
      bar = { zoneId: d.zoneId, changes: this.linkChangeList(d), issue: linkIssue(d, this.catalog?.automations ?? [], this.states) || undefined, sending: false, back: this.linkExit, discard: this.linkDiscard, review: this.linkReview, confirm: null };
    }
    if (!bar) return nothing;
    const n = bar.changes.length;
    const z = this.zoneById(bar.zoneId), blocked = bar.issue ? `Fix first: ${bar.issue}` : "";
    const back = html`<button class="draft-discard" ?disabled=${bar.sending} @click=${bar.back}>Back</button>`;
    if (!n)
      return html`<div class="draftbar wizbar" role="region" aria-label="Page buttons" ?inert=${!!this.modal} ?data-blocked=${!!(bar.confirm && blocked)} ?data-bare=${!(bar.confirm && blocked)}>
        <span class="draft-text">${bar.confirm && blocked ? html`<strong>${blocked}</strong>` : nothing}</span>
        ${back}
        ${bar.confirm ? html`<button class="draft-review" ?disabled=${!!blocked || bar.sending} @click=${bar.confirm}>Confirm</button>` : nothing}
      </div>`;
    return html`<div class="draftbar" role="region" aria-label="Unsaved changes" ?inert=${!!this.modal} ?data-blocked=${!!blocked}>
      <span class="draft-count">${n}</span>
      <span class="draft-text"><strong>${n === 1 ? `${bar.where ?? z?.name ?? ""} · ${bar.changes[0].label}` : `${n} unsaved changes`}</strong><span class="draft-why"> · ${blocked || "nothing changes until you apply"}</span></span>
      ${back}
      <button class="draft-discard" ?disabled=${bar.sending} @click=${bar.discard}>Discard</button>
      <button class="draft-review" ?disabled=${!!blocked || bar.sending} @click=${bar.review}>Review and apply</button>
    </div>`;
  }

  /* A helper picker as a search box: the likeliest few while it's empty, and typing narrows to what matches every word,
     in the entity id or the name. Never more than a handful at once, so a long list of helpers can't make the page
     huge on a phone. What's picked shows underneath. */
  private helperChips(
    legend: string,
    id: string,
    options: { entity: string; name: string; state: string | null; unit?: string | null; fits?: boolean }[],
    current: string,
    likely: string[],
    pick: (e: string) => void,
    locked: boolean,
    /* none: a choice for no helper at all, such as Set here. */
    /* find and said word the box and what's picked for a list that isn't helpers; plain leaves readings out. */
    opts: { none?: string; first?: number; find?: string; said?: string; plain?: boolean } = {},
  ) {
    const open = this.pickQ?.id === id, q = open ? (this.pickQ?.q ?? "") : "";
    const score = (o: { entity: string; name: string; unit?: string | null }) => likely.filter((w) => `${o.entity} ${o.name} ${o.unit ?? ""}`.toLowerCase().includes(w)).length;
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const reads = (o: { state: string | null; unit?: string | null }) => `${o.state ?? "--"}${o.unit ? ` ${o.unit}` : ""}`;
    const label = (o: { entity: string; name: string; state: string | null; unit?: string | null }) => (opts.plain ? `${o.name}, ${o.entity}` : `${o.name}, ${reads(o)}`);
    const matches = options
      .filter((o) => words.every((w) => `${o.entity} ${o.name}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(b.fits !== false) - Number(a.fits !== false) || score(b) - score(a))
      .slice(0, words.length ? 8 : 6);
    const none = opts.none && (!words.length || words.every((w) => opts.none?.toLowerCase().includes(w)));
    const items = [...(none ? [{ value: "", text: opts.none as string, sub: "Stored in Environment Control" }] : []), ...matches.map((o) => ({ value: o.entity, text: o.name, sub: opts.plain ? o.entity : `${o.name === o.entity ? "" : `${o.entity}, `}${reads(o)}` }))];
    const active = open ? Math.min(this.pickQ?.active ?? -1, items.length - 1) : -1;
    const now = options.find((o) => o.entity === current);
    /* Picking leaves the box, so a phone's keyboard closes and the draft bar comes back. A press on the box opens the
       list again even while it has focus, since a tap outside closes the list without always taking focus away. A blur
       closes it only if focus hasn't come straight back, or leaving and returning quickly would close it just opened. */
    const choose = (v: string) => {
      if (locked) return;
      this.pickQ = null;
      (this.shadowRoot?.activeElement as HTMLElement | null)?.blur();
      pick(v);
    };
    const key = (e: KeyboardEvent) => {
      if (!this.pickQ || this.pickQ.id !== id) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          this.openPick(id, (e.target as HTMLInputElement).value);
        }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        this.pickQ = { ...this.pickQ, active: Math.max(0, Math.min(items.length - 1, active + step)) };
      } else if (e.key === "Enter") {
        e.preventDefault();
        const it = items[active >= 0 ? active : 0];
        if (it) choose(it.value);
        (e.target as HTMLInputElement).blur();
      } else if (e.key === "Escape") {
        /* Focus stays in the box, as it does when a menu closes and focus goes back to its button. */
        e.preventDefault();
        e.stopPropagation();
        this.pickQ = null;
      }
    };
    if (!options.length && !opts.none) return html`<div id=${id}><p class="small muted">${legend}: Home Assistant has no helper of the right kind yet.</p></div>`;
    return html`<div id=${id} class="picker">
      <label class="field" for="${id}-q"
        >${legend}<input
          id="${id}-q"
          type="text"
          role="combobox"
          autocomplete="off"
          spellcheck="false"
          enterkeyhint="search"
          data-pick
          aria-expanded=${open ? "true" : "false"}
          aria-controls="${id}-list"
          aria-autocomplete="list"
          aria-activedescendant=${active >= 0 ? `${id}-o${active}` : nothing}
          placeholder=${opts.find ?? (now ? "Search to change it" : "Search your helpers")}
          .value=${live(q)}
          ?disabled=${locked}
          @focus=${() => this.openPick(id, "")}
          @click=${() => !open && this.openPick(id, "")}
          @input=${(e: Event) => this.openPick(id, (e.target as HTMLInputElement).value)}
          @keydown=${key}
          @blur=${() => setTimeout(() => this.pickQ?.id === id && this.shadowRoot?.activeElement?.id !== `${id}-q` && (this.pickQ = null), 150)}
      /></label>
      ${open
        ? html`<ul class="picklist-menu drop" id="${id}-list" tabindex="-1" role="listbox" aria-label=${legend}>
            ${items.map(
              (it, i) => html`<li
                id="${id}-o${i}"
                role="option"
                aria-selected=${it.value === current ? "true" : "false"}
                class=${i === active ? "active" : ""}
                @pointerdown=${(e: PointerEvent) => {
                  e.preventDefault();
                  choose(it.value);
                }}
              >
                <span>${it.text}</span><span class="eid">${it.sub}</span>
              </li>`,
            )}
            ${items.length ? nothing : html`<li class="muted small" role="presentation">Nothing matches.</li>`}
          </ul>`
        : nothing}
      <p class="small ${current ? "" : "muted"}">${now ? html`${opts.said ?? "Linked"}: <strong>${label(now)}</strong>` : current ? html`${opts.said ?? "Linked"}: <strong>${current}</strong>` : opts.none ?? "None picked yet"}</p>
    </div>`;
  }

  /* On and off entities to follow, searchable, with what's picked first. */
  private followPicker(id: string, which: "lights" | "red", picked: string[], toggle: (e: string) => void, locked: boolean) {
    const q = this.schedQ[which].trim().toLowerCase(), all = onOffChoices(this.catalog);
    const list = all
      .filter((o) => picked.includes(o.entity) || !q || `${o.name} ${o.device ?? ""} ${o.entity}`.toLowerCase().includes(q))
      .sort((a, b) => Number(picked.includes(b.entity)) - Number(picked.includes(a.entity)))
      .slice(0, 40);
    return html`<div id=${id} class="picklist">
      <label class="field" for="${id}-q"
        >Search Home Assistant<input
          id="${id}-q"
          type="search"
          autocomplete="off"
          .value=${this.schedQ[which]}
          placeholder=${which === "lights" ? "Light controller, plug or switch" : "Red light plug or switch"}
          @input=${(e: Event) => {
            this.schedQ = { ...this.schedQ, [which]: (e.target as HTMLInputElement).value };
            this.requestUpdate();
          }}
      /></label>
      ${list.map(
        (o) => html`<label class="follow"
          ><input type="checkbox" .checked=${live(picked.includes(o.entity))} ?disabled=${locked} @change=${() => toggle(o.entity)} /><span
            >${o.name}${o.device ? html` <span class="muted">· ${o.device}</span>` : nothing}<br /><span class="eid">${o.entity}</span></span
          ><span class="muted small">${o.state === "on" ? "On" : o.state === "off" ? "Off" : (o.state ?? "")}</span></label
        >`,
      )}
      ${list.length ? nothing : html`<p class="small muted">Nothing on or off matches.</p>`}
    </div>`;
  }

  /* Sharing lights with its parent, a linked zone's day and night and red lights are the parent's: shown with the
     parent's source and values, read only, and never offered a source of their own. */
  private sharedSchedule(takes: Takes) {
    const p = takes.parent ?? undefined, name = String(p?.name ?? p?.id ?? ""), v = openSched(p, String(p?.id ?? ""), this.catalog, this.states, false);
    const line = (what: "times" | "emerson") =>
      html`<p class="small" data-sharedline=${what}>This zone shares Zone: ${name}'s lights, so its ${what === "times" ? "day and night are" : "red lights are"} ${name}'s. Edit in ${name}.</p>`;
    const field = (id: string, label: string, value: string, type: "time" | "text", title: string) =>
      html`<label class="field" for="sro-${id}"
        >${label}<input id="sro-${id}" type=${type} readonly .value=${value} data-roctl="setting" title=${editIn(name)} aria-disabled="true"
          @click=${(e: Event) => {
            e.preventDefault();
            this.notHere("setting", title, takes);
          }}
      /></label>`;
    const on = toMin(v.day), off = toMin(v.night), cut = (a: number, b: number) => html`<i style="left:${a / 14.4}%;width:${(b - a) / 14.4}%"></i>`;
    const when =
      v.period === "detected"
        ? html`<p class="small muted">${PERIOD_MODES.detected}, in Zone: ${name}.</p>`
        : html`<div class="fields">${field("day", "Lights on", v.day, "time", "Day and night")}${field("night", "Lights off", v.night, "time", "Day and night")}</div>
            <div class="now">
              <strong>${dayLength(on, off)} of light, ${dayLength(off, on)} of dark</strong>
              <div class="strip sched-strip" role="img" aria-label="Lights on ${v.day} to ${v.night}">${on < off ? cut(on, off) : html`${cut(on, 1440)}${cut(0, off)}`}</div>
            </div>
            <p class="small muted">${PERIOD_MODES[v.period]}, in Zone: ${name}.</p>`;
    const red =
      v.em === "none"
        ? html`<p class="muted">Not used in Zone: ${name}.</p>`
        : v.em === "detected"
          ? html`<p class="small muted">Followed as its red light switches turn on and off, in Zone: ${name}.</p>`
          : html`<div class="fields">${EM_KEYS.map((k) => field(`em-${k}`, `${EM_NAME[k]} (min)`, String(v.emerson[k]), "text", "Red lights"))}</div>
              ${v.period === "detected" ? nothing : html`<div class="now"><strong>${emersonLine(v.day, v.night, v.emerson)}</strong></div>`}
              <p class="small muted">${EM_MODES[v.em]}, in Zone: ${name}.</p>`;
    return html`<section class="card" id="s-times"><div><h2>Day and night</h2></div>${line("times")}${when}</section>
      <section class="card" id="s-emerson">
        <div><h2>Red lights</h2><p class="muted small">The Emerson effect: red lights either side of the white lights.</p></div>
        ${line("emerson")}${red}
      </section>`;
  }

  private schedulePage(d: SchedDraft) {
    const z = this.zoneById(d.zoneId);
    if (!z) return nothing;
    const takes = this.takes(d.zoneId), sp = takes.lights ? String(takes.parent?.name ?? "") : "";
    /* Sharing both lights and a sensor leaves nothing here to change, so the page mustn't talk of setting or applying anything. */
    const allParent = !!sp && takes.sensor;
    const head = html`<div>
      <h1>Targets, day and night: ${z.name}</h1>
      <p class="muted small" id="td-intro">${allParent
        ? `Everything on this page is Zone: ${sp}'s, so there's nothing to change here. Edit in ${sp}.`
        : `Where ${z.name}'s times come from, and what they are. Nothing changes until you review and apply.`}</p>
    </div>`;
    if (!d.seeded)
      return html`${head}<section class="card">
          ${this.catalogError
            ? html`<div class="notice"><span>${this.catalogError}</span><button class="btn" @click=${this.askCatalog}>Try again</button></div>`
            : html`<p class="muted">Looking up Home Assistant's helpers.</p>`}
        </section>`;
    const issues = sp ? [] : schedIssues(d, this.states, this.catalog), bad = (t: string) => issues.some((i) => i.target === t), lock = d.sending;
    const raw = this.raw(d.zoneId), others = sharing(this.config.zones, d.zoneId).map((o) => String(o.name ?? o.id));
    const seg = (label: string, items: [string, string][], cur: string, pick: (v: string) => void) =>
      html`<div class="seg" role="group" aria-label=${label}>${items.map(([v, l]) => html`<button aria-pressed=${cur === v ? "true" : "false"} ?disabled=${lock} @click=${() => pick(v)}>${l}</button>`)}</div>`;
    const time = (k: "day" | "night", label: string) => html`<label class="field" for="sin-${k}"
      >${label}<input
        id="sin-${k}"
        type="time"
        .value=${d[k]}
        aria-invalid=${bad(`sin-${k}`) ? "true" : "false"}
        ?disabled=${lock}
        @change=${(e: Event) => {
          const v = (e.target as HTMLInputElement).value;
          if (/^\d\d:\d\d$/.test(v)) this.setSched((x) => (x[k] = v));
        }}
    /></label>`;
    const length = timesApply(d)
      ? (() => {
          const on = toMin(d.day), off = toMin(d.night), cut = (a: number, b: number) => html`<i style="left:${a / 14.4}%;width:${(b - a) / 14.4}%"></i>`;
          return html`<div class="now">
            <strong>${dayLength(on, off)} of light, ${dayLength(off, on)} of dark</strong>
            <div class="strip sched-strip" role="img" aria-label="Lights on ${d.day} to ${d.night}">${on < off ? cut(on, off) : html`${cut(on, 1440)}${cut(0, off)}`}</div>
          </div>`;
        })()
      : nothing;
    const times = html`<div class="fields">${time("day", "Lights on")}${time("night", "Lights off")}</div>${length}`;
    const pickTime = (which: "onHelper" | "offHelper") => (e: string) =>
      this.setSched((x) => {
        x[which] = e;
        reseed(x, raw, this.states, this.catalog, "period");
      });
    const zoneWords = [z.name.toLowerCase(), z.id.toLowerCase()];
    const tOptions = timeHelpers(this.catalog).map((e) => ({ entity: e.entity_id, name: e.name, state: e.state }));
    const periodBody: Record<PeriodMode, unknown> = {
      helper: html`${this.helperChips("Lights on helper", "sh-on", tOptions, d.onHelper, [...zoneWords, "day", "on"], pickTime("onHelper"), lock)}
        ${this.helperChips("Lights off helper", "sh-off", tOptions, d.offHelper, [...zoneWords, "night", "off"], pickTime("offHelper"), lock)}
        ${timesApply(d)
          ? html`${times}<p class="small muted">These are your helpers. Anything reading them, like your light schedule, follows straight away.${others.length ? ` ${andList(others)} use${others.length > 1 ? "" : "s"} the same helpers, so ${others.length > 1 ? "they move" : "it moves"} too.` : ""}</p>`
          : nothing}`,
      fixed: html`${times}<p class="small muted">Stored in Environment Control.</p>`,
      detected: html`${this.followPicker("s-lights", "lights", d.lights, (e) => this.setSched((x) => (x.lights = x.lights.includes(e) ? x.lights.filter((y) => y !== e) : [...x.lights, e])), lock)}
        ${d.lights.length > 1 ? html`<div class="row"><span class="small muted">It's day when</span>${seg("Day rule", [["any", "Any is on"], ["all", "All are on"]], d.rule, (v) => this.setSched((x) => (x.rule = v as "any" | "all")))}</div>` : nothing}
        <p class="small muted">Day and night follow the switches, so there are no times to set and no countdown to the next change.</p>`,
    };
    const emBox = (k: (typeof EM_KEYS)[number]) => html`<label class="field" for="sem-${k}"
      >${EM_NAME[k]} (min)<input
        id="sem-${k}"
        type="text"
        inputmode="numeric"
        enterkeyhint="done"
        autocomplete="off"
        data-lin="sem"
        .value=${String(d.emerson[k])}
        aria-invalid=${bad(`sem-${k}`) ? "true" : "false"}
        ?disabled=${lock}
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement, n = Number(input.value.trim());
          if (input.value.trim() !== "" && Number.isFinite(n)) this.setSched((x) => (x.emerson[k] = n));
          input.value = String(this.sched?.emerson[k] ?? d.emerson[k]);
        }}
        @keydown=${(e: KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    /></label>`;
    const emValues = emersonApplies(d)
      ? html`<div class="fields">${EM_KEYS.map(emBox)}</div>${timesApply(d) ? html`<div class="now"><strong>${emersonLine(d.day, d.night, d.emerson)}</strong></div>` : nothing}`
      : nothing;
    const nOptions = minuteHelpers(this.catalog).map((e) => ({ entity: e.entity_id, name: e.name, state: e.state, unit: e.unit }));
    const pickEm = (k: (typeof EM_KEYS)[number]) => (e: string) =>
      this.setSched((x) => {
        x.emHelpers[k] = e;
        reseed(x, raw, this.states, this.catalog, "emerson");
      });
    const emBody: Record<EmMode, unknown> = {
      none: html`<p class="muted">Not used in ${z.name}.</p>`,
      helper: html`${EM_KEYS.map((k) => this.helperChips(`${EM_NAME[k]} helper`, `seh-${k}`, nOptions, d.emHelpers[k], [k, "emerson", "extension", "minute"], pickEm(k), lock))}
        ${emersonApplies(d) ? html`${emValues}<p class="small muted">These are your helpers, and your red light automation reads them.</p>` : nothing}`,
      fixed: html`${emValues}<p class="small muted">Stored in Environment Control, in whole minutes from ${EM_LIMITS.min} to ${EM_LIMITS.max}. Your automations still switch the red lights.</p>`,
      detected: html`${this.followPicker("s-red", "red", d.red, (e) => this.setSched((x) => (x.red = x.red.includes(e) ? x.red.filter((y) => y !== e) : [...x.red, e])), lock)}
        <p class="small muted">The red lights are followed as they switch, so there are no extensions to set. Your automations still switch them.</p>`,
    };
    const open = z.setup.targets === "todo" || z.setup.targets === "later", t = this.tgt;
    const all = this.pageIssues(d), changes = this.schedChangeList(d).length;
    return html`${head}
      ${open
        ? html`<div class="notice" id="confirm-note">${allParent
            ? "Not confirmed yet. There's nothing to set here, so Confirm once you've looked."
            : "Not confirmed yet. A new zone's times and limits all start at 0, so set them, then Confirm. Applying a change confirms it too."}</div>`
        : nothing}
      ${sp ? this.sharedSchedule(takes) : html`<section class="card" id="s-times">
        <div><h2>Day and night</h2><p class="muted small">How ${z.name} knows when it's day, and when its lights come on and go off.</p></div>
        ${seg("Day and night source", Object.entries(PERIOD_MODES) as [string, string][], d.period, (v) =>
          this.setSched((x) => {
            x.period = v as PeriodMode;
            reseed(x, raw, this.states, this.catalog, "period");
          }),
        )}
        ${periodBody[d.period]}
      </section>
      <section class="card" id="s-emerson">
        <div><h2>Red lights</h2><p class="muted small">The Emerson effect: red lights either side of the white lights.</p></div>
        ${seg("Red lights source", Object.entries(EM_MODES) as [string, string][], d.em, (v) =>
          this.setSched((x) => {
            x.em = v as EmMode;
            reseed(x, raw, this.states, this.catalog, "emerson");
          }),
        )}
        ${emBody[d.em]}
      </section>`}
      <div class="issues">
        ${issues.map((i) => html`<button class="notice fix" @click=${() => this.fixIssue(i)}><span>${i.text}</span><span class="fixgo">Fix &rsaquo;</span></button>`)}
      </div>
      ${t ? this.targetsCard(d, t, z) : nothing} ${d.sending ? html`<div class="lstatus" role="status">Sending to Home Assistant...</div>` : nothing}`;
  }

  /* Targets: where the zone's limits come from, and the limits themselves, on the VPD chart or typed. */
  private targetsCard(d: SchedDraft, t: TargetsDraft, z: Zone) {
    /* Sharing a sensor with its parent, a linked zone's targets are the parent's: drawn, never edited or saved here. */
    const takes = this.takes(z.id), tp = takes.sensor ? String(takes.parent?.name ?? "") : "", theirs = tp ? liveBands(takes.parent ?? undefined, this.states) : null;
    const ro = (e: Event) => {
      e.preventDefault();
      this.notHere("setting", "Targets", takes);
    };
    const raw = this.raw(z.id), leaf = zoneLeaf(raw, this.states), b = (theirs ?? t.bands)[t.period], lock = d.sending, aim = hasTarget(theirs ?? t.bands);
    const dark = this.noLight(z.id), issues = tp ? [] : targetIssues(t, this.states, this.catalog, leaf, !dark), bad = (k: string, i: number) => issues.some((x) => x.edit === k && x.slot === i);
    const seg = (label: string, items: [string, string][], cur: string, pick: (v: string) => void, cls = "") =>
      html`<div class="seg ${cls}" role="group" aria-label=${label}>${items.map(([v, l]) => html`<button aria-pressed=${cur === v ? "true" : "false"} ?disabled=${lock} @click=${() => pick(v)}>${l}</button>`)}</div>`;
    /* A box keeps what's typed until it's left. Then the value is kept as typed, and anything it moved is said. */
    const commit = (k: BandKey | "light", i: number) => (e: Event) => {
      const input = e.target as HTMLInputElement;
      let said = "";
      this.setTgt((x) => (said = typeBox(x, k, i, input.value, leaf)));
      const now = this.tgt?.bands[t.period];
      if (now) input.value = String(k === "light" ? now.light : now[k][i]);
      if (said) this.toast(said);
    };
    const focus = (k: BandKey, i: number) => (e: Event) => {
      (e.target as HTMLInputElement).select();
      this.setTgt((x) => Object.assign(x, i === 2 ? { edit: "target", sel: null } : { edit: k, sel: i }));
    };
    const enter = (e: KeyboardEvent) => e.key === "Enter" && (e.target as HTMLInputElement).blur();
    const row = (k: BandKey, label: string) => html`<div class="vrow" data-on=${t.edit === k ? "true" : "false"}>
      <button class="vrow-name" ?disabled=${lock} @click=${() => this.setTgt((x) => Object.assign(x, { edit: k, sel: null }))}>${label}</button>
      ${b[k].map((x, i) =>
        x === null
          ? html`<span class="vcell vt vnone"><span class="vdash" role="img" aria-label="${VNAME[k]} Target, none">-</span>${LIMIT_NAME[i]}</span>`
          : tp
            ? html`<label class="vcell ${i === 2 ? "vt" : ""}"
                ><input id="vin-${k}-${i}" type="text" readonly .value=${String(x)} aria-label="${VNAME[k]} ${LIMIT_NAME[i]}" data-roctl="setting" title=${editIn(tp)} aria-disabled="true" @click=${ro} />${LIMIT_NAME[i]}</label
              >`
            : html`<label class="vcell ${i === 2 ? "vt" : ""}"
              ><input
                id="vin-${k}-${i}"
                data-lin="v"
                type="text"
                inputmode="decimal"
                enterkeyhint="done"
                autocomplete="off"
                .value=${String(x)}
                aria-label="${VNAME[k]} ${LIMIT_NAME[i]}"
                aria-invalid=${bad(k, i) ? "true" : "false"}
                ?disabled=${lock}
                @focus=${focus(k, i)}
                @change=${commit(k, i)}
                @keydown=${enter}
              />${LIMIT_NAME[i]}</label
            >`,
      )}
    </div>`;
    const L = LIGHT_LIMIT[t.period];
    const noLightLine = html`<p class="small muted" id="vnolight">${NO_LIGHT_LIMITS}</p>`;
    const lightRow = html`<div class="vrow" data-vrow="light">
      <span class="vrow-name">Light lx</span>
      <p class="vnote ${L.column ? "vleft" : ""}" id="vnote-light">${L.column ? "Above this light level, lights are considered on or malfunctioning." : "Below this light level, lights are considered off or malfunctioning."}</p>
      ${tp
        ? html`<label class="vcell ${L.column ? "vlast" : ""}"
            ><input id="vin-light-0" type="text" readonly .value=${String(b.light)} aria-label="Light ${L.slot}" aria-describedby="vnote-light" data-roctl="setting" title=${editIn(tp)} aria-disabled="true" @click=${ro} />${L.slot}</label
          >`
        : html`<label class="vcell ${L.column ? "vlast" : ""}"
        ><input
          id="vin-light-0"
          data-lin="v"
          type="text"
          inputmode="numeric"
          enterkeyhint="done"
          autocomplete="off"
          .value=${String(b.light)}
          aria-label="Light ${L.slot}"
          aria-describedby="vnote-light"
          aria-invalid=${bad("light", 0) ? "true" : "false"}
          ?disabled=${lock}
          @focus=${(e: Event) => (e.target as HTMLInputElement).select()}
          @change=${commit("light", 0)}
          @keydown=${enter}
        />${L.slot}</label
      >`}
    </div>`;
    const counted = envSensors(raw).filter((s) => s.avg), mixed = new Set(counted.map((s) => leafOf(s, this.states))).size > 1, picked = counted.find((s) => s.id === raw?.leafBasis);
    const leafText = `${leaf === 0 ? "Leaf same as air" : `Leaf ${Math.abs(leaf).toFixed(1)} °C ${leaf < 0 ? "below" : "above"} air`}${!mixed ? "" : picked ? `, from ${picked.name}` : `, the average of ${plural(counted.length, "sensor")}`}`;
    const readout = tp
      ? t.edit === "target"
        ? `Target ${b.temperature[2]}°, ${b.humidity[2]}%, ${b.vpd[2]} kPa, Zone: ${tp}'s.`
        : `${VNAME[t.edit]} ${b[t.edit].filter((x) => x !== null).join(", ")}${VUNIT[t.edit]}, Zone: ${tp}'s.`
      : t.edit === "target"
        ? `Target ${b.temperature[2]}°, ${b.humidity[2]}%, ${b.vpd[2]} kPa. Drag the circle to where you want to aim.`
        : t.sel !== null
          ? `${VNAME[t.edit]} ${LIMIT_NAME[t.sel]} ${b[t.edit][t.sel]}${VUNIT[t.edit]}`
          : `Drag a ${VNAME[t.edit].toLowerCase()} line, or tap near one to move it there.`;
    const words = [z.name.toLowerCase(), z.id.toLowerCase()];
    const picker = (n: string) =>
      this.helperChips(linkLabel(n), linkTarget(n), limitHelpers(n, words, this.catalog), t.links[n] ?? "", [], (e) => this.setTgt((x) => pickLink(x, n, e, this.states, this.catalog)), lock, { none: "Set here", first: t.links[n] ? 0 : 2 });
    const pickers =
      tp || t.source !== "helpers"
        ? nothing
        : html`<div class="tdlinks">
            ${BAND_KEYS.map((k) => html`<div class="tdlinks">${(["min", ...(aim ? ["target"] : []), "max"] as ("min" | "target" | "max")[]).map((slot) => picker(bandName(t.period, k, slot)))}</div>`)}
            ${dark ? nothing : html`<div class="tdlinks">${picker(lightName(t.period))}</div>`}
            <p class="small muted">Helpers in the right unit are offered first. A box linked to a helper shows what it holds, and changing it writes there. Anything on Set here is stored in Environment Control, as Low and High always are.</p>
          </div>`;
    const tabs: [string, string][] = [...(aim ? [["target", "Target"] as [string, string]] : []), ["temperature", "Temperature"], ["humidity", "Humidity"], ["vpd", "VPD"]];
    return html`<section class="card" id="td-targets" tabindex="-1">
      <div><h2>Targets</h2><p class="muted small">${tp ? `${tp}'s limits, which ${z.name}'s readings are judged against.` : `Pick ${z.name}'s limits on the VPD chart, or type them.`}</p></div>
      ${tp
        ? html`<p class="small" data-sharedline="targets">This zone shares a sensor with Zone: ${tp}, so its targets are ${tp}'s. Edit in ${tp}.</p>`
        : html`<div>
            <p class="small muted">Where do ${z.name}'s limits come from?</p>
            ${seg("Limits", [["helpers", "My helpers"], ["here", "Set here"]], t.source, (v) => this.setTgt((x) => setSource(x, v as "helpers" | "here", this.states, this.catalog)))}
          </div>`}
      <div class="card-head">
        ${seg("Period", [["day", "Day"], ["night", "Night"]], t.period, (v) => this.setTgt((x) => Object.assign(x, { period: v as Period, sel: null, stage: null })))}
      </div>
      ${tp ? nothing : html`<div>
        <p class="small muted">Does ${z.name} aim for a target inside its ideal zone?</p>
        ${seg("Target", [["on", "Aim for a target"], ["off", "No target"]], aim ? "on" : "off", (v) => this.setTgt((x) => setTarget(x, v === "on")))}
        ${aim ? nothing : html`<p class="small muted">Only its limits are judged. Nothing aims for a point inside them.</p>`}
      </div>
      ${pickers}
      <div>
        <p class="small muted">Start from an Athena stage</p>
        ${seg("Athena stage", Object.entries(STAGES).map(([k, st]) => [k, st.label]), t.stage ?? "", (v) => this.setTgt((x) => applyStage(x, v)))}
      </div>`}
      <div class="vgrid">
        <div class="vmain">
          ${seg("What to edit", tabs, t.edit, (v) => this.setTgt((x) => Object.assign(x, { edit: v, sel: null })), "vtabs")}
          <div class="now">
            <strong>${readout}</strong>
            <span class="stepper" ?hidden=${!!tp || !canNudge(t)}
              ><button aria-label="Lower" ?disabled=${lock} @click=${() => this.setTgt((x) => nudge(x, -1))}>-</button
              ><button aria-label="Higher" ?disabled=${lock} @click=${() => this.setTgt((x) => nudge(x, 1))}>+</button></span
            >
          </div>
          <div class="vleaf" id="vleaf">
            <span class="small">${leafText}</span
            ><button class="btn vleafbtn" ?disabled=${lock} aria-label="Change the leaf temperature offset" @click=${() => this.openCalibration(z.id, false, true)}>Change &rsaquo;</button>
          </div>
          ${tp
            ? html`<div class="map vchart" id="vwrap" data-roctl="setting" title=${editIn(tp)} aria-disabled="true" aria-label="Chart of ${tp}'s limits." @click=${ro}>
                ${vpdChart(t, b, leaf, window.innerWidth >= 760, chartAxes(b, leaf))}
              </div>`
            : html`<div
            class="map vchart"
            id="vwrap"
            tabindex="0"
            aria-label="Chart. Use the arrow keys to move the selected value."
            @pointerdown=${this.vDown}
            @pointermove=${this.vMove}
            @pointerup=${this.vUp}
            @pointercancel=${this.vUp}
            @keydown=${this.vKey}
          >
            ${vpdChart(t, b, leaf, window.innerWidth >= 760, this.vheld ?? chartAxes(b, leaf))}
          </div>`}
          <div class="key">
            <span><i style="background:var(--v1)"></i>0.8 - 1.0, veg</span><span><i style="background:var(--v2)"></i>1.0 - 1.2, flower stretch and bulk</span
            ><span><i style="background:var(--v3)"></i>1.2 - 1.4, flower finish</span><span><i style="background:var(--v0)"></i>Outside Athena's ranges</span>
          </div>
        </div>
        <div class="vside">
          ${row("temperature", "Temperature °C")}${row("humidity", "Humidity %")}${row("vpd", "VPD kPa")}${dark ? noLightLine : lightRow}
          <p class="small muted">
            ${tp ? "" : "Drag on the chart or type a number here. "}Bright cells are your ideal zone. Faded cells are outside it but not critical. Dark cells are past Min or Max. Light is what your
            sensors read, not the % set on the lights, so it isn't on the chart.
          </p>
        </div>
      </div>
      <div class="issues">
        ${issues.map((i) => html`<button class="notice fix" @click=${() => this.fixIssue(i)}><span>${i.text}</span><span class="fixgo">Fix &rsaquo;</span></button>`)}
      </div>
      ${!tp && t.source === "helpers"
        ? html`<p class="small muted">${z.name}'s values on your helpers change there when you apply, and your alerts follow straight away. Low and High, and anything without a helper, are saved here.</p>`
        : nothing}
    </section>`;
  }

  /* The zone's limits as it is judged by them, day and night. */
  /* The zone's limits, a tap away from its page rather than a card on it: they're looked up now and then, where the
     readings, history and controls are what the page is opened for. */
  private viewTargets(zoneId: string): void {
    this.modal = { kind: "targets", zoneId };
  }

  /* Opening it again starts from today. */
  private openActivity(zoneId: string): void {
    this.modal = { kind: "activity", zoneId, days: [], status: "", error: "", want: null, open: {} };
    void this.loadActivity(dayWant(dayKey(Date.now() / 1000)));
  }

  private actContext(z: Zone): ActContext {
    const devices = this.stored?.devices ?? [], links = [z, parentOf(this.zones, z)].flatMap((x) => x?.automations ?? []);
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    return {
      device: (entity) => {
        const d = devices.find((x): x is Record<string, unknown> => typeof x === "object" && x !== null && (x as { entity?: unknown }).entity === entity);
        return d ? { name: str(d.name), type: str(d.type) } : undefined;
      },
      link: (entity, haName) => {
        const a = links.find((x) => (entity ? x.entity === entity : !!haName && autoName(x.entity, this.states[x.entity]) === haName));
        return a ? { name: linkName(a, this.states[a.entity]), group: a.group } : undefined;
      },
    };
  }

  private actFocus(selectors: string | string[], preventScroll = false): void {
    const at = [...[selectors].flat().map((s) => `#act-body ${s}`), "#dlg-title"].map((s) => this.shadowRoot?.querySelector(s) as HTMLElement | null);
    at.find(Boolean)?.focus({ preventScroll });
  }

  /* Asks the host for one day, or the rest of one. Only the list redraws, so the heading and chips stay put, and focus
     that was in the list moves to what took its place: the loading line, then the new day's heading or the first row
     the rest of a day added, or the retry, or the notice itself when there's nothing to retry. */
  private async loadActivity(want: ActWant): Promise<void> {
    const m = this.modal;
    if (m?.kind !== "activity") return;
    const seq = ++this.actSeq, inList = () => !!this.shadowRoot?.activeElement?.closest("#act-body");
    const had = inList();
    this.modal = { ...m, status: "loading", error: "", want };
    if (had) void this.updateComplete.then(() => this.actFocus(".act-loading", true));
    let timer: ReturnType<typeof setTimeout> | undefined;
    /* Giving up forgets the request too, or a host call that never settles leaves one more behind on each Try again. */
    const req = this.nextReq, answer = this.ask("activity", { zone: m.zoneId, start: want.start, end: want.end });
    const late = new Promise<Result>((resolve) => (timer = setTimeout(() => { this.waiting.delete(req); resolve({ type: "result", req: -1, ok: false, error: "", code: "timeout" }); }, this.activityTimeoutMs)));
    const r = await Promise.race([answer, late]);
    clearTimeout(timer);
    const now = this.modal;
    if (now?.kind !== "activity" || this.actSeq !== seq || now.zoneId !== m.zoneId) return;
    const focused = inList(), p = r.ok ? r.activity : undefined;
    if (!p) {
      this.modal = { ...now, status: "error", error: r.code ?? "" };
      if (focused) void this.updateComplete.then(() => this.actFocus(["[data-aretry]", "#act-error"]));
      return;
    }
    const page = { earliest: p.earliest, more: p.more, nextEnd: p.nextEnd };
    const days = want.rest
      ? now.days.map((d) => (d.day === want.day ? { ...d, ...page, fresh: d.entries.length, entries: [...d.entries, ...p.entries] } : d))
      : [...now.days, { day: want.day, start: want.start, end: want.end, ...page, fresh: 0, entries: p.entries }];
    this.modal = { ...now, days, status: "", error: "", want: null };
    if (focused) void this.updateComplete.then(() => this.actFocus(want.rest ? [`[data-day="${want.day}"] [data-fresh]`, `[data-day="${want.day}"] h3`] : `[data-day="${want.day}"] h3`));
  }

  private targetsTable(z: Zone) {
    const raw = this.eff(z.id), b = liveBands(raw, this.states), onHelpers = Object.values(storedLinks(raw)).some(Boolean), dark = this.noLight(z.id);
    const t = this.takes(z.id), from = t.sensor ? String(t.parent?.name ?? "") : "";
    const row = (p: Period, name: string, k: BandKey) => html`<tr><td>${name}<span class="sub">${METRIC[k].unit}</span></td>${b[p][k].map((v) => html`<td>${v === null ? "-" : v}</td>`)}</tr>`;
    const light = (p: Period) => html`<tr><td>Light<span class="sub">lx</span></td>${LIMIT_NAME.map((_, i) => html`<td>${i === LIGHT_LIMIT[p].column ? fmt("light", b[p].light) : "-"}</td>`)}</tr>`;
    const table = (p: Period, title: string) => html`<div class="tbl-wrap">
      <table class="limits">
        <thead><tr><th>${title}</th>${LIMIT_NAME.map((n) => html`<th>${n}</th>`)}</tr></thead>
        <tbody>${row(p, "Temperature", "temperature")}${row(p, "Humidity", "humidity")}${row(p, "VPD", "vpd")}${dark ? nothing : light(p)}</tbody>
      </table>
    </div>`;
    return html`${table("day", "Day")}${table("night", "Night")}
      ${dark ? html`<p class="small muted" id="t-nolight">${NO_LIGHT_LIMITS}</p>` : nothing}
      ${from
        ? html`<p class="small" id="t-shared">This zone shares a sensor with Zone: ${from}, so its targets are ${from}'s. Edit in ${from}.</p>`
        : html`<p class="small muted">
        Low to High is the ideal zone. Min and Max are critical.
        ${onHelpers
          ? "Values on your helpers are read from them, so your alerts read the same numbers. Low and High, and anything without a helper, are stored here."
          : "All stored here. They can be linked to your helpers on Targets, day and night."}
      </p>`}`;
  }

  /* The stakeholder's call (#189): on a zone's page the link is only an icon beside the name, its old line kept as the
     hover text and the name a screen reader says. Pressing it opens the other end of the link. */
  private titleWithLink(z: Zone) {
    const said = linkText(this.zones, z), to = linkedTo(this.zones, z);
    const name = html`<h1><span class="zname">${z.name}${this.stateDot(z)}</span></h1>`;
    if (!said || !to) return name;
    return html`<div class="ztitle">${name}<button class="zlink" aria-label=${said} title=${said} @click=${() => this.openLinked(to.id)}>${icon("link")}</button></div>`;
  }

  /* The button that was pressed stays on the new page pointing back, so focus goes to the heading, as the mock's does:
     a screen reader then hears which zone opened, not the same button again. */
  private openLinked(id: string): void {
    this.leaveTo("zone", id);
    void this.updateComplete.then(() => {
      if (this.screen !== "zone" || this.zoneId !== id || this.modal) return;
      const h = this.shadowRoot?.querySelector("main h1") as HTMLElement | null;
      if (h && !h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
      h?.focus({ preventScroll: true });
    });
  }

  private linkLine(z: Zone) {
    const t = linkText(this.zones, z);
    return t ? html`<p class="small muted zlinked">${t}</p>` : nothing;
  }

  private zoneRow(z: Zone) {
    const open = this.menu === z.id;
    return html`<div class="task">
      <div>
        <strong>${z.name}</strong>${stepsLeft(z).length ? html` <span class="pill warn">Not set up</span>` : nothing}
        ${z.description ? html`<p class="small">${z.description}</p>` : nothing}${this.linkLine(z)}
        <p class="small muted">
          ${z.layout ? `${z.layout.w} x ${z.layout.d} m, ${plural(z.layout.units, "unit")} in ${plural(z.layout.rows, "row")}. ` : ""}${z.sensors.filter((s) => s.placed).length}
          of ${plural(z.sensors.length, "sensor")} placed.
        </p>
      </div>
      <div class="row zacts">
        ${stepsLeft(z).length ? html`<button class="btn primary" @click=${() => this.openGuide(z.id)}>Continue setup</button>` : nothing}
        <div class="zmenu">
          <button
            class="btn burger"
            data-zmenu=${z.id}
            aria-haspopup="menu"
            aria-expanded=${open ? "true" : "false"}
            aria-controls="zmenu-${z.id}"
            aria-label="Set up ${z.name}"
            @click=${() => this.toggleMenu(z.id)}
          >
            ${icon("menu")}
          </button>
          <div class="menu drop" id="zmenu-${z.id}" role="menu" data-align="end" ?hidden=${!open}>
            <button role="menuitem" @click=${() => this.openDetails(z.id)}>Zone details</button>
            <button role="menuitem" @click=${() => this.openMapDevices(z.id)}>Device identification</button>
            <button role="menuitem" @click=${() => this.openLayoutWizard(z.id, [1, 2])}>Zone layout</button>
            <button role="menuitem" @click=${() => this.openLayoutWizard(z.id, [3])}>Device placement</button>
            <button role="menuitem" @click=${() => this.openCalibration(z.id)}>Sensor Calibration</button>
            <button role="menuitem" @click=${() => this.openSchedule(z.id)}>Targets, day and night</button>
            <button role="menuitem" @click=${() => this.openLinkAutos(z.id)}>Automations</button>
            <hr />
            <button role="menuitem" class="remove" @click=${() => this.askRemove(z.id)}>Remove zone</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  private toggleMenu(id: string): void {
    this.menu = this.menu === id ? null : id;
    if (this.menu) this.pickQ = null;
    if (this.menu) void this.updateComplete.then(() => (this.shadowRoot?.querySelector(`#zmenu-${id} [role="menuitem"]`) as HTMLElement | null)?.focus());
  }

  private setup() {
    if (this.linkw) return this.linkAutosPage(this.linkw);
    if (this.leafw) return this.calibration(this.leafw);
    if (this.sched) return this.schedulePage(this.sched);
    if (this.wiz) return this.wizard(this.wiz);
    if (this.mapw) return this.mapWizard(this.mapw);
    if (this.lay) return this.layWizard(this.lay);
    if (this.guide) return this.guideScreen(this.guide);
    const appearance = this.theme?.appearance ?? "ha";
    return html`<div>
        <h1>Setup</h1>
        <p class="muted small">Admins only. Installed, version ${__VERSION__}. Changes here are saved in Environment Control.</p>
      </div>
      ${this.questions()}
      <section class="card">
        <div class="card-head"><h2>Zones</h2>${this.addButton("Add zone")}</div>
        ${this.zones.length ? html`<div>${this.zones.map((z) => this.zoneRow(z))}</div>` : html`<p class="muted small">No zones yet.</p>`}
      </section>
      ${this.roomAlertsCard()}
      <section class="card" id="appearance">
        <div><h2>Appearance</h2><p class="small muted">${APPEARANCE_SAYS[appearance]}</p></div>
        <div class="looks" role="group" aria-label="Appearance">
          ${APPEARANCES.map(
            ([value, ico, label]) => html`<button class="look" aria-pressed=${appearance === value ? "true" : "false"} @click=${() => void this.ask("appearance", { value })}>
              ${icon(ico)}<span>${label}</span>
            </button>`,
          )}
        </div>
        <p class="small muted">Only on this device. Nothing changes in Home Assistant or in Environment Control's settings.</p>
        ${this.zones.length
          ? html`<div class="opens">
              <div><h3>History opens on</h3><p class="small muted">The graph and range each zone's History starts on. Kept with the zone, so it's the same on every device.</p></div>
              ${this.zones.map((z) => {
                const at = z.history ?? HISTORY_DEFAULT, dark = this.noLight(z.id);
                const seg = (label: string, items: [string, string][], cur: string, view: (v: string) => HistoryView) =>
                  html`<div class="seg" role="group" aria-label="${z.name}: ${label}">
                    ${items.map(([v, l]) => html`<button aria-pressed=${cur === v ? "true" : "false"} @click=${() => cur !== v && this.historyDefault(z, view(v))}>${l}</button>`)}
                  </div>`;
                return html`<div class="opens-row">
                  <strong>${z.name}</strong>
                  <div class="row segs">
                    ${seg("graph", historyMetrics(dark).map((m) => [m, METRIC[m].short]), opensOn(dark, at.metric), (v) => ({ metric: v as Metric, hours: at.hours }))}
                    ${seg("range", RANGES.map((r) => [String(r.hours), r.label]), String(at.hours), (v) => ({ metric: at.metric, hours: Number(v) }))}
                  </div>
                </div>`;
              })}
            </div>`
          : nothing}
      </section>`;
  }

  /* A dialog's buttons are its own foot, leaving first and going on second. The bar at the foot of the window is for
     pages, where many edits are made before going on. */
  private modalView() {
    const m = this.modal;
    if (!m) return nothing;
    if (m.kind === "guard") {
      const blocked = !!m.confirm && this.confirmText !== m.confirm;
      return html`<div class="modal">
        <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby=${m.more ? "dlg-text dlg-more" : "dlg-text"}>
          <h2 id="dlg-title" tabindex="-1">${m.title}</h2>
          <div class="review-scroll">
            <p class="muted" id="dlg-text">${m.text}</p>
            ${m.more ? html`<p class="muted" id="dlg-more">${m.more}</p>` : nothing}
            ${m.rows?.length
              ? html`<div class="review-list">${m.rows.map(([label, text]) => html`<div class="review-row"><strong>${label}</strong><span>${text}</span></div>`)}</div>
                  ${m.note ? html`<p class="small muted">${m.note}</p>` : nothing}`
              : nothing}
          </div>
          ${m.confirm
            ? html`<label class="field" for="dlg-confirm"
                >Type ${m.confirm} to confirm<input
                  id="dlg-confirm"
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
                  enterkeyhint="done"
                  .value=${this.confirmText}
                  @input=${(e: Event) => (this.confirmText = (e.target as HTMLInputElement).value)}
                  @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this.guardGo()}
              /></label>`
            : nothing}
          <div class="dlgfoot">
            ${m.only
              ? html`<button class="btn primary" @click=${() => this.closeModal()}>${m.go}</button>`
              : html`<button class="btn" @click=${() => this.closeModal()}>${m.keep}</button>
                  <button class="btn ${m.safe ? "primary" : "danger"}" ?disabled=${blocked} @click=${this.guardGo}>${m.go}</button>`}
          </div>
        </div>
      </div>`;
    }
    if (m.kind === "targets") {
      const z = this.zoneById(m.zoneId);
      if (!z) return nothing;
      return html`<div class="modal" @click=${(e: Event) => e.target === e.currentTarget && this.closeModal()}>
        <div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
          <h2 id="dlg-title" tabindex="-1">Targets: ${z.name}</h2>
          <div class="review-scroll">
            ${this.judged(z) ? this.targetsTable(z) : html`<p class="small muted">${z.name}'s times and limits aren't set up yet, so its readings aren't judged.</p>`}
          </div>
          <div class="dlgfoot">
            <button class="btn" @click=${() => this.closeModal()}>Close</button>
            ${this.takes(z.id).sensor
              ? html`<span class="small muted" id="t-editin">${editIn(String(this.takes(z.id).parent?.name ?? ""))}</span>`
              : html`<button class="btn primary" @click=${() => { this.closeModal(); this.openSchedule(z.id); }}>Set targets</button>`}
          </div>
        </div>
      </div>`;
    }
    if (m.kind === "activity") {
      const z = this.zoneById(m.zoneId);
      if (!z) return nothing;
      return html`<div class="modal" @click=${(e: Event) => e.target === e.currentTarget && this.closeModal()}>
        ${activityDialog({
          zoneName: z.name,
          ctx: this.actContext(z),
          nowMs: this.now,
          chip: this.actChip,
          days: m.days,
          status: m.status,
          error: m.error,
          want: m.want,
          open: m.open,
          onChip: (c) => (this.actChip = c),
          onToggle: (key) => (this.modal = { ...m, open: { ...m.open, [key]: !m.open[key] } }),
          onEarlier: () => {
            const next = earlierWant(m.days[m.days.length - 1]);
            if (next) void this.loadActivity(next);
          },
          onRetry: () => m.want && void this.loadActivity(m.want),
          onClose: () => this.closeModal(),
        })}
      </div>`;
    }
    const n = m.changes.length;
    return html`<div class="modal">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-text">
        <h2 id="dlg-title" tabindex="-1">Review changes</h2>
        <p class="muted small" id="dlg-text">${m.affects ? `${m.affects} ` : ""}Confirm each value before applying.</p>
        <div class="review-scroll">
          <div class="review-list">
            ${m.changes.map(
              (c) => html`<div class="review-row ${c.entity ? "withid" : ""}"><strong>${c.label}${c.entity ? html`<span class="dev-sub">${c.entity}</span>` : nothing}</strong><span>${c.before} <span aria-hidden="true">&rarr;</span> <b>${c.after}</b></span></div>`,
            )}
          </div>
          ${m.note ? html`<p class="small muted">${m.note}</p>` : nothing}
          ${m.error
            ? html`<div class="notice" role="alert">
                <strong>${m.refresh ? "Some changes were not applied." : "Not saved."}</strong>${m.error.split("\n").map((line) => html`<span>${line}</span>`)}
                ${m.refresh ? html`<span>Anything that went through is saved. What's left is still here to try again.</span>` : nothing}
              </div>`
            : nothing}
        </div>
        <div class="dlgfoot">
          <button class="btn" ?disabled=${m.busy} @click=${() => this.closeModal()}>Back to editing</button>
          <button class="btn primary" ?disabled=${m.busy} @click=${this.applyReview}>${m.busy ? (m.busyText ?? "Saving...") : `Apply ${plural(n, "change")}`}</button>
        </div>
      </div>
    </div>`;
  }

  render() {
    const screens: Record<Screen, () => unknown> = {
      overview: () => this.overview(),
      zone: () => this.zone(),
      devices: () => this.devicesScreen(),
      setup: () => this.setup(),
    };
    return html`<main ?inert=${!!this.modal || !!this.autos}><div class="wrap">${this.navMenu()}${screens[this.screen]()}</div></main>
      ${this.draftBar()}${this.autosDialog()}${this.modalView()}${this.toastText ? html`<div class="toast ${this.toastLeaving ? "leaving" : ""}" role="status" aria-live="polite">${this.toastText}</div>` : nothing}`;
  }
}

if (!customElements.get("ec-app")) customElements.define("ec-app", EcApp);
