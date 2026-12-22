from __future__ import annotations

import logging
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .config import settings
from .pipeline.pipeline import PipelineError, retry_feedback, run_analysis
from .skill.loader import SkillError

logger = logging.getLogger("squatlens.jobs")


class JobStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._jobs: dict[str, dict[str, Any]] = {}
        self._semaphore = threading.Semaphore(1)
        self._jobs_root = settings.data_dir / "jobs"
        self._jobs_root.mkdir(parents=True, exist_ok=True)

    # -- lifecycle ---------------------------------------------------------
    def cleanup_old(self) -> None:
        cutoff = time.time() - settings.job_retention_s
        with self._lock:
            for job_id, job in list(self._jobs.items()):
                if job["status"] in {"queued", "processing"}:
                    continue
                if float(job.get("updated_at") or 0) < cutoff:
                    self._remove_dir(job.get("job_dir"))
                    self._jobs.pop(job_id, None)
        # Orphan directories from a previous process
        try:
            for child in self._jobs_root.iterdir():
                if child.is_dir() and child.stat().st_mtime < cutoff:
                    shutil.rmtree(child, ignore_errors=True)
        except OSError:
            pass

    @staticmethod
    def _remove_dir(path: str | None) -> None:
        if path:
            shutil.rmtree(path, ignore_errors=True)

    def create(self, filename: str, ext: str) -> dict[str, Any]:
        self.cleanup_old()
        job_id = uuid.uuid4().hex[:12]
        job_dir = self._jobs_root / job_id
        (job_dir / "input").mkdir(parents=True, exist_ok=True)
        (job_dir / "frames").mkdir(parents=True, exist_ok=True)
        now = time.time()
        job: dict[str, Any] = {
            "id": job_id,
            "status": "queued",
            "stage": "queued",
            "progress": 0.0,
            "filename": filename,
            "created_at": now,
            "updated_at": now,
            "input_path": str(job_dir / "input" / f"video{ext}"),
            "job_dir": str(job_dir),
            "result": None,
            "error": None,
            "feedback_running": False,
        }
        with self._lock:
            self._jobs[job_id] = job
        return job

    def start(self, job_id: str) -> None:
        thread = threading.Thread(target=self._run, args=(job_id,), daemon=True, name=f"analysis-{job_id}")
        thread.start()

    def _run(self, job_id: str) -> None:
        with self._semaphore:
            with self._lock:
                job = self._jobs.get(job_id)
                if not job:
                    return
                job.update({"status": "processing", "stage": "validating", "progress": 0.01,
                            "updated_at": time.time()})
                input_path = Path(job["input_path"])
                filename = job["filename"]
                job_dir = Path(job["job_dir"])

            last_update = [0.0]

            def progress_cb(stage: str, progress: float) -> None:
                now = time.time()
                # Throttle writes to the job store while still moving forward.
                if now - last_update[0] < 0.08 and stage not in {"validating", "tracking_bar", "detecting_reps",
                                                                   "assessing", "generating_feedback", "done"}:
                    return
                last_update[0] = now
                with self._lock:
                    j = self._jobs.get(job_id)
                    if not j:
                        return
                    j["stage"] = stage
                    j["progress"] = round(max(float(j.get("progress") or 0.0), min(1.0, progress)), 4)
                    j["updated_at"] = now

            try:
                result = run_analysis(job_id, input_path, filename, job_dir, progress_cb)
                with self._lock:
                    j = self._jobs.get(job_id)
                    if j:
                        j.update({
                            "status": "completed",
                            "stage": "done",
                            "progress": 1.0,
                            "result": result,
                            "error": None,
                            "updated_at": time.time(),
                        })
            except PipelineError as exc:
                logger.info("Job %s failed validation/pipeline: %s (%s)", job_id, exc.message, exc.code)
                self._fail(job_id, exc.code, exc.message)
            except SkillError as exc:
                logger.error("Skill error: %s", exc)
                self._fail(
                    job_id,
                    "skill_error",
                    "The assessment skill could not be loaded. Check skills/squat/criteria.yaml and SKILL.md, then try again.",
                )
            except Exception as exc:  # noqa: BLE001 - report a clean error to the consumer
                logger.exception("Job %s crashed: %s", job_id, exc)
                self._fail(
                    job_id,
                    "internal_error",
                    "Something went wrong while analyzing this video. Try again, or upload a shorter MP4 clip.",
                )

    def _fail(self, job_id: str, code: str, message: str) -> None:
        with self._lock:
            j = self._jobs.get(job_id)
            if not j:
                return
            j.update({
                "status": "failed",
                "stage": "failed",
                "error": {"code": code, "message": message},
                "updated_at": time.time(),
            })

    # -- access ------------------------------------------------------------
    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return dict(job) if job else None

    def public(self, job: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": job["id"],
            "status": job["status"],
            "stage": job["stage"],
            "progress": job["progress"],
            "filename": job["filename"],
            "created_at": job["created_at"],
            "updated_at": job["updated_at"],
            "error": job.get("error"),
            "feedback_running": bool(job.get("feedback_running")),
            "result": job.get("result"),
        }

    def get_public(self, job_id: str) -> dict[str, Any] | None:
        job = self.get(job_id)
        return self.public(job) if job else None

    def discard(self, job_id: str) -> None:
        with self._lock:
            job = self._jobs.pop(job_id, None)
        if job:
            self._remove_dir(job.get("job_dir"))

    def begin_feedback(self, job_id: str) -> tuple[bool, dict[str, Any] | None]:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return False, None
            if job["status"] != "completed" or not job.get("result"):
                return False, dict(job)
            if job.get("feedback_running"):
                return False, dict(job)
            job["feedback_running"] = True
            job["updated_at"] = time.time()
            return True, dict(job)

    def finish_feedback(self, job_id: str, result: dict[str, Any] | None = None,
                        error: dict[str, str] | None = None) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            if result is not None:
                job["result"] = result
            if error is not None:
                job["error"] = error
            job["feedback_running"] = False
            job["updated_at"] = time.time()

    def retry_feedback(self, job: dict[str, Any]) -> dict[str, Any] | None:
        result = job.get("result")
        if not result:
            return None
        return retry_feedback(job["id"], Path(job["job_dir"]), result)


store = JobStore()
