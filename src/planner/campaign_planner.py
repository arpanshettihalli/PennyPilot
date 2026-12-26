from __future__ import annotations

from pathlib import Path
from typing import Any
import json
import math

import pandas as pd

DEFAULT_RATE_CARD: list[tuple[float, int]] = [
    (10_000, 5_000),
    (50_000, 12_000),
    (250_000, 40_000),
    (1_000_000, 120_000),
    (math.inf, 300_000),
]

DEFAULT_CONSTRAINTS = {
    "minimum_distinct_creators": 4,
    "maximum_posts_per_creator": 3,
    "maximum_creators_with_1m_plus_followers": 2,
    "maximum_budget_fraction_per_creator": 0.35,
}


def load_rate_config(rate_card_path: Path | None) -> tuple[list[tuple[float, int]], dict[str, Any]]:
    if rate_card_path is None or not rate_card_path.is_file():
        return DEFAULT_RATE_CARD, dict(DEFAULT_CONSTRAINTS)
    try:
        data = json.loads(rate_card_path.read_text(encoding="utf-8"))
        pricing_rows = data.get("pricing") or []
        rate_card: list[tuple[float, int]] = []
        for entry in pricing_rows:
            upper = entry.get("max_followers_exclusive")
            price = int(entry["price_per_post"])
            rate_card.append((math.inf if upper is None else float(upper), price))
        constraints = {**DEFAULT_CONSTRAINTS, **(data.get("constraints") or {})}
        return (rate_card or DEFAULT_RATE_CARD), constraints
    except Exception:
        return DEFAULT_RATE_CARD, dict(DEFAULT_CONSTRAINTS)


def rate_for_followers(followers: float, rate_card: list[tuple[float, int]] | None = None) -> int:
    card = rate_card or DEFAULT_RATE_CARD
    count = float(followers)
    if not math.isfinite(count) or count < 0:
        raise ValueError("Follower count must be a finite, non-negative number")
    for upper, price in card:
        if count < upper:
            return price
    return card[-1][1]


def _first(row: dict[str, Any], names: list[str], default: Any = None) -> Any:
    for name in names:
        if name not in row:
            continue
        value = row[name]
        if value is None:
            continue
        if not isinstance(value, (list, dict)) and pd.isna(value):
            continue
        return value
    return default


class CampaignPlanner:
    """OR-Tools CP-SAT campaign budget optimizer and constraint validator."""

    def __init__(self, candidate_csv: Path, rate_card_path: Path | None = None):
        self.candidate_csv = Path(candidate_csv)
        self.rate_card_path = Path(rate_card_path) if rate_card_path else None
        self.rate_card, self.constraints_config = load_rate_config(self.rate_card_path)
        self.load_error: str | None = None
        self.raw = pd.DataFrame()
        self.candidates: list[dict[str, Any]] = []
        self._load()

    def _load(self) -> None:
        try:
            if not self.candidate_csv.is_file():
                raise FileNotFoundError(
                    f"Candidate pool CSV not found: {self.candidate_csv}. "
                    "Place your Google Drive candidate_pool.csv here."
                )
            self.raw = pd.read_csv(self.candidate_csv)
            normalized = [
                self._normalize(row, index, self.rate_card)
                for index, row in enumerate(self.raw.to_dict(orient="records"))
            ]
            self.candidates = [c for c in normalized if c["creator"]]
            self.load_error = None
        except (OSError, pd.errors.ParserError, UnicodeDecodeError, ValueError) as exc:
            self.load_error = f"Candidate pool could not be loaded: {exc}"
            self.candidates = []

    @property
    def gru_prediction_count(self) -> int:
        return sum(1 for c in self.candidates if c["predicted_likes"] is not None)

    @property
    def available(self) -> bool:
        return bool(self.candidates)

    def sample_limitation_note(self) -> str:
        total = len(self.candidates)
        with_gru = self.gru_prediction_count
        if total == 0:
            return "No candidate pool CSV is currently loaded; no creators or predictions are fabricated."
        if with_gru < total:
            return (
                f"Candidate pool contains {total} creators; GRU performance predictions are available "
                f"for {with_gru} ({total - with_gru} creators lack predictions and are excluded from "
                "automatic optimization)."
            )
        return f"Candidate pool contains {total} creators; all {with_gru} have saved performance predictions."

    def health_status(self) -> dict[str, Any]:
        try:
            import ortools  # noqa: F401
            ortools_ok = True
        except ImportError:
            ortools_ok = False
        if self.available and ortools_ok:
            status = "available"
        elif ortools_ok:
            status = "unavailable"
        else:
            status = "degraded"
        return {
            "status": status,
            "available": self.available,
            "ortools_available": ortools_ok,
            "candidate_pool_path": str(self.candidate_csv),
            "candidate_count": len(self.candidates),
            "gru_prediction_count": self.gru_prediction_count,
            "constraints": self.constraints_config,
            "sample_limitation": self.sample_limitation_note(),
            "detail": self.load_error,
        }

    @staticmethod
    def _numeric(value: Any, field_name: str) -> float:
        try:
            result = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{field_name} must be numeric") from exc
        if not math.isfinite(result):
            raise ValueError(f"{field_name} must be finite")
        return result

    @classmethod
    def _normalize(
        cls,
        row: dict[str, Any],
        index: int,
        rate_card: list[tuple[float, int]],
    ) -> dict[str, Any]:
        raw_name = _first(
            row,
            ["username", "creator", "handle", "creator_username", "influencer"],
            f"creator_{index + 1}",
        )
        creator = str(raw_name).strip()
        followers = max(
            0.0,
            cls._numeric(
                _first(row, ["creator_followers", "followers", "follower_count"], 0),
                "followers",
            ),
        )
        median_raw = _first(
            row,
            ["historical_median_likes", "usual_median_likes", "median_likes"],
        )
        median_likes = (
            max(0.0, cls._numeric(median_raw, "historical median likes"))
            if median_raw is not None
            else None
        )
        predicted_raw = _first(
            row,
            [
                "predicted_next_post_likes",
                "predicted_likes",
                "expected_likes",
                "estimated_likes",
                "mean_predicted_likes",
            ],
        )
        relative_raw = _first(
            row,
            ["predicted_relative_performance", "relative_performance", "predicted_log_performance"],
        )
        relative = cls._numeric(relative_raw, "relative performance") if relative_raw is not None else None
        predicted_likes = (
            max(0.0, cls._numeric(predicted_raw, "predicted likes"))
            if predicted_raw is not None
            else None
        )
        if predicted_likes is None and median_likes is not None and relative is not None:
            predicted_likes = max(
                0.0,
                (median_likes + 1.0) * math.exp(max(-10.0, min(10.0, relative))) - 1.0,
            )

        relevance_raw = _first(
            row,
            ["relevance_score", "creator_relevance", "top3_mean_relevance", "mean_relevance", "max_relevance"],
        )
        anomaly_raw = _first(row, ["anomaly_rate", "outlier_rate", "anomaly_fraction"])
        anomaly_score_raw = _first(row, ["mean_anomaly_score", "anomaly_score", "outlier_score"])
        relevance = cls._numeric(relevance_raw, "relevance score") if relevance_raw is not None else None
        anomaly = (
            min(1.0, max(0.0, cls._numeric(anomaly_raw, "anomaly rate")))
            if anomaly_raw is not None
            else None
        )
        anomaly_score = (
            cls._numeric(anomaly_score_raw, "anomaly score")
            if anomaly_score_raw is not None
            else None
        )
        # Preserve the original saved optimization objective when present in candidate_pool.csv
        utility_raw = _first(row, ["utility_per_post", "risk_adjusted_likes_per_post"])
        if utility_raw is not None:
            score: float | None = max(0.0, cls._numeric(utility_raw, "utility per post"))
        else:
            score = predicted_likes
            if score is not None and relevance is not None:
                score *= min(1.0, max(0.0, relevance))
            if score is not None and anomaly is not None:
                score *= 1.0 - anomaly
        category = _first(row, ["creator_category", "category", "niche", "price_band"], "Unspecified")
        price_band = _first(row, ["price_band"], None)
        history_count_raw = _first(row, ["history_posts", "post_history_count", "num_posts"])
        history_count = int(cls._numeric(history_count_raw, "history posts")) if history_count_raw is not None else None
        posts_scored_raw = _first(row, ["posts_scored"])
        posts_scored = int(cls._numeric(posts_scored_raw, "posts scored")) if posts_scored_raw is not None else None
        return {
            "creator": creator,
            "followers": int(followers),
            "category": str(category),
            "price_band": str(price_band) if price_band is not None else None,
            "historical_median_likes": round(median_likes, 2) if median_likes is not None else None,
            "predicted_likes": round(predicted_likes, 2) if predicted_likes is not None else None,
            "predicted_relative_performance": round(relative, 5) if relative is not None else None,
            "has_gru_prediction": predicted_likes is not None,
            "history_posts": history_count,
            "posts_scored": posts_scored,
            "relevance_score": round(relevance, 4) if relevance is not None else None,
            "anomaly_rate": round(anomaly, 4) if anomaly is not None else None,
            "anomaly_score": round(anomaly_score, 5) if anomaly_score is not None else None,
            "price_per_post": rate_for_followers(followers, rate_card),
            "score_per_post": round(score, 4) if score is not None else None,
            "captions": _first(row, ["captions", "recent_captions", "caption_samples"], ""),
        }

    def list_candidates(
        self,
        limit: int = 500,
        search: str | None = None,
        category: str | None = None,
        min_relevance: float | None = None,
        max_anomaly_rate: float | None = None,
    ) -> list[dict[str, Any]]:
        items = self.candidates
        if search:
            q = search.strip().lower()
            items = [
                c
                for c in items
                if q in c["creator"].lower()
                or q in c["category"].lower()
                or q in str(c.get("captions") or "").lower()
            ]
        if category and category.lower() not in {"all", "any"}:
            cat_l = category.strip().lower()
            items = [c for c in items if cat_l in c["category"].lower()]
        if min_relevance is not None:
            items = [
                c
                for c in items
                if c.get("relevance_score") is not None and c["relevance_score"] >= min_relevance
            ]
        if max_anomaly_rate is not None:
            items = [
                c
                for c in items
                if c.get("anomaly_rate") is None or c["anomaly_rate"] <= max_anomaly_rate
            ]
        return sorted(
            items,
            key=lambda c: (
                c["score_per_post"] is not None,
                c["score_per_post"] if c["score_per_post"] is not None else 0.0,
            ),
            reverse=True,
        )[: max(1, min(limit, 500))]

    def get_candidate(self, creator_name: str) -> dict[str, Any] | None:
        target = creator_name.strip().lower()
        return next((c for c in self.candidates if c["creator"].lower() == target), None)

    def validate_plan(self, items: list[dict[str, Any]], budget: int) -> dict[str, Any]:
        return self.validate_manual_plan(items, budget, self.constraints_config)

    @staticmethod
    def validate_manual_plan(
        items: list[dict[str, Any]],
        budget: int,
        constraints_cfg: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        cfg = constraints_cfg or DEFAULT_CONSTRAINTS
        min_creators = int(cfg["minimum_distinct_creators"])
        max_posts = int(cfg["maximum_posts_per_creator"])
        max_premium = int(cfg["maximum_creators_with_1m_plus_followers"])
        max_budget_frac = float(cfg["maximum_budget_fraction_per_creator"])
        per_creator_cap = int(budget * max_budget_frac)

        errors: list[str] = []
        names = [str(item["creator"]) for item in items]
        unique_count = len(set(names))
        has_duplicates = len(names) != unique_count
        if has_duplicates:
            errors.append("Each creator may appear only once in the plan.")
        if unique_count < min_creators:
            errors.append(f"At least {min_creators} distinct creators are required (found {unique_count}).")

        bad_posts = [item["creator"] for item in items if not 1 <= int(item.get("post_count", 0)) <= max_posts]
        if bad_posts:
            errors.append(
                f"Each creator must have between 1 and {max_posts} posts (invalid: {', '.join(bad_posts)})."
            )

        premium = sum(1 for item in items if float(item.get("followers", 0)) >= 1_000_000)
        if premium > max_premium:
            errors.append(f"No more than {max_premium} creators may have 1M+ followers (found {premium}).")

        spend = sum(int(item["price_per_post"]) * int(item["post_count"]) for item in items)
        cap_violators = []
        for item in items:
            cost = int(item["price_per_post"]) * int(item["post_count"])
            if cost > per_creator_cap:
                cap_violators.append(f"{item['creator']} (₹{cost:,} > ₹{per_creator_cap:,})")
                errors.append(
                    f"{item['creator']} exceeds the {int(max_budget_frac * 100)}% per-creator budget cap "
                    f"(₹{cost:,} > ₹{per_creator_cap:,})."
                )

        if spend > budget:
            errors.append(f"Total spend (₹{spend:,}) exceeds the campaign budget (₹{budget:,}).")

        checks = [
            {
                "name": "Minimum distinct creators",
                "rule": f">= {min_creators}",
                "actual": unique_count,
                "passed": unique_count >= min_creators and not has_duplicates,
            },
            {
                "name": "Posts per creator",
                "rule": f"1 to {max_posts}",
                "actual": "OK" if not bad_posts else f"Invalid: {', '.join(bad_posts)}",
                "passed": not bad_posts,
            },
            {
                "name": "Per-creator budget cap",
                "rule": f"<= {int(max_budget_frac * 100)}% (₹{per_creator_cap:,})",
                "actual": "OK" if not cap_violators else "; ".join(cap_violators),
                "passed": not cap_violators,
            },
            {
                "name": "Mega-creators (1M+ followers)",
                "rule": f"<= {max_premium}",
                "actual": premium,
                "passed": premium <= max_premium,
            },
            {
                "name": "Total budget",
                "rule": f"<= ₹{budget:,}",
                "actual": f"₹{spend:,}",
                "passed": spend <= budget,
            },
        ]

        return {
            "valid": not errors,
            "errors": errors,
            "checks": checks,
            "total_spend": spend,
            "remaining_budget": budget - spend,
            "premium_creators": premium,
            "per_creator_budget_cap": per_creator_cap,
            "minimum_distinct_creators": min_creators,
            "maximum_posts_per_creator": max_posts,
            "maximum_creators_with_1m_plus_followers": max_premium,
            "maximum_budget_fraction_per_creator": max_budget_frac,
        }

    def _manual_candidate(self, item: dict[str, Any], index: int) -> dict[str, Any]:
        name = str(item.get("creator") or item.get("username") or "").strip()
        if not name:
            raise ValueError(f"Selected creator at position {index + 1} needs a name")
        known = self.get_candidate(name)
        if known is not None:
            candidate = dict(known)
        else:
            if "followers" not in item:
                raise ValueError(f"Follower count is required for manually added creator '{name}'")
            followers = max(0.0, self._numeric(item["followers"], f"{name} followers"))
            candidate = {
                "creator": name,
                "followers": int(followers),
                "category": str(item.get("category") or "Unspecified"),
                "historical_median_likes": None,
                "predicted_likes": None,
                "predicted_relative_performance": None,
                "has_gru_prediction": False,
                "relevance_score": None,
                "anomaly_rate": None,
                "anomaly_score": None,
                "score_per_post": None,
                "captions": "",
            }
        count = int(item.get("post_count", 1))
        candidate["post_count"] = count
        candidate["price_per_post"] = rate_for_followers(candidate["followers"], self.rate_card)
        candidate["selection_reason"] = (
            "Manually selected for review; no saved GRU prediction is available for this creator."
            if candidate["predicted_likes"] is None
            else "Manually selected for review; estimate uses the saved candidate-pool prediction."
        )
        return candidate

    def optimize(
        self,
        budget: int,
        selected_creators: list[dict[str, Any]] | None = None,
        exclude_creators: list[str] | None = None,
        relevance_overrides: dict[str, float] | None = None,
        topic_filter: str | None = None,
    ) -> dict[str, Any]:
        budget = int(budget)
        if budget <= 0:
            raise ValueError("Budget must be positive")
        if selected_creators:
            chosen = [
                self._manual_candidate(item, index)
                for index, item in enumerate(selected_creators)
            ]
            validation = self.validate_manual_plan(chosen, budget, self.constraints_config)
            return self._result(chosen, budget, validation, "MANUAL_REVIEW", [], self.sample_limitation_note())

        excluded_set = {str(n).strip().lower() for n in (exclude_creators or []) if str(n).strip()}
        min_creators = int(self.constraints_config["minimum_distinct_creators"])
        max_posts = int(self.constraints_config["maximum_posts_per_creator"])
        max_premium = int(self.constraints_config["maximum_creators_with_1m_plus_followers"])
        per_creator_cap = int(budget * float(self.constraints_config["maximum_budget_fraction_per_creator"]))

        eligible: list[dict[str, Any]] = []
        rejected: list[dict[str, Any]] = []
        pool = self.list_candidates(500)
        if topic_filter:
            tf = topic_filter.strip().lower()
            filtered = [
                c
                for c in pool
                if tf in c["category"].lower() or tf in str(c.get("captions") or "").lower()
            ]
            if len(filtered) >= min_creators:
                pool = filtered

        for candidate in pool:
            row = dict(candidate)
            if relevance_overrides and row["creator"] in relevance_overrides:
                rel_val = float(relevance_overrides[row["creator"]])
                row["relevance_score"] = round(rel_val, 4)
                if row["predicted_likes"] is not None:
                    score = row["predicted_likes"] * min(1.0, max(0.0, rel_val))
                    if row["anomaly_rate"] is not None:
                        score *= 1.0 - row["anomaly_rate"]
                    row["score_per_post"] = round(score, 4)
            if row["creator"].lower() in excluded_set:
                rejected.append({"creator": row["creator"], "reason": "Excluded by user request."})
                continue
            if row["score_per_post"] is None:
                rejected.append({"creator": row["creator"], "reason": "Missing saved GRU performance prediction."})
                continue
            if row["price_per_post"] > per_creator_cap:
                rejected.append(
                    {
                        "creator": row["creator"],
                        "reason": f"Single post cost (₹{row['price_per_post']:,}) exceeds 35% budget cap (₹{per_creator_cap:,}).",
                    }
                )
                continue
            eligible.append(row)

        if len(eligible) < min_creators:
            detail = self.load_error or (
                f"Only {len(eligible)} eligible creator(s) remain with saved predictions and feasible cost "
                f"(minimum required: {min_creators})."
            )
            raise ValueError(detail)

        try:
            from ortools.sat.python import cp_model
        except ImportError:
            chosen = self._greedy(eligible, budget, self.constraints_config)
            validation = self.validate_manual_plan(chosen, budget, self.constraints_config)
            return self._result(
                chosen,
                budget,
                validation,
                "GREEDY_FALLBACK_OR_TOOLS_MISSING",
                rejected[:25],
                self.sample_limitation_note(),
            )

        model = cp_model.CpModel()
        posts: dict[int, Any] = {}
        selected: dict[int, Any] = {}
        for index, candidate in enumerate(eligible):
            selected[index] = model.NewBoolVar(f"selected_{index}")
            posts[index] = model.NewIntVar(0, max_posts, f"posts_{index}")
            model.Add(posts[index] >= selected[index])
            model.Add(posts[index] <= max_posts * selected[index])
            model.Add(posts[index] * candidate["price_per_post"] <= per_creator_cap)
        model.Add(sum(posts[index] * eligible[index]["price_per_post"] for index in posts) <= budget)
        model.Add(sum(selected.values()) >= min_creators)
        model.Add(
            sum(
                selected[index]
                for index, candidate in enumerate(eligible)
                if candidate["followers"] >= 1_000_000
            )
            <= max_premium
        )
        model.Maximize(
            sum(
                int(round(eligible[index]["score_per_post"] * 100)) * posts[index]
                for index in posts
            )
        )
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 10.0
        solver.parameters.num_search_workers = 8
        status = solver.Solve(model)

        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            status_name = "INFEASIBLE" if status == cp_model.INFEASIBLE else solver.StatusName(status)
            return self._result(
                [],
                budget,
                self.validate_manual_plan([], budget, self.constraints_config),
                status_name,
                rejected[:25],
                self.sample_limitation_note(),
            )

        chosen: list[dict[str, Any]] = []
        chosen_names: set[str] = set()
        for index, candidate in enumerate(eligible):
            count = solver.Value(posts[index])
            if count > 0:
                row = dict(candidate, post_count=count)
                row["selection_reason"] = self._selection_reason(candidate)
                chosen.append(row)
                chosen_names.add(candidate["creator"])

        for candidate in eligible:
            if candidate["creator"] not in chosen_names and len(rejected) < 25:
                rejected.append(
                    {
                        "creator": candidate["creator"],
                        "reason": "Not selected by CP-SAT solver (lower objective value per rupee or cap reached).",
                    }
                )

        validation = self.validate_manual_plan(chosen, budget, self.constraints_config)
        solver_status = "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE"
        objective_val = round(solver.ObjectiveValue() / 100.0, 2)
        result = self._result(
            chosen,
            budget,
            validation,
            solver_status,
            rejected[:25],
            self.sample_limitation_note(),
        )
        result["objective_value"] = objective_val
        return result

    def modify_plan(
        self,
        budget: int,
        current_plan_items: list[dict[str, Any]],
        action: str,
        creator_name: str | None = None,
        post_count: int | None = None,
    ) -> dict[str, Any]:
        """Support explicit plan modification actions (used by UI and conversational agent)."""
        action_norm = action.strip().lower()
        items = [dict(i) for i in current_plan_items]
        notes: list[str] = []

        if action_norm == "remove_highest_anomaly":
            if not items:
                raise ValueError("No current plan exists to remove a creator from.")
            def _anom_key(c: dict[str, Any]) -> tuple[int, float]:
                rate = c.get("anomaly_rate")
                score = c.get("anomaly_score")
                if rate is not None:
                    return (2, float(rate))
                if score is not None:
                    # Lower Isolation Forest decision score = more anomalous
                    return (1, -float(score))
                return (0, 0.0)
            target = max(items, key=_anom_key)
            removed_name = target["creator"]
            items = [i for i in items if i["creator"] != removed_name]
            notes.append(f"Removed '{removed_name}' (highest anomaly indicator in current plan).")
            return self.optimize(budget, selected_creators=items) | {"modification_notes": notes, "removed_creator": removed_name}

        if action_norm == "remove_creator":
            if not creator_name:
                raise ValueError("creator_name is required for remove_creator.")
            target_l = creator_name.strip().lower()
            before = len(items)
            items = [i for i in items if i["creator"].lower() != target_l]
            if len(items) == before:
                raise ValueError(f"Creator '{creator_name}' is not in the current plan.")
            notes.append(f"Removed '{creator_name}' from plan.")
            return self.optimize(budget, selected_creators=items) | {"modification_notes": notes}

        if action_norm == "add_creator":
            if not creator_name:
                raise ValueError("creator_name is required for add_creator.")
            count = int(post_count or 1)
            if any(i["creator"].lower() == creator_name.strip().lower() for i in items):
                raise ValueError(f"Creator '{creator_name}' is already in the plan.")
            items.append({"creator": creator_name, "post_count": count})
            notes.append(f"Added '{creator_name}' with {count} post(s).")
            return self.optimize(budget, selected_creators=items) | {"modification_notes": notes}

        if action_norm == "set_post_count":
            if not creator_name or post_count is None:
                raise ValueError("creator_name and post_count are required for set_post_count.")
            found = False
            for i in items:
                if i["creator"].lower() == creator_name.strip().lower():
                    i["post_count"] = int(post_count)
                    found = True
            if not found:
                raise ValueError(f"Creator '{creator_name}' is not in the current plan.")
            notes.append(f"Updated '{creator_name}' to {int(post_count)} post(s).")
            return self.optimize(budget, selected_creators=items) | {"modification_notes": notes}

        if action_norm == "reallocate_remaining":
            # Exclude anyone removed previously or simply re-optimize full pool respecting current budget
            exclude = [creator_name] if creator_name else []
            res = self.optimize(budget, exclude_creators=exclude)
            notes.append("Re-optimized full allocation with OR-Tools CP-SAT solver to utilize remaining budget.")
            res["modification_notes"] = notes
            return res

        raise ValueError(f"Unsupported modification action: {action}")

    @staticmethod
    def _selection_reason(candidate: dict[str, Any]) -> str:
        details = ["Selected by OR-Tools CP-SAT solver"]
        if candidate["predicted_likes"] is not None:
            details.append(f"saved estimated likes/post: {candidate['predicted_likes']:,.2f}")
        if candidate["relevance_score"] is not None:
            details.append(f"relevance similarity: {candidate['relevance_score']:.3f}")
        if candidate["anomaly_rate"] is not None:
            details.append(f"historical outlier rate: {candidate['anomaly_rate']:.3f}")
        return "; ".join(details) + "."

    @classmethod
    def _greedy(
        cls,
        candidates: list[dict[str, Any]],
        budget: int,
        constraints_cfg: dict[str, Any],
    ) -> list[dict[str, Any]]:
        min_creators = int(constraints_cfg["minimum_distinct_creators"])
        max_posts = int(constraints_cfg["maximum_posts_per_creator"])
        max_premium = int(constraints_cfg["maximum_creators_with_1m_plus_followers"])
        per_creator_cap = int(budget * float(constraints_cfg["maximum_budget_fraction_per_creator"]))

        ranked = sorted(
            candidates,
            key=lambda c: (c["score_per_post"] / c["price_per_post"], c["score_per_post"]),
            reverse=True,
        )
        chosen: list[dict[str, Any]] = []
        spend = 0
        premium = 0
        used: set[str] = set()
        for candidate in ranked:
            if len(chosen) == min_creators:
                break
            cost = candidate["price_per_post"]
            is_premium = candidate["followers"] >= 1_000_000
            if (
                cost > per_creator_cap
                or spend + cost > budget
                or (is_premium and premium >= max_premium)
                or candidate["creator"] in used
            ):
                continue
            row = dict(candidate, post_count=1)
            row["selection_reason"] = cls._selection_reason(candidate)
            chosen.append(row)
            used.add(candidate["creator"])
            spend += cost
            premium += int(is_premium)

        for row in chosen:
            while row["post_count"] < max_posts:
                cost = row["price_per_post"]
                if spend + cost > budget or row["post_count"] * cost + cost > per_creator_cap:
                    break
                row["post_count"] += 1
                spend += cost
        return chosen

    @staticmethod
    def _result(
        chosen: list[dict[str, Any]],
        budget: int,
        validation: dict[str, Any],
        status: str,
        rejected_candidates: list[dict[str, Any]],
        sample_limitation: str,
    ) -> dict[str, Any]:
        plan = []
        estimated_likes_complete = bool(chosen) and all(c.get("predicted_likes") is not None for c in chosen)
        total_predicted_likes = 0.0
        for candidate in chosen:
            count = int(candidate.get("post_count", 0))
            cost = count * int(candidate["price_per_post"])
            likes = (
                count * float(candidate["predicted_likes"])
                if candidate.get("predicted_likes") is not None
                else None
            )
            if likes is not None:
                total_predicted_likes += likes
            plan.append(
                {
                    **{
                        key: candidate.get(key)
                        for key in [
                            "creator",
                            "followers",
                            "category",
                            "historical_median_likes",
                            "predicted_likes",
                            "predicted_relative_performance",
                            "relevance_score",
                            "anomaly_rate",
                            "anomaly_score",
                            "price_per_post",
                            "selection_reason",
                        ]
                    },
                    "post_count": count,
                    "total_cost": cost,
                    "estimated_total_likes": round(likes, 2) if likes is not None else None,
                }
            )
        return {
            "status": status,
            "budget": budget,
            "total_spend": validation["total_spend"],
            "remaining_budget": validation["remaining_budget"],
            "budget_utilization": round(validation["total_spend"] / budget, 4) if budget else 0.0,
            "creator_count": len(plan),
            "total_posts": sum(item["post_count"] for item in plan),
            "estimated_likes": round(total_predicted_likes, 2) if estimated_likes_complete else None,
            "constraints": validation,
            "valid": validation["valid"],
            "errors": validation["errors"],
            "plan": sorted(plan, key=lambda item: item["total_cost"], reverse=True),
            "rejected_candidates": rejected_candidates,
            "sample_limitation": sample_limitation,
            "objective_note": (
                "OR-Tools CP-SAT maximizes sum(post_count × predicted_likes × relevance_factor × (1 - anomaly_rate)) "
                "subject to all campaign constraints. Estimates are planning signals, not guaranteed outcomes."
                if status in {"OPTIMAL", "FEASIBLE"}
                else (
                    "Manual allocation checked against all campaign constraints."
                    if status == "MANUAL_REVIEW"
                    else f"Solver returned status '{status}'."
                )
            ),
        }
