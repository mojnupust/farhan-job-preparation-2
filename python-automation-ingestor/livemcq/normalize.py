"""Turn a raw LiveMCQ ``dataPayload`` (see client.fetch_question_set) into
records matching the Prisma schema in backend/prisma/schema/exam.prisma
(QuestionSet + Question).
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from datetime import datetime

from .slug import to_slug

_TAG_BR = re.compile(r"<br\s*/?>", re.IGNORECASE)
_TAG_PARA_CLOSE = re.compile(r"</p\s*>", re.IGNORECASE)
_TAG_ANY = re.compile(r"<[^>]+>")
_WS_RUN = re.compile(r"[ \t]+")
_BLANK_RUN = re.compile(r"\n{3,}")
_LEADING_NUMBER = re.compile(r"^[\d\u09E6-\u09EF]+\s*[.)\u0964\]]\s*")

ANSWER_INDEX_TO_LETTER = {"1": "A", "2": "B", "3": "C", "4": "D"}


def html_to_text(raw: str | None) -> str:
    """Convert LiveMCQ's rich-text HTML (``<p>``, ``<br>``, ``<strong>``, ``<span>``)
    into plain text, matching the style already used in the project's
    hand-written seed files (see grabs-mcq/seedFiles/*.ts)."""
    if not raw:
        return ""
    text = _TAG_BR.sub("\n", raw)
    text = _TAG_PARA_CLOSE.sub("\n\n", text)
    text = _TAG_ANY.sub("", text)
    text = html.unescape(text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _WS_RUN.sub(" ", text)
    text = "\n".join(line.strip() for line in text.split("\n"))
    text = _BLANK_RUN.sub("\n\n", text)
    return text.strip()


def strip_question_number(stem: str) -> str:
    return _LEADING_NUMBER.sub("", stem or "").strip()


@dataclass
class NormalizedQuestion:
    slug: str
    question_text: str
    option_a: str
    option_b: str
    option_c: str
    option_d: str
    correct_answer: str  # "A" | "B" | "C" | "D" | ""
    explanation: str
    sort_order: int
    source_question_id: str = ""


@dataclass
class NormalizedQuestionSet:
    title: str
    date: datetime | None
    total_marks: float
    duration_minutes: int
    subject: str
    topics: str
    is_live: bool
    # Live MCQ listing field `paid`: "0" means free, any other value is paid.
    is_free: bool = False
    source_exam_id: int = 0
    questions: list[NormalizedQuestion] = field(default_factory=list)


def _parse_date(date_str: str) -> datetime | None:
    for fmt in ("%b %d, %Y", "%B %d, %Y"):
        try:
            return datetime.strptime(date_str.strip(), fmt)
        except ValueError:
            continue
    return None


def normalize_question_set(
    payload: dict,
    exam_stub_raw: dict | None = None,
    used_slugs: set[str] | None = None,
    is_live: bool = False,
) -> NormalizedQuestionSet:
    """``payload`` is the dict returned by ``LiveMcqClient.fetch_question_set``.
    ``exam_stub_raw`` is the matching entry from the listing API (optional,
    fills in a couple of fields that are sometimes missing from the payload).
    """
    exam_stub_raw = exam_stub_raw or {}
    question_groups: dict[str, list[dict]] = payload.get("question") or {}
    title = next(iter(question_groups.keys()), "") or exam_stub_raw.get("type", "LiveMCQ")
    exam_id = int(payload.get("exam_id") or exam_stub_raw.get("question_id") or 0)
    date_str = payload.get("examname") or exam_stub_raw.get("date") or ""
    duration_ms = payload.get("exam_time") or payload.get("omr_time")
    duration_minutes = int(int(duration_ms) / 60000) if duration_ms else int(exam_stub_raw.get("exam_time") or 0)
    topics = exam_stub_raw.get("topics", "")
    raw_paid = str(exam_stub_raw.get("paid", "0")).strip()
    is_free = raw_paid in {"0", "false", "False", ""}

    all_questions: list[dict] = []
    for group_questions in question_groups.values():
        all_questions.extend(group_questions)

    qset = NormalizedQuestionSet(
        title=title.strip() or "LiveMCQ",
        date=_parse_date(date_str),
        total_marks=float(exam_stub_raw.get("mark") or len(all_questions) or 0),
        duration_minutes=duration_minutes,
        subject=title.strip(),
        topics=topics,
        is_live=is_live,
        is_free=is_free,
        source_exam_id=exam_id,
    )

    used = used_slugs if used_slugs is not None else set()
    for q in all_questions:
        stem_html = q.get("question", "")
        stem = strip_question_number(html_to_text(stem_html))
        # Scope the slug to this exam (many MCQs repeat verbatim across
        # exams) so it stays unique without colliding with an unrelated
        # QuestionSet's row that merely has similar wording.
        base_slug = f"{to_slug(stem, None) or 'question'}-{exam_id}"
        slug = base_slug
        n = 2
        while slug in used:
            slug = f"{base_slug}-{n}"
            n += 1
        used.add(slug)

        answer_index = str(q.get("answer", "")).strip()
        correct_letter = ANSWER_INDEX_TO_LETTER.get(answer_index, "")
        sort_order = int(q.get("id") or len(qset.questions) + 1)

        qset.questions.append(
            NormalizedQuestion(
                slug=slug,
                question_text=stem,
                option_a=html_to_text(q.get("option1", "")),
                option_b=html_to_text(q.get("option2", "")),
                option_c=html_to_text(q.get("option3", "")),
                option_d=html_to_text(q.get("option4", "")),
                correct_answer=correct_letter,
                explanation=html_to_text(q.get("exp", "")),
                sort_order=sort_order,
                source_question_id=f"{exam_id}-{sort_order}",
            )
        )

    return qset
