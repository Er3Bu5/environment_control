"""Which branch a Release run may publish from, and which version it may publish there.

main publishes as it always has. A fix to the stable release, made while main holds work that isn't ready, publishes
from a short-lived branch named patch/<version>, branched from the stable release's tag. There the version has to be
the stable release's next patch, the branch has to start from that release's tag, so it keeps every earlier fix, and
the branch has to take changes the way main does: only through a pull request, with the checks passed, and no history
rewritten. A dry run publishes nothing, so it may build any branch.

Run by the Release workflow before anything is built. Prints a line for the run's summary, or why it refuses, and exits
1 when it refuses. Usage: python3 scripts/release_branch.py <version> <ref> <commit> <dry_run> <rules>, where rules
are the types of the repository rules on the branch, comma separated, as GitHub lists them.
"""

from __future__ import annotations

import re
import subprocess
import sys
from collections.abc import Callable, Iterable

FULL = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
FULL_TAG = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
MAIN = "refs/heads/main"
PATCH = "refs/heads/patch/"
# What main's ruleset holds it to, less deletion: a patch branch is deleted once its release is out, and its tag keeps
# the commit.
PROTECTED = {"pull_request", "required_status_checks", "non_fast_forward"}


def stable(tags: Iterable[str]) -> str | None:
    """The newest full release tag. Betas don't count: the stable channel never offered them."""
    found = [(tuple(int(n) for n in m.groups()), t) for t in tags if (m := FULL_TAG.match(t))]
    return max(found)[1] if found else None


def refusal(
    version: str, ref: str, dry_run: bool, tags: Iterable[str], starts_from: Callable[[str], bool], rules: Iterable[str]
) -> str | None:
    """Why this run may not go ahead, or None when it may.

    The version the person typed is never repeated back: it goes into the run's log as a workflow command's text.
    """
    if ref == MAIN:
        return None
    if not ref.startswith(PATCH):
        if dry_run:
            return None
        return f"A release is published from main, or from patch/<version> for a fix to the stable release, not {ref}."
    branch = ref.removeprefix("refs/heads/")
    named = ref.removeprefix(PATCH)
    if version != named:
        return f"{branch} can release only {named}."
    if not FULL.match(named):
        return f"{branch} isn't named after a full release such as 1.0.1: a fix to the stable release is never a beta."
    latest = stable(tags)
    if latest is None:
        return "There's no full release to fix yet."
    m = FULL_TAG.match(latest)
    assert m
    major, minor, patch = m.groups()
    fix = f"{major}.{minor}.{int(patch) + 1}"
    if named != fix:
        return f"The stable release is {latest}, so a fix to it is {fix}, released from patch/{fix}."
    if not starts_from(latest):
        return f"{branch} doesn't start from {latest}. Branch it from that tag, so it keeps everything {latest} has."
    missing = PROTECTED - set(rules)
    if missing:
        return (
            f"{branch} isn't protected the way main is (no {', '.join(sorted(missing))} rule), so a change could reach "
            "it without a pull request. Add the patch/* ruleset described in the README, then Release again."
        )
    return None


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    # Fixed subcommands; the only values passed in are a release tag matching FULL_TAG and a commit matching COMMIT.
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False)  # noqa: S603, S607


def main(argv: list[str]) -> int:
    if len(argv) != 6:
        print("usage: release_branch.py <version> <ref> <commit> <dry_run> <rules>", file=sys.stderr)
        return 2
    version, ref, commit, dry_run, rules = argv[1:]
    if not COMMIT.match(commit):
        print(f"{commit!r} isn't a full commit SHA", file=sys.stderr)
        return 2
    tags = _git("tag", "--list", "v*").stdout.split()
    problem = refusal(
        version,
        ref,
        dry_run == "true",
        tags,
        lambda tag: _git("merge-base", "--is-ancestor", tag, commit).returncode == 0,
        [r for r in rules.split(",") if r],
    )
    if problem:
        print(problem)
        return 1
    if ref.startswith(PATCH):
        print(f"A fix to the stable release {stable(tags)}, built from {ref.removeprefix('refs/heads/')} at {commit}.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
