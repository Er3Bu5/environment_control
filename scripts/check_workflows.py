"""A job that calls another workflow must grant every permission that workflow's jobs ask for.

GitHub caps a called workflow's jobs at what the calling job grants, and a workflow asking for more doesn't fail
until it is started: on 2026-11-10 the first real release died at startup because validate.yml's secrets job
asked for pull-requests: read and release.yml's validate job granted contents: read only. Ordinary CI never
calls validate.yml that way, so nothing caught it.

It pins what each workflow may be: the files there are, the events that start each one, and the most each job may be
granted, with every action pinned to a commit. A new workflow, a new trigger, or a job that writes or asks for more
fails until the table below changes in the same pull request, where a reviewer sees it.

It also holds the one way a release goes out with no approval to betas of main. publish.yml publishes through the
release environment, which waits for the owner, unless its caller asks for the beta environment, which has no reviewer.
Only beta.yml may ask for that, only for main, and publish.yml must refuse anything but a beta version there.

And it holds what a full release has to get past before it asks for that approval: release.yml works out on every run
what it may build (main's commit, or for a fix to the stable release the head of patch/<version>, checked), checks on
every real release that Validate passed on that commit's tree, and builds that very commit.

It keeps the key that makes release tags with publish.yml's publish job: Beta and Release pass it on by name, and no
other job is given it or any other secret.

Last, it keeps npm packages out of the job that makes the zip: publish.yml's frame job alone runs them, and the zip is
made from a checkout of its own and that job's frame.js, checked.
Usage: python3 scripts/check_workflows.py [repo_root]
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import yaml

LEVEL = {"none": 0, "read": 1, "write": 2}
# Each workflow file there may be, the events that may start it, and the jobs that may be granted more than READ_ONLY,
# with the most each may have. Writing is the release's alone: publish.yml's publish job and the two jobs that call it.
RELEASE_WRITE = {"contents": "write", "id-token": "write", "attestations": "write"}
READ_ONLY = {"contents": "read", "actions": "read", "pull-requests": "read"}
WORKFLOWS = {
    "validate.yml": ({"pull_request", "schedule", "workflow_dispatch", "workflow_call"}, {}),
    "beta.yml": ({"schedule", "workflow_dispatch"}, {"beta": RELEASE_WRITE}),
    "release.yml": ({"workflow_dispatch"}, {"publish": RELEASE_WRITE}),
    "publish.yml": ({"workflow_call"}, {"publish": RELEASE_WRITE}),
}
# The release build restores no cache: a test job on main can save one under the key it would read.
NO_CACHE = {"publish.yml"}
PUBLISH = "./.github/workflows/publish.yml"
TAG_KEY = {"TAG_KEY": "${{ secrets.TAG_KEY }}"}
# An expression that reads a secret other than the run's own token.
SECRET = re.compile(r"\$\{\{(?:'[^']*'|(?!\}\}).)*secrets\b(?!-|\.GITHUB_TOKEN\b)", re.IGNORECASE)
# Node or npm, run or set up. In publish.yml only the frame job may have either.
NODE = re.compile(r"\b(setup-node|node|npm|npx|corepack|yarn|pnpm)\b")
# What publish.yml's jobs take from the ones before, and how the build job adds the panel.
TAKEN = [
    ("build", {"name": "frame-${{ inputs.version }}", "path": "${{ runner.temp }}/frame"}),
    ("publish", {"artifact-ids": "${{ needs.build.outputs.artifact }}"}),
]
ADD_PANEL = {
    "name": "Add the panel",
    "run": """\
mkdir custom_components/environment_control/frontend
cp frontend/src/host.js "$RUNNER_TEMP/frame/frame.js" custom_components/environment_control/frontend/
python3 scripts/check_frontend_safety.py
""",
}
RUNNER_TEMP = re.compile(r"runner[._]temp", re.IGNORECASE)
PINNED_ACTION = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@[0-9a-f]{40}$")


def permissions(block: object) -> dict[str, int]:
    """A permissions block as scope -> level. A missing block is treated as none, which is how this repo writes them."""
    if block in (None, {}):
        return {}
    if block == "read-all":
        return {"*": LEVEL["read"]}
    if block == "write-all":
        return {"*": LEVEL["write"]}
    if not isinstance(block, dict):
        raise ValueError(f"unexpected permissions block: {block!r}")
    return {scope: LEVEL[level] for scope, level in block.items()}


def granted(grant: dict[str, int], scope: str) -> int:
    return max(grant.get(scope, 0), grant.get("*", 0))


def triggers(spec: dict) -> set[str]:
    on = spec.get("on", spec.get(True))  # YAML 1.1 reads a bare on: as true
    return {on} if isinstance(on, str) else set(on or [])


def may_restore_cache(step: dict) -> bool:
    """Whether a step restores a cache or may start to: setup-node caches by itself, unless told not to, once a
    package.json at the root names npm as its package manager."""
    uses, given = str(step.get("uses")).lower(), step.get("with") or {}
    if "cache" in given or "actions/cache" in uses:
        return True
    return uses.startswith("actions/setup-node@") and given.get("package-manager-cache") is not False


def pinned_workflows(workflows: Path) -> list[str]:
    """Problems with what the workflows are, against WORKFLOWS: files, triggers, grants, actions and caches."""
    out = []
    files = {f.name for f in workflows.iterdir() if f.suffix in (".yml", ".yaml")}
    for name in sorted(files - WORKFLOWS.keys()):
        out.append(f"{name} isn't a workflow this check knows; add it to WORKFLOWS with its triggers and grants")
    for name in sorted(files & WORKFLOWS.keys()):
        spec = yaml.safe_load((workflows / name).read_text())
        allowed, writers = WORKFLOWS[name]
        if extra := triggers(spec) - allowed:
            out.append(f"{name} is started by {sorted(extra)}, which WORKFLOWS doesn't allow it")
        if spec.get("permissions") != {}:
            out.append(f"{name} grants {spec.get('permissions')!r} to every job; it must be {{}}, each job asking")
        for job_id, job in (spec.get("jobs") or {}).items():
            most = permissions(writers.get(job_id, READ_ONLY))
            for scope, level in permissions(job.get("permissions", spec.get("permissions"))).items():
                if level > granted(most, scope):
                    out.append(f"{name} job '{job_id}' asks for {scope} beyond what WORKFLOWS allows it")
            steps = job.get("steps") or []
            called = job.get("uses")
            if called and called not in {f"./.github/workflows/{f}" for f in files}:
                out.append(f"{name} job '{job_id}' calls {called}, which isn't one of the workflows here")
            for uses in [str(step["uses"]) for step in steps if "uses" in step]:
                if not PINNED_ACTION.match(uses):
                    out.append(f"{name} job '{job_id}' uses {uses}, which isn't an action pinned to a commit")
            if name in NO_CACHE and any(may_restore_cache(step) for step in steps):
                out.append(f"{name} job '{job_id}' may restore a cache, which a test job on main can write")
    return out


def unapproved_publishing(workflows: Path) -> list[str]:
    """Problems with who may publish without the owner's approval: beta.yml alone, for main, and only a beta."""
    out = []
    for caller in sorted(workflows.glob("*.yml")):
        spec = yaml.safe_load(caller.read_text())
        for job_id, job in (spec.get("jobs") or {}).items():
            if job.get("uses") != PUBLISH:
                continue
            asked = (job.get("with") or {}).get("environment", "release")
            wanted = "beta" if caller.name == "beta.yml" else "release"
            if asked != wanted:
                out.append(f"{caller.name} job '{job_id}' publishes through '{asked}', where it must use '{wanted}'")
    beta = yaml.safe_load((workflows / "beta.yml").read_text())
    if (beta.get("jobs") or {}).get("plan", {}).get("if") != "${{ github.ref == 'refs/heads/main' }}":
        out.append("beta.yml's plan job doesn't stop a run that isn't on main, and a beta needs no approval")
    needs = {job_id: [job.get("needs")] if isinstance(job.get("needs"), str) else job.get("needs") or []
             for job_id, job in beta["jobs"].items()}  # fmt: skip
    if any(job_id != "plan" and "plan" not in after for job_id, after in needs.items()):
        out.append("beta.yml has a job that doesn't wait for plan, which is what stops a run that isn't on main")
    publish = yaml.safe_load((workflows / "publish.yml").read_text())["jobs"]["publish"]
    if publish.get("environment") != "${{ inputs.environment }}":
        out.append("publish.yml's publish job doesn't run in the environment its caller asked for")
    guard = "\n".join(str(step.get("run", "")) for step in publish.get("steps") or [])
    if '"$ENVIRONMENT" = release' not in guard or "b[0-9]+$" not in guard:
        out.append("publish.yml doesn't refuse a version that isn't a beta outside the release environment")
    return out


def unchecked_releases(workflows: Path) -> list[str]:
    """Problems with what release.yml checks before it publishes, and with building the very commit it checked."""
    jobs = yaml.safe_load((workflows / "release.yml").read_text()).get("jobs") or {}
    publish, validated = jobs.get("publish") or {}, jobs.get("validated") or {}
    steps = validated.get("steps") or []
    out = []
    if "validated" not in str(publish.get("needs", "")):
        out.append("release.yml's publish job doesn't wait for validated, which works out what it may publish")
    plan = [step for step in steps if "scripts/release_branch.py" in str(step.get("run", ""))]
    if len(plan) != 1 or "if" in plan[0] or not plan[0].get("id"):
        out.append("release.yml doesn't work out on every run what it may build, in one step with an id")
        return out
    checked = f"${{{{ steps.{plan[0]['id']}.outputs.sha }}}}"
    if (validated.get("outputs") or {}).get("sha") != checked:
        out.append("release.yml's validated job doesn't hand on the commit it worked out")
    if (publish.get("with") or {}).get("ref") != "${{ needs.validated.outputs.sha }}":
        out.append("release.yml builds something other than the commit its validated job checked")
    tree = [step for step in steps if "tested-tree-" in str(step.get("run", ""))]
    if not tree or any(" ".join(str(step.get("if", "")).split()) != "${{ !inputs.dry_run }}" for step in tree):
        out.append("release.yml doesn't check on every real release that Validate passed on the tree it builds")
    elif any((step.get("env") or {}).get("SHA") != checked for step in tree):
        out.append("release.yml checks that Validate passed on a commit other than the one it builds")
    return out


def misplaced_secrets(workflows: Path) -> list[str]:
    """Problems with who gets the tag key, or any other secret."""
    out = []
    for path in sorted(workflows.glob("*.yml")):
        spec = yaml.safe_load(path.read_text())
        if SECRET.search(json.dumps(spec.get("env"))):
            out.append(f"{path.name} gives a secret to every job")
        for job_id, job in (spec.get("jobs") or {}).items():
            if job.get("secrets") != (TAG_KEY if job.get("uses") == PUBLISH else None):
                out.append(f"{path.name} job '{job_id}' must pass the tag key to publish.yml by name, and nothing else")
            own = {key: value for key, value in job.items() if key != "secrets"}
            if (path.name, job_id) != ("publish.yml", "publish") and SECRET.search(json.dumps(own)):
                out.append(f"{path.name} job '{job_id}' reads a secret, which only publish.yml's publish job may")
    return out


def packages_near_the_zip(workflows: Path) -> list[str]:
    """Problems with what npm packages can reach in a release: the sandboxed frame's page, and nothing else."""
    jobs = yaml.safe_load((workflows / "publish.yml").read_text())["jobs"]
    out = []
    for job_id, job in jobs.items():
        if job_id != "frame" and NODE.search(json.dumps(job.get("steps"))):
            out.append(f"publish.yml job '{job_id}' runs node or npm, which only the frame job may")
    taken = [
        (job_id, step.get("with"))
        for job_id, job in jobs.items()
        for step in job.get("steps") or []
        if str(step.get("uses")).startswith("actions/download-artifact@")
    ]
    if taken != TAKEN:
        out.append(
            "publish.yml must take the frame job's files outside the checkout, and the zip by the build's own id"
        )
    if (jobs["build"].get("outputs") or {}) != {"artifact": "${{ steps.upload.outputs.artifact-id }}"}:
        out.append("publish.yml's build job doesn't hand on the id of the zip it made")
    # The whole step, so one that skips it or carries on after a failure is refused too.
    if [step for step in jobs["build"]["steps"] if "run" in step and RUNNER_TEMP.search(str(step))] != [ADD_PANEL]:
        out.append("publish.yml's build job must add its own host.js and the frame's frame.js alone, then check them")
    if "outputs" in jobs["frame"]:
        out.append(
            "publish.yml's frame job must hand on its file alone: an output could end up in another job's script"
        )
    return out


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    workflows = root / ".github" / "workflows"
    problems, calls = [], 0
    for caller in sorted(workflows.glob("*.yml")):
        spec = yaml.safe_load(caller.read_text())
        for job_id, job in (spec.get("jobs") or {}).items():
            uses = job.get("uses", "")
            if not uses.startswith("./.github/workflows/"):
                continue
            calls += 1
            grant = permissions(job.get("permissions", spec.get("permissions")))
            called = yaml.safe_load((root / uses).read_text())
            for called_id, called_job in (called.get("jobs") or {}).items():
                wanted = permissions(called_job.get("permissions", called.get("permissions")))
                for scope, level in wanted.items():
                    if granted(grant, scope) < level:
                        need = next(name for name, n in LEVEL.items() if n == level)
                        problems.append(
                            f"{caller.name} job '{job_id}' calls {Path(uses).name}, whose job '{called_id}' needs "
                            f"{scope}: {need}, which the caller doesn't grant"
                        )
    problems += pinned_workflows(workflows)
    problems += unapproved_publishing(workflows)
    problems += unchecked_releases(workflows)
    problems += misplaced_secrets(workflows)
    problems += packages_near_the_zip(workflows)
    for p in problems:
        print(f"FAIL {p}")
    print(f"workflows: {'FAIL' if problems else 'PASS'} ({calls} calls checked)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
