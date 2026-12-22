from __future__ import annotations

from typing import Any

import numpy as np
from scipy.signal import find_peaks

from .metrics import smooth_series


def detect_reps(
    signal: list[float] | np.ndarray,
    sample_fps: float,
    time_s: list[float],
    min_prominence: float = 0.03,
    min_distance_s: float = 0.7,
) -> list[dict[str, Any]]:
    """Find squat repetitions from a vertical signal (bar y or hip y, y grows down).

    A repetition is a downward phase (signal maximum = bottom) followed by an
    upward phase (signal minimum = standing). Returns sample indices for
    start (standing), bottom, end (standing) plus timestamps.
    """
    raw = np.asarray(signal, dtype=float)
    if len(raw) < 3 or not np.isfinite(raw).any():
        return []
    arr = raw.copy()
    bad = ~np.isfinite(arr)
    if bad.all():
        return []
    if bad.any():
        idx = np.arange(len(arr))
        arr = np.interp(idx, idx[~bad], arr[~bad])
    smoothed = smooth_series(arr, window=7, polyorder=2)
    n = len(smoothed)
    distance = max(3, int(round(min_distance_s * sample_fps)))
    peaks, props = find_peaks(smoothed, prominence=min_prominence, distance=distance)
    if len(peaks) == 0:
        return []

    reps: list[dict[str, Any]] = []
    peak_list = [int(p) for p in peaks]
    for i, peak in enumerate(peak_list):
        left_bound = peak_list[i - 1] if i > 0 else 0
        right_bound = peak_list[i + 1] if i + 1 < len(peak_list) else n - 1
        start = left_bound + int(np.argmin(smoothed[left_bound:peak + 1]))
        end = peak + int(np.argmin(smoothed[peak:right_bound + 1]))
        if end <= start:
            continue
        amplitude = float(smoothed[peak] - min(smoothed[start], smoothed[end]))
        duration = float(time_s[end] - time_s[start]) if end < len(time_s) and start < len(time_s) else 0.0
        if amplitude < min_prominence or duration < 0.35:
            continue
        reps.append({
            "start_idx": start,
            "bottom_idx": peak,
            "end_idx": end,
            "start_time_s": round(float(time_s[start]), 3),
            "bottom_time_s": round(float(time_s[peak]), 3),
            "end_time_s": round(float(time_s[end]), 3),
            "descent_s": round(float(time_s[peak] - time_s[start]), 3),
            "ascent_s": round(float(time_s[end] - time_s[peak]), 3),
            "amplitude": round(amplitude, 4),
        })
    return reps
