from __future__ import annotations

import copy
import json
import math
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any, Callable

import cv2
import numpy as np

from ..config import settings
from ..skill import evaluator
from ..skill.loader import load_skill
from .agent import AgentError, AgentUnavailable, run_agent
from .bar import BarTracker, proxy_bar_path
from .hip_tracking import HipTracker
from .metrics import (
    CORE_VISIBILITY_INDICES,
    SIDE_INDICES,
    back_angle_deg,
    build_side_series,
    choose_side,
    compute_bar_deviations,
    compute_midfoot,
    depth_margin_value,
    hip_angle_deg,
    knee_angle_deg,
    mean_visibility,
    smooth_series,
)
from .pose import PoseExtractor, distinct_poses
from .reps import detect_reps

ProgressCallback = Callable[[str, float], None]


class PipelineError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def _r(value: Any, digits: int = 4) -> float | None:
    if value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    return round(f, digits)


def _fill_smooth(arr: Any, window: int = 7) -> np.ndarray:
    a = np.asarray(arr, dtype=float)
    if len(a) == 0:
        return a
    valid = np.isfinite(a)
    if not valid.any():
        return a
    if not valid.all():
        idx = np.arange(len(a))
        a = np.interp(idx, idx[valid], a[valid])
    return smooth_series(a, window=window, polyorder=2)


def _parse_rate(rate: str | None) -> float:
    if not rate:
        return 0.0
    try:
        if "/" in rate:
            num, den = rate.split("/", 1)
            den_f = float(den)
            return float(num) / den_f if den_f else 0.0
        return float(rate)
    except (ValueError, ZeroDivisionError):
        return 0.0


# ---------------------------------------------------------------------------
# 1. Validation / probing
# ---------------------------------------------------------------------------

def probe_video(path: Path) -> dict[str, Any]:
    size_bytes = path.stat().st_size
    info: dict[str, Any] = {
        "width": 0, "height": 0, "fps": 0.0, "duration_s": 0.0,
        "n_frames": 0, "codec": None, "size_bytes": size_bytes,
    }

    if shutil.which("ffprobe"):
        try:
            proc = subprocess.run(
                [
                    "ffprobe", "-v", "error", "-select_streams", "v:0",
                    "-show_entries", "stream=width,height,codec_name,avg_frame_rate,r_frame_rate,nb_frames:format=duration",
                    "-of", "json", str(path),
                ],
                capture_output=True, text=True, timeout=25,
            )
            if proc.returncode == 0:
                payload = json.loads(proc.stdout or "{}")
                streams = payload.get("streams") or []
                if streams:
                    st = streams[0]
                    fmt = payload.get("format") or {}
                    info["width"] = int(st.get("width") or 0)
                    info["height"] = int(st.get("height") or 0)
                    info["codec"] = st.get("codec_name")
                    fps = _parse_rate(st.get("avg_frame_rate")) or _parse_rate(st.get("r_frame_rate"))
                    info["fps"] = round(fps, 3)
                    try:
                        info["duration_s"] = float(fmt.get("duration") or 0.0)
                    except (TypeError, ValueError):
                        info["duration_s"] = 0.0
                    try:
                        info["n_frames"] = int(st.get("nb_frames") or 0)
                    except (TypeError, ValueError):
                        info["n_frames"] = 0
        except (subprocess.SubprocessError, ValueError, json.JSONDecodeError, OSError):
            pass

    if not info["width"] or not info["height"] or not info["fps"]:
        cap = cv2.VideoCapture(str(path))
        if cap.isOpened():
            info["width"] = info["width"] or int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            info["height"] = info["height"] or int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            info["fps"] = info["fps"] or round(float(cap.get(cv2.CAP_PROP_FPS) or 0.0), 3)
            if not info["n_frames"]:
                info["n_frames"] = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        cap.release()

    if info["width"] <= 0 or info["height"] <= 0:
        raise PipelineError(
            "unreadable_video",
            "We could not read a video track from this file. Try an MP4 (H.264), MOV or WebM clip.",
        )
    if not info["duration_s"] and info["fps"] and info["n_frames"]:
        info["duration_s"] = info["n_frames"] / info["fps"]
    if not info["fps"] or info["fps"] <= 0:
        raise PipelineError(
            "unreadable_video",
            "We could not determine the frame rate of this video. Re-export it as MP4 (H.264) and upload again.",
        )
    if not info["n_frames"] and info["duration_s"]:
        info["n_frames"] = int(round(info["duration_s"] * info["fps"]))
    info["duration_s"] = round(float(info["duration_s"]), 3)
    return info


def validate_video(path: Path) -> dict[str, Any]:
    info = probe_video(path)
    width, height = int(info["width"]), int(info["height"])
    duration = float(info["duration_s"])
    fps = float(info["fps"])

    if duration > settings.max_duration_s:
        raise PipelineError(
            "too_long",
            f"This video is {duration:.1f} s long, which exceeds the {settings.max_duration_s:.0f} s limit. "
            f"Trim it to a single set (up to {settings.max_duration_s:.0f} s) and upload again.",
        )
    if duration < settings.min_duration_s:
        raise PipelineError(
            "too_short",
            f"This video is only {duration:.1f} s long. Upload a clip between {settings.min_duration_s:.0f} "
            f"and {settings.max_duration_s:.0f} seconds showing at least one complete squat.",
        )
    if min(width, height) < 300 or max(width, height) < 480:
        raise PipelineError(
            "low_resolution",
            f"Video resolution is too low ({width}×{height}). Record at 480p or higher in portrait or landscape.",
        )
    if fps < 8:
        raise PipelineError(
            "low_fps",
            f"The video frame rate is too low ({fps:.1f} fps). Record at 24 fps or higher if possible.",
        )
    info["orientation"] = "portrait" if height > width else "landscape"
    return info


# ---------------------------------------------------------------------------
# 2. Pose + bar tracking over sampled frames
# ---------------------------------------------------------------------------

def _bar_anchor(primary: list[dict[str, float]] | None, width: int, height: int) -> tuple[float, float] | None:
    if not primary:
        return None

    def weighted(indices: list[int]) -> tuple[float, float] | None:
        weights = [max(0.01, float(primary[i].get("visibility") or 0.0)) for i in indices]
        if max(weights) < 0.3:
            return None
        wsum = sum(weights)
        x = sum(float(primary[i]["x"]) * w for i, w in zip(indices, weights)) / wsum * width
        y = sum(float(primary[i]["y"]) * w for i, w in zip(indices, weights)) / wsum * height
        return x, y

    wrists = weighted([15, 16])
    wrist_vis = mean_visibility(primary, [15, 16])
    if wrists is not None and wrist_vis >= 0.45:
        return wrists
    shoulders = weighted([11, 12])
    if shoulders is not None:
        return shoulders
    return wrists


def _sample_frames_and_track(
    video_path: Path,
    probe: dict[str, Any],
    sample_fps: float,
    min_visibility: float,
    progress_cb: ProgressCallback,
) -> tuple[list[dict[str, Any]], list[dict[str, Any] | None], bool]:
    fps = float(probe["fps"])
    n_frames = int(probe["n_frames"])
    width, height = int(probe["width"]), int(probe["height"])
    duration = float(probe["duration_s"])
    count = max(2, int(round(duration * sample_fps)) + 1)
    targets = sorted({
        min(max(0, n_frames - 1), int(round(k * fps / sample_fps)))
        for k in range(count)
    })

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise PipelineError("unreadable_video", "OpenCV could not open this video file.")
    extractor = PoseExtractor()
    tracker = BarTracker(width, height)
    hips = HipTracker(min_visibility)
    plate_seeded = False
    raw_plate: list[dict[str, Any] | None] = [None] * len(targets)
    frames: list[dict[str, Any]] = []
    prev_center: tuple[float, float] | None = None
    next_i = 0
    fi = 0
    last_report = 0.0
    try:
        while next_i < len(targets):
            ok, frame = cap.read()
            if not ok:
                break
            if fi == targets[next_i]:
                poses = extractor.detect(frame)
                primary, distinct_n, center = distinct_poses(poses, prev_center, width, height)
                if next_i == 0:
                    anchor = _bar_anchor(primary, width, height)
                    plate_seeded = tracker.initialize(frame, anchor)
                    if plate_seeded:
                        raw_plate[0] = {
                            "x": tracker.cx / width,
                            "y": tracker.cy / height,
                            "confidence": 0.95,
                            "found": True,
                            "plate_radius_px": round(tracker.radius, 1),
                        }
                elif plate_seeded:
                    raw_plate[next_i] = tracker.update(frame)
                frames.append({
                    "frame_index": fi,
                    "time_s": round(fi / fps, 4),
                    "pose_count": int(distinct_n),
                    "landmarks": primary,
                    "hip_estimates": hips.update(frame, primary if distinct_n == 1 else None, fi / fps),
                    "visibility_core": round(mean_visibility(primary, CORE_VISIBILITY_INDICES), 3) if primary else None,
                })
                if distinct_n >= 1 and center is not None:
                    prev_center = center if distinct_n == 1 else prev_center
                next_i += 1
                now = time.time()
                if now - last_report > 0.15 or next_i == len(targets):
                    last_report = now
                    frac = next_i / max(1, len(targets))
                    progress_cb("tracking_pose", 0.05 + 0.57 * frac)
            fi += 1
    finally:
        extractor.close()
        cap.release()

    if not frames:
        raise PipelineError("decode_failed", "No video frames could be decoded from this file.")
    # If the container had fewer frames than expected, keep arrays consistent.
    raw_plate = raw_plate[:len(frames)] + [None] * max(0, len(frames) - len(raw_plate))
    return frames, raw_plate, plate_seeded


# ---------------------------------------------------------------------------
# 3. Assemble bar path (plate tracker, fallback proxy)
# ---------------------------------------------------------------------------

def _build_bar(
    frames: list[dict[str, Any]],
    raw_plate: list[dict[str, Any] | None],
    plate_seeded: bool,
    width: int,
    height: int,
    quality_rules: dict[str, Any],
) -> dict[str, Any]:
    n = len(frames)
    min_bar_conf = float(quality_rules.get("min_bar_tracker_confidence", 0.45))
    min_vis = float(quality_rules.get("min_landmark_visibility", 0.5))
    times = [f["time_s"] for f in frames]

    def make_choice(name: str, xs: np.ndarray, ys: np.ndarray, observed: np.ndarray,
                    conf: np.ndarray, observed_fraction: float, confidence_mean: float,
                    quality_ok: bool, note: str, radius: float | None = None) -> dict[str, Any]:
        x_s = _fill_smooth(xs, 7) if np.isfinite(xs).any() else xs
        y_s = _fill_smooth(ys, 7) if np.isfinite(ys).any() else ys
        points = []
        for i in range(n):
            points.append({
                "frame_index": frames[i]["frame_index"],
                "time_s": times[i],
                "x": _r(x_s[i], 5),
                "y": _r(y_s[i], 5),
                "confidence": _r(conf[i], 3),
                "observed": bool(observed[i]),
                "interpolated": bool(not observed[i]),
            })
        return {
            "available": True,
            "source": "plate_template" if name == "plate_template" else name,
            "method": name,
            "estimated": True,
            "quality_ok": bool(quality_ok),
            "observed_fraction": round(float(observed_fraction), 3),
            "confidence_mean": round(float(confidence_mean), 3),
            "plate_radius_px": radius,
            "note": note,
            "points": points,
            "x": x_s,
            "y": y_s,
            "observed": observed,
            "conf": conf,
        }

    # ---- plate template tracker ----
    plate_choice: dict[str, Any] | None = None
    if plate_seeded and any(r is not None for r in raw_plate):
        found = np.array([bool(r and r.get("found")) for r in raw_plate], dtype=bool)
        found_count = int(found.sum())
        if found_count >= 2:
            xs = np.array([float(r["x"]) if r and r.get("found") else np.nan for r in raw_plate], dtype=float)
            ys = np.array([float(r["y"]) if r and r.get("found") else np.nan for r in raw_plate], dtype=float)
            conf = np.array([float(r.get("confidence") or 0.0) if r else 0.0 for r in raw_plate], dtype=float)
            observed_fraction = found_count / max(1, n)
            confidence_mean = float(np.mean(conf[found])) if found.any() else 0.0
            quality_ok = (
                observed_fraction >= 0.6
                and found_count >= max(3, int(0.5 * n))
                and confidence_mean >= min_bar_conf
            )
            radius = next((r.get("plate_radius_px") for r in raw_plate if r and r.get("plate_radius_px")), None)
            plate_choice = make_choice(
                "plate_template", xs, ys, found, conf, observed_fraction, confidence_mean, quality_ok,
                "Bar position estimated from the tracked weight-plate centre (OpenCV template tracking, seeded near the upper body).",
                radius,
            )

    # ---- pose proxy fallback ----
    proxy = proxy_bar_path(frames, width, height, min_vis)
    proxy_choice: dict[str, Any] | None = None
    if proxy is not None:
        path = proxy["path"]
        xs = np.array([float(p["x"]) for p in path], dtype=float)
        ys = np.array([float(p["y"]) for p in path], dtype=float)
        observed = np.array([bool(p.get("found")) for p in path], dtype=bool)
        conf = np.array([float(p.get("confidence") or 0.0) for p in path], dtype=float)
        proxy_choice = make_choice(
            proxy["source"], xs, ys, observed, conf, proxy["observed_fraction"],
            proxy["confidence_mean"], True, proxy["note"],
        )

    if plate_choice is not None and plate_choice["quality_ok"]:
        return plate_choice
    if proxy_choice is not None:
        return proxy_choice
    if plate_choice is not None:
        return plate_choice

    # ---- nothing usable ----
    return {
        "available": False,
        "source": "none",
        "method": "none",
        "estimated": True,
        "quality_ok": False,
        "observed_fraction": 0.0,
        "confidence_mean": 0.0,
        "plate_radius_px": None,
        "note": "No weight plate, wrist proxy or shoulder proxy could be tracked reliably.",
        "points": [],
        "x": None,
        "y": None,
        "observed": np.zeros(n, dtype=bool),
        "conf": np.zeros(n, dtype=float),
    }


# ---------------------------------------------------------------------------
# 4. Rep metrics
# ---------------------------------------------------------------------------

def _compute_series(
    frames: list[dict[str, Any]], side: str, width: int, height: int, patella_offset: float
) -> tuple[dict[str, np.ndarray], np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    n = len(frames)
    series = build_side_series(frames, side, width, height)
    for i, frame in enumerate(frames):
        estimate = frame.get("hip_estimates", {}).get(side)
        if estimate is not None:
            series["hip_x"][i], series["hip_y"][i] = estimate[0] * width, estimate[1] * height

    # A stationary foot is a useful check for occasional whole-leg jumps.
    # Reject only when both the ankle position and lower-leg length disagree.
    ankle = np.column_stack((series["ankle_x"], series["ankle_y"]))
    knee_xy = np.column_stack((series["knee_x"], series["knee_y"]))
    shank = np.linalg.norm(ankle - knee_xy, axis=1)
    if np.isfinite(shank).sum() >= 5:
        length = np.nanmedian(shank)
        drift = np.linalg.norm(ankle - np.nanmedian(ankle, axis=0), axis=1)
        if np.nanmedian(drift) < 0.08 * length:
            rejected = (drift > 0.18 * length) & (shank < 0.9 * length)
            for i in np.flatnonzero(rejected):
                frames[i]["pose_rejected"] = True
            for values in series.values():
                values[rejected] = np.nan

    # Smooth coordinates once. Angles, depth and the player all use these points.
    clean = {key: _fill_smooth(val, 5) for key, val in series.items()}

    depth = np.full(n, np.nan)
    back = np.full(n, np.nan)
    knee = np.full(n, np.nan)
    hip = np.full(n, np.nan)
    for i in range(n):
        if not frames[i].get("landmarks") or frames[i].get("pose_rejected"):
            continue
        hip_p = np.array([clean["hip_x"][i], clean["hip_y"][i]])
        knee_p = np.array([clean["knee_x"][i], clean["knee_y"][i]])
        ankle_p = np.array([clean["ankle_x"][i], clean["ankle_y"][i]])
        shoulder_p = np.array([clean["shoulder_x"][i], clean["shoulder_y"][i]])
        if not (np.isfinite(hip_p).all() and np.isfinite(knee_p).all() and np.isfinite(ankle_p).all() and np.isfinite(shoulder_p).all()):
            continue
        depth[i] = depth_margin_value(hip_p, knee_p, ankle_p, height, patella_offset)
        back[i] = back_angle_deg(hip_p, shoulder_p)
        knee[i] = knee_angle_deg(hip_p, knee_p, ankle_p)
        hip[i] = hip_angle_deg(shoulder_p, hip_p, knee_p)

    return clean, depth, back, knee, hip


def _build_reps(
    frames: list[dict[str, Any]],
    rep_specs: list[dict[str, Any]],
    skill: dict[str, Any],
    side: str,
    width: int,
    height: int,
    sample_fps: float,
    clean: dict[str, np.ndarray],
    depth_arr: np.ndarray,
    back_arr: np.ndarray,
    knee_arr: np.ndarray,
    hip_arr: np.ndarray,
    bar_ctx: dict[str, Any],
    midfoot: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[float | None]]:
    n = len(frames)
    times = [f["time_s"] for f in frames]
    qr = skill.get("quality_rules") or {}
    delay_steps = max(1, int(round(float(qr.get("keyframe_early_ascent_delay_s", 0.35)) * sample_fps)))
    bar_dev = compute_bar_deviations(bar_ctx["points"], midfoot, n) if bar_ctx.get("available") else [None] * n
    bar_dev_arr = np.array([np.nan if v is None else float(v) for v in bar_dev], dtype=float)
    mapping = SIDE_INDICES[side]

    def raw_vis(sample_idx: int, name: str) -> float:
        if sample_idx < 0 or sample_idx >= n:
            return 0.0
        landmarks = frames[sample_idx].get("landmarks")
        if not landmarks:
            return 0.0
        return float(landmarks[mapping[name]].get("visibility") or 0.0)

    reps: list[dict[str, Any]] = []
    for rep_idx, spec in enumerate(rep_specs, start=1):
        s, b, e = int(spec["start_idx"]), int(spec["bottom_idx"]), int(spec["end_idx"])
        s = max(0, min(n - 1, s)); b = max(0, min(n - 1, b)); e = max(0, min(n - 1, e))
        early = min(e, b + delay_steps)
        if early < b:
            early = b

        pose_valid_bottom = frames[b].get("landmarks") is not None and not frames[b].get("pose_rejected")
        raw_depth = None
        shank_fraction = None
        if pose_valid_bottom:
            points = frames[b]["landmarks"]
            raw_hip_y = points[mapping["hip"]]["y"] * height
            knee = np.array([clean["knee_x"][b], clean["knee_y"][b]])
            ankle = np.array([clean["ankle_x"][b], clean["ankle_y"][b]])
            shank_fraction = np.linalg.norm(ankle - knee) / height
            # Keep the same knee reference to isolate the effect of hip placement.
            raw_depth = depth_arr[b] + (raw_hip_y - clean["hip_y"][b]) / height
        foot_vals: list[float] = []
        for k in range(s, e + 1):
            landmarks = frames[k].get("landmarks")
            if not landmarks:
                foot_vals.extend([0.0, 0.0, 0.0])
                continue
            for name in ("heel", "toe", "ankle"):
                foot_vals.append(float(landmarks[mapping[name]].get("visibility") or 0.0))
        foot_vis_mean = float(np.mean(foot_vals)) if foot_vals else 0.0

        # Bar path metrics over this rep (observed frames only)
        bar_extra_metrics: dict[str, Any] = {}
        bar_worst_frame = None
        bar_worst_time = None
        bar_coverage_rep = None
        bar_conf_rep = None
        if bar_ctx.get("available") and len(bar_ctx.get("observed", [])) == n:
            seg = bar_dev_arr[s:e + 1]
            obs = np.asarray(bar_ctx["observed"][s:e + 1], dtype=bool) & np.isfinite(seg)
            if obs.any():
                absvals = np.abs(seg[obs])
                worst_rel = int(np.where(obs)[0][int(absvals.argmax())])
                worst_idx = s + worst_rel
                bar_worst_frame = int(frames[worst_idx]["frame_index"])
                bar_worst_time = round(float(times[worst_idx]), 3)
                bar_coverage_rep = round(float(obs.sum()) / max(1, e - s + 1), 3)
                bar_conf_rep = round(float(np.mean(np.asarray(bar_ctx["conf"])[s:e + 1][obs])), 3)
                bar_extra_metrics = {
                    "max_abs_bar_deviation_foot_lengths": _r(absvals.max()),
                    "signed_bar_deviation_at_bottom_foot_lengths": _r(bar_dev_arr[b]) if np.isfinite(bar_dev_arr[b]) else None,
                    "bar_deviation_at_standing_foot_lengths": _r(bar_dev_arr[s]) if np.isfinite(bar_dev_arr[s]) else None,
                }

        metrics: dict[str, Any] = {
            "depth_margin": _r(depth_arr[b]) if pose_valid_bottom else None,
            "bottom_back_angle_deg": _r(back_arr[b]) if np.isfinite(back_arr[b]) else None,
            "bottom_knee_angle_deg": _r(knee_arr[b]) if np.isfinite(knee_arr[b]) else None,
            "bottom_hip_angle_deg": _r(hip_arr[b]) if np.isfinite(hip_arr[b]) else None,
            "standing_back_angle_deg": _r(back_arr[s]) if np.isfinite(back_arr[s]) else None,
            "early_ascent_back_angle_deg": _r(back_arr[early]) if np.isfinite(back_arr[early]) else None,
            "back_angle_change_early_ascent_deg": (
                _r(back_arr[early] - back_arr[b])
                if np.isfinite(back_arr[early]) and np.isfinite(back_arr[b]) else None
            ),
            "hip_vertical_rise_early_ascent": (
                _r((clean["hip_y"][b] - clean["hip_y"][early]) / height)
                if np.isfinite(hip_arr[b]) and np.isfinite(hip_arr[early]) else None
            ),
        }
        metrics.update(bar_extra_metrics)

        rep = {
            "rep_index": rep_idx,
            "start_frame": int(frames[s]["frame_index"]),
            "bottom_frame": int(frames[b]["frame_index"]),
            "early_ascent_frame": int(frames[early]["frame_index"]),
            "end_frame": int(frames[e]["frame_index"]),
            "start_time_s": round(float(times[s]), 3),
            "bottom_time_s": round(float(times[b]), 3),
            "early_ascent_time_s": round(float(times[early]), 3),
            "end_time_s": round(float(times[e]), 3),
            "descent_s": round(float(times[b] - times[s]), 3),
            "ascent_s": round(float(times[e] - times[b]), 3),
            "bar_worst_frame": bar_worst_frame,
            "bar_worst_time_s": bar_worst_time,
            "metrics": metrics,
            "quality": {
                "pose_valid_at_bottom": bool(pose_valid_bottom),
                "depth_margin_raw_hip": _r(raw_depth),
                "shank_frame_fraction": _r(shank_fraction),
                "hip_motion_refined": pose_valid_bottom and side in frames[b].get("hip_estimates", {}),
                "hip_visibility_bottom": round(raw_vis(b, "hip"), 3),
                "knee_visibility_bottom": round(raw_vis(b, "knee"), 3),
                "ankle_visibility_bottom": round(raw_vis(b, "ankle"), 3),
                "shoulder_visibility_bottom": round(raw_vis(b, "shoulder"), 3),
                "foot_visibility_mean": round(foot_vis_mean, 3),
                "bar_coverage_rep": bar_coverage_rep,
                "bar_confidence_rep": bar_conf_rep,
            },
        }
        reps.append(rep)
    return reps, bar_dev


# ---------------------------------------------------------------------------
# 5. Keyframes
# ---------------------------------------------------------------------------

def _save_keyframes(
    video_path: Path,
    job_dir: Path,
    job_id: str,
    frames: list[dict[str, Any]],
    reps: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if not frames:
        return []
    frame_pos = {int(f["frame_index"]): i for i, f in enumerate(frames)}

    def sample_idx_for(frame_index: int | None) -> int | None:
        if frame_index is None:
            return None
        return frame_pos.get(int(frame_index))

    first_valid = next((i for i, f in enumerate(frames) if f.get("landmarks")), 0)
    standing_idx = first_valid
    if reps:
        cand = sample_idx_for(reps[0].get("start_frame"))
        if cand is not None:
            standing_idx = cand

    specs: list[tuple[str, str, str, int | None, int]] = [
        ("standing", "Standing setup", "standing", None, standing_idx)
    ]
    for rep in reps:
        b_idx = sample_idx_for(rep.get("bottom_frame"))
        e_idx = sample_idx_for(rep.get("early_ascent_frame"))
        if b_idx is not None:
            specs.append((f"rep{rep['rep_index']}_bottom", f"Rep {rep['rep_index']} · bottom",
                          "bottom", rep["rep_index"], b_idx))
        if e_idx is not None and e_idx != b_idx:
            specs.append((f"rep{rep['rep_index']}_early", f"Rep {rep['rep_index']} · early ascent",
                          "early_ascent", rep["rep_index"], e_idx))

    out_dir = job_dir / "frames"
    out_dir.mkdir(parents=True, exist_ok=True)
    cap = cv2.VideoCapture(str(video_path))
    keyframes: list[dict[str, Any]] = []
    try:
        for kf_id, label, role, rep_index, s_idx in specs:
            frame_index = int(frames[s_idx]["frame_index"])
            cap.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            h, w = frame.shape[:2]
            if w > 960:
                scale = 960.0 / w
                frame = cv2.resize(frame, (960, int(round(h * scale))), interpolation=cv2.INTER_AREA)
            filename = f"{kf_id}.jpg"
            out_path = out_dir / filename
            ok_enc, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 86])
            if not ok_enc:
                continue
            out_path.write_bytes(buf.tobytes())
            keyframes.append({
                "id": kf_id,
                "label": label,
                "role": role,
                "rep_index": rep_index,
                "frame_index": frame_index,
                "time_s": round(float(frames[s_idx]["time_s"]), 3),
                "filename": filename,
                "path": str(out_path),
                "url": f"/api/analyses/{job_id}/frames/{filename}",
            })
    finally:
        cap.release()
    return keyframes


# ---------------------------------------------------------------------------
# 6. Feedback (LLM agent + deterministic merge)
# ---------------------------------------------------------------------------

def _run_feedback(
    skill: dict[str, Any],
    reps: list[dict[str, Any]],
    deterministic_findings: list[dict[str, Any]],
    context: dict[str, Any],
    job_id: str,
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    det = copy.deepcopy(deterministic_findings)
    agent_meta: dict[str, Any] = {
        "status": "unavailable",
        "model": settings.llm_model if settings.llm_configured else None,
        "usage": None,
        "latency_ms": None,
        "error": None,
        "configured": settings.llm_configured,
    }
    agent_summary: str | None = None
    agent_takeaway: str | None = None
    raw_agent_findings: list[dict[str, Any]] = []
    status = "unavailable"
    error: str | None = None

    try:
        out = run_agent(skill, reps, det, context)
        status = "completed"
        agent_summary = (out.get("overall_summary") or "").strip() or None
        agent_takeaway = (out.get("key_takeaway") or "").strip() or None
        raw_agent_findings = out.get("agent_findings") or []
        agent_meta.update({
            "status": "completed",
            "model": out.get("model"),
            "usage": out.get("usage"),
            "latency_ms": out.get("latency_ms"),
            "error": None,
        })
        # Apply rewritten explanations/cues to deterministic findings without
        # touching their verdicts or measurements.
        overrides = {
            str(item.get("finding_id")): item
            for item in (out.get("deterministic_text") or [])
            if isinstance(item, dict) and item.get("finding_id")
        }
        for finding in det:
            override = overrides.get(finding["id"])
            if not override or finding["verdict"] == "cannot_assess":
                continue
            new_explanation = override.get("explanation")
            new_cue = override.get("cue")
            if isinstance(new_explanation, str) and new_explanation.strip():
                finding["explanation"] = new_explanation.strip()
                finding["agent_text"] = True
            if isinstance(new_cue, str) and new_cue.strip():
                finding["cue"] = new_cue.strip()
                finding["agent_text"] = True
    except AgentUnavailable as exc:
        status = "unavailable"
        error = str(exc)
        agent_meta.update({"status": "unavailable", "error": error})
    except AgentError as exc:
        status = "failed"
        error = str(exc)
        agent_meta.update({"status": "failed", "error": error})

    try:
        agent_findings = evaluator.build_agent_findings(
            skill, reps, raw_agent_findings, status, error
        )
    except Exception as exc:  # defensive: never lose deterministic results
        agent_findings = evaluator.build_agent_findings(
            skill, reps, [], "failed", f"Feedback merge error: {exc}"
        )
        status = "failed"
        error = error or f"Feedback merge error: {exc}"
        agent_meta.update({"status": "failed", "error": error})

    combined = det + agent_findings
    order = {c["id"]: i for i, c in enumerate(skill["criteria"])}
    combined.sort(key=lambda f: (int(f.get("rep_index") or 0), order.get(f.get("criterion_id"), 999)))
    counts = evaluator.tally(combined)
    summary = (agent_summary or "").strip() or evaluator.default_summary(skill, reps, combined)
    takeaway = (agent_takeaway or "").strip() or evaluator.default_takeaway(combined)
    overall = {
        "reps_detected": len(reps),
        "counts": counts,
        "total_findings": len(combined),
        "summary": summary,
        "key_takeaway": takeaway,
        "feedback_status": status,
        "feedback_error": error,
        "feedback_model": agent_meta.get("model") if status == "completed" else None,
        "feedback_usage": agent_meta.get("usage") if status == "completed" else None,
        "feedback_latency_ms": agent_meta.get("latency_ms") if status == "completed" else None,
    }
    return combined, overall, agent_meta


def _public_keyframes(keyframes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: v for k, v in kf.items() if k != "path"} for kf in keyframes]


def _public_bar(bar_ctx: dict[str, Any]) -> dict[str, Any]:
    return {
        "available": bool(bar_ctx.get("available")),
        "source": bar_ctx.get("source"),
        "method": bar_ctx.get("method"),
        "estimated": True,
        "quality_ok": bool(bar_ctx.get("quality_ok")),
        "observed_fraction": bar_ctx.get("observed_fraction"),
        "confidence_mean": bar_ctx.get("confidence_mean"),
        "plate_radius_px": bar_ctx.get("plate_radius_px"),
        "note": bar_ctx.get("note"),
    }


# ---------------------------------------------------------------------------
# 7. Full analysis entry point
# ---------------------------------------------------------------------------

def run_analysis(
    job_id: str,
    video_path: Path,
    filename: str,
    job_dir: Path,
    progress_cb: ProgressCallback,
) -> dict[str, Any]:
    video_path = Path(video_path)
    job_dir = Path(job_dir)

    # 1. Validate ----------------------------------------------------------
    progress_cb("validating", 0.02)
    probe = validate_video(video_path)
    width, height = int(probe["width"]), int(probe["height"])
    fps = float(probe["fps"])
    duration = float(probe["duration_s"])

    # 2. Load skill fresh --------------------------------------------------
    skill = load_skill()
    qr = skill.get("quality_rules") or {}
    sample_fps = float(qr.get("sample_fps", 12.0))
    min_vis = float(qr.get("min_landmark_visibility", 0.5))
    min_valid_frac = float(qr.get("min_tracking_valid_fraction", 0.6))
    multi_frac_threshold = float(qr.get("multiple_people_frame_fraction", 0.25))
    min_reps_required = int(qr.get("min_reps_required", 1))
    assumptions_by_id = skill.get("assumptions_by_id") or {}
    patella_offset = float((assumptions_by_id.get("patella_top_offset") or {}).get("value", 0.06))
    progress_cb("validating", 0.04)

    # 3. Pose + bar tracking over sampled frames ---------------------------
    progress_cb("tracking_pose", 0.05)
    frames, raw_plate, plate_seeded = _sample_frames_and_track(
        video_path, probe, sample_fps, min_vis, progress_cb
    )
    n = len(frames)
    times = [float(f["time_s"]) for f in frames]

    progress_cb("tracking_bar", 0.63)
    bar_ctx = _build_bar(frames, raw_plate, plate_seeded, width, height, qr)
    side = choose_side(frames)
    midfoot = compute_midfoot(frames, side, width, height)
    bar_dev = compute_bar_deviations(bar_ctx["points"], midfoot, n) if bar_ctx.get("available") else [None] * n
    for i, point in enumerate(bar_ctx.get("points", [])):
        if i < len(bar_dev) and bar_dev[i] is not None:
            point["deviation_foot_lengths"] = _r(bar_dev[i], 4)

    # 4. Series + reps -----------------------------------------------------
    progress_cb("detecting_reps", 0.70)
    clean, depth_arr, back_arr, knee_arr, hip_arr = _compute_series(
        frames, side, width, height, patella_offset
    )
    if bar_ctx.get("available") and float(bar_ctx.get("observed_fraction") or 0) >= 0.6:
        signal = np.asarray(bar_ctx["y"], dtype=float)
        signal_source = "bar_y"
    else:
        signal = np.asarray(clean["hip_y"], dtype=float) / height
        signal_source = "hip_y"
    rep_specs = detect_reps(signal, sample_fps, times)
    reps, _ = _build_reps(
        frames, rep_specs, skill, side, width, height, sample_fps,
        clean, depth_arr, back_arr, knee_arr, hip_arr, bar_ctx, midfoot,
    )

    # 5. Quality / blocking issues ----------------------------------------
    valid_count = sum(1 for f in frames if f.get("landmarks") and not f.get("pose_rejected"))
    coverage = valid_count / max(1, n)
    multi_count = sum(1 for f in frames if int(f.get("pose_count") or 0) > 1)
    multi_fraction = multi_count / max(1, n)

    blocking_issues: list[dict[str, str]] = []
    if multi_fraction >= multi_frac_threshold:
        blocking_issues.append({
            "code": "multiple_people",
            "title": "More than one person in frame",
            "message": (
                f"More than one person was detected in {multi_fraction * 100:.0f}% of sampled frames. "
                "Record one lifter at a time from the side so landmarks and bar path can be attributed to one person."
            ),
        })
    if coverage < min_valid_frac:
        blocking_issues.append({
            "code": "low_tracking",
            "title": "Lifter could not be tracked reliably",
            "message": (
                f"Usable landmarks were found in only {coverage * 100:.0f}% of sampled frames "
                f"(needs at least {min_valid_frac * 100:.0f}%). Check lighting and framing, and keep the whole body in view from the side."
            ),
        })
    if len(reps) < min_reps_required:
        blocking_issues.append({
            "code": "no_reps_detected",
            "title": "No squat repetition detected",
            "message": (
                "No complete squat repetition was detected. Make sure the clip shows at least one full "
                "down-and-up movement from the side."
            ),
        })

    # 6. Keyframes ----------------------------------------------------------
    progress_cb("assessing", 0.78)
    keyframes_internal = _save_keyframes(video_path, job_dir, job_id, frames, reps)
    public_keyframes = _public_keyframes(keyframes_internal)

    # 7. Deterministic + agent assessment ----------------------------------
    deterministic_findings = evaluator.evaluate_deterministic(skill, reps, bar_ctx, midfoot)
    unassessable = evaluator.unassessable_criteria(skill)

    bar_public = _public_bar(bar_ctx)
    quality_summary = {
        "coverage": round(coverage, 3),
        "valid_sampled_frames": valid_count,
        "sampled_frames": n,
        "multiple_people_fraction": round(multi_fraction, 3),
        "pose_model": settings.pose_model_name,
        "side_selected": side,
        "issues": [i["code"] for i in blocking_issues],
        "signal_source": signal_source,
    }
    bar_path_public = {
        **bar_public,
        "midfoot": midfoot,
        "points": bar_ctx.get("points", []),
    }

    video_public = {
        "filename": filename,
        "width": width,
        "height": height,
        "duration_s": round(duration, 3),
        "fps": round(fps, 3),
        "size_bytes": int(probe.get("size_bytes") or 0),
        "codec": probe.get("codec"),
        "orientation": probe.get("orientation"),
        "sample_fps": sample_fps,
        "sampled_frames": n,
    }

    landmarks_public = []
    for i, f in enumerate(frames):
        landmarks = None if f.get("pose_rejected") else f.get("landmarks")
        if landmarks:
            pts = [
                [round(float(lm["x"]), 5), round(float(lm["y"]), 5), round(float(lm.get("visibility") or 0.0), 3)]
                for lm in landmarks
            ]
            for name, joint in SIDE_INDICES[side].items():
                if f"{name}_x" in clean:
                    pts[joint][0] = round(float(clean[f"{name}_x"][i]) / width, 5)
                    pts[joint][1] = round(float(clean[f"{name}_y"][i]) / height, 5)
        else:
            pts = None
        landmarks_public.append({
            "frame_index": int(f["frame_index"]),
            "time_s": float(f["time_s"]),
            "pose_count": int(f.get("pose_count") or 0),
            "valid": landmarks is not None,
            "hip_motion_refined": landmarks is not None and side in f["hip_estimates"],
            "points": pts,
        })

    if blocking_issues:
        # Unassessable video: do not score technique and do not call the LLM.
        tips = {
            "multiple_people": "Record a single lifter from the side and upload again.",
            "low_tracking": "Improve lighting and keep the full body in frame from the side, then upload again.",
            "no_reps_detected": "Upload a clip showing at least one complete squat repetition from the side.",
        }
        codes = [i["code"] for i in blocking_issues]
        overall = {
            "reps_detected": len(reps),
            "counts": {"meets_standard": 0, "does_not_meet_standard": 0, "cannot_assess": 0},
            "total_findings": 0,
            "summary": "This video could not be assessed. " + " ".join(i["message"] for i in blocking_issues),
            "key_takeaway": tips.get(codes[0], "Re-record the squat from the side and upload again."),
            "feedback_status": "skipped_blocked",
            "feedback_error": None,
            "feedback_model": None,
            "feedback_usage": None,
            "feedback_latency_ms": None,
        }
        findings: list[dict[str, Any]] = []
        agent_meta = {
            "status": "skipped_blocked",
            "model": None,
            "usage": None,
            "latency_ms": None,
            "error": None,
            "configured": settings.llm_configured,
        }
        progress_cb("done", 1.0)
    else:
        context = {
            "video": video_public,
            "quality_summary": quality_summary,
            "bar_summary": bar_public,
            "midfoot": midfoot,
            "keyframes": keyframes_internal,
        }
        progress_cb("generating_feedback", 0.86)
        findings, overall, agent_meta = _run_feedback(
            skill, reps, deterministic_findings, context, job_id
        )
        progress_cb("done", 1.0)

    skill_public = {
        "id": skill["skill"].get("id"),
        "name": skill["skill"].get("name"),
        "version": skill["skill"].get("version"),
        "reference_pages": skill["skill"].get("reference_pages"),
        "criteria_sha": skill["meta"].get("criteria_sha"),
        "instructions_sha": skill["meta"].get("instructions_sha"),
    }

    return {
        "video": video_public,
        "skill": skill_public,
        "assumptions": skill.get("assumptions", []),
        "quality": {
            **quality_summary,
            "blocking_issues": blocking_issues,
            "bar": bar_public,
            "midfoot": midfoot,
        },
        "landmarks": landmarks_public,
        "bar_path": bar_path_public,
        "reps": reps,
        "keyframes": public_keyframes,
        "findings": findings,
        "unassessable_criteria": unassessable,
        "overall": overall,
        "agent": agent_meta,
    }


# ---------------------------------------------------------------------------
# 8. Retry feedback only (LLM failure / missing key)
# ---------------------------------------------------------------------------

def retry_feedback(job_id: str, job_dir: Path, result: dict[str, Any]) -> dict[str, Any]:
    skill = load_skill()
    reps = result.get("reps") or []
    blocking = (result.get("quality") or {}).get("blocking_issues") or []
    if blocking or not reps:
        return result

    deterministic = [
        copy.deepcopy(f) for f in (result.get("findings") or [])
        if f.get("evaluation") == "deterministic"
    ]
    keyframes = []
    for kf in result.get("keyframes") or []:
        item = dict(kf)
        item["path"] = str(Path(job_dir) / "frames" / str(kf.get("filename")))
        keyframes.append(item)
    quality = result.get("quality") or {}
    quality_summary = {
        k: quality.get(k) for k in (
            "coverage", "valid_sampled_frames", "sampled_frames", "multiple_people_fraction",
            "pose_model", "side_selected", "issues", "signal_source",
        )
    }
    context = {
        "video": result.get("video"),
        "quality_summary": quality_summary,
        "bar_summary": quality.get("bar"),
        "midfoot": quality.get("midfoot"),
        "keyframes": keyframes,
    }
    findings, overall, agent_meta = _run_feedback(skill, reps, deterministic, context, job_id)

    updated = copy.deepcopy(result)
    updated["findings"] = findings
    updated["overall"] = overall
    updated["agent"] = agent_meta
    updated["skill"] = {
        "id": skill["skill"].get("id"),
        "name": skill["skill"].get("name"),
        "version": skill["skill"].get("version"),
        "reference_pages": skill["skill"].get("reference_pages"),
        "criteria_sha": skill["meta"].get("criteria_sha"),
        "instructions_sha": skill["meta"].get("instructions_sha"),
    }
    updated["assumptions"] = skill.get("assumptions", [])
    return updated
