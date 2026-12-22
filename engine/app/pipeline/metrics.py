from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy.signal import savgol_filter

# MediaPipe Pose landmark indices used by the app.
LANDMARK_NAMES = [
    "nose",
    "left_eye_inner",
    "left_eye",
    "left_eye_outer",
    "right_eye_inner",
    "right_eye",
    "right_eye_outer",
    "left_ear",
    "right_ear",
    "mouth_left",
    "mouth_right",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_pinky",
    "right_pinky",
    "left_index",
    "right_index",
    "left_thumb",
    "right_thumb",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
    "left_heel",
    "right_heel",
    "left_foot_index",
    "right_foot_index",
]

SIDE_INDICES: dict[str, dict[str, int]] = {
    "left": {
        "shoulder": 11,
        "elbow": 13,
        "wrist": 15,
        "hip": 23,
        "knee": 25,
        "ankle": 27,
        "heel": 29,
        "toe": 31,
    },
    "right": {
        "shoulder": 12,
        "elbow": 14,
        "wrist": 16,
        "hip": 24,
        "knee": 26,
        "ankle": 28,
        "heel": 30,
        "toe": 32,
    },
}

KEY_JOINT_INDICES = [11, 12, 23, 24, 25, 26, 27, 28]
CORE_VISIBILITY_INDICES = [11, 12, 23, 24, 25, 26, 27, 28]


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

def angle_between(v1: np.ndarray, v2: np.ndarray) -> float:
    """Angle between two 2D vectors in degrees (0-180)."""
    n1 = float(np.linalg.norm(v1))
    n2 = float(np.linalg.norm(v2))
    if n1 < 1e-6 or n2 < 1e-6:
        return float("nan")
    cosang = float(np.dot(v1, v2) / (n1 * n2))
    cosang = max(-1.0, min(1.0, cosang))
    return math.degrees(math.acos(cosang))


def interior_angle(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> float:
    """Interior angle ABC at joint b in degrees."""
    return angle_between(a - b, c - b)


def back_angle_deg(hip: np.ndarray, shoulder: np.ndarray) -> float:
    """Torso/back angle relative to horizontal floor in degrees (0-90).

    Uses the plane of the torso (hip -> shoulder line) and the horizontal floor,
    as defined in the document (Figure 2-5). 90 = upright, 0 = horizontal.
    """
    dx = float(shoulder[0] - hip[0])
    dy = float(shoulder[1] - hip[1])
    return math.degrees(math.atan2(abs(dy), abs(dx)))


def knee_angle_deg(hip: np.ndarray, knee: np.ndarray, ankle: np.ndarray) -> float:
    """Interior knee angle: femur (knee->hip) vs tibia (knee->ankle)."""
    return interior_angle(hip, knee, ankle)


def hip_angle_deg(shoulder: np.ndarray, hip: np.ndarray, knee: np.ndarray) -> float:
    """Interior hip angle: torso plane (hip->shoulder) vs femur (hip->knee)."""
    return interior_angle(shoulder, hip, knee)


def depth_margin_value(
    hip_px: np.ndarray,
    knee_px: np.ndarray,
    ankle_px: np.ndarray,
    frame_height: int,
    patella_offset_fraction: float = 0.06,
) -> float:
    """Signed depth margin in frame-height fractions.

    Positive = hip joint is below the estimated top of the patella.
    The knee landmark approximates the knee joint centre; the top of the patella
    is estimated by shifting upward along the shank by patella_offset_fraction
    of the knee-to-ankle distance (an implementation assumption, see criteria.yaml).
    """
    shank_px = float(np.linalg.norm(ankle_px - knee_px))
    knee_top_y = float(knee_px[1]) - patella_offset_fraction * shank_px
    return (float(hip_px[1]) - knee_top_y) / float(frame_height)


# ---------------------------------------------------------------------------
# Landmark series helpers
# ---------------------------------------------------------------------------

def lm_px(landmarks: list[dict[str, float]], index: int, width: int, height: int) -> np.ndarray:
    p = landmarks[index]
    return np.array([float(p["x"]) * width, float(p["y"]) * height], dtype=float)


def mean_visibility(landmarks: list[dict[str, float]], indices: list[int]) -> float:
    vals = [float(landmarks[i].get("visibility") or 0.0) for i in indices]
    return float(sum(vals) / max(1, len(vals)))


def choose_side(frames: list[dict[str, Any]]) -> str:
    """Pick the body side that is most visible across the video."""
    totals = {"left": 0.0, "right": 0.0}
    counts = {"left": 0, "right": 0}
    for frame in frames:
        landmarks = frame.get("landmarks")
        if not landmarks:
            continue
        for side, mapping in SIDE_INDICES.items():
            idxs = [mapping[k] for k in ("shoulder", "hip", "knee", "ankle", "heel", "toe")]
            totals[side] += mean_visibility(landmarks, idxs)
            counts[side] += 1
    left = totals["left"] / counts["left"] if counts["left"] else -1.0
    right = totals["right"] / counts["right"] if counts["right"] else -1.0
    return "left" if left >= right else "right"


def landmark_visibility_at(frames: list[dict[str, Any]], frame_index: int, index: int) -> float | None:
    for frame in frames:
        if frame["frame_index"] == frame_index:
            landmarks = frame.get("landmarks")
            if not landmarks:
                return None
            return float(landmarks[index].get("visibility") or 0.0)
    return None


def frame_at(frames: list[dict[str, Any]], frame_index: int) -> dict[str, Any] | None:
    for frame in frames:
        if frame["frame_index"] == frame_index:
            return frame
    return None


def _interp_nan(series: np.ndarray) -> np.ndarray:
    arr = np.asarray(series, dtype=float)
    n = len(arr)
    if n == 0:
        return arr
    valid = np.isfinite(arr)
    if valid.all():
        return arr
    if not valid.any():
        return arr
    idx = np.arange(n)
    return np.interp(idx, idx[valid], arr[valid])


def smooth_series(series: np.ndarray, window: int = 7, polyorder: int = 2) -> np.ndarray:
    arr = np.asarray(series, dtype=float)
    n = len(arr)
    if n < 3:
        return arr.copy()
    win = min(window, n if n % 2 == 1 else n - 1)
    if win < 3:
        return arr.copy()
    if win <= polyorder:
        polyorder = win - 1
    return savgol_filter(arr, window_length=win, polyorder=polyorder, mode="interp")


def savgol_1d(series: list[float] | np.ndarray, window: int = 7) -> np.ndarray:
    return smooth_series(np.asarray(series, dtype=float), window=window, polyorder=2)


def build_side_series(
    frames: list[dict[str, Any]], side: str, width: int, height: int
) -> dict[str, np.ndarray]:
    """Per-sample arrays (pixel coords) for the chosen side, NaN where missing."""
    out: dict[str, np.ndarray] = {}
    for name in ("shoulder", "hip", "knee", "ankle", "heel", "toe"):
        xs, ys = [], []
        for frame in frames:
            landmarks = frame.get("landmarks")
            if not landmarks:
                xs.append(np.nan)
                ys.append(np.nan)
                continue
            p = landmarks[SIDE_INDICES[side][name]]
            xs.append(float(p["x"]) * width)
            ys.append(float(p["y"]) * height)
        out[f"{name}_x"] = np.asarray(xs, dtype=float)
        out[f"{name}_y"] = np.asarray(ys, dtype=float)
    return out


def side_series_value(series: dict[str, np.ndarray], name: str, key: str, idx: int) -> float | None:
    arr = series[f"{name}_{key}"]
    val = float(arr[idx]) if 0 <= idx < len(arr) else float("nan")
    return val if np.isfinite(val) else None


def raw_landmark_point(
    frames: list[dict[str, Any]], idx: int, side: str, name: str, width: int, height: int
) -> tuple[np.ndarray | None, float]:
    """Return pixel point and visibility from the raw (non-interpolated) frame."""
    if idx < 0 or idx >= len(frames):
        return None, 0.0
    frame = frames[idx]
    landmarks = frame.get("landmarks")
    if not landmarks:
        return None, 0.0
    lm = landmarks[SIDE_INDICES[side][name]]
    return np.array([float(lm["x"]) * width, float(lm["y"]) * height]), float(
        lm.get("visibility") or 0.0
    )


def compute_midfoot(
    frames: list[dict[str, Any]], side: str, width: int, height: int
) -> dict[str, Any]:
    """Estimate midfoot x and foot length from heel/toe landmarks (normalized coords).

    Heel and toe (foot_index) are the two ends of the sole, so their midpoint is
    the document's midfoot balance point (an estimate, not a landmark).
    """
    mapping = SIDE_INDICES[side]
    mids: list[float] = []
    lens: list[float] = []
    facings: list[float] = []
    for frame in frames:
        landmarks = frame.get("landmarks")
        if not landmarks:
            continue
        heel = landmarks[mapping["heel"]]
        toe = landmarks[mapping["toe"]]
        if min(float(heel.get("visibility") or 0), float(toe.get("visibility") or 0)) < 0.5:
            continue
        dx = float(toe["x"]) - float(heel["x"])
        if abs(dx) < 0.02:
            continue
        mids.append((float(heel["x"]) + float(toe["x"])) / 2.0)
        lens.append(abs(dx))
        facings.append(1.0 if dx > 0 else -1.0)
    if len(mids) < 3:
        return {
            "available": False,
            "x": None,
            "foot_length": None,
            "facing": None,
            "side": side,
            "source": "heel_toe_landmarks",
            "valid_frames": len(mids),
        }
    return {
        "available": True,
        "x": round(float(np.median(mids)), 5),
        "foot_length": round(float(np.median(lens)), 5),
        "facing": 1 if float(np.median(facings)) >= 0 else -1,
        "side": side,
        "source": "heel_toe_landmarks",
        "valid_frames": len(mids),
    }


def compute_bar_deviations(
    bar_path: list[dict[str, Any]], midfoot: dict[str, Any], n_frames: int
) -> list[float | None]:
    """Signed horizontal bar deviation from midfoot in foot lengths (forward +)."""
    out: list[float | None] = [None] * n_frames
    if not midfoot.get("available"):
        return out
    mid_x = float(midfoot["x"])
    foot_len = float(midfoot["foot_length"])
    facing = float(midfoot["facing"])
    for i, point in enumerate(bar_path):
        if i >= n_frames or point.get("x") is None:
            continue
        out[i] = (float(point["x"]) - mid_x) * facing / foot_len
    return out
