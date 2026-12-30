"""check_workflows.py passes the workflows as they are and refuses each of these changes to them."""

import importlib.util
import shutil
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("check_workflows", ROOT / "scripts" / "check_workflows.py")
assert _spec and _spec.loader
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)
CHECKOUT = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"


def edit(name, change):
    def apply(workflows: Path) -> None:
        spec = yaml.safe_load((workflows / name).read_text())
        change(spec)
        (workflows / name).write_text(yaml.safe_dump(spec, sort_keys=False))

    return apply


def add(name, spec):
    return lambda workflows: (workflows / name).write_text(yaml.safe_dump(spec, sort_keys=False))


def trigger(event):
    return lambda spec: spec[True].update({event: None})


def first_checkout(uses):
    def change(spec):
        step = next(s for job in spec["jobs"].values() for s in job.get("steps", []) if s.get("uses") == CHECKOUT)
        step["uses"] = uses

    return change


def job(name, key, value):
    return lambda spec: spec["jobs"][name].update({key: value})


def grant(name, scope, level):
    return lambda spec: spec["jobs"][name]["permissions"].update({scope: level})


def setup_node(key, value):
    def change(spec):
        step = next(s for s in spec["jobs"]["frame"]["steps"] if "setup-node" in s.get("uses", ""))
        step["with"] = {k: v for k, v in step["with"].items() if k != key} | ({} if value is None else {key: value})

    return change


def step_with(name, text, key, value):
    """Set a key of the one step of a publish.yml job that has this text in it."""

    def change(spec):
        (step,) = [s for s in spec["jobs"][name]["steps"] if text in str(s)]
        step[key] = value

    return edit("publish.yml", change)


def add_step(name, step):
    return edit("publish.yml", lambda spec: spec["jobs"][name]["steps"].insert(1, step))


TAG_KEY = {"TAG_KEY": "${{ secrets.TAG_KEY }}"}
RELEASE_ON_PUSH = {
    "on": {"push": {"branches": ["dev"]}},
    "permissions": {},
    "jobs": {
        "preview": {
            "runs-on": "ubuntu-24.04",
            "permissions": {"contents": "write"},
            "steps": [{"run": "gh release create v9.9.9"}],
        }
    },
}
READ_ONLY_CHECK = {
    "on": "pull_request",
    "permissions": {},
    "jobs": {"lint": {"runs-on": "ubuntu-24.04", "permissions": {"contents": "read"}, "steps": [{"run": "true"}]}},
}
REFUSED = {
    "a new workflow that releases on a push to dev": add("preview.yml", RELEASE_ON_PUSH),
    "a new read-only workflow with a .yaml name": add("lint.yaml", READ_ONLY_CHECK),
    "pull_request_target added to Validate": edit("validate.yml", trigger("pull_request_target")),
    "push added to Validate": edit("validate.yml", trigger("push")),
    "push added to Release": edit("release.yml", trigger("push")),
    "workflow_run added to Beta": edit("beta.yml", trigger("workflow_run")),
    "write-all for every job in Validate": edit("validate.yml", lambda spec: spec.update(permissions="write-all")),
    "write-all on a Validate job": edit("validate.yml", job("backend", "permissions", "write-all")),
    "a write permission on a Validate job": edit("validate.yml", grant("backend", "contents", "write")),
    "a write permission for Beta's plan job": edit("beta.yml", grant("plan", "actions", "write")),
    "a write permission for Release's checks": edit("release.yml", grant("validated", "contents", "write")),
    "a grant for every job in Release": edit(
        "release.yml", lambda spec: spec.update(permissions={"contents": "write"})
    ),
    "an action pinned to a tag": edit("validate.yml", first_checkout("actions/checkout@v7")),
    "an action from another owner on a branch": edit("validate.yml", first_checkout("someone/checkout@main")),
    "a local action": edit("validate.yml", first_checkout("./.github/actions/setup")),
    "a docker action": edit("validate.yml", first_checkout("docker://alpine:3")),
    "a negated main-only guard": edit("beta.yml", job("plan", "if", "${{ github.ref != 'refs/heads/main' || true }}")),
    "the release build restoring an npm cache": edit("publish.yml", setup_node("cache", "npm")),
    "the release build leaving setup-node to cache by itself": edit(
        "publish.yml", setup_node("package-manager-cache", None)
    ),
    "the release build asking setup-node to cache by itself": edit(
        "publish.yml", setup_node("package-manager-cache", True)
    ),
    "Beta handing on every secret": edit("beta.yml", job("beta", "secrets", "inherit")),
    "Release not passing the tag key": edit("release.yml", job("publish", "secrets", None)),
    "Beta passing the tag key to Validate": edit("beta.yml", job("validate", "secrets", TAG_KEY)),
    "a Validate job reading the tag key": edit("validate.yml", job("backend", "env", TAG_KEY)),
    "a Validate job reading the tag key on a new line": edit(
        "validate.yml", job("backend", "env", {"KEY": "${{\nsecrets.TAG_KEY }}"})
    ),
    "a Validate job reading every secret": edit(
        "validate.yml", job("backend", "env", {"ALL": "${{ format('}}{0}', toJSON(Secrets)) }}"})
    ),
    "every Validate job given the tag key": edit("validate.yml", lambda spec: spec.update(env=TAG_KEY)),
    "the release build reading the tag key": edit("publish.yml", job("build", "env", TAG_KEY)),
    "the job that makes the zip running npm": add_step("build", {"run": "npm ci --ignore-scripts"}),
    "the publish job running node": add_step("publish", {"run": "node notes.mjs"}),
    "the frame job's files put in the checkout": step_with(
        "build", "download-artifact", "with", {"name": "frame-${{ inputs.version }}"}
    ),
    "the frame job's files taken twice": add_step(
        "build", {"uses": f"actions/download-artifact@{'0' * 40}", "with": {"pattern": "*"}}
    ),
    "the zip taken by a name any job can use": step_with(
        "publish", "download-artifact", "with", {"name": "environment_control-${{ inputs.version }}"}
    ),
    "a zip id from another job": edit(
        "publish.yml", job("build", "outputs", {"artifact": "${{ needs.frame.outputs.artifact }}"})
    ),
    "all the frame job's files added to the zip": step_with(
        "build", "frame.js", "run", 'cp "$RUNNER_TEMP"/frame/* custom_components/environment_control/frontend/\n'
    ),
    "the panel's check skipped": step_with("build", "check_frontend_safety", "if", "${{ inputs.publish }}"),
    "the panel's check failing with no effect": step_with("build", "check_frontend_safety", "continue-on-error", True),
    "one of the frame job's files run in the build": add_step("build", {"run": "bash ${{ runner.temp }}/frame/zip.sh"}),
    "an output from the frame job": edit("publish.yml", job("frame", "outputs", {"name": "${{ steps.a.outputs.b }}"})),
}


def _run(tmp_path: Path, monkeypatch, change=None) -> int:
    workflows = tmp_path / ".github" / "workflows"
    shutil.copytree(ROOT / ".github" / "workflows", workflows)
    if change:
        change(workflows)
    monkeypatch.setattr(sys, "argv", ["check_workflows.py", str(tmp_path)])
    return check.main()


def test_the_workflows_pass(tmp_path, monkeypatch):
    assert _run(tmp_path, monkeypatch) == 0


@pytest.mark.parametrize("change", REFUSED.values(), ids=REFUSED.keys())
def test_refused(tmp_path, monkeypatch, change):
    assert _run(tmp_path, monkeypatch, change) == 1
