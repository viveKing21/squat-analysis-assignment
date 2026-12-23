"""Cross-check pose hips against short-term image motion in a side-view squat."""

from __future__ import annotations

import cv2
import numpy as np

from .metrics import SIDE_INDICES, knee_angle_deg, lm_px


def _track_patch(prev: np.ndarray, gray: np.ndarray, center: np.ndarray,
                 length: float) -> np.ndarray | None:
    # Re-centre a small grid each sample so one slipping feature cannot steer the track.
    offsets = np.array([(x, y) for y in (-1, 0, 1) for x in (-1, 0, 1)])
    points = (center + offsets * (0.08 * length)).astype(np.float32)
    window = max(15, min(61, round(0.36 * length) | 1))
    opts = dict(winSize=(window, window), maxLevel=2)
    dst, forward, _ = cv2.calcOpticalFlowPyrLK(prev, gray, points, None, **opts)
    back, reverse, _ = cv2.calcOpticalFlowPyrLK(gray, prev, dst, None, **opts)
    error = np.linalg.norm(back - points, axis=1)
    good = (forward.ravel() == 1) & (reverse.ravel() == 1) & (error < max(1.5, 0.03 * length))
    if good.sum() < 5:
        return None
    moves = (dst - points)[good]
    delta = np.median(moves, axis=0)
    if (np.linalg.norm(moves - delta, axis=1) < 0.06 * length).sum() < 5:
        return None
    if np.linalg.norm(delta) > 0.55 * length:
        return None
    return center + delta


class HipTracker:
    """Keep only the previous image and an independent standing anchor for each side."""

    def __init__(self, min_visibility: float) -> None:
        self.min_visibility = min_visibility
        self.previous: np.ndarray | None = None
        self.anchors: dict[str, tuple[np.ndarray, float, float]] = {}

    def update(self, image: np.ndarray, landmarks: list[dict[str, float]] | None,
               time_s: float) -> dict[str, tuple[float, float]]:
        if not landmarks:
            self.anchors.clear()
            self.previous = None
            return {}

        scale = min(1.0, 720 / max(image.shape[:2]))
        if scale < 1:
            image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        h, w = gray.shape
        estimates = {}
        for side, mapping in SIDE_INDICES.items():
            anchor = self.anchors.pop(side, None)
            joints = [mapping[name] for name in ("hip", "knee", "ankle")]
            if landmarks[mapping["hip"]]["visibility"] < self.min_visibility:
                continue
            hip, knee, ankle = [lm_px(landmarks, i, w, h) for i in joints]
            thigh = float(np.linalg.norm(hip - knee))
            shank = float(np.linalg.norm(knee - ankle))
            # A nearly extended, upright leg provides a fresh anchor on each rep.
            if (all(landmarks[i]["visibility"] >= self.min_visibility for i in joints)
                    and thigh >= 24 and 0.7 * shank < thigh < 1.4 * shank
                    and ankle[1] - hip[1] > 0.9 * (thigh + shank)
                    and knee_angle_deg(hip, knee, ankle) > 160):
                self.anchors[side] = hip, thigh, time_s
                continue
            if anchor is None or self.previous is None or self.previous.shape != gray.shape:
                continue
            center, length, start = anchor
            if time_s - start > 6.0:
                continue
            tracked = _track_patch(self.previous, gray, center, length)
            if tracked is None or not (0 <= tracked[0] < w and 0 <= tracked[1] < h):
                continue
            # A bad knee should not break an otherwise coherent image track.
            # Do not use it to choose between estimates on this sample.
            if landmarks[mapping["knee"]]["visibility"] < self.min_visibility:
                self.anchors[side] = tracked, length, start
                continue
            if np.linalg.norm(tracked - hip) > 0.85 * length:
                continue
            self.anchors[side] = tracked, length, start

            # Only favour flow if the apparent thigh shrinks and flow restores
            # more plausible geometry. Never force a constant 2-D bone length.
            tracked_length = np.linalg.norm(tracked - knee)
            gain = (abs(thigh - length) - abs(tracked_length - length)) / length
            if thigh < length and gain > 0.02 and 0.65 * length < tracked_length < 1.2 * length:
                weight = min(1.0, (gain - 0.02) / 0.07)
                refined = hip + weight * (tracked - hip)
                estimates[side] = (float(refined[0] / w), float(refined[1] / h))

        self.previous = gray
        return estimates
