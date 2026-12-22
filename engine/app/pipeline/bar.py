from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np

from .metrics import CORE_VISIBILITY_INDICES, SIDE_INDICES, mean_visibility


class BarTracker:
    """OpenCV tracker for the weight plate / bar end in a side-view video.

    The bar itself has no pose landmark. In a side view the weight plate face is
    usually visible as a large circle at one end of the bar; its centre follows
    the bar. We seed a circle near the lifter's upper body with a Hough transform
    and track that patch with normalized cross-correlation across sampled frames.
    The result is always labelled an estimate (not an observed pose landmark).
    """

    def __init__(self, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.min_dim = min(width, height)
        self.diag = math.hypot(width, height)
        self.initialized = False
        self.template: np.ndarray | None = None
        self.half = 0
        self.radius = 0.0
        self.cx = 0.0
        self.cy = 0.0
        self.search = 0
        self.r_min = int(self.min_dim * 0.08)
        self.r_max = int(self.min_dim * 0.25)

    # -- seeding -----------------------------------------------------------
    def _hough(self, gray: np.ndarray, cx: float, cy: float, radius_hint: float | None = None,
               search_radius: float | None = None) -> list[tuple[float, float, float]]:
        blurred = cv2.GaussianBlur(gray, (9, 9), 2)
        if radius_hint is None:
            rmin, rmax = self.r_min, self.r_max
            min_dist = max(20, int(self.min_dim * 0.08))
        else:
            rmin = max(12, int(radius_hint * 0.75))
            rmax = int(radius_hint * 1.35)
            min_dist = max(12, int(radius_hint))
        circles = cv2.HoughCircles(
            blurred,
            cv2.HOUGH_GRADIENT,
            dp=1.2,
            minDist=min_dist,
            param1=80,
            param2=30,
            minRadius=rmin,
            maxRadius=rmax,
        )
        if circles is None:
            return []
        out: list[tuple[float, float, float]] = []
        for c in circles[0]:
            x, y, r = float(c[0]), float(c[1]), float(c[2])
            if radius_hint is not None:
                if abs(r - radius_hint) > radius_hint * 0.35:
                    continue
                if search_radius is not None and math.hypot(x - cx, y - cy) > search_radius:
                    continue
            elif not (self.r_min <= r <= self.r_max and y < self.height * 0.72):
                continue
            out.append((x, y, r))
        return out

    def initialize(self, frame_bgr: np.ndarray, anchor_px: tuple[float, float] | None) -> bool:
        gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
        candidates = self._hough(gray, 0.0, 0.0)
        if not candidates:
            return False

        best: tuple[float, float, float] | None = None
        if anchor_px is not None:
            ax, ay = anchor_px
            scored = []
            for x, y, r in candidates:
                dist = math.hypot(x - ax, y - ay) / self.diag
                # Prefer circles close to the upper-body anchor and of plausible size.
                size_penalty = abs(r / (0.14 * self.min_dim) - 1.0) * 0.12
                scored.append((dist + size_penalty, x, y, r, dist))
            scored.sort(key=lambda s: s[0])
            if scored and scored[0][4] <= 0.22:
                best = (scored[0][1], scored[0][2], scored[0][3])
        if best is None:
            # No anchor: prefer a medium-large circle in the upper 2/3 of the frame.
            candidates.sort(key=lambda c: abs(c[2] - 0.15 * self.min_dim))
            best = candidates[0]

        x, y, r = best
        if r < 12:
            return False
        half = max(8, int(round(r * 0.95)))
        x0, y0 = int(round(x)) - half, int(round(y)) - half
        patch = gray[y0:y0 + 2 * half, x0:x0 + 2 * half]
        if patch.shape != (2 * half, 2 * half):
            return False
        self.template = patch.copy()
        self.half = half
        self.radius = r
        self.cx, self.cy = float(x), float(y)
        self.search = max(10, int(round(r * 0.7)))
        self.initialized = True
        return True

    # -- tracking ----------------------------------------------------------
    def update(self, frame_bgr: np.ndarray) -> dict[str, Any] | None:
        if not self.initialized or self.template is None:
            return None
        gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
        half = self.half
        s = self.search
        x1 = max(0, int(self.cx - s - half))
        y1 = max(0, int(self.cy - s - half))
        x2 = min(self.width, int(self.cx + s + half))
        y2 = min(self.height, int(self.cy + s + half))
        region = gray[y1:y2, x1:x2]
        if region.shape[0] < 2 * half or region.shape[1] < 2 * half:
            return None
        res = cv2.matchTemplate(region, self.template, cv2.TM_CCOEFF_NORMED)
        _, max_val, _, max_loc = cv2.minMaxLoc(res)
        nx = float(x1 + max_loc[0] + half)
        ny = float(y1 + max_loc[1] + half)
        confidence = float(max_val)
        found = True

        if confidence < 0.30:
            # Try to re-acquire with a localized Hough circle near the prediction.
            re_candidates = self._hough(gray, self.cx, self.cy, radius_hint=self.radius,
                                        search_radius=self.radius * 1.6)
            if re_candidates:
                re_candidates.sort(key=lambda c: math.hypot(c[0] - self.cx, c[1] - self.cy))
                nx, ny, r = re_candidates[0]
                confidence = max(confidence, 0.42)
                self.radius = 0.8 * self.radius + 0.2 * r
            else:
                found = False

        if found:
            # Smoothed prediction for next search window (raw positions are returned
            # and smoothed later for the path itself).
            self.cx = 0.5 * nx + 0.5 * self.cx
            self.cy = 0.5 * ny + 0.5 * self.cy
            return {
                "x": nx / self.width,
                "y": ny / self.height,
                "confidence": round(confidence, 3),
                "found": True,
                "plate_radius_px": round(self.radius, 1),
            }
        return {
            "x": self.cx / self.width,
            "y": self.cy / self.height,
            "confidence": round(confidence, 3),
            "found": False,
            "plate_radius_px": round(self.radius, 1),
        }


# ---------------------------------------------------------------------------
# Pose-based fallback proxy
# ---------------------------------------------------------------------------

def _proxy_from_indices(
    frames: list[dict[str, Any]], indices: list[int], width: int, height: int,
    min_point_vis: float = 0.25,
) -> tuple[list[tuple[float, float] | None], list[float]]:
    points: list[tuple[float, float] | None] = []
    vis_list: list[float] = []
    for frame in frames:
        landmarks = frame.get("landmarks")
        if not landmarks:
            points.append(None)
            vis_list.append(0.0)
            continue
        usable = [i for i in indices if float(landmarks[i].get("visibility") or 0.0) >= min_point_vis]
        if not usable:
            points.append(None)
            vis_list.append(0.0)
            continue
        weights = [float(landmarks[i].get("visibility") or 0.0) for i in usable]
        wsum = sum(weights) or 1.0
        x = sum(float(landmarks[i]["x"]) * w for i, w in zip(usable, weights)) / wsum
        y = sum(float(landmarks[i]["y"]) * w for i, w in zip(usable, weights)) / wsum
        mean_v = float(sum(float(landmarks[i].get("visibility") or 0.0) for i in indices) / len(indices))
        points.append((x, y))
        vis_list.append(mean_v)
    return points, vis_list


def proxy_bar_path(
    frames: list[dict[str, Any]], width: int, height: int, min_visibility: float
) -> dict[str, Any] | None:
    """Fallback bar estimate from wrists (hands hold the bar) or shoulders."""
    candidates: list[dict[str, Any]] = []
    for name, indices, source in (
        ("wrists", [SIDE_INDICES["left"]["wrist"], SIDE_INDICES["right"]["wrist"]], "pose_proxy_wrists"),
        ("shoulders", [SIDE_INDICES["left"]["shoulder"], SIDE_INDICES["right"]["shoulder"]], "pose_proxy_shoulders"),
    ):
        points, vis_list = _proxy_from_indices(frames, indices, width, height)
        observed = sum(1 for p in points if p is not None)
        frac = observed / max(1, len(points))
        mean_vis = float(np.mean([v for v, p in zip(vis_list, points) if p is not None])) if observed else 0.0
        if frac < 0.6 or mean_vis < max(0.45, min_visibility * 0.6):
            continue
        # Fill gaps linearly in normalized coordinates
        xs = np.array([p[0] if p else np.nan for p in points], dtype=float)
        ys = np.array([p[1] if p else np.nan for p in points], dtype=float)
        idx = np.arange(len(points))
        xs = np.interp(idx, idx[np.isfinite(xs)], xs[np.isfinite(xs)])
        ys = np.interp(idx, idx[np.isfinite(ys)], ys[np.isfinite(ys)])
        path = []
        for i, (x, y) in enumerate(zip(xs, ys)):
            path.append({
                "x": round(float(x), 5),
                "y": round(float(y), 5),
                "confidence": round(float(vis_list[i]), 3),
                "found": points[i] is not None,
                "interpolated": points[i] is None,
            })
        candidates.append({
            "path": path,
            "source": source,
            "method": source,
            "observed_fraction": round(frac, 3),
            "confidence_mean": round(mean_vis, 3),
            "plate_radius_px": None,
            "note": f"Bar position estimated as the midpoint of the {name} (pose proxy); no plate tracker available.",
        })
        # Prefer wrists if they are good, else shoulders; return the first usable.
        return candidates[0]
    return None
