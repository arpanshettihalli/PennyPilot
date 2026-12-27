"""Exercise the shipped artifacts through HTTP with an isolated approval store."""
import csv
import json
import math
import os
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from src.api.dependencies import get_app_settings, get_repository, get_model_registry
from src.api.main import app
from src.core.config import get_settings
from src.database.models import Repository
from src.database.session import Database


@pytest.fixture
def client(tmp_path):
    settings = replace(get_settings(), database_path=tmp_path / "test.db", approvals_dir=tmp_path)
    repo = Repository(Database(settings.database_path))
    app.dependency_overrides[get_repository] = lambda: repo
    app.dependency_overrides[get_app_settings] = lambda: settings
    try:
        with TestClient(app) as http:
            yield http
    finally:
        app.dependency_overrides.clear()


def test_budget_preview_is_stateless(client, tmp_path):
    def workspace():
        return [client.get("/api/" + resource).json()[resource]
                for resource in ("campaigns", "activity", "conversations")]

    assert workspace() == [[], [], []]
    pool = {c["creator"]: c for c in client.get("/api/creators?limit=500").json()["creators"]}
    for budget in (50000, 500000):
        plan = client.post("/api/planner/optimize", json={"budget": budget}).json()
        assert plan["valid"] and plan["creator_count"] >= 4
        assert plan["total_spend"] + plan["remaining_budget"] == budget
        assert plan["total_spend"] == sum(
            pool[r["creator"]]["price_per_post"] * r["post_count"] for r in plan["plan"]
        )
        assert all(r["predicted_likes"] == pool[r["creator"]]["predicted_likes"] for r in plan["plan"])
    assert client.post("/api/planner/optimize", json={}).status_code == 422
    assert workspace() == [[], [], []]
    assert not list(tmp_path.glob("approved_*.json"))


def test_campaign_review(client, tmp_path):
    with get_settings().candidate_pool_path.open(encoding="utf8") as stream:
        rows = list(csv.DictReader(stream))
    pool = client.get("/api/creators?limit=500").json()
    assert pool["count"] == len(rows) == 439
    assert {c["creator"] for c in pool["creators"]} == {r["username"] for r in rows}
    assert client.options("/api/health", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"
    }).headers["access-control-allow-origin"] == "http://localhost:5173"
    brief = {"brief": "Healthy food for students", "budget": 1000000}
    campaign = client.post("/api/campaigns", json=brief).json()
    url = "/api/campaigns/" + campaign["id"]
    analysis = client.post(url + "/analyze").json()
    assert analysis["campaign"]["id"] == campaign["id"]
    assert analysis["campaign"]["analysis"]["trends"] == analysis["trends"]
    assert analysis["creator_count"] == 439
    assert "2019" in analysis["trends"]["forecast_period"]
    assert client.post("/api/campaign/analyze", json=brief).json()["creators"] == analysis["creators"]
    plan = client.post(url + "/plan", json={}).json()
    print(plan["status"], plan["creator_count"], plan["total_posts"], plan["total_spend"], plan["estimated_likes"])
    assert plan["valid"] and plan["status"] in ("OPTIMAL", "FEASIBLE")
    assert sum(i["total_cost"] for i in plan["plan"]) <= brief["budget"]
    assert all(i["total_cost"] <= 350000 and 1 <= i["post_count"] <= 3 for i in plan["plan"])
    assert sum(i["followers"] >= 1000000 for i in plan["plan"]) <= 2
    assert len(plan["plan"]) >= 4
    name = plan["plan"][0]["creator"]
    for action in ["remove_creator", "add_creator", "set_post_count"]:
        changed = client.put(url + "/plan", json={
            "action": action, "creator_name": name, "post_count": 1
        }).json()
        assert any(i["creator"] == name for i in changed["plan"]) == (action != "remove_creator")
    assert changed["valid"]
    assert client.post(url + "/approve", json={}).status_code == 400
    assert client.post("/api/planner/approve", json={"plan": plan}).status_code == 410
    assert client.get("/api/planner/latest").json()["approved"] is False
    approved = client.post(url + "/approve", json={"explicit_confirmation": True}).json()
    assert json.loads((tmp_path / approved["saved_to"]).read_text(encoding="utf8"))["plan"] == changed
    assert client.get(url).json()["status"] == "approved"
    assert client.post(url + "/approve", json={"explicit_confirmation": True}).status_code == 409
    assert len(list(tmp_path.glob("approved_*.json"))) == 1
    edited = client.patch(url, json={"budget": 50000}).json()
    assert edited["status"] == "draft" and not edited["approval"] and not edited["plan"]
    assert client.post(url + "/approve", json={"explicit_confirmation": True}).status_code == 400
    assert client.get(url + "/activity").json()["activity"]
    assert client.get("/api/activity").json()["activity"]
    assert client.get("/api/campaigns").json()["campaigns"][0]["id"] == campaign["id"]
    manual = client.post("/api/planner/optimize", json={
        "budget": 50000, "selected_creators": changed["plan"][:1]
    }).json()
    assert not manual["valid"]


def test_complete_shortlist_and_resume(client):
    brief = {"brief": "Healthy snacks", "budget": 1000000}
    first = client.post("/api/campaigns", json=brief).json()
    second = client.post("/api/campaigns", json=brief).json()
    url = "/api/campaigns/" + first["id"]
    original = client.post(url + "/plan", json={}).json()["plan"]
    pick = {"creator": original[0]["creator"], "post_count": 1}
    request = {"selected_creators": [pick], "fill_remaining": True}
    completed = client.post(url + "/plan", json=request).json()
    assert completed["valid"] and completed["creator_count"] >= 4
    counts = {c["creator"]: c["post_count"] for c in completed["plan"]}
    assert counts[pick["creator"]] == 1
    assert all(c["creator"] not in counts for c in original[1:])
    assert set(completed["excluded_creators"]) == {c["creator"] for c in original[1:]}
    for bad in [{"selected_creators": []}, {"selected_creators": [pick, pick]},
                {"budget": 1000}, {"selected_creators": [dict(pick, post_count=4)]}]:
        assert client.post(url + "/plan", json=request | bad).status_code == 400
    assert client.get(url).json()["plan"] == completed
    listing = "/api/campaigns?summary=true&limit=1"
    row, = client.get(listing).json()["campaigns"]
    assert row["id"] == first["id"] and row["status"] == "planned"
    assert "plan" not in row and "analysis" not in row
    assert client.get(listing + "&offset=1").json()["campaigns"][0]["id"] == second["id"]
    restored = client.post(url + "/plan", json={
        "selected_creators": [original[1]], "fill_remaining": True,
    }).json()
    assert original[1]["creator"] not in restored["excluded_creators"]
    assert any(c["creator"] == original[1]["creator"] for c in restored["plan"])


def test_saved_models(client):
    registry = get_model_registry()
    registry.load_all()
    health = client.get("/api/health").json()
    assert all(a["available"] for a in health["agents"].values()), health
    assert client.get("/api/trends").json()["total_topics"] == 50
    assert client.post("/api/agents/trends", json={"query": "fitness"}).json()["topics"]
    # Numerical sanity check at the fitted scaler center, never a creator estimate.
    history = [{"features": registry.influencer_intel.mean.tolist()}] * 10
    for path in ("/agents/influencer-intel", "/influencer/predict"):
        output = client.post("/api" + path, json={"history": history}).json()
        assert math.isfinite(output["predicted_relative_performance"])
        assert output["estimated_likes"] is None
    for path in ("/agents/audit", "/auditor/score"):
        audit = client.post("/api" + path, json={
            "post": {"likes": 4500, "comments": 120, "historical_median_likes": 1200,
                     "historical_median_comments": 35},
            "captions": ["Healthy protein smoothie recipe for college mornings!"],
            "campaign_brief": "Healthy food for students",
        }).json()
        assert math.isfinite(audit["anomaly"]["anomaly_score"])
        assert math.isfinite(audit["relevance"]["creator_relevance"])


@pytest.mark.skipif(os.getenv("TEST_OLLAMA") != "1", reason="Requires private Qwen server")
def test_live_conversation(client, tmp_path):
    from src.api.dependencies import get_orchestrator, get_ollama_client
    from src.conversational_agent.orchestrator import ConversationalOrchestrator
    from src.conversational_agent.tools import ToolExecutor

    repo = app.dependency_overrides[get_repository]()
    tools = ToolExecutor(get_model_registry(), repo, tmp_path)
    agent = ConversationalOrchestrator(get_ollama_client(), tools, repo)
    app.dependency_overrides[get_orchestrator] = lambda: agent
    first = client.post("/api/chat", json={
        "message": "Generate a campaign plan now for healthy food awareness among university students with INR 500000. Use the saved creator pool."
    }).json()
    print(first.get("assistant_message", first.get("detail")))
    assert first["updated_campaign"]["plan"]["valid"]
    assert "Budget ₹5,00,000" in first["assistant_message"]
    assert first["updated_campaign"]["budget"] == 500000
    conv = first["conversation_id"]
    name = first["updated_campaign"]["plan"]["plan"][0]["creator"]
    second = client.post("/api/chat", json={
        "message": f"Remove creator {name} from this plan now. Keep the other creators.",
        "conversation_id": conv,
    }).json()
    print(second.get("assistant_message", second.get("detail")))
    assert any(t["tool_name"] == "modify_campaign_plan" and t["ok"] for t in second["tool_activity"])
    changed = second["updated_campaign"]["plan"]
    from src.conversational_agent.replies import inr
    assert f"Allocated {inr(changed['total_spend'])}" in second["assistant_message"]
    assert f"Remaining {inr(changed['remaining_budget'])}" in second["assistant_message"]
    assert name not in {row["creator"] for row in second["updated_campaign"]["plan"]["plan"]}
    assert client.get("/api/conversations").json()["conversations"][0]["id"] == conv
    assert len(client.get("/api/chat/" + conv).json()["messages"]) >= 8
    assert not tools.execute("approve_campaign", {"explicit_confirmation": True}, first["campaign_id"])[0]["ok"]


def test_reallocation_and_stale_review(client, tmp_path):
    from src.conversational_agent.tools import ToolExecutor

    repo = app.dependency_overrides[get_repository]()
    executor = ToolExecutor(get_model_registry(), repo, tmp_path)
    campaign = client.post("/api/campaigns", json={"brief": "Food campaign"}).json()
    cid = campaign["id"]
    url = "/api/campaigns/" + cid
    initial = client.post(url + "/plan", json={}).json()
    name = initial["plan"][0]["creator"]
    revision = client.get(url).json()["updated_at"]
    removed = client.put(url + "/plan", json={"action": "remove_creator", "creator_name": name}).json()
    assert name in removed["excluded_creators"]
    assert client.post(url + "/approve", json={
        "explicit_confirmation": True, "reviewed_at": revision
    }).status_code == 409
    assert not list(tmp_path.glob("approved*.json"))
    bad, _ = executor.execute("generate_campaign_plan", {"budget": 2000000}, cid, "Reallocate the rest")
    assert not bad["ok"]
    recalculated, _ = executor.execute("modify_campaign_plan", {"action": "reallocate_remaining"}, cid)
    assert recalculated["valid"] and name not in {i["creator"] for i in recalculated["plan"]}
    assert name in client.get(url).json()["plan"]["excluded_creators"]
    restored = client.put(url + "/plan", json={"action": "add_creator", "creator_name": name}).json()
    assert name not in restored["excluded_creators"]
    assert client.put(url + "/plan", json={"selected_creators": []}).json()["creator_count"] == 0


def test_caption_scoring(client):
    # Exercise the CSV import with isolated test inputs. These are not real creator captions.
    from src.agents.analysis import read_captions
    from src.conversational_agent.replies import inr
    assert inr(1000000) == "₹10,00,000"
    candidates = client.get("/api/creators?limit=500").json()["creators"]
    names = [c["creator"] for c in candidates if c["price_per_post"] == 5000][:5]
    data = "username,caption\n" + "".join(
        f"@{name},Healthy protein smoothie recipe for college mornings!\n" for name in names
    )
    assert len(read_captions(data, candidates)) == len(names)
    campaign = client.post("/api/campaigns", json={"brief": "Healthy food for students"}).json()
    url = "/api/campaigns/" + campaign["id"]
    for invalid in ["no,header", "username,caption\n,empty"]:
        assert client.post(url + "/analyze", json={"captions_csv": invalid}).status_code == 422
    result = client.post(url + "/analyze", json={"captions_csv": data}).json()
    assert result["brief_scored_count"] == 5
    assert "smoothie" not in json.dumps(result)
    plan = client.post(url + "/plan", json={}).json()
    assert plan["valid"] and {r["creator"] for r in plan["plan"]} == set(names)
    first_score = plan["plan"][0]["relevance_score"]
    assert first_score == result["creators"][0]["brief_relevance"]
    edited = client.put(url + "/plan", json={
        "action": "set_post_count", "creator_name": names[0], "post_count": 1
    }).json()
    assert all(row["relevance_score"] == first_score for row in edited["plan"])
    client.patch(url, json={"brief": "Mountain gear and hiking boots"})
    other = client.post(url + "/analyze", json={"captions_csv": data}).json()
    assert other["creators"][0]["brief_relevance"] < first_score
