"""The backend's own checks on a setup, the same ones the mock's fake backend makes."""

import copy
import re
from types import SimpleNamespace

import pytest

from custom_components.environment_control.validation import (
    InvalidConfig,
    helper_number,
    unlink_removed_parents,
    validate_config,
)


def test_the_sample_room_is_valid(sample_config) -> None:
    validate_config({"zones": sample_config["zones"], "devices": sample_config["devices"]})


def _bad(sample_config, change):
    c = copy.deepcopy({"zones": sample_config["zones"], "devices": sample_config["devices"]})
    change(c)
    return c


def _nested(levels: int) -> dict:
    out: dict = {}
    for _ in range(levels):
        out = {"x": out}
    return out


# The mock's fake backend refuses exactly these too: the two mirror each other.
BAD_LINK_NAMES = {
    "that isn't text": 12,
    "that is null": None,
    "that is empty": "",
    "of only spaces": "   ",
    "with a space in front": " Fan",
    "with a no-break space behind": "Fan\u00a0",
    "with a byte order mark in front": "\ufeffFan",
    "too long": "x" * 101,
    "too long as JavaScript counts it": "\U0001f331" * 51,
    "with a control character": "Fan\x07",
    "with a newline": "Fan\nlights",
    "with a delete character": "Fan\x7f",
}


CASES = {
    "not zones and devices": (lambda c: c.pop("devices"), "isn't zones and devices"),
    "too many zones": (
        lambda c: c.update(zones=[{"id": f"z{i}"} for i in range(21)], devices=[]),
        "isn't zones and devices",
    ),
    "duplicate zone id": (lambda c: c["zones"].append(copy.deepcopy(c["zones"][0])), "unique slugs"),
    "zone id not a slug": (lambda c: c["zones"][0].update(id="Bad Id"), "unique slugs"),
    "device in a missing zone": (lambda c: c["devices"].append({"id": "x", "zones": ["nowhere"]}), "doesn't exist"),
    "uncontrollable entity": (
        lambda c: c["devices"].append({"id": "x", "zones": [], "entity": "lock.door"}),
        "can't control",
    ),
    "sensor reading from a lock": (
        lambda c: c["zones"][0]["sensors"][0].update(entities={"temperature": "lock.door"}),
        "isn't a sensor entity",
    ),
    "sensor reading slot that isn't a reading": (
        lambda c: c["zones"][0]["sensors"][0].update(entities={"door": "sensor.x"}),
        "isn't a sensor entity",
    ),
    "sensor of a kind the panel doesn't know": (
        lambda c: c["zones"][0]["sensors"][0].update(kind="radar"),
        "kind of sensor",
    ),
    "sensor id with odd characters": (
        lambda c: c["zones"][0]["sensors"][0].update(id="a b/c"),
        "id this panel can't use",
    ),
    "too many sensors": (
        lambda c: c["zones"][0].update(sensors=[{"id": f"s{i}"} for i in range(51)]),
        "short list",
    ),
    "offset kept here out of range": (lambda c: c["zones"][0]["sensors"][0].update(leaf=40), "outside -10 to 10"),
    "average flag that isn't a boolean": (lambda c: c["zones"][0]["sensors"][0].update(avg="yes"), "true or false"),
    "device id with odd characters": (lambda c: c["devices"][0].update(id="<b>"), "id this panel can't use"),
    "device name too long": (lambda c: c["devices"][0].update(name="x" * 101), "short text"),
    "layout too big": (lambda c: c["zones"][0]["layout"].update(w=500), "size outside"),
    "grid too small for its units": (lambda c: c["zones"][0]["layout"].update(units=99), "doesn't hold its units"),
    "unit count that isn't whole": (lambda c: c["zones"][0]["layout"].update(units=2.5), "unit count outside"),
    "label on a unit the zone doesn't have": (
        lambda c: c["zones"][0]["layout"].update(labels={"999": "GG4"}),
        "unit label",
    ),
    "label on a unit numbered oddly": (lambda c: c["zones"][0]["layout"].update(labels={"01": "GG4"}), "unit label"),
    "unit label that's too long": (lambda c: c["zones"][0]["layout"].update(labels={"1": "x" * 13}), "unit label"),
    "unit label that's blank": (lambda c: c["zones"][0]["layout"].update(labels={"1": "  "}), "unit label"),
    "unit labels that aren't by unit": (lambda c: c["zones"][0]["layout"].update(labels=["GG4"]), "unit label"),
    "sensor outside the wall": (lambda c: c["zones"][0]["sensors"][0].update(pos=[-1, 0]), "can't go"),
    "sensor off the half-steps": (lambda c: c["zones"][0]["sensors"][0].update(pos=[0.25, 0]), "can't go"),
    "soil probe in an aisle": (
        lambda c: c["zones"][0]["sensors"][0].update(kind="soil", pos=[0.5, 0]),
        "soil probe can't go",
    ),
    "height the panel doesn't know": (lambda c: c["zones"][0]["sensors"][0].update(level="roof"), "height this panel"),
    "time setting on a number helper": (
        lambda c: c["zones"][0].update(helpers={"day": "input_number.x"}),
        "time helper",
    ),
    "number setting on a time helper": (
        lambda c: c["zones"][0].update(helpers={"morning": "input_datetime.x"}),
        "number helper",
    ),
    "helper that isn't a helper": (lambda c: c["zones"][0].update(helpers={"day": "switch.x"}), "isn't a helper"),
    "unknown red light source": (lambda c: c["zones"][0].update(emersonMode="magic"), "doesn't know"),
    "red light extension out of range": (
        lambda c: c["zones"][0].update(emersonMode="fixed", emerson={"morning": 60, "daylight": 0, "evening": 0}),
        "0 to 59",
    ),
    "limits for one period only": (lambda c: c["zones"][0]["bands"].pop("night"), "day and night"),
    "limits missing a reading": (lambda c: c["zones"][0]["bands"]["day"].pop("vpd"), "temperature, humidity and VPD"),
    "four limits where five go": (
        lambda c: c["zones"][0]["bands"]["day"].update(temperature=[20, 22, 24, 26]),
        "Min, Low, Target, High and Max",
    ),
    "a limit that isn't a number": (
        lambda c: c["zones"][0]["bands"]["day"].update(humidity=[50, "60", 62, 65, 70]),
        "humidity limit outside",
    ),
    "a missing Min": (lambda c: c["zones"][0]["bands"]["night"].update(vpd=[None, 0.8, 1, 1.1, 1.2]), "vpd limit"),
    "a limit far outside": (
        lambda c: c["zones"][0]["bands"]["day"].update(temperature=[20, 22, 24, 26, 500]),
        "outside",
    ),
    "a light limit below nothing": (lambda c: c["zones"][0].update(lightLimits={"dayMin": -5}), "light limits"),
    "a light limit that isn't one": (lambda c: c["zones"][0].update(lightLimits={"noon": 5}), "light limits"),
    "unknown day and night source": (lambda c: c["zones"][0].update(periodMode="sundial"), "day and night source"),
    "times from helpers without both linked": (
        lambda c: c["zones"][0].update(periodMode="helper", helpers={"day": "input_datetime.on"}),
        "doesn't link both",
    ),
    "a time past midnight's minutes": (lambda c: c["zones"][0].update(dayAt=1440), "minutes into the day"),
    "a time that isn't whole minutes": (lambda c: c["zones"][0].update(nightAt=60.5), "minutes into the day"),
    "unknown day rule": (lambda c: c["zones"][0].update(rule="most"), "day rule"),
    "red lights from helpers without all three linked": (
        lambda c: c["zones"][0].update(emersonMode="helper", helpers={"morning": "input_number.m"}),
        "all three",
    ),
    "follows a non on/off entity": (lambda c: c["zones"][0].update(lights=["sensor.x"]), "on or off"),
    "description too long": (lambda c: c["zones"][0].update(description="x" * 201), "short text"),
    "History opening on a graph it doesn't have": (
        lambda c: c["zones"][0].update(history={"metric": "pressure", "hours": 24}),
        "History",
    ),
    "History opening on a range it doesn't have": (
        lambda c: c["zones"][0].update(history={"metric": "vpd", "hours": 48}),
        "History",
    ),
    "History opening on a range that isn't a number": (
        lambda c: c["zones"][0].update(history={"metric": "vpd", "hours": True}),
        "History",
    ),
    "History opening on something with more to it": (
        lambda c: c["zones"][0].update(history={"metric": "vpd", "hours": 24, "entity": "sensor.x"}),
        "History",
    ),
    "History opening on something that isn't a choice": (lambda c: c["zones"][0].update(history="vpd"), "History"),
    "leaf offset not a number entity": (
        lambda c: c["zones"][0].update(sensors=[{"id": "s", "leafEntity": "sensor.x"}]),
        "number entity",
    ),
    "VPD chart offset that isn't a sensor id": (lambda c: c["zones"][0].update(leafBasis="<b>"), "VPD chart"),
    "virtual device with an entity": (
        lambda c: c["zones"][0].update(virtual=[{"id": "v-tank", "name": "Tank", "pos": [0, 0], "entity": "switch.x"}]),
        "a name and a spot",
    ),
    "virtual device of an unknown type": (
        lambda c: c["zones"][0].update(virtual=[{"id": "v-tank", "name": "Tank", "pos": [0, 0], "type": "Spaceship"}]),
        "kind of virtual device",
    ),
    "virtual device off the map": (
        lambda c: c["zones"][0].update(virtual=[{"id": "v-tank", "name": "Tank", "pos": [99, 0]}]),
        "outside",
    ),
    "device placed off the half-steps": (
        lambda c: c["devices"].append(
            {"id": "x", "zones": [c["zones"][0]["id"]], "place": {c["zones"][0]["id"]: [0.3, 0]}}
        ),
        "outside",
    ),
    "device placed in a zone it isn't in": (
        lambda c: c["devices"].append({"id": "x", "zones": [], "place": {c["zones"][0]["id"]: [0, 0]}}),
        "isn't in",
    ),
    "too large": (lambda c: c["zones"][0].update(name="x" * 600_000), "too large"),
    "automation links that aren't a list": (
        lambda c: c["zones"][0].update(automations={"a1": "automation.x"}),
        "short list",
    ),
    "too many automation links": (
        lambda c: c["zones"][0].update(
            automations=[{"id": f"a{i}", "entity": f"automation.x{i}", "group": "control"} for i in range(201)]
        ),
        "short list",
    ),
    "automation link that names a service": (
        lambda c: c["zones"][0].update(
            automations=[{"id": "a1", "entity": "automation.x", "group": "control", "service": "automation.trigger"}]
        ),
        "an id, an entity, a group and a name",
    ),
    "automation link without a group": (
        lambda c: c["zones"][0].update(automations=[{"id": "a1", "entity": "automation.x"}]),
        "an id, an entity, a group and a name",
    ),
    "automation link that isn't an object": (
        lambda c: c["zones"][0].update(automations=["automation.x"]),
        "an id, an entity, a group and a name",
    ),
    "automation link with a name and something else": (
        lambda c: c["zones"][0].update(
            automations=[{"id": "a1", "entity": "automation.x", "group": "control", "name": "Fan", "icon": "mdi:fan"}]
        ),
        "an id, an entity, a group and a name",
    ),
    **{
        f"automation link name {why}": (
            lambda c, name=name: c["zones"][0].update(
                automations=[{"id": "a1", "entity": "automation.x", "group": "control", "name": name}]
            ),
            "name that isn't short text",
        )
        for why, name in BAD_LINK_NAMES.items()
    },
    "automation link id with odd characters": (
        lambda c: c["zones"][0].update(automations=[{"id": "A 1", "entity": "automation.x", "group": "control"}]),
        "unique ids",
    ),
    "two automation links with one id": (
        lambda c: c["zones"][0].update(
            automations=[
                {"id": "a1", "entity": "automation.x", "group": "control"},
                {"id": "a1", "entity": "automation.y", "group": "control"},
            ]
        ),
        "unique ids",
    ),
    "automation link to a pump": (
        lambda c: c["zones"][0].update(
            automations=[{"id": "a1", "entity": "switch.reservoir_pump", "group": "control"}]
        ),
        "isn't an automation",
    ),
    "automation link to a script": (
        lambda c: c["zones"][0].update(automations=[{"id": "a1", "entity": "script.x", "group": "control"}]),
        "isn't an automation",
    ),
    "one automation linked twice in a zone": (
        lambda c: c["zones"][0].update(
            automations=[
                {"id": "a1", "entity": "automation.x", "group": "alert_day"},
                {"id": "a2", "entity": "automation.x", "group": "failsafe"},
            ]
        ),
        "or one twice",
    ),
    "automation with a trailing newline": (
        lambda c: c["zones"][0].update(automations=[{"id": "a1", "entity": "automation.x\n", "group": "control"}]),
        "isn't an automation",
    ),
    "one automation linked twice in a zone, once with a trailing newline": (
        lambda c: c["zones"][0].update(
            automations=[
                {"id": "a1", "entity": "automation.x", "group": "alert_day"},
                {"id": "a2", "entity": "automation.x\n", "group": "failsafe"},
            ]
        ),
        "isn't an automation",
    ),
    "one automation in two zones, once with a trailing newline": (
        lambda c: (
            c["zones"][0].update(automations=[{"id": "a1", "entity": "automation.x", "group": "control"}]),
            c["zones"][1].update(automations=[{"id": "a1", "entity": "automation.x\n", "group": "control"}]),
        ),
        "isn't an automation",
    ),
    "device entity with a trailing newline": (
        lambda c: c["devices"].append({"id": "x", "zones": [], "entity": "switch.x\n"}),
        "can't control",
    ),
    "sensor reading with a trailing newline": (
        lambda c: c["zones"][0]["sensors"][0].update(entities={"temperature": "sensor.x\n"}),
        "isn't a sensor entity",
    ),
    "helper with a trailing newline": (
        lambda c: c["zones"][0].update(helpers={"day": "input_datetime.x\n"}),
        "isn't a helper",
    ),
    "alert repeat with a trailing newline": (
        lambda c: c.update(room={"alertRepeat": "input_number.x\n"}),
        "isn't a number helper",
    ),
    "zone id with a trailing newline": (lambda c: c["zones"][0].update(id=c["zones"][0]["id"] + "\n"), "unique slugs"),
    "automation in a group the panel doesn't know": (
        lambda c: c["zones"][0].update(automations=[{"id": "a1", "entity": "automation.x", "group": "other"}]),
        "group this panel doesn't know",
    ),
    "room settings that aren't settings": (lambda c: c.update(room=["input_number.x"]), "Room settings"),
    "room setting the panel doesn't have": (
        lambda c: c.update(room={"pump": "switch.reservoir_pump"}),
        "Room settings",
    ),
    "alert repeat on a time helper": (
        lambda c: c.update(room={"alertRepeat": "input_datetime.x"}),
        "isn't a number helper",
    ),
    "alert repeat on a board's number": (
        lambda c: c.update(room={"alertRepeat": "number.leaf_offset"}),
        "isn't a number helper",
    ),
    "alert repeat that isn't an entity": (lambda c: c.update(room={"alertRepeat": 15}), "isn't a number helper"),
    "sensors combined by a list": (lambda c: c["zones"][0].update(combine={"env": ["mean"]}), "combines its sensors"),
    "sensors combined by an unknown sum": (
        lambda c: c["zones"][0].update(combine={"env": "average"}),
        "combines its sensors",
    ),
    "sensors combined under an unknown class": (
        lambda c: c["zones"][0].update(combine={"air": "mean"}),
        "combines its sensors",
    ),
    "sensors combined by something that isn't by class": (
        lambda c: c["zones"][0].update(combine="mean"),
        "combines its sensors",
    ),
    "sensor name with a control character": (
        lambda c: c["zones"][0]["sensors"][0].update(name="Left\x1b[31m"),
        "short text",
    ),
    "device name with a newline": (lambda c: c["devices"][0].update(name="Fan\nHeater"), "short text"),
    "two devices with one id": (
        lambda c: c["devices"].append({"id": c["devices"][0]["id"], "zones": []}),
        "Two devices have the id",
    ),
    "a device in a zone that isn't an id": (lambda c: c["devices"][0].update(zones=[["garden"]]), "doesn't exist"),
    "lights-on helper in a group": (
        lambda c: c["zones"][0].update(helpers={"day": {"at": "input_datetime.x"}}),
        "time helper",
    ),
    "red light helper in a group": (
        lambda c: c["zones"][0].update(helpers={"morning": {"min": "input_number.x"}}),
        "number helper",
    ),
    "nested past anything the panel saves": (lambda c: c["zones"][0].update(helpers=_nested(21)), "nested too deeply"),
    "nested past what Python can walk": (lambda c: c["zones"][0].update(notes=_nested(5000)), "nested too deeply"),
    "something that isn't zones, devices or room settings": (
        lambda c: c.update(scripts=["script.x"]),
        "zones, devices and room settings",
    ),
}


@pytest.mark.parametrize("name", list(CASES))
def test_a_bad_setup_is_refused_with_why(sample_config, name) -> None:
    change, why = CASES[name]
    with pytest.raises(InvalidConfig, match=why):
        validate_config(_bad(sample_config, change))


@pytest.mark.parametrize(
    "by", [None, {}, {"env": "mean", "soil": "median"}, {"env": "highest"}, {"soil": "lowest"}], ids=str
)
def test_a_zone_can_say_how_its_sensors_combine(sample_config, by) -> None:
    sample_config["zones"][0]["combine"] = by
    validate_config({"zones": sample_config["zones"], "devices": sample_config["devices"]})


@pytest.mark.parametrize("name", [None, "", "Zelt 2 - Lüfter", " Fan ", "\U0001f331" * 100], ids=ascii)
def test_a_sensor_and_a_device_keep_the_name_home_assistant_gives(sample_config, name) -> None:
    sample_config["zones"][0]["sensors"][0]["name"] = name
    sample_config["devices"][0]["name"] = name
    validate_config({"zones": sample_config["zones"], "devices": sample_config["devices"]})


BAD_NAMES = ["Left\x1b[31m", "Fan\nHeater", "x" * 101, 12, ["Fan"]]


@pytest.mark.parametrize("name", BAD_NAMES, ids=ascii)
def test_a_name_stored_before_it_was_refused_does_not_block_a_save(sample_config, name) -> None:
    before = _bad(
        sample_config, lambda c: (c["zones"][0]["sensors"][0].update(name=name), c["devices"][0].update(name=name))
    )
    c = copy.deepcopy(before)
    c["zones"][0]["description"] = "By the door"
    c["devices"][1]["name"] = "Renamed"
    validate_config(c, before)
    # Told apart by id, never by place in the list.
    c["zones"].reverse()
    c["devices"].reverse()
    validate_config(c, before)


def test_a_sensor_shared_with_a_linked_zone_keeps_its_stored_name_there(sample_config) -> None:
    before = _room(sample_config)
    sensor = _zone(before, "veg")["sensors"][0]
    sensor["name"] = "Veg\nenvironment"
    c = copy.deepcopy(before)
    _zone(c, "nursery")["sensors"].append({**sensor, "pos": None})
    validate_config(c, before)


@pytest.mark.parametrize("before_name", ["Fan", "Fan\nheater", None], ids=ascii)
@pytest.mark.parametrize("items", ["sensors", "devices"])
def test_a_bad_name_this_save_brings_is_refused(sample_config, items, before_name) -> None:
    def listed(c):
        return c["devices"] if items == "devices" else c["zones"][0]["sensors"]

    before = _bad(sample_config, lambda c: listed(c)[0].update(name=before_name))
    # Changed on the one that has it, and the stored name put on another, new or not.
    changed = _bad(before, lambda c: listed(c)[0].update(name="Fan\nHeater"))
    moved = _bad(before, lambda c: listed(c)[1].update(name="Fan\nheater"))
    added = _bad(before, lambda c: listed(c).append({"id": "new", "zones": [], "name": "Fan\nheater"}))
    for c in (changed, moved, added):
        with pytest.raises(InvalidConfig, match="has a name that isn't short text"):
            validate_config(c, before)


@pytest.mark.parametrize(
    "before",
    [
        None,
        {},
        {"zones": None, "devices": None},
        {"zones": [None, "garden", {"id": "garden"}, {"id": "garden", "sensors": "g-left"}], "devices": "dehu"},
        {
            "zones": [{"id": "garden", "sensors": [None, "g-left", {}, {"id": ["g-left"], "name": {}}]}],
            "devices": [None],
        },
    ],
    ids=str,
)
def test_a_stored_setup_in_any_shape_excuses_no_new_name(sample_config, before) -> None:
    c = _bad(sample_config, lambda c: None)
    validate_config(c, before)
    for bad in (c["zones"][0]["sensors"][0], c["devices"][0]):
        kept, bad["name"] = bad["name"], "Fan\nHeater"
        with pytest.raises(InvalidConfig, match="has a name that isn't short text"):
            validate_config(c, before)
        bad["name"] = kept


@pytest.mark.parametrize("name", ["Exhaust", "Lüfter Nacht - Zelt 2", "x" * 100, "\U0001f331" * 50])
def test_an_automation_link_can_carry_a_short_name(sample_config, name) -> None:
    sample_config["zones"][0]["automations"] = [
        {"id": "a1", "entity": "automation.x", "group": "control", "name": name},
        {"id": "a2", "entity": "automation.y", "group": "failsafe"},
    ]
    validate_config({"zones": sample_config["zones"], "devices": sample_config["devices"]})


def test_a_boolean_is_not_a_minute(sample_config) -> None:
    c = _bad(
        sample_config,
        lambda c: c["zones"][0].update(emersonMode="fixed", emerson={"morning": True, "daylight": 0, "evening": 0}),
    )
    with pytest.raises(InvalidConfig):
        validate_config(c)


def test_a_mapping_the_panel_makes_is_valid(sample_config) -> None:
    c = copy.deepcopy({"zones": sample_config["zones"], "devices": sample_config["devices"]})
    c["zones"][0]["sensors"].append(
        {
            "id": "0123456789abcdef0123456789abcdef",
            "name": "Environment board",
            "kind": "env",
            "pos": None,
            "entities": {"temperature": "sensor.board_air_temp", "humidity": "sensor.board_humidity"},
            "leafUnused": True,
            "leaf": -1.5,
            "avg": True,
            "link": "unknown",
            "linkSource": "detected",
        }
    )
    c["zones"][0]["sensors"].append(
        {
            "id": "soilprobe01",
            "name": "Soil 1",
            "kind": "soil",
            "pos": [0, 0],
            "entities": {
                "moisture": "sensor.soil_1_vwc",
                "ec": "sensor.soil_1_pore_water_ec",
                "temperature": "sensor.soil_1_temp",
            },
            "avg": True,
        }
    )
    c["devices"].append({"id": "d-0a1b2c3d", "entity": "switch.spare_plug", "type": "Heater", "zones": ["garden"]})
    validate_config(c)


def test_a_zone_that_aims_for_no_target_stores_none(sample_config) -> None:
    c = _bad(
        sample_config, lambda c: [v.__setitem__(2, None) for p in c["zones"][0]["bands"].values() for v in p.values()]
    )
    validate_config(c)


def test_a_zone_can_say_what_its_history_opens_on(sample_config) -> None:
    sample_config["zones"][0]["history"] = {"metric": "humidity", "hours": 72}
    validate_config(sample_config)


def test_a_dehumidifier_can_leave_modes_out_of_controls(sample_config) -> None:
    sample_config["devices"].append(
        {
            "id": "d-x",
            "entity": "humidifier.x",
            "zones": [sample_config["zones"][0]["id"]],
            "hiddenModes": ["comfort", "sleep"],
        }
    )
    validate_config(sample_config)


@pytest.mark.parametrize(
    "device",
    [
        {"entity": "switch.x", "hiddenModes": ["sleep"]},
        {"entity": "humidifier.x", "hiddenModes": []},
        {"entity": "humidifier.x", "hiddenModes": "sleep"},
        {"entity": "humidifier.x", "hiddenModes": ["sleep", "sleep"]},
        {"entity": "humidifier.x", "hiddenModes": ["  "]},
        {"entity": "humidifier.x", "hiddenModes": ["x" * 41]},
        {"entity": "humidifier.x", "hiddenModes": ["sl\neep"]},
        {"entity": "humidifier.x", "hiddenModes": [5]},
        {"entity": "humidifier.x", "hiddenModes": [f"m{n}" for n in range(21)]},
        {"hiddenModes": ["sleep"]},
    ],
)
def test_hidden_modes_are_a_short_list_of_names_on_a_humidifier_only(sample_config, device) -> None:
    sample_config["devices"].append({"id": "d-x", "zones": [sample_config["zones"][0]["id"]], **device})
    with pytest.raises(InvalidConfig, match="hidden modes"):
        validate_config(sample_config)


def test_a_dehumidifier_can_have_an_extra_mode(sample_config) -> None:
    sample_config["devices"].append(
        {"id": "d-x", "entity": "humidifier.x", "zones": [sample_config["zones"][0]["id"]], "nudgeMode": "normal"}
    )
    validate_config(sample_config)


@pytest.mark.parametrize(
    "device",
    [
        {"entity": "switch.x", "nudgeMode": "normal"},
        {"entity": "humidifier.x", "nudgeMode": "  "},
        {"entity": "humidifier.x", "nudgeMode": "x" * 41},
        {"entity": "humidifier.x", "nudgeMode": "nor\nmal"},
        {"entity": "humidifier.x", "nudgeMode": 5},
        {"nudgeMode": "normal"},
    ],
)
def test_an_extra_mode_is_a_short_name_on_a_humidifier_only(sample_config, device) -> None:
    sample_config["devices"].append({"id": "d-x", "zones": [sample_config["zones"][0]["id"]], **device})
    with pytest.raises(InvalidConfig, match="extra mode"):
        validate_config(sample_config)


def test_a_unit_can_have_a_label(sample_config) -> None:
    sample_config["zones"][0]["layout"].update(labels={"1": "GG4", "2": "Plant twelve"})
    validate_config(sample_config)


def test_a_virtual_device_waits_for_its_spot(sample_config) -> None:
    """Added in Device identification, it has no spot until Device placement gives it one."""
    sample_config["zones"][0].update(
        virtual=[{"id": "v-tank", "name": "Drain tank", "type": "Tank"}, {"id": "v-lid", "name": "Lid", "pos": None}]
    )
    validate_config(sample_config)


def test_a_virtual_device_can_say_what_it_is(sample_config) -> None:
    c = _bad(
        sample_config,
        lambda c: c["zones"][0].update(virtual=[{"id": "v-tank", "name": "Drain tank", "pos": [0, 0], "type": "Tank"}]),
    )
    validate_config(c)


GROUPS = ("alert_day", "alert_night", "alert_device", "failsafe", "control")


def test_a_zone_can_link_automations_in_every_group(sample_config) -> None:
    """Only links are stored: which automation, under what id, in which group. Home Assistant keeps running them."""
    c = _bad(
        sample_config,
        lambda c: c["zones"][0].update(
            automations=[{"id": f"a{i}", "entity": f"automation.x_{g}", "group": g} for i, g in enumerate(GROUPS)]
        ),
    )
    validate_config(c)


def test_two_zones_cannot_link_one_automation(sample_config) -> None:
    """Even in different groups and under different ids: switched off for one zone it would stop in the other."""
    c = _bad(sample_config, lambda c: [z.update(automations=[]) for z in c["zones"]])
    c["zones"][0]["automations"] = [{"id": "a1", "entity": "automation.failsafe_veg_fans_auto_on", "group": "failsafe"}]
    c["zones"][2]["automations"] = [
        {"id": "a1", "entity": "automation.tent_lights_on", "group": "control"},
        {"id": "a2", "entity": "automation.failsafe_veg_fans_auto_on", "group": "alert_device"},
    ]
    with pytest.raises(InvalidConfig, match=r"^An automation can only be linked to one zone\.$"):
        validate_config(c)


def test_an_automation_can_be_linked_by_one_zone(sample_config) -> None:
    link = {"id": "a1", "entity": "automation.failsafe_veg_fans_auto_on", "group": "failsafe"}
    for zone in range(3):
        c = _bad(sample_config, lambda c: [z.update(automations=[]) for z in c["zones"]])
        c["zones"][zone]["automations"] = [dict(link)]
        validate_config(c)


def test_a_zone_can_link_no_automations(sample_config) -> None:
    validate_config(_bad(sample_config, lambda c: c["zones"][0].update(automations=[])))


@pytest.mark.parametrize("room", [{}, {"alertRepeat": "input_number.alert_repeat_window"}])
def test_the_room_can_link_the_alert_repeat_helper_or_nothing(sample_config, room) -> None:
    validate_config(_bad(sample_config, lambda c: c.update(room=room)))


# Linked zones. The sample room has Nursery linked to Veg; Veg and Garden are plain zones. The mock's fake backend
# refuses exactly these, with the same words: the two mirror each other.
def _room(sample_config):
    return copy.deepcopy({"zones": sample_config["zones"], "devices": sample_config["devices"]})


def _zone(c, zid):
    return next(z for z in c["zones"] if z["id"] == zid)


def _sensor(c, zid, sid):
    return copy.deepcopy(next(s for s in _zone(c, zid)["sensors"] if s["id"] == sid))


def _bench(c, parent, *sensors):
    """A fourth zone, as Add zone makes one."""
    z = {"id": "bench", "name": "Bench", "sensors": [_sensor(c, *s) for s in sensors]}
    for s in z["sensors"]:
        s.pop("pos", None)  # Bench has no map yet
    if parent is not None:
        z["parent"] = parent
    c["zones"].append(z)


SHARED = "A sensor can only be shared between a zone and the zones linked to it."
ONE_LINK = "Zone: Veg already has a linked zone. For now a zone can have only one."
LINK_CASES = {
    "a parent that isn't text": (
        lambda c: _zone(c, "nursery").update(parent=5),
        "nursery is linked to a zone that doesn't exist",
    ),
    "a parent that is null": (
        lambda c: _zone(c, "nursery").update(parent=None),
        "nursery is linked to a zone that doesn't exist",
    ),
    "a parent that is a list": (
        lambda c: _zone(c, "nursery").update(parent=["veg"]),
        "nursery is linked to a zone that doesn't exist",
    ),
    "a parent that doesn't exist": (
        lambda c: _zone(c, "nursery").update(parent="attic"),
        "nursery is linked to a zone that doesn't exist",
    ),
    "a zone linked to itself": (
        lambda c: _zone(c, "nursery").update(parent="nursery"),
        "nursery can't be linked to itself",
    ),
    "a zone linked to a linked zone": (
        lambda c: _bench(c, "nursery"),
        "bench is linked to a zone that is itself linked to another",
    ),
    "a plain zone linked to a linked zone": (
        lambda c: _zone(c, "garden").update(parent="nursery"),
        "garden is linked to a zone that is itself linked to another",
    ),
    "a parent becoming linked": (
        lambda c: _zone(c, "veg").update(parent="garden"),
        "veg has zones linked to it, so it can't be linked to another",
    ),
    "a sensor in two plain zones": (
        lambda c: _zone(c, "garden")["sensors"].append(_sensor(c, "veg", "v-env")),
        f"Veg environment is in Zone: Garden and Veg. {SHARED}",
    ),
    "a linked zone's sensor in an unrelated zone": (
        lambda c: _zone(c, "garden")["sensors"].append(_sensor(c, "nursery", "n-env")),
        f"Nursery environment is in Zone: Garden and Nursery. {SHARED}",
    ),
    "a sensor shared by zones linked to different parents": (
        lambda c: (
            _zone(c, "nursery")["sensors"].append(_sensor(c, "garden", "g-left")),
            _bench(c, "garden", ("garden", "g-left")),
        ),
        f"Environment left is in Zone: Garden, Nursery and Bench. {SHARED}",
    ),
    "a parent that is empty text": (
        lambda c: _zone(c, "nursery").update(parent=""),
        "nursery is linked to a zone that doesn't exist",
    ),
    "two zones linked to each other in one save": (
        lambda c: (
            _zone(c, "nursery").pop("parent"),
            _zone(c, "garden").update(parent="veg"),
            _zone(c, "veg").update(parent="garden"),
        ),
        "garden has zones linked to it, so it can't be linked to another",
    ),
    "a chain linked in one save": (
        lambda c: (
            _zone(c, "nursery").pop("parent"),
            _zone(c, "garden").update(parent="veg"),
            _zone(c, "veg").update(parent="nursery"),
        ),
        "garden is linked to a zone that is itself linked to another",
    ),
    "a second zone linked to a parent": (
        lambda c: _bench(c, "veg"),
        ONE_LINK,
    ),
    "a plain zone linked to a parent that has a linked zone": (
        lambda c: _zone(c, "garden").update(parent="veg"),
        ONE_LINK,
    ),
    "two zones linked to one parent in one save": (
        lambda c: (_zone(c, "nursery").update(parent="garden"), _bench(c, "garden")),
        "Zone: Garden already has a linked zone. For now a zone can have only one.",
    ),
    "a zone name that isn't text": (
        lambda c: _zone(c, "garden").update(name=5),
        "garden has a name that isn't short text",
    ),
    "a zone name that is too long": (
        lambda c: _zone(c, "garden").update(name="G" * 101),
        "garden has a name that isn't short text",
    ),
    "a zone name with a line break": (
        lambda c: _zone(c, "garden").update(name="Gar\nden"),
        "garden has a name that isn't short text",
    ),
    "a zone name that is only spaces": (
        lambda c: _zone(c, "garden").update(name="  "),
        "garden has a name that isn't short text",
    ),
    "one sensor listed twice in a zone": (
        lambda c: _zone(c, "garden")["sensors"].append(_sensor(c, "garden", "g-left")),
        "Environment left is in Zone: Garden twice. Take it out of Garden in Device identification, then add it back.",
    ),
    "one sensor listed twice in a linked zone that shares it": (
        lambda c: _zone(c, "nursery")["sensors"].extend([_sensor(c, "veg", "v-env"), _sensor(c, "veg", "v-env")]),
        "Veg environment is in Zone: Nursery twice. Take it out of Nursery in Device identification, then add it back.",
    ),
}


@pytest.mark.parametrize("name", list(LINK_CASES))
def test_a_bad_link_is_refused_with_why(sample_config, name) -> None:
    before = _room(sample_config)
    change, why = LINK_CASES[name]
    with pytest.raises(InvalidConfig, match=f"^{re.escape(why)}$"):
        validate_config(_bad(sample_config, change), before)


ALLOWED = {
    "a linked zone sharing its parent's sensor": lambda c: _zone(c, "nursery")["sensors"].append(
        _sensor(c, "veg", "v-env")
    ),
    "a parent taking its linked zone's sensor": lambda c: _zone(c, "veg")["sensors"].append(
        _sensor(c, "nursery", "n-env")
    ),
    "a new zone linked to a plain zone": lambda c: _bench(c, "garden", ("garden", "g-under")),
    "a zone with no parent": lambda c: _zone(c, "nursery").pop("parent"),
    "a device in unrelated zones": lambda c: c["devices"][0].update(zones=["garden", "veg", "nursery"]),
}


@pytest.mark.parametrize("name", list(ALLOWED))
def test_a_family_may_share_sensors_and_any_zones_devices(sample_config, name) -> None:
    validate_config(_bad(sample_config, ALLOWED[name]), _room(sample_config))


def test_a_first_setup_with_two_zones_linked_to_one_parent_is_refused(sample_config) -> None:
    c = _room(sample_config)
    _bench(c, "veg")
    with pytest.raises(InvalidConfig, match=f"^{re.escape(ONE_LINK)}$"):
        validate_config(c)


def test_a_stored_setup_with_two_zones_linked_to_one_parent_is_refused_whatever_the_save_changes(sample_config) -> None:
    stored = _room(sample_config)
    _bench(stored, "veg")
    renamed = copy.deepcopy(stored)
    _zone(renamed, "garden")["name"] = "Flower"
    for c in (renamed, copy.deepcopy(stored)):
        with pytest.raises(InvalidConfig, match=f"^{re.escape(ONE_LINK)}$"):
            validate_config(c, stored)


def test_a_zone_relinked_from_one_parent_to_another_is_allowed(sample_config) -> None:
    before = _room(sample_config)
    c = copy.deepcopy(before)
    _zone(c, "nursery")["parent"] = "garden"
    validate_config(c, before)
    # Veg is free again once Nursery has moved, so another zone may take its place in the same save.
    _bench(c, "veg")
    validate_config(c, before)


def test_the_sample_room_has_a_linked_zone(sample_config) -> None:
    assert _zone(sample_config, "nursery")["parent"] == "veg"
    with pytest.raises(InvalidConfig, match="nursery is linked to a zone that doesn't exist"):
        validate_config(_bad(sample_config, lambda c: c["zones"].remove(_zone(c, "veg"))))


def _sharing(sample_config):
    c = _room(sample_config)
    _zone(c, "nursery")["sensors"].append(_sensor(c, "veg", "v-env"))
    return c


def test_unlinking_a_zone_that_shares_a_sensor_names_the_sensor(sample_config) -> None:
    before = _sharing(sample_config)
    c = copy.deepcopy(before)
    del _zone(c, "nursery")["parent"]
    why = "Veg environment is in both Veg and Nursery. Take it out of Nursery before unlinking it."
    with pytest.raises(InvalidConfig, match=f"^{re.escape(why)}$"):
        validate_config(c, before)
    # Linking it elsewhere breaks the same link.
    _zone(c, "nursery")["parent"] = "garden"
    with pytest.raises(InvalidConfig, match=f"^{re.escape(why)}$"):
        validate_config(c, before)


def test_unlinking_a_zone_that_shares_nothing_is_allowed(sample_config) -> None:
    before = _room(sample_config)
    c = copy.deepcopy(before)
    del _zone(c, "nursery")["parent"]
    validate_config(c, before)
    _zone(c, "nursery")["parent"] = "garden"
    validate_config(c, before)


def test_a_sensor_shared_by_a_family_and_an_unrelated_zone_is_not_an_unlinking(sample_config) -> None:
    """The Veg and Nursery link stays: only Garden is new, so the refusal names the three zones, not an unlinking."""
    before = _sharing(sample_config)
    c = copy.deepcopy(before)
    _zone(c, "garden")["sensors"].append(_sensor(c, "veg", "v-env"))
    why = f"Veg environment is in Zone: Garden, Veg and Nursery. {SHARED}"
    with pytest.raises(InvalidConfig, match=f"^{re.escape(why)}$"):
        validate_config(c, before)


def _stored_before_the_rule(sample_config):
    """A setup saved before linked zones existed: Veg's sensor in all three zones, none of them linked."""
    c = _room(sample_config)
    del _zone(c, "nursery")["parent"]
    for zid in ("garden", "nursery"):
        _zone(c, zid)["sensors"].append(_sensor(c, "veg", "v-env"))
    return c


def _drop(c, zid, sid):
    c = copy.deepcopy(c)
    _zone(c, zid)["sensors"] = [s for s in _zone(c, zid)["sensors"] if s["id"] != sid]
    return c


def test_a_stored_share_in_three_unrelated_zones_can_be_taken_apart_one_zone_at_a_time(sample_config) -> None:
    stored = _stored_before_the_rule(sample_config)
    once = _drop(stored, "nursery", "v-env")
    validate_config(once, stored)
    validate_config(_drop(once, "garden", "v-env"), once)


def test_a_stored_share_saved_as_it_is_with_something_else_changed_is_allowed(sample_config) -> None:
    stored = _stored_before_the_rule(sample_config)
    c = copy.deepcopy(stored)
    _zone(c, "garden")["name"] = "Flower"
    validate_config(c, stored)


def test_a_stored_share_may_not_grow(sample_config) -> None:
    stored = _stored_before_the_rule(sample_config)
    c = copy.deepcopy(stored)
    _bench(c, None, ("veg", "v-env"))
    why = f"Veg environment is in Zone: Garden, Veg, Nursery and Bench. {SHARED}"
    with pytest.raises(InvalidConfig, match=f"^{re.escape(why)}$"):
        validate_config(c, stored)


def test_a_stored_share_may_not_lose_a_link_it_had(sample_config) -> None:
    """Shrinking means no zone joins and no linked pair in it comes apart: unlinking Nursery is a new illegal pair."""
    stored = _room(sample_config)
    for zid in ("garden", "nursery"):
        _zone(stored, zid)["sensors"].append(_sensor(stored, "veg", "v-env"))
    c = copy.deepcopy(stored)
    del _zone(c, "nursery")["parent"]
    why = "Veg environment is in both Veg and Nursery. Take it out of Nursery before unlinking it."
    with pytest.raises(InvalidConfig, match=f"^{re.escape(why)}$"):
        validate_config(c, stored)


def test_two_stored_illegal_pairs_can_each_be_taken_apart_on_its_own(sample_config) -> None:
    stored = _room(sample_config)
    del _zone(stored, "nursery")["parent"]
    _zone(stored, "garden")["sensors"] += [_sensor(stored, "veg", "v-env"), _sensor(stored, "nursery", "n-env")]
    validate_config(_drop(stored, "garden", "v-env"), stored)
    validate_config(_drop(stored, "nursery", "n-env"), stored)


def test_a_single_illegal_pair_can_be_taken_apart(sample_config) -> None:
    """Pins the way out that already worked before stored shares were tolerated: take the sensor out of one zone."""
    stored = _room(sample_config)
    del _zone(stored, "nursery")["parent"]
    _zone(stored, "garden")["sensors"].append(_sensor(stored, "veg", "v-env"))
    validate_config(_drop(stored, "garden", "v-env"), stored)


def test_a_zone_relinked_while_its_parent_is_removed_keeps_its_new_parent(sample_config) -> None:
    before = _room(sample_config)
    c = copy.deepcopy(before)
    c["zones"].remove(_zone(c, "veg"))
    for d in c["devices"]:
        d["zones"] = [z for z in d["zones"] if z != "veg"]
        d.get("place", {}).pop("veg", None)
    _zone(c, "nursery")["parent"] = "garden"
    out = unlink_removed_parents(before, c)
    assert _zone(out, "nursery")["parent"] == "garden"
    validate_config(out, before)


def test_a_zone_newly_linked_to_a_zone_removed_in_the_same_save_is_unlinked(sample_config) -> None:
    before = _room(sample_config)
    c = copy.deepcopy(before)
    c["zones"].remove(_zone(c, "veg"))
    for d in c["devices"]:
        d["zones"] = [z for z in d["zones"] if z != "veg"]
        d.get("place", {}).pop("veg", None)
    _zone(c, "garden")["parent"] = "veg"
    out = unlink_removed_parents(before, c)
    assert "parent" not in _zone(out, "garden") and "parent" not in _zone(out, "nursery")
    validate_config(out, before)


def test_a_bad_zone_name_is_refused_before_a_removal_message_can_carry_it(sample_config) -> None:
    before = _sharing(sample_config)
    c = copy.deepcopy(before)
    c["zones"].remove(_zone(c, "veg"))
    _zone(c, "nursery")["name"] = "Nur\nsery"
    with pytest.raises(InvalidConfig, match=r"^nursery has a name that isn't short text$"):
        unlink_removed_parents(before, c)


# Limits in order (#202). Made-up numbers. Only Min, Target and Max can sit on helpers, so a linked one is judged at
# what Home Assistant holds unless the save brings a new value.
def _tent(temperature: list, helpers: dict | None = None) -> dict:
    period = {"temperature": temperature, "humidity": [40, 50, 55, 60, 70], "vpd": [0.6, 0.8, 1.0, 1.2, 1.4]}
    z = {"id": "tent", "name": "Tent", "bands": {"day": copy.deepcopy(period), "night": copy.deepcopy(period)}}
    if helpers:
        z["helpers"] = {"bands": {"day": {"temperature": helpers}}}
    return {"zones": [z], "devices": []}


def _held(values: dict):
    return lambda e: values.get(e)


@pytest.mark.parametrize(
    ("temperature", "why"),
    [
        ([18, 17, 24, 26, 30], r"Day Temperature Low has to be between Min and Target"),
        ([18, 25, 24, 26, 30], r"Day Temperature Low has to be between Min and Target"),
        ([18, 20, 24, 23, 30], r"Day Temperature High has to be between Target and Max"),
        ([18, 20, 24, 31, 30], r"Day Temperature High has to be between Target and Max"),
        ([18, 31, None, 26, 30], r"Day Temperature Low has to be between Min and Max"),
        ([18, 22, None, 21, 30], r"Day Temperature High has to be between Low and Max"),
    ],
)
def test_limits_out_of_order_are_refused(temperature, why) -> None:
    with pytest.raises(InvalidConfig, match=r"^Zone: Tent's " + why + r"\. They run Min, Low, Target, High, Max\.$"):
        validate_config(_tent(temperature))


def test_equal_neighbours_are_allowed() -> None:
    validate_config(_tent([20, 20, 20, 20, 20]))
    validate_config(_tent([18, 24, 24, 24, 30]))
    validate_config(_tent([18, 18, None, 30, 30]))


def test_a_linked_min_is_judged_at_the_value_the_save_sends() -> None:
    """The stored Min is only the last known: the helper moved to 21 and the Low was set to it, then the stakeholder put
    Min back to 18 with a Low of 19. The panel writes 18 to the helper straight after the save."""
    before = _tent([18, 21, 24, 26, 30], {"min": "input_number.tent_day_min"})
    c = copy.deepcopy(before)
    c["zones"][0]["bands"]["day"]["temperature"][1] = 19
    validate_config(c, before, _held({"input_number.tent_day_min": 21}))
    c["zones"][0]["bands"]["day"]["temperature"][1] = 17
    with pytest.raises(InvalidConfig, match=r"Day Temperature Low has to be between Min and Target"):
        validate_config(c, before, _held({"input_number.tent_day_min": 21}))


def test_a_linked_value_the_save_brings_is_judged_instead_of_home_assistant_s() -> None:
    before = _tent([18, 20, 24, 26, 30], {"min": "input_number.tent_day_min"})
    c = copy.deepcopy(before)
    c["zones"][0]["bands"]["day"]["temperature"][:2] = [16, 17]
    validate_config(c, before, _held({"input_number.tent_day_min": 18}))


def test_a_helper_newly_linked_is_judged_at_what_it_holds() -> None:
    before = _tent([18, 20, 24, 26, 30])
    c = _tent([18, 20, 24, 26, 30], {"max": "input_number.tent_day_max"})
    with pytest.raises(InvalidConfig, match=r"Day Temperature High has to be between Target and Max"):
        validate_config(c, before, _held({"input_number.tent_day_max": 25}))
    validate_config(c, before, _held({"input_number.tent_day_max": 29}))


def test_a_helper_moved_to_another_slot_is_judged_at_what_it_holds() -> None:
    """Made-up numbers: Min moves from one helper to another, which holds 21, above the Low the save keeps."""
    before = _tent([18, 20, 24, 26, 30], {"min": "input_number.tent_day_min"})
    c = _tent([18, 20, 24, 26, 30], {"min": "input_number.tent_spare_min"})
    with pytest.raises(InvalidConfig, match=r"Day Temperature Low has to be between Min and Target"):
        validate_config(c, before, _held({"input_number.tent_day_min": 18, "input_number.tent_spare_min": 21}))


def test_a_rename_after_a_helper_drifted_still_saves() -> None:
    before = _tent([18, 20, 24, 26, 30], {"max": "input_number.tent_day_max"})
    c = copy.deepcopy(before)
    c["zones"][0]["name"] = "Big tent"
    validate_config(c, before, _held({"input_number.tent_day_max": 25}))


@pytest.mark.parametrize(
    "bands",
    [{"day": "input_number.tent_day"}, {"day": {"temperature": "input_number.tent_day_temperature"}}],
)
def test_limits_linked_in_an_unknown_shape_are_refused_in_plain_words(bands) -> None:
    c = _tent([18, 20, 24, 26, 30])
    c["zones"][0]["helpers"] = {"bands": bands}
    with pytest.raises(
        InvalidConfig,
        match=r"^tent links its limits to helpers by something other than day or night, reading and limit$",
    ):
        validate_config(c, _tent([18, 19, 24, 26, 30]), _held({}))


def test_a_stored_setup_with_limits_linked_in_an_unknown_shape_still_judges_the_next_save() -> None:
    before = _tent([18, 20, 24, 26, 30])
    before["zones"][0]["helpers"] = {"bands": {"day": "input_number.tent_day"}}
    validate_config(_tent([18, 19, 24, 26, 30]), before, _held({}))
    with pytest.raises(InvalidConfig, match=r"Day Temperature Low has to be between Min and Target"):
        validate_config(_tent([18, 17, 24, 26, 30]), before, _held({}))


@pytest.mark.parametrize("state", [None, "unavailable", "unknown", "nan", "inf", "-inf", ""])
def test_a_helper_with_no_number_to_give_holds_nothing(state) -> None:
    assert helper_number(None if state is None else SimpleNamespace(state=state)) is None
    assert helper_number(SimpleNamespace(state="21.5")) == 21.5


def test_a_newly_linked_helper_with_no_number_is_judged_at_the_value_the_save_sends() -> None:
    before = _tent([18, 20, 24, 26, 30])
    c = _tent([18, 20, 24, 26, 30], {"min": "input_number.tent_day_min"})
    validate_config(c, before, _held({}))
    c["zones"][0]["bands"]["day"]["temperature"][1] = 17
    with pytest.raises(InvalidConfig, match=r"Day Temperature Low has to be between Min and Target"):
        validate_config(c, before, _held({}))


def test_night_and_other_readings_are_judged_on_their_own_after_a_helper_drifted() -> None:
    """Made-up numbers: the day temperature Min helper moved above the stored Low; edits elsewhere are judged alone."""
    before = _tent([18, 20, 24, 26, 30], {"min": "input_number.tent_day_min"})
    drifted = _held({"input_number.tent_day_min": 22})
    c = copy.deepcopy(before)
    c["zones"][0]["bands"]["night"]["temperature"] = [16, 17, 20, 22, 24]
    c["zones"][0]["bands"]["day"]["humidity"] = [42, 50, 55, 60, 70]
    validate_config(c, before, drifted)
    c["zones"][0]["bands"]["night"]["temperature"] = [16, 21, 20, 22, 24]
    with pytest.raises(InvalidConfig, match=r"^Zone: Tent's Night Temperature Low has to be between Min and Target\."):
        validate_config(c, before, drifted)
