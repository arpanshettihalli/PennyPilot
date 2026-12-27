from __future__ import annotations

from datetime import datetime, timezone
import json
import uuid
from pathlib import Path
from typing import Any

from src.database.session import Database


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _loads(raw: str | None, default: Any = None) -> Any:
    if raw is None:
        return default
    try:
        return json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        return default


def _dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


class Repository:
    """Data access helpers for campaigns, conversations, messages, and activity logs."""

    def __init__(self, db: Database):
        self.db = db

    @staticmethod
    def _serialize_campaign(row: Any) -> dict[str, Any]:
        return {
            "id": row["id"],
            "brand_name": row["brand_name"],
            "brief": row["brief"],
            "objective": row["objective"],
            "target_audience": row["target_audience"],
            "target_demographics": row["target_demographics"],
            "target_topics": _loads(row["target_topics_json"], []),
            "budget": int(row["budget"]),
            "duration": row["duration"],
            "geography": row["geography"],
            "restrictions": row["restrictions"],
            "status": row["status"],
            "analysis": _loads(row["analysis_json"], None),
            "plan": _loads(row["plan_json"], None),
            "approval": _loads(row["approval_json"], None),
            "approved_at": row["approved_at"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def create_campaign(self, payload: dict[str, Any]) -> dict[str, Any]:
        campaign_id = payload.get("id") or f"cmp_{uuid.uuid4().hex[:12]}"
        now = _utc_now()
        with self.db.connection() as conn:
            conn.execute(
                """
                INSERT INTO campaigns (
                    id, brand_name, brief, objective, target_audience, target_demographics,
                    target_topics_json, budget, duration, geography, restrictions, status,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
                """,
                (
                    campaign_id,
                    str(payload.get("brand_name") or "").strip(),
                    str(payload["brief"]).strip(),
                    str(payload.get("objective") or "").strip(),
                    str(payload.get("target_audience") or payload.get("audience") or "").strip(),
                    str(payload.get("target_demographics") or "").strip(),
                    _dumps(payload.get("target_topics") or []),
                    int(payload.get("budget", 1_000_000)),
                    str(payload.get("duration") or "").strip(),
                    str(payload.get("geography") or "").strip(),
                    str(payload.get("restrictions") or "").strip(),
                    now,
                    now,
                ),
            )
        self.log_activity(
            campaign_id,
            "campaign_created",
            f"Campaign created with budget ₹{int(payload.get('budget', 1_000_000)):,}",
            {"brand_name": payload.get("brand_name", "")},
        )
        return self.get_campaign(campaign_id)  # type: ignore[return-value]

    def get_campaign(self, campaign_id: str) -> dict[str, Any] | None:
        with self.db.connection() as conn:
            row = conn.execute("SELECT * FROM campaigns WHERE id = ?", (campaign_id,)).fetchone()
        return self._serialize_campaign(row) if row else None

    def list_campaign_summaries(self, limit: int, offset: int) -> list[dict[str, Any]]:
        with self.db.connection() as conn:
            rows = conn.execute(
                "SELECT id, brand_name, brief, budget, status, updated_at "
                "FROM campaigns ORDER BY updated_at DESC, id LIMIT ? OFFSET ?",
                (limit, offset),
            ).fetchall()
        return [dict(row) for row in rows]

    def list_campaigns(self, limit: int = 25) -> list[dict[str, Any]]:
        with self.db.connection() as conn:
            rows = conn.execute(
                "SELECT * FROM campaigns ORDER BY updated_at DESC LIMIT ?",
                (max(1, min(int(limit), 100)),),
            ).fetchall()
        return [self._serialize_campaign(r) for r in rows]

    def save_approval(self, campaign: dict[str, Any], record: dict[str, Any], path: Path) -> bool:
        """Only persist the exact revision reviewed, even if another tab just made an edit."""
        approved_at = record["approved_at_utc"]
        with self.db.connection() as conn:
            cur = conn.execute(
                """UPDATE campaigns SET approval_json=?, status='approved', approved_at=?, updated_at=?
                   WHERE id=? AND updated_at=? AND status <> 'approved'""",
                (_dumps(record), approved_at, approved_at, campaign["id"], campaign["updated_at"]),
            )
            if not cur.rowcount:
                return False
            with path.open("x", encoding="utf-8") as output:
                json.dump(record, output, indent=2, ensure_ascii=False)
        return True

    def update_campaign(self, campaign_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        allowed_text = {
            "brand_name",
            "brief",
            "objective",
            "target_audience",
            "target_demographics",
            "duration",
            "geography",
            "restrictions",
            "status",
            "approved_at",
        }
        current = self.get_campaign(campaign_id)
        if not current:
            return None
        updates = {k: v for k, v in updates.items() if k in current and current[k] != v}
        brief_fields = (allowed_text - {"status", "approved_at"}) | {"target_topics"}
        if brief_fields & updates.keys() or "budget" in updates:
            if brief_fields & updates.keys():
                updates.setdefault("analysis", None)
            elif current["analysis"]:
                # Changing only the budget does not change the text MiniLM scored.
                analysis = current["analysis"]
                analysis.setdefault("campaign", {})["budget"] = updates["budget"]
                updates.setdefault("analysis", analysis)
            updates.setdefault("plan", None)
            updates.setdefault("status", "draft")
        if {"plan", "analysis", "status"} & updates.keys():
            updates.update(approval=None, approved_at=None)
        fields: list[str] = []
        values: list[Any] = []
        for key, value in updates.items():
            if key in allowed_text:
                fields.append(f"{key} = ?")
                values.append(value)
            elif key == "budget" and value is not None:
                fields.append("budget = ?")
                values.append(int(value))
            elif key == "target_topics" and value is not None:
                fields.append("target_topics_json = ?")
                values.append(_dumps(value))
            elif key == "analysis":
                fields.append("analysis_json = ?")
                values.append(_dumps(value) if value is not None else None)
            elif key == "plan":
                fields.append("plan_json = ?")
                values.append(_dumps(value) if value is not None else None)
            elif key == "approval":
                fields.append("approval_json = ?")
                values.append(_dumps(value) if value is not None else None)
        if not fields:
            return self.get_campaign(campaign_id)
        fields.append("updated_at = ?")
        values.append(_utc_now())
        values.append(campaign_id)
        with self.db.connection() as conn:
            cur = conn.execute(
                f"UPDATE campaigns SET {', '.join(fields)} WHERE id = ?",
                tuple(values),
            )
            if cur.rowcount == 0:
                return None
        return self.get_campaign(campaign_id)

    def create_conversation(
        self,
        campaign_id: str | None = None,
        title: str = "Campaign planning session",
        conversation_id: str | None = None,
    ) -> dict[str, Any]:
        cid = conversation_id or f"conv_{uuid.uuid4().hex[:12]}"
        now = _utc_now()
        with self.db.connection() as conn:
            conn.execute(
                """
                INSERT INTO conversations (id, campaign_id, title, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (cid, campaign_id, title, now, now),
            )
        return self.get_conversation(cid)  # type: ignore[return-value]

    def get_conversation(self, conversation_id: str) -> dict[str, Any] | None:
        with self.db.connection() as conn:
            row = conn.execute("SELECT * FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
            if not row:
                return None
            msgs = conn.execute(
                "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC",
                (conversation_id,),
            ).fetchall()
        return {
            "id": row["id"],
            "campaign_id": row["campaign_id"],
            "title": row["title"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "messages": [
                {
                    "id": m["id"],
                    "role": m["role"],
                    "content": m["content"],
                    "tool_calls": _loads(m["tool_calls_json"], None),
                    "tool_name": m["tool_name"],
                    "tool_result": _loads(m["tool_result_json"], None),
                    "created_at": m["created_at"],
                }
                for m in msgs
            ],
        }

    def list_conversations(self, campaign_id: str | None = None, limit: int = 30) -> list[dict[str, Any]]:
        with self.db.connection() as conn:
            if campaign_id:
                rows = conn.execute(
                    "SELECT * FROM conversations WHERE campaign_id = ? ORDER BY updated_at DESC LIMIT ?",
                    (campaign_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        return [
            {
                "id": r["id"],
                "campaign_id": r["campaign_id"],
                "title": r["title"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
            }
            for r in rows
        ]

    def link_conversation_campaign(self, conversation_id: str, campaign_id: str) -> None:
        with self.db.connection() as conn:
            conn.execute(
                "UPDATE conversations SET campaign_id = ?, updated_at = ? WHERE id = ?",
                (campaign_id, _utc_now(), conversation_id),
            )

    def add_message(
        self,
        conversation_id: str,
        role: str,
        content: str,
        tool_calls: list[dict[str, Any]] | None = None,
        tool_name: str | None = None,
        tool_result: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        now = _utc_now()
        with self.db.connection() as conn:
            cur = conn.execute(
                """
                INSERT INTO messages (
                    conversation_id, role, content, tool_calls_json, tool_name, tool_result_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    conversation_id,
                    role,
                    content,
                    _dumps(tool_calls) if tool_calls is not None else None,
                    tool_name,
                    _dumps(tool_result) if tool_result is not None else None,
                    now,
                ),
            )
            conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                (now, conversation_id),
            )
            msg_id = int(cur.lastrowid)
        return {
            "id": msg_id,
            "role": role,
            "content": content,
            "tool_calls": tool_calls,
            "tool_name": tool_name,
            "tool_result": tool_result,
            "created_at": now,
        }

    def log_activity(
        self,
        campaign_id: str | None,
        event_type: str,
        summary: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        with self.db.connection() as conn:
            conn.execute(
                """
                INSERT INTO activity_logs (campaign_id, event_type, summary, details_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    campaign_id,
                    event_type,
                    summary,
                    _dumps(details) if details is not None else None,
                    _utc_now(),
                ),
            )

    def list_activity(self, campaign_id: str | None = None, limit: int = 30) -> list[dict[str, Any]]:
        with self.db.connection() as conn:
            if campaign_id:
                rows = conn.execute(
                    "SELECT * FROM activity_logs WHERE campaign_id = ? ORDER BY id DESC LIMIT ?",
                    (campaign_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        return [
            {
                "id": r["id"],
                "campaign_id": r["campaign_id"],
                "event_type": r["event_type"],
                "summary": r["summary"],
                "details": _loads(r["details_json"], None),
                "created_at": r["created_at"],
            }
            for r in rows
        ]
