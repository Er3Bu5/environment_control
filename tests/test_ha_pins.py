"""requirements_test.txt's pins of Home Assistant's own packages must be the ones the harness's Home Assistant requires.

panel_custom loads from home-assistant-frontend, and the harness patches habluetooth in every test. Home Assistant only
promises they work at the exact versions in its own package_constraints.txt. Dependabot moved the frontend pin on its
own twice in November 2026 and CI stayed green, and in December an unpinned habluetooth moved to a release the harness
can't patch and stopped the whole suite, so this test is what catches a pin that is missing or has drifted.
"""

import re
from pathlib import Path

import homeassistant
import pytest
from homeassistant.const import __version__ as HA_VERSION


def _pin(package: str, text: str) -> str | None:
    match = re.search(rf"^{re.escape(package)}==(\S+)\s*$", text, re.MULTILINE)
    return match.group(1) if match else None


@pytest.mark.parametrize("package", ["home-assistant-frontend", "habluetooth"])
def test_pin_matches_the_installed_home_assistant(package):
    constraints = (Path(homeassistant.__file__).parent / "package_constraints.txt").read_text()
    required = _pin(package, constraints)
    assert required, f"Home Assistant's package_constraints.txt no longer pins {package}"

    requirements = (Path(__file__).parents[1] / "requirements_test.txt").read_text()
    pinned = _pin(package, requirements)
    assert pinned == required, (
        f"requirements_test.txt pins {package}=={pinned}, but Home Assistant {HA_VERSION} (from "
        f"pytest-homeassistant-custom-component) requires {required}: set {package}=={required} there"
    )
