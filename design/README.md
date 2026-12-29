# Design mock

The clickable design mock for milestone 1, its browser tests, and the builder that swaps the mock's
sample data for a snapshot of a real room. The sample data and tests double as fixtures for the panel.

The real-room snapshot (`ha-snap/*.json`) and the mock built from it hold actual readings, so they are
ignored and never committed. Run every command below from this folder.

## Files

The mock runs the way the panel will run in Home Assistant. The page plays HA, the panel's host element sits on it, and
the UI runs in the host's sandboxed frame with the same no-network CSP the real panel ships with.

| File | What it is |
|---|---|
| `environment-control-source.html` | The UI, which runs in the sandboxed frame. This is what gets edited |
| `host.js` | The panel element HA mounts: holds `hass`, forwards mapped states to the frame, runs the v1 write table, asks before a failsafe goes off or leaves its group, or anything new can be controlled |
| `fake-ha.js` | Stands in for HA: entities, services, the panel's backend commands, report delays, dropped commands, failsafes |
| `sample-seed.js` | Faked test data for mock purposes, which the fake HA starts with: stored config, entity states, failsafes |
| `dev-shell.html` | The page that plays HA, with a sidebar wired like HA's and the Test controls drawer outside the sandbox |
| `build-mock.py` | Assembles one page from the above, inlining Roboto (`../frontend/fonts/`, OFL) since the frame can't fetch it |
| `vpd-browser-test.mjs` | Browser tests, run in real Chromium against the assembled page |
| `run-parts.mjs` | Runs the sample suite's parts side by side, a browser each, and adds their results up as one run |
| `build-snapshot.py` | Builds the UI and a seed from a real-room snapshot, then `environment-control-mock.html` |

## Workflow

Each change is one commit, made only once both suites pass. The tests assemble the page themselves.

```sh
# Sample-data suite: its parts run side by side, a browser each, as many at once as the machine has cores
node vpd-browser-test.mjs "$PWD"
# MOCK_WORKERS sets how many browsers; 1 runs every part in turn in one page, as the suite always ran
MOCK_WORKERS=1 node vpd-browser-test.mjs "$PWD"
# One part on its own while working on it, named as in its runs("...") blocks; MOCK_PART=a,b runs two in one page
MOCK_PART=dialogs node vpd-browser-test.mjs "$PWD"
# Its browsers listen on port 9347 and up, a port each; set MOCK_PORT (1024-65535) to run in two worktrees at once
MOCK_PORT=9351 node vpd-browser-test.mjs "$PWD"

# Real-data suite, after building (SMOKE loads snapshot-ui.html and snapshot-seed.js unless MOCK_FILE or SEED_FILE say otherwise)
python3 build-snapshot.py "$PWD"
SMOKE=1 node vpd-browser-test.mjs "$PWD"

# The sample mock as one page, for viewing
python3 build-mock.py "$PWD" environment-control-source.html sample-seed.js mock-dev.html
```

Each part starts from a fresh page, with the fake HA as the seed has it, so every part must pass on its own: a
section that needs what an earlier one saved goes in that one's part (a part can be more than one block).

Adding a check: put it inside the `runs("...")` block whose page state it needs, never between blocks, where it would
run in every part. A helper or variable that checks in more than one part use is declared between the blocks; one
declared inside a block can't be seen from another part, and a check that reads it stops its part with
`Error <name> is not defined (in part <name>: ...)`. A value only another part sets (a cursor style a check there
read, say) has to be worked out again in the part that needs it. Each part's page has had one tap before its first
check, as newer Chromium ignores `focus()` in the frame until it has.

The run
prints each part's results as it ends, then one summary for them all; a part that stops part way counts as a failure.
Each run closes its browsers, even when it fails or is stopped. One that was killed outright can leave Chromium
behind: `pkill -f '[r]emote-debugging-port=9347'`, for each port it used.

The snapshot files (`states.json`, `areas.json`, `history.json`, `history-long.json` in `ha-snap/`) are fetched
by a read-only tool kept outside this repo, because what it reads is specific to one Home Assistant install.
`build-snapshot.py` shows the shape it expects from each.

The built mock is published as a private Artifact. Screenshots and the built mock are output and are
ignored.
