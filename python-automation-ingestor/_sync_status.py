"""Print destination DB + local state progress. No secrets printed."""
from __future__ import annotations

import json
import time
from pathlib import Path

from livemcq import pg_writer
from livemcq.config import settings
from livemcq.state_db import StateDB

# #region agent log
_DEBUG_LOG = Path(r"D:\products\farhan-mcq\debug-1d490f.log")


def _dlog(hypothesis_id: str, location: str, message: str, data: dict) -> None:
    try:
        payload = {
            "sessionId": "1d490f",
            "runId": "handoff-closed",
            "hypothesisId": hypothesis_id,
            "location": location,
            "message": message,
            "data": data,
            "timestamp": int(time.time() * 1000),
        }
        with _DEBUG_LOG.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(payload, ensure_ascii=False) + "\n")
    except Exception:
        pass
# #endregion

conn = pg_writer.connect(settings.database_url)
cur = conn.cursor()
cur.execute("SELECT current_database()")
print("db", cur.fetchone()[0])
cur.execute("SELECT pg_size_pretty(pg_database_size(current_database()))")
print("this_db_size", cur.fetchone()[0])
counts = {}
for table in ("exam_categories", "sub_exam_categories", "question_sets", "questions"):
    cur.execute(f"SELECT count(*) FROM {table}")
    counts[table] = cur.fetchone()[0]
    print(table, counts[table])
cur.execute("SHOW data_directory")
print("data_directory", cur.fetchone()[0])
# #region agent log
_dlog("C", "_sync_status.py:postgres", "postgres row counts", counts)
# #endregion
cur.close()
conn.close()

with StateDB() as state:
    cur = state.conn.execute("SELECT COUNT(*), SUM(CASE WHEN pushed_at IS NOT NULL THEN 1 ELSE 0 END) FROM exams")
    total, pushed = cur.fetchone()
    print("state_exams", total, "state_pushed", pushed)
    cur = state.conn.execute("SELECT COUNT(DISTINCT subject_id) FROM exams")
    subjects_seen = cur.fetchone()[0]
    print("state_subjects_seen", subjects_seen)
    cur = state.conn.execute(
        "SELECT subject_id, exams_seen, exams_fetched, exams_pushed, last_sync_at FROM subjects ORDER BY last_sync_at DESC LIMIT 8"
    )
    last_subjects = [tuple(r) for r in cur.fetchall()]
    print("last_subjects")
    for row in last_subjects:
        print(row)
    cat_n = 0
    cat_path = Path("data/categories.json")
    if cat_path.exists():
        cat_n = len(json.loads(cat_path.read_text(encoding="utf-8")).get("categories", []))
    print("catalog_categories", cat_n)
    # #region agent log
    _dlog(
        "B",
        "_sync_status.py:state",
        "checkpoint snapshot",
        {
            "state_exams": total,
            "state_pushed": pushed,
            "state_subjects_seen": subjects_seen,
            "catalog_categories": cat_n,
            "last_subjects": [
                {"subject_id": r[0], "seen": r[1], "fetched": r[2], "pushed": r[3], "last_sync_at": r[4]}
                for r in last_subjects
            ],
        },
    )
    # #endregion
