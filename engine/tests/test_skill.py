from pathlib import Path

import pytest

from app.skill.loader import SkillError, load_skill, public_skill


def test_skill_loads_and_cites_sources():
    skill = load_skill()
    assert skill["skill"]["id"] == "squat"
    assert len(skill["criteria"]) >= 12
    ids = {c["id"] for c in skill["criteria"]}
    assert {"depth", "bar_path_midfoot", "hip_drive", "gaze_direction"}.issubset(ids)

    for criterion in skill["criteria"]:
        src = criterion["source"]
        assert isinstance(src.get("reference_page"), int)
        assert 1 <= src["reference_page"] <= 35  # reference pages 1-35
        assert src.get("pdf_page") == src["reference_page"] + 3
        assert src.get("quote")
        assert criterion["observability"]["from_side_view"] in {"yes", "partial", "no"}

    modes = {c["id"]: c["evaluation"] for c in skill["criteria"]}
    assert modes["depth"] == "deterministic"
    assert modes["bar_path_midfoot"] == "deterministic"
    assert modes["back_angle"] == "agent"
    assert modes["stance_width_toe_out"] == "not_assessable"


def test_threshold_provenance_is_explicit():
    skill = load_skill()
    for criterion in skill["criteria"]:
        if criterion["evaluation"] != "deterministic":
            continue
        m = criterion["measurement"]
        assert m["threshold_provenance"] in {"document", "implementation_assumption"}
        assert isinstance(m["threshold"], (int, float))
        for aid in m.get("assumption_ids", []):
            assert aid in skill["assumptions_by_id"]

    by_id = skill["criteria_by_id"]
    assert by_id["depth"]["measurement"]["threshold_provenance"] == "document"
    assert by_id["bar_path_midfoot"]["measurement"]["threshold_provenance"] == "implementation_assumption"


def test_assumptions_are_disclosed():
    skill = load_skill()
    for assumption in skill["assumptions"]:
        assert assumption["id"]
        assert assumption.get("rationale")
        assert assumption.get("disclosed_to_user") is True


def test_public_skill_hides_internal_maps():
    public = public_skill(load_skill())
    assert "criteria_by_id" not in public
    assert "assumptions_by_id" not in public
    assert public["instructions_markdown"]
    assert public["meta"]["criteria_sha"]


def test_missing_skill_directory_raises(tmp_path: Path):
    with pytest.raises(SkillError):
        load_skill(tmp_path)
