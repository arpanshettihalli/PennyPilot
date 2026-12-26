from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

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
        "approve_campaign",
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
                "Run live PyTorch GRU inference on a creator's last 10 chronological posts using the 8 saved model features."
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
                "required": ["history"],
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
                    "budget": {"type": "integer", "description": "Budget in INR (default 1000000)."},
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
                    "topic_filter": {"type": "string", "description": "Optional niche/topic filter (e.g. fitness, food)."},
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
    {
        "type": "function",
        "function": {
            "name": "approve_campaign",
            "description": (
                "Persist human approval for the active campaign plan. ONLY pass explicit_confirmation=true "
                "when the user has explicitly asked to approve the finalized plan."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "explicit_confirmation": {"type": "boolean", "default": False},
                },
            },
        },
    },
]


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

    def _tool_predict_influencer_performance(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        history = args.get("history") or []
        median = args.get("usual_median_likes")
        name = args.get("creator_name")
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
                if not post and cand.get("historical_median_likes") is not None:
                    post["historical_median_likes"] = cand["historical_median_likes"]
        result = self.registry.auditor.audit_creator(
            campaign_brief=brief,
            post=post,
            captions=captions,
            creator_name=str(creator_name) if creator_name else None,
        )
        return {"ok": True, **result}, campaign_id

    def _tool_analyze_campaign(self, args: dict[str, Any], campaign_id: str | None) -> tuple[dict[str, Any], str | None]:
        brief = str(args.get("brief") or "").strip()
        budget = int(args.get("budget") or 1_000_000)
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
        self.repo.update_campaign(campaign_id, updates)

        trends = self.registry.trend_scout.get_forecast(limit=10, query=topic_filter or brief)
        candidates = self.registry.planner.list_candidates(limit=50, search=topic_filter)
        analysis = {
            "trends": trends,
            "creator_count_total": len(self.registry.planner.candidates),
            "creator_count_matched": len(candidates),
            "sample_limitation": self.registry.planner.sample_limitation_note(),
            "top_candidates": [
                {
                    "creator": c["creator"],
                    "followers": c["followers"],
                    "category": c["category"],
                    "predicted_likes": c["predicted_likes"],
                    "relevance_score": c["relevance_score"],
                    "anomaly_rate": c["anomaly_rate"],
                    "price_per_post": c["price_per_post"],
                }
                for c in candidates[:12]
            ],
            "auditor": {
                "anomaly_available": self.registry.auditor.anomaly_available,
                "relevance_available": self.registry.auditor.relevance_available,
            },
        }
        self.repo.update_campaign(campaign_id, {"analysis": analysis, "status": "analyzed"})
        self.repo.log_activity(campaign_id, "campaign_analyzed", "Campaign analyzed via conversational agent")
        return {"ok": True, "campaign_id": campaign_id, **analysis}, campaign_id

    def _tool_generate_campaign_plan(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        budget = int(args.get("budget") or 1_000_000)
        topic_filter = str(args.get("topic_filter") or "").strip() or None
        exclude_creators = [str(x) for x in (args.get("exclude_creators") or [])]

        campaign = self._ensure_campaign(campaign_id, budget=budget)
        campaign_id = campaign["id"]
        plan = self.registry.planner.optimize(
            budget=budget,
            exclude_creators=exclude_creators,
            topic_filter=topic_filter,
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
        post_count = int(args["post_count"]) if args.get("post_count") is not None else None

        current_items = campaign["plan"].get("plan") or []
        plan = self.registry.planner.modify_plan(
            budget=budget,
            current_plan_items=current_items,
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

    def _tool_approve_campaign(
        self, args: dict[str, Any], campaign_id: str | None
    ) -> tuple[dict[str, Any], str | None]:
        if not campaign_id:
            return {"ok": False, "error": "No active campaign found."}, None
        campaign = self.repo.get_campaign(campaign_id)
        if not campaign or not campaign.get("plan"):
            return {"ok": False, "error": "No campaign plan exists yet to approve."}, campaign_id
        plan = campaign["plan"]
        if not plan.get("valid"):
            return {
                "ok": False,
                "approved": False,
                "error": "Cannot approve a plan that violates campaign constraints.",
                "errors": plan.get("errors", []),
            }, campaign_id
        if not bool(args.get("explicit_confirmation", False)):
            return {
                "ok": True,
                "approved": False,
                "needs_explicit_confirmation": True,
                "message": (
                    "Plan is valid and ready for approval. Please ask the user to explicitly confirm "
                    "or click the Approve button in the Final Approval tab."
                ),
            }, campaign_id

        now = datetime.now(timezone.utc)
        stamp = now.strftime("%Y%m%dT%H%M%SZ")
        path = self.approvals_dir / f"approved_{campaign_id}_{stamp}.json"
        record = {
            "approved_at_utc": now.isoformat(),
            "campaign_id": campaign_id,
            "campaign_brief": campaign["brief"],
            "plan": plan,
            "approval": "Human-approved via explicit confirmation; no external campaign action executed.",
        }
        path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
        self.repo.update_campaign(
            campaign_id,
            {"status": "approved", "approval": record, "approved_at": now.isoformat()},
        )
        self.repo.log_activity(campaign_id, "campaign_approved", f"Campaign approved and saved to {path.name}")
        return {
            "ok": True,
            "approved": True,
            "saved_to": str(path.name),
            "approved_at": now.isoformat(),
            "message": "Campaign approved after explicit confirmation. No external actions were performed.",
        }, campaign_id
