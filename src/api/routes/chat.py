from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from src.api.dependencies import get_ollama_client, get_orchestrator, get_repository
from src.api.schemas.chat import ChatRequest, ChatResponse
from src.conversational_agent.ollama_client import (
    OllamaClient,
    OllamaError,
    OllamaModelNotFoundError,
    OllamaUnavailableError,
)
from src.conversational_agent.orchestrator import ConversationalOrchestrator
from src.database.models import Repository

router = APIRouter(prefix="/api", tags=["chat"])


@router.post("/chat", response_model=ChatResponse)
def post_chat(
    request: ChatRequest,
    orchestrator: ConversationalOrchestrator = Depends(get_orchestrator),
    ollama: OllamaClient = Depends(get_ollama_client),
):
    try:
        result = orchestrator.run_turn(
            user_message=request.message,
            conversation_id=request.conversation_id,
            campaign_id=request.campaign_id,
        )
        return ChatResponse(**result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (OllamaUnavailableError, OllamaModelNotFoundError) as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "error": "Conversational AI agent is currently unavailable.",
                "reason": str(exc),
                "ollama_available": False,
                "model": ollama.model,
                "note": (
                    "Your message was saved, and the rest of PennyPilot (dashboard, agents, planner, approval) "
                    "remains usable. Ensure the private Ollama service is running with the configured model pulled."
                ),
            },
        ) from exc
    except OllamaError as exc:
        raise HTTPException(
            status_code=502,
            detail={
                "error": "Conversational AI model returned an error.",
                "reason": str(exc),
                "ollama_available": False,
                "model": ollama.model,
            },
        ) from exc


@router.get("/conversations")
def list_conversations(
    campaign_id: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    repo: Repository = Depends(get_repository),
):
    return {"conversations": repo.list_conversations(campaign_id=campaign_id, limit=limit)}


@router.get("/chat/{conversation_id}")
def get_conversation(
    conversation_id: str,
    repo: Repository = Depends(get_repository),
):
    conv = repo.get_conversation(conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail=f"Conversation '{conversation_id}' not found.")
    return conv
