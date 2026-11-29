"""The history command's `limits`, against HA's own recorder: limits and day and night as they were over the range."""

import copy
from datetime import timedelta
from unittest.mock import AsyncMock, Mock

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

from custom_components.environment_control import store as store_module
from custom_components.environment_control.const import DOMAIN
from custom_components.environment_control.limits import clock_periods, merge


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(recorder_mock, enable_custom_integrations):
    """The recorder has to start before HA does, so it comes ahead of the shared fixture here."""
    return


H = timedelta(hours=1)
CHANGES = f"{DOMAIN}.changes"
ZONE = {
    "id": "garden",
    "name": "Garden",
    "sensors": [{"id": "s1", "name": "Left", "kind": "env", "entities": {"temperature": "sensor.left_temp"}}],
    "bands": {
        "day": {"temperature": [20, 22, 24, 26, 28], "humidity": [50, 55, 60, 65, 70], "vpd": [1, 1, 1, 1, 1]},
        "night": {"temperature": [16, 18, 20, 22, 24], "humidity": [50, 55, 60, 65, 70], "vpd": [1, 1, 1, 1, 1]},
    },
    "helpers": {"bands": {"day": {"temperature": {"max": "input_number.day_max"}}}},
    "periodMode": "fixed",
    "dayAt": 360,
    "nightAt": 1080,
}


def _room(**over):
    return {"zones": [{**copy.deepcopy(ZONE), **over}], "devices": []}


async def _start(hass):
    """The store, set up at whatever time the test has frozen. A panel login can't be made in the past, so saves
    made earlier go straight to the store, and the panel connects once the clock is back at now."""
    entry = MockConfigEntry(domain=DOMAIN, title="Environment Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


def _stored(key, data, version=1):
    return {"version": version, "minor_version": 1, "key": key, "data": data}


def _high(room, value):
    room["zones"][0]["bands"]["day"]["temperature"][3] = value
    return room


async def _save(store, revision, config):
    # A copy, as a save over the websocket would be: the store keeps what it's given.
    await store.async_save(revision, copy.deepcopy(config))


async def _history(client, **msg):
    msg = {"entities": ["sensor.left_temp"], "hours": 24, "buckets": 24, **msg}
    await client.send_json_auto_id({"type": f"{DOMAIN}/history", **msg})
    return await client.receive_json()


async def _set(hass, freezer, at, entity, state):
    freezer.move_to(at)
    hass.states.async_set(entity, state)
    await hass.async_block_till_done()


@pytest.fixture
def now():
    return dt_util.utcnow().replace(microsecond=0)


async def test_a_helper_max_changed_twice_steps_twice_and_carries_through_unavailable(
    hass: HomeAssistant, hass_ws_client, freezer, now
) -> None:
    freezer.move_to(now - 30 * H)
    store = await _start(hass)
    await _save(store, 0, _room())
    await _set(hass, freezer, now - 26 * H, "input_number.day_max", "28")
    await _set(hass, freezer, now - 10 * H, "input_number.day_max", "29")
    await _set(hass, freezer, now - 8 * H, "input_number.day_max", "unavailable")
    await _set(hass, freezer, now - 6 * H, "input_number.day_max", "29")
    await _set(hass, freezer, now - 2 * H, "input_number.day_max", "30")
    freezer.move_to(now)
    await async_wait_recording_done(hass)
    client = await hass_ws_client(hass)

    r = await _history(client, zone="garden", metric="temperature")
    assert r["success"], r
    limits, start = r["result"]["limits"], r["result"]["start"]
    day_max = limits["day"]["max"]
    assert [v for _, v in day_max] == [28.0, 29.0, 30.0]
    assert [t for t, _ in day_max] == pytest.approx(
        [start, (now - 10 * H).timestamp(), (now - 2 * H).timestamp()], abs=1
    )
    assert limits["day"]["high"] == [[start, 26]] and limits["night"]["target"] == [[start, 20]]
    assert limits["known_from"] is None


async def test_two_saves_step_a_stored_limit_and_a_switch_to_a_helper_is_stitched(
    hass: HomeAssistant, hass_ws_client, freezer, now
) -> None:
    # The zone is made 6 hours ago, so a 24 hour range knows its stored values only from then.
    freezer.move_to(now - 6 * H)
    store = await _start(hass)
    await _save(store, 0, _room())
    await _set(hass, freezer, now - 5 * H, "input_number.day_min", "19")
    freezer.move_to(now - 3 * H)
    room = _room()
    room["zones"][0]["bands"]["day"]["temperature"] = [20, 22, 24, 27, 28]
    room["zones"][0]["helpers"]["bands"]["day"]["temperature"]["min"] = "input_number.day_min"
    await _save(store, 1, room)
    await _set(hass, freezer, now - 2 * H, "input_number.day_min", "21")
    freezer.move_to(now - H)
    room["zones"][0]["bands"]["day"]["temperature"] = [20, 22, 24, 25, 28]
    await _save(store, 2, room)
    freezer.move_to(now)
    await async_wait_recording_done(hass)
    client = await hass_ws_client(hass)

    r = await _history(client, zone="garden", metric="temperature")
    assert r["success"], r
    limits, start = r["result"]["limits"], r["result"]["start"]
    t = [(now - k * H).timestamp() for k in (3, 2, 1)]
    assert limits["day"]["high"] == [[start, 26], [t[0], 27], [t[2], 25]]
    assert limits["day"]["min"] == [[start, 20], [t[0], 19.0], [pytest.approx(t[1], abs=1), 21.0]]
    assert limits["known_from"] == (now - 6 * H).timestamp()


async def test_a_setup_saved_before_the_log_holds_its_current_values_for_the_whole_range(
    hass: HomeAssistant, hass_ws_client, hass_storage, freezer, now
) -> None:
    freezer.move_to(now)
    hass_storage[DOMAIN] = {"version": 1, "minor_version": 1, "key": DOMAIN, "data": {**_room(), "revision": 4}}
    await _start(hass)
    client = await hass_ws_client(hass)
    r = await _history(client, zone="garden", metric="temperature")
    assert r["success"], r
    limits = r["result"]["limits"]
    assert limits["night"]["max"] == [[r["result"]["start"], 24]]
    # Known only from when this code started, which is the range's end: every stored value is assumed throughout.
    assert limits["known_from"] == r["result"]["end"]


async def test_the_period_follows_its_time_helpers_as_they_were(
    hass: HomeAssistant, hass_ws_client, freezer, now
) -> None:
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to(now - 30 * H)
    store = await _start(hass)
    room = _room(periodMode="helper")
    room["zones"][0]["helpers"].update(day="input_datetime.on", night="input_datetime.off")
    await _save(store, 0, room)
    await _set(hass, freezer, now - 29 * H, "input_datetime.on", "06:00:00")
    await _set(hass, freezer, now - 29 * H, "input_datetime.off", "18:00:00")
    await _set(hass, freezer, now - 12 * H, "input_datetime.off", "20:00:00")
    freezer.move_to(now)
    await async_wait_recording_done(hass)
    client = await hass_ws_client(hass)

    r = await _history(client, zone="garden", metric="humidity")
    assert r["success"], r
    start, end = r["result"]["start"], r["result"]["end"]
    changed = (now - 12 * H).timestamp()
    want = merge(clock_periods([(start, 360, 1080), (changed, 360, 1200)], start, end, dt_util.UTC))
    period = r["result"]["limits"]["period"]
    assert [p for _, p in period] == [p for _, p in want]
    assert [t for t, _ in period] == pytest.approx([t for t, _ in want], abs=1)


async def test_the_readings_are_what_they_were_without_limits(
    hass: HomeAssistant, hass_ws_client, freezer, now
) -> None:
    freezer.move_to(now - 2 * H)
    store = await _start(hass)
    await _save(store, 0, _room())
    for i in range(30):
        await _set(hass, freezer, now - 2 * H + i * timedelta(minutes=3), "sensor.left_temp", str(20 + i % 3))
    freezer.move_to(now)
    await async_wait_recording_done(hass)
    client = await hass_ws_client(hass)
    plain = await _history(client, hours=4, buckets=12)
    with_limits = await _history(client, hours=4, buckets=12, zone="garden", metric="vpd")
    assert plain["success"] and with_limits["success"]
    assert "limits" not in plain["result"]
    rest = {k: v for k, v in with_limits["result"].items() if k != "limits"}
    assert rest == plain["result"]


@pytest.mark.parametrize(
    ("msg", "code"),
    [
        ({"zone": "kitchen", "metric": "temperature"}, "not_found"),
        ({"zone": "garden", "metric": "pressure"}, "invalid_format"),
        ({"zone": "garden"}, "invalid_format"),
        ({"zone": "garden", "metric": "temperature", "entities": ["sensor.kitchen_temp"]}, "unauthorized"),
    ],
)
async def test_limits_are_only_for_a_zone_in_the_setup(hass: HomeAssistant, hass_ws_client, msg, code) -> None:
    await _save(await _start(hass), 0, _room())
    r = await _history(await hass_ws_client(hass), **msg)
    assert not r["success"]
    assert r["error"]["code"] == code


async def test_limits_are_for_admins_only(hass: HomeAssistant, hass_ws_client, hass_read_only_access_token) -> None:
    await _save(await _start(hass), 0, _room())
    client = await hass_ws_client(hass, hass_read_only_access_token)
    r = await _history(client, zone="garden", metric="temperature")
    assert not r["success"]
    assert r["error"]["code"] == "unauthorized"


@pytest.mark.parametrize(
    "log",
    [
        {"since": {}, "entries": ["x"]},
        {"since": {}, "entries": [{"zone": "garden", "what": "day.temperature.high", "old": None, "new": None}]},
        {"since": {"garden": "soon"}, "entries": []},
        {"since": ["garden"], "entries": {"t": 1}},
    ],
    ids=["entry-not-a-dict", "entry-without-a-time", "since-not-a-number", "parts-not-a-dict-or-list"],
)
async def test_a_log_of_the_wrong_shape_never_stops_a_save_or_a_history_answer(
    hass: HomeAssistant, hass_ws_client, hass_storage, freezer, now, log
) -> None:
    freezer.move_to(now - 2 * H)
    hass_storage[DOMAIN] = _stored(DOMAIN, {**_room(), "revision": 1})
    hass_storage[CHANGES] = _stored(CHANGES, log)
    store = await _start(hass)
    await _save(store, 1, _high(_room(), 27))
    assert hass_storage[DOMAIN]["data"]["revision"] == 2
    freezer.move_to(now)
    r = await _history(await hass_ws_client(hass), zone="garden", metric="temperature")
    assert r["success"], r
    # What the log held is unusable, so the zone is known from the load, and the save after it is logged.
    t = (now - 2 * H).timestamp()
    assert r["result"]["limits"]["day"]["high"] == [[r["result"]["start"], 26], [t, 27]]
    assert r["result"]["limits"]["known_from"] == t


async def test_the_log_has_its_own_storage_version_so_a_setup_migration_cannot_break_it(
    hass: HomeAssistant, hass_storage, monkeypatch, now
) -> None:
    monkeypatch.setattr(store_module, "STORAGE_VERSION", 2)
    hass_storage[DOMAIN] = _stored(DOMAIN, {**_room(), "revision": 1}, version=2)
    entry = {"t": (now - 3 * H).timestamp(), "zone": "garden", "what": "day.temperature.high", "old": {"value": 25}}
    entry["new"] = {"value": 26}
    since = (now - 5 * H).timestamp()
    hass_storage[CHANGES] = _stored(CHANGES, {"revision": 1, "since": {"garden": since}, "entries": [entry]})
    store = await _start(hass)
    assert store.zone_changes("garden") == ([entry], since)


async def test_a_log_stored_at_a_version_this_code_cannot_read_loads_as_empty(
    hass: HomeAssistant, hass_storage, freezer, now
) -> None:
    freezer.move_to(now)
    hass_storage[DOMAIN] = _stored(DOMAIN, {**_room(), "revision": 1})
    entry = {"t": (now - 3 * H).timestamp(), "zone": "garden", "what": "day.temperature.high", "old": None, "new": None}
    hass_storage[CHANGES] = _stored(CHANGES, {"revision": 1, "since": {}, "entries": [entry]}, version=99)
    store = await _start(hass)
    assert store.zone_changes("garden") == ([], now.timestamp())
    await _save(store, 1, _high(_room(), 27))
    assert hass_storage[DOMAIN]["data"]["revision"] == 2


@pytest.mark.parametrize("fault", ["building-the-log", "writing-the-log"])
async def test_a_fault_in_the_log_never_fails_a_save(
    hass: HomeAssistant, hass_ws_client, hass_storage, monkeypatch, fault
) -> None:
    store = await _start(hass)
    if fault == "building-the-log":
        monkeypatch.setattr(store_module, "record_changes", Mock(side_effect=ValueError))
    else:
        monkeypatch.setattr(store._changes, "async_save", AsyncMock(side_effect=OSError))
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/config/save", "revision": 0, "config": _room()})
    r = await client.receive_json()
    assert r["success"], r
    assert r["result"]["revision"] == 1
    assert hass_storage[DOMAIN]["data"]["revision"] == 1


async def test_a_log_a_save_behind_the_setup_is_known_only_from_the_load(
    hass: HomeAssistant, hass_ws_client, hass_storage, freezer, now
) -> None:
    # Day High 26 was saved as 27 twenty hours ago (logged), then as 28 ten hours ago with the log's write lost.
    entry = {"t": (now - 20 * H).timestamp(), "zone": "garden", "what": "day.temperature.high"}
    entry |= {"old": {"value": 26}, "new": {"value": 27}}
    hass_storage[DOMAIN] = _stored(DOMAIN, {**_high(_room(), 28), "revision": 3})
    log = {"revision": 2, "since": {"garden": (now - 30 * H).timestamp()}, "entries": [entry]}
    hass_storage[CHANGES] = _stored(CHANGES, log)
    freezer.move_to(now - 2 * H)
    await _start(hass)
    freezer.move_to(now)
    r = await _history(await hass_ws_client(hass), zone="garden", metric="temperature")
    assert r["success"], r
    limits = r["result"]["limits"]
    # Not 26 then 28 from twenty hours ago: 27 never shows and 28 would be drawn ten hours early.
    assert limits["day"]["high"] == [[r["result"]["start"], 28]]
    assert limits["known_from"] == (now - 2 * H).timestamp()


async def test_a_save_the_log_missed_is_found_at_the_next_load(
    hass: HomeAssistant, hass_ws_client, monkeypatch, freezer, now
) -> None:
    freezer.move_to(now - 30 * H)
    store = await _start(hass)
    await _save(store, 0, _room())
    freezer.move_to(now - 10 * H)
    monkeypatch.setattr(store._changes, "async_save", AsyncMock(side_effect=OSError))
    await _save(store, 1, _high(_room(), 27))
    freezer.move_to(now - 2 * H)
    assert await hass.config_entries.async_reload(hass.config_entries.async_entries(DOMAIN)[0].entry_id)
    await hass.async_block_till_done()
    freezer.move_to(now)
    r = await _history(await hass_ws_client(hass), zone="garden", metric="temperature")
    assert r["success"], r
    assert r["result"]["limits"]["day"]["high"] == [[r["result"]["start"], 27]]
    assert r["result"]["limits"]["known_from"] == (now - 2 * H).timestamp()


async def test_a_zone_not_saved_since_the_log_began_stays_known_from_the_first_load(
    hass: HomeAssistant, hass_ws_client, hass_storage, freezer, now
) -> None:
    # HA restarts for every update, so a zone set up once and left alone would otherwise be known only from the last.
    hass_storage[DOMAIN] = _stored(DOMAIN, {**_room(), "revision": 4})
    freezer.move_to(now - 4 * H)
    await _start(hass)
    freezer.move_to(now - 2 * H)
    assert await hass.config_entries.async_reload(hass.config_entries.async_entries(DOMAIN)[0].entry_id)
    await hass.async_block_till_done()
    freezer.move_to(now)
    r = await _history(await hass_ws_client(hass), zone="garden", metric="temperature")
    assert r["success"], r
    assert r["result"]["limits"]["known_from"] == (now - 4 * H).timestamp()


async def test_the_log_survives_a_restart_and_the_restart_does_not_move_since(
    hass: HomeAssistant, hass_ws_client, freezer, now
) -> None:
    freezer.move_to(now - 6 * H)
    store = await _start(hass)
    await _save(store, 0, _room())
    freezer.move_to(now - 3 * H)
    await _save(store, 1, _high(_room(), 27))
    freezer.move_to(now - H)
    assert await hass.config_entries.async_reload(hass.config_entries.async_entries(DOMAIN)[0].entry_id)
    await hass.async_block_till_done()
    freezer.move_to(now)
    r = await _history(await hass_ws_client(hass), zone="garden", metric="temperature")
    assert r["success"], r
    assert r["result"]["limits"]["day"]["high"] == [[r["result"]["start"], 26], [(now - 3 * H).timestamp(), 27]]
    assert r["result"]["limits"]["known_from"] == (now - 6 * H).timestamp()
