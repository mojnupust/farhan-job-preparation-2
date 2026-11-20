"""Write normalized question sets into the Farhan MCQ Postgres database,
matching backend/prisma/schema/exam.prisma (ExamCategory -> SubExamCategory ->
QuestionSet -> Question). Uses plain psycopg2 + SQL (no Prisma/Node runtime
required from Python); ids are our own unique strings, not real cuids, which
is fine because the columns are plain ``String`` — Prisma only *generates*
cuids when *it* creates the row.
"""

from __future__ import annotations

import secrets
from typing import Any

from .normalize import NormalizedQuestionSet
from .slug import to_slug


def new_id(prefix: str = "lmcq") -> str:
    return f"{prefix}_{secrets.token_hex(12)}"


def connect(database_url: str):
    import psycopg2
    from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

    # Prisma connection strings use ?schema=public, which psycopg2/libpq does
    # not understand. Drop it (we only ever use the default "public" schema)
    # and keep every other query parameter (sslmode, etc.) intact.
    parts = urlsplit(database_url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k != "schema"]
    cleaned = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))
    return psycopg2.connect(cleaned)


def question_set_exists(conn, question_set_id: str) -> bool:
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM question_sets WHERE id = %s", (question_set_id,))
        return cur.fetchone() is not None


def ensure_exam_category(conn, name: str) -> str:
    slug = to_slug(name) or new_id("cat")
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM exam_categories WHERE slug = %s", (slug,))
        row = cur.fetchone()
        if row:
            return row[0]
        cur.execute(
            "SELECT id FROM exam_categories WHERE lower(name) = lower(%s) ORDER BY created_at LIMIT 1",
            (name,),
        )
        row = cur.fetchone()
        if row:
            return row[0]
        new_cat_id = new_id("examcat")
        cur.execute(
            """
            INSERT INTO exam_categories (id, name, slug, sort_order, is_active, created_at, updated_at)
            VALUES (%s, %s, %s, 0, true, now(), now())
            ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            (new_cat_id, name, slug),
        )
        result_id = cur.fetchone()[0]
    conn.commit()
    return result_id


def ensure_sub_exam_category(conn, exam_category_id: str, name: str) -> str:
    slug = to_slug(name) or new_id("subcat")
    slug = f"{slug}-{exam_category_id[-6:]}"
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM sub_exam_categories WHERE slug = %s", (slug,))
        row = cur.fetchone()
        if row:
            return row[0]
        cur.execute(
            """
            SELECT id FROM sub_exam_categories
            WHERE exam_category_id = %s AND lower(name) = lower(%s)
            ORDER BY created_at LIMIT 1
            """,
            (exam_category_id, name),
        )
        row = cur.fetchone()
        if row:
            return row[0]
        new_sub_id = new_id("subcat")
        cur.execute(
            """
            INSERT INTO sub_exam_categories
                (id, exam_category_id, name, slug, sort_order, is_active, created_at, updated_at)
            VALUES (%s, %s, %s, %s, 0, true, now(), now())
            ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """,
            (new_sub_id, exam_category_id, name, slug),
        )
        result_id = cur.fetchone()[0]
    conn.commit()
    return result_id


def upsert_question_set(conn, sub_exam_category_id: str, qset: NormalizedQuestionSet) -> str:
    date_value = qset.date.date() if qset.date else None
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id FROM question_sets
            WHERE sub_exam_category_id = %s AND title = %s AND date IS NOT DISTINCT FROM %s
            """,
            (sub_exam_category_id, qset.title, date_value),
        )
        row = cur.fetchone()
        if row:
            qs_id = row[0]
            cur.execute(
                """
                UPDATE question_sets
                SET total_marks = %s, duration = %s, subject = %s, topics = %s,
                    is_live = %s, is_free = %s, updated_at = now()
                WHERE id = %s
                """,
                (qset.total_marks, qset.duration_minutes, qset.subject, qset.topics, qset.is_live, qset.is_free, qs_id),
            )
        else:
            qs_id = new_id("qset")
            cur.execute(
                """
                INSERT INTO question_sets
                    (id, sub_exam_category_id, title, date, total_marks, duration, subject,
                     topics, is_free, is_live, is_active, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, true, now(), now())
                """,
                (
                    qs_id,
                    sub_exam_category_id,
                    qset.title,
                    date_value,
                    qset.total_marks,
                    qset.duration_minutes,
                    qset.subject,
                    qset.topics,
                    qset.is_free,
                    qset.is_live,
                ),
            )
    conn.commit()
    return qs_id


def upsert_questions(conn, question_set_id: str, qset: NormalizedQuestionSet) -> int:
    written = 0
    with conn.cursor() as cur:
        for q in qset.questions:
            cur.execute(
                """
                INSERT INTO questions
                    (id, question_set_id, question_text, option_a, option_b, option_c, option_d,
                     correct_answer, explanation, subject, sort_order, slug, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), now())
                ON CONFLICT (slug) DO UPDATE SET
                    question_text = EXCLUDED.question_text,
                    option_a = EXCLUDED.option_a,
                    option_b = EXCLUDED.option_b,
                    option_c = EXCLUDED.option_c,
                    option_d = EXCLUDED.option_d,
                    correct_answer = EXCLUDED.correct_answer,
                    explanation = EXCLUDED.explanation,
                    updated_at = now()
                """,
                (
                    new_id("q"),
                    question_set_id,
                    q.question_text,
                    q.option_a,
                    q.option_b,
                    q.option_c,
                    q.option_d,
                    q.correct_answer,
                    q.explanation,
                    qset.subject,
                    q.sort_order,
                    q.slug,
                ),
            )
            written += 1
    conn.commit()
    return written


def push_question_set(
    conn,
    exam_category_name: str,
    sub_exam_category_name: str,
    qset: NormalizedQuestionSet,
) -> dict[str, Any]:
    exam_category_id = ensure_exam_category(conn, exam_category_name)
    sub_exam_category_id = ensure_sub_exam_category(conn, exam_category_id, sub_exam_category_name)
    question_set_id = upsert_question_set(conn, sub_exam_category_id, qset)
    count = upsert_questions(conn, question_set_id, qset)
    return {"question_set_id": question_set_id, "questions_written": count}
