"""check_privacy.py refuses each way of naming a home's network below, and leaves alone what only looks like one."""

import importlib.util
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location(
    "check_privacy", Path(__file__).parents[1] / "scripts" / "check_privacy.py"
)
assert _spec and _spec.loader
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)

REFUSED = {
    "a hostname with a port": "hub.example.net:8123",
    "a host on a private suffix": "hub.lan",
    "a LAN address": "192.168.1.20",
    "a public address": "203.0.114.7",
    "a carrier-grade address": "100.64.0.1",
    "a short IPv6 address": "fd00::1",
    "a full IPv6 address": "fd12:3456:789a:1:0:0:0:1",
    "a MAC with colons": "a1:b2:c3:d4:e5:f6",
    "a MAC with no separators": "a1b2c3d4e5f6",
}
ALLOWED = {
    "loopback": "127.0.0.1:8123",
    "a documentation address": "192.0.2.10",
    "IPv6 loopback": "::1",
    "an allowed host with a port": "example.com:6052",
    "a time of day": "13:28:00",
    "a CSS pseudo-element": "a::before",
    "a version": "0.1.2",
    "a commit SHA": "3d3c42e5aac5ba805825da76410c181273ba90b1",
}


@pytest.mark.parametrize("line", REFUSED.values(), ids=REFUSED.keys())
def test_refused(line):
    assert check.line_problems(line)


@pytest.mark.parametrize("line", ALLOWED.values(), ids=ALLOWED.keys())
def test_allowed(line):
    assert check.line_problems(line) == []
