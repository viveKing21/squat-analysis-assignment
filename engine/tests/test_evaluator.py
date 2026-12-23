import copy
from pathlib import Path

import yaml

from app.skill import evaluator
from app.skill.loader import load_skill


def _rep(rep_index: int = 1, **metric_overrides) -> dict:
    metrics = {
        "depth_margin": 0.02,
        "max_abs_bar_deviation_foot_lengths": 0.04,
        "signed_bar_deviation_at_bottom_foot_lengths": 0.02,
        "bottom_back_angle_deg": 48.0,
        "early_ascent_back_angle_deg": 46.0,
        "back_angle_change_early_ascent_deg": -2.0,
        "hip_vertical_rise_early_ascent": 0.02,
    }
    metrics.update(metric_overrides)
    return {
        "rep_index": rep_index,
        "start_frame": 0,
        "bottom_frame": 24,
        "early_ascent_frame": 28,
        "end_frame": 48,
        "start_time_s": 0.0,
        "bottom_time_s": 2.0,
        "early_ascent_time_s": 2.33,
        "end_time_s": 4.0,
        "descent_s": 2.0,
        "ascent_s": 2.0,
        "bar_worst_frame": 24,
        "bar_worst_time_s": 2.0,
        "metrics": metrics,
        "quality": {
            "pose_valid_at_bottom": True,
            "hip_visibility_bottom": 0.95,
            "knee_visibility_bottom": 0.95,
            "ankle_visibility_bottom": 0.95,
            "shoulder_visibility_bottom": 0.95,
            "foot_visibility_mean": 0.9,
            "bar_coverage_rep": 1.0,
            "bar_confidence_rep": 0.8,
        },
    }


def _bar(quality_ok: bool = True) -> dict:
    return {"available": True, "quality_ok": quality_ok, "confidence_mean": 0.8, "observed_fraction": 1.0}


def _midfoot(available: bool = True) -> dict:
    return {"available": available, "x": 0.6, "foot_length": 0.15, "facing": -1}


def _by_id(findings: list[dict], criterion_id: str, rep_index: int = 1) -> dict:
    for f in findings:
        if f["criterion_id"] == criterion_id and f["rep_index"] == rep_index:
            return f
    raise AssertionError(f"missing finding {criterion_id} rep {rep_index}")


def test_depth_and_bar_verdicts_follow_skill_thresholds():
    skill = load_skill()
    findings = evaluator.evaluate_deterministic(skill, [_rep(1), _rep(2)], _bar(), _midfoot())
    assert len(findings) == 4  # 2 deterministic criteria x 2 reps
    depth = _by_id(findings, "depth")
    assert depth["verdict"] == "meets_standard"
    assert depth["provenance"] == "document"
    assert depth["source"]["reference_page"] == 2
    assert depth["frame_index"] == 24
    assert depth["measurement"]["value"] == 0.02
    assert depth["measurement"]["met"] is True

    bar = _by_id(findings, "bar_path_midfoot")
    assert bar["verdict"] == "meets_standard"
    assert bar["provenance"] == "implementation_assumption"
    assert bar["source"]["reference_page"] == 11


def test_depth_fails_when_above_parallel():
    skill = load_skill()
    findings = evaluator.evaluate_deterministic(skill, [_rep(depth_margin=-0.04)], _bar(), _midfoot())
    depth = _by_id(findings, "depth")
    assert depth["verdict"] == "does_not_meet_standard"
    assert depth["measurement"]["met"] is False
    assert "above the top of the patella" in depth["explanation"]


def test_changing_rule_in_skill_changes_verdict_without_code_change(tmp_path: Path):
    """The reviewer demo: edit criteria.yaml, next evaluation uses the new rule."""
    criteria = yaml.safe_load((Path(__file__).resolve().parents[2] / "skills" / "squat" / "criteria.yaml").read_text())
    # Sanity: default depth threshold 0.0 fails for -0.04.
    base_skill = load_skill()
    assert _by_id(evaluator.evaluate_deterministic(base_skill, [_rep(depth_margin=-0.04)], _bar(), _midfoot()), "depth")["verdict"] == "does_not_meet_standard"

    for criterion in criteria["criteria"]:
        if criterion["id"] == "depth":
            criterion["measurement"]["threshold"] = -0.05  # simulated document change
    skill_dir = tmp_path / "squat"
    skill_dir.mkdir()
    (skill_dir / "criteria.yaml").write_text(yaml.safe_dump(criteria, sort_keys=False))
    (skill_dir / "SKILL.md").write_text((Path(__file__).resolve().parents[2] / "skills" / "squat" / "SKILL.md").read_text())
    changed = load_skill(skill_dir)
    verdict = _by_id(evaluator.evaluate_deterministic(changed, [_rep(depth_margin=-0.04)], _bar(), _midfoot()), "depth")["verdict"]
    assert verdict == "meets_standard"


def test_bar_path_fails_and_uses_worst_frame():
    skill = load_skill()
    rep = _rep(max_abs_bar_deviation_foot_lengths=0.35, signed_bar_deviation_at_bottom_foot_lengths=0.30)
    rep["bar_worst_frame"] = 21
    rep["bar_worst_time_s"] = 1.75
    bar = _by_id(evaluator.evaluate_deterministic(skill, [rep], _bar(), _midfoot()), "bar_path_midfoot")
    assert bar["verdict"] == "does_not_meet_standard"
    assert bar["frame_index"] == 21
    assert bar["time_s"] == 1.75
    assert "forward of the midfoot" in bar["measurement_summary"]
    assert "implementation tolerance" in bar["measurement_summary"]


def test_cannot_assess_when_tracking_or_bar_unreliable():
    skill = load_skill()

    rep = _rep(depth_margin=-0.05)
    rep["quality"]["pose_valid_at_bottom"] = False
    findings = evaluator.evaluate_deterministic(skill, [rep], _bar(), _midfoot())
    depth = _by_id(findings, "depth")
    assert depth["verdict"] == "cannot_assess"
    assert "not reliable at the bottom" in depth["explanation"]

    rep = _rep(depth_margin=-0.05)
    rep["quality"]["knee_visibility_bottom"] = 0.1
    depth = _by_id(evaluator.evaluate_deterministic(skill, [rep], _bar(), _midfoot()), "depth")
    assert depth["verdict"] == "cannot_assess"

    findings = evaluator.evaluate_deterministic(skill, [_rep(max_abs_bar_deviation_foot_lengths=0.4)], _bar(quality_ok=False), _midfoot())
    bar = _by_id(findings, "bar_path_midfoot")
    assert bar["verdict"] == "cannot_assess"
    assert "Bar tracking quality was too low" in bar["explanation"]

    findings = evaluator.evaluate_deterministic(skill, [_rep(max_abs_bar_deviation_foot_lengths=0.4)], _bar(), _midfoot(available=False))
    bar = _by_id(findings, "bar_path_midfoot")
    assert bar["verdict"] == "cannot_assess"
    assert "midfoot" in bar["explanation"]

    rep = _rep(max_abs_bar_deviation_foot_lengths=0.4)
    rep["quality"]["bar_coverage_rep"] = 0.1
    bar = _by_id(evaluator.evaluate_deterministic(skill, [rep], _bar(), _midfoot()), "bar_path_midfoot")
    assert bar["verdict"] == "cannot_assess"


def test_agent_findings_cannot_be_returned_for_unknown_criterion_or_rep():
    skill = load_skill()
    reps = [_rep(1), _rep(2)]
    raw = [
        {"rep_index": 1, "criterion_id": "back_angle", "verdict": "meets_standard", "frame_index": 24,
         "time_s": 2.0, "explanation": "Looks inclined.", "cue": "Cue.", "uncertainty": None},
        {"rep_index": 99, "criterion_id": "back_angle", "verdict": "meets_standard", "explanation": "Bad rep."},
        {"rep_index": 1, "criterion_id": "not_a_criterion", "verdict": "meets_standard", "explanation": "Bad id."},
        {"rep_index": 1, "criterion_id": "hip_drive", "verdict": "maybe", "explanation": "Bad verdict."},
    ]
    findings = evaluator.build_agent_findings(skill, reps, raw, "completed", None)
    agent_ids = {c["id"] for c in skill["criteria"] if c["evaluation"] == "agent"}
    assert len(findings) == len(agent_ids) * 2
    assert {f["criterion_id"] for f in findings} == agent_ids

    back = _by_id(findings, "back_angle", 1)
    assert back["evaluation"] == "agent"
    assert back["verdict"] == "meets_standard"
    assert back["source"]["reference_page"] == 22
    assert back["supporting_metrics"]["bottom_back_angle_deg"] == 48.0

    # Invalid verdict / missing finding -> cannot_assess, never guessed.
    assert _by_id(findings, "hip_drive", 1)["verdict"] == "cannot_assess"
    assert _by_id(findings, "back_angle", 2)["verdict"] == "cannot_assess"


def test_tally_and_default_summary():
    skill = load_skill()
    findings = evaluator.evaluate_deterministic(skill, [_rep(1, depth_margin=-0.04)], _bar(), _midfoot())
    counts = evaluator.tally(findings)
    assert counts == {"meets_standard": 1, "does_not_meet_standard": 1, "cannot_assess": 0}
    summary = evaluator.default_summary(skill, [_rep(1, depth_margin=-0.04)], findings)
    assert "1 repetition" in summary
    assert "Needs work: Depth" in summary


def test_unassessable_criteria_are_listed_not_scored():
    skill = load_skill()
    items = evaluator.unassessable_criteria(skill)
    ids = {i["criterion_id"] for i in items}
    assert {"knee_tracking", "stance_width_toe_out", "grip_wrist_elbows", "rack_height_and_racking"}.issubset(ids)
    for item in items:
        assert item["reason"]
        assert item["source"]["reference_page"]
    assert "knee_tracking" not in {f["criterion_id"] for f in evaluator.evaluate_deterministic(skill, [_rep()], _bar(), _midfoot())}


def test_depth_uncertainty_is_scale_aware_and_respects_the_skill_threshold():
    skill = load_skill()
    rep = _rep(depth_margin=0.004)
    rep["quality"].update(shank_frame_fraction=0.12, depth_margin_raw_hip=0.006)

    def evaluate():
        return _by_id(evaluator.evaluate_deterministic(skill, [rep], _bar(), _midfoot()), "depth")

    near = evaluate()
    assert near["verdict"] == "cannot_assess"
    assert near["measurement"]["met"] is None
    assert near["cue"] is None
    assert "too close" in near["explanation"]
    rep["metrics"]["depth_margin"] = 0.03
    assert evaluate()["verdict"] == "meets_standard"
    rep["quality"]["depth_margin_raw_hip"] = -0.03
    assert evaluate()["verdict"] == "cannot_assess"
    skill["criteria_by_id"]["depth"]["measurement"]["threshold"] = 0.05
    assert evaluate()["verdict"] == "does_not_meet_standard"
