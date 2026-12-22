from __future__ import annotations

import math
from typing import Any

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

from ..config import settings
from .metrics import CORE_VISIBILITY_INDICES, mean_visibility


def _torso_center(landmarks: list[dict[str, float]]) -> tuple[float, float]:
    xs = [float(landmarks[i]["x"]) for i in (11, 12, 23, 24)]
    ys = [float(landmarks[i]["y"]) for i in (11, 12, 23, 24)]
    return sum(xs) / 4.0, sum(ys) / 4.0


def distinct_poses(
    poses: list[list[dict[str, float]]],
    previous_center: tuple[float, float] | None,
    width: int,
    height: int,
) -> tuple[list[dict[str, float]] | None, int, tuple[float, float] | None]:
    """Filter, de-duplicate and select the primary person from raw detections.

    MediaPipe occasionally returns two near-identical boxes for one person. We
    merge poses whose torso centres are very close and only count spatially
    distinct people. Returns (primary_landmarks, distinct_count, new_center).
    """
    if not poses:
        return None, 0, None

    valid: list[tuple[list[dict[str, float]], float, tuple[float, float]]] = []
    for pose in poses:
        core = mean_visibility(pose, CORE_VISIBILITY_INDICES)
        if core < settings.min_core_visibility:
            continue
        center = _torso_center(pose)
        valid.append((pose, core, center))
    if not valid:
        return None, 0, None

    diag = math.hypot(width, height)
    clusters: list[list[tuple[list[dict[str, float]], float, tuple[float, float]]]] = []
    for item in valid:
        cx, cy = item[2]
        merged = False
        for cluster in clusters:
            ccx, ccy = cluster[0][2]
            dist = math.hypot((cx - ccx) * width, (cy - ccy) * height) / diag
            if dist < settings.multi_person_merge_distance:
                cluster.append(item)
                merged = True
                break
        if not merged:
            clusters.append([item])

    # Represent each distinct person by the detection with the highest core visibility.
    representatives: list[tuple[list[dict[str, float]], float, tuple[float, float]]] = []
    for cluster in clusters:
        representatives.append(max(cluster, key=lambda it: it[1]))

    if previous_center is not None:
        pcx, pcy = previous_center
        representatives.sort(
            key=lambda it: math.hypot((it[2][0] - pcx) * width, (it[2][1] - pcy) * height)
        )
    else:
        representatives.sort(key=lambda it: it[1], reverse=True)

    primary = representatives[0]
    return primary[0], len(representatives), primary[2]


class PoseExtractor:
    """Thin wrapper around MediaPipe PoseLandmarker (IMAGE mode, multiple poses)."""

    def __init__(self) -> None:
        if not settings.pose_model_path.exists():
            raise FileNotFoundError(
                f"Pose model not found at {settings.pose_model_path}. "
                "Run scripts/fetch-models.sh or set POSE_MODEL_PATH."
            )
        options = vision.PoseLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=str(settings.pose_model_path)),
            running_mode=vision.RunningMode.IMAGE,
            num_poses=max(1, settings.pose_num_poses),
            min_pose_detection_confidence=settings.pose_min_confidence,
            min_pose_presence_confidence=settings.pose_min_confidence,
            min_tracking_confidence=settings.pose_min_confidence,
        )
        self._landmarker = vision.PoseLandmarker.create_from_options(options)

    def detect(self, frame_bgr: np.ndarray) -> list[list[dict[str, float]]]:
        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        rgb = np.ascontiguousarray(rgb)
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        result = self._landmarker.detect(image)
        poses: list[list[dict[str, float]]] = []
        for pose in result.pose_landmarks or []:
            landmarks = []
            for lm in pose:
                landmarks.append({
                    "x": float(lm.x),
                    "y": float(lm.y),
                    "z": float(lm.z),
                    "visibility": float(lm.visibility if lm.visibility is not None else 0.0),
                    "presence": float(lm.presence if lm.presence is not None else 0.0),
                })
            poses.append(landmarks)
        return poses

    def close(self) -> None:
        try:
            self._landmarker.close()
        except Exception:  # pragma: no cover - best-effort cleanup
            pass
