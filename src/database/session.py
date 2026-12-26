from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
import sqlite3
from typing import Iterator

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    brand_name TEXT NOT NULL DEFAULT '',
    brief TEXT NOT NULL,
    objective TEXT NOT NULL DEFAULT '',
    target_audience TEXT NOT NULL DEFAULT '',
    target_demographics TEXT NOT NULL DEFAULT '',
    target_topics_json TEXT NOT NULL DEFAULT '[]',
    budget INTEGER NOT NULL DEFAULT 1000000,
    duration TEXT NOT NULL DEFAULT '',
    geography TEXT NOT NULL DEFAULT '',
    restrictions TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    analysis_json TEXT,
    plan_json TEXT,
    approval_json TEXT,
    approved_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT 'New conversation',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    tool_calls_json TEXT,
    tool_name TEXT,
    tool_result_json TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    details_json TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_campaign_id ON activity_logs(campaign_id, id);
"""


class Database:
    """Lightweight thread-safe SQLite database manager."""

    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    def init_schema(self) -> None:
        with self.connection() as conn:
            conn.executescript(SCHEMA_SQL)

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def health_check(self) -> dict[str, object]:
        try:
            with self.connection() as conn:
                row = conn.execute("SELECT COUNT(*) AS count FROM campaigns").fetchone()
                conv_row = conn.execute("SELECT COUNT(*) AS count FROM conversations").fetchone()
            return {
                "status": "available",
                "available": True,
                "path": str(self.db_path),
                "campaigns": int(row["count"]),
                "conversations": int(conv_row["count"]),
            }
        except Exception as exc:
            return {
                "status": "unavailable",
                "available": False,
                "path": str(self.db_path),
                "detail": str(exc),
            }
