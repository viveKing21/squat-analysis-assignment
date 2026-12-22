from __future__ import annotations

import os

# Keep MediaPipe / TensorFlow / Abseil quiet before importing them.
os.environ.setdefault("GLOG_minloglevel", "2")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
os.environ.setdefault("ABSL_MIN_LOG_LEVEL", "2")

import logging
import re
import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.concurrency import run_in_threadpool

from .config import settings
from .jobs import store
from .skill.loader import SkillError, load_skill, public_skill

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("squatlens")

app = FastAPI(title="SquatLens Engine", version="1.0.0")

origins = settings.web_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if "*" in origins else origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def api_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


@app.get("/")
def root() -> dict[str, Any]:
    return {
        "name": "SquatLens Engine",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "pose_model": settings.pose_model_name,
        "pose_model_exists": settings.pose_model_path.exists(),
        "llm": {
            "configured": settings.llm_configured,
            "model": settings.llm_model if settings.llm_configured else None,
            "provider": settings.llm_base_url,
        },
        "limits": {
            "max_upload_mb": settings.max_upload_mb,
            "max_duration_s": settings.max_duration_s,
            "min_duration_s": settings.min_duration_s,
            "formats": sorted(settings.allowed_extensions),
        },
        "skill_dir": str(settings.skill_dir),
    }


@app.get("/api/skill")
def get_skill() -> dict[str, Any]:
    try:
        return public_skill(load_skill())
    except SkillError as exc:
        raise api_error(500, "skill_error", str(exc))


@app.post("/api/analyses", status_code=202)
async def create_analysis(file: UploadFile = File(...)) -> dict[str, Any]:
    original_name = Path(file.filename or "upload.mp4").name
    ext = Path(original_name).suffix.lower()
    if ext not in settings.allowed_extensions:
        raise api_error(
            415,
            "unsupported_format",
            "Unsupported file type. Upload an MP4, MOV or WebM video.",
        )

    max_bytes = int(settings.max_upload_mb * 1024 * 1024)
    job = store.create(original_name, ext)
    input_path = Path(job["input_path"])
    total = 0
    try:
        with input_path.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise api_error(
                        413,
                        "too_large",
                        f"This file is larger than the {settings.max_upload_mb:.0f} MB limit. "
                        "Trim or compress the clip and upload again.",
                    )
                out.write(chunk)
        if total == 0:
            raise api_error(400, "empty_file", "The uploaded file is empty.")
    except HTTPException:
        store.discard(job["id"])
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("Failed to store upload: %s", exc)
        store.discard(job["id"])
        raise api_error(500, "upload_failed", "The video could not be saved for processing. Try again.")
    finally:
        await file.close()

    store.start(job["id"])
    logger.info("Queued job %s (%s, %.1f KB)", job["id"], original_name, total / 1024)
    return {"id": job["id"], "status": "queued"}


@app.get("/api/analyses/{job_id}")
def get_analysis(job_id: str) -> dict[str, Any]:
    job = store.get_public(job_id)
    if not job:
        raise api_error(404, "not_found", "Analysis job not found. It may have expired; upload the video again.")
    return job


@app.post("/api/analyses/{job_id}/feedback")
async def retry_feedback(job_id: str) -> dict[str, Any]:
    allowed, job = store.begin_feedback(job_id)
    if job is None:
        raise api_error(404, "not_found", "Analysis job not found. It may have expired; upload the video again.")
    if not allowed:
        if job.get("feedback_running"):
            raise api_error(409, "feedback_in_progress", "Feedback is already being generated.")
        raise api_error(409, "not_ready", "Feedback can only be generated after a completed assessment.")
    result = job.get("result") or {}
    if (result.get("quality") or {}).get("blocking_issues") or not result.get("reps"):
        store.finish_feedback(job_id, result=result)
        return store.get_public(job_id) or {}
    try:
        updated = await run_in_threadpool(store.retry_feedback, job)
        store.finish_feedback(job_id, result=updated)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Feedback retry failed for %s: %s", job_id, exc)
        store.finish_feedback(job_id, error={"code": "feedback_failed", "message": "Feedback generation failed. Try again."})
        return store.get_public(job_id) or {}
    return store.get_public(job_id) or {}


@app.get("/api/analyses/{job_id}/frames/{name}")
def get_frame(job_id: str, name: str) -> FileResponse:
    if not re.fullmatch(r"[a-z0-9_]+\.jpg", name):
        raise api_error(400, "bad_frame", "Invalid frame name.")
    job = store.get(job_id)
    if not job or not job.get("result"):
        raise api_error(404, "not_found", "Keyframe not found.")
    keyframes = job["result"].get("keyframes") or []
    if not any(kf.get("filename") == name for kf in keyframes):
        raise api_error(404, "not_found", "Keyframe not found.")
    path = Path(job["job_dir"]) / "frames" / name
    if not path.exists():
        raise api_error(404, "not_found", "Keyframe file is missing.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@app.exception_handler(HTTPException)
async def http_exception_handler(request, exc: HTTPException) -> JSONResponse:  # type: ignore[no-untyped-def]
    if isinstance(exc.detail, dict) and "code" in exc.detail:
        content = {"error": exc.detail}
    else:
        content = {"error": {"code": "http_error", "message": str(exc.detail)}}
    return JSONResponse(status_code=exc.status_code, content=content, headers=getattr(exc, "headers", None))
