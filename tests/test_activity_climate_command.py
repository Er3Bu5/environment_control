"""Activity's climate rows through the command and the real recorder: mixed in with the logbook's, and paged by the
same cursor. Made-up numbers."""

from __future__ import annotations

from datetime import timedelta

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.components.recorder.common import async_wait_recording_done

from custom_components.environment_control import activity, climate
from custom_components.environment_control.const import DOMAIN

from .test_activity_climate import LEFT, _config


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(recorder_mock, enable_custom_integrations):
    """The recorder has to start before HA does, so it comes ahead of the shared fixture here."""
    return


@pytest.fixture
async def room(hass: HomeAssistant, hass_ws_client):
    assert await async_setup_component(hass, "logbook", {})
    entry = MockConfigEntry(domain=DOMAIN, title="Environment Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    config = _config()
    config["devices"] = [{"id": "d1", "name": "Heater", "zones": ["garden"], "entity": "switch.garden_heater"}]
    await client.send_json_auto_id({"type": f"{DOMAIN}/config/save", "revision": 0, "config": config})
    assert (await client.receive_json())["success"]
    await client.close()

    async def ask(**msg):
        client = await hass_ws_client(hass)
        await client.send_json_auto_id({"type": f"{DOMAIN}/activity", **msg})
        r = await client.receive_json()
        assert r["success"], r
        return r["result"]

    return ask


async def test_climate_rows_come_through_the_command_and_page_across_a_crossing(
    room, hass, freezer, monkeypatch
) -> None:
    monkeypatch.setattr(climate, "SETTLE_S", 2)
    monkeypatch.setattr(climate, "WARM_S", 30)
    now = dt_util.utcnow().replace(microsecond=0) + timedelta(seconds=1)
    heater = "switch.garden_heater"
    steps = [[(LEFT, "22"), (heater, "off")], [(heater, "on")], [(LEFT, "27")], [(LEFT, "31")], [(LEFT, "22")]]
    times = []
    for changes in steps:
        now += timedelta(seconds=5)
        freezer.move_to(now)
        for entity, state in changes:
            hass.states.async_set(entity, state)
        await hass.async_block_till_done()
        times.append(now.timestamp())
    freezer.move_to(now + timedelta(seconds=10))
    await async_wait_recording_done(hass)
    start, end = times[0] - 60, times[-1] + 5

    whole = (await room(zone="garden", start=start, end=end))["entries"]
    climate_rows = [e for e in whole if e["kind"] == "climate"]
    assert [(e["when"], e["level"], e["value"]) for e in climate_rows] == [
        (times[4], "ok", 22),
        (times[3], "crithigh", 31),
        (times[2], "high", 27),
    ]
    assert set(climate_rows[0]) == {"kind", "when", "metric", "level", "value", "limit", "limit_value", "period"}
    assert [e["kind"] for e in whole] == ["climate", "climate", "climate", "device"]

    monkeypatch.setattr(activity, "MAX_ENTRIES", 1)
    monkeypatch.setattr(activity, "SLICE_HOURS", 4 / 3600)
    pages, page_end = [], end
    while True:
        page = await room(zone="garden", start=start, end=page_end)
        pages.append(page["entries"])
        if not page["more"]:
            break
        page_end = page["next_end"]
    assert [e for p in pages for e in p] == whole
    assert len(pages) == 4


async def test_a_climate_read_that_fails_leaves_activity_free(room, hass, monkeypatch) -> None:
    def failing(*_args):
        raise RuntimeError("the recorder went away")

    end = dt_util.utcnow().timestamp()
    monkeypatch.setattr(activity, "_climate_read", failing)
    with pytest.raises(AssertionError):
        await room(zone="garden", start=end - 3600, end=end)
    monkeypatch.undo()
    assert (await room(zone="garden", start=end - 1800, end=end))["entries"] == []
