"""scripts/check_workflows.py holds what a full release has to get past before it asks for the owner's approval."""

import importlib.util
import shutil
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).parents[1]
_spec = importlib.util.spec_from_file_location("check_workflows", ROOT / "scripts" / "check_workflows.py")
assert _spec and _spec.loader
check_workflows = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_workflows)


def _validated_step(release: dict, needle: str) -> dict:
    return next(step for step in release["jobs"]["validated"]["steps"] if needle in str(step.get("run", "")))


def _drop_branch_check(release: dict) -> None:
    release["jobs"]["validated"]["steps"].remove(_validated_step(release, "scripts/release_branch.py"))


def _branch_check_on_real_runs_only(release: dict) -> None:
    _validated_step(release, "scripts/release_branch.py")["if"] = "${{ !inputs.dry_run }}"


def _tree_check_skipped_on_patch_branches(release: dict) -> None:
    _validated_step(release, "tested-tree-")["if"] = "${{ !inputs.dry_run && github.ref == 'refs/heads/main' }}"


def _drop_tree_check(release: dict) -> None:
    release["jobs"]["validated"]["steps"].remove(_validated_step(release, "tested-tree-"))


def _build_another_commit(release: dict) -> None:
    release["jobs"]["publish"]["with"]["ref"] = "${{ inputs.ref }}"


def _publish_without_waiting(release: dict) -> None:
    del release["jobs"]["publish"]["needs"]


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        (_drop_branch_check, "doesn't check on every run that its branch may release that version"),
        (_branch_check_on_real_runs_only, "doesn't check on every run that its branch may release that version"),
        (_tree_check_skipped_on_patch_branches, "doesn't check on every real release that Validate passed"),
        (_drop_tree_check, "doesn't check on every real release that Validate passed"),
        (_build_another_commit, "builds something other than the commit its validated job checked"),
        (_publish_without_waiting, "publish job doesn't wait for validated"),
    ],
)
def test_a_release_that_skips_a_check_is_caught(tmp_path, monkeypatch, capsys, change, expected) -> None:
    workflows = tmp_path / ".github" / "workflows"
    shutil.copytree(ROOT / ".github" / "workflows", workflows)
    monkeypatch.setattr("sys.argv", ["check_workflows.py", str(tmp_path)])
    assert check_workflows.main() == 0, capsys.readouterr().out
    capsys.readouterr()

    release = yaml.safe_load((workflows / "release.yml").read_text())
    change(release)
    (workflows / "release.yml").write_text(yaml.safe_dump(release, sort_keys=False))
    assert check_workflows.main() == 1
    assert expected in capsys.readouterr().out
