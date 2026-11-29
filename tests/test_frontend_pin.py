"""requirements_test.txt's home-assistant-frontend pin must be the one the harness's Home Assistant requires.

panel_custom loads from that frontend, and Home Assistant only promises it works with the exact version in its own
package_constraints.txt. Dependabot moved the pin on its own twice in November 2026 and CI stayed green, so this
test is what catches a pin that has drifted from the harness.
"""

import re
from pathlib import Path

import homeassistant
from homeassistant.const import __version__ as HA_VERSION

FRONTEND_PIN = re.compile(r"^home-assistant-frontend==(\S+)\s*$", re.MULTILINE)


def _frontend_pin(text: str) -> str | None:
    match = FRONTEND_PIN.search(text)
    return match.group(1) if match else None


def test_frontend_pin_matches_the_installed_home_assistant():
    constraints = (Path(homeassistant.__file__).parent / "package_constraints.txt").read_text()
    required = _frontend_pin(constraints)
    assert required, "Home Assistant's package_constraints.txt no longer pins home-assistant-frontend"

    requirements = (Path(__file__).parents[1] / "requirements_test.txt").read_text()
    pinned = _frontend_pin(requirements)
    assert pinned == required, (
        f"requirements_test.txt pins home-assistant-frontend=={pinned}, but Home Assistant {HA_VERSION} (from "
        f"pytest-homeassistant-custom-component) requires {required}: set home-assistant-frontend=={required} "
        "in requirements_test.txt"
    )
