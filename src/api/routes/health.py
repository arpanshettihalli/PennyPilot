from __future__ import annotations

from fastapi import APIRouter, Depends

from src.api.dependencies import (
    get_app_settings,
    get_database,
    get_model_registry,
    get_ollama_client,
)
from src.conversational_agent.ollama_client import OllamaClient
from src.core.config import Settings
from src.core.model_loader import ModelRegistry
from src.database.session import Database

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
def health(
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_model_registry),
    db: Database = Depends(get_database),
    ollama: OllamaClient = Depends(get_ollama_client),
):
    agents = registry.agent_health()
    db_health = db.health_check()
    ollama_health = ollama.check_health(timeout=2.5)

    all_ready = all(info.get("status") == "available" for info in agents.values())
    all_services_ok = all_ready and db_health.get("available") and ollama_health.get("available")
    overall_status = "available" if all_services_ok else ("degraded" if db_health.get("available") else "unavailable")

    return {
        "status": overall_status,
        "version": settings.app_version,
        "environment": settings.app_env,
        "agents": agents,
        "services": {
            "database": db_health,
            "conversational_agent": ollama_health,
        },
        "note": (
            "Each model/service reports 'available', 'degraded', or 'unavailable'. "
            "Missing Google Drive artifacts are never replaced with fake model outputs. "
            "The Ollama endpoint stays strictly private on the backend."
        ),
    }
