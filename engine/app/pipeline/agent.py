from __future__ import annotations

import base64
import json
import re
import time
from typing import Any, Literal

from openai import APIConnectionError, APITimeoutError, OpenAI
from pydantic import BaseModel, Field, ValidationError

from ..config import settings

RETRYABLE_STATUS = {408, 409, 425, 429, 500, 502, 503, 504}
RETRY_BACKOFF_SECONDS = [1.5, 3.0, 6.0, 10.0]


def _friendly_error(exc: Exception) -> str:
    status = getattr(exc, "status_code", None)
    if status in {401, 403}:
        return (
            f"The feedback model rejected the API key (HTTP {status}). "
            "Check OPENROUTER_API_KEY / LLM_API_KEY on the engine."
        )
    if status == 402:
        return (
            "The LLM provider reports insufficient credits (HTTP 402). "
            "Set LLM_MODEL=nvidia/nemotron-3.5-super-vl:free (or another free model) and try again."
        )
    if status == 429:
        return (
            "The feedback model is rate-limited right now (HTTP 429). Free OpenRouter models share "
            "a busy pool — retry in a moment or switch LLM_MODEL."
        )
    if status in {500, 502, 503, 504}:
        return (
            f"The feedback model provider is temporarily unavailable (HTTP {status}). "
            "Retry in a moment or switch LLM_MODEL."
        )
    if isinstance(exc, APITimeoutError):
        return "The feedback model timed out. Retry, or use a faster model via LLM_MODEL."
    if isinstance(exc, APIConnectionError):
        return "Could not connect to the feedback model provider. Check the network and LLM_BASE_URL."
    message = str(exc)
    if len(message) > 240:
        message = message[:240] + "..."
    return f"Feedback model call failed ({type(exc).__name__}): {message}"


class AgentUnavailable(RuntimeError):
    """LLM feedback is not configured."""


class AgentError(RuntimeError):
    """The LLM call failed or returned unusable output."""


class AgentFindingRaw(BaseModel):
    rep_index: int
    criterion_id: str
    verdict: Literal["meets_standard", "does_not_meet_standard", "cannot_assess"]
    frame_index: int | None = None
    time_s: float | None = None
    explanation: str
    cue: str | None = None
    uncertainty: str | None = None


class DeterministicTextRaw(BaseModel):
    finding_id: str
    explanation: str | None = None
    cue: str | None = None


class AgentOutput(BaseModel):
    overall_summary: str = ""
    key_takeaway: str = ""
    agent_findings: list[AgentFindingRaw] = Field(default_factory=list)
    deterministic_text: list[DeterministicTextRaw] = Field(default_factory=list)


def _round_metrics(metrics: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in (metrics or {}).items():
        out[k] = round(float(v), 4) if isinstance(v, (int, float)) else v
    return out


def _agent_criteria_for_prompt(skill: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for c in skill["criteria"]:
        if c.get("evaluation") != "agent":
            continue
        out.append({
            "id": c["id"],
            "title": c["title"],
            "standard": c["standard"],
            "observability": c.get("observability"),
            "source": c.get("source"),
            "agent_guidance": c.get("agent_guidance"),
            "coaching_cues": c.get("coaching_cues"),
            "metrics": c.get("metrics"),
            "uncertainty_notes": c.get("uncertainty_notes"),
        })
    return out


def _deterministic_brief(skill: dict[str, Any], deterministic_findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    criteria_by_id = skill.get("criteria_by_id") or {}
    out = []
    for f in deterministic_findings:
        c = criteria_by_id.get(f["criterion_id"], {})
        out.append({
            "finding_id": f["id"],
            "rep_index": f["rep_index"],
            "criterion_id": f["criterion_id"],
            "criterion_title": f["criterion_title"],
            "verdict": f["verdict"],
            "measurement_summary": f.get("measurement_summary"),
            "measurement": f.get("measurement"),
            "default_explanation": f.get("explanation"),
            "default_cue": f.get("cue"),
            "coaching_cues": c.get("coaching_cues"),
            "uncertainty": f.get("uncertainty"),
        })
    return out


def build_system_prompt(skill: dict[str, Any]) -> str:
    global_rules = "\n".join(f"- {r}" for r in skill.get("global_rules", []))
    assumptions = "\n".join(
        f"- {a.get('id')}: {a.get('value')} {a.get('unit', '')} - {a.get('rationale', '')}".strip()
        for a in skill.get("assumptions", [])
    )
    verdicts = "\n".join(f"- {k}: {v}" for k, v in (skill.get("verdicts") or {}).items())
    return f"""You are the embedded feedback agent for SquatLens, a side-view barbell squat analysis app.

# Skill instructions (skills/squat/SKILL.md)
{skill.get('instructions_markdown', '').strip()}

# Global rules
{global_rules}

# Verdict definitions
{verdicts}

# Implementation assumptions (NOT document requirements)
{assumptions}

# Agent criteria (these are the ONLY criteria you judge)
{json.dumps(_agent_criteria_for_prompt(skill), indent=2, ensure_ascii=False)}

# Task
You will receive movement evidence JSON: video metadata, tracking quality, per-rep metrics, deterministic findings already computed by the measurement engine, and keyframe references. Keyframe images follow in the same user message, each preceded by its label.
1. For every detected repetition and every agent criterion, return exactly one finding with verdict meets_standard / does_not_meet_standard / cannot_assess, explanation (1-2 plain sentences), cue (actionable, grounded in this skill's coaching language), uncertainty (when relevant), and the most relevant evidence frame_index/time_s from that rep.
2. For every deterministic finding id listed, optionally return improved consumer-friendly explanation and cue in deterministic_text. NEVER change its verdict or measurement; if you mention the measurement, use the value given.
3. Return overall_summary (2-3 plain sentences for the whole set) and key_takeaway (one short sentence with the most useful next action).
4. If images are unclear, occluded, cropped, or the document is qualitative and the case is ambiguous, use cannot_assess. Never invent thresholds or generic squat advice.
5. Return ONLY a valid JSON object with this exact shape:
{{
  "overall_summary": "string",
  "key_takeaway": "string",
  "agent_findings": [
    {{"rep_index": 1, "criterion_id": "back_angle", "verdict": "meets_standard|does_not_meet_standard|cannot_assess",
      "frame_index": 0, "time_s": 0.0, "explanation": "string", "cue": "string", "uncertainty": "string or null"}}
  ],
  "deterministic_text": [{{"finding_id": "depth-rep1", "explanation": "string", "cue": "string"}}]
}}
Do not include markdown fences or any text outside the JSON object."""


def _evidence_payload(
    skill: dict[str, Any],
    reps: list[dict[str, Any]],
    deterministic_findings: list[dict[str, Any]],
    context: dict[str, Any],
) -> dict[str, Any]:
    rep_rows = []
    for rep in reps:
        rep_rows.append({
            "rep_index": rep["rep_index"],
            "frames": {
                "start": rep.get("start_frame"),
                "bottom": rep.get("bottom_frame"),
                "early_ascent": rep.get("early_ascent_frame"),
                "end": rep.get("end_frame"),
            },
            "times_s": {
                "start": rep.get("start_time_s"),
                "bottom": rep.get("bottom_time_s"),
                "early_ascent": rep.get("early_ascent_time_s"),
                "end": rep.get("end_time_s"),
            },
            "descent_s": rep.get("descent_s"),
            "ascent_s": rep.get("ascent_s"),
            "metrics": _round_metrics(rep.get("metrics") or {}),
            "quality": rep.get("quality"),
        })
    return {
        "video": context.get("video"),
        "quality": context.get("quality_summary"),
        "bar_tracking": context.get("bar_summary"),
        "midfoot": context.get("midfoot"),
        "reps": rep_rows,
        "deterministic_findings": _deterministic_brief(skill, deterministic_findings),
        "keyframes": [
            {
                "id": k.get("id"),
                "label": k.get("label"),
                "role": k.get("role"),
                "rep_index": k.get("rep_index"),
                "frame_index": k.get("frame_index"),
                "time_s": k.get("time_s"),
            }
            for k in context.get("keyframes", [])
        ],
    }


def _image_data_url(path: str) -> str:
    with open(path, "rb") as fh:
        data = base64.b64encode(fh.read()).decode("ascii")
    return f"data:image/jpeg;base64,{data}"


def _extract_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z]*\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("No JSON object found in model output")
    return json.loads(cleaned[start:end + 1])


def run_agent(
    skill: dict[str, Any],
    reps: list[dict[str, Any]],
    deterministic_findings: list[dict[str, Any]],
    context: dict[str, Any],
) -> dict[str, Any]:
    """Call the LLM feedback agent. Raises AgentUnavailable or AgentError."""
    if not settings.llm_configured:
        raise AgentUnavailable(
            "LLM feedback is not configured. Set OPENROUTER_API_KEY (or LLM_API_KEY / OPENAI_API_KEY) "
            "on the engine and retry feedback."
        )

    keyframes = context.get("keyframes") or []
    if not keyframes:
        raise AgentError("No keyframes were available to show to the feedback agent.")

    # Keep standing frame + most recent reps if there are more keyframes than the limit.
    max_images = max(1, settings.llm_max_images)
    selected_keyframes = keyframes[:max_images]

    system_prompt = build_system_prompt(skill)
    payload = _evidence_payload(skill, reps, deterministic_findings, context)
    user_parts: list[dict[str, Any]] = [
        {
            "type": "text",
            "text": (
                "Movement evidence JSON:\n"
                + json.dumps(payload, ensure_ascii=False)
                + "\n\nKeyframe images follow, each preceded by its label. "
                "Judge only the agent criteria for every rep and return the JSON object."
            ),
        }
    ]
    for kf in selected_keyframes:
        path = kf.get("path")
        if not path:
            continue
        try:
            url = _image_data_url(path)
        except OSError:
            continue
        user_parts.append({
            "type": "text",
            "text": (
                f"KEYFRAME {kf.get('id')} | label: {kf.get('label')} | role: {kf.get('role')} | "
                f"rep: {kf.get('rep_index')} | frame_index: {kf.get('frame_index')} | time_s: {kf.get('time_s')}"
            ),
        })
        user_parts.append({"type": "image_url", "image_url": {"url": url}})

    client = OpenAI(
        api_key=settings.llm_api_key or "local",
        base_url=settings.llm_base_url,
        timeout=settings.llm_timeout_s,
        max_retries=0,
    )
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_parts},
    ]

    started = time.time()
    models = [settings.llm_model] + [m for m in settings.llm_fallback_models if m != settings.llm_model]
    model_idx = 0
    provider_retries = 0
    parse_retries = 0
    last_content = ""
    extra_headers = {"HTTP-Referer": "http://localhost:3000", "X-Title": "SquatLens"}

    while True:
        model = models[model_idx % len(models)]
        try:
            response = client.chat.completions.create(
                model=model,
                messages=messages,  # type: ignore[arg-type]
                temperature=0.1,
                max_tokens=settings.llm_max_tokens,
                response_format={"type": "json_object"},
                extra_headers=extra_headers,
            )
            last_content = response.choices[0].message.content or ""
            data = _extract_json(last_content)
            parsed = AgentOutput.model_validate(data)
            usage = getattr(response, "usage", None)
            usage_dict = None
            if usage is not None:
                usage_dict = {
                    "prompt_tokens": getattr(usage, "prompt_tokens", None),
                    "completion_tokens": getattr(usage, "completion_tokens", None),
                    "total_tokens": getattr(usage, "total_tokens", None),
                }
            return {
                "status": "completed",
                "model": getattr(response, "model", None) or model,
                "requested_model": settings.llm_model,
                "provider": settings.llm_base_url,
                "usage": usage_dict,
                "latency_ms": int((time.time() - started) * 1000),
                "overall_summary": parsed.overall_summary,
                "key_takeaway": parsed.key_takeaway,
                "agent_findings": [f.model_dump() for f in parsed.agent_findings],
                "deterministic_text": [d.model_dump() for d in parsed.deterministic_text],
            }
        except (ValidationError, ValueError, json.JSONDecodeError) as exc:
            # The model replied but the content was not the expected JSON: give it one
            # corrective turn, then give up rather than looping.
            if parse_retries < 1:
                parse_retries += 1
                messages.append({"role": "assistant", "content": last_content})
                messages.append({
                    "role": "user",
                    "content": (
                        f"Your response could not be parsed: {exc}. Return ONLY the valid JSON object "
                        "with the required schema (overall_summary, key_takeaway, agent_findings, "
                        "deterministic_text), no markdown, no extra text."
                    ),
                })
                continue
            raise AgentError(f"Invalid agent response after retry: {exc}") from exc
        except Exception as exc:  # network / auth / quota / provider errors
            status = getattr(exc, "status_code", None)
            retryable = (
                status in RETRYABLE_STATUS
                or isinstance(exc, (APIConnectionError, APITimeoutError))
            )
            if retryable and provider_retries < settings.llm_max_retries:
                delay = RETRY_BACKOFF_SECONDS[min(provider_retries, len(RETRY_BACKOFF_SECONDS) - 1)]
                provider_retries += 1
                if len(models) > 1:
                    model_idx += 1
                time.sleep(delay)
                continue
            raise AgentError(_friendly_error(exc)) from exc
