from __future__ import annotations

import logging
import threading
from typing import Any, TYPE_CHECKING

if TYPE_CHECKING:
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
        self._trend_scout = TrendScout(settings.trend_scout_dir)
        self._planner = CampaignPlanner(settings.candidate_pool_path, settings.rate_card_path)
        self._influencer_intel = None
        self._auditor = None

    def load_all(self) -> None:
        with self._lock:
            if self._loaded:
                return
            from src.agents.influencer_intel import InfluencerIntel
            from src.agents.campaign_auditor import CampaignAuditor

            self._influencer_intel = InfluencerIntel(self.settings.influencer_intel_dir)
            self._auditor = CampaignAuditor(self.settings.campaign_auditor_dir)
            self._loaded = True
            logger.info("Finished loading inference models")

    @property
    def influencer_intel(self) -> InfluencerIntel:
        if self._influencer_intel is None:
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
        return self._trend_scout

    @property
    def planner(self) -> CampaignPlanner:
        return self._planner

    def agent_health(self) -> dict[str, Any]:
        pending = (
            {"available": False, "status": "loading", "detail": "Loading local model files…"}
            if self.settings.preload_models else
            {"available": False, "status": "idle", "detail": "Loads on first use."}
        )
        return {
            "influencer_intel": self._influencer_intel.health_status() if self._influencer_intel else pending,
            "campaign_auditor_anomaly": self._auditor.anomaly_health() if self._auditor else pending,
            "campaign_auditor_relevance": self._auditor.relevance_health() if self._auditor else pending,
            "trend_scout": self.trend_scout.health_status(),
            "campaign_planner": self.planner.health_status(),
        }
