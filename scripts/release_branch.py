"""What a Release run builds: its own commit, as always, or the patch/<version> branch of a fix to the stable release.

A fix to the stable release, made while main holds work that isn't ready, goes out from a short-lived branch named
patch/<version>, branched from the stable release's tag. Release still runs from main, so the workflow that checks and
builds the fix is main's own and the release environment keeps accepting main only: no other branch's copy of the
workflow, nor any older one, ever reaches it. Asked for a patch, this resolves the branch's head once, and checks that
the version is the stable release's next patch, that the branch starts from that release's tag, so it keeps every
earlier fix, and that GitHub's rules hold the branch the way they hold main: changes only through a pull request with
the checks passed, and no history rewritten. A real release runs from main only; a dry run publishes nothing, so it may
run from any branch.

Run by the Release workflow before anything is built, from a checkout with every branch and tag. Prints sha=<the commit
to build> as a GitHub Actions output on its first line and the run's summary after it, or why it refuses, with exit 1.
Usage: python3 scripts/release_branch.py <version> <patch> <dry_run> <ref> <commit>
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from collections.abc import Callable, Iterable

FULL = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
FULL_TAG = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
MAIN = "refs/heads/main"
# What main's ruleset holds it to, less deletion: a patch branch is deleted once its release is out, and its tag keeps
# the commit.
PROTECTED = {"pull_request", "required_status_checks", "non_fast_forward"}


def stable(tags: Iterable[str]) -> str | None:
    """The newest full release tag. Betas don't count: the stable channel never offered them."""
    found = [(tuple(int(n) for n in m.groups()), t) for t in tags if (m := FULL_TAG.match(t))]
    return max(found)[1] if found else None


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    # Fixed subcommands; the only values passed in are a release tag matching FULL_TAG, a commit matching COMMIT and a
    # branch named after a version matching FULL.
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False)  # noqa: S603, S607


def _rules(branch: str) -> list[str]:
    """The types of the repository rules GitHub applies to the branch."""
    cmd = ["gh", "api", f"repos/{os.environ['GH_REPO']}/rules/branches/{branch}", "--jq", ".[].type"]
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout.split()  # noqa: S603


def plan(
    version: str, patch: bool, dry_run: bool, ref: str, commit: str, rules_of: Callable[[str], list[str]] | None = None
) -> tuple[str | None, list[str]]:
    """The commit to build and the run's summary, or None and why the run may not go ahead.

    The version the person typed is repeated back only once it is known to be one: refusals go into the run's log as a
    workflow command's text.
    """
    if not dry_run and ref != MAIN:
        return None, [f"A release runs from main, not {ref}. For a fix to the stable release, run it from main too."]
    if not patch:
        return commit, []
    if not FULL.match(version):
        return None, ["A fix to the stable release is a full release such as 1.0.1, never a beta."]
    latest = stable(_git("tag", "--list", "v*").stdout.split())
    if latest is None:
        return None, ["There's no full release to fix yet."]
    m = FULL_TAG.match(latest)
    assert m
    major, minor, patch_number = m.groups()
    fix = f"{major}.{minor}.{int(patch_number) + 1}"
    if version != fix:
        return None, [f"The stable release is {latest}, so a fix to it is {fix}, from patch/{fix}."]
    branch = f"patch/{fix}"
    head = _git("rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}^{{commit}}").stdout.strip()
    if not COMMIT.match(head):
        return None, [
            f"There's no {branch} branch. Make it from {latest}: see Fixing a released version in the README."
        ]
    if _git("merge-base", "--is-ancestor", latest, head).returncode != 0:
        return None, [f"{branch} doesn't start from {latest}. Branch it from that tag, so it keeps all {latest} has."]
    missing = PROTECTED - set((rules_of or _rules)(branch))
    if missing:
        return None, [
            f"{branch} isn't held the way main is (no {', '.join(sorted(missing))} rule), so a change could reach it "
            "without a pull request. Add the patch/* ruleset the README describes, then Release again."
        ]
    added = _git("log", "--no-merges", "--format=- %h %s", f"{latest}..{head}").stdout.splitlines()
    return head, [f"A fix to the stable release {latest}, built from {branch} at {head}. What it adds:", "", *added]


def main(argv: list[str]) -> int:
    if len(argv) != 6:
        print("usage: release_branch.py <version> <patch> <dry_run> <ref> <commit>", file=sys.stderr)
        return 2
    version, patch, dry_run, ref, commit = argv[1:]
    if not COMMIT.match(commit):
        print(f"{commit!r} isn't a full commit SHA", file=sys.stderr)
        return 2
    try:
        sha, lines = plan(version, patch == "true", dry_run == "true", ref, commit)
    except subprocess.CalledProcessError:
        # Never guess: without the rules, a branch that takes changes outside a pull request could be released.
        sha, lines = None, ["Couldn't read the rules GitHub applies to the patch branch. Release again."]
    if sha is None:
        print(" ".join(lines))
        return 1
    print(f"sha={sha}")
    for line in lines:
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
