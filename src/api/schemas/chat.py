from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    conversation_id: str | None = None
    campaign_id: str | None = None


class ChatResponse(BaseModel):
    conversation_id: str
    campaign_id: str | None = None
    assistant_message: str
    tool_activity: list[dict[str, Any]] = Field(default_factory=list)
    updated_campaign: dict[str, Any] | None = None
    ollama_available: bool = True
    model: str
