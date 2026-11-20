"""Minimal parser for Next.js App Router "flight" (RSC) responses.

LiveMCQ's frontend is a Next.js Server Components app. Every ``/app/...``
route can be requested with the ``RSC: 1`` header to get a compact streamed
payload instead of full HTML. We don't need a general-purpose flight parser —
just two things out of it:

1. ``initialData`` — a plain embedded JSON object on subject/listing pages
   (e.g. ``/app/archive-subject/{id}``) containing ``subject_list`` and
   ``question_list`` (exam stubs: id, date, marks, topics, slug, ...).

2. ``dataPayload`` — a base64-encoded JSON blob referenced indirectly via a
   Next.js "text" row (``key:T<hex-byte-length>,<content>``) on exam detail
   pages (e.g. ``/app/central-archive/{token}/question``). This is where the
   full question text, options, correct answer and explanation live.

Both are reverse-engineered from the live app's responses (see project notes)
and may need small updates if LiveMCQ changes its frontend build.
"""

from __future__ import annotations

import base64
import json
import re
from typing import Any

_DATA_PAYLOAD_REF_RE = re.compile(r'"dataPayload":"\$([0-9a-zA-Z]+)"')


def extract_initial_data(raw_flight_text: str) -> dict[str, Any] | None:
    """Find and parse the first ``"initialData": { ... }`` object in a flight payload."""
    marker = '"initialData":'
    idx = raw_flight_text.find(marker)
    if idx == -1:
        return None
    brace_start = raw_flight_text.find("{", idx)
    if brace_start == -1:
        return None
    end = _match_brace(raw_flight_text, brace_start)
    if end is None:
        return None
    snippet = raw_flight_text[brace_start : end + 1]
    return json.loads(snippet)


def extract_data_payload(raw_flight_text: str) -> dict[str, Any] | None:
    """Find the base64 ``dataPayload`` text row, decode and parse it as JSON."""
    match = _DATA_PAYLOAD_REF_RE.search(raw_flight_text)
    if not match:
        return None
    key = match.group(1)
    b64 = _read_text_row(raw_flight_text, key)
    if b64 is None:
        return None
    padded = b64 + "=" * (-len(b64) % 4)
    decoded = base64.b64decode(padded)
    return json.loads(decoded.decode("utf-8"))


def _read_text_row(raw: str, key: str) -> str | None:
    """Read a Next.js flight "T" (text) row: ``key:T<hex-byte-length>,<content>``.

    The length is a BYTE count (UTF-8), not a character count, so Bengali text
    requires byte-accurate slicing rather than naive string slicing.
    """
    marker = f"{key}:T"
    idx = raw.find(marker)
    if idx == -1:
        return None
    start = idx + len(marker)
    comma = raw.find(",", start)
    if comma == -1:
        return None
    hex_len = raw[start:comma]
    try:
        length = int(hex_len, 16)
    except ValueError:
        return None
    content_start = comma + 1
    all_bytes = raw.encode("utf-8")
    prefix_byte_len = len(raw[:content_start].encode("utf-8"))
    content_bytes = all_bytes[prefix_byte_len : prefix_byte_len + length]
    return content_bytes.decode("utf-8")


def _match_brace(text: str, start: int) -> int | None:
    """Return the index of the matching ``}`` for the ``{`` at ``start``."""
    depth = 0
    in_string = False
    escaped = False
    for i in range(start, len(text)):
        ch = text[i]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return i
    return None
