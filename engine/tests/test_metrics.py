import math

import numpy as np

from app.pipeline.metrics import (
    back_angle_deg,
    choose_side,
    compute_bar_deviations,
    compute_midfoot,
    depth_margin_value,
    hip_angle_deg,
    interior_angle,
    knee_angle_deg,
    smooth_series,
)


def test_interior_angle_right_angle_and_straight_line():
    a = np.array([0.0, 0.0])
    b = np.array([1.0, 0.0])
    c = np.array([1.0, 1.0])
    assert math.isclose(interior_angle(a, b, c), 90.0, abs_tol=1e-6)
    straight = np.array([-1.0, 0.0])
    assert math.isclose(interior_angle(straight, b, np.array([2.0, 1.0])), 135.0, abs_tol=1e-6)
    assert math.isclose(interior_angle(straight, b, np.array([2.0, 0.0])), 180.0, abs_tol=1e-6)


def test_back_angle_relative_to_horizontal():
    hip = np.array([0.0, 100.0])
    shoulder_horizontal = np.array([100.0, 100.0])
    shoulder_45 = np.array([100.0, 0.0])
    shoulder_vertical = np.array([0.0, 0.0])
    assert math.isclose(back_angle_deg(hip, shoulder_horizontal), 0.0, abs_tol=1e-6)
    assert math.isclose(back_angle_deg(hip, shoulder_45), 45.0, abs_tol=1e-6)
    assert math.isclose(back_angle_deg(hip, shoulder_vertical), 90.0, abs_tol=1e-6)


def test_knee_and_hip_angles_standing_vs_bottom():
    shoulder = np.array([0.0, 0.0])
    hip = np.array([0.0, 100.0])
    knee = np.array([0.0, 200.0])
    ankle = np.array([0.0, 300.0])
    assert math.isclose(knee_angle_deg(hip, knee, ankle), 180.0, abs_tol=1e-6)
    assert math.isclose(hip_angle_deg(shoulder, hip, knee), 180.0, abs_tol=1e-6)

    deep_knee = np.array([80.0, 170.0])
    deep_hip = knee_angle_deg(hip, deep_knee, ankle)
    assert 30.0 < deep_hip < 150.0


def test_depth_margin_sign_and_patella_offset():
    h = 720.0
    knee = np.array([200.0, 590.0])
    ankle = np.array([250.0, 660.0])
    shank = float(np.linalg.norm(ankle - knee))
    # Hip exactly level with the raw knee landmark -> positive margin because of the patella offset.
    hip_at_knee = np.array([260.0, 590.0])
    margin_offset = depth_margin_value(hip_at_knee, knee, ankle, int(h), patella_offset_fraction=0.06)
    assert math.isclose(margin_offset, 0.06 * shank / h, abs_tol=1e-9)
    assert margin_offset > 0

    # With no offset, level with the knee is exactly 0.
    assert depth_margin_value(hip_at_knee, knee, ankle, int(h), patella_offset_fraction=0.0) == 0.0

    # Hip clearly below the knee passes; clearly above fails.
    hip_below = np.array([260.0, 640.0])
    hip_above = np.array([260.0, 520.0])
    assert depth_margin_value(hip_below, knee, ankle, int(h), 0.06) > 0
    assert depth_margin_value(hip_above, knee, ankle, int(h), 0.06) < 0


def _frame(vis_left: float, vis_right: float) -> dict:
    points = []
    for i in range(33):
        is_left = i in {11, 13, 15, 23, 25, 27, 29, 31}
        vis = vis_left if is_left else vis_right
        points.append({"x": 0.5, "y": 0.5, "z": 0.0, "visibility": vis, "presence": vis})
    return {"frame_index": 0, "time_s": 0.0, "pose_count": 1, "landmarks": points}


def test_choose_side_prefers_visible_side():
    frames = [_frame(0.9, 0.2), _frame(0.8, 0.1)]
    assert choose_side(frames) == "left"
    frames = [_frame(0.1, 0.95), _frame(0.2, 0.9)]
    assert choose_side(frames) == "right"


def test_midfoot_and_bar_deviation_direction():
    # Facing left: heel at x=0.70, toe at x=0.50 -> midfoot 0.60, foot length 0.20, facing -1
    frames = []
    for _ in range(5):
        points = []
        for i in range(33):
            x, vis = 0.5, 0.1
            if i == 29:  # left heel
                x, vis = 0.70, 0.95
            if i == 31:  # left toe
                x, vis = 0.50, 0.95
            points.append({"x": x, "y": 0.8, "z": 0.0, "visibility": vis, "presence": vis})
        frames.append({"frame_index": 0, "time_s": 0.0, "pose_count": 1, "landmarks": points})

    midfoot = compute_midfoot(frames, "left", 400, 700)
    assert midfoot["available"] is True
    assert math.isclose(midfoot["x"], 0.60, abs_tol=1e-6)
    assert math.isclose(midfoot["foot_length"], 0.20, abs_tol=1e-6)
    assert midfoot["facing"] == -1

    # Bar at x=0.55 is forward (left) of midfoot by 0.05 / 0.20 = 0.25 foot lengths.
    bar_path = [{"x": 0.55}, {"x": 0.65}]
    dev = compute_bar_deviations(bar_path, midfoot, 2)
    assert math.isclose(dev[0], 0.25, abs_tol=1e-6)
    assert math.isclose(dev[1], -0.25, abs_tol=1e-6)

    # Feet not visible -> unavailable
    hidden = [_frame(0.9, 0.1) for _ in range(5)]
    assert compute_midfoot(hidden, "left", 400, 700)["available"] is False
    assert compute_bar_deviations([{"x": 0.5}], {"available": False}, 1) == [None]


def test_smooth_series_handles_short_and_noisy_arrays():
    assert smooth_series(np.array([1.0, 2.0]), 7, 2).tolist() == [1.0, 2.0]
    noisy = np.array([0.0, 0.1, 0.0, 0.1, 0.0, 0.1, 0.0, 0.0, 0.0])
    smoothed = smooth_series(noisy, 7, 2)
    assert len(smoothed) == len(noisy)
    assert float(np.std(smoothed)) < float(np.std(noisy))
