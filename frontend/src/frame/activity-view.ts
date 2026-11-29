/* The Activity dialog, drawn as the design mock draws it: the heading and chips stay put and only the days scroll,
   newest first, each day under its own heading. It only draws what it's handed and calls back on a tap; main.ts holds
   what has been read and asks the host. Every name in a row comes from Home Assistant or the setup and is only ever
   bound as text. */
import { html, nothing } from "lit";
import {
  ACT_CHIPS,
  ACT_KIND,
  type ActChip,
  type ActContext,
  type ActDay,
  type ActGroup,
  type ActKind,
  type ActWant,
  actGroups,
  actIcon,
  actSub,
  actText,
  atClock,
  causeWords,
  dayHeading,
  dayWords,
  earlierWant,
  endWords,
  errorWords,
  isFinalError,
  groupText,
  loadingWords,
  unavailable,
} from "./activity";
import { type IconName, icon } from "./icons";
import type { ActEntry } from "./messages";

export interface ActivityDialogView {
  zoneName: string;
  ctx: ActContext;
  nowMs: number;
  chip: ActChip;
  days: ActDay[];
  status: "" | "loading" | "error";
  error: string;
  want: ActWant | null;
  open: Record<string, boolean>;
  onChip: (c: ActChip) => void;
  onToggle: (key: string) => void;
  onEarlier: () => void;
  onRetry: () => void;
  onClose: () => void;
}

const ic = (name: IconName, c: string) => html`<span class="ic" style="--c:${c}">${icon(name)}</span>`;
const entryIcon = (ctx: ActContext, e: ActEntry, k: ActKind) => {
  const look = actIcon(ctx, e, k);
  return ic(look.icon, look.c);
};
/* The first row a page added to a day takes focus when that page came from Earlier, so the list doesn't jump back up.
   It's the first one the chip shows, as the chip can hide the very first. */
const freshIndex = (groups: ActGroup[], day: ActDay) => (day.fresh > 0 ? groups.findIndex((g) => g.parts.some((p) => p.at >= day.fresh)) : -1);

function row(o: ActivityDialogView, g: ActGroup, fresh: boolean) {
  const e = g.e, sub = actSub(o.ctx, e);
  return html`<div class="act-row${unavailable(e) ? " unavail" : ""}" data-kind=${g.k} tabindex=${fresh ? "-1" : nothing} ?data-fresh=${fresh}>
    <span class="act-time">${atClock(e.when)}</span>${entryIcon(o.ctx, e, g.k)}
    <div><div class="act-text">${actText(o.ctx, e)}</div>${sub ? html`<div class="act-by">${sub}</div>` : nothing}</div>
  </div>`;
}

/* `key` holds a group open by its first entry's place in the day, not its place in the list, which changes with the chip. */
function groupRow(o: ActivityDialogView, g: ActGroup, key: string, fresh: boolean) {
  const open = !!o.open[key], lights = g.parts.every((p) => p.k === "lights"), allGone = g.parts.every((p) => unavailable(p.e));
  return html`<div class="act-row act-group${allGone ? " unavail" : ""}" data-kind=${lights ? "lights" : "device"} tabindex=${fresh ? "-1" : nothing} ?data-fresh=${fresh}>
    <span class="act-time">${atClock(g.e.when)}</span>${entryIcon(o.ctx, g.e, g.k)}
    <div>
      <button class="act-open" data-agroup=${key} aria-expanded=${open ? "true" : "false"} @click=${() => o.onToggle(key)}>
        <span class="act-text">${groupText(g)}</span><span class="act-chev" aria-hidden="true">${icon("down")}</span>
      </button>
      <div class="act-by">${g.e.kind === "device" ? causeWords(o.ctx, g.e.cause) : ""}</div>
      ${open
        ? html`<ul class="act-parts">
            ${g.parts.map((p) => html`<li class="act-part${unavailable(p.e) ? " unavail" : ""}">${entryIcon(o.ctx, p.e, p.k)}<span>${actText(o.ctx, p.e)}</span></li>`)}
          </ul>`
        : nothing}
    </div>
  </div>`;
}

function body(o: ActivityDialogView) {
  const last = o.days[o.days.length - 1];
  const days = o.days.map((d) => {
    const groups = actGroups(o.ctx, d.entries, o.chip), fresh = freshIndex(groups, d);
    return html`<section class="act-day" data-day=${d.day}>
      <h3 tabindex="-1">${dayHeading(d.day, o.nowMs)}</h3>
      ${groups.length
        ? html`<div class="act">${groups.map((g, i) => (g.parts.length > 1 ? groupRow(o, g, `${d.day}/${g.parts[0].at}`, i === fresh) : row(o, g, i === fresh)))}</div>`
        : html`<p class="small muted">${o.chip === "all" ? "Nothing recorded on this day." : "Nothing of this kind on this day."}</p>`}
    </section>`;
  });
  const want = o.want ? dayWords(o.want.day, o.nowMs) : "today";
  const next = earlierWant(last);
  const tail =
    o.status === "loading"
      ? html`<p class="small muted act-loading" role="status" tabindex="-1">${o.want ? loadingWords(o.want, o.nowMs) : ""}</p>`
      : o.status === "error"
        ? html`<div class="notice" role="alert" id="act-error" tabindex="-1"><span>${errorWords(o.error, want)}</span>${isFinalError(o.error) ? nothing : html`<button class="btn" data-aretry @click=${o.onRetry}>Try again</button>`}</div>`
        : !last
          ? nothing
          : next
            ? html`<button class="btn act-earlier" data-aearlier @click=${o.onEarlier}>Earlier</button>`
            : last.earliest !== null
              ? html`<p class="small muted" id="act-end">${endWords(last.earliest)}</p>`
              : nothing;
  return html`${days}${tail}`;
}

export function activityDialog(o: ActivityDialogView) {
  return html`<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
    <h2 id="dlg-title" tabindex="-1">Activity: ${o.zoneName}</h2>
    <div class="seg" role="group" aria-label="Activity type">
      ${ACT_CHIPS.map(
        (c) => html`<button data-activity=${c} aria-pressed=${c === o.chip ? "true" : "false"} @click=${() => c !== o.chip && o.onChip(c)}>${c === "all" ? "All" : ACT_KIND[c].label}</button>`,
      )}
    </div>
    <div class="review-scroll act-scroll" id="act-body">${body(o)}</div>
    <div class="dlgfoot"><button class="btn" data-aclose @click=${o.onClose}>Close</button></div>
  </div>`;
}
