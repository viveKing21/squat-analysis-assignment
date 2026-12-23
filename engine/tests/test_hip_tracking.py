from pathlib import Path

import cv2
import numpy as np
import pytest

from app.config import settings
from app.pipeline.hip_tracking import HipTracker
from app.pipeline.metrics import SIDE_INDICES, depth_margin_value, hip_angle_deg
from app.pipeline.pipeline import run_analysis


def _pose(side, hip, knee, ankle):
    landmarks = [dict(x=0, y=0, visibility=0) for _ in range(33)]
    for name, (x, y) in (("hip", hip), ("knee", knee), ("ankle", ankle)):
        landmarks[SIDE_INDICES[side][name]] = dict(x=x / 320, y=y / 320, visibility=1)
    return landmarks


@pytest.mark.parametrize("side", ["left", "right"])
def test_tracks_local_motion_when_pose_shortens_thigh(side):
    tracker = HipTracker(0.5)
    image = np.random.default_rng(3).integers(0, 255, (320, 320, 3), dtype=np.uint8)
    standing = _pose(side, (160, 80), (160, 180), (160, 280))
    assert not tracker.update(image, standing, 0)
    # Simulate a descent with a textured patch moving 8 px right, 6 px down.
    moved = cv2.warpAffine(image, np.float32([[1, 0, 8], [0, 1, 6]]), (320, 320))
    pose = _pose(side, (150, 85), (98, 157), (160, 280))
    estimate = tracker.update(moved, pose, 0.1)
    assert np.array(estimate[side]) * 320 == pytest.approx([168, 86], abs=1)
    assert len(estimate) == 1


def test_no_correction_without_texture_or_after_tracking_gap():
    tracker = HipTracker(0.5)
    image = np.zeros((320, 320, 3), dtype=np.uint8)
    standing = _pose("left", (160, 80), (160, 180), (160, 280))
    bent = _pose("left", (150, 85), (98, 157), (160, 280))
    tracker.update(image, standing, 0)
    assert not tracker.update(image, bent, 0.1)
    tracker.update(image, standing, 0.2)
    assert not tracker.update(image, None, 0.3)
    assert not tracker.update(image, bent, 0.4)


def test_sample_hip_stays_on_shorts_and_overlay_matches_metrics(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "llm_disabled", True)
    path = Path(__file__).resolve().parents[2] / "samples" / "common-sample.mp4"
    result = run_analysis("sample", path, path.name, tmp_path, lambda *_: None)
    assert not result["quality"]["blocking_issues"]
    assert len(result["reps"]) == 2
    mapping = SIDE_INDICES[result["quality"]["side_selected"]]
    frames = {frame["frame_index"]: frame for frame in result["landmarks"]}
    size = np.array([result["video"]["width"], result["video"]["height"]])
    offset = next(a["value"] for a in result["assumptions"] if a["id"] == "patella_top_offset")
    for rep in result["reps"]:
        points = frames[rep["bottom_frame"]]["points"]
        shoulder, hip, knee, ankle = [
            np.array(points[mapping[name]][:2]) * size for name in ("shoulder", "hip", "knee", "ankle")
        ]
        # Broad visual bounds for this sample, not ground-truth joint coordinates.
        assert 270 < hip[0] < 315 and 575 < hip[1] < 613
        assert rep["metrics"]["depth_margin"] == pytest.approx(
            depth_margin_value(hip, knee, ankle, size[1], offset), abs=0.0001
        )
        assert rep["metrics"]["bottom_hip_angle_deg"] == pytest.approx(
            hip_angle_deg(shoulder, hip, knee), abs=0.02
        )
    depth = [f for f in result["findings"] if f["criterion_id"] == "depth"]
    assert len(depth) == 2 and all(f["verdict"] == "cannot_assess" for f in depth)
