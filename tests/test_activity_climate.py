"""Activity's climate rows: a zone's combined reading going out of its ideal zone or into critical, and back, judged
against its limits as they were. Made-up numbers throughout."""

from __future__ import annotations

import copy
import json
from datetime import UTC
from pathlib import Path

import pytest

from custom_components.environment_control import climate

# 08:00 UTC.
T0 = 1_800_000_000.0
MIN = 60
LEFT, RIGHT, LEFT_RH = "sensor.left_temp", "sensor.right_temp", "sensor.left_rh"
GARDEN = {
    "id": "garden",
    "name": "Garden",
    # Day all day, unless a test sets times.
    "dayAt": 0,
    "nightAt": 0,
    "bands": {
        "day": {
            "temperature": [18, 20, None, 26, 30],
            "humidity": [40, 50, None, 70, 80],
            "vpd": [0.4, 0.8, None, 1.2, 1.6],
        },
        "night": {
            "temperature": [14, 16, None, 18, 24],
            "humidity": [40, 50, None, 70, 80],
            "vpd": [0.2, 0.4, None, 1.0, 1.4],
        },
    },
    "sensors": [{"id": "s1", "name": "Left", "kind": "env", "entities": {"temperature": LEFT}}],
}


def _config(**over):
    zone = copy.deepcopy(GARDEN) | over
    return {"zones": [zone], "devices": []}


def _plan(config, entries=(), since=T0 - 24 * 3600):
    return climate.plan(config, "garden", lambda _zone: (list(entries), since), UTC)


def _held(rows, t0, t1, value, every=10):
    """A board reporting `value` every `every` seconds from t0 up to t1."""
    t = t0
    while t < t1:
        rows.append((t, str(value)))
        t += every
    return rows


def _fetch(found):
    """The recorder as `recorded` reads it: the state in force at the start timed at the start, then each row."""

    def fetch(entity, lo, hi):
        rows = sorted(found.get(entity, []))
        before = [r for r in rows if r[0] <= lo]
        return ([(lo, before[-1][1])] if before else []) + [r for r in rows if lo < r[0] <= hi]

    return fetch


def _rows(plan, found, start, end):
    got = climate.climate_rows(plan, _fetch(found), start, end, now=end + 24 * 3600)
    return [(r["when"], r["metric"], r["level"], r["value"], r["limit"], r["limit_value"], r["period"]) for r in got]


def test_each_crossing_out_of_the_ideal_zone_into_critical_and_back_is_one_row() -> None:
    rows: list = []
    path = [22, 27, 31, 27, 22, 19, 17, 19, 22]
    for i, v in enumerate(path):
        _held(rows, T0 + i * 10 * MIN, T0 + (i + 1) * 10 * MIN, v)
    got = _rows(_plan(_config()), {LEFT: rows}, T0, T0 + 2 * 3600)
    at = [T0 + i * 10 * MIN for i in range(1, len(path))]
    assert got == [
        (at[0], "temperature", "high", 27, "high", 26, "day"),
        (at[1], "temperature", "crithigh", 31, "max", 30, "day"),
        (at[2], "temperature", "high", 27, "max", 30, "day"),
        (at[3], "temperature", "ok", 22, "high", 26, "day"),
        (at[4], "temperature", "low", 19, "low", 20, "day"),
        (at[5], "temperature", "critlow", 17, "min", 18, "day"),
        (at[6], "temperature", "low", 19, "min", 18, "day"),
        (at[7], "temperature", "ok", 22, "low", 20, "day"),
    ]


def test_a_reading_is_judged_against_the_limit_in_force_when_it_changed_mid_day() -> None:
    # High was 24 until 08:30, then 26 (now). The reading held 25 throughout: high, then back in the ideal zone.
    change = {"t": T0 + 30 * MIN, "zone": "garden", "what": "day.temperature.high"}
    change |= {"old": {"value": 24}, "new": {"value": 26}}
    found = {LEFT: _held([], T0 - 2 * 3600, T0 + 3600, 25)}
    got = _rows(_plan(_config(), [change]), found, T0, T0 + 3600)
    assert got == [(T0 + 30 * MIN, "temperature", "ok", 25, "high", 26, "day")]
    # Judged against today's limits alone, the same reading would never have left the ideal zone.
    assert _rows(_plan(_config()), found, T0, T0 + 3600) == []


def test_lights_off_judges_the_same_reading_against_the_night_limits() -> None:
    # Lights on 06:00, off 18:00 UTC: 19 is ideal by day, above the ideal zone by night.
    config = _config(dayAt=6 * 60, nightAt=18 * 60)
    off = T0 + 10 * 3600
    found = {LEFT: _held([], off - 2 * 3600, off + 3600, 19)}
    got = _rows(_plan(config), found, off - 3600, off + 3600)
    assert got == [(off, "temperature", "high", 19, "high", 18, "night")]


def test_a_reading_that_stops_is_judged_again_only_when_it_returns() -> None:
    rows = _held([], T0, T0 + 20 * MIN, 22)
    rows.append((T0 + 20 * MIN, "unavailable"))
    _held(rows, T0 + 50 * MIN, T0 + 60 * MIN, 27)
    # Then silent past the stale rule, which counts the same as unavailable.
    _held(rows, T0 + 90 * MIN, T0 + 100 * MIN, 27.5)
    got = _rows(_plan(_config()), {LEFT: rows}, T0, T0 + 2 * 3600)
    assert got == [(T0 + 50 * MIN, "temperature", "high", 27, "high", 26, "day")]


def test_a_reading_wobbling_on_a_limit_makes_no_rows_until_it_holds() -> None:
    rows = _held([], T0 - 20 * MIN, T0, 22)
    for i in range(360):
        rows.append((T0 + i * 10, "26.1" if i % 2 else "25.9"))
    held = T0 + 3600
    _held(rows, held, held + 20 * MIN, 26.1)
    got = _rows(_plan(_config()), {LEFT: rows}, T0 - 30 * MIN, held + 30 * MIN)
    assert got == [(held - 10, "temperature", "high", 26.1, "high", 26, "day")]


def test_the_combined_reading_follows_the_panel_with_a_dead_sensor_left_out() -> None:
    config = _config()
    zone = config["zones"][0]
    zone["sensors"].append({"id": "s2", "name": "Right", "kind": "env", "entities": {"temperature": RIGHT}})
    zone["sensors"].append({"id": "s3", "name": "Spare", "kind": "env", "entities": {"temperature": "sensor.spare"}})
    zone["sensors"][2]["avg"] = False
    found = {
        LEFT: _held([], T0 - 3600, T0 + 3600, 25),
        RIGHT: [*_held([], T0 - 3600, T0 + 20 * MIN, 28), (T0 + 20 * MIN, "unavailable")],
        "sensor.spare": _held([], T0 - 3600, T0 + 3600, 10),
    }
    # The mean of 25 and 28 is above the ideal zone; once Right drops out, Left alone is back in it.
    assert _rows(_plan(config), found, T0, T0 + 3600) == [(T0 + 20 * MIN, "temperature", "ok", 25, "high", 26, "day")]
    zone["combine"] = {"env": "lowest"}
    assert _rows(_plan(config), found, T0, T0 + 3600) == []


def test_vpd_is_worked_out_from_temperature_humidity_and_the_leaf_offset_as_the_panel_does() -> None:
    config = _config()
    zone = config["zones"][0]
    zone["sensors"][0]["entities"]["humidity"] = LEFT_RH
    zone["sensors"][0] |= {"leafEntity": "number.left_leaf", "leaf": -1.0}
    found = {
        LEFT: _held([], T0 - 3600, T0 + 3600, 25),
        LEFT_RH: _held([], T0 - 3600, T0 + 3600, 60),
        # The board's offset holds until it is unavailable, then the stored one stands in.
        "number.left_leaf": [(T0 - 3600, "0"), (T0 + 20 * MIN, "unavailable")],
    }
    got = [r for r in _rows(_plan(config), found, T0, T0 + 3600) if r[1] == "vpd"]
    assert got == [(T0 + 20 * MIN, "vpd", "ok", round(climate.calc_vpd(25, 60, -1.0), 4), "high", 1.2, "day")]
    assert round(climate.calc_vpd(25, 60, 0), 4) > 1.2


@pytest.mark.parametrize("glitch", ["-237.3", "-240", "1.7e308"])
def test_a_temperature_vpd_has_no_answer_for_is_no_vpd_reading(glitch) -> None:
    config = _config()
    config["zones"][0]["sensors"][0]["entities"]["humidity"] = LEFT_RH
    found = {
        LEFT: [
            *_held([], T0 - 3600, T0 + 20 * MIN, 25),
            *_held([], T0 + 20 * MIN, T0 + 30 * MIN, glitch),
            *_held([], T0 + 30 * MIN, T0 + 3600, 25),
        ],
        LEFT_RH: _held([], T0 - 3600, T0 + 3600, 65),
    }
    # The temperature is still judged, out and back; VPD has nothing to judge until the sensor recovers.
    got = [(r[0], r[1]) for r in _rows(_plan(config), found, T0, T0 + 3600)]
    assert got == [(T0 + 20 * MIN, "temperature"), (T0 + 30 * MIN, "temperature")]


def test_a_temperature_too_large_for_the_vpd_sum_gives_no_vpd() -> None:
    # Checked directly: in a zone's Activity, a sum that isn't a number and no reading at all both leave no row.
    assert climate.calc_vpd(1.7e308, 50, 0) is None


@pytest.mark.parametrize("combine", [["mean"], {"by": "mean"}, 3, "average", None])
def test_a_way_to_combine_the_panel_does_not_know_is_the_average(combine) -> None:
    assert _plan(_config(combine={"env": combine})).method == "mean"


def test_nothing_is_judged_before_targets_are_done_or_without_a_counted_sensor() -> None:
    assert _plan(_config(setup={"targets": "todo"})) is None
    assert _plan(_config(setup={"targets": "done"})) is not None
    assert _plan(_config(sensors=[{"id": "s1", "name": "Left", "kind": "env", "entities": {}, "avg": False}])) is None


def test_a_linked_zone_sharing_a_sensor_is_judged_by_its_parents_limits() -> None:
    config = _config()
    veg = {"id": "veg", "name": "Veg", "parent": "garden", "sensors": copy.deepcopy(GARDEN["sensors"]), "bands": {}}
    config["zones"].append(veg)
    asked = []
    got = climate.plan(config, "veg", lambda z: asked.append(z) or ([], 0.0), UTC)
    assert got is not None and got.limits[0]["id"] == "garden" and got.period[0]["id"] == "veg"
    assert asked == ["garden", "veg"]


CASES = json.loads((Path(__file__).parent / "judgement-cases.json").read_text())


@pytest.mark.parametrize("case", CASES["combine"])
def test_combine_gives_the_panels_answers(case) -> None:
    assert climate.combine(case["method"], case["xs"]) == case["expected"]


@pytest.mark.parametrize("case", CASES["bandState"])
def test_the_judgement_gives_the_panels_answers(case) -> None:
    assert (climate.band_state(case["band"], case["v"]) or "dead") == case["expected"]


@pytest.mark.parametrize("case", CASES["calcVpd"])
def test_vpd_gives_the_panels_answers(case) -> None:
    got = climate.calc_vpd(case["t"], case["rh"], case["leaf"])
    assert got == (None if case["expected"] is None else pytest.approx(case["expected"], abs=1e-12))
