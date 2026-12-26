from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from src.api.dependencies import get_app_settings, get_model_registry, get_repository
from src.api.schemas.campaign import (
    ApproveCampaignRequest,
    CampaignCreateRequest,
    CampaignUpdateRequest,
    LegacyApproveRequest,
    LegacyCampaignAnalyzeRequest,
    LegacyOptimizeRequest,
    PlanModifyRequest,
    PlanRequest,
)
from src.core.config import Settings
from src.core.model_loader import ModelRegistry
from src.database.models import Repository

router = APIRouter(prefix="/api", tags=["campaigns"])


def _run_analysis(
    brief: str,
    budget: int,
    audience: str,
    objective: str,
    registry: ModelRegistry,
    topic_filter: str | None = None,
) -> dict[str, Any]:
    trend_data = registry.trend_scout.get_forecast(limit=50, query=topic_filter or brief)
    candidates = registry.planner.list_candidates(limit=500)
    enriched: list[dict[str, Any]] = []
    for c in candidates:
        row = dict(c)
        raw_captions = row.get("captions") or ""
        if isinstance(raw_captions, str):
            captions = [s.strip() for s in raw_captions.split(" || ") if s.strip()]
        elif isinstance(raw_captions, list):
            captions = [str(s) for s in raw_captions if str(s).strip()]
        else:
            captions = []
        if captions and registry.auditor.relevance_available:
            rel = registry.auditor.score_relevance(brief, captions)
            if rel.get("creator_relevance") is not None:
                row["brief_relevance"] = rel["creator_relevance"]
                row["relevance_score"] = rel["creator_relevance"]
        enriched.append(row)

    return {
        "campaign": {
            "brief": brief,
            "budget": budget,
            "audience": audience,
            "objective": objective,
        },
        "trends": trend_data,
        "creators": enriched,
        "creator_count": len(enriched),
        "gru_prediction_count": registry.planner.gru_prediction_count,
        "sample_limitation": registry.planner.sample_limitation_note(),
        "auditor": {
            "anomaly_available": registry.auditor.anomaly_available,
            "relevance_available": registry.auditor.relevance_available,
            "note": (
                "Anomaly flags indicate unusual engagement patterns, NOT confirmed fraud. "
                "Semantic relevance scores are cosine similarities, NOT probabilities."
            ),
        },
    }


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
    limit: int = Query(default=25, ge=1, le=100),
    repo: Repository = Depends(get_repository),
):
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
    updates = request.model_dump(exclude_unset=True)
    updated = repo.update_campaign(campaign_id, updates)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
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
    registry: ModelRegistry = Depends(get_model_registry),
    repo: Repository = Depends(get_repository),
):
    campaign = repo.get_campaign(campaign_id)
    if not campaign:
        raise HTTPException(status_code=404, detail=f"Campaign '{campaign_id}' not found.")
    topic_filter = ", ".join(campaign.get("target_topics") or []) or None
    analysis = _run_analysis(
        brief=campaign["brief"],
        budget=campaign["budget"],
        audience=campaign["target_audience"],
        objective=campaign["objective"],
        registry=registry,
        topic_filter=topic_filter,
    )
    updated = repo.update_campaign(campaign_id, {"analysis": analysis, "status": "analyzed"})
    repo.log_activity(
        campaign_id,
        "campaign_analyzed",
        f"Analyzed campaign across {analysis['creator_count']} creators and Trend Scout",
    )
    return {"campaign": updated, **analysis}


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
    # Pass live brief-relevance overrides if analyzed
    rel_overrides: dict[str, float] = {}
    if campaign.get("analysis"):
        for c in (campaign["analysis"].get("creators") or []):
            if c.get("brief_relevance") is not None:
                rel_overrides[c["creator"]] = float(c["brief_relevance"])
    try:
        plan = registry.planner.optimize(
            budget=budget,
            selected_creators=request.selected_creators or None,
            exclude_creators=request.exclude_creators or None,
            relevance_overrides=rel_overrides or None,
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
        if request.action:
            current_items = (campaign.get("plan") or {}).get("plan") or []
            plan = registry.planner.modify_plan(
                budget=budget,
                current_plan_items=current_items,
                action=request.action,
                creator_name=request.creator_name,
                post_count=request.post_count,
            )
        elif request.selected_creators is not None:
            plan = registry.planner.optimize(
                budget=budget,
                selected_creators=request.selected_creators,
            )
        else:
            raise HTTPException(status_code=400, detail="Provide either 'action' or 'selected_creators'.")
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
    plan = campaign.get("plan")
    if not plan:
        raise HTTPException(status_code=400, detail="Cannot approve a campaign before generating a plan.")
    if not plan.get("valid"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve a plan that violates constraints: {'; '.join(plan.get('errors') or [])}",
        )

    now = datetime.now(timezone.utc)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    settings.approvals_dir.mkdir(parents=True, exist_ok=True)
    path = settings.approvals_dir / f"approved_{campaign_id}_{stamp}.json"
    record = {
        "approved_at_utc": now.isoformat(),
        "campaign_id": campaign_id,
        "brand_name": campaign["brand_name"],
        "campaign_brief": campaign["brief"],
        "reviewer_note": request.reviewer_note,
        "plan": plan,
        "approval": "Human-approved; no creator outreach, purchasing, or external execution performed.",
    }
    path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
    repo.update_campaign(
        campaign_id,
        {"status": "approved", "approval": record, "approved_at": now.isoformat()},
    )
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
    return _run_analysis(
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
        return registry.planner.optimize(request.budget, request.selected_creators)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/planner/approve")
def legacy_approve(
    request: LegacyApproveRequest,
    settings: Settings = Depends(get_app_settings),
):
    if not request.plan.get("valid"):
        raise HTTPException(status_code=400, detail="Cannot approve a plan that violates constraints.")
    now = datetime.now(timezone.utc)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    settings.approvals_dir.mkdir(parents=True, exist_ok=True)
    path = settings.approvals_dir / f"approved_campaign_{stamp}.json"
    record = {
        "approved_at_utc": now.isoformat(),
        "campaign_brief": request.campaign_brief,
        "plan": request.plan,
        "approval": "Human-approved; no campaign is automatically executed.",
    }
    path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
    return {
        "approved": True,
        "saved_to": str(path.name),
        "message": "Campaign plan saved after explicit human approval.",
    }


@router.get("/planner/latest")
def legacy_latest_approval(settings: Settings = Depends(get_app_settings)):
    files = sorted(settings.approvals_dir.glob("approved_*.json"), reverse=True)
    if not files:
        return {"approved": False, "plan": None}
    return json.loads(files[0].read_text(encoding="utf-8"))
