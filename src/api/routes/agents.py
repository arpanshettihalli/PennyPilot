from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from src.api.dependencies import get_model_registry
from src.api.schemas.campaign import AuditRequest, InfluencerPredictRequest, TrendRequest
from src.core.model_loader import ModelRegistry

router = APIRouter(prefix="/api", tags=["agents"])


@router.post("/agents/trends")
def post_trends(
    request: TrendRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    return registry.trend_scout.get_forecast(limit=request.limit, query=request.query)


@router.get("/trends")
def get_trends(
    query: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    registry: ModelRegistry = Depends(get_model_registry),
):
    return registry.trend_scout.get_forecast(limit=limit, query=query)


@router.post("/agents/influencer-intel")
def post_influencer_intel(
    request: InfluencerPredictRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    if not registry.influencer_intel.available:
        raise HTTPException(
            status_code=503,
            detail={
                "error": registry.influencer_intel.error or "Influencer Intel GRU model is unavailable.",
                "missing_files": registry.influencer_intel.missing_files,
            },
        )
    try:
        return registry.influencer_intel.predict_from_history(
            history=request.history,
            usual_median_likes=request.usual_median_likes,
            creator_name=request.creator_name,
            seen_creator=request.seen_creator,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/agents/audit")
def post_audit(
    request: AuditRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    try:
        return registry.auditor.audit_creator(
            campaign_brief=request.campaign_brief,
            post=request.post,
            captions=request.captions,
            creator_name=request.creator_name,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# Backward-compatible aliases
@router.post("/influencer/predict")
def legacy_predict_influencer(
    request: InfluencerPredictRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    return post_influencer_intel(request, registry)


@router.post("/auditor/score")
def legacy_audit_score(
    request: AuditRequest,
    registry: ModelRegistry = Depends(get_model_registry),
):
    return post_audit(request, registry)
