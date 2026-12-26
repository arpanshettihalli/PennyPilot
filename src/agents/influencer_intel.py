from __future__ import annotations

from pathlib import Path
from typing import Any
import json
import math

import numpy as np
import torch
from torch import nn


class GRURegressor(nn.Module):
    """Architecture used by PennyPilot E7: 8 features, 2-layer GRU, hidden size 64, dropout 0.2 (~39,233 params)."""

    def __init__(
        self,
        input_size: int = 8,
        hidden_size: int = 64,
        num_layers: int = 2,
        dropout: float = 0.2,
    ):
        super().__init__()
        self.gru = nn.GRU(
            input_size=input_size,
            hidden_size=hidden_size,
            num_layers=num_layers,
            batch_first=True,
            dropout=dropout if num_layers > 1 else 0.0,
        )
        self.dropout = nn.Dropout(dropout)
        self.fc = nn.Linear(hidden_size, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        sequence_output, _ = self.gru(x)
        last_hidden = self.dropout(sequence_output[:, -1, :])
        return self.fc(last_hidden).squeeze(-1)


class InfluencerIntel:
    """Loads and serves the pre-trained PyTorch GRU regression model (never retrains)."""

    SEQUENCE_LENGTH = 10
    FEATURE_COUNT = 8
    EXPECTED_PARAMETERS = 39_233

    def __init__(self, model_dir: Path):
        self.model_dir = Path(model_dir)
        self.model: GRURegressor | None = None
        self.mean: np.ndarray | None = None
        self.scale: np.ndarray | None = None
        self.metadata: dict[str, Any] = {}
        self.feature_order: list[str] = []
        self.categorical_mappings: dict[str, dict[str, float]] = {}
        self.missing_files: list[str] = []
        self.error: str | None = None
        self.parameter_count: int = 0
        self.device = self._select_device()
        self._load()

    @staticmethod
    def _select_device() -> torch.device:
        """Pick CUDA only if the GPU actually supports kernels in this PyTorch build; else CPU."""
        if not torch.cuda.is_available():
            return torch.device("cpu")
        try:
            probe = torch.zeros(1, device="cuda")
            _ = (probe + 1.0).item()
            return torch.device("cuda")
        except Exception:
            return torch.device("cpu")

    @property
    def available(self) -> bool:
        return (
            self.model is not None
            and self.mean is not None
            and self.scale is not None
            and len(self.feature_order) == self.FEATURE_COUNT
        )

    def health_status(self) -> dict[str, Any]:
        status = "available" if self.available else "unavailable"
        info: dict[str, Any] = {
            "status": status,
            "available": self.available,
            "model_dir": str(self.model_dir),
            "device": str(self.device),
            "architecture": "2-layer GRU (hidden=64, dropout=0.2, seq_len=10, features=8)",
        }
        if self.available:
            info["parameter_count"] = self.parameter_count
            info["feature_order"] = self.feature_order
            if self.metadata.get("validation_metrics"):
                info["validation_metrics"] = self.metadata["validation_metrics"]
            elif any(k in self.metadata for k in ("mae", "rmse", "correlation")):
                info["validation_metrics"] = {
                    k: self.metadata[k]
                    for k in ("mae", "rmse", "correlation", "val_mae", "val_rmse", "val_corr")
                    if k in self.metadata
                }
        else:
            info["detail"] = self.error
            info["missing_files"] = self.missing_files
        return info

    def _load(self) -> None:
        try:
            weight_path = self.model_dir / "best_gru_model.pth"
            mean_path = self.model_dir / "scaler_mean.npy"
            scale_path = self.model_dir / "scaler_scale.npy"
            meta_path = self.model_dir / "metadata.json"
            self.missing_files = [
                str(path) for path in (weight_path, mean_path, scale_path, meta_path) if not path.is_file()
            ]
            if self.missing_files:
                missing_names = ", ".join(Path(p).name for p in self.missing_files)
                raise FileNotFoundError(f"Required GRU artifacts missing: {missing_names}")

            self.metadata = json.loads(meta_path.read_text(encoding="utf-8"))
            feature_order = (
                self.metadata.get("sequence_features")
                or self.metadata.get("feature_order")
                or self.metadata.get("feature_columns")
                or self.metadata.get("features")
            )
            if not isinstance(feature_order, list) or len(feature_order) != self.FEATURE_COUNT:
                raise ValueError(
                    "GRU metadata.json must define the exact 8-feature order in "
                    "'sequence_features', 'feature_order', or 'feature_columns'."
                )
            self.feature_order = [str(feature) for feature in feature_order]

            raw_cat = self.metadata.get("categorical_mappings") or self.metadata.get("category_encodings") or {}
            if isinstance(raw_cat, dict):
                self.categorical_mappings = {
                    str(col): {str(k).lower(): float(v) for k, v in mapping.items()}
                    for col, mapping in raw_cat.items()
                    if isinstance(mapping, dict)
                }

            self.mean = np.load(mean_path, allow_pickle=False).astype(np.float32).reshape(-1)
            self.scale = np.load(scale_path, allow_pickle=False).astype(np.float32).reshape(-1)
            if self.mean.size != self.FEATURE_COUNT or self.scale.size != self.FEATURE_COUNT:
                raise ValueError("Expected exactly 8 scaler values (mean and scale) for GRU input features.")
            if not np.isfinite(self.mean).all() or not np.isfinite(self.scale).all() or np.any(self.scale == 0):
                raise ValueError("GRU scaler values must be finite and scale entries must be non-zero.")

            checkpoint = torch.load(weight_path, map_location=self.device, weights_only=True)
            if isinstance(checkpoint, dict):
                for key in ("state_dict", "model_state_dict"):
                    if key in checkpoint and isinstance(checkpoint[key], dict):
                        checkpoint = checkpoint[key]
                        break
            if not isinstance(checkpoint, dict):
                raise ValueError("GRU checkpoint does not contain a valid PyTorch state dictionary.")

            hidden_size = int(self.metadata.get("hidden_size", 64))
            num_layers = int(self.metadata.get("num_layers", 2))
            dropout = float(self.metadata.get("dropout", 0.2))
            model = GRURegressor(
                input_size=self.FEATURE_COUNT,
                hidden_size=hidden_size,
                num_layers=num_layers,
                dropout=dropout,
            )
            model.load_state_dict(checkpoint)
            model.to(self.device).eval()
            self.model = model
            self.parameter_count = sum(p.numel() for p in model.parameters() if p.requires_grad)
            self.error = None
        except Exception as exc:
            self.model = None
            self.mean = None
            self.scale = None
            self.feature_order = []
            self.parameter_count = 0
            self.error = f"GRU unavailable: {exc}"

    def _encode_value(self, feature_name: str, value: Any, col_index: int) -> tuple[float, bool]:
        """Convert a feature value to float using metadata categorical mappings when applicable."""
        imputed = False
        if value is None or (isinstance(value, str) and not value.strip()):
            assert self.mean is not None
            return float(self.mean[col_index]), True

        if isinstance(value, bool):
            return float(int(value)), False

        if isinstance(value, (int, float)):
            num = float(value)
            if not math.isfinite(num):
                assert self.mean is not None
                return float(self.mean[col_index]), True
            return num, False

        if isinstance(value, str):
            mapping = self.categorical_mappings.get(feature_name)
            if mapping is not None:
                key = value.strip().lower()
                if key in mapping:
                    return mapping[key], False
                unknown_val = mapping.get("__unknown__", mapping.get("unknown"))
                if unknown_val is not None:
                    return float(unknown_val), True
            try:
                num = float(value)
            except ValueError as exc:
                raise ValueError(
                    f"Feature '{feature_name}' received non-numeric value '{value}' without a metadata encoding."
                ) from exc
            if not math.isfinite(num):
                assert self.mean is not None
                return float(self.mean[col_index]), True
            return num, imputed

        raise ValueError(f"Unsupported value type for feature '{feature_name}': {type(value).__name__}")

    def _row_features(self, row: dict[str, Any]) -> tuple[list[float], int]:
        values = row.get("features", row)
        imputed_count = 0
        result: list[float] = []
        if isinstance(values, dict):
            missing = [f for f in self.feature_order if f not in values]
            if missing and not self.metadata.get("allow_missing_feature_imputation", False):
                raise ValueError(f"Post is missing required model features: {', '.join(missing)}")
            for idx, feature in enumerate(self.feature_order):
                if feature not in values:
                    assert self.mean is not None
                    result.append(float(self.mean[idx]))
                    imputed_count += 1
                else:
                    val, was_imputed = self._encode_value(feature, values[feature], idx)
                    result.append(val)
                    imputed_count += int(was_imputed)
        elif isinstance(values, list) and len(values) == self.FEATURE_COUNT:
            for idx, raw_val in enumerate(values):
                val, was_imputed = self._encode_value(self.feature_order[idx], raw_val, idx)
                result.append(val)
                imputed_count += int(was_imputed)
        else:
            raise ValueError(
                f"Each post must provide a dict containing the 8 model features ({', '.join(self.feature_order)}) "
                "or an 8-value numeric 'features' list."
            )
        return result, imputed_count

    @staticmethod
    def _sort_chronologically(history: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], bool]:
        for key in ("timestamp", "posted_at", "date", "created_at"):
            if all(isinstance(r, dict) and r.get(key) is not None for r in history):
                try:
                    return sorted(history, key=lambda r: str(r[key])), True
                except Exception:
                    return history, False
        return history, False

    def _has_valid_calibration(self) -> dict[str, Any] | None:
        cal = self.metadata.get("calibration")
        if isinstance(cal, dict) and cal.get("method") and cal.get("parameters"):
            return cal
        return None

    @torch.inference_mode()
    def predict_from_history(
        self,
        history: list[dict[str, Any]],
        usual_median_likes: float | None = None,
        creator_name: str | None = None,
        seen_creator: bool | None = None,
    ) -> dict[str, Any]:
        if not self.available:
            raise RuntimeError(self.error or "GRU model is not available")

        warnings: list[str] = []
        history_len = len(history)
        if history_len < self.SEQUENCE_LENGTH:
            return {
                "available": True,
                "creator": creator_name,
                "scenario": "insufficient_history",
                "cold_start": True,
                "history_posts_provided": history_len,
                "history_posts_required": self.SEQUENCE_LENGTH,
                "predicted_relative_performance": None,
                "estimated_likes": None,
                "expected_likes": None,
                "usual_median_likes": usual_median_likes,
                "warnings": [
                    f"Insufficient history: {history_len} post(s) provided, but the GRU requires "
                    f"{self.SEQUENCE_LENGTH} chronological posts. No prediction is fabricated."
                ],
                "interpretation": "Provide at least 10 chronological historical posts to run GRU inference.",
            }

        ordered_history, was_sorted = self._sort_chronologically(history)
        if not was_sorted:
            warnings.append("No shared timestamp field found; assuming posts are already in chronological order.")
        rows = ordered_history[-self.SEQUENCE_LENGTH :]

        matrix: list[list[float]] = []
        total_imputed = 0
        for row in rows:
            feat_vec, imp = self._row_features(row)
            matrix.append(feat_vec)
            total_imputed += imp
        if total_imputed > 0:
            warnings.append(
                f"{total_imputed} missing/non-finite feature value(s) were imputed using the saved scaler mean."
            )

        assert self.mean is not None and self.scale is not None and self.model is not None
        x = np.asarray(matrix, dtype=np.float32)
        x = (x - self.mean) / self.scale
        tensor = torch.from_numpy(x).unsqueeze(0).to(self.device)
        relative_log_performance = float(self.model(tensor).detach().cpu().item())

        has_baseline = usual_median_likes is not None and math.isfinite(float(usual_median_likes)) and float(usual_median_likes) >= 0
        if usual_median_likes is not None and not has_baseline:
            raise ValueError("usual_median_likes must be a finite, non-negative value when provided.")

        baseline: float | None = float(usual_median_likes) if has_baseline else None
        estimated_likes: float | None = None
        if baseline is not None:
            raw_est = math.exp(max(-10.0, min(10.0, relative_log_performance))) * (baseline + 1.0) - 1.0
            estimated_likes = round(max(0.0, raw_est), 2)
        else:
            warnings.append(
                "No valid historical median likes baseline provided (unseen/cold-start creator); "
                "cannot convert relative log performance into estimated likes."
            )

        if seen_creator is False:
            scenario = "unseen_cold_start" if baseline is None else "unseen_with_baseline"
            warnings.append("Creator was flagged as unseen during training; interpret predictions with extra caution.")
        elif baseline is None:
            scenario = "cold_start_no_baseline"
        else:
            scenario = "seen_creator"

        if relative_log_performance > 0.1:
            performance_indicator = "above_historical_baseline"
        elif relative_log_performance < -0.1:
            performance_indicator = "below_historical_baseline"
        else:
            performance_indicator = "near_historical_baseline"

        result: dict[str, Any] = {
            "available": True,
            "creator": creator_name,
            "scenario": scenario,
            "cold_start": scenario != "seen_creator",
            "predicted_relative_performance": round(relative_log_performance, 5),
            "performance_indicator": performance_indicator,
            "estimated_likes": estimated_likes,
            "expected_likes": estimated_likes,  # backward-compatibility alias
            "usual_median_likes": baseline,
            "history_posts_used": self.SEQUENCE_LENGTH,
            "history_posts_provided": history_len,
            "feature_order": self.feature_order,
            "model_parameter_count": self.parameter_count,
            "confidence_interval": None,
            "confidence_interval_note": (
                "No calibrated confidence intervals are exposed because no saved calibration parameters exist."
            ),
            "warnings": warnings,
            "interpretation": (
                "Target is log((likes + 1) / (historical_median_likes + 1)). "
                "This is a directional model estimate, not a guaranteed outcome or calibrated confidence interval."
            ),
        }
        calibration = self._has_valid_calibration()
        if calibration is not None:
            result["calibration_metadata"] = {"method": calibration["method"]}
        return result
