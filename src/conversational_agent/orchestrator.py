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
from src.conversational_agent.replies import plan_reply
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
        # Persist full history but avoid replaying large or outdated tool results.
        history = [m for m in conversation.get("messages", [])
                   if m["role"] in {"user", "assistant"} and not m.get("tool_calls")]
        for msg in history[-7:-1]:
            messages.append({"role": msg["role"], "content": msg["content"][:450]})
        if history:
            messages.append({"role": "user", "content": history[-1]["content"]})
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
        if campaign_id and not self.repo.get_campaign(campaign_id):
            raise ValueError("Choose an existing campaign or start a new one.")
        if conversation_id and not conversation:
            raise ValueError("Conversation not found.")
        if conversation is None:
            title = clean_msg[:60] + ("..." if len(clean_msg) > 60 else "")
            conversation = self.repo.create_conversation(
                campaign_id=campaign_id,
                title=title,
                conversation_id=conversation_id,
            )
        active_conv_id = conversation["id"]
        if conversation.get("campaign_id") and campaign_id and campaign_id != conversation["campaign_id"]:
            raise ValueError("Open the linked campaign or start a new conversation.")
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
                    current = self.repo.get_campaign(active_campaign_id) if active_campaign_id else None
                    if current and current["plan"] and not tool_activity and any(ch.isdigit() for ch in content):
                        final_text = plan_reply(current["plan"], clean_msg, current["status"] == "approved")
                    else:
                        final_text = content or "Please clarify the campaign or change you want."
                    self.repo.add_message(active_conv_id, role="assistant", content=final_text)
                    break

                # Record assistant tool-call message
                self.repo.add_message(
                    active_conv_id,
                    role="assistant",
                    content="",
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
                        user_message=clean_msg,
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
                            "content": _tool_context(result),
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
                # A completed edit needs no additional generation or model arithmetic.
                last = tool_activity[-1]
                result = last["result"]
                if last["ok"] and last["tool_name"] in {"generate_campaign_plan", "modify_campaign_plan"}:
                    final_text = plan_reply(result, clean_msg)
                elif last["ok"] and last["tool_name"] == "get_campaign_summary" and result["campaign"]["plan"]:
                    final_text = plan_reply(result["campaign"]["plan"], clean_msg,
                                            result["campaign"]["status"] == "approved")
                elif last["ok"] and "saved_creator" in result:
                    row = result["saved_creator"]
                    details = [f"@{row['creator']} · {row['followers']:,} historical followers"]
                    if row["predicted_likes"] is not None:
                        details.append(f"Estimated likes per post — {row['predicted_likes']:,.0f}")
                    if row.get("relevance_score") is not None:
                        details.append(f"Caption similarity ({result['source']}) — {row['relevance_score']:.3f}")
                    if row.get("anomaly_rate") is not None:
                        details.append(f"Unusual engagement in {row['anomaly_rate']:.1%} of reviewed posts. "
                                       "Review the posts before drawing conclusions.")
                    final_text = "\n".join(details)
                elif last["ok"] and last["tool_name"] == "validate_campaign_constraints":
                    final_text = "\n".join(
                        f"{'Pass' if check['passed'] else 'Check'} — {check['name']} "
                        f"({check['actual']}, required {check['rule']})" for check in result["checks"]
                    )
                    if result.get("errors"):
                        final_text += "\n" + "\n".join(result["errors"])
                elif not last["ok"]:
                    final_text = "I couldn't complete that step. " + (result.get("error") or result.get("detail") or "No data was available.")
                if final_text:
                    self.repo.add_message(active_conv_id, role="assistant", content=final_text)
                    break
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


def _tool_context(result: dict[str, Any]) -> str:
    # Keep full results in SQLite, but send only decision inputs to the model.
    data = {k: v for k, v in result.items() if k not in {
        "weekly_forecasts", "metadata", "rejected_candidates", "creators", "trends"
    }}
    if "creators" in result:
        data["candidate_preview"] = result["creators"][:4]
    if "trends" in result:
        data["historical_topics"] = result["trends"].get("topics", [])[:4]
    if isinstance(data.get("topics"), list):
        data["topics"] = data["topics"][:6]
    if isinstance(data.get("plan"), list):
        data["plan"] = [{k: row.get(k) for k in (
            "creator", "post_count", "total_cost", "predicted_likes", "anomaly_rate", "relevance_score"
        )} for row in data["plan"][:20]]
    return json.dumps(data, ensure_ascii=False)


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
