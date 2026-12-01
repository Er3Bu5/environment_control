"""check_frontend_safety.py passes the host as it is and refuses each of these lines added to it."""

import importlib.util
import shutil
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("check_frontend_safety", ROOT / "scripts" / "check_frontend_safety.py")
assert _spec and _spec.loader
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)
HOST = (ROOT / "frontend" / "src" / "host.js").read_text(encoding="utf-8")

REFUSED = {
    "an extra service call": 'this._hass.callService("switch", "turn_on", {});',
    "a service call sent as a websocket message": (
        'this._hass.connection.sendMessagePromise({ type: "call_service", domain: "switch", service: "turn_on" });'
    ),
    "a websocket message whose type is a variable": "this._hass.connection.sendMessagePromise(message);",
    "one of the integration's own messages sent once more": (
        'this._hass.connection.sendMessagePromise({ type: "environment_control/catalog" });'
    ),
    "a service call through sendMessage": 'this._hass.connection.sendMessage({ type: "call_service" });',
    "a service call through callWS": 'this._hass.callWS({ type: "call_service" });',
    "a REST call through callApi": 'this._hass.callApi("POST", "services/switch/turn_on");',
    "a subscription to every event": "this._hass.connection.subscribeEvents(listener);",
    "a message on the raw socket": 'this._hass.connection.socket.send("{}");',
    "the login read from hass": "const token = this._hass.auth.data.access_token;",
    "a member of hass not on the list": 'this._hass.hassUrl("/api");',
    "a member of the connection not on the list": "this._hass.connection.ping();",
    "hass held in a variable": "const h = this._hass;",
    "hass held under another name": "const { _hass } = this;",
    "a fetch": 'fetch("/api/states");',
    "a websocket opened by the host": "new WebSocket(address);",
    "code imported at run time": "import(address);",
    "innerHTML": "dialog.innerHTML = name;",
    "outerHTML": "dialog.outerHTML = name;",
    "insertAdjacentHTML": 'dialog.insertAdjacentHTML("beforeend", name);',
    "document.write": "document.write(name);",
    "DOMParser": 'new DOMParser().parseFromString(name, "text/html");',
    "createContextualFragment": "document.createRange().createContextualFragment(name);",
}


def _run(tmp_path: Path, monkeypatch, host: str) -> int:
    # The real frame's source too: the check holds the frame to its own channel, so a tree without it fails anyway.
    src = tmp_path / "frontend" / "src"
    shutil.copytree(ROOT / "frontend" / "src", src)
    (src / "host.js").write_text(host, encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["check_frontend_safety.py", str(tmp_path)])
    return check.main()


def test_the_host_passes(tmp_path, monkeypatch):
    assert _run(tmp_path, monkeypatch, HOST) == 0


@pytest.mark.parametrize("line", REFUSED.values(), ids=REFUSED.keys())
def test_refused(tmp_path, monkeypatch, line):
    assert _run(tmp_path, monkeypatch, f"{HOST}\n{line}\n") == 1
