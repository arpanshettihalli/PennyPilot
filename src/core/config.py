from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
import os

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env", override=False)


def _resolve_path(env_name: str, default_relative: str, alias_env: str | None = None) -> Path:
    raw = os.getenv(env_name, "").strip()
    if not raw and alias_env:
        raw = os.getenv(alias_env, "").strip()
    path = Path(raw) if raw else ROOT / default_relative
    if not path.is_absolute():
        path = (ROOT / path).resolve()
    return path


def _bool_env(env_name: str, default: bool) -> bool:
    raw = os.getenv(env_name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    app_name: str = "PennyPilot API"
    app_version: str = "1.0.0"
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    log_level: str = field(default_factory=lambda: os.getenv("LOG_LEVEL", "INFO").upper())
    root_dir: Path = ROOT

    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            origin.strip()
            for origin in os.getenv(
                "PENNYPILOT_CORS_ORIGINS",
                "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080",
            ).split(",")
            if origin.strip()
        )
    )

    models_dir: Path = field(default_factory=lambda: _resolve_path("PENNYPILOT_MODELS_DIR", "models"))
    influencer_intel_dir: Path = field(
        default_factory=lambda: _resolve_path(
            "PENNYPILOT_INFLUENCER_INTEL_DIR",
            str(_resolve_path("PENNYPILOT_MODELS_DIR", "models") / "influencer_intel"),
        )
    )
    campaign_auditor_dir: Path = field(
        default_factory=lambda: _resolve_path(
            "PENNYPILOT_CAMPAIGN_AUDITOR_DIR",
            str(_resolve_path("PENNYPILOT_MODELS_DIR", "models") / "campaign_auditor"),
        )
    )
    trend_scout_dir: Path = field(
        default_factory=lambda: _resolve_path(
            "PENNYPILOT_TREND_SCOUT_DIR",
            str(_resolve_path("PENNYPILOT_MODELS_DIR", "models") / "trend_scout"),
        )
    )
    candidate_pool_path: Path = field(
        default_factory=lambda: _resolve_path(
            "PENNYPILOT_CANDIDATE_POOL",
            "docs/reference_results/candidate_pool.csv",
            alias_env="PENNYPILOT_CANDIDATE_POOL_PATH",
        )
    )
    rate_card_path: Path = field(
        default_factory=lambda: _resolve_path("PENNYPILOT_RATE_CARD_PATH", "config/rate_card.json")
    )
    database_path: Path = field(
        default_factory=lambda: _resolve_path("PENNYPILOT_DATABASE_PATH", "data/pennypilot.db")
    )
    approvals_dir: Path = field(
        default_factory=lambda: _resolve_path("PENNYPILOT_APPROVALS_DIR", "data/approved_campaigns")
    )

    preload_models: bool = field(default_factory=lambda: _bool_env("PENNYPILOT_PRELOAD_MODELS", True))

    ollama_base_url: str = field(
        default_factory=lambda: os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
    )
    ollama_model: str = field(default_factory=lambda: os.getenv("OLLAMA_MODEL", "qwen3.5:2b").strip())
    ollama_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("OLLAMA_TIMEOUT_SECONDS", "360"))
    )
    ollama_max_tool_rounds: int = field(
        default_factory=lambda: int(os.getenv("OLLAMA_MAX_TOOL_ROUNDS", "6"))
    )


_settings_cache: Settings | None = None


def get_settings() -> Settings:
    global _settings_cache
    if _settings_cache is None:
        _settings_cache = Settings()
    return _settings_cache
