import csv
import io
from typing import Any

from src.core.model_loader import ModelRegistry


def read_captions(raw: str, candidates: list[dict]) -> dict[str, list[str]]:
    names = {c["creator"].casefold(): c["creator"] for c in candidates}
    reader = csv.DictReader(io.StringIO(raw.lstrip("\ufeff")), strict=True)
    groups: dict[str, list[str]] = {}
    try:
        fields = {key.strip().lower(): key for key in reader.fieldnames or []}
        user = fields.get("username") or fields.get("creator")
        text = fields.get("caption") or fields.get("caption_text")
        if not user or not text:
            raise ValueError("CSV must contain username and caption columns.")
        for row in reader:
            if None in row or row.get(text) is None:
                raise ValueError(f"Check CSV quoting and columns on line {reader.line_num}.")
            name = names.get((row.get(user) or "").strip().lstrip("@").casefold())
            caption = row[text].strip()
            if name and caption:
                group = groups.setdefault(name, [])
                if len(group) < 10 and caption not in group:
                    group.append(caption)
    except csv.Error as exc:
        raise ValueError(f"Invalid caption CSV on line {reader.line_num}.") from exc
    if not groups:
        raise ValueError("No nonempty captions matched a saved creator username.")
    return groups


def run_analysis(
    brief: str,
    budget: int,
    audience: str,
    objective: str,
    registry: ModelRegistry,
    topic_filter: str | None = None,
    captions_csv: str | None = None,
) -> dict[str, Any]:
    trend_data = registry.trend_scout.get_forecast(limit=50, query=topic_filter or brief)
    candidates = registry.planner.list_candidates(limit=500)
    groups = {}
    sidecar = registry.settings.candidate_pool_path.with_name("creator_captions.csv")
    if captions_csv is None and sidecar.is_file():
        captions_csv = sidecar.read_text(encoding="utf-8-sig")
    if captions_csv is not None:
        groups = read_captions(captions_csv, candidates)
    else:
        for row in candidates:
            raw = row.get("captions") or ""
            values = raw if isinstance(raw, list) else raw.split(" || ")
            captions = [s.strip() for s in values if s.strip()]
            if captions:
                groups[row["creator"]] = captions[:10]

    scores = registry.auditor.score_campaign_captions(brief, groups) if groups else {}
    limitation = registry.planner.sample_limitation_note()
    enriched = []
    for candidate in candidates:
        row = dict(candidate)
        row.pop("captions", None)
        if scores:
            name = row["creator"]
            row["brief_relevance"] = row["relevance_score"] = scores.get(name)
            row["captions_scored"] = len(groups.get(name, []))
        enriched.append(row)
    if scores:
        enriched.sort(key=lambda c: c["brief_relevance"] if c["brief_relevance"] is not None else -2, reverse=True)
        limitation = (
            f"Matched captions for {len(scores)} of {len(candidates)} creators. "
            "Automatic planning uses only these creators. Similarity is the mean across up to 10 captions per creator."
        )
    health = registry.agent_health()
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
        "sample_limitation": limitation,
        "brief_scored_count": len(scores),
        "auditor": {
            "anomaly_available": health["campaign_auditor_anomaly"]["available"],
            "relevance_available": health["campaign_auditor_relevance"]["available"],
            "note": (
                "Anomaly flags indicate unusual engagement patterns, NOT confirmed fraud. "
                "Semantic relevance scores are cosine similarities, NOT probabilities."
            ),
        },
    }
