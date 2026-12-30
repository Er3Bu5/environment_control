"""The panel's setup, kept in HA's own storage.

Writes are atomic, so a power cut mid-save leaves the previous setup whole. Every save carries the revision it was based
on, and a save from a stale copy is refused rather than merged, so one open panel can't silently undo another's change.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import CHANGES_STORAGE_KEY, CHANGES_STORAGE_VERSION, STORAGE_KEY, STORAGE_VERSION
from .leaf_links import check_leaf_links
from .limits import check_revision, clean_log, record_changes
from .validation import helper_number, unlink_removed_parents, validate_config

_LOGGER = logging.getLogger(__name__)


# History reads at once. They share four database threads with Home Assistant's own history and logbook, and Activity
# reads on one, so two leaves one free; a read past them waits its turn.
MAX_HISTORY_READS = 2


class RevisionConflict(Exception):
    """The save was based on a setup that has since changed."""


def _readable(stored: Any) -> dict[str, Any]:
    """The setup as read from disk, where a hand edit or a bad restore can have left it in any shape.

    A revision only counts saves, so one that is missing starts again at 0 and the setup is kept. Without its zones and
    devices there is no setup to show, and the integration doesn't start: the next save of an empty one in its place
    would write over what may still be mended.
    """
    if not isinstance(stored, dict) or not all(
        isinstance(stored.get(k), list) and all(isinstance(x, dict) for x in stored[k]) for k in ("zones", "devices")
    ):
        raise ConfigEntryError(
            f"The stored setup is damaged, so it was left as it is. Restore .storage/{STORAGE_KEY} from a backup, "
            "or move that file away to start with no zones."
        )
    revision = stored.get("revision")
    if isinstance(revision, int) and not isinstance(revision, bool):
        return stored
    _LOGGER.warning("The stored setup had no usable revision, so it starts again at 0; its zones and devices are kept")
    return {**stored, "revision": 0}


class ConfigStore:
    """Holds the setup in memory and on disk."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY, atomic_writes=True)
        self.data: dict[str, Any] = {"revision": 0, "zones": [], "devices": []}
        self._changes: Store[dict[str, Any]] = Store(
            hass, CHANGES_STORAGE_VERSION, CHANGES_STORAGE_KEY, atomic_writes=True
        )
        self.changes: dict[str, Any] = {"since": {}, "entries": []}
        self.started = dt_util.utcnow().timestamp()
        # The write to disk yields, and self.data moves on only after it, so without this a second save at the same
        # revision could pass the check and be judged against the setup the first save replaces, losing the first.
        self._saving = asyncio.Lock()
        self.history_reads = asyncio.Semaphore(MAX_HISTORY_READS)

    async def async_load(self) -> None:
        """Read what's stored. A first install has nothing, and starts with no zones."""
        stored = await self._store.async_load()
        if stored is not None:
            self.data = _readable(stored)
        # A setup saved before the log existed has none; its zones are known from now, when this code started.
        self.started = dt_util.utcnow().timestamp()
        # An unreadable log costs its history, never the setup.
        try:
            raw = await self._changes.async_load()
        except Exception:
            _LOGGER.warning("The limits change log could not be read, so it starts again empty", exc_info=True)
            raw = None
        loaded = clean_log(raw, self.started)
        self.changes = check_revision(loaded, self.data, self.started)
        if self.changes != loaded and (raw is not None or self.changes["since"]):
            try:
                await self._changes.async_save(self.changes)
            except Exception:
                _LOGGER.warning("The limits change log could not be written", exc_info=True)

    async def async_save(self, revision: int, config: dict[str, Any]) -> dict[str, Any]:
        """Check the setup and its revision, then write it with the revision moved on."""
        async with self._saving:
            if revision != self.data["revision"]:
                raise RevisionConflict
            config = unlink_removed_parents(self.data, config)
            validate_config(config, self.data, lambda e: helper_number(self._hass.states.get(e)))
            # A new offset link decides what a calibration can write, so it is checked against HA's registry too.
            check_leaf_links(self._hass, self.data, config)
            nxt = {**config, "revision": self.data["revision"] + 1}
            before = self.data
            await self._store.async_save(nxt)
            self.data = nxt
            # Written after the setup, so a crash between the two loses a change from the log rather than logging
            # one that was never saved. The setup is saved by now, so nothing in the log may fail the save.
            # A log write that fails leaves the log a revision behind on disk, which the next load notices.
            now = dt_util.utcnow().timestamp()
            try:
                changes = record_changes(self.changes, before, nxt, now, self.started)
                self.changes = {**changes, "revision": nxt["revision"]}
                await self._changes.async_save(self.changes)
            except Exception:
                _LOGGER.warning("The limits change log could not record a save", exc_info=True)
                self.changes = check_revision(self.changes, nxt, now)
            return nxt

    def zone_changes(self, zone_id: str) -> tuple[list[dict[str, Any]], float]:
        """One zone's logged changes, oldest first, and the moment from which the log has all of them."""
        since = self.changes["since"].get(zone_id, self.started)
        # An entry from before `since` is true but has a gap after it, so stepping to it would draw a later value early.
        return [e for e in self.changes["entries"] if e["zone"] == zone_id and e["t"] >= since], since
