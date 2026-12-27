from __future__ import annotations

import json
import re
from decimal import Decimal

from pathlib import Path
from typing import Any

from src.agents.analysis import run_analysis
from src.core.model_loader import ModelRegistry
from src.database.models import Repository

ALLOWED_TOOLS: frozenset[str] = frozenset(
    {
        "get_trend_forecast",
        "predict_influencer_performance",
        "audit_creator",
        "analyze_campaign",
        "generate_campaign_plan",
        "modify_campaign_plan",
        "validate_campaign_constraints",
        "get_campaign_summary",
    }
)

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "get_trend_forecast",
            "description": (
                "Retrieve saved historical Trend Scout topic forecasts (dataset cutoff ~March 25, 2019; "
                "forecast covers April 2019, NOT live 2026 trends)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Optional topic or keyword filter (e.g. fitness, food)."},
                    "limit": {"type": "integer", "description": "Maximum topics to return (1-50).", "default": 10},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "predict_influencer_performance",
            "description": (
                "Provide only creator_name for saved results. With user-supplied history run live PyTorch GRU inference on a creator's last 10 chronological posts using the 8 saved model features."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "creator_name": {"type": "string"},
                    "history": {
                        "type": "array",
                        "description": "List of at least 10 chronological post feature dicts.",
                        "items": {"type": "object"},
                    },
                    "usual_median_likes": {
                        "type": "number",
                        "description": "Creator's historical median likes baseline (optional for cold-start).",
                    },
                },
                "required": ["creator_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "audit_creator",
            "description": (
                "Audit a creator using Campaign Auditor: Isolation Forest outlier screening (not fraud confirmation) "
                "and local Sentence Transformer semantic similarity against the campaign brief."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "creator_name": {"type": "string", "description": "Optional candidate pool creator username."},
                    "campaign_brief": {"type": "string"},
                    "post": {"type": "object", "description": "Optional post metrics dict (likes, comments, medians)."},
                    "captions": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["campaign_brief"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "analyze_campaign",
            "description": (
                "Analyze a campaign brief across Trend Scout and the candidate pool (ranking by available signals)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "brief": {"type": "string"},
                    "budget": {"type": "integer", "description": "User-provided budget in INR. Omit to retain the active budget."},
                    "audience": {"type": "string"},
                    "objective": {"type": "string"},
                    "topic_filter": {"type": "string"},
                },
                "required": ["brief"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "generate_campaign_plan",
            "description": (
                "Run the OR-Tools CP-SAT budget optimizer to select creators and post counts enforcing all constraints "
                "(min 4 creators, max 3 posts/creator, max 35% budget/creator, max 2 creators >=1M followers)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "budget": {"type": "integer", "description": "Total campaign budget in INR."},
                    "topic_filter": {"type": "string", "description": "Only filter when explicitly requested and verified creator categories exist. Otherwise omit."},
                    "exclude_creators": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Creators to exclude from optimization.",
                    },
                },
                "required": ["budget"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "modify_campaign_plan",
            "description": (
                "Modify the active campaign plan and recalculate costs/constraints. "
                "Supported actions: remove_highest_anomaly, remove_creator, add_creator, set_post_count, reallocate_remaining."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": [
                            "remove_highest_anomaly",
                            "remove_creator",
                            "add_creator",
                            "set_post_count",
                            "reallocate_remaining",
                        ],
                    },
                    "creator_name": {"type": "string"},
                    "post_count": {"type": "integer"},
                    "budget": {"type": "integer"},
                },
                "required": ["action"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "validate_campaign_constraints",
            "description": "Validate the current campaign plan against all PennyPilot hard constraints.",
            "parameters": {
                "type": "object",
                "properties": {
                    "budget": {"type": "integer"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_campaign_summary",
            "description": "Return the full current campaign brief, plan summary, budget utilization, and approval status.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
]


def _mentioned_amounts(message: str) -> set[Decimal]:
    factors = {"k": 1000, "lakh": 100000, "lakhs": 100000, "lac": 100000,
               "l": 100000, "crore": 10000000, "million": 1000000, "m": 1000000}
    amounts = set()
    for digits, suffix in re.findall(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lac|crore|million|[klm])?\b",
                                     message.lower()):
        amounts.add(Decimal(digits.replace(",", "")) * factors.get(suffix, 1))
    return amounts


class ToolExecutor:
    """Executes ONLY allowlisted PennyPilot backend tools with strict argument validation."""

    def __init__(self, registry: ModelRegistry, repo: Repository, approvals_dir: Path):
        self.registry = registry
        self.repo = repo
        self.approvals_dir = Path(approvals_dir)
        self.approvals_dir.mkdir(parents=True, exist_ok=True)

    def execute(
        self,
        tool_name: str,
        raw_args: dict[str, Any] | str | None,
        campaign_id: str | None = None,
        user_message: str | None = None,
    ) -> tuple[dict[str, Any], str | None]:
        if tool_name not in ALLOWED_TOOLS:
            return (
                {"ok": False, "error": f"Tool '{tool_name}' is not in the controlled allowlist."},
                campaign_id,
            )

        if isinstance(raw_args, str):
            try:
                args = json.loads(raw_args) if raw_args.strip() else {}
            except json.JSONDecodeError:
                return {"ok": False, "error": "Tool arguments were not valid JSON."}, campaign_id
        elif isinstance(raw_args, dict):
            args = raw_args
        else:
            args = {}

        try:
            if not isinstance(args, dict):
                raise ValueError("Tool arguments must be an object.")
            if "budget" in args and (type(args["budget"]) is not int or not 0 < args["budget"] <= 100_000_000):
                raise ValueError("Provide a positive integer budget up to 100 million INR.")
            if user_message is not None and tool_name in {
                "analyze_campaign", "generate_campaign_plan", "modify_campaign_plan"
            }:
                campaign = self.repo.get_campaign(campaign_id) if campaign_id else None
                saved = campaign["budget"] if campaign else None
                amount = args.get("budget", saved)
                if amount is None or (amount != saved and amount not in _mentioned_amounts(user_message)):
                    raise ValueError("Please specify the budget in INR, for example ₹5 lakh.")
                if not campaign and tool_name == "generate_campaign_plan":
                    args = {**args, "brief": user_message}
            handler = getattr(self, f"_tool_{tool_name}")
            result, updated_campaign_id = handler(args, campaign_id)
            return result, updated_campaign_id
        except Exception as exc:
            return {"ok": False, "error": str(exc)}, campaign_id

    def _ensure_campaign(self, campaign_id: str | None, default_brief: str = "", budget: int = 1_000_000) -> dict[str, Any]:
        if campaign_id:
            existing = self.repo.get_campaign(campaign_id)
            if existing:
                return existing
        return self.repo.create_campaign(
            {
                "brief": default_brief or "Draft campaign created via conversational assistant",
                "budget": int(budget or 1_000_000),
            }
        )

    def _tool_get_trend_forecast(self, args: dict[str, Any], campaign_id: str | None) -> tuple[dict[str, Any], str | None]:
        limit = max(1, min(int(args.get("limit", 10)), 50))
        query = args.get("query")
        data = self.registry.trend_scout.get_forecast(limit=limit, query=str(query) if query else None)
        return {"ok": data.get("available", False), **data}, campaign_id

    def _saved_creator(self, name: str, campaign_id: str | None) -> dict[str, Any]:
        candidate = self.registry.planner.get_candidate(name)
        if not candidate:
            raise ValueError("Creator missing from the saved pool.")
        campaign = self.repo.get_campaign(campaign_id) if campaign_id else None
        analysis = (campaign or {}).get("analysis") or {}
        source = "Historical research brief"
        if analysis.get("brief_scored_count"):
            candidate = next(row for row in analysis["creators"] if row["creator"] == candidate["creator"])
            source = "Current brief" if candidate.get("brief_relevance") is not None else "No caption match"
        return {"ok": True, "saved_creator": {k: v for k, v in candidate.items() if k != "captions"},
                "source": source}

    def _tool_predict_influencer_performance(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        history = args.get("history") or []
        median = args.get("usual_median_likes")
        name = args.get("creator_name")
        if name and not history:
            return self._saved_creator(str(name), campaign_id), campaign_id
        if not self.registry.influencer_intel.available:
            return (
                {
                    "ok": False,
                    "available": False,
                    "error": self.registry.influencer_intel.error,
                    "missing_files": self.registry.influencer_intel.missing_files,
                },
                campaign_id,
            )
        result = self.registry.influencer_intel.predict_from_history(
            history=history,
            usual_median_likes=float(median) if median is not None else None,
            creator_name=str(name) if name else None,
        )
        return {"ok": True, **result}, campaign_id

    def _tool_audit_creator(self, args: dict[str, Any], campaign_id: str | None) -> tuple[dict[str, Any], str | None]:
        brief = str(args.get("campaign_brief") or "").strip()
        creator_name = args.get("creator_name")
        post = dict(args.get("post") or {})
        captions = list(args.get("captions") or [])

        # Pull saved candidate data when creator_name matches candidate pool
        if creator_name:
            cand = self.registry.planner.get_candidate(str(creator_name))
            if cand:
                if not captions and cand.get("captions"):
                    raw_cap = cand["captions"]
                    captions = [s.strip() for s in str(raw_cap).split(" || ") if s.strip()]
                if not post and not captions:
                    return self._saved_creator(str(creator_name), campaign_id), campaign_id
        if not post and not captions:
            raise ValueError("Provide an existing creator, real post metrics or captions to audit.")
        result = self.registry.auditor.audit_creator(
            campaign_brief=brief,
            post=post,
            captions=captions,
            creator_name=str(creator_name) if creator_name else None,
        )
        return {"ok": True, **result}, campaign_id

    def _tool_analyze_campaign(self, args: dict[str, Any], campaign_id: str | None) -> tuple[dict[str, Any], str | None]:
        brief = str(args.get("brief") or "").strip()
        current = self.repo.get_campaign(campaign_id) if campaign_id else None
        budget = args.get("budget", current["budget"] if current else None)
        if not budget:
            raise ValueError("Ask for a campaign budget before proceeding.")
        audience = str(args.get("audience") or "").strip()
        objective = str(args.get("objective") or "").strip()
        topic_filter = str(args.get("topic_filter") or "").strip() or None

        campaign = self._ensure_campaign(campaign_id, default_brief=brief, budget=budget)
        campaign_id = campaign["id"]
        updates: dict[str, Any] = {"budget": budget}
        if brief:
            updates["brief"] = brief
        if audience:
            updates["target_audience"] = audience
        if objective:
            updates["objective"] = objective
        if campaign["analysis"] and campaign["analysis"].get("brief_scored_count"):
            if brief and brief != campaign["brief"]:
                raise ValueError("Edit the brief in Campaign Brief and attach the creator captions again.")
            return {"ok": True, "campaign_id": campaign_id, **campaign["analysis"]}, campaign_id
        analysis = run_analysis(
            brief or campaign["brief"], budget, audience or campaign["target_audience"],
            objective or campaign["objective"], self.registry, topic_filter,
        )
        updates.update(analysis=analysis, status="analyzed", plan=None)
        self.repo.update_campaign(campaign_id, updates)
        self.repo.log_activity(campaign_id, "campaign_analyzed", "Campaign analyzed via conversational agent")
        return {"ok": True, "campaign_id": campaign_id, **analysis}, campaign_id

    def _tool_generate_campaign_plan(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        current = self.repo.get_campaign(campaign_id) if campaign_id else None
        budget = args.get("budget", current["budget"] if current else None)
        if not budget:
            raise ValueError("Ask for a campaign budget before proceeding.")
        topic_filter = str(args.get("topic_filter") or "").strip() or None
        exclude_creators = [str(x) for x in (args.get("exclude_creators") or [])]

        campaign = self._ensure_campaign(campaign_id, default_brief=args.get("brief", ""), budget=budget)
        if not campaign["analysis"]:
            analysis = run_analysis(campaign["brief"], budget, campaign["target_audience"],
                                    campaign["objective"], self.registry, topic_filter)
            campaign = self.repo.update_campaign(campaign["id"], {"analysis": analysis, "status": "analyzed"})
        campaign_id = campaign["id"]
        plan = self.registry.planner.plan_campaign(
            campaign,
            budget=budget,
            exclude_creators=exclude_creators,
        )
        self.repo.update_campaign(campaign_id, {"budget": budget, "plan": plan, "status": "planned"})
        self.repo.log_activity(
            campaign_id,
            "plan_generated",
            f"Generated plan ({plan['status']}) with {plan['creator_count']} creators, ₹{plan['total_spend']:,} spend",
            {"status": plan["status"], "budget": budget},
        )
        return {"ok": True, "campaign_id": campaign_id, **plan}, campaign_id

    def _tool_modify_campaign_plan(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        if not campaign_id:
            return {"ok": False, "error": "No active campaign found. Create or analyze a campaign first."}, None
        campaign = self.repo.get_campaign(campaign_id)
        if not campaign or not campaign.get("plan"):
            return {"ok": False, "error": "No active plan exists yet. Generate a campaign plan first."}, campaign_id

        budget = int(args.get("budget") or campaign["budget"])
        action = str(args.get("action") or "")
        creator_name = str(args["creator_name"]) if args.get("creator_name") else None
        post_count = args.get("post_count")

        plan = self.registry.planner.plan_campaign(
            campaign, budget=budget,
            action=action,
            creator_name=creator_name,
            post_count=post_count,
        )
        self.repo.update_campaign(campaign_id, {"budget": budget, "plan": plan, "status": "planned"})
        self.repo.log_activity(
            campaign_id,
            "plan_modified",
            f"Plan modified ({action}): {plan['creator_count']} creators, ₹{plan['total_spend']:,} spend",
            {"action": action, "creator_name": creator_name, "post_count": post_count},
        )
        return {"ok": True, "campaign_id": campaign_id, **plan}, campaign_id

    def _tool_validate_campaign_constraints(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        if not campaign_id:
            return {"ok": False, "error": "No active campaign to validate."}, None
        campaign = self.repo.get_campaign(campaign_id)
        if not campaign or not campaign.get("plan"):
            return {"ok": False, "error": "No campaign plan exists yet to validate."}, campaign_id
        budget = int(args.get("budget") or campaign["budget"])
        validation = self.registry.planner.validate_plan(campaign["plan"].get("plan") or [], budget)
        return {"ok": True, "campaign_id": campaign_id, **validation}, campaign_id

    def _tool_get_campaign_summary(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        if not campaign_id:
            return {"ok": False, "error": "No active campaign found."}, None
        campaign = self.repo.get_campaign(campaign_id)
        if not campaign:
            return {"ok": False, "error": f"Campaign '{campaign_id}' not found."}, None
        return {
            "ok": True,
            "campaign": {
                "id": campaign["id"],
                "brand_name": campaign["brand_name"],
                "brief": campaign["brief"],
                "objective": campaign["objective"],
                "target_audience": campaign["target_audience"],
                "budget": campaign["budget"],
                "status": campaign["status"],
                "approved_at": campaign["approved_at"],
                "plan": campaign["plan"],
            },
        }, campaign_id
