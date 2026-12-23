from __future__ import annotations

import math
import operator
from typing import Any

OPERATOR_FUNCS = {
    ">=": operator.ge,
    "<=": operator.le,
    ">": operator.gt,
    "<": operator.lt,
    "==": operator.eq,
}

VERDICT_LABELS = {
    "meets_standard": "Meets standard",
    "does_not_meet_standard": "Does not meet standard",
    "cannot_assess": "Cannot assess",
}


def criterion_source(criterion: dict[str, Any]) -> dict[str, Any]:
    src = criterion.get("source") or {}
    return {
        "reference_page": src.get("reference_page"),
        "pdf_page": src.get("pdf_page"),
        "section": src.get("section"),
        "figure": src.get("figure"),
        "quote": src.get("quote"),
    }


def pick_cue(criterion: dict[str, Any], index: int = 0) -> str | None:
    cues = criterion.get("coaching_cues") or []
    if not cues:
        return None
    return cues[min(index, len(cues) - 1)]


def _join_notes(notes: list[str] | None) -> str | None:
    if not notes:
        return None
    return " ".join(str(n).strip() for n in notes if str(n).strip())


def _round(value: float | None, digits: int = 4) -> float | None:
    if value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    return round(f, digits)


def _format_measurement_summary(criterion_id: str, metric: str, value: float | None,
                                 op: str, threshold: float, units: str | None,
                                 provenance: str, rep: dict[str, Any] | None = None) -> str | None:
    if value is None:
        return None
    if metric == "depth_margin":
        direction = "below" if value >= threshold else "above"
        return (
            f"Depth margin {value:+.3f} frame heights at the bottom "
            f"(hip joint {abs(value) * 100:.1f}% of frame height {direction} the estimated patella top; "
            f"standard {op} {threshold:.2f})."
        )
    if metric == "max_abs_bar_deviation_foot_lengths":
        extra = ""
        if rep is not None:
            signed = (rep.get("metrics") or {}).get("signed_bar_deviation_at_bottom_foot_lengths")
            if signed is not None:
                where = "forward of" if signed > 0 else "behind"
                extra = f" At the bottom the bar is {abs(signed):.2f} foot lengths {where} the midfoot."
        tolerance = " (implementation tolerance, not a document threshold)" if provenance == "implementation_assumption" else ""
        return (
            f"Worst bar offset {value:.3f} foot lengths from the estimated midfoot during the rep "
            f"(limit {op} {threshold:.2f}{tolerance}).{extra}"
        )
    unit = f" {units}" if units else ""
    return f"{metric} = {value:.3f}{unit} (standard {op} {threshold:.3f})."


def _explanation(criterion: dict[str, Any], verdict: str, rep: dict[str, Any], value: float | None,
                 measurement: dict[str, Any] | None, reason: str | None) -> str:
    cid = criterion["id"]
    n = rep["rep_index"]
    if verdict == "cannot_assess":
        return reason or "There is not enough reliable evidence to assess this criterion for this rep."
    if cid == "depth":
        if verdict == "meets_standard":
            return (
                f"Rep {n} reached depth: at the bottom the hip joint is estimated below the top of the "
                f"patella (depth margin {value:+.3f} frame heights)."
            )
        return (
            f"Rep {n} stopped above the required depth: at the bottom the hip joint is estimated "
            f"{abs(value) * 100:.1f}% of frame height above the top of the patella "
            f"(margin {value:+.3f}; needs ≥ 0.00)."
        )
    if cid == "bar_path_midfoot":
        signed = (rep.get("metrics") or {}).get("signed_bar_deviation_at_bottom_foot_lengths")
        where = ""
        if signed is not None:
            where = " At the bottom the bar is " + (
                f"{abs(signed):.2f} foot lengths forward of the midfoot." if signed > 0
                else f"{abs(signed):.2f} foot lengths behind the midfoot."
            )
        if verdict == "meets_standard":
            return (
                f"The bar stayed close to vertically aligned over the midfoot in rep {n}: its largest "
                f"estimated horizontal offset was {value:.3f} foot lengths (limit {measurement['threshold']:.2f})."
            )
        return (
            f"The bar drifted away from the estimated midfoot in rep {n}: its largest horizontal offset was "
            f"{value:.2f} foot lengths (limit {measurement['threshold']:.2f}, an implementation tolerance).{where}"
        )
    claim = (criterion.get("measurement") or {}).get("claim") or criterion["title"]
    return f"Rep {n}: {claim} ({verdict.replace('_', ' ')})."


def _required_landmarks_ok(criterion: dict[str, Any], rep: dict[str, Any],
                           quality_rules: dict[str, Any], bar_info: dict[str, Any],
                           midfoot: dict[str, Any]) -> tuple[bool, str | None]:
    measurement = criterion.get("measurement") or {}
    min_vis = float(quality_rules.get("min_landmark_visibility", 0.5))
    required = measurement.get("required_landmarks") or []
    quality = rep.get("quality") or {}

    if required and not quality.get("pose_valid_at_bottom", False):
        return False, (
            "Landmark tracking was not reliable at the bottom of this repetition, so this criterion "
            "cannot be assessed."
        )
    for name in required:
        vis = quality.get(f"{name}_visibility_bottom")
        if vis is None or float(vis) < min_vis:
            return False, (
                f"The {name} landmark was not visible enough at the bottom of this repetition "
                f"(visibility {float(vis or 0):.2f} < {min_vis:.2f}), so this criterion cannot be assessed."
            )

    required_items = measurement.get("required") or []
    if "bar" in required_items:
        if not bar_info.get("available"):
            return False, "No barbell / plate could be tracked in this video, so the bar path cannot be assessed."
        if not bar_info.get("quality_ok", False):
            return False, (
                "Bar tracking quality was too low for this video "
                f"(mean confidence {float(bar_info.get('confidence_mean') or 0):.2f}, "
                f"observed {float(bar_info.get('observed_fraction') or 0) * 100:.0f}% of frames)."
            )
        cov = quality.get("bar_coverage_rep")
        if cov is not None and float(cov) < 0.5:
            return False, "The barbell was not tracked through enough of this repetition to assess bar path."
    if "foot" in required_items:
        if not midfoot.get("available"):
            return False, (
                "The feet were not visible enough to estimate the midfoot, so the bar path cannot be assessed."
            )
        foot_vis = quality.get("foot_visibility_mean")
        if foot_vis is None or float(foot_vis) < min_vis:
            return False, (
                "The heel/toe landmarks were not visible enough to estimate the midfoot for this repetition."
            )
    return True, None


def evaluate_deterministic(
    skill: dict[str, Any],
    reps: list[dict[str, Any]],
    bar_info: dict[str, Any],
    midfoot: dict[str, Any],
) -> list[dict[str, Any]]:
    """Evaluate every deterministic criterion for every detected rep.

    Rules (metric, operator, threshold, provenance, required inputs) are read from
    the document-derived skill. No thresholds are hard-coded here.
    """
    quality_rules = skill.get("quality_rules") or {}
    findings: list[dict[str, Any]] = []
    for criterion in skill["criteria"]:
        if criterion.get("evaluation") != "deterministic":
            continue
        measurement = criterion["measurement"]
        metric = measurement["metric"]
        op = measurement["operator"]
        threshold = float(measurement["threshold"])
        units = measurement.get("units")
        provenance = measurement.get("threshold_provenance", "document")
        assumption_ids = measurement.get("assumption_ids") or []
        assumptions_by_id = skill.get("assumptions_by_id") or {}
        cmp_func = OPERATOR_FUNCS[op]

        for rep in reps:
            value = _round((rep.get("metrics") or {}).get(metric))
            evidence_frame = rep.get("bottom_frame")
            evidence_time = rep.get("bottom_time_s")
            if metric == "max_abs_bar_deviation_foot_lengths" and rep.get("bar_worst_frame") is not None:
                evidence_frame = rep.get("bar_worst_frame")
                evidence_time = rep.get("bar_worst_time_s")

            ok, reason = _required_landmarks_ok(criterion, rep, quality_rules, bar_info, midfoot)
            if ok and value is None:
                ok, reason = False, "The measurement could not be computed for this repetition."

            if ok and metric == "depth_margin":
                quality = rep.get("quality") or {}
                raw = quality.get("depth_margin_raw_hip")
                scale = quality.get("shank_frame_fraction")
                fraction = float(assumptions_by_id.get("depth_uncertainty", {}).get("value", 0))
                if raw is not None and cmp_func(raw, threshold) != cmp_func(value, threshold):
                    ok = False
                    reason = (
                        "The original and stabilized hip positions fall on opposite sides of the "
                        "depth threshold. This view cannot reliably establish depth."
                    )
                elif scale and fraction > 0 and abs(value - threshold) <= fraction * scale:
                    ok = False
                    reason = (
                        "The estimated hip and knee heights are too close to call. The margin is "
                        f"within the tracking allowance ({fraction:.0%} of the knee-to-ankle length)."
                    )

            if not ok:
                verdict = "cannot_assess"
                met = None
            else:
                met = bool(cmp_func(float(value), threshold))
                verdict = "meets_standard" if met else "does_not_meet_standard"

            measurement_obj = {
                "metric": metric,
                "value": value,
                "operator": op,
                "threshold": threshold,
                "units": units,
                "met": met,
                "provenance": provenance,
                "assumption_ids": assumption_ids,
            }
            uncertainty_parts: list[str] = []
            notes = criterion.get("uncertainty_notes") or []
            if notes:
                uncertainty_parts.append(str(notes[0]))
            if verdict == "cannot_assess" and reason:
                uncertainty_parts = [reason]

            finding = {
                "id": f"{criterion['id']}-rep{rep['rep_index']}",
                "criterion_id": criterion["id"],
                "criterion_title": criterion["title"],
                "short_title": criterion.get("short_title", criterion["title"]),
                "category": criterion.get("category"),
                "rep_index": rep["rep_index"],
                "verdict": verdict,
                "verdict_label": VERDICT_LABELS[verdict],
                "frame_index": evidence_frame,
                "time_s": evidence_time,
                "measurement": measurement_obj,
                "measurement_summary": _format_measurement_summary(
                    criterion["id"], metric, value, op, threshold, units, provenance, rep
                ) if ok else None,
                "explanation": _explanation(criterion, verdict, rep, value, measurement_obj, reason),
                "cue": pick_cue(criterion) if ok else None,
                "uncertainty": _join_notes(uncertainty_parts),
                "provenance": provenance,
                "assumption_ids": assumption_ids,
                "assumptions": [
                    {
                        "id": aid,
                        "value": assumptions_by_id.get(aid, {}).get("value"),
                        "unit": assumptions_by_id.get(aid, {}).get("unit"),
                        "rationale": assumptions_by_id.get(aid, {}).get("rationale"),
                    }
                    for aid in assumption_ids
                    if aid in assumptions_by_id
                ],
                "source": criterion_source(criterion),
                "evaluation": "deterministic",
                "agent_text": False,
            }
            findings.append(finding)
    return findings


def support_metrics(criterion: dict[str, Any], rep: dict[str, Any]) -> dict[str, Any]:
    metrics = rep.get("metrics") or {}
    keys = criterion.get("metrics") or []
    out = {key: _round(metrics.get(key)) for key in keys if key in metrics}
    return out


def build_agent_findings(
    skill: dict[str, Any],
    reps: list[dict[str, Any]],
    agent_findings_raw: list[dict[str, Any]],
    feedback_status: str,
    feedback_error: str | None,
) -> list[dict[str, Any]]:
    """Merge validated LLM agent output with the skill; deterministic verdicts are
    never touched. Missing agent findings become cannot_assess, not invented verdicts."""
    agent_criteria = [c for c in skill["criteria"] if c.get("evaluation") == "agent"]
    rep_indices = {r["rep_index"] for r in reps}
    reps_by_index = {r["rep_index"]: r for r in reps}

    by_key: dict[tuple[int, str], dict[str, Any]] = {}
    for raw in agent_findings_raw or []:
        try:
            rep_idx = int(raw.get("rep_index"))
            cid = str(raw.get("criterion_id"))
        except (TypeError, ValueError):
            continue
        if rep_idx in rep_indices:
            by_key[(rep_idx, cid)] = raw

    allowed_verdicts = set(VERDICT_LABELS.keys())
    findings: list[dict[str, Any]] = []
    for rep in reps:
        for criterion in agent_criteria:
            cid = criterion["id"]
            raw = by_key.get((rep["rep_index"], cid))
            if raw is None or raw.get("verdict") not in allowed_verdicts:
                verdict = "cannot_assess"
                explanation = (
                    "The automated visual assessor did not return a usable judgment for this criterion, "
                    "so it is marked cannot assess."
                )
                cue = pick_cue(criterion)
                uncertainty = (
                    feedback_error
                    if feedback_status != "completed" and feedback_error
                    else "No agent finding was returned for this rep and criterion."
                )
                frame = rep.get("bottom_frame")
                time_s = rep.get("bottom_time_s")
            else:
                verdict = raw["verdict"]
                explanation = str(raw.get("explanation") or "").strip() or (
                    "The visual assessor returned no explanation."
                )
                cue = str(raw.get("cue") or "").strip() or pick_cue(criterion)
                uncertainty = str(raw.get("uncertainty") or "").strip() or None
                frame = raw.get("frame_index")
                time_s = raw.get("time_s")
                # Keep evidence timestamps on the rep's own timeline.
                rep_start = rep.get("start_frame")
                rep_end = rep.get("end_frame")
                if not isinstance(frame, (int, float)) or (
                    rep_start is not None and rep_end is not None and not (rep_start <= frame <= rep_end)
                ):
                    frame = rep.get("bottom_frame")
                    time_s = rep.get("bottom_time_s")
                elif time_s is None:
                    time_s = rep.get("bottom_time_s")

            notes = criterion.get("uncertainty_notes") or []
            if verdict != "cannot_assess" and not uncertainty and notes:
                uncertainty = str(notes[0])

            finding = {
                "id": f"{cid}-rep{rep['rep_index']}",
                "criterion_id": cid,
                "criterion_title": criterion["title"],
                "short_title": criterion.get("short_title", criterion["title"]),
                "category": criterion.get("category"),
                "rep_index": rep["rep_index"],
                "verdict": verdict,
                "verdict_label": VERDICT_LABELS[verdict],
                "frame_index": frame if frame is not None else rep.get("bottom_frame"),
                "time_s": time_s if time_s is not None else rep.get("bottom_time_s"),
                "measurement": None,
                "supporting_metrics": support_metrics(criterion, rep),
                "measurement_summary": None,
                "explanation": explanation,
                "cue": cue,
                "uncertainty": uncertainty,
                "provenance": "document_qualitative" if verdict != "cannot_assess" else "cannot_assess",
                "assumption_ids": [],
                "assumptions": [],
                "source": criterion_source(criterion),
                "evaluation": "agent",
                "agent_text": verdict != "cannot_assess",
            }
            findings.append(finding)

    return findings


def _counts(findings: list[dict[str, Any]]) -> dict[str, int]:
    counts = {"meets_standard": 0, "does_not_meet_standard": 0, "cannot_assess": 0}
    for f in findings:
        if f["verdict"] in counts:
            counts[f["verdict"]] += 1
    return counts


def default_summary(
    skill: dict[str, Any],
    reps: list[dict[str, Any]],
    findings: list[dict[str, Any]],
) -> str:
    counts = _counts(findings)
    n = len(reps)
    if n == 0:
        return "No squat repetitions were detected."
    failed = [f for f in findings if f["verdict"] == "does_not_meet_standard"]
    cued = [f for f in findings if f["verdict"] == "meets_standard"]
    parts = [f"Detected {n} repetition{'s' if n != 1 else ''}."]
    parts.append(
        f"{counts['meets_standard']} checks met the standard, "
        f"{counts['does_not_meet_standard']} did not, and "
        f"{counts['cannot_assess']} could not be assessed."
    )
    if failed:
        labels = sorted({f["short_title"] for f in failed})
        parts.append("Needs work: " + ", ".join(labels) + ".")
    elif cued:
        parts.append("No clear standard violations were found in the assessable criteria.")
    return " ".join(parts)


def default_takeaway(findings: list[dict[str, Any]]) -> str:
    failed = [f for f in findings if f["verdict"] == "does_not_meet_standard"]
    if failed:
        f = sorted(failed, key=lambda x: x["rep_index"])[0]
        cue = f.get("cue") or "Review the flagged rep against the standard."
        return str(cue)
    cannot = [f for f in findings if f["verdict"] == "cannot_assess"]
    if cannot:
        return "Some criteria could not be assessed from this video; check the limitations and recording tips."
    return "Keep the same setup and technique; all assessable checks met the standard."


def tally(findings: list[dict[str, Any]]) -> dict[str, int]:
    return _counts(findings)


def unassessable_criteria(skill: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for criterion in skill["criteria"]:
        if criterion.get("evaluation") != "not_assessable":
            continue
        out.append({
            "criterion_id": criterion["id"],
            "title": criterion["title"],
            "short_title": criterion.get("short_title", criterion["title"]),
            "category": criterion.get("category"),
            "reason": (criterion.get("observability") or {}).get("reason"),
            "standard": criterion.get("standard"),
            "cue": pick_cue(criterion),
            "source": criterion_source(criterion),
            "uncertainty_notes": criterion.get("uncertainty_notes") or [],
        })
    return out
