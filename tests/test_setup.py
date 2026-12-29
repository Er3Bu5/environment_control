"""Setting up and removing the integration, and the panel it adds."""

import copy

import pytest
from homeassistant.components.frontend import DATA_PANELS
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.environment_control.const import DOMAIN, PANEL_ELEMENT, PANEL_URL_PATH, STATIC_URL


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="Environment Control")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_setup_adds_an_admin_only_panel(hass: HomeAssistant) -> None:
    entry = await _setup(hass)
    assert entry.state is ConfigEntryState.LOADED
    panel = hass.data[DATA_PANELS][PANEL_URL_PATH]
    assert panel.require_admin is True
    custom = panel.config["_panel_custom"]
    assert custom["name"] == PANEL_ELEMENT
    assert custom["embed_iframe"] is False
    # Each release is served under its own path, so a cached frame from the last release can't load with a new host.
    assert custom["module_url"] == f"{STATIC_URL}/0.0.0/host.js"


async def test_unload_removes_the_panel_and_keeps_storage(hass: HomeAssistant, hass_storage) -> None:
    entry = await _setup(hass)
    hass_storage[DOMAIN] = {
        "version": 1,
        "minor_version": 1,
        "key": DOMAIN,
        "data": {"revision": 3, "zones": [], "devices": []},
    }
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert PANEL_URL_PATH not in hass.data[DATA_PANELS]
    assert hass_storage[DOMAIN]["data"]["revision"] == 3


ZONE, DEVICE = {"id": "tent", "name": "Tent"}, {"id": "fan", "zones": ["tent"]}


def _on_disk(data) -> dict:
    return {"version": 1, "minor_version": 1, "key": DOMAIN, "data": copy.deepcopy(data)}


@pytest.mark.parametrize(
    "data",
    [
        [],
        "setup",
        {},
        {"revision": 3, "zones": [ZONE]},
        {"revision": 3, "zones": "tent", "devices": []},
        {"revision": 3, "zones": [ZONE, "tent"], "devices": []},
        {"revision": 3, "zones": [], "devices": [None]},
    ],
    ids=str,
)
async def test_a_damaged_setup_is_said_and_never_replaced(hass: HomeAssistant, hass_storage, data) -> None:
    hass_storage[DOMAIN] = _on_disk(data)
    entry = MockConfigEntry(domain=DOMAIN, title="Environment Control")
    entry.add_to_hass(hass)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert "stored setup is damaged" in entry.reason
    assert hass_storage[DOMAIN]["data"] == data


@pytest.mark.parametrize("revision", [None, "3", True], ids=str)
async def test_a_setup_without_its_revision_is_kept_and_counts_from_0(
    hass: HomeAssistant, hass_storage, revision
) -> None:
    kept = {"zones": [ZONE], "devices": [DEVICE]}
    hass_storage[DOMAIN] = _on_disk(kept if revision is None else {**kept, "revision": revision})
    entry = await _setup(hass)
    store = entry.runtime_data
    assert store.data == {**kept, "revision": 0}
    assert (await store.async_save(0, copy.deepcopy(kept)))["revision"] == 1
    await hass.async_block_till_done()
    assert hass_storage[DOMAIN]["data"] == {**kept, "revision": 1}


async def test_setup_again_after_unload(hass: HomeAssistant) -> None:
    entry = await _setup(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert PANEL_URL_PATH in hass.data[DATA_PANELS]


async def test_config_flow_adds_one_entry_only(hass: HomeAssistant) -> None:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    again = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert again["type"] is FlowResultType.ABORT
    assert again["reason"] == "single_instance_allowed"
