from __future__ import annotations

import logging
import threading
from typing import Any

from src.agents.campaign_auditor import CampaignAuditor
from src.agents.influencer_intel import InfluencerIntel
from src.agents.trend_scout import TrendScout
from src.core.config import Settings
from src.planner.campaign_planner import CampaignPlanner

logger = logging.getLogger(__name__)


class ModelRegistry:
    """Loads each ML agent and the planner once and shares them across requests."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self._lock = threading.Lock()
        self._loaded = False
        self._influencer_intel: InfluencerIntel | None = None
        self._auditor: CampaignAuditor | None = None
        self._trend_scout: TrendScout | None = None
        self._planner: CampaignPlanner | None = None

    def load_all(self) -> None:
        with self._lock:
            if self._loaded:
                return
            logger.info("Loading PennyPilot ML agents and planner from configured paths...")
            self._influencer_intel = InfluencerIntel(self.settings.influencer_intel_dir)
            self._auditor = CampaignAuditor(self.settings.campaign_auditor_dir)
            self._trend_scout = TrendScout(self.settings.trend_scout_dir)
            self._planner = CampaignPlanner(
                self.settings.candidate_pool_path,
                self.settings.rate_card_path,
            )
            self._loaded = True
            logger.info(
                "Model loading finished: GRU=%s, Anomaly=%s, Relevance=%s, Trends=%s, Planner=%s",
                self._influencer_intel.available,
                self._auditor.anomaly_available,
                self._auditor.relevance_available,
                self._trend_scout.available,
                self._planner.available,
            )

    @property
    def influencer_intel(self) -> InfluencerIntel:
        if not self._loaded or self._influencer_intel is None:
            self.load_all()
        assert self._influencer_intel is not None
        return self._influencer_intel

    @property
    def auditor(self) -> CampaignAuditor:
        if not self._loaded or self._auditor is None:
            self.load_all()
        assert self._auditor is not None
        return self._auditor

    @property
    def trend_scout(self) -> TrendScout:
        if not self._loaded or self._trend_scout is None:
            self.load_all()
        assert self._trend_scout is not None
        return self._trend_scout

    @property
    def planner(self) -> CampaignPlanner:
        if not self._loaded or self._planner is None:
            self.load_all()
        assert self._planner is not None
        return self._planner

    def agent_health(self) -> dict[str, Any]:
        return {
            "influencer_intel": self.influencer_intel.health_status(),
            "campaign_auditor_anomaly": self.auditor.anomaly_health(),
            "campaign_auditor_relevance": self.auditor.relevance_health(),
            "trend_scout": self.trend_scout.health_status(),
            "campaign_planner": self.planner.health_status(),
        }
