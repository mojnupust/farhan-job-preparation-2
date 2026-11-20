"""HTTP client for LiveMCQ: category/exam listing + full question-set fetch.

Reverse-engineered request flow (see README for how this was found):

Listing a subject's exams (paginated, works for both the "archive-subject"
and "main-subject" routes)::

    GET /api/proxy/{route}-list-subject/{subjectId}?page=N
    -> {"p": "<base64 JSON>"}  # every /api/proxy/* response is base64-wrapped
    -> decoded: {"subject_list": [...], "question_list": [...], "pagination": {...}}

Fetching one exam's full questions + answers + explanations::

    GET  /api/proxy/has_permission/{examId}?param=central_archive
    POST /api/archive-token   {"examId": examId, "gated": true}
    -> {"token": "<signed token>"}
    GET  /app/central-archive/{token}/question   (header: RSC: 1)
    -> flight payload containing a base64 "dataPayload" with the real questions
"""

from __future__ import annotations

import base64
import json
import logging
import time
from dataclasses import dataclass
from typing import Any, Iterator

import requests

from . import flight
from .config import settings

logger = logging.getLogger(__name__)

RSC_HEADERS = {"RSC": "1"}

# Proxy endpoint used to list exams for a subject, per route type. "main-subject"
# is a best guess by symmetry with "archive-subject" (confirmed working) — if
# LiveMCQ uses a different name for live/upcoming exams, override with
# --list-endpoint or fix PROXY_LIST_TEMPLATES below once you confirm it via
# your browser's Network tab (filter: "list-subject").
PROXY_LIST_TEMPLATES: dict[str, str] = {
    "archive-subject": "/api/proxy/archive-list-subject/{subject_id}",
    "main-subject": "/api/proxy/main-list-subject/{subject_id}",
}

# Route used to mint an access token + fetch full question content, per
# listing route. Archive is confirmed; live-exam token flow is best-effort.
TOKEN_FLOWS: dict[str, dict[str, str]] = {
    "archive-subject": {
        "permission_param": "central_archive",
        "token_endpoint": "/api/archive-token",
        "token_body_key": "examId",
        "question_route": "central-archive",
    },
    "main-subject": {
        "permission_param": "central_archive",
        "token_endpoint": "/api/archive-token",
        "token_body_key": "examId",
        "question_route": "central-archive",
    },
}


class LiveMcqApiError(RuntimeError):
    pass


@dataclass
class ExamStub:
    """One row from a subject's exam list (not yet fetched in full)."""

    exam_id: int
    slug: str
    title: str
    date: str
    mark: str
    exam_time_minutes: int
    topics: str
    is_checked: bool
    raw: dict[str, Any]


class LiveMcqClient:
    def __init__(self, session: requests.Session, base_url: str | None = None):
        self.session = session
        self.base_url = (base_url or settings.base_url).rstrip("/")
        self.delay = settings.request_delay_seconds
        self.max_retries = settings.max_retries

    # -- low level -----------------------------------------------------

    def _url(self, path: str) -> str:
        return path if path.startswith("http") else f"{self.base_url}{path}"

    def _request(self, method: str, path: str, **kwargs) -> requests.Response:
        url = self._url(path)
        last_exc: Exception | None = None
        for attempt in range(1, self.max_retries + 1):
            try:
                resp = self.session.request(method, url, timeout=30, **kwargs)
            except requests.RequestException as exc:
                last_exc = exc
                time.sleep(self.delay * attempt)
                continue
            if resp.status_code in (403, 429):
                wait = self.delay * attempt * (8 if resp.status_code == 403 else 4)
                logger.warning("%s on %s, backing off %.1fs", resp.status_code, url, wait)
                time.sleep(wait)
                continue
            if resp.status_code >= 500:
                logger.warning("HTTP %s on %s, retrying", resp.status_code, url)
                time.sleep(self.delay * attempt)
                continue
            time.sleep(self.delay)
            return resp
        if last_exc:
            raise last_exc
        resp.raise_for_status()
        return resp

    def get(self, path: str, **kwargs) -> requests.Response:
        return self._request("GET", path, **kwargs)

    def post(self, path: str, **kwargs) -> requests.Response:
        return self._request("POST", path, **kwargs)

    @staticmethod
    def unwrap_proxy(resp: requests.Response) -> Any:
        """``/api/proxy/*`` responses are always ``{"p": "<base64 json>"}``."""
        resp.raise_for_status()
        body = resp.json()
        b64 = body.get("p")
        if b64 is None:
            return body
        padded = b64 + "=" * (-len(b64) % 4)
        return json.loads(base64.b64decode(padded).decode("utf-8"))

    # -- listing ---------------------------------------------------------

    def list_exams_page(self, subject_id: int | str, route: str, page: int = 1) -> dict[str, Any]:
        template = PROXY_LIST_TEMPLATES.get(route)
        if template:
            path = template.format(subject_id=subject_id)
            resp = self.get(path, params={"page": page})
            if resp.status_code == 404:
                logger.warning(
                    "Listing endpoint %s returned 404 for route=%s; falling back to the "
                    "embedded page payload (page 1 only).",
                    path,
                    route,
                )
            else:
                return self.unwrap_proxy(resp)
        if page != 1:
            raise LiveMcqApiError(
                f"No working listing endpoint for route={route}; cannot paginate past page 1. "
                "Confirm the real endpoint name via your browser's Network tab and set it in "
                "PROXY_LIST_TEMPLATES."
            )
        raw = self.get(f"/app/{route}/{subject_id}", headers=RSC_HEADERS).text
        data = flight.extract_initial_data(raw)
        if data is None:
            raise LiveMcqApiError(f"Could not find initialData for /app/{route}/{subject_id}")
        return data

    def iter_exam_stubs(self, subject_id: int | str, route: str, max_pages: int = 500) -> Iterator[ExamStub]:
        seen: set[int] = set()
        page = 1
        while page <= max_pages:
            data = self.list_exams_page(subject_id, route, page)
            question_list = data.get("question_list") or []
            if not question_list:
                return
            new_count = 0
            for item in question_list:
                exam_id = item.get("question_id")
                if exam_id is None or exam_id in seen:
                    continue
                seen.add(exam_id)
                new_count += 1
                yield ExamStub(
                    exam_id=exam_id,
                    slug=item.get("slug", ""),
                    title=item.get("type", ""),
                    date=item.get("date", ""),
                    mark=str(item.get("mark", "")),
                    exam_time_minutes=int(item.get("exam_time") or 0),
                    topics=item.get("topics", ""),
                    is_checked=bool(item.get("is_checked")),
                    raw=item,
                )
            pagination = data.get("pagination")
            total_pages = (pagination or {}).get("total_pages") or data.get("page_count")
            logger.info(
                "Listed %s page %s/%s — %s exam(s) this page",
                subject_id,
                page,
                total_pages or "?",
                len(question_list),
            )
            if pagination is not None:
                if not pagination.get("has_next"):
                    return
            elif new_count == 0:
                return
            page += 1

    # -- single exam -------------------------------------------------------

    def has_permission(self, exam_id: int, route: str) -> dict[str, Any]:
        param = TOKEN_FLOWS[route]["permission_param"]
        resp = self.get(f"/api/proxy/has_permission/{exam_id}", params={"param": param})
        return self.unwrap_proxy(resp)

    def get_exam_token(self, exam_id: int, route: str, gated: bool = True) -> str:
        flow = TOKEN_FLOWS[route]
        resp = self.post(
            flow["token_endpoint"],
            json={flow["token_body_key"]: exam_id, "gated": gated},
        )
        if resp.status_code == 403:
            raise LiveMcqApiError(f"archive-token 403 for exam {exam_id}")
        resp.raise_for_status()
        data = resp.json()
        token = data.get("token")
        if not token:
            raise LiveMcqApiError(f"archive-token missing token for exam {exam_id}")
        return token

    def fetch_question_set(self, exam_id: int, route: str = "archive-subject", check_permission: bool = True) -> dict[str, Any]:
        """Fetch the full question set (stem, options, answer, explanation) for one exam."""
        flow = TOKEN_FLOWS.get(route, TOKEN_FLOWS["archive-subject"])
        try:
            if check_permission:
                self.has_permission(exam_id, route)
            token = self.get_exam_token(exam_id, route)
            raw = self.get(f"/app/{flow['question_route']}/{token}/question", headers=RSC_HEADERS).text
        except requests.HTTPError as exc:
            raise LiveMcqApiError(f"HTTP {exc.response.status_code if exc.response is not None else '?'} for exam {exam_id}") from exc
        payload = flight.extract_data_payload(raw)
        if payload is None:
            raise LiveMcqApiError(f"Could not find dataPayload for exam {exam_id}")
        return payload

