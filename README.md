# Environment Control

A Home Assistant panel for grow-room climate and lights: live readings against your targets, the
placement of every sensor and device in each zone, and, in later releases, the controls, thresholds
and schedules that today live across several dashboards.

**Status: early development, in betas.** Zones are set up in the panel: their sensors and devices, layout and
placement, leaf temperature offsets, and their day and night times and limits, with live readings and history
judged against them. It changes two things in Home Assistant so far, each only after you review and apply: a
sensor's leaf temperature offset on its own board, and the helpers you link a zone's times and limits to.

## Built for security first

- **The UI runs in a sandboxed frame** with its own origin. It can't read your login, HA's page or
  your browser's storage, and its content security policy stops it fetching or loading anything. It
  reaches the host only over a private channel, and the host removes the frame if its page is ever
  replaced. A browser gives a page no way to rule out every outbound channel, so the limit of what a
  compromised frame could leak is what it is shown: the setup, the devices and entities Setup offers
  with their names, areas and states, and each zone's history and activity. It can't change anything
  in Home Assistant beyond the host's checked writes.
- **Only a small host element talks to Home Assistant,** and it accepts a fixed list of messages
  from the UI. It makes two kinds of service call so far, and the UI never names an entity for either. A
  leaf temperature offset: the UI names a sensor and a value, and the host checks the number is in °C on
  that sensor's own device and inside its own limits. A zone's time or limit: the UI names the zone and
  the setting, and the host writes the helper that zone links to it, a link you approved in a dialog the
  host draws itself, inside the helper's own limits.
- **The backend can't move hardware or reach the network:** no service calls, no state writes, no
  external packages, checked on every change.
- **Admins only,** for the panel and for every command it uses.
- **Releases are built by CI from a tagged commit** and carry a build attestation. Home Assistant
  installs that zip, never the default branch.

## What you need

**Sensors that report on a timer.** Environment Control treats a reading as stale when Home Assistant
hasn't updated it for ten minutes: the tile says so, the sensor is left out of its zone's combined
reading, and its line on History breaks. Home Assistant updates a state only when the value changes,
unless the sensor forces the update, so this is only right for sensors that send every reading at a
fixed interval, changed or not.

The panel is built for ESPHome environment sensors on a PoE ESP32 board, with an I2C temperature and
humidity sensor, a light sensor and optionally a pressure sensor. Each sensor needs:

- a fixed `update_interval` (10 s on the reference boards),
- `force_update: true`, so an unchanged reading still reaches Home Assistant,
- recommended: a `timeout` filter last in its filter chain (21 s for a 10 s poll, about two polls and
  a second), so a stalled read shows as unknown instead of holding its last value forever.

The board also works out VPD and keeps the leaf temperature offset the panel sets, as a `number` in
°C on the same device. [docs/sensors.md](docs/sensors.md) has a complete ESPHome example to copy.

Sensors that report only when their value changes (most Zigbee and Bluetooth sensors, and cloud
sensors) aren't supported as zone sensors for now: they show as stale whenever their value holds
steady. Devices (plugs, lights, dehumidifiers) aren't
affected.

## Install

From Home Assistant's Marketplace (2026.11 and later), which needs a GitHub connection for a
repository added by link:

1. Go to Settings, Marketplace, select **Add from link**, and enter `Er3Bu5/environment_control`.
2. While every release is a beta, open the three-dot menu on its page and select **Include pre-releases**.
   Otherwise the Marketplace offers the latest commit, which doesn't contain the built panel.
3. Select **Install**. The Marketplace downloads the release zip and opens the setup step.

The panel appears in the sidebar for admins. Updates are offered in the Marketplace and need a
restart, which a repair notice offers to do.

Requires Home Assistant 2026.10 or later. Zone sensors must report on a fixed timer (see [What you need](#what-you-need)). On 2026.10, which predates the Marketplace, add the
repository to HACS as a custom repository of type Integration instead.

## Development

```sh
# Backend: Python 3.14
python -m venv .venv && .venv/bin/pip install -r requirements_test.txt
.venv/bin/python -m pytest -q && .venv/bin/ruff check custom_components tests scripts

# Frontend
cd frontend && npm ci --ignore-scripts
npm run typecheck && npm test && npm run build && npm run e2e
# The browser tests serve the panel on port 4173; set PANEL_PORT (1024-65535) to run in two worktrees at once

# Safety and privacy checks
python3 scripts/check_backend_safety.py && python3 scripts/check_frontend_safety.py && python3 scripts/check_privacy.py
python3 scripts/check_marketplace.py && .venv/bin/python scripts/check_workflows.py
```

The design mock and its browser suite live in [`design/`](design/README.md).

### Fixing a released version

When the stable release needs a fix while `main` holds work that isn't ready, the fix goes out as the next patch from
a short-lived branch made from the stable release's tag. In these steps the stable release is 1.0.0 and the fix is
1.0.1.

1. Make the branch from the tag, named after the version it will release:
   `git fetch origin --tags && git branch patch/1.0.1 v1.0.0 && git push origin patch/1.0.1`.
2. Put the fix on a branch of its own made from it (`git switch -c fix/<what> origin/patch/1.0.1`), with nothing but
   the fix, and open a pull request whose base is `patch/1.0.1`. Validate runs on it as on any pull request and
   records the tree it passed on. Merge it with a merge commit once the checks pass.
3. Run Release from the Actions tab on `main`, as always, with the version `1.0.1` and **patch** ticked, as a dry run
   first. It builds the head of `patch/1.0.1` instead of `main`, once it has checked that 1.0.1 is the next patch
   after the newest full release, that the branch starts from that release's tag, that the branch takes changes only
   through pull requests, as `main` does, and that Validate passed on its tree. The run's summary lists what the fix
   adds to 1.0.0. Then it waits for approval in the `release` environment as usual.
4. Make the same fix on `dev`: `git switch -c fix/<what>-dev origin/dev`, `git cherry-pick -x <the fix's commit>`,
   and a pull request into `dev` as usual. It reaches `main` and the betas the usual way. Nothing checks that it did,
   so a full release from `main` without it would undo the fix.
5. Delete `patch/1.0.1` once 1.0.1 is out; its tag keeps the commit. The next fix starts from `v1.0.1` as
   `patch/1.0.2`.

The Beta workflow never builds a `patch/` branch. It numbers the next beta of `main` after the new release (1.0.2b1)
and makes it at its next scheduled run; until then a beta install is offered 1.0.1 too, without `main`'s newer work.

This needs one setting, made once: a ruleset that holds `patch/*` to what `main`'s does (pull requests only, the five
checks, no force pushes) without restricting deletion, and with **Do not require status checks on creation** ticked.
Without that tick GitHub can refuse to create the branch in step 1, since the tagged commit it starts from needn't have
passed the checks itself. The `release` environment still accepts `main` only.

## License

Copyright (C) 2026 Er3Bu5. Licensed under the [GNU Affero General Public License v3.0 only](LICENSE).
