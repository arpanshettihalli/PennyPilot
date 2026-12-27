from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from src.api.dependencies import get_app_settings, get_model_registry, get_repository
from src.api.schemas.campaign import (
    ApproveCampaignRequest,
    CampaignCreateRequest,
    CaptionInput,
    CampaignUpdateRequest,
    LegacyApproveRequest,
    LegacyCampaignAnalyzeRequest,
    LegacyOptimizeRequest,
    PlanModifyRequest,
    PlanRequest,
)
from src.agents.analysis import run_analysis
from src.core.config import Settings
from src.core.model_loader import ModelRegistry
from src.database.models import Repository

router = APIRouter(prefix="/api", tags=["campaigns"])


@router.get("/creators")
def list_creators(
    limit: int = Query(default=250, ge=1, le=500),
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    min_relevance: float | None = Query(default=None),
    max_anomaly_rate: float | None = Query(default=None),
    registry: ModelRegistry = Depends(get_model_registry),
):
    creators = registry.planner.list_candidates(
        limit=limit,
        search=search,
        category=category,
        min_relevance=min_relevance,
        max_anomaly_rate=max_anomaly_rate,
    )
    categories = sorted({c["category"] for c in registry.planner.candidates if c.get("category")})
    return {
        "available": registry.planner.available,
        "total_pool_count": len(registry.planner.candidates),
        "gru_prediction_count": registry.planner.gru_prediction_count,
        "count": len(creators),
        "categories": categories,
        "sample_limitation": registry.planner.sample_limitation_note(),
        "detail": registry.planner.load_error,
        "creators": creators,
    }


@router.get("/campaigns")
def list_campaigns(
    summary: bool = False,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=100),
    repo: Repository = Depends(get_repository),
):
    if summary:
        return {"campaigns": repo.list_campaign_summaries(limit, offset)}
    return {"campaigns": repo.list_campaigns(limit=limit)}


@router.post("/campaigns", status_code=201)
def create_campaign(
    request: CampaignCreateRequest,
    repo: Repository = Depends(get_repository),
):
    return repo.create_campaign(request.model_dump())


@router.get("/campaigns/{campaign_id}")
def get_campaign(
    campaign_id: str,
    repo: Repository = Depends(get_repository),
):
    campaign = repo.get_campaign(campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    return campaign


@router.patch("/campaigns/{campaign_id}")
def update_campaign(
    campaign_id: str,
    request: CampaignUpdateRequest,
    repo: Repository = Depends(get_repository),
):
    updates = request.model_dump(exclude_unset=True, exclude_none=True)
    updated = repo.update_campaign(campaign_id, updates)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    if updates and updated["status"] == "draft":
        repo.log_activity(campaign_id, "campaign_updated", "Campaign brief updated")
    return updated


@router.get("/campaigns/{campaign_id}/activity")
def get_campaign_activity(
    campaign_id: str,
    limit: int = Query(default=30, ge=1, le=100),
    repo: Repository = Depends(get_repository),
):
    if not repo.get_campaign(campaign_id):
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    return {"activity": repo.list_activity(campaign_id=campaign_id, limit=limit)}


@router.get("/activity")
def get_recent_activity(
    limit: int = Query(default=25, ge=1, le=100),
    repo: Repository = Depends(get_repository),
):
    return {"activity": repo.list_activity(limit=limit)}


@router.post("/campaigns/{campaign_id}/analyze")
def analyze_campaign_by_id(
    campaign_id: str,
    request: CaptionInput | None = None,
    registry: ModelRegistry = Depends(get_model_registry),
    repo: Repository = Depends(get_repository),
):
    campaign = repo.get_campaign(campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    topic_filter = ", ".join(campaign.get("target_topics") or []) or None
    try:
        analysis = run_analysis(
            brief=campaign["brief"],
            budget=campaign["budget"],
            audience=campaign["target_audience"],
            objective=campaign["objective"],
            registry=registry,
            topic_filter=topic_filter,
            captions_csv=request.captions_csv if request else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    # A different set of caption scores requires a fresh allocation.
    updates = {"analysis": analysis, "status": "analyzed"}
    if campaign.get("plan"):
        if campaign.get("analysis") != analysis:
            updates["plan"] = None
        else:
            updates["status"] = campaign["status"]
    updated = repo.update_campaign(campaign_id, updates)
    repo.log_activity(
        campaign_id,
        "campaign_analyzed",
        f"Analyzed campaign across {analysis['creator_count']} creators and Trend Scout",
    )
    return {**analysis, "campaign": updated}


@router.post("/campaigns/{campaign_id}/plan")
def generate_campaign_plan(
    campaign_id: str,
    request: PlanRequest,
    registry: ModelRegistry = Depends(get_model_registry),
    repo: Repository = Depends(get_repository),
):
    campaign = repo.get_campaign(campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    if not registry.planner.available and not request.selected_creators:
        raise HTTPException(
            status_code=503,
            detail=registry.planner.load_error or "Saved candidate pool is unavailable.",
        )
    budget = int(request.budget or campaign["budget"])
    try:
        plan = registry.planner.plan_campaign(
            campaign,
            budget=budget,
            fill_remaining=request.fill_remaining,
            selected_creators=request.selected_creators or None,
            exclude_creators=request.exclude_creators or None,
            topic_filter=request.topic_filter,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    repo.update_campaign(campaign_id, {"budget": budget, "plan": plan, "status": "planned"})
    repo.log_activity(
        campaign_id,
        "plan_generated",
        f"Plan generated ({plan['status']}): {plan['creator_count']} creators, ₹{plan['total_spend']:,} spend",
    )
    return plan


@router.put("/campaigns/{campaign_id}/plan")
def modify_campaign_plan(
    campaign_id: str,
    request: PlanModifyRequest,
    registry: ModelRegistry = Depends(get_model_registry),
    repo: Repository = Depends(get_repository),
):
    campaign = repo.get_campaign(campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    budget = int(request.budget or campaign["budget"])
    try:
        if not request.action and request.selected_creators is None:
            raise HTTPException(status_code=400, detail="Provide an action or selection.")
        plan = registry.planner.plan_campaign(
            campaign, budget=budget, action=request.action, creator_name=request.creator_name,
            post_count=request.post_count, selected_creators=request.selected_creators,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    repo.update_campaign(campaign_id, {"budget": budget, "plan": plan, "status": "planned"})
    repo.log_activity(
        campaign_id,
        "plan_modified",
        f"Plan updated ({plan['status']}): {plan['creator_count']} creators, ₹{plan['total_spend']:,} spend",
    )
    return plan


@router.post("/campaigns/{campaign_id}/approve")
def approve_campaign(
    campaign_id: str,
    request: ApproveCampaignRequest,
    settings: Settings = Depends(get_app_settings),
    repo: Repository = Depends(get_repository),
):
    campaign = repo.get_campaign(campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    if not request.explicit_confirmation:
        raise HTTPException(
            status_code=400,
            detail="Explicit human confirmation is required (set explicit_confirmation=true).",
        )
    if request.reviewed_at and request.reviewed_at != campaign["updated_at"]:
        raise HTTPException(status_code=409, detail="The campaign changed. Reopen it and review the latest plan.")
    plan = campaign.get("plan")
    if not plan:
        raise HTTPException(status_code=400, detail="Cannot approve a campaign before generating a plan.")
    if plan.get("budget") != campaign["budget"]:
        raise HTTPException(status_code=409, detail="Recalculate the plan for the current budget.")
    if not plan.get("valid"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve a plan that violates constraints: {'; '.join(plan.get('errors') or [])}",
        )

    now = datetime.now(timezone.utc)
    stamp = now.strftime("%Y%m%dT%H%M%S%fZ")
    settings.approvals_dir.mkdir(parents=True, exist_ok=True)
    path = settings.approvals_dir / f"approved_{campaign_id}_{stamp}.json"
    record = {
        "approved_at_utc": now.isoformat(),
        "campaign_id": campaign_id,
        "brand_name": campaign["brand_name"],
        "campaign_brief": campaign["brief"],
        "reviewed_revision": campaign["updated_at"],
        "requirements": {key: campaign[key] for key in (
            "objective", "target_audience", "target_demographics", "target_topics",
            "duration", "geography", "restrictions", "budget",
        )},
        "reviewer_note": request.reviewer_note,
        "plan": plan,
        "approval": "Human-approved; no creator outreach, purchasing, or external execution performed.",
    }
    if not repo.save_approval(campaign, record, path):
        raise HTTPException(status_code=409, detail="This version changed or was already approved. Reopen the campaign.")
    repo.log_activity(campaign_id, "campaign_approved", f"Approved and persisted to {path.name}")
    return {
        "approved": True,
        "campaign_id": campaign_id,
        "approved_at": now.isoformat(),
        "saved_to": str(path.name),
        "message": "Campaign plan saved after explicit human approval. No external actions were performed.",
    }


# Backward-compatible endpoints used by the original frontend
@router.post("/campaign/analyze")
def legacy_analyze_campaign(
    request: LegacyCampaignAnalyzeRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    if not registry.planner.available:
        raise HTTPException(
            status_code=503,
            detail=registry.planner.load_error or "Saved candidate pool is unavailable.",
        )
    return run_analysis(
        brief=request.brief,
        budget=request.budget,
        audience=request.audience,
        objective=request.objective,
        registry=registry,
    )


@router.post("/planner/optimize")
def legacy_optimize(
    request: LegacyOptimizeRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    try:
        return registry.planner.optimize(request.budget, request.selected_creators or None)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/planner/approve")
def legacy_approve(
    request: LegacyApproveRequest,
    settings: Settings = Depends(get_app_settings),
):
    raise HTTPException(status_code=410, detail="Review the saved plan and confirm via /api/campaigns/{id}/approve.")


@router.get("/planner/latest")
def legacy_latest_approval(settings: Settings = Depends(get_app_settings)):
    files = sorted(settings.approvals_dir.glob("approved_*.json"), key=lambda p: p.stat().st_mtime_ns, reverse=True)
    if not files:
        return {"approved": False, "plan": None}
    return json.loads(files[0].read_text(encoding="utf-8"))
