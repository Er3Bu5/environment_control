"""The browser side keeps its sandbox: what the frame can do, and what only the host may do.

- The host's frame is sandboxed with allow-scripts and nothing else, and allow-same-origin appears nowhere shipped.
- The host reaches Home Assistant only through what it is listed to take from hass: callService, as often as the
  write table below allows (calibration, settings, devices, automations), and sendMessagePromise, only with the
  integration's own message types, each as often as listed. HA's other ways in (callWS, callApi, sendMessage,
  subscriptions, the raw socket) and the browser's network calls appear nowhere in it.
- The host writes no HTML from strings: its dialogs live in HA's own page, which has no CSP and holds the login.
- The host accepts exactly the frame messages listed below, so each new path into the host is added on purpose.
- The host posts to the frame's window once, the init that hands over their channel, and everything else on that
  channel; it watches the frame's loads, so a page that replaces the built one is stopped. The frame says only its ready
  on the host's window, and everything else on the channel.
- The frame's source has no network, no eval and no service calls, and writes no HTML from strings, which could bring in
  a link or a page of its own even where no script runs.
- The built frame.js is one comment and one string, the page, and nothing that runs in HA's page, where it's imported.
- The built frame carries the no-network CSP ahead of anything it governs, and the one script it allows by hash is the
  one in the page.
Usage: python3 scripts/check_frontend_safety.py [repo_root]
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import sys
from pathlib import Path

# The write paths the host may call, as a count of callService sites. Each milestone that adds a write adds it here,
# in the same change as its tests. Milestone 5 added the calibration write, number.set_value on a board's leaf offset;
# Targets adds the setting write, input_number.set_value or input_datetime.set_datetime on a zone's linked helper;
# manual controls add the device write, the plan's v1 table: on or off, brightness, humidifier mode and target humidity;
# automation switches add the automation write, automation.turn_on or turn_off on an automation a zone links. The
# room's alert repeat rate goes through the setting write, so it adds none.
HOST_CALL_SERVICE_SITES = 4
# The websocket messages the host sends, as a count of sites each. All are the integration's own commands: config,
# catalog, history and activity read, and config/save writes the setup to the integration's own storage. A message
# whose type isn't written in place, or any other type (call_service, a subscription), fails.
HOST_WS_SENDS = {
    "environment_control/config": 2,
    "environment_control/config/save": 1,
    "environment_control/catalog": 1,
    "environment_control/history": 1,
    "environment_control/activity": 1,
}
# What the host takes from hass and from its connection; anything else off either fails, and so does hass held anywhere
# but this._hass.
HASS_MEMBERS = {"areas", "callService", "connection", "devices", "entities", "panels", "states", "themes", "user"}
CONNECTION_MEMBERS = {"addEventListener", "removeEventListener", "sendMessagePromise"}
HASS_HELD = re.compile(
    r"(?P<h>this\._hass)\s*=(?!=)|!(?P<n>this\._hass)\b|(?P<a>this\._hass)\s*&&|return (?P<r>this\._hass);"
)
# What turns a string into HTML. In HA's page, where the host is, that would run script with the admin's login.
HTML_SINKS = {
    "innerHTML": r"\binnerHTML\b",
    "outerHTML": r"\bouterHTML\b",
    "insertAdjacentHTML": r"\binsertAdjacentHTML\b",
    "document.write": r"\bdocument\.write(ln)?\b",
    "DOMParser": r"\bDOMParser\b",
    "createContextualFragment": r"\bcreateContextualFragment\b",
    "setHTMLUnsafe": r"\b(set|parse)HTMLUnsafe\b",
}
# Ways into Home Assistant, the network or new code that the host doesn't use, refused under any object's name.
HOST_BANNED = {
    "callWS": r"\bcallWS\b",
    "callApi": r"\bcallApi(Raw)?\b",
    "fetchWithAuth": r"\bfetchWithAuth\b",
    "sendMessage": r"\bsendMessage\b",
    "subscribeMessage": r"\bsubscribeMessage\b",
    "subscribeEvents": r"\bsubscribeEvents\b",
    "the raw socket": r"\.socket\b",
    "hass.auth": r"\.auth\b",
    "fetch": r"\bfetch\s*\(",
    "XMLHttpRequest": r"\bXMLHttpRequest\b",
    "WebSocket": r"\bWebSocket\s*\(",
    "EventSource": r"\bEventSource\s*\(",
    "sendBeacon": r"\bsendBeacon\b",
    "eval": r"\beval\s*\(",
    "new Function": r"\bnew\s+Function\s*\(",
    "import()": r"\bimport\s*\(",
    **HTML_SINKS,
}
# The messages the host acts on from the frame. Each is a way into the code that holds the login, so adding one is a
# deliberate change here, made with its tests.
HOST_ACCEPTS = {
    "ready",
    "draft",
    "appearance",
    "catalog",
    "sidebar",
    "save",
    "calibrate",
    "history",
    "activity",
    "setting",
    "device",
    "automation",
    "nav",
}
FRAME_BANNED = {
    "callService": r"\bcallService\b",
    "fetch": r"\bfetch\s*\(",
    "XMLHttpRequest": r"\bXMLHttpRequest\b",
    "WebSocket": r"\bWebSocket\s*\(",
    "EventSource": r"\bEventSource\s*\(",
    "sendBeacon": r"\bsendBeacon\b",
    "eval": r"\beval\s*\(",
    "new Function": r"\bnew\s+Function\s*\(",
    "importScripts": r"\bimportScripts\b",
    "localStorage": r"\blocalStorage\b",
    "document.cookie": r"\bdocument\.cookie\b",
    "window.open": r"\bwindow\.open\s*\(",
    "a navigation of its own page": r"\blocation\s*=(?!=)|\blocation\.(href|assign|replace)\b",
    "http-equiv": r"http-equiv",
    "RTCPeerConnection": r"\bRTCPeerConnection\b",
    **HTML_SINKS,
    "srcdoc": r"\bsrcdoc\b",
    # Lit's own ways to put a string in as markup.
    "unsafeHTML": r"\bunsafe(HTML|SVG|MathML|Static)\b",
    "lit's static templates": r"\bstatic-html\b",
}
# The whole of frame.js. The host imports it into HA's page, so anything beside the string would run there.
FRAME_JS = re.compile(
    r"/\* Built by frontend/build\.mjs: the sandboxed frame's whole page\. Version [0-9.b]+\. \*/\n"
    r'export default (?P<page>".*");\n'
)
# The built page: the CSP comes before anything it could govern, and the page has one script, the last thing in it.
PAGE = re.compile(
    r"""<!doctype html><html lang="en"><head><meta charset="utf-8">"""
    r"""<meta http-equiv="Content-Security-Policy" content="default-src 'none'; """
    r"""script-src 'sha256-(?P<hash>[\w+/=]+)'; style-src 'unsafe-inline'; font-src data:">(?P<head>.*?)</head>"""
    r"""<body><ec-app></ec-app><script>(?P<script>.*)</script></body></html>""",
    re.DOTALL,
)


def built_page(frame_js: str) -> list[str]:
    """Problems with the page the built frame.js holds, as frontend/build.mjs writes it."""
    held = FRAME_JS.fullmatch(frame_js)
    try:
        # One string and nothing after it, or this raises. build.mjs also escapes the start of an HTML comment, which
        # JSON has no escape for.
        page = json.loads(held["page"].replace("<\\!--", "<!--")) if held else None
    except ValueError:
        page = None
    if page is None:
        return ["frame.js must be build.mjs's comment and one string, with nothing else in it"]
    m = PAGE.fullmatch(page)
    if not m:
        return ["the built frame must be the one page build.mjs writes, with the no-network CSP first in its head"]
    out = []
    if re.search(r"<(script|meta http-equiv|base|link)\b", m["head"], re.IGNORECASE):
        out.append("the built frame's head must hold only its viewport and styles after the CSP")
    if "</script" in m["script"].lower():
        out.append("the built frame must have one script")
    if base64.b64encode(hashlib.sha256(m["script"].encode()).digest()).decode() != m["hash"]:
        out.append("the built frame's CSP must allow the script the page has, and no other")
    return out


def host_reaches_ha(host: str) -> list[str]:
    """Problems with how the host reaches Home Assistant, past its callService count."""
    out = []
    sends = [found for _, found in re.findall(r"\bsendMessagePromise\b(\s*\(\s*\{\s*type:\s*\"([^\"]+)\")?", host)]
    if "" in sends:
        out.append("sends a websocket message whose type isn't written in place, first, as a literal")
    for kind in sorted(set(sends) - {""} | set(HOST_WS_SENDS)):
        if sends.count(kind) != HOST_WS_SENDS.get(kind, 0):
            out.append(f"sends {kind} from {sends.count(kind)} sites, the list allows {HOST_WS_SENDS.get(kind, 0)}")
    for member in sorted(set(re.findall(r"\b_hass\s*\??\.\s*([A-Za-z_$][\w$]*)", host)) - HASS_MEMBERS):
        out.append(f"takes {member} from hass, which isn't among what it may take")
    for member in sorted(set(re.findall(r"\.connection\s*\??\.\s*([A-Za-z_$][\w$]*)", host)) - CONNECTION_MEMBERS):
        out.append(f"takes {member} from hass's connection, which isn't among what it may take")
    held = {m.start(m.lastgroup) for m in HASS_HELD.finditer(host)}
    for m in re.finditer(r"(this\.)?\b_hass\b(?!\s*\??\.)", host):
        if m.start() not in held:
            out.append(
                f"holds hass as {host[m.start() : m.end() + 12]!r}, outside this._hass, where it can't be checked"
            )
    out += [f"uses {name}" for name, rx in HOST_BANNED.items() if re.search(rx, host)]
    return out


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    src = root / "frontend" / "src"
    host = (src / "host.js").read_text(encoding="utf-8")
    problems = []

    sandboxes = re.findall(r'setAttribute\(\s*"sandbox"\s*,\s*"([^"]*)"\s*\)', host)
    if sandboxes != ["allow-scripts"]:
        problems.append(f"host.js: the frame's sandbox must be exactly allow-scripts, found {sandboxes}")
    if re.search(r"\.sandbox\b", host):
        problems.append("host.js: set the sandbox only through setAttribute, so this check sees it")
    if not re.search(r"srcdoc\s*=\s*FRAME_HTML", host) or re.search(r"\.src\s*=", host):
        problems.append("host.js: the frame must load only the built page, through srcdoc")
    accepts = set(re.findall(r'm\.type === "([a-z_]+)"', host))
    if accepts != HOST_ACCEPTS:
        problems.append(f"host.js: accepts frame messages {sorted(accepts)}, the allowlist is {sorted(HOST_ACCEPTS)}")
    posts = re.findall(r"([\w.]+)\.postMessage\((.*)\);", host)
    hands_over = len(posts) == 2 and re.search(r',\s*"\*",\s*\[\s*\w+\.port2\s*\]$', posts[1][1])
    if [p[0] for p in posts] != ["this.port", "this.frame.contentWindow"] or not hands_over:
        problems.append(
            "host.js: posts to the frame's window once, init with the channel's other end, and otherwise on the channel"
        )
    if not re.search(r'this\.frame\.addEventListener\(\s*"load"', host):
        problems.append("host.js: the host must watch the frame's loads, to stop a page that replaced the built one")
    sites = len(re.findall(r"\bcallService\b", host))
    if sites != HOST_CALL_SERVICE_SITES:
        problems.append(f"host.js: {sites} callService sites, the write table allows {HOST_CALL_SERVICE_SITES}")
    problems += [f"host.js: {p}" for p in host_reaches_ha(host)]

    window_posts = []
    for f in sorted(src.rglob("*")):
        if f.suffix not in (".js", ".ts", ".mjs") or f.name == "host.js" or f.name.endswith(".d.ts"):
            continue
        text = f.read_text(encoding="utf-8")
        for name, rx in FRAME_BANNED.items():
            if re.search(rx, text):
                problems.append(f"{f.relative_to(root)}: the frame must not use {name}")
        for receiver, args in re.findall(r"([\w.]+)\.postMessage\((.*)\);", text):
            if receiver != "this.port":
                window_posts.append((f.relative_to(root), receiver, args))
    said = [(receiver, args.startswith('{ v: 1, type: "ready" }')) for _, receiver, args in window_posts]
    if said != [("parent", True)]:
        problems.append(f"frame: says only its ready on the host's window, the rest on the channel: {window_posts}")

    shipped = list(src.rglob("*.js")) + list(src.rglob("*.ts"))
    built = root / "custom_components" / "environment_control" / "frontend"
    shipped += list(built.glob("*.js")) if built.exists() else []
    for f in shipped:
        if "allow-same-origin" in f.read_text(encoding="utf-8").replace("adding allow-same-origin would", ""):
            problems.append(f"{f.relative_to(root)}: mentions allow-same-origin, which would undo the sandbox")

    frame_js = built / "frame.js"
    if frame_js.exists():
        text = frame_js.read_text(encoding="utf-8")
        problems += [f"frame.js: {p}" for p in built_page(text)]
        if built.joinpath("host.js").read_text(encoding="utf-8") != host:
            problems.append("host.js: the built host must be the source exactly")

    for p in problems:
        print(f"FAIL {p}")
    print(f"frontend safety: {'FAIL' if problems else 'PASS'}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
