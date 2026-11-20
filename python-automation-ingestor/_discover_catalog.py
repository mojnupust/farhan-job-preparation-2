"""Walk LiveMCQ: home exam buttons -> main-subject tiles -> archive ids.

Writes data/discovered-catalog.json and upserts exam/sub names into Postgres.
Does not fetch question sets.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from livemcq.client import LiveMcqClient
from livemcq.cookies import build_session
from livemcq import pg_writer
from livemcq.config import settings


def utf8_text(resp) -> str:
    resp.encoding = "utf-8"
    return resp.text

TILE_RE = re.compile(
    r'\{"key":"(?P<key>\d+)","label":"(?P<label>(?:\\.|[^"\\])*)","showExamedDot":(?P<dot>true|false),'
    r'"showResultDot":(?:true|false),"href":"/app/activity/(?P<id>\d+)"\}'
)
PRELI_RE = re.compile(
    r'\{"text":"(?P<text>(?:\\.|[^"\\])*)","image_field":"(?P<img>(?:\\.|[^"\\])*)",'
    r'"exam_system_type":"(?P<sys>(?:\\.|[^"\\])*)","exam_name_type":"(?P<ntype>(?:\\.|[^"\\])*)",'
    r'"id":(?P<id>\d+),"result":(?P<result>true|false),"examed":(?P<examed>true|false),'
    r'"is_new_mapped":(?P<new>true|false)\}'
)


def unescape(s: str) -> str:
    return json.loads(f'"{s}"')


def main() -> None:
    client = LiveMcqClient(build_session())
    rsc = utf8_text(client.get("/app", headers={"RSC": "1"}))
    exams = []
    for m in PRELI_RE.finditer(rsc):
        exams.append({"id": int(m.group("id")), "name": unescape(m.group("text"))})
    # preserve first-seen order, unique by id
    seen = set()
    unique = []
    for e in exams:
        if e["id"] in seen:
            continue
        seen.add(e["id"])
        unique.append(e)
    exams = unique

    catalog = []
    for exam in exams:
        page = utf8_text(client.get(f"/app/main-subject/{exam['id']}", headers={"RSC": "1"}))
        subs = []
        for m in TILE_RE.finditer(page):
            sid = int(m.group("id"))
            subs.append({"id": sid, "name": unescape(m.group("label"))})
        catalog.append({"exam_id": exam["id"], "exam_name": exam["name"], "sub_exams": subs})
        print(f"{exam['id']:>4}  {exam['name']}  ({len(subs)} sub)")

    out = Path("data/discovered-catalog.json")
    out.write_text(json.dumps({"exams": catalog}, ensure_ascii=False, indent=2), encoding="utf-8")

    categories = []
    for exam in catalog:
        for sub in exam["sub_exams"]:
            categories.append(
                {
                    "exam_category": exam["exam_name"],
                    "sub_category": sub["name"],
                    "route": "archive-subject",
                    "subject_id": sub["id"],
                    "main_subject_id": exam["exam_id"],
                }
            )
    Path("data/categories.json").write_text(
        json.dumps(
            {
                "_comment": "Auto-discovered from LiveMCQ home + main-subject tiles. subject_id is archive/activity id.",
                "categories": categories,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    conn = pg_writer.connect(settings.database_url)
    try:
        for exam in catalog:
            exam_cat_id = pg_writer.ensure_exam_category(conn, exam["exam_name"])
            for sub in exam["sub_exams"]:
                pg_writer.ensure_sub_exam_category(conn, exam_cat_id, sub["name"])
    finally:
        conn.close()
    print(f"wrote {out} exams={len(catalog)} subcats={len(categories)}")


if __name__ == "__main__":
    main()
