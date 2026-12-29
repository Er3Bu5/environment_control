"""What the Release workflow builds: main's commit as always, or the checked head of a fix to the stable release."""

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

MAIN = "refs/heads/main"
PROTECTED = ["deletion", "non_fast_forward", "pull_request", "required_status_checks"]


def _git(repo: Path, *args: str) -> str:
    cmd = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=nobody", "-c", "commit.gpgsign=false", *args]
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout.strip()  # noqa: S603


class Repo:
    """main released 1.0.0, then moved on with work that isn't ready and a beta of it. patch/1.0.1, as the checkout
    sees it on GitHub, holds 1.0.0 and one fix."""

    def __init__(self, root: Path) -> None:
        self.root = root
        _git(root, "init", "-q", "-b", "main")
        self.before = self.commit("Zone page: 0.9")
        _git(root, "tag", "v1.0.0b9")
        self.commit("Zone page: 1.0.0")
        _git(root, "tag", "v1.0.0")
        self.commit("Unfinished work")
        _git(root, "tag", "v1.0.1b1")
        self.main = _git(root, "rev-parse", "HEAD")
        self.fix = self.branch("patch/1.0.1", "v1.0.0", "Fix the thing")

    def commit(self, text: str) -> str:
        (self.root / "file").write_text(text)
        _git(self.root, "add", "-A")
        _git(self.root, "commit", "-q", "-m", text)
        return _git(self.root, "rev-parse", "HEAD")

    def branch(self, name: str, start: str, fix: str) -> str:
        _git(self.root, "checkout", "-q", "--detach", start)
        head = self.commit(fix)
        _git(self.root, "update-ref", f"refs/remotes/origin/{name}", head)
        _git(self.root, "checkout", "-q", "main")
        return head


@pytest.fixture
def repo(tmp_path, monkeypatch) -> Repo:
    monkeypatch.chdir(tmp_path)
    return Repo(tmp_path)


def _plan(repo: Repo, version: str, patch=True, *, dry_run=False, ref=MAIN, rules=PROTECTED):
    return release_branch.plan(version, patch, dry_run, ref, repo.main, lambda branch: rules)


def _refusal(*args, **kwargs) -> str:
    sha, lines = _plan(*args, **kwargs)
    assert sha is None
    return " ".join(lines)


@pytest.mark.parametrize("version", ["1.0.0", "1.1.0", "1.0.1b3"])
def test_main_builds_its_own_commit_as_it_always_has(repo, version) -> None:
    assert release_branch.plan(version, False, False, MAIN, repo.main, lambda b: pytest.fail("asked")) == (
        repo.main,
        [],
    )


@pytest.mark.parametrize("dry_run", [False, True])
def test_a_fix_to_the_stable_release_builds_its_patch_branch(repo, dry_run) -> None:
    sha, summary = _plan(repo, "1.0.1", dry_run=dry_run)
    assert sha == repo.fix
    assert summary[0] == f"A fix to the stable release v1.0.0, built from patch/1.0.1 at {repo.fix}. What it adds:"
    assert summary[2:] == [f"- {repo.fix[:7]} Fix the thing"]


@pytest.mark.parametrize(
    ("version", "expected"),
    [
        ("1.0.1b2", "A fix to the stable release is a full release such as 1.0.1, never a beta."),
        # Only the stable release's next patch, so a fix never skips a number or jumps to a new minor.
        ("1.0.2", "The stable release is v1.0.0, so a fix to it is 1.0.1, from patch/1.0.1."),
        ("1.1.0", "The stable release is v1.0.0, so a fix to it is 1.0.1, from patch/1.0.1."),
    ],
)
def test_a_fix_is_the_stable_release_next_patch(repo, version, expected) -> None:
    assert _refusal(repo, version) == expected


def test_a_fix_already_released_is_not_released_again(repo) -> None:
    _git(repo.root, "tag", "v1.0.1", repo.fix)
    assert "so a fix to it is 1.0.2" in _refusal(repo, "1.0.1")


def test_there_is_nothing_to_fix_before_a_full_release(repo) -> None:
    _git(repo.root, "tag", "-d", "v1.0.0")
    assert _refusal(repo, "0.1.1") == "There's no full release to fix yet."


def test_a_fix_needs_its_branch(repo) -> None:
    _git(repo.root, "update-ref", "-d", "refs/remotes/origin/patch/1.0.1")
    assert _refusal(repo, "1.0.1").startswith("There's no patch/1.0.1 branch. Make it from v1.0.0")


def test_a_fix_starts_from_the_stable_release_tag(repo) -> None:
    repo.branch("patch/1.0.1", repo.before, "Fix the thing on 0.9")
    assert _refusal(repo, "1.0.1").startswith("patch/1.0.1 doesn't start from v1.0.0.")
    # Once 1.0.1 is out, the next fix starts from its tag: one branched from 1.0.0 again would take 1.0.1's fix back.
    _git(repo.root, "tag", "v1.0.1", repo.fix)
    repo.branch("patch/1.0.2", "v1.0.0", "Fix another thing")
    assert _refusal(repo, "1.0.2").startswith("patch/1.0.2 doesn't start from v1.0.1.")
    good = repo.branch("patch/1.0.2", "v1.0.1", "Fix another thing")
    assert _plan(repo, "1.0.2")[0] == good


@pytest.mark.parametrize(
    ("rules", "missing"),
    [
        ([], "non_fast_forward, pull_request, required_status_checks"),
        (["deletion", "non_fast_forward", "required_status_checks"], "pull_request"),
        (["pull_request", "non_fast_forward"], "required_status_checks"),
    ],
)
def test_a_patch_branch_is_held_the_way_main_is(repo, rules, missing) -> None:
    assert f"(no {missing} rule)" in _refusal(repo, "1.0.1", rules=rules)


@pytest.mark.parametrize("patch", [False, True])
def test_a_real_release_runs_from_main_only(repo, patch) -> None:
    for ref in ("refs/heads/patch/1.0.1", "refs/heads/dev", "refs/heads/feat/zones", "refs/tags/v1.0.0"):
        assert _refusal(repo, "1.0.1", patch, ref=ref).startswith(f"A release runs from main, not {ref}.")


def test_a_dry_run_may_run_from_any_branch(repo) -> None:
    assert _plan(repo, "1.0.1", False, dry_run=True, ref="refs/heads/feat/zones") == (repo.main, [])
    assert _plan(repo, "1.0.1", True, dry_run=True, ref="refs/heads/feat/zones")[0] == repo.fix
    assert "so a fix to it is 1.0.1" in _refusal(repo, "1.0.2", True, dry_run=True, ref="refs/heads/feat/zones")


def test_what_the_person_typed_is_never_repeated_back(repo) -> None:
    typed = "1.0.1\n::set-output name=x::y"
    assert "set-output" not in _refusal(repo, typed)


def _main(repo: Repo, *args: str) -> int:
    return release_branch.main(["release_branch.py", *args])


def test_the_workflow_step_hands_on_the_commit_to_build_first(repo, capsys, monkeypatch) -> None:
    monkeypatch.setattr(release_branch, "_rules", lambda branch: PROTECTED)
    assert _main(repo, "1.0.1", "true", "false", MAIN, repo.main) == 0
    out = capsys.readouterr().out.splitlines()
    assert out[0] == f"sha={repo.fix}"
    assert out[1].startswith("A fix to the stable release v1.0.0")
    assert _main(repo, "1.1.0", "false", "false", MAIN, repo.main) == 0
    assert capsys.readouterr().out == f"sha={repo.main}\n"


def test_the_workflow_step_refuses_when_it_cannot_read_the_rules(repo, capsys, monkeypatch) -> None:
    def fail(branch: str) -> list[str]:
        raise subprocess.CalledProcessError(1, "gh")

    monkeypatch.setattr(release_branch, "_rules", fail)
    assert _main(repo, "1.0.1", "true", "false", MAIN, repo.main) == 1
    assert capsys.readouterr().out.startswith("Couldn't read the rules")


def test_the_workflow_step_refuses_a_short_sha(capsys) -> None:
    assert release_branch.main(["release_branch.py", "1.0.1", "true", "false", MAIN, "abc1234"]) == 2
    assert "isn't a full commit SHA" in capsys.readouterr().err
