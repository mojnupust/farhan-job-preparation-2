"""Load a Netscape-format cookies.txt (e.g. exported by a browser extension)
into an authenticated requests.Session, scoped to the cookie domains only.
"""

from __future__ import annotations

import http.cookiejar
from pathlib import Path

import requests

from .config import settings


class CookiesNotFoundError(RuntimeError):
    pass


def load_cookie_jar(cookies_path: Path) -> http.cookiejar.MozillaCookieJar:
    if not cookies_path.exists():
        raise CookiesNotFoundError(
            f"Cookie file not found at {cookies_path}. "
            "Export your LiveMCQ session cookies (Netscape format) there, or set "
            "LIVEMCQ_COOKIES_PATH in .env. Never commit this file."
        )
    jar = http.cookiejar.MozillaCookieJar(str(cookies_path))
    # ignore_discard/ignore_expires: browser exports often mark long-lived
    # session cookies as "session" cookies; we still want to use them.
    jar.load(ignore_discard=True, ignore_expires=True)
    return jar


def build_session(cookies_path: Path | None = None) -> requests.Session:
    jar = load_cookie_jar(cookies_path or settings.cookies_path)
    session = requests.Session()
    session.cookies = jar
    session.headers.update(
        {
            "User-Agent": settings.user_agent,
            "Accept": "*/*",
            "Accept-Language": "en-US,en;q=0.9,bn;q=0.8",
            "Origin": settings.base_url,
            "Referer": f"{settings.base_url}/app",
        }
    )
    csrf = next((c.value for c in jar if c.name == "csrftoken"), None)
    if csrf:
        session.headers["X-CSRFToken"] = csrf
    return session


def has_auth_cookies(cookies_path: Path | None = None) -> bool:
    jar = load_cookie_jar(cookies_path or settings.cookies_path)
    names = {c.name for c in jar}
    # sessionid (Django) and vm_jwt_srv (Next.js app) are the two cookies that
    # actually gate access; csrftoken alone is not enough.
    return "sessionid" in names or "vm_jwt_srv" in names
