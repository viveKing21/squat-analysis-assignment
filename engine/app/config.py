from __future__ import annotations

import os
import tempfile
from pathlib import Path

from dotenv import load_dotenv

ENGINE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = ENGINE_DIR.parent

# Load local development secrets from the repo root or engine folder (never committed).
for _env_file in (REPO_ROOT / ".env", ENGINE_DIR / ".env"):
    if _env_file.exists():
        load_dotenv(_env_file, override=False)


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    def __init__(self) -> None:
        self.skill_dir = Path(os.getenv("SKILL_DIR", str(REPO_ROOT / "skills" / "squat")))
        self.pose_model_name = os.getenv("POSE_MODEL", "heavy").strip().lower()
        default_model = ENGINE_DIR / "models" / f"pose_landmarker_{self.pose_model_name}.task"
        self.pose_model_path = Path(os.getenv("POSE_MODEL_PATH", str(default_model)))
        self.data_dir = Path(os.getenv("DATA_DIR", str(Path(tempfile.gettempdir()) / "squatlens-jobs")))
        self.web_origins = [
            origin.strip()
            for origin in os.getenv(
                "WEB_ORIGIN", "http://localhost:3000,http://127.0.0.1:3000"
            ).split(",")
            if origin.strip()
        ]

        # Upload / video limits
        self.max_upload_mb = float(os.getenv("MAX_UPLOAD_MB", "100"))
        self.max_duration_s = float(os.getenv("MAX_DURATION_S", "60"))
        self.min_duration_s = float(os.getenv("MIN_DURATION_S", "1.5"))
        self.allowed_extensions = {".mp4", ".mov", ".m4v", ".webm"}

        # Pose detection thresholds (implementation choices, documented in build note)
        self.pose_min_confidence = float(os.getenv("POSE_MIN_CONFIDENCE", "0.3"))
        self.pose_num_poses = int(os.getenv("POSE_NUM_POSES", "2"))
        self.multi_person_merge_distance = float(os.getenv("MULTI_PERSON_MERGE_DISTANCE", "0.12"))
        self.min_core_visibility = float(os.getenv("MIN_CORE_VISIBILITY", "0.35"))

        # LLM feedback agent (OpenAI-compatible; defaults to OpenRouter)
        self.llm_api_key = (
            os.getenv("LLM_API_KEY")
            or os.getenv("OPENROUTER_API_KEY")
            or os.getenv("OPENAI_API_KEY")
            or ""
        )
        self.llm_base_url = os.getenv("LLM_BASE_URL", "https://openrouter.ai/api/v1").rstrip("/")
        # Default is the free Particle-1 vision-language model on OpenRouter (with the free router
        # as fallback). Swap to any other vision-capable model ID via LLM_MODEL.
        self.llm_model = os.getenv("LLM_MODEL", "particle-ai/particle-1:free")
        self.llm_fallback_models = [
            m.strip() for m in os.getenv("LLM_FALLBACK_MODELS", "").split(",") if m.strip()
        ]
        self.llm_timeout_s = float(os.getenv("LLM_TIMEOUT_S", "120"))
        self.llm_max_tokens = int(os.getenv("LLM_MAX_TOKENS", "6000"))
        self.llm_max_retries = int(os.getenv("LLM_MAX_RETRIES", "4"))
        self.llm_disabled = _env_bool("LLM_DISABLED", False)
        self.llm_max_images = int(os.getenv("LLM_MAX_IMAGES", "16"))

        # Job retention
        self.job_retention_s = float(os.getenv("JOB_RETENTION_S", "7200"))

    @property
    def llm_configured(self) -> bool:
        if self.llm_disabled:
            return False
        if self.llm_api_key:
            return True
        # Local OpenAI-compatible servers (e.g. Ollama) may not need a real key.
        return any(host in self.llm_base_url for host in ("localhost", "127.0.0.1", "0.0.0.0"))


settings = Settings()
