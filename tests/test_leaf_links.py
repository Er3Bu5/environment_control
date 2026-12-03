"""The guard on the calibration write: a new offset link is a °C number on the device its sensor's readings are on."""

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.environment_control.const import DOMAIN


@pytest.fixture
async def loaded(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Environment Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


@pytest.fixture
def boards(hass: HomeAssistant) -> dict[str, str]:
    """Two boards, each with a temperature reading and an offset number in °C, plus a number on the first that isn't in
    °C."""
    esphome = MockConfigEntry(domain="esphome")
    esphome.add_to_hass(hass)
    devices, entities, out = dr.async_get(hass), er.async_get(hass), {}
    for name in ("left", "right"):
        device = devices.async_get_or_create(
            config_entry_id=esphome.entry_id, identifiers={("esphome", name)}, name=name
        )
        number = entities.async_get_or_create("number", "esphome", f"{name}-offset", device_id=device.id)
        hass.states.async_set(number.entity_id, "-1.0", {"unit_of_measurement": "°C", "min": -5, "max": 2, "step": 0.1})
        reading = entities.async_get_or_create("sensor", "esphome", f"{name}-temperature", device_id=device.id)
        out[name], out[f"{name}_offset"], out[f"{name}_reading"] = device.id, number.entity_id, reading.entity_id
    brightness = entities.async_get_or_create("number", "esphome", "left-brightness", device_id=out["left"])
    hass.states.async_set(brightness.entity_id, "50", {"unit_of_measurement": "%"})
    out["left_brightness"] = brightness.entity_id
    switch = entities.async_get_or_create("switch", "esphome", "left-relay", device_id=out["left"])
    out["left_switch"] = switch.entity_id
    return out


def _sensor(sensor: str, leaf: str, *readings: str) -> dict:
    entities = dict(zip(("temperature", "humidity"), readings, strict=False))
    return {"id": sensor, "name": "Left", "entities": entities, "leafEntity": leaf}


def _zone(sensor: str, leaf: str, *readings: str) -> dict:
    return {"zones": [{"id": "garden", "name": "Garden", "sensors": [_sensor(sensor, leaf, *readings)]}], "devices": []}


async def _save(client, revision: int, config: dict) -> dict:
    await client.send_json_auto_id({"type": f"{DOMAIN}/config/save", "revision": revision, "config": config})
    return await client.receive_json()


async def test_a_board_s_own_offset_in_celsius_links(hass, loaded, boards, hass_ws_client) -> None:
    r = await _save(await hass_ws_client(hass), 0, _zone(boards["left"], boards["left_offset"], boards["left_reading"]))
    assert r["success"], r


@pytest.mark.parametrize(
    ("leaf", "why"),
    [
        ("right_offset", "isn't on the same device"),
        ("left_brightness", "isn't in °C"),
        ("left_switch", "isn't a number entity"),
        ("number.not_in_ha", "isn't a number entity"),
    ],
)
async def test_any_other_link_is_refused(hass, loaded, boards, hass_ws_client, leaf, why) -> None:
    config = _zone(boards["left"], boards.get(leaf, leaf), boards["left_reading"])
    r = await _save(await hass_ws_client(hass), 0, config)
    assert not r["success"]
    assert r["error"]["code"] == "invalid_config"
    assert why in r["error"]["message"]


async def test_a_link_already_stored_stays_without_being_checked_again(hass, loaded, boards, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    assert (await _save(client, 0, _zone(boards["left"], boards["left_offset"], boards["left_reading"])))["success"]
    er.async_get(hass).async_remove(boards["left_offset"])
    r = await _save(client, 1, _zone(boards["left"], boards["left_offset"], boards["left_reading"]))
    assert r["success"], r


async def test_an_offset_kept_here_needs_no_entity(hass, loaded, boards, hass_ws_client) -> None:
    config = _zone(boards["left"], boards["right_offset"])
    config["zones"][0]["sensors"][0].update(leafUnused=True, leaf=-1.5)
    r = await _save(await hass_ws_client(hass), 0, config)
    assert r["success"], r


@pytest.fixture
def boiler(hass: HomeAssistant) -> dict[str, str]:
    """A device of another integration with a writable °C number and no readings, as a heating setpoint might be."""
    other = MockConfigEntry(domain="heating")
    other.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=other.entry_id, identifiers={("heating", "boiler")}, name="Boiler"
    )
    number = er.async_get(hass).async_get_or_create("number", "heating", "flow-setpoint", device_id=device.id)
    hass.states.async_set(number.entity_id, "40", {"unit_of_measurement": "°C", "min": 20, "max": 80, "step": 1})
    return {"device": device.id, "setpoint": number.entity_id}


@pytest.mark.parametrize(
    ("readings", "why"),
    [
        ((), "can't hold the offset of a sensor with no readings. Map its readings in Device identification first"),
        (("right_reading",), "isn't on the same device as that sensor's readings"),
        (("left_reading", "right_reading"), "isn't on the same device as that sensor's readings"),
        (("sensor.not_in_ha",), "isn't on the same device as that sensor's readings"),
    ],
)
async def test_an_offset_is_linked_only_on_the_device_its_sensor_s_readings_are_on(
    hass, loaded, boards, hass_ws_client, readings, why
) -> None:
    config = _zone(boards["left"], boards["left_offset"], *(boards.get(e, e) for e in readings))
    r = await _save(await hass_ws_client(hass), 0, config)
    assert not r["success"]
    assert r["error"] == {"code": "invalid_config", "message": f"{boards['left_offset']} {why}"}


async def test_a_number_on_a_device_the_setup_names_as_a_sensor_with_no_readings_is_refused(
    hass, loaded, boiler, hass_ws_client
) -> None:
    r = await _save(await hass_ws_client(hass), 0, _zone(boiler["device"], boiler["setpoint"]))
    assert not r["success"]
    assert "with no readings" in r["error"]["message"]


async def test_a_number_on_a_device_the_setup_names_as_a_sensor_is_refused_with_readings_from_elsewhere(
    hass, loaded, boards, boiler, hass_ws_client
) -> None:
    r = await _save(await hass_ws_client(hass), 0, _zone(boiler["device"], boiler["setpoint"], boards["left_reading"]))
    assert not r["success"]
    assert "isn't on the same device as that sensor's readings" in r["error"]["message"]


async def test_each_zone_s_link_of_a_shared_sensor_is_checked(hass, loaded, boards, hass_ws_client) -> None:
    """A zone and its linked zone each list the shared sensor. The host writes the link it finds first, so a stored
    link on the second can't vouch for a new one on the first."""
    client = await hass_ws_client(hass)
    config = _zone(boards["left"], boards["left_offset"], boards["left_reading"])
    assert (await _save(client, 0, config))["success"]
    tent = {"id": "tent", "name": "Tent", "parent": "garden", "sensors": [config["zones"][0]["sensors"][0]]}
    moved = _sensor(boards["left"], boards["right_offset"], boards["left_reading"])
    garden = {**config["zones"][0], "sensors": [moved]}
    r = await _save(client, 1, {"zones": [garden, tent], "devices": []})
    assert not r["success"]
    assert r["error"]["message"] == f"{boards['right_offset']} isn't on the same device as that sensor's readings"


async def test_a_stored_setup_that_breaks_the_rules_loads_and_the_next_save_says_what_to_fix(
    hass, hass_storage, boards, hass_ws_client
) -> None:
    """Stored before these rules: a link on a sensor with no readings, and a sensor listed twice in its zone."""
    left = _sensor(boards["left"], boards["left_offset"])
    stored = {"revision": 3, "zones": [{"id": "garden", "name": "Garden", "sensors": [left, left]}], "devices": []}
    hass_storage[DOMAIN] = {"version": 1, "minor_version": 1, "key": DOMAIN, "data": stored}
    entry = MockConfigEntry(domain=DOMAIN, title="Environment Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/config"})
    assert (await client.receive_json())["result"] == stored
    described = {**stored["zones"][0], "description": "Flower"}
    r = await _save(client, 3, {"zones": [described], "devices": []})
    assert r["error"]["message"] == (
        "Left is in Zone: Garden twice. Take it out of Garden in Device identification, then add it back."
    )
    # Listed once, its link is the one already stored, so it stays; linking it anew is held to the rule.
    once = {**described, "sensors": [left]}
    assert (await _save(client, 3, {"zones": [once], "devices": []}))["success"]
    moved = {**once, "sensors": [_sensor(boards["left"], boards["right_offset"])]}
    r = await _save(client, 4, {"zones": [moved], "devices": []})
    assert "with no readings" in r["error"]["message"]


async def test_a_save_judges_a_linked_limit_at_the_value_it_sends(hass, loaded, hass_ws_client) -> None:
    """Made-up numbers: the helper moved from 18 to 21 and the Low was set to it; the stakeholder then puts Min back to
    18 with a Low of 19, which the panel writes to the helper straight after the save."""
    period = {"temperature": [18, 21, 24, 26, 30], "humidity": [40, 50, 55, 60, 70], "vpd": [0.6, 0.8, 1.0, 1.2, 1.4]}
    zone = {"id": "tent", "name": "Tent", "bands": {"day": period, "night": period}}
    zone["helpers"] = {"bands": {"day": {"temperature": {"min": "input_number.tent_day_min"}}}}
    client = await hass_ws_client(hass)
    hass.states.async_set("input_number.tent_day_min", "21.0")
    assert (await _save(client, 0, {"zones": [zone], "devices": []}))["success"]
    zone["bands"] = {"day": {**period, "temperature": [18, 19, 24, 26, 30]}, "night": period}
    r = await _save(client, 1, {"zones": [zone], "devices": []})
    assert r["success"], r


async def test_a_save_judges_a_newly_linked_limit_at_the_helper_s_state(hass, loaded, hass_ws_client) -> None:
    """Made-up numbers: the save links Min to a helper holding 21, above the Low it keeps, and never writes it."""
    period = {"temperature": [18, 20, 24, 26, 30], "humidity": [40, 50, 55, 60, 70], "vpd": [0.6, 0.8, 1.0, 1.2, 1.4]}
    zone = {"id": "tent", "name": "Tent", "bands": {"day": period, "night": period}}
    client = await hass_ws_client(hass)
    assert (await _save(client, 0, {"zones": [zone], "devices": []}))["success"]
    hass.states.async_set("input_number.tent_day_min", "21.0")
    zone["helpers"] = {"bands": {"day": {"temperature": {"min": "input_number.tent_day_min"}}}}
    r = await _save(client, 1, {"zones": [zone], "devices": []})
    assert not r["success"] and "Low has to be between Min and Target" in r["error"]["message"]
