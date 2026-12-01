"""A job that calls another workflow must grant every permission that workflow's jobs ask for.

GitHub caps a called workflow's jobs at what the calling job grants, and a workflow asking for more doesn't fail
until it is started: on 2026-11-10 the first real release died at startup because validate.yml's secrets job
asked for pull-requests: read and release.yml's validate job granted contents: read only. Ordinary CI never
calls validate.yml that way, so nothing caught it.

It also holds the one way a release goes out with no approval to betas of main. publish.yml publishes through the
release environment, which waits for the owner, unless its caller asks for the beta environment, which has no reviewer.
Only beta.yml may ask for that, only for main, and publish.yml must refuse anything but a beta version there.

And it holds what a full release has to get past before it asks for that approval: release.yml works out on every run
what it may build (main's commit, or for a fix to the stable release the head of patch/<version>, checked), checks on
every real release that Validate passed on that commit's tree, and builds that very commit.
Usage: python3 scripts/check_workflows.py [repo_root]
"""

from __future__ import annotations

import sys
from pathlib import Path

import yaml

LEVEL = {"none": 0, "read": 1, "write": 2}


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


def unapproved_publishing(workflows: Path) -> list[str]:
    """Problems with who may publish without the owner's approval: beta.yml alone, for main, and only a beta."""
    out = []
    for caller in sorted(workflows.glob("*.yml")):
        spec = yaml.safe_load(caller.read_text())
        for job_id, job in (spec.get("jobs") or {}).items():
            if job.get("uses") != "./.github/workflows/publish.yml":
                continue
            asked = (job.get("with") or {}).get("environment", "release")
            wanted = "beta" if caller.name == "beta.yml" else "release"
            if asked != wanted:
                out.append(f"{caller.name} job '{job_id}' publishes through '{asked}', where it must use '{wanted}'")
    beta = yaml.safe_load((workflows / "beta.yml").read_text())
    if "refs/heads/main" not in str((beta.get("jobs") or {}).get("plan", {}).get("if", "")):
        out.append("beta.yml's plan job doesn't stop a run that isn't on main, and a beta needs no approval")
    if any(job_id != "plan" and "plan" not in str(job.get("needs", "")) for job_id, job in beta["jobs"].items()):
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
    problems += unapproved_publishing(workflows)
    problems += unchecked_releases(workflows)
    for p in problems:
        print(f"FAIL {p}")
    print(f"workflows: {'FAIL' if problems else 'PASS'} ({calls} calls checked)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
