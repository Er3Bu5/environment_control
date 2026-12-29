"""Activity's climate rows: when a zone's combined reading went out of its ideal zone or into critical, and back, worked
out from recorded history and judged against the limits in force at that moment.

The judgement is the panel's own, copied here so Activity and the zone's pills and dot can never disagree: which
sensors count and how they are combined (readings.ts `readSensor`, `zoneReading`), the limits a linked zone takes from
its parent (inherit.ts), a helper with no number falling back to what's stored and a Low or High a helper has passed
read at that helper (targets.ts `liveBands`), and the five states (readings.ts `bandState`). A reading counts for
STALE_S after it was recorded, as History draws it. tests/test_activity_climate.py holds the two to the same answers.

Pure: the caller hands in a reader of the recorder.
"""

from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Callable
from dataclasses import dataclass
from datetime import tzinfo
from typing import Any

from .history import STALE_S, number
from .limits import SLOTS, zone_limits

JUDGED = ("temperature", "humidity", "vpd")
LEVELS = ("critlow", "low", "ok", "high", "crithigh")
# The limit between each level and the next one up.
BETWEEN = ("min", "low", "high", "max")
METHODS = frozenset({"mean", "median", "highest", "lowest"})
# A reading can sit on a limit for an hour, crossing it on every report. A level counts once the reading has held it
# this long, and its row is timed when it entered it; shorter visits make no row and leave the level before in force.
SETTLE_S = 5 * 60
# How far back of a slice the level in force at its start is worked out from: long enough for the reading to have
# settled somewhere, so the slice before and this one agree on it.
WARM_S = 60 * 60

Rows = list[tuple[float, Any]]


@dataclass(frozen=True)
class Sensor:
    """One counted environment sensor as the panel reads it: its mapped readings and its leaf offset's sources."""

    entities: dict[str, str]
    leaf_entity: str | None
    leaf: float


@dataclass(frozen=True)
class Plan:
    """What judging one zone needs from the stored setup, taken on the event loop and used in the recorder's thread.

    `limits` and `period` are each a zone, its logged changes and the moment from which the log has all of them: the
    zone's own, or its parent's where it takes them.
    """

    sensors: tuple[Sensor, ...]
    method: str
    limits: tuple[dict[str, Any], list[dict[str, Any]], float]
    period: tuple[dict[str, Any], list[dict[str, Any]], float]
    tz: tzinfo

    def entities(self) -> list[str]:
        out = [e for s in self.sensors for k, e in s.entities.items() if k in JUDGED]
        out += [s.leaf_entity for s in self.sensors if s.leaf_entity]
        return list(dict.fromkeys(out))


def _obj(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def _env_ids(zone: dict[str, Any]) -> set[str]:
    return {s["id"] for s in _sensors_of(zone) if s.get("kind") != "soil"}


def _sensors_of(zone: dict[str, Any]) -> list[dict[str, Any]]:
    sensors = zone.get("sensors") if isinstance(zone.get("sensors"), list) else []
    return [s for s in sensors if isinstance(s, dict) and isinstance(s.get("id"), str)]


def takes(config: dict[str, Any], zone: dict[str, Any]) -> tuple[dict[str, Any] | None, bool, bool]:
    """inherit.ts `takesOf`: the zone's parent, and whether it takes the parent's limits and its day and night."""
    zones = [z for z in config.get("zones") or [] if isinstance(z, dict)]
    pid = zone.get("parent") if isinstance(zone.get("parent"), str) else ""
    parent = next((z for z in zones if z.get("id") == pid), None) if pid else None
    if parent is None:
        return None, False, False
    devices = [d for d in config.get("devices") or [] if isinstance(d, dict) and isinstance(d.get("id"), str)]
    both = [d for d in devices if isinstance(d.get("zones"), list) and {zone.get("id"), pid} <= set(d["zones"])]
    return parent, bool(_env_ids(zone) & _env_ids(parent)), any(d.get("type") == "Light" for d in both)


def judged(config: dict[str, Any], zone: dict[str, Any]) -> bool:
    """main.ts `judged`: a zone (or the parent whose limits it takes) waiting for Targets is never judged."""
    parent, sensor, _ = takes(config, zone)
    src = parent if parent is not None and sensor and isinstance(parent.get("name"), str) else zone
    step = _obj(src.get("setup")).get("targets")
    return step not in ("todo", "later")


def plan(
    config: dict[str, Any],
    zone_id: str,
    changes: Callable[[str], tuple[list[dict[str, Any]], float]],
    tz: tzinfo,
) -> Plan | None:
    """What judging the zone needs, or None where nothing of it is judged: no such zone, Targets not done, no
    environment sensor counted, or no limits for any reading judged."""
    zone = next((z for z in config.get("zones") or [] if isinstance(z, dict) and z.get("id") == zone_id), None)
    if zone is None or not judged(config, zone):
        return None
    sensors = []
    for s in _sensors_of(zone):
        entities = {k: e for k, e in _obj(s.get("entities")).items() if isinstance(e, str)}
        if s.get("kind") == "soil" or s.get("avg") is False:
            continue
        linked = s.get("leafEntity") if s.get("leafUnused") is not True else None
        sensors.append(Sensor(entities, linked if isinstance(linked, str) else None, _num(s.get("leaf")) or 0.0))
    if not sensors:
        return None
    combine = _obj(zone.get("combine")).get("env")
    parent, sensor, lights = takes(config, zone)
    by_limits = parent if parent is not None and sensor else zone
    by_period = parent if parent is not None and lights else zone
    bands = _obj(by_limits.get("bands"))
    if not any(isinstance(_obj(bands.get(p)).get(m), list) for p in ("day", "night") for m in JUDGED):
        return None
    return Plan(
        tuple(sensors),
        combine if isinstance(combine, str) and combine in METHODS else "mean",
        (by_limits, *changes(by_limits["id"])),
        (by_period, *changes(by_period["id"])),
        tz,
    )


def combine(method: str, xs: list[float]) -> float | None:
    """readings.ts `combine`."""
    if not xs:
        return None
    if method == "highest":
        return max(xs)
    if method == "lowest":
        return min(xs)
    if method == "median":
        s, n = sorted(xs), len(xs)
        return s[(n - 1) // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2
    # Left to right, as the panel adds: sum() compensates its rounding, which could land a value across a limit.
    total = 0.0
    for x in xs:
        total += x
    return total / len(xs)


# Degrees below zero at which Tetens' formula divides by nothing.
_TETENS = 237.3


def _svp(t: float) -> float:
    return 0.6108 * math.exp((17.27 * t) / (t + _TETENS))


def calc_vpd(t: float, rh: float, leaf: float) -> float | None:
    """readings.ts `readVpd`: leaf VPD by Tetens, the same sum the boards use.

    None where the formula has no answer: it divides by nothing at -237.3 C and grows past any number just below. A
    failing sensor can report such a temperature, and it is no reading rather than the end of the zone's Activity.
    """
    if min(t, t + leaf) + _TETENS <= 0:
        return None
    vpd = _svp(t + leaf) - (rh / 100) * _svp(t)
    return vpd if math.isfinite(vpd) else None


def place_low_high(b: list[float | None]) -> list[float | None]:
    """targets.ts `placeLowHigh`: a stored Low or High a helper has passed is read at that helper."""
    mn, lo, tg, hi, mx = b
    if mn is None or lo is None or hi is None or mx is None:
        return b
    lo = max(mn, min(lo, mx if tg is None else tg))
    return [mn, lo, tg, min(mx, max(hi, lo if tg is None else tg)), mx]


def band_state(band: list[float | None] | None, v: float | None) -> str | None:
    """readings.ts `bandState` for a zone whose Targets are done; None where the panel shows no data or no targets."""
    if band is None or v is None:
        return None
    mn, lo, _, hi, mx = (0 if x is None else x for x in band)
    return "critlow" if v < mn else "crithigh" if v > mx else "low" if v < lo else "high" if v > hi else "ok"


class _Cursor:
    """One entity's rows, walked forward in time."""

    def __init__(self, rows: Rows) -> None:
        self.rows, self.i = rows, -1

    def at(self, x: float) -> tuple[float, Any] | None:
        while self.i + 1 < len(self.rows) and self.rows[self.i + 1][0] <= x:
            self.i += 1
        return self.rows[self.i] if self.i >= 0 else None


class _Steps:
    """A step series as limits.py gives it, read at any moment from its first step on."""

    def __init__(self, steps: list[list[Any]]) -> None:
        self.times, self.values = [t for t, _ in steps], [v for _, v in steps]

    def at(self, x: float) -> Any:
        i = bisect_right(self.times, x) - 1
        return self.values[max(i, 0)] if self.values else None


def _fresh(row: tuple[float, Any] | None, x: float) -> float | None:
    return number(row[1]) if row is not None and x < row[0] + STALE_S else None


def levels(plan: Plan, read: Callable[[str], Rows], start: float, end: float) -> dict[str, list[tuple[Any, ...]]]:
    """Each judged metric's (from, level or None, value, band, period) over [start, end), a new item wherever any of
    them may have changed. None is a stretch the panel judges nothing in: no combined reading, no day or night, no
    limits."""
    cursors = {e: _Cursor(read(e)) for e in plan.entities()}
    zone, entries, since = plan.limits
    limits = {m: zone_limits(zone, m, entries, since, plan.tz, read, start, end) for m in JUDGED}
    if plan.period[0] is zone:
        period = limits[JUDGED[0]]["period"]
    else:
        # A metric with no limits reads nothing for them, so this works out only the parent's day and night.
        period = zone_limits(plan.period[0], "", plan.period[1], plan.period[2], plan.tz, read, start, end)["period"]
    steps = {m: {p: {s: _Steps(limits[m][p][s]) for s in SLOTS} for p in ("day", "night")} for m in JUDGED}
    day_night = _Steps(period)
    stored = _obj(zone.get("bands"))
    times = {start}
    for e in cursors.values():
        for t, state in e.rows:
            times.add(t)
            if number(state) is not None:
                times.add(t + STALE_S)
    for m in JUDGED:
        times.update(t for p in ("day", "night") for s in SLOTS for t, _ in limits[m][p][s])
    times.update(t for t, _ in period)
    out: dict[str, list[tuple[Any, ...]]] = {m: [] for m in JUDGED}
    for x in sorted(t for t in times if start <= t < end):
        values: dict[str, list[float]] = {m: [] for m in JUDGED}
        for s in plan.sensors:
            got = {k: _fresh(cursors[e].at(x), x) for k, e in s.entities.items() if k in JUDGED}
            t, h = got.get("temperature"), got.get("humidity")
            if "vpd" in s.entities:
                vpd = got.get("vpd")
            elif t is not None and h is not None:
                leaf_row = cursors[s.leaf_entity].at(x) if s.leaf_entity else None
                live = number(leaf_row[1]) if leaf_row is not None else None
                vpd = calc_vpd(t, h, s.leaf if live is None else live)
            else:
                vpd = None
            for m, v in (("temperature", t), ("humidity", h), ("vpd", vpd)):
                if v is not None:
                    values[m].append(v)
        p = day_night.at(x)
        for m in JUDGED:
            v = combine(plan.method, values[m])
            band = None
            if p in ("day", "night"):
                raw = [steps[m][p][s].at(x) for s in SLOTS]
                if any(b is not None for b in raw):
                    kept = _obj(stored.get(p)).get(m)
                    kept = kept if isinstance(kept, list) and len(kept) == len(SLOTS) else [None] * len(SLOTS)
                    # A helper with no number to give falls back to what's stored, as the panel reads it live.
                    band = place_low_high([b if b is not None else _num(kept[i]) for i, b in enumerate(raw)])
            out[m].append((x, band_state(band, v), v, band, p))
    return out


def _num(v: Any) -> float | None:
    return v if isinstance(v, int | float) and not isinstance(v, bool) else None


def crossings(metric: str, items: list[tuple[Any, ...]], end: float) -> list[dict[str, Any]]:
    """The rows for one metric's levels, oldest first.

    The level in force at the first item is where it starts, and makes no row. A stretch with no judgement is passed
    over, so a reading that stops in one level and comes back in another is a row at its return, and one that comes
    back where it was is none. A level counts once it has been held SETTLE_S, judged time only. Out of an unknown
    start, coming back to the ideal zone says nothing and is left out.
    """
    out: list[dict[str, Any]] = []
    settled = items[0][1] if items else None
    cand: list[Any] | None = None
    for i, (t, level, value, band, period) in enumerate(items):
        if level is None:
            continue
        if level == settled:
            cand = None
            continue
        if cand is None or cand[0] != level:
            cand = [level, 0.0, t, value, band, period]
        cand[1] += (items[i + 1][0] if i + 1 < len(items) else end) - t
        if cand[1] < SETTLE_S:
            continue
        new, _, when, v, b, p = cand
        if not (settled is None and new == "ok"):
            was = LEVELS.index("ok" if settled is None else settled)
            k = LEVELS.index(new)
            slot = BETWEEN[k - 1] if k > was else BETWEEN[k]
            row = {"kind": "climate", "when": when, "metric": metric, "level": new, "value": round(v, 4)}
            row.update(limit=slot, limit_value=round(0 if b[SLOTS.index(slot)] is None else b[SLOTS.index(slot)], 4))
            row["period"] = p
            out.append(row)
        settled, cand = new, None
    return out


def climate_rows(
    plan: Plan, fetch: Callable[[str, float, float], Rows], start: float, end: float, now: float
) -> list[dict[str, Any]]:
    """The climate rows from start up to end, oldest first. `fetch` reads one entity's recorded rows over a range, the
    first the state in force at its start.

    Read from WARM_S before start, for the level in force at start, to SETTLE_S plus STALE_S past end, so a level
    entered just before end is seen to hold even across a short gap; never past now, which has no readings yet.
    """
    lo, hi = start - WARM_S, min(end + SETTLE_S + STALE_S, now)
    if hi <= lo:
        return []
    found: dict[str, Rows] = {}

    def read(entity: str) -> Rows:
        if entity not in found:
            found[entity] = fetch(entity, lo, hi)
        return found[entity]

    out = []
    for metric, items in levels(plan, read, lo, hi).items():
        out += [r for r in crossings(metric, items, hi) if start <= r["when"] < end]
    out.sort(key=lambda r: r["when"])
    return out
