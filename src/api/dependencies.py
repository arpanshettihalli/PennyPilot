from __future__ import annotations

from functools import lru_cache

from src.conversational_agent.ollama_client import OllamaClient
from src.conversational_agent.orchestrator import ConversationalOrchestrator
from src.conversational_agent.tools import ToolExecutor
from src.core.config import Settings, get_settings
from src.core.model_loader import ModelRegistry
from src.database.models import Repository
from src.database.session import Database


@lru_cache(maxsize=1)
def get_database() -> Database:
    return Database(get_settings().database_path)


@lru_cache(maxsize=1)
def get_repository() -> Repository:
    return Repository(get_database())


@lru_cache(maxsize=1)
def get_model_registry() -> ModelRegistry:
    return ModelRegistry(get_settings())


@lru_cache(maxsize=1)
def get_ollama_client() -> OllamaClient:
    s = get_settings()
    return OllamaClient(
        base_url=s.ollama_base_url,
        model=s.ollama_model,
        timeout_seconds=s.ollama_timeout_seconds,
    )


@lru_cache(maxsize=1)
def get_orchestrator() -> ConversationalOrchestrator:
    s = get_settings()
    executor = ToolExecutor(
        registry=get_model_registry(),
        repo=get_repository(),
        approvals_dir=s.approvals_dir,
    )
    return ConversationalOrchestrator(
        ollama_client=get_ollama_client(),
        tool_executor=executor,
        repo=get_repository(),
        max_tool_rounds=s.ollama_max_tool_rounds,
    )


def get_app_settings() -> Settings:
    return get_settings()
