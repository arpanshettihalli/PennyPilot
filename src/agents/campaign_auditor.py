from __future__ import annotations

from pathlib import Path
from typing import Any
import json
import math

import joblib
import numpy as np
import pandas as pd


class CampaignAuditor:
    """Two independent components:
    1. Isolation Forest engagement-outlier screening (NOT verified fraud detection).
    2. Local Sentence Transformer semantic relevance scoring (similarity signal, NOT probability).
    """

    def __init__(self, model_root: Path):
        self.model_root = Path(model_root)
        self.anomaly_model: Any = None
        self.anomaly_threshold: float | None = None
        self.anomaly_scaler: Any = None
        self.anomaly_mean: np.ndarray | None = None
        self.anomaly_scale: np.ndarray | None = None
        self.anomaly_metadata: dict[str, Any] = {}
        self.anomaly_feature_order: list[str] = []
        self.embedding_model: Any = None
        self.anomaly_error: str | None = None
        self.relevance_error: str | None = None
        self.missing_files: list[str] = []
        self._load()

    def _load(self) -> None:
        self._load_anomaly_model()
        self._load_embedding_model()

    def _load_anomaly_model(self) -> None:
        anomaly_dir = self.model_root / "anomaly"
        model_path = anomaly_dir / "isolation_forest.joblib"
        meta_path = anomaly_dir / "metadata.json"
        if not model_path.is_file():
            self.missing_files.append(str(model_path))
            self.anomaly_error = f"Isolation Forest artifact not found: {model_path}"
            return
        try:
            loaded = joblib.load(model_path)
            if meta_path.is_file():
                self.anomaly_metadata = json.loads(meta_path.read_text(encoding="utf-8"))
            else:
                self.anomaly_metadata = {}

            bundle_features = None
            bundle_threshold = None
            if isinstance(loaded, dict) and "model" in loaded:
                self.anomaly_model = loaded["model"]
                bundle_features = loaded.get("features") or loaded.get("feature_columns")
                bundle_threshold = loaded.get("threshold")
            else:
                self.anomaly_model = loaded

            raw_threshold = (
                bundle_threshold
                if bundle_threshold is not None
                else self.anomaly_metadata.get("threshold")
            )
            if raw_threshold is not None:
                try:
                    self.anomaly_threshold = float(raw_threshold)
                except (TypeError, ValueError):
                    self.anomaly_threshold = None

            scaler_path = anomaly_dir / "scaler.joblib"
            mean_path = anomaly_dir / "scaler_mean.npy"
            scale_path = anomaly_dir / "scaler_scale.npy"
            if scaler_path.is_file():
                self.anomaly_scaler = joblib.load(scaler_path)
            elif mean_path.is_file() and scale_path.is_file():
                self.anomaly_mean = np.load(mean_path, allow_pickle=False).astype(np.float64).reshape(-1)
                self.anomaly_scale = np.load(scale_path, allow_pickle=False).astype(np.float64).reshape(-1)

            columns = (
                bundle_features
                or self.anomaly_metadata.get("feature_columns")
                or self.anomaly_metadata.get("features")
                or self.anomaly_metadata.get("feature_order")
                or getattr(self.anomaly_model, "feature_names_in_", None)
            )
            if columns is not None:
                self.anomaly_feature_order = [str(column) for column in columns]
            if not self.anomaly_feature_order:
                self.anomaly_error = (
                    "Isolation Forest is missing its trained feature order in the joblib bundle or metadata.json."
                )
                return
            if (
                hasattr(self.anomaly_model, "n_features_in_")
                and self.anomaly_model.n_features_in_ != len(self.anomaly_feature_order)
            ):
                self.anomaly_feature_order = []
                self.anomaly_error = "Isolation Forest metadata feature count does not match the saved model."
        except Exception as exc:
            self.anomaly_model = None
            self.anomaly_feature_order = []
            self.anomaly_error = f"Isolation Forest could not load: {exc}"

    def _load_embedding_model(self) -> None:
        local_model = self.model_root / "sentence_transformer"
        if not local_model.is_dir():
            self.missing_files.append(str(local_model))
            self.relevance_error = f"Local Sentence Transformer directory not found: {local_model}"
            return
        try:
            from sentence_transformers import SentenceTransformer

            self.embedding_model = SentenceTransformer(
                str(local_model),
                device="cpu",
                local_files_only=True,
            )
        except Exception as exc:
            self.embedding_model = None
            self.relevance_error = f"Local Sentence Transformer could not load: {exc}"

    @property
    def anomaly_available(self) -> bool:
        return self.anomaly_model is not None and bool(self.anomaly_feature_order)

    @property
    def relevance_available(self) -> bool:
        return self.embedding_model is not None

    def anomaly_health(self) -> dict[str, Any]:
        return {
            "status": "available" if self.anomaly_available else "unavailable",
            "available": self.anomaly_available,
            "model_path": str(self.model_root / "anomaly" / "isolation_forest.joblib"),
            "feature_order": self.anomaly_feature_order if self.anomaly_available else None,
            "detail": self.anomaly_error,
        }

    def relevance_health(self) -> dict[str, Any]:
        return {
            "status": "available" if self.relevance_available else "unavailable",
            "available": self.relevance_available,
            "model_path": str(self.model_root / "sentence_transformer"),
            "detail": self.relevance_error,
        }

    @staticmethod
    def _features(post: dict[str, Any]) -> dict[str, float]:
        likes = max(0.0, float(post.get("likes", 0) or 0))
        comments = max(0.0, float(post.get("comments", 0) or 0))
        usual_likes = max(
            0.0,
            float(post.get("historical_median_likes", post.get("usual_median_likes", 0)) or 0),
        )
        usual_comments = max(0.0, float(post.get("historical_median_comments", 0) or 0))
        deviation = math.log1p(likes) - math.log1p(usual_likes)
        comment_deviation = math.log1p(comments) - math.log1p(usual_comments)
        comment_like_ratio = (comments + 1.0) / (likes + 1.0)
        like_comment_ratio = (likes + 1.0) / (comments + 1.0)
        base = {
            "log_likes": math.log1p(likes),
            "log_comments": math.log1p(comments),
            "log_historical_likes": math.log1p(usual_likes),
            "log_historical_comments": math.log1p(usual_comments),
            "log_historical_median_likes": math.log1p(usual_likes),
            "log_historical_median_comments": math.log1p(usual_comments),
            "like_deviation": deviation,
            "comment_deviation": comment_deviation,
            "performance_deviation": deviation,
            "relative_like_deviation": deviation,
            "comment_like_ratio": comment_like_ratio,
            "log_comment_like_ratio": math.log(max(comment_like_ratio, 1e-12)),
            "log_like_comment_ratio": math.log(max(like_comment_ratio, 1e-12)),
            "comment_to_like_ratio": comment_like_ratio,
            "like_to_comment_ratio": like_comment_ratio,
            "likes": likes,
            "comments": comments,
            "historical_median_likes": usual_likes,
            "historical_median_comments": usual_comments,
        }
        # Allow callers to supply precomputed exact metadata columns directly.
        for key, value in post.items():
            if key not in base and isinstance(value, (int, float)) and math.isfinite(float(value)):
                base[key] = float(value)
        return base

    @staticmethod
    def _explain_indicators(post: dict[str, Any], flagged: bool, score: float) -> list[str]:
        reasons: list[str] = []
        likes = max(0.0, float(post.get("likes", 0) or 0))
        comments = max(0.0, float(post.get("comments", 0) or 0))
        usual_likes = max(
            0.0,
            float(post.get("historical_median_likes", post.get("usual_median_likes", 0)) or 0),
        )
        if usual_likes > 0:
            ratio_vs_median = likes / usual_likes
            if ratio_vs_median >= 3.0:
                reasons.append(
                    f"Likes ({likes:,.0f}) are {ratio_vs_median:.1f}x the historical median ({usual_likes:,.0f})."
                )
            elif ratio_vs_median <= 0.25:
                reasons.append(
                    f"Likes ({likes:,.0f}) are well below the historical median ({usual_likes:,.0f})."
                )
        if likes > 0:
            comment_rate = comments / likes
            if comment_rate > 0.12:
                reasons.append(f"Unusually high comment-to-like ratio ({comment_rate:.3f}).")
            elif comment_rate < 0.001 and likes >= 5_000:
                reasons.append(f"Very low comment-to-like ratio ({comment_rate:.4f}) relative to high likes.")
        if not reasons:
            if flagged:
                reasons.append(
                    f"Combined engagement feature pattern falls outside the main training distribution (score={score:.4f})."
                )
            else:
                reasons.append("Engagement indicators fall within the typical training distribution.")
        return reasons

    def score_anomaly(self, post: dict[str, Any]) -> dict[str, Any]:
        if not self.anomaly_available:
            return {
                "available": False,
                "anomaly_flag": None,
                "flagged_as_outlier": None,
                "anomaly_score": None,
                "outlier_score": None,
                "risk_summary": "unavailable",
                "indicators": [],
                "warning": self.anomaly_error or "Isolation Forest anomaly model is not available.",
            }
        for key in ("likes", "comments", "historical_median_likes", "historical_median_comments"):
            raw = post.get(key)
            if key == "historical_median_likes" and raw is None:
                raw = post.get("usual_median_likes")
            if raw is None or not isinstance(raw, (int, float)) or not math.isfinite(raw) or raw < 0:
                raise ValueError(f"Provide a nonnegative numeric value for {key}.")
        features = self._features(post)
        missing = [column for column in self.anomaly_feature_order if column not in features]
        if missing:
            raise ValueError(f"Post is missing required Isolation Forest feature(s): {', '.join(missing)}")
        vector = [features[column] for column in self.anomaly_feature_order]
        x = np.asarray(vector, dtype=np.float64).reshape(1, -1)
        if self.anomaly_scaler is not None:
            x = self.anomaly_scaler.transform(x)
        elif self.anomaly_mean is not None and self.anomaly_scale is not None:
            if self.anomaly_mean.size == x.shape[1] and self.anomaly_scale.size == x.shape[1]:
                safe_scale = np.where(self.anomaly_scale == 0, 1.0, self.anomaly_scale)
                x = (x - self.anomaly_mean) / safe_scale

        if hasattr(self.anomaly_model, "feature_names_in_"):
            model_input: Any = pd.DataFrame(x, columns=self.anomaly_feature_order)
        else:
            model_input = x
        prediction = int(self.anomaly_model.predict(model_input)[0])
        decision = float(self.anomaly_model.decision_function(model_input)[0])
        flagged = (
            decision < self.anomaly_threshold
            if self.anomaly_threshold is not None
            else prediction == -1
        )
        indicators = self._explain_indicators(post, flagged, decision)
        if flagged:
            risk_summary = "elevated_outlier_signal — manual review recommended (not confirmed fraud)"
        elif self.anomaly_threshold is not None and decision < self.anomaly_threshold + 0.05:
            risk_summary = "borderline_engagement_pattern — monitor during review"
        elif decision < 0.05:
            risk_summary = "borderline_engagement_pattern — monitor during review"
        else:
            risk_summary = "typical_engagement_pattern — no outlier flag raised"
        return {
            "available": True,
            "anomaly_flag": flagged,
            "flagged_as_outlier": flagged,  # backward-compatibility alias
            "anomaly_score": round(decision, 5),
            "outlier_score": round(decision, 5),  # backward-compatibility alias
            "threshold": round(self.anomaly_threshold, 5) if self.anomaly_threshold is not None else None,
            "indicators": indicators,
            "risk_summary": risk_summary,
            "explanation": (
                "Isolation Forest decision_function score: lower (especially negative) values indicate "
                "more unusual engagement patterns relative to the training distribution."
            ),
            "warning": (
                "An anomaly flag is NOT confirmed fraud or proof of inauthentic engagement. "
                "The training dataset does not contain verified fraud labels."
            ),
        }

    def score_campaign_captions(self, brief: str, groups: dict[str, list[str]]) -> dict[str, float]:
        """Use the same normalized MiniLM cosine mean as the individual audit, in batches."""
        if not self.relevance_available:
            raise ValueError(self.relevance_error or "Caption scoring is unavailable.")
        texts = [brief] + [text for group in groups.values() for text in group]
        embeddings = self.embedding_model.encode(
            texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False,
        )
        similarities = np.asarray(embeddings[1:]) @ np.asarray(embeddings[0])
        scores = {}
        start = 0
        for name, captions in groups.items():
            end = start + len(captions)
            scores[name] = round(float(np.mean(similarities[start:end])), 4)
            start = end
        return scores

    def score_relevance(self, campaign_brief: str, captions: list[str]) -> dict[str, Any]:
        cleaned = [str(c).strip() for c in captions if str(c).strip()]
        if not self.relevance_available:
            return {
                "available": False,
                "similarity": None,
                "creator_relevance": None,
                "caption_scores": [],
                "relevant_examples": [],
                "warning": self.relevance_error or "Local Sentence Transformer is not available.",
            }
        if not campaign_brief.strip() or not cleaned:
            return {
                "available": True,
                "similarity": None,
                "creator_relevance": None,
                "best_caption_similarity": None,
                "captions_scored": 0,
                "caption_scores": [],
                "relevant_examples": [],
                "explanation": "Provide both a campaign brief and at least one caption to compute semantic similarity.",
            }
        embeddings = self.embedding_model.encode(
            [campaign_brief] + cleaned,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        brief_vec = np.asarray(embeddings[0], dtype=np.float32)
        cap_vecs = np.asarray(embeddings[1:], dtype=np.float32)
        sims = cap_vecs @ brief_vec
        caption_scores = [
            {"caption": cap[:300], "cosine_similarity": round(float(score), 4)}
            for cap, score in zip(cleaned, sims)
        ]
        sorted_examples = sorted(caption_scores, key=lambda item: item["cosine_similarity"], reverse=True)
        mean_sim = float(np.mean(sims))
        max_sim = float(np.max(sims))
        return {
            "available": True,
            "similarity": round(mean_sim, 4),
            "creator_relevance": round(mean_sim, 4),
            "best_caption_similarity": round(max_sim, 4),
            "captions_scored": len(cleaned),
            "caption_scores": caption_scores,
            "relevant_examples": sorted_examples[:3],
            "explanation": (
                "Cosine similarity between the local all-MiniLM-L6-v2 embeddings of the campaign brief "
                "and creator captions. Higher values indicate stronger textual alignment."
            ),
            "warning": (
                "Cosine similarity is a ranking/relevance signal, NOT a probability or guaranteed suitability score."
            ),
        }

    def audit_creator(
        self,
        campaign_brief: str,
        post: dict[str, Any],
        captions: list[str],
        creator_name: str | None = None,
    ) -> dict[str, Any]:
        anomaly = self.score_anomaly(post) if post else {
            "available": False,
            "anomaly_flag": None,
            "anomaly_score": None,
            "risk_summary": "no_post_metrics_supplied",
            "warning": self.anomaly_error or "Provide post metrics to check engagement.",
        }
        relevance = self.score_relevance(campaign_brief, captions)
        signals: list[str] = []
        if anomaly.get("available"):
            if anomaly.get("anomaly_flag"):
                signals.append("Unusual engagement outlier flagged (requires human review; not confirmed fraud).")
            else:
                signals.append("No engagement outlier flag raised on supplied post metrics.")
        if relevance.get("available") and relevance.get("creator_relevance") is not None:
            sim = float(relevance["creator_relevance"])
            if sim >= 0.45:
                signals.append(f"Strong textual alignment with brief (mean cosine similarity: {sim:.3f}).")
            elif sim >= 0.25:
                signals.append(f"Moderate textual alignment with brief (mean cosine similarity: {sim:.3f}).")
            else:
                signals.append(f"Low textual alignment with brief (mean cosine similarity: {sim:.3f}).")
        if not signals:
            signals.append("Audit components are unavailable or missing input data; see warnings.")
        return {
            "creator": creator_name,
            "anomaly": anomaly,
            "relevance": relevance,
            "combined_assessment": " ".join(signals),
            "disclaimer": (
                "Audit combines independent outlier-screening and semantic-similarity signals. "
                "Outliers are never confirmed fraud; cosine similarity is never a probability."
            ),
        }
