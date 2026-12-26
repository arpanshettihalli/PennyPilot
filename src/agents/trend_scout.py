from __future__ import annotations

from pathlib import Path
from typing import Any
import json
import re

import pandas as pd


class TrendScout:
    """Serves the saved historical Trend Scout taxonomy, penetration metrics, and 4-week forecast.

    IMPORTANT: The historical dataset ends in May 2019, and forecasting was conservatively
    cut off around March 25, 2019 due to collection-quality deterioration. Forecasts cover
    April 2019 — they are NOT live 2026 trends.
    """

    DEFAULT_DATA_PERIOD = "Historical dataset ending May 2019 (forecast cutoff: ~March 25, 2019)"
    DEFAULT_FORECAST_PERIOD = "April 2019 (4-week forecast following March 25, 2019 cutoff)"
    DEFAULT_WARNING = (
        "Historical data only: dataset ends in May 2019 and forecasting was cut off around "
        "March 25, 2019 due to collection-quality deterioration. Forecasts describe April 2019 "
        "activity and must NOT be treated as live 2026 social media trends."
    )
    BASELINE_METHODS = [
        "last_week_baseline",
        "moving_average",
        "seasonal_naive",
        "damped_trend",
    ]

    def __init__(self, model_root: Path):
        self.model_root = Path(model_root)
        self.forecast_path = self.model_root / "forecast" / "next_four_week_forecast.csv"
        self.weekly_path = self.model_root / "forecast" / "next_four_weekly_forecasts.csv"
        self.taxonomy_path = self.model_root / "topic_taxonomy.json"
        self.metadata_path = self.model_root / "forecast" / "metadata.json"
        self.metadata: dict[str, Any] = {}
        self.taxonomy: dict[str, Any] = {}
        self.error: str | None = None
        self._load_metadata()

    def _load_metadata(self) -> None:
        if self.metadata_path.is_file():
            try:
                self.metadata = json.loads(self.metadata_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                self.error = f"Trend Scout metadata could not be read: {exc}"
        if self.taxonomy_path.is_file():
            try:
                self.taxonomy = json.loads(self.taxonomy_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                self.taxonomy = {}

    @property
    def available(self) -> bool:
        return self.forecast_path.is_file() and self.error is None

    def health_status(self) -> dict[str, Any]:
        missing = [
            str(p)
            for p in (self.forecast_path, self.weekly_path, self.taxonomy_path)
            if not p.is_file()
        ]
        if self.available and not missing:
            status = "available"
        elif self.available:
            status = "degraded"
        else:
            status = "unavailable"
        return {
            "status": status,
            "available": self.available,
            "forecast_path": str(self.forecast_path),
            "taxonomy_loaded": bool(self.taxonomy),
            "weekly_forecasts_present": self.weekly_path.is_file(),
            "missing_files": missing,
            "data_period": self.metadata.get("data_period", self.DEFAULT_DATA_PERIOD),
            "forecast_period": self.metadata.get("forecast_period", self.DEFAULT_FORECAST_PERIOD),
            "detail": self.error or (
                None if self.available else f"Saved forecast CSV not found: {self.forecast_path}"
            ),
        }

    @staticmethod
    def _records(path: Path, limit: int = 100) -> list[dict[str, Any]]:
        if not path.is_file():
            return []
        frame = pd.read_csv(path)
        frame = frame.astype(object).where(pd.notna(frame), None)
        return frame.head(limit).to_dict(orient="records")

    def _match_topics(self, records: list[dict[str, Any]], query: str) -> list[dict[str, Any]]:
        tokens = {tok for tok in re.findall(r"[a-z0-9]+", query.lower()) if len(tok) >= 3}
        if not tokens:
            return records
        # Build keyword lookup from taxonomy if present
        tax_keywords: dict[str, set[str]] = {}
        if isinstance(self.taxonomy, dict):
            topics_obj = self.taxonomy.get("topics", self.taxonomy)
            if isinstance(topics_obj, dict):
                for topic_name, kw_val in topics_obj.items():
                    if isinstance(kw_val, list):
                        tax_keywords[topic_name.lower()] = {str(k).lower() for k in kw_val}
                    elif isinstance(kw_val, dict):
                        kws = kw_val.get("keywords") or []
                        tax_keywords[topic_name.lower()] = {str(k).lower() for k in kws}

        scored: list[tuple[int, int, dict[str, Any]]] = []
        for idx, row in enumerate(records):
            topic_name = str(
                row.get("topic") or row.get("topic_name") or row.get("category") or row.get("name") or ""
            ).lower()
            kw_set = tax_keywords.get(topic_name, set())
            haystack = set(re.findall(r"[a-z0-9]+", topic_name)) | kw_set
            overlap = len(tokens & haystack)
            if overlap == 0:
                # Partial substring match for multi-word queries
                overlap = sum(1 for tok in tokens if tok in topic_name or any(tok in k for k in kw_set))
            if overlap > 0:
                enriched = dict(row)
                enriched["query_match_score"] = overlap
                scored.append((overlap, -idx, enriched))
        if not scored:
            return records
        scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
        return [item[2] for item in scored]

    def get_forecast(self, limit: int = 50, query: str | None = None) -> dict[str, Any]:
        if self.error:
            return {
                "available": False,
                "topics": [],
                "weekly_forecasts": [],
                "data_period": self.DEFAULT_DATA_PERIOD,
                "forecast_period": self.DEFAULT_FORECAST_PERIOD,
                "data_freshness_warning": self.DEFAULT_WARNING,
                "detail": self.error,
            }
        if not self.forecast_path.is_file():
            return {
                "available": False,
                "topics": [],
                "weekly_forecasts": [],
                "data_period": self.DEFAULT_DATA_PERIOD,
                "forecast_period": self.DEFAULT_FORECAST_PERIOD,
                "baseline_methods": self.BASELINE_METHODS,
                "detail": f"Saved forecast not found: {self.forecast_path}. Place your Google Drive artifact here.",
                "data_freshness_warning": (
                    "No saved forecast artifact is installed; no trend predictions are fabricated."
                ),
            }
        try:
            records = self._records(self.forecast_path, 200)
            weekly = self._records(self.weekly_path, 250)
        except (OSError, pd.errors.ParserError, UnicodeDecodeError) as exc:
            return {
                "available": False,
                "topics": [],
                "weekly_forecasts": [],
                "data_period": self.DEFAULT_DATA_PERIOD,
                "forecast_period": self.DEFAULT_FORECAST_PERIOD,
                "detail": f"Saved Trend Scout forecast could not be read: {exc}",
            }

        matched = self._match_topics(records, query) if query else records
        return {
            "available": bool(records),
            "total_topics": len(records),
            "matched_query": query or None,
            "topics": matched[: max(1, min(limit, 200))],
            "weekly_forecasts": weekly,
            "taxonomy_available": bool(self.taxonomy),
            "baseline_methods": self.metadata.get("baseline_methods", self.BASELINE_METHODS),
            "metadata": self.metadata,
            "forecast_period": self.metadata.get("forecast_period", self.DEFAULT_FORECAST_PERIOD),
            "data_period": self.metadata.get("data_period", self.DEFAULT_DATA_PERIOD),
            "ranking_note": self.metadata.get(
                "ranking_note",
                "Topics are loaded directly from the saved historical forecast; no fresh predictions are generated.",
            ),
            "data_freshness_warning": self.DEFAULT_WARNING,
        }
