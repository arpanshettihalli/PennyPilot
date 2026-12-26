from __future__ import annotations

import json
import logging
from typing import Any

from src.conversational_agent.ollama_client import (
    OllamaClient,
    OllamaError,
    OllamaModelNotFoundError,
    OllamaUnavailableError,
)
from src.conversational_agent.prompts import build_system_message
from src.conversational_agent.tools import TOOL_DEFINITIONS, ToolExecutor
from src.database.models import Repository

logger = logging.getLogger(__name__)


class ConversationalOrchestrator:
    """Multi-turn Ollama + tool-calling orchestrator backed by SQLite persistence."""

    def __init__(
        self,
        ollama_client: OllamaClient,
        tool_executor: ToolExecutor,
        repo: Repository,
        max_tool_rounds: int = 6,
    ):
        self.ollama = ollama_client
        self.tools = tool_executor
        self.repo = repo
        self.max_tool_rounds = max(1, int(max_tool_rounds))

    def _build_ollama_messages(
        self,
        conversation: dict[str, Any],
        campaign: dict[str, Any] | None,
    ) -> list[dict[str, Any]]:
        messages: list[dict[str, Any]] = [build_system_message(campaign)]
        for msg in conversation.get("messages", [])[-30:]:
            role = msg["role"]
            if role == "tool":
                messages.append(
                    {
                        "role": "tool",
                        "content": json.dumps(msg.get("tool_result") or {"content": msg["content"]}, ensure_ascii=False),
                    }
                )
            elif role == "assistant" and msg.get("tool_calls"):
                messages.append(
                    {
                        "role": "assistant",
                        "content": msg.get("content") or "",
                        "tool_calls": msg["tool_calls"],
                    }
                )
            else:
                messages.append({"role": role, "content": msg.get("content") or ""})
        return messages

    def run_turn(
        self,
        user_message: str,
        conversation_id: str | None = None,
        campaign_id: str | None = None,
    ) -> dict[str, Any]:
        clean_msg = user_message.strip()
        if not clean_msg:
            raise ValueError("Message cannot be empty.")

        conversation = self.repo.get_conversation(conversation_id) if conversation_id else None
        if conversation is None:
            title = clean_msg[:60] + ("..." if len(clean_msg) > 60 else "")
            conversation = self.repo.create_conversation(
                campaign_id=campaign_id,
                title=title,
                conversation_id=conversation_id,
            )
        active_conv_id = conversation["id"]
        active_campaign_id = campaign_id or conversation.get("campaign_id")
        if active_campaign_id and conversation.get("campaign_id") != active_campaign_id:
            self.repo.link_conversation_campaign(active_conv_id, active_campaign_id)

        # Persist user message immediately so history is preserved even if Ollama is temporarily offline.
        self.repo.add_message(active_conv_id, role="user", content=clean_msg)
        conversation = self.repo.get_conversation(active_conv_id)  # type: ignore[assignment]
        campaign = self.repo.get_campaign(active_campaign_id) if active_campaign_id else None

        llm_messages = self._build_ollama_messages(conversation, campaign)
        tool_activity: list[dict[str, Any]] = []
        final_text = ""

        try:
            for round_idx in range(self.max_tool_rounds):
                response = self.ollama.chat(messages=llm_messages, tools=TOOL_DEFINITIONS)
                assistant_msg = response.get("message") or {}
                content = str(assistant_msg.get("content") or "").strip()
                tool_calls = assistant_msg.get("tool_calls") or []

                if not tool_calls:
                    final_text = content or "I completed your request, but the model returned an empty reply."
                    self.repo.add_message(active_conv_id, role="assistant", content=final_text)
                    break

                # Record assistant tool-call message
                self.repo.add_message(
                    active_conv_id,
                    role="assistant",
                    content=content,
                    tool_calls=tool_calls,
                )
                llm_messages.append(
                    {
                        "role": "assistant",
                        "content": content,
                        "tool_calls": tool_calls,
                    }
                )

                for call in tool_calls:
                    fn = call.get("function") or {}
                    tool_name = str(fn.get("name") or "")
                    tool_args = fn.get("arguments") or {}
                    result, updated_campaign_id = self.tools.execute(
                        tool_name=tool_name,
                        raw_args=tool_args,
                        campaign_id=active_campaign_id,
                    )
                    if updated_campaign_id and updated_campaign_id != active_campaign_id:
                        active_campaign_id = updated_campaign_id
                        self.repo.link_conversation_campaign(active_conv_id, active_campaign_id)

                    self.repo.add_message(
                        active_conv_id,
                        role="tool",
                        content=f"Executed {tool_name}",
                        tool_name=tool_name,
                        tool_result=result,
                    )
                    llm_messages.append(
                        {
                            "role": "tool",
                            "content": json.dumps(result, ensure_ascii=False),
                        }
                    )
                    tool_activity.append(
                        {
                            "round": round_idx + 1,
                            "tool_name": tool_name,
                            "arguments": tool_args,
                            "ok": bool(result.get("ok", True)),
                            "result_preview": _compact_preview(result),
                            "result": result,
                        }
                    )
            else:
                final_text = (
                    "I reached the maximum tool-execution rounds for this turn. "
                    "Review the tool activity below and send a follow-up if you need further refinement."
                )
                self.repo.add_message(active_conv_id, role="assistant", content=final_text)

        except (OllamaUnavailableError, OllamaModelNotFoundError, OllamaError) as exc:
            logger.warning("Conversational agent unavailable: %s", exc)
            raise

        updated_campaign = self.repo.get_campaign(active_campaign_id) if active_campaign_id else None
        return {
            "conversation_id": active_conv_id,
            "campaign_id": active_campaign_id,
            "assistant_message": final_text,
            "tool_activity": tool_activity,
            "updated_campaign": updated_campaign,
            "ollama_available": True,
            "model": self.ollama.model,
        }


def _compact_preview(result: dict[str, Any]) -> str:
    if not result.get("ok", True):
        return f"Error: {result.get('error', 'Tool call failed')}"
    if "plan" in result and isinstance(result["plan"], list):
        return (
            f"status={result.get('status')}, creators={result.get('creator_count')}, "
            f"spend=₹{result.get('total_spend', 0):,}, valid={result.get('valid')}"
        )
    if "topics" in result and isinstance(result["topics"], list):
        return f"{len(result['topics'])} historical topics loaded (data cutoff March 2019)"
    if "predicted_relative_performance" in result:
        return (
            f"scenario={result.get('scenario')}, "
            f"rel_perf={result.get('predicted_relative_performance')}, "
            f"est_likes={result.get('estimated_likes')}"
        )
    if "combined_assessment" in result:
        return str(result["combined_assessment"])[:180]
    if result.get("approved"):
        return f"Approved and saved ({result.get('saved_to')})"
    return "Completed"
