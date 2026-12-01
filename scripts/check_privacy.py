"""No addresses, hardware identifiers or personal details in the repo, which is meant to be public.

Secrets are gitleaks's job; this catches what gitleaks doesn't: IP addresses, MAC addresses, email addresses, home
paths, and links to any host outside a short allowlist, since a private hostname is how a home gets found.
Zone names and entity ids are fine. Usage: python3 scripts/check_privacy.py [repo_root]
"""

from __future__ import annotations

import ipaddress
import re
import subprocess
import sys
from pathlib import Path

ALLOWED_HOSTS = {
    "github.com", "raw.githubusercontent.com", "docs.github.com", "www.home-assistant.io", "home-assistant.io",
    "developers.home-assistant.io", "www.gnu.org", "gnu.org", "fsf.org", "www.fsf.org",
    "fonts.googleapis.com", "fonts.gstatic.com", "openfontlicense.org", "scripts.sil.org", "vpdchart.com",
    "athenaag.com", "127.0.0.1", "localhost", "x.test", "example.com", "www.w3.org", "json.schemastore.org",
    "spdx.org", "keepachangelog.com",
}  # fmt: skip
ALLOWED_EMAILS = re.compile(r"^(\d+\+)?[A-Za-z0-9-]+@users\.noreply\.github\.com$|^noreply@github\.com$")
CHECKS = {
    "MAC address": re.compile(
        r"\b[0-9A-Fa-f]{2}([:-])[0-9A-Fa-f]{2}(\1[0-9A-Fa-f]{2}){4}\b"
        r"|\b(?=[0-9A-Fa-f]*[A-Fa-f])(?=[0-9A-Fa-f]*\d)[0-9A-Fa-f]{12}\b"
    ),
    "host on a private suffix": re.compile(
        r"\b[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(local|lan|home|internal|localdomain)\b"
    ),
    "home path": re.compile(r"/home/[a-z][a-z0-9_-]+/|/Users/[A-Za-z][^/\s]*/|C:\\\\Users\\\\"),
}
# Any address, not only a LAN one: a public, carrier-grade or mesh VPN address finds a home as well.
_H = r"[0-9A-Fa-f]{1,4}"
_IPV4 = r"\d{1,3}(\.\d{1,3}){3}"
_IPV6 = rf"({_H}:){{7}}{_H}|({_H}:){{1,6}}:({_H}(:{_H}){{0,5}})?|::{_H}(:{_H}){{0,6}}"
ADDRESS = re.compile(rf"(?<![\w:.])({_IPV4}|{_IPV6})(?![\w:.])")
# Addresses that point at no real network: loopback, unspecified, and the ranges set aside for documentation.
SAFE_NETWORKS = [
    ipaddress.ip_network(net)
    for net in (
        "127.0.0.0/8",
        "0.0.0.0/32",
        "192.0.2.0/24",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "::1/128",
        "2001:db8::/32",
    )
]
# A hostname with a port is an address too, with or without a scheme in front of it.
HOST_PORT = re.compile(r"\b((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}):\d{2,5}\b")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# A high-DPI image name such as icon@2x.png has the shape of an address, but no address ends in an image extension
IMAGE_NAME = re.compile(r"@\d+(\.\d+)?x\.(png|jpe?g|svg|webp|gif)$", re.I)
URL_HOST = re.compile(r"\b(?:https?|wss?)://([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)")
SKIP_SUFFIXES = {".woff2", ".png", ".jpg", ".ico"}
# This script and its test hold the shapes they look for.
SKIP_FILES = {
    "LICENSE", "frontend/package-lock.json", "frontend/fonts/OFL.txt", "scripts/check_privacy.py",
    "tests/test_privacy.py",
}  # fmt: skip


def _real_address(text: str) -> bool:
    try:
        address = ipaddress.ip_address(text)
    except ValueError:
        return False
    return not any(address in net for net in SAFE_NETWORKS if net.version == address.version)


def line_problems(line: str) -> list[str]:
    problems = [label for label, rx in CHECKS.items() if rx.search(line)]
    problems += ["IP address" for m in ADDRESS.finditer(line) if _real_address(m.group(1))]
    for m in HOST_PORT.finditer(line):
        if m.group(1).lower() not in ALLOWED_HOSTS:
            problems.append(f"hostname {m.group(1)}, not on the allowlist")
    for m in EMAIL.finditer(line):
        if not ALLOWED_EMAILS.match(m.group(0)) and not IMAGE_NAME.search(m.group(0)):
            problems.append("email address")
    for m in URL_HOST.finditer(line):
        host = m.group(1).lower().rstrip(".")
        if host not in ALLOWED_HOSTS:
            problems.append(f"link to {host}, not on the allowlist")
    return problems


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    # Untracked files too, so a run before git add sees what is about to be committed
    ls = ["git", "-C", str(root), "ls-files", "--cached", "--others", "--exclude-standard"]
    files = subprocess.run(ls, capture_output=True, text=True, check=True).stdout.split()  # noqa: S603
    problems = []
    for name in files:
        if name in SKIP_FILES or Path(name).suffix in SKIP_SUFFIXES:
            continue
        text = (root / name).read_text(encoding="utf-8", errors="replace")
        for n, line in enumerate(text.splitlines(), 1):
            problems += [f"{name}:{n}: {p}" for p in line_problems(line)]
    for p in problems:
        print(f"FAIL {p}")
    print(f"privacy: {'FAIL' if problems else 'PASS'} ({len(files)} files)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
