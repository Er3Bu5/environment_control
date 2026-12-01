"""The Release workflow's check of which branch may publish which version: main, or a fix to the stable release."""

import importlib.util
import subprocess
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location(
    "release_branch", Path(__file__).parents[1] / "scripts" / "release_branch.py"
)
assert _spec and _spec.loader
release_branch = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(release_branch)

PROTECTED = ["deletion", "non_fast_forward", "pull_request", "required_status_checks"]
# Betas of main's unfinished work, numbered after the stable release, are out alongside it.
TAGS = ["v0.9.0", "v1.0.0b9", "v1.0.0", "v1.0.1b1", "v1.0.1b2"]
PATCH = "refs/heads/patch/1.0.1"


def _refusal(version: str, ref: str, *, dry_run=False, tags=TAGS, starts_from=True, rules=PROTECTED) -> str | None:
    return release_branch.refusal(version, ref, dry_run, tags, lambda tag: starts_from, rules)


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0", "1.0.1b3", "2.0.0"])
def test_main_publishes_as_it_always_has(version) -> None:
    assert _refusal(version, "refs/heads/main", tags=[], starts_from=False, rules=[]) is None


def test_a_fix_to_the_stable_release_publishes_from_its_patch_branch() -> None:
    assert _refusal("1.0.1", PATCH) is None
    assert _refusal("1.0.1", PATCH, dry_run=True) is None


@pytest.mark.parametrize(
    ("version", "ref", "tags", "expected"),
    [
        # The version has to be the one the branch is named after.
        ("1.0.2", PATCH, TAGS, "patch/1.0.1 can release only 1.0.1."),
        ("1.0.1b3", PATCH, TAGS, "patch/1.0.1 can release only 1.0.1."),
        # Never a beta: the stable channel would never be offered it.
        ("1.0.1b3", "refs/heads/patch/1.0.1b3", TAGS, "isn't named after a full release"),
        # Only the stable release's next patch, so a fix never skips a number or jumps to a new minor.
        ("1.0.2", "refs/heads/patch/1.0.2", TAGS, "The stable release is v1.0.0, so a fix to it is 1.0.1"),
        ("1.1.0", "refs/heads/patch/1.1.0", TAGS, "The stable release is v1.0.0, so a fix to it is 1.0.1"),
        # Released already: the newest full release is now 1.0.1, so this would publish it twice.
        ("1.0.1", PATCH, [*TAGS, "v1.0.1"], "The stable release is v1.0.1, so a fix to it is 1.0.2"),
        ("0.1.1", "refs/heads/patch/0.1.1", ["v0.1.0b1", "v0.1.0b2"], "There's no full release to fix yet."),
    ],
)
def test_a_patch_branch_releases_only_the_stable_release_next_patch(version, ref, tags, expected) -> None:
    assert expected in (_refusal(version, ref, tags=tags) or "")


def test_a_patch_branch_has_to_start_from_the_stable_release_tag() -> None:
    assert "doesn't start from v1.0.0" in (_refusal("1.0.1", PATCH, starts_from=False) or "")


@pytest.mark.parametrize(
    ("rules", "missing"),
    [
        ([], "non_fast_forward, pull_request, required_status_checks"),
        (["deletion", "non_fast_forward", "required_status_checks"], "pull_request"),
        (["pull_request", "non_fast_forward"], "required_status_checks"),
    ],
)
def test_a_patch_branch_has_to_be_protected_the_way_main_is(rules, missing) -> None:
    assert f"no {missing} rule" in (_refusal("1.0.1", PATCH, rules=rules) or "")


def test_any_other_branch_may_dry_run_but_never_publish() -> None:
    assert _refusal("1.0.1", "refs/heads/feat/zones", dry_run=True, rules=[]) is None
    for ref in ("refs/heads/feat/zones", "refs/heads/dev", "refs/tags/v1.0.0", "refs/heads/release/1.0.1"):
        assert "from main, or from patch/<version>" in (_refusal("1.0.1", ref, rules=PROTECTED) or "")


def test_a_patch_branch_is_checked_on_a_dry_run_too() -> None:
    assert "can release only 1.0.1" in (_refusal("1.0.2", PATCH, dry_run=True) or "")


def test_what_the_person_typed_is_never_repeated_back() -> None:
    typed = "1.0.1\n::set-output name=x::y"
    for ref in (PATCH, "refs/heads/feat/zones"):
        assert "set-output" not in (_refusal(typed, ref) or "")


def _git(repo: Path, *args: str) -> str:
    cmd = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=nobody", "-c", "commit.gpgsign=false", *args]
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout.strip()  # noqa: S603


def _commit(repo: Path, text: str) -> str:
    (repo / "file").write_text(text)
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", text)
    return _git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path, monkeypatch):
    """main released 1.0.0 and moved on with work that isn't ready; patch/1.0.1 holds 1.0.0 and one fix."""
    _git(tmp_path, "init", "-q", "-b", "main")
    before = _commit(tmp_path, "0.9")
    _git(tmp_path, "tag", "v1.0.0b9", before)
    _git(tmp_path, "tag", "v1.0.0", _commit(tmp_path, "1.0.0"))
    _git(tmp_path, "tag", "v1.0.1b1", _commit(tmp_path, "unfinished"))
    _git(tmp_path, "checkout", "-q", "-b", "patch/1.0.1", "v1.0.0")
    fix = _commit(tmp_path, "1.0.0 and the fix")
    _git(tmp_path, "checkout", "-q", "-b", "patch/wrong", before)
    wrong = _commit(tmp_path, "0.9 and the fix")
    monkeypatch.chdir(tmp_path)
    return tmp_path, fix, wrong


def test_the_workflow_step_passes_a_fix_branched_from_the_stable_tag(repo, capsys) -> None:
    _, fix, _ = repo
    assert release_branch.main(["release_branch.py", "1.0.1", PATCH, fix, "false", ",".join(PROTECTED)]) == 0
    assert capsys.readouterr().out == f"A fix to the stable release v1.0.0, built from patch/1.0.1 at {fix}.\n"


def test_the_workflow_step_refuses_a_fix_that_leaves_out_the_stable_release(repo, capsys) -> None:
    root, fix, wrong = repo
    assert release_branch.main(["release_branch.py", "1.0.1", PATCH, wrong, "false", ",".join(PROTECTED)]) == 1
    assert "doesn't start from v1.0.0" in capsys.readouterr().out
    # Once 1.0.1 is out, the next fix starts from its tag: one branched from 1.0.0 again would drop it.
    _git(root, "tag", "v1.0.1", fix)
    _git(root, "checkout", "-q", "-b", "patch/1.0.2", "v1.0.0")
    again = _commit(root, "1.0.0 and a second fix")
    argv = ["release_branch.py", "1.0.2", "refs/heads/patch/1.0.2", again, "false", ",".join(PROTECTED)]
    assert release_branch.main(argv) == 1
    assert "doesn't start from v1.0.1" in capsys.readouterr().out


def test_the_workflow_step_refuses_a_short_sha(capsys) -> None:
    assert release_branch.main(["release_branch.py", "1.0.1", PATCH, "abc1234", "false", ""]) == 2
    assert "isn't a full commit SHA" in capsys.readouterr().err
