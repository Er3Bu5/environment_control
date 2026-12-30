"""check_frontend_safety.py passes the panel as it is and refuses each of these lines added to it."""

import base64
import hashlib
import importlib.util
import json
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


# Lines that would let a name from Home Assistant into the frame as markup.
FRAME_REFUSED = {
    "innerHTML": "this.box.innerHTML = name;",
    "a Lit property binding to innerHTML": "html`<div .innerHTML=${name}></div>`;",
    "insertAdjacentHTML": 'this.box.insertAdjacentHTML("beforeend", name);',
    "document.write": "document.write(name);",
    "DOMParser": 'new DOMParser().parseFromString(name, "text/html");',
    "a page of its own": 'page.setAttribute("srcdoc", name);',
    "unsafeHTML": 'import { unsafeHTML } from "lit/directives/unsafe-html.js";',
    "unsafeSVG": "html`<svg>${unsafeSVG(name)}</svg>`;",
    "static templates": 'import { html } from "lit/static-html.js";',
}


def _run(tmp_path: Path, monkeypatch, host: str, frame: str = "") -> int:
    # The real frame's source too: the check holds the frame to its own channel, so a tree without it fails anyway.
    src = tmp_path / "frontend" / "src"
    shutil.copytree(ROOT / "frontend" / "src", src)
    (src / "host.js").write_text(host, encoding="utf-8")
    if frame:
        (src / "frame" / "added.ts").write_text(frame, encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["check_frontend_safety.py", str(tmp_path)])
    return check.main()


def test_the_host_passes(tmp_path, monkeypatch):
    assert _run(tmp_path, monkeypatch, HOST) == 0


@pytest.mark.parametrize("line", REFUSED.values(), ids=REFUSED.keys())
def test_refused(tmp_path, monkeypatch, line):
    assert _run(tmp_path, monkeypatch, f"{HOST}\n{line}\n") == 1


@pytest.mark.parametrize("line", FRAME_REFUSED.values(), ids=FRAME_REFUSED.keys())
def test_a_line_that_writes_html_is_refused_in_the_frame(tmp_path, monkeypatch, line):
    assert _run(tmp_path, monkeypatch, HOST, frame=f"{line}\n") == 1


SCRIPT = "const a = 1 < 2; /* <!-- */ customElements.define('ec-app', App);"
COMMENT = "/* Built by frontend/build.mjs: the sandboxed frame's whole page. Version 1.0.1b1. */"
VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style>'


def _csp(script: str = SCRIPT) -> str:
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    policy = f"default-src 'none'; script-src 'sha256-{digest}'; style-src 'unsafe-inline'; font-src data:"
    return f'<meta http-equiv="Content-Security-Policy" content="{policy}">'


def _frame_js(head: str, script: str = SCRIPT) -> str:
    """A small page, held as frontend/build.mjs holds the real one."""
    page = (
        f'<!doctype html><html lang="en"><head><meta charset="utf-8">{head}</head>'
        f"<body><ec-app></ec-app><script>{script}</script></body></html>"
    )
    held = json.dumps(page).replace("</", "<\\/").replace("<!--", "<\\!--")
    return f"{COMMENT}\nexport default {held};\n"


GOOD = _frame_js(_csp() + VIEWPORT)


def test_the_page_build_writes_passes():
    assert check.built_page(GOOD) == []


def test_the_comment_is_the_one_build_writes():
    build = (ROOT / "frontend" / "build.mjs").read_text(encoding="utf-8")
    assert COMMENT.replace("1.0.1b1", "${version}") + "\\nexport default ${asJs};\\n" in build


# Each would run in Home Assistant's page, which imports frame.js.
NOT_ONE_STRING = {
    "a line before the comment": f"go();\n{GOOD}",
    "a line after the comment": GOOD.replace("*/\n", "*/\ngo();\n"),
    "a line after the export": f"{GOOD}go();\n",
    "code on the export's line": GOOD.replace(";\n", "; go();\n"),
    "code between two strings": GOOD.replace(";\n", '; go(); "";\n'),
    "a string with something added": GOOD.replace(";\n", ' + go() + "";\n'),
    "code in the comment's line": GOOD.replace("1.0.1b1", "1.0.1b1 */ go(); /*"),
    "a comment that ends early": GOOD.replace("1.0.1b1. */", "1.0.1b1. */ go();"),
    "a line break inside the string": GOOD.replace("<ec-app>", "\r<ec-app>"),
    "a string only a script reads": GOOD.replace("<ec-app>", "\\x3cec-app>"),
    "a template in place of the string": GOOD.replace('default "', "default `${go()}").replace('";\n', "`;\n"),
    "an import": GOOD.replace("export default", 'import "https://x.test/a.js"; export default'),
    "nothing exported": f"{COMMENT}\nexport const page = 1;\n",
    "an empty file": "",
}


@pytest.mark.parametrize("frame_js", NOT_ONE_STRING.values(), ids=NOT_ONE_STRING.keys())
def test_anything_beside_the_page_is_refused(frame_js):
    assert frame_js != GOOD
    assert check.built_page(frame_js) == [
        "frame.js must be build.mjs's comment and one string, with nothing else in it"
    ]


PAGES = {
    "no CSP": (_frame_js(VIEWPORT), "no-network CSP first"),
    "a CSP after the styles": (_frame_js(VIEWPORT + _csp()), "no-network CSP first"),
    "a CSP that also allows a network": (
        _frame_js(_csp().replace("font-src data:", "font-src data:; connect-src *") + VIEWPORT),
        "no-network CSP first",
    ),
    "a CSP that allows any inline script": (
        _frame_js(_csp().replace("script-src ", "script-src 'unsafe-inline' ") + VIEWPORT),
        "no-network CSP first",
    ),
    "a script in the head": (_frame_js(_csp() + "<script>go()</script>" + VIEWPORT), "only its viewport and styles"),
    "a refresh in the head": (
        _frame_js(_csp() + '<meta http-equiv="refresh" content="0;url=https://x.test">' + VIEWPORT),
        "only its viewport and styles",
    ),
    "a second script": (_frame_js(_csp() + VIEWPORT, f"{SCRIPT}</script><script>go()"), "must have one script"),
    "a hash of some other script": (_frame_js(_csp("go()") + VIEWPORT), "the script the page has"),
    "some other page": (f'{COMMENT}\nexport default "<p>";\n', "no-network CSP first"),
}


@pytest.mark.parametrize(("frame_js", "why"), PAGES.values(), ids=PAGES.keys())
def test_a_page_whose_csp_does_not_govern_it_is_refused(frame_js, why):
    assert any(why in p for p in check.built_page(frame_js))
