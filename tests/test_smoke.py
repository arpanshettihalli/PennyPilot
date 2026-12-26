from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
import torch

from src.agents.campaign_auditor import CampaignAuditor
from src.agents.influencer_intel import GRURegressor, InfluencerIntel
from src.agents.trend_scout import TrendScout
from src.api.routes import agents as agents_route
from src.api.routes import campaigns as campaigns_route
from src.api.routes import chat as chat_route
from src.api.routes import health as health_route
from src.api.schemas.campaign import ApproveCampaignRequest, CampaignCreateRequest, PlanModifyRequest, PlanRequest
from src.api.schemas.chat import ChatRequest
from src.conversational_agent.ollama_client import OllamaClient, OllamaUnavailableError
from src.conversational_agent.orchestrator import ConversationalOrchestrator
from src.conversational_agent.tools import ToolExecutor
from src.core.config import Settings
from src.core.model_loader import ModelRegistry
from src.database.models import Repository
from src.database.session import Database
from src.planner.campaign_planner import CampaignPlanner, rate_for_followers


class FakeOllamaToolCallingClient(OllamaClient):
    """Test double simulating native Ollama tool calling without network calls."""

    def __init__(self):
        super().__init__(base_url="http://mock-ollama.local", model="qwen3.5:2b")
        self.call_count = 0

    def check_health(self, timeout: float = 3.0):
        return {"status": "available", "available": True, "reachable": True, "model": self.model}

    def chat(self, messages, tools=None, temperature=0.2):
        self.call_count += 1
        if self.call_count == 1:
            return {
                "message": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "generate_campaign_plan",
                                "arguments": {"budget": 500000},
                            }
                        }
                    ],
                }
            }
        if self.call_count == 2:
            # Verify tool result was passed back in messages
            last_tool = [m for m in messages if m.get("role") == "tool"][-1]
            parsed = json.loads(last_tool["content"])
            assert parsed["ok"] is True
            assert parsed["status"] == "OPTIMAL"
            return {
                "message": {
                    "role": "assistant",
                    "content": f"Generated an OPTIMAL plan with {parsed['creator_count']} creators and spend ₹{parsed['total_spend']:,}.",
                }
            }
        return {"message": {"role": "assistant", "content": "Done."}}


class OfflineOllamaClient(OllamaClient):
    def __init__(self):
        super().__init__(base_url="http://offline.local", model="qwen3.5:2b")

    def check_health(self, timeout: float = 3.0):
        return {"status": "unavailable", "available": False, "reachable": False, "model": self.model, "detail": "offline"}

    def chat(self, messages, tools=None, temperature=0.2):
        raise OllamaUnavailableError("Mock Ollama offline")


def _build_temp_artifacts(root: Path) -> Settings:
    """Create isolated test-only artifacts inside a temp directory (never touches repo models/)."""
    gru_dir = root / "models" / "influencer_intel"
    gru_dir.mkdir(parents=True)
    model = GRURegressor(input_size=8, hidden_size=64, num_layers=2, dropout=0.2)
    torch.save(model.state_dict(), gru_dir / "best_gru_model.pth")
    np.save(gru_dir / "scaler_mean.npy", np.zeros(8, dtype=np.float32))
    np.save(gru_dir / "scaler_scale.npy", np.ones(8, dtype=np.float32))
    feature_names = [f"f{i}" for i in range(8)]
    (gru_dir / "metadata.json").write_text(
        json.dumps(
            {
                "feature_order": feature_names,
                "hidden_size": 64,
                "num_layers": 2,
                "dropout": 0.2,
                "validation_metrics": {"mae": 0.31105, "rmse": 0.44743, "correlation": 0.26177},
            }
        ),
        encoding="utf-8",
    )

    # Isolation Forest test artifact
    anom_dir = root / "models" / "campaign_auditor" / "anomaly"
    anom_dir.mkdir(parents=True)
    iso = IsolationForest(n_estimators=20, random_state=42)
    rng = np.random.default_rng(42)
    iso.fit(rng.normal(size=(50, 4)))
    joblib.dump(iso, anom_dir / "isolation_forest.joblib")
    (anom_dir / "metadata.json").write_text(
        json.dumps(
            {
                "feature_columns": [
                    "log_likes",
                    "log_comments",
                    "log_historical_median_likes",
                    "performance_deviation",
                ]
            }
        ),
        encoding="utf-8",
    )

    # Trend Scout test CSV
    trend_dir = root / "models" / "trend_scout" / "forecast"
    trend_dir.mkdir(parents=True)
    pd.DataFrame(
        [
            {"topic": "fitness", "post_penetration": 0.14, "creator_penetration": 0.22, "forecast_value": 0.16},
            {"topic": "healthy food", "post_penetration": 0.11, "creator_penetration": 0.19, "forecast_value": 0.13},
            {"topic": "travel", "post_penetration": 0.09, "creator_penetration": 0.17, "forecast_value": 0.08},
        ]
    ).to_csv(trend_dir / "next_four_week_forecast.csv", index=False)
    (trend_dir.parent / "topic_taxonomy.json").write_text(
        json.dumps({"topics": {"fitness": ["workout", "gym", "protein"], "healthy food": ["recipe", "nutrition"]}}),
        encoding="utf-8",
    )

    # Candidate pool test CSV (covering multiple pricing tiers + one missing GRU row)
    pool_path = root / "docs" / "reference_results" / "candidate_pool.csv"
    pool_path.parent.mkdir(parents=True)
    pd.DataFrame(
        [
            {"username": "fit_alpha", "followers": 45000, "category": "fitness", "historical_median_likes": 1200, "predicted_likes": 1500, "relevance_score": 0.85, "anomaly_rate": 0.05},
            {"username": "food_beta", "followers": 120000, "category": "food", "historical_median_likes": 4200, "predicted_likes": 5100, "relevance_score": 0.88, "anomaly_rate": 0.04},
            {"username": "nano_gamma", "followers": 8500, "category": "fitness", "historical_median_likes": 400, "predicted_likes": 520, "relevance_score": 0.72, "anomaly_rate": 0.28},
            {"username": "mid_delta", "followers": 300000, "category": "lifestyle", "historical_median_likes": 9500, "predicted_likes": 11000, "relevance_score": 0.75, "anomaly_rate": 0.08},
            {"username": "mega_one", "followers": 1500000, "category": "fitness", "historical_median_likes": 45000, "predicted_likes": 52000, "relevance_score": 0.90, "anomaly_rate": 0.02},
            {"username": "mega_two", "followers": 2100000, "category": "food", "historical_median_likes": 60000, "predicted_likes": 65000, "relevance_score": 0.81, "anomaly_rate": 0.06},
            {"username": "mega_three", "followers": 3000000, "category": "travel", "historical_median_likes": 80000, "predicted_likes": 85000, "relevance_score": 0.79, "anomaly_rate": 0.03},
            {"username": "micro_eps", "followers": 28000, "category": "healthy food", "historical_median_likes": 900, "predicted_likes": 1150, "relevance_score": 0.82, "anomaly_rate": 0.01},
            {"username": "cold_zeta", "followers": 22000, "category": "fitness", "historical_median_likes": None, "predicted_likes": None, "relevance_score": 0.65, "anomaly_rate": 0.0},
        ]
    ).to_csv(pool_path, index=False)

    return Settings(
        models_dir=root / "models",
        influencer_intel_dir=gru_dir,
        campaign_auditor_dir=root / "models" / "campaign_auditor",
        trend_scout_dir=root / "models" / "trend_scout",
        candidate_pool_path=pool_path,
        rate_card_path=Path(__file__).resolve().parents[1] / "config" / "rate_card.json",
        database_path=root / "data" / "test.db",
        approvals_dir=root / "data" / "approved_campaigns",
        preload_models=False,
    )


class PennyPilotSmokeTests(unittest.TestCase):
    def test_01_live_repo_health_reports_honest_missing_artifacts(self):
        settings = Settings(database_path=Path(tempfile.mkdtemp()) / "smoke.db")
        registry = ModelRegistry(settings)
        db = Database(settings.database_path)
        res = health_route.health(
            settings=settings,
            registry=registry,
            db=db,
            ollama=OfflineOllamaClient(),
        )
        self.assertIn(res["status"], {"available", "degraded", "unavailable"})
        self.assertIn("influencer_intel", res["agents"])
        self.assertIn("trend_scout", res["agents"])
        self.assertIn("campaign_planner", res["agents"])
        self.assertFalse(res["services"]["conversational_agent"]["available"])

    def test_02_gru_architecture_param_count_and_inference(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = _build_temp_artifacts(Path(tmp))
            intel = InfluencerIntel(settings.influencer_intel_dir)
            self.assertTrue(intel.available)
            self.assertEqual(intel.parameter_count, 39_233)

            history_10 = [{f"f{i}": float(i) * 0.1 for i in range(8)} for _ in range(10)]
            seen = intel.predict_from_history(history_10, usual_median_likes=1000.0, creator_name="fit_alpha")
            self.assertEqual(seen["scenario"], "seen_creator")
            self.assertIsNotNone(seen["estimated_likes"])
            self.assertGreaterEqual(seen["estimated_likes"], 0.0)
            self.assertIsNone(seen["confidence_interval"])

            cold = intel.predict_from_history(history_10, usual_median_likes=None, creator_name="new_user")
            self.assertTrue(cold["cold_start"])
            self.assertIsNone(cold["estimated_likes"])

            short = intel.predict_from_history(history_10[:4], usual_median_likes=500.0)
            self.assertEqual(short["scenario"], "insufficient_history")
            self.assertIsNone(short["predicted_relative_performance"])

    def test_03_auditor_and_trend_scout(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = _build_temp_artifacts(Path(tmp))
            auditor = CampaignAuditor(settings.campaign_auditor_dir)
            self.assertTrue(auditor.anomaly_available)
            result = auditor.score_anomaly(
                {"likes": 90000, "comments": 15, "historical_median_likes": 1200, "historical_median_comments": 40}
            )
            self.assertTrue(result["available"])
            self.assertIn("NOT confirmed fraud", result["warning"])

            scout = TrendScout(settings.trend_scout_dir)
            self.assertTrue(scout.available)
            forecast = scout.get_forecast(limit=5, query="workout")
            self.assertTrue(forecast["available"])
            self.assertEqual(forecast["topics"][0]["topic"], "fitness")
            self.assertIn("March 25, 2019", forecast["data_freshness_warning"])

    def test_04_rate_card_and_ortools_planner_constraints(self):
        self.assertEqual(rate_for_followers(9_999), 5_000)
        self.assertEqual(rate_for_followers(10_000), 12_000)
        self.assertEqual(rate_for_followers(49_999), 12_000)
        self.assertEqual(rate_for_followers(50_000), 40_000)
        self.assertEqual(rate_for_followers(249_999), 40_000)
        self.assertEqual(rate_for_followers(250_000), 120_000)
        self.assertEqual(rate_for_followers(999_999), 120_000)
        self.assertEqual(rate_for_followers(1_000_000), 300_000)

        with tempfile.TemporaryDirectory() as tmp:
            settings = _build_temp_artifacts(Path(tmp))
            planner = CampaignPlanner(settings.candidate_pool_path, settings.rate_card_path)
            self.assertEqual(len(planner.candidates), 9)
            self.assertEqual(planner.gru_prediction_count, 8)
            self.assertIn("8", planner.sample_limitation_note())

            plan = planner.optimize(budget=1_000_000)
            self.assertEqual(plan["status"], "OPTIMAL")
            self.assertTrue(plan["valid"])
            self.assertGreaterEqual(plan["creator_count"], 4)
            self.assertLessEqual(plan["total_spend"], 1_000_000)
            self.assertLessEqual(plan["constraints"]["premium_creators"], 2)
            for item in plan["plan"]:
                self.assertTrue(1 <= item["post_count"] <= 3)
                self.assertLessEqual(item["total_cost"], int(1_000_000 * 0.35))

    def test_05_conversational_tool_calling_and_allowlist(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = _build_temp_artifacts(Path(tmp))
            registry = ModelRegistry(settings)
            repo = Repository(Database(settings.database_path))
            executor = ToolExecutor(registry, repo, settings.approvals_dir)

            # Disallowed tool must be blocked
            blocked, _ = executor.execute("run_shell_command", {"cmd": "ls"})
            self.assertFalse(blocked["ok"])
            self.assertIn("allowlist", blocked["error"])

            orchestrator = ConversationalOrchestrator(
                ollama_client=FakeOllamaToolCallingClient(),
                tool_executor=executor,
                repo=repo,
            )
            turn = orchestrator.run_turn("Create a plan with ₹5 lakh budget")
            self.assertTrue(turn["ollama_available"])
            self.assertEqual(len(turn["tool_activity"]), 1)
            self.assertEqual(turn["tool_activity"][0]["tool_name"], "generate_campaign_plan")
            self.assertIsNotNone(turn["updated_campaign"]["plan"])

            # Persistence check
            conv = repo.get_conversation(turn["conversation_id"])
            self.assertIsNotNone(conv)
            self.assertGreaterEqual(len(conv["messages"]), 4)

    def test_06_manual_modification_and_approval_flow(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = _build_temp_artifacts(Path(tmp))
            registry = ModelRegistry(settings)
            repo = Repository(Database(settings.database_path))

            created = campaigns_route.create_campaign(
                CampaignCreateRequest(
                    brand_name="NutriBite",
                    brief="Healthy student food launch",
                    budget=1_000_000,
                ),
                repo=repo,
            )
            cid = created["id"]
            plan = campaigns_route.generate_campaign_plan(
                cid, PlanRequest(budget=1_000_000), registry=registry, repo=repo
            )
            self.assertTrue(plan["valid"])

            # Manual modification: set post count on first creator
            first_creator = plan["plan"][0]["creator"]
            mod_plan = campaigns_route.modify_campaign_plan(
                cid,
                PlanModifyRequest(action="set_post_count", creator_name=first_creator, post_count=1),
                registry=registry,
                repo=repo,
            )
            self.assertEqual(mod_plan["status"], "MANUAL_REVIEW")

            # Explicit confirmation=False must fail with HTTP 400
            with self.assertRaises(Exception):
                campaigns_route.approve_campaign(
                    cid,
                    ApproveCampaignRequest(explicit_confirmation=False),
                    settings=settings,
                    repo=repo,
                )

            # Explicit confirmation=True succeeds and writes snapshot
            approved = campaigns_route.approve_campaign(
                cid,
                ApproveCampaignRequest(explicit_confirmation=True, reviewer_note="LGTM"),
                settings=settings,
                repo=repo,
            )
            self.assertTrue(approved["approved"])
            saved_file = settings.approvals_dir / approved["saved_to"]
            self.assertTrue(saved_file.is_file())
            self.assertEqual(repo.get_campaign(cid)["status"], "approved")


if __name__ == "__main__":
    unittest.main()
