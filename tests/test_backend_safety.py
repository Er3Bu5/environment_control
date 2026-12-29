"""check_backend_safety.py passes the integration as it is and refuses each of these shapes."""

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("check_backend_safety", ROOT / "scripts" / "check_backend_safety.py")
assert _spec and _spec.loader
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)

# Each is the body of `async def probe(hass, entry, task, integration)`.
REFUSED = {
    "a service call through a variable": "services = hass.services\nawait services.async_call('switch', 'turn_on')",
    "a state set through a variable": "states = hass.states\nstates.async_set('sensor.x', '1')",
    "a service call by getattr": "await getattr(hass.services, 'async_call')('switch', 'turn_on')",
    "a getattr by a name built at run time": "getattr(task, 'can' + 'cel')()",
    "a service call from the service helper": (
        "from homeassistant.helpers import service\nawait service.async_call_from_config(hass, {})"
    ),
    "an event fired": "hass.bus.async_fire('x')",
    "a service call on hass under another name": "def run(h):\n    h.services.call('switch', 'turn_on')",
    "hass held in a variable": "h = hass",
    "a registry write": (
        "from homeassistant.helpers import entity_registry as er\ner.async_get(hass).async_update_entity('sensor.x')"
    ),
    "an import by name at run time": "import importlib\nimportlib.import_module('socket')",
    "a builtin import by name": "__import__('socket')",
    "a process from os": "from os import popen\npopen('true')",
    "an asyncio subprocess by name": "from asyncio import create_subprocess_exec\nawait create_subprocess_exec('true')",
    "an asyncio subprocess through the module": "import asyncio\nawait asyncio.create_subprocess_shell('true')",
    "an asyncio stream": "import asyncio\nawait asyncio.open_connection('x.test', 443)",
    "a connection from a task's event loop": "await task.get_loop().create_connection(object, 'x.test', 443)",
    "a connection from hass's event loop": "await hass.loop.create_connection(object, 'x.test', 443)",
    "a private attribute of something else": "import asyncio\nlock = asyncio.Lock()\nlock._loop",
    "an HTTP client session": (
        "from homeassistant.helpers.aiohttp_client import async_create_clientsession\nasync_create_clientsession(hass)"
    ),
    "an httpx client": "from homeassistant.helpers.httpx_client import get_async_client\nget_async_client(hass)",
    "a file opened on a config path": "open(hass.config.path('secrets.yaml'))",
    "a path read on a config path": "from pathlib import Path\nPath(hass.config.path('.storage/auth')).read_text()",
    "a path read from beside the panel's folder": "(FRONTEND_DIR / '..' / 'x').read_text()",
    "a path read that Home Assistant handed back": "integration.file_path.read_text()",
    "a static path to another folder": "StaticPathConfig('/x', '/config', True)",
    "every config entry's data": "[e.data for e in hass.config_entries.async_entries()]",
    "another integration's loaded config entries": "hass.config_entries.async_loaded_entries('mqtt')",
    "a config entry's options": "entry.options",
    "another integration's storage": "Store(hass, 1, 'auth')",
    "the storage key redefined": "STORAGE_KEY = 'auth'",
    "another integration's objects in hass.data": "hass.data['mqtt']",
    "a builtin through a function's globals": "probe.__globals__['__builtins__']",
    "a builtin through a generator's frame": "(x for x in ()).gi_frame.f_builtins['open']",
    "a module reached through another module": "import json\njson.codecs.open('x')",
    "a module object passed on": "import asyncio\nloop_module = asyncio",
    "eval": "eval('1')",
    "setattr": "setattr(task, 'name', 'x')",
    "an import from outside the integration": "from ..other_integration import x",
    "an import of a package not on the list": "import socket",
}


def _probe(tmp_path: Path, body: str) -> list[str]:
    lines = "\n".join(f"    {line}" for line in body.splitlines())
    f = tmp_path / "probe.py"
    f.write_text(f"async def probe(hass, entry, task, integration):\n{lines}\n", encoding="utf-8")
    return check.check_file(f)


def test_the_integration_passes():
    pkg = ROOT / "custom_components" / "environment_control"
    assert [p for f in sorted(pkg.rglob("*.py")) for p in check.check_file(f)] == []


def test_a_state_read_passes(tmp_path):
    """The wrapper itself is allowed, so each shape below is refused for its own lines."""
    assert _probe(tmp_path, "hass.states.get('sensor.x')") == []


@pytest.mark.parametrize("body", REFUSED.values(), ids=REFUSED.keys())
def test_refused(tmp_path, body):
    assert _probe(tmp_path, body)
