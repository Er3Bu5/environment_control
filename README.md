# Environment Control

A Home Assistant panel for grow-room climate and lights: live readings against your limits, the
placement of every sensor and device in each zone, and the controls, limits, day and night times and
automations that otherwise live across several dashboards.

**Status: in betas.** What the panel does:

- **Zones,** set up in the panel: their sensors and devices, a map of the space with each one placed on
  it, and each sensor's leaf temperature offset. A zone can be linked to a parent zone it shares hardware
  with, such as one tent split in two, and then takes the parent's settings for that hardware, read only.
- **Overview:** each zone's combined readings against its limits, whether it's day or night, and a state
  dot beside its name that says Ideal, Outside ideal zone, Critical, No data or No targets yet, in words
  as well as colour.
- **Targets and limits,** day and night: Min, Low, Target, High and Max for temperature, humidity and
  VPD, a light floor by day and ceiling by night, when lights go on and off (or the light switches the
  zone follows), and red light windows. Any of them but Low and High can sit on one of your own helpers,
  so your alerts and the panel read the same number.
- **History** of each zone's readings, up to a week back, drawn against its limits as they were at the
  time rather than as they are now.
- **Activity:** a zone's day as Home Assistant recorded it: devices switching and what switched them,
  linked automations running, sensors dropping out, and readings leaving the ideal zone or going critical.
- **Manual controls** for a zone's climate hardware and lights: on and off, brightness for a light that
  dims, and mode and target humidity for a humidifier or dehumidifier. A control shows what Home Assistant
  reports, not what was asked for, and says so when a device doesn't confirm.
- **Automations:** link the Home Assistant automations behind a zone's alerts, failsafes and schedules,
  and switch them on or off. Home Assistant keeps running them, and the panel never changes what one
  does. The alert repeat window, a number helper of yours that sets how long every alert waits before
  notifying again, can be changed here too, and Activity uses it to fold an alert's repeated runs into
  one row.

The panel switches nothing on its own: your Home Assistant automations keep doing that. Running climate
control, failsafes, irrigation and power from the panel is for later milestones.

## Built for security first

- **The UI runs in a sandboxed frame** with its own origin. It can't read your login, HA's page or
  your browser's storage, and its content security policy stops it fetching or loading anything. It
  reaches the host only over a private channel, and the host removes the frame if its page is ever
  replaced. A browser gives a page no way to rule out every outbound channel, so the limit of what a
  compromised frame could leak is what it is shown: the setup, the devices and entities Setup offers
  with their names, areas and states, and each zone's history and activity. It can't change anything
  in Home Assistant beyond the host's checked writes.
- **Only a small host element talks to Home Assistant,** and it accepts a fixed list of messages
  from the UI. It makes four kinds of service call, and the UI never names an entity or a service for
  any of them: it names a device, a sensor, or a zone and one of its settings or automation links, and
  the host finds the entity in the setup it fetched itself and checks the request against what Home
  Assistant reports.
  - **A device:** on or off, brightness on a light that dims, a mode from a humidifier's own list, or a
    target humidity inside its own limits and step. Only for a `switch`, `light`, `fan` or `humidifier`
    entity mapped to a zone, once you've said what it is in Device identification.
  - **A leaf temperature offset:** a `number` in °C on that sensor's own device, inside its own limits
    and step.
  - **A zone's time or limit,** or the alert repeat window: the helper the setup links it to, inside the
    helper's own limits and step. Lights on and off go to a time-only date and time helper, everything
    else to a number helper.
  - **A zone's linked automation:** on or off, and nothing else.
- **The host asks before the panel can control anything new,** in a dialog it draws itself, outside the
  frame, from Home Assistant's own records. A save that maps a new device to a zone, links a helper,
  links an automation or links a number as a sensor's leaf temperature offset lists each one with its
  name, integration, area and what the panel will be able to do with it, an automation with the group it
  goes under, and an offset with the device it's on. It flags a device with no area or in an area not
  named like its zone, an automation linked as a failsafe, one named a failsafe that's going under
  another group, and an offset that isn't on the same device as its sensor's readings, which the backend
  then refuses. Allow stays disabled for a second after the dialog appears or comes back into view, so a
  tap meant for something else can't land on it, and Cancel saves nothing.
- **The host asks before a failsafe is switched off,** and before a save takes one out of Failsafes,
  in a dialog of the same kind, with the same second's wait. What counts as a failsafe is what the
  stored setup has under Failsafes. On a no, nothing is sent or saved.
- **Inside the panel,** a new offset, time, limit or alert repeat window is reviewed before it's
  written, as is a change to a zone's setup. Manual controls and automation switches act on the tap, as
  Home Assistant's own toggles do, except a failsafe being switched off.
- **The backend can't move hardware or reach the network:** no service calls, no state writes, no
  external packages, checked on every change. It keeps the panel's setup, and a log of changes to
  limits, in Home Assistant's storage, and reads Home Assistant's registries, recorded history and
  logbook to answer the panel. The list of devices it gives Setup carries names, areas and entity ids,
  never the MAC addresses, serial numbers or configuration URLs in Home Assistant's registries, and a
  sensor's reading only as a number.
- **Admins only,** for the panel and for every command it uses.
- **Releases are built by CI** from the commit they're tagged on, only once the tests have passed on
  that exact content, and carry a build attestation. The Marketplace installs the release's zip (see
  [Releases](#releases)).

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
°C on the same device. Neither is required: without a VPD sensor the panel works out VPD from
temperature, humidity and the offset, and an offset can be kept in Environment Control instead.
[docs/sensors.md](docs/sensors.md) has a complete ESPHome example to copy.

Sensors that report only when their value changes (most Zigbee and Bluetooth sensors, and cloud
sensors) aren't supported as zone sensors for now: they show as stale whenever their value holds
steady. Devices (plugs, lights, dehumidifiers) aren't affected.

**Devices** are mapped through their `switch`, `light`, `fan` or `humidifier` entity; a `climate`
entity can't be mapped. **Helpers** for times and limits are your own `input_number` helpers and
time-only `input_datetime` helpers; the panel never creates one. History and Activity need Home
Assistant's recorder, and Activity its logbook too, both on by default.

## Install

From Home Assistant's Marketplace (2026.11 and later), which needs a GitHub connection for a
repository added by link:

1. Go to Settings, Marketplace, select **Add from link**, and enter `Er3Bu5/environment_control`.
2. For betas (see [Releases](#releases)), open the three-dot menu on its page and select **Include
   pre-releases**. Until the first full release is published every release is a beta, so select it:
   otherwise the Marketplace offers the latest commit, which doesn't contain the built panel.
3. Select **Install**. The Marketplace downloads the release zip and opens the setup step.

The panel appears in the sidebar for admins. Updates are offered in the Marketplace and need a
restart, which a repair notice offers to do. A panel left open through an update asks you to reload it.

Requires Home Assistant 2026.10 or later. Zone sensors must report on a fixed timer (see [What you need](#what-you-need)). On 2026.10, which predates the Marketplace, add the
repository to HACS as a custom repository of type Integration instead.

### Releases

Both kinds are GitHub releases the Marketplace offers, built only from content the full test suite
has passed on:

- **Full releases** are the stable channel, and what the Marketplace offers unless you include
  pre-releases. Each is started by hand and published only once the maintainer approves it.
- **Betas** are pre-releases of `main`, built on a schedule four times a day, or when the maintainer
  starts one, if something that ships has changed since the newest release. Merging into `main` is a
  beta's approval, so it's published with no further step.

## Development

```sh
# Backend: Python 3.14
python -m venv .venv && .venv/bin/pip install -r requirements_test.txt
.venv/bin/python -m pytest -q && .venv/bin/ruff check custom_components tests scripts
.venv/bin/ruff format --check custom_components tests scripts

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

### Release tags

Beta and Release push a release's tag with a deploy key that nobody keeps a copy of, and a ruleset stops anything else
making one. This needs three settings, made once:

- a deploy key with write access, the only one the repository has, since a ruleset lets every deploy key past or none;
- its private half as the secret `TAG_KEY` in both the `beta` and the `release` environment, which accept `main` only;
- a ruleset on all tags that restricts creations, updates and deletions, with deploy keys alone on its bypass list.

To replace the key, make a new pair, put the new private half in both environments and swap the deploy key. If a run
stops between making the tag and publishing the release, Beta fails until that run's failed job is started again.

## License

Copyright (C) 2026 Er3Bu5. Licensed under the [GNU Affero General Public License v3.0 only](LICENSE).
