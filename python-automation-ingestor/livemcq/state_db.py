"""Local SQLite state cache: what we've already fetched/pushed, and the slugs
we've generated so far (to avoid collisions across runs). This is NOT the
destination database — it's just bookkeeping for incremental daily syncs.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS exams (
    exam_id INTEGER PRIMARY KEY,
    route TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    title TEXT,
    date TEXT,
    is_checked INTEGER DEFAULT 0,
    fetched_at TEXT,
    pushed_at TEXT,
    question_set_id TEXT,
    question_count INTEGER DEFAULT 0,
    content_hash TEXT
);

CREATE TABLE IF NOT EXISTS used_slugs (
    slug TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS sync_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT,
    finished_at TEXT,
    route TEXT,
    subject_id TEXT,
    exams_seen INTEGER DEFAULT 0,
    exams_fetched INTEGER DEFAULT 0,
    exams_pushed INTEGER DEFAULT 0,
    error TEXT
);

CREATE TABLE IF NOT EXISTS subjects (
    subject_id TEXT PRIMARY KEY,
    route TEXT NOT NULL,
    exam_category TEXT,
    sub_category TEXT,
    last_listed_at TEXT,
    last_sync_at TEXT,
    exams_seen INTEGER DEFAULT 0,
    exams_fetched INTEGER DEFAULT 0,
    exams_pushed INTEGER DEFAULT 0,
    last_error TEXT
);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def content_hash(payload: dict) -> str:
    blob = json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


class StateDB:
    def __init__(self, path: Path | None = None):
        self.path = path or settings.state_db_path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(self.path, timeout=30)
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA busy_timeout=5000")
        self.conn.executescript(SCHEMA)
        self.conn.commit()

    def close(self) -> None:
        self.conn.close()

    def __enter__(self) -> "StateDB":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    # -- exams -----------------------------------------------------------

    def get_exam(self, exam_id: int) -> sqlite3.Row | None:
        self.conn.row_factory = sqlite3.Row
        cur = self.conn.execute("SELECT * FROM exams WHERE exam_id = ?", (exam_id,))
        return cur.fetchone()

    def needs_fetch(self, exam_id: int, is_checked: bool, force: bool = False) -> bool:
        """Skip exams we've already fetched and pushed, unless they weren't
        graded yet last time (answers may appear later) or --force is set."""
        if force:
            return True
        row = self.get_exam(exam_id)
        if row is None:
            return True
        if row["pushed_at"] is None:
            return True
        if not row["is_checked"] and is_checked:
            return True
        return False

    def mark_fetched(self, exam_id: int, route: str, subject_id: str, title: str, date: str, is_checked: bool, payload_hash: str, question_count: int) -> None:
        self.conn.execute(
            """
            INSERT INTO exams (exam_id, route, subject_id, title, date, is_checked, fetched_at, content_hash, question_count)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(exam_id) DO UPDATE SET
                title=excluded.title, date=excluded.date, is_checked=excluded.is_checked,
                fetched_at=excluded.fetched_at, content_hash=excluded.content_hash,
                question_count=excluded.question_count
            """,
            (exam_id, route, str(subject_id), title, date, int(is_checked), now_iso(), payload_hash, question_count),
        )
        self.conn.commit()

    def mark_pushed(self, exam_id: int, question_set_id: str) -> None:
        self.conn.execute(
            "UPDATE exams SET pushed_at = ?, question_set_id = ? WHERE exam_id = ?",
            (now_iso(), question_set_id, exam_id),
        )
        self.conn.commit()

    def unchanged_since_push(self, exam_id: int, payload_hash: str) -> bool:
        row = self.get_exam(exam_id)
        return bool(row and row["pushed_at"] and row["content_hash"] == payload_hash)

    def mark_subject_progress(
        self,
        subject_id: str,
        route: str,
        exam_category: str,
        sub_category: str,
        exams_seen: int,
        exams_fetched: int,
        exams_pushed: int,
        error: str | None = None,
    ) -> None:
        self.conn.execute(
            """
            INSERT INTO subjects (
                subject_id, route, exam_category, sub_category,
                last_listed_at, last_sync_at, exams_seen, exams_fetched, exams_pushed, last_error
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(subject_id) DO UPDATE SET
                route=excluded.route,
                exam_category=excluded.exam_category,
                sub_category=excluded.sub_category,
                last_listed_at=excluded.last_listed_at,
                last_sync_at=excluded.last_sync_at,
                exams_seen=excluded.exams_seen,
                exams_fetched=excluded.exams_fetched,
                exams_pushed=excluded.exams_pushed,
                last_error=excluded.last_error
            """,
            (
                str(subject_id),
                route,
                exam_category,
                sub_category,
                now_iso(),
                now_iso(),
                exams_seen,
                exams_fetched,
                exams_pushed,
                error,
            ),
        )
        self.conn.commit()

    # -- slugs -------------------------------------------------------------

    def load_used_slugs(self) -> set[str]:
        cur = self.conn.execute("SELECT slug FROM used_slugs")
        return {r[0] for r in cur.fetchall()}

    def save_used_slugs(self, slugs: set[str]) -> None:
        self.conn.executemany(
            "INSERT OR IGNORE INTO used_slugs (slug) VALUES (?)",
            [(s,) for s in slugs],
        )
        self.conn.commit()

    # -- sync log ------------------------------------------------------------

    @contextmanager
    def log_run(self, route: str, subject_id: str) -> Iterator[dict]:
        state = {"exams_seen": 0, "exams_fetched": 0, "exams_pushed": 0, "error": None}
        started_at = now_iso()
        try:
            yield state
        except Exception as exc:  # noqa: BLE001 - we want to record and re-raise
            state["error"] = str(exc)
            raise
        finally:
            self.conn.execute(
                """
                INSERT INTO sync_log (started_at, finished_at, route, subject_id, exams_seen, exams_fetched, exams_pushed, error)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    started_at,
                    now_iso(),
                    route,
                    str(subject_id),
                    state["exams_seen"],
                    state["exams_fetched"],
                    state["exams_pushed"],
                    state["error"],
                ),
            )
            self.conn.commit()
