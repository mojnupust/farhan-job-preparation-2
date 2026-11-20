"""Extra sqlite snapshot for debug (no secrets)."""
from __future__ import annotations

import json
from pathlib import Path

from livemcq.state_db import StateDB

with StateDB() as state:
    n = state.conn.execute("SELECT COUNT(*) FROM subjects").fetchone()[0]
    print("subjects_table", n)
    print("--- last subjects ---")
    for r in state.conn.execute(
        "SELECT subject_id, exams_seen, exams_fetched, exams_pushed, last_error, last_sync_at FROM subjects ORDER BY last_sync_at DESC LIMIT 12"
    ):
        print(tuple(r))
    print("--- last sync_log ---")
    for r in state.conn.execute(
        "SELECT id, started_at, finished_at, subject_id, exams_seen, exams_fetched, exams_pushed, error FROM sync_log ORDER BY id DESC LIMIT 8"
    ):
        row = list(r)
        if row[-1]:
            row[-1] = str(row[-1])[:120]
        print(tuple(row))

cat = json.loads(Path("data/categories.json").read_text(encoding="utf-8"))
print("catalog_categories", len(cat.get("categories", [])))
