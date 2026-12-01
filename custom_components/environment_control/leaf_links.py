"""Which number entity a sensor's leaf temperature offset lives on: the backend's guard on the calibration write.

The panel's host writes a sensor's offset to the number entity the setup links it to, so the link decides what a
calibration can change. A compromised frame could otherwise save a link that points a calibration at some other
number entity. So a link a save adds or changes must be a number entity, in degrees Celsius, on the same Home Assistant
device as every one of the sensor's own readings (a sensor's id is its HA device id). The sensor's id alone can't show
that, as the setup names it, so a sensor with no readings can't hold a link at all. Links already stored stay as they
are: the registry can change under them, and the host checks again before each write.
"""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .validation import InvalidConfig

CELSIUS = ("°C", "℃")


def _links(config: dict[str, Any]) -> list[tuple[str, str, list[str]]]:
    """Every sensor's linked offset entity where it is in use, with the sensor's id and readings.

    Every one, not one per id: a sensor shared by a zone and its linked zone is stored once in each, and the host
    writes whichever it finds first, so each is checked.
    """
    out = []
    for z in config.get("zones") or []:
        for s in (z.get("sensors") or []) if isinstance(z, dict) else []:
            if isinstance(s, dict) and isinstance(s.get("leafEntity"), str) and not s.get("leafUnused"):
                readings = s.get("entities") if isinstance(s.get("entities"), dict) else {}
                out.append((str(s.get("id")), s["leafEntity"], [e for e in readings.values() if isinstance(e, str)]))
    return out


def check_leaf_links(hass: HomeAssistant, stored: dict[str, Any], config: dict[str, Any]) -> None:
    """Raise InvalidConfig for a new or changed offset link that isn't a °C number on its sensor's readings' device."""
    before, registry = {(sensor, entity) for sensor, entity, _ in _links(stored)}, er.async_get(hass)
    for sensor, entity, readings in _links(config):
        if (sensor, entity) in before:
            continue
        entry = registry.async_get(entity)
        if entry is None or entry.domain != "number":
            raise InvalidConfig(f"{entity} isn't a number entity in Home Assistant, so it can't hold an offset")
        if not readings:
            raise InvalidConfig(
                f"{entity} can't hold the offset of a sensor with no readings. Map its readings in Device "
                "identification first"
            )
        on = {r.device_id if (r := registry.async_get(e)) else None for e in readings}
        if entry.device_id is None or entry.device_id != sensor or on != {entry.device_id}:
            raise InvalidConfig(f"{entity} isn't on the same device as that sensor's readings")
        state = hass.states.get(entity)
        unit = (state.attributes.get("unit_of_measurement") if state else None) or entry.unit_of_measurement
        if unit not in CELSIUS:
            raise InvalidConfig(f"{entity} isn't in °C, so it isn't a leaf temperature offset")
