import numpy as np

from app.pipeline.reps import detect_reps


def _time_axis(n: int, fps: float = 12.0) -> list[float]:
    return [round(i / fps, 4) for i in range(n)]


def test_detects_two_squat_bottoms():
    fps = 12.0
    n = 96
    t = np.arange(n)
    # Baseline ~0.38; two dips peaking around indices 25 and 74.
    signal = 0.38 + 0.25 * (
        np.exp(-((t - 25) / 7.0) ** 2) + np.exp(-((t - 74) / 8.0) ** 2)
    )
    reps = detect_reps(signal, fps, _time_axis(n, fps))
    assert len(reps) == 2
    assert abs(reps[0]["bottom_idx"] - 25) <= 1
    assert abs(reps[1]["bottom_idx"] - 74) <= 1
    # Standing boundaries sit at lower signal values than the bottoms.
    for rep in reps:
        assert signal[rep["start_idx"]] < signal[rep["bottom_idx"]]
        assert signal[rep["end_idx"]] < signal[rep["bottom_idx"]]
        assert rep["start_time_s"] < rep["bottom_time_s"] < rep["end_time_s"]
    assert reps[0]["end_time_s"] <= reps[1]["bottom_time_s"]


def test_flat_or_short_signal_has_no_reps():
    fps = 12.0
    flat = np.full(60, 0.5) + np.random.default_rng(1).normal(0, 0.001, 60)
    assert detect_reps(flat, fps, _time_axis(60, fps)) == []
    assert detect_reps(np.array([0.5]), fps, [0.0]) == []
    assert detect_reps(np.array([np.nan, np.nan, np.nan]), fps, [0.0, 0.1, 0.2]) == []


def test_nan_gap_is_interpolated():
    fps = 12.0
    n = 60
    t = np.arange(n)
    signal = 0.4 + 0.22 * np.exp(-((t - 30) / 6.0) ** 2)
    signal[28:33] = np.nan
    reps = detect_reps(signal, fps, _time_axis(n, fps))
    assert len(reps) == 1
    assert abs(reps[0]["bottom_idx"] - 30) <= 1
