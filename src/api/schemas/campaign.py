from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field


class CampaignCreateRequest(BaseModel):
    brand_name: str = Field(default="", max_length=200)
    brief: str = Field(min_length=1, max_length=5000)
    objective: str = Field(default="", max_length=500)
    target_audience: str = Field(default="", max_length=1000)
    target_demographics: str = Field(default="", max_length=1000)
    target_topics: list[str] = Field(default_factory=list)
    budget: int = Field(default=1_000_000, gt=0, le=100_000_000)
    duration: str = Field(default="", max_length=200)
    geography: str = Field(default="", max_length=500)
    restrictions: str = Field(default="", max_length=2000)


class CampaignUpdateRequest(BaseModel):
    brand_name: str | None = Field(default=None, max_length=200)
    brief: str | None = Field(default=None, min_length=1, max_length=5000)
    objective: str | None = Field(default=None, max_length=500)
    target_audience: str | None = Field(default=None, max_length=1000)
    target_demographics: str | None = Field(default=None, max_length=1000)
    target_topics: list[str] | None = None
    budget: int | None = Field(default=None, gt=0, le=100_000_000)
    duration: str | None = Field(default=None, max_length=200)
    geography: str | None = Field(default=None, max_length=500)
    restrictions: str | None = Field(default=None, max_length=2000)


class CaptionInput(BaseModel):
    captions_csv: str = Field(min_length=1, max_length=5_000_000)


class PlanCreatorItem(BaseModel):
    creator: str = Field(min_length=1, max_length=200)
    post_count: int = Field(ge=1, le=3)
    followers: int | None = Field(default=None, ge=0)
    category: str | None = None


class PlanRequest(BaseModel):
    fill_remaining: bool = False
    budget: int | None = Field(default=None, gt=0, le=100_000_000)
    selected_creators: list[dict[str, Any]] = Field(default_factory=list)
    exclude_creators: list[str] = Field(default_factory=list)
    topic_filter: str | None = None


class PlanModifyRequest(BaseModel):
    budget: int | None = Field(default=None, gt=0, le=100_000_000)
    selected_creators: list[dict[str, Any]] | None = None
    action: str | None = None
    creator_name: str | None = None
    post_count: int | None = Field(default=None, ge=1, le=3)


class ApproveCampaignRequest(BaseModel):
    explicit_confirmation: bool = Field(
        default=False, strict=True,
        description="Must be true to confirm explicit human approval.",
    )
    reviewed_at: str | None = None
    reviewer_note: str = Field(default="", max_length=1000)


class LegacyCampaignAnalyzeRequest(BaseModel):
    brief: str = Field(min_length=1, max_length=5000)
    budget: int = Field(default=1_000_000, gt=0)
    audience: str = ""
    objective: str = ""


class LegacyOptimizeRequest(BaseModel):
    budget: int = Field(gt=0)
    selected_creators: list[dict[str, Any]] = Field(default_factory=list)


class LegacyApproveRequest(ApproveCampaignRequest):
    plan: dict[str, Any]
    campaign_brief: str = ""


class TrendRequest(BaseModel):
    query: str | None = None
    limit: int = Field(default=50, ge=1, le=200)


class InfluencerPredictRequest(BaseModel):
    creator_name: str | None = None
    history: list[dict[str, Any]]
    usual_median_likes: float | None = Field(default=None, ge=0)
    seen_creator: bool | None = None


class AuditRequest(BaseModel):
    creator_name: str | None = None
    campaign_brief: str = ""
    post: dict[str, Any] = Field(default_factory=dict)
    captions: list[str] = Field(default_factory=list)
