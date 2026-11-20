"""Runtime configuration for the LiveMCQ ingestor.

Reads from a local ``.env`` next to this package first, falling back to the
backend's own ``.env`` for ``DATABASE_URL`` so you don't have to duplicate the
Postgres connection string in two places.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = PACKAGE_DIR.parent


def _load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    try:
        from dotenv import load_dotenv

        load_dotenv(path, override=False)
    except ImportError:
        # Minimal fallback parser so the tool still works without python-dotenv.
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(PACKAGE_DIR / ".env")
_load_dotenv(BACKEND_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    base_url: str = field(default_factory=lambda: os.environ.get("LIVEMCQ_BASE_URL", "https://app.livemcq.com"))
    cookies_path: Path = field(
        default_factory=lambda: Path(os.environ.get("LIVEMCQ_COOKIES_PATH", str(PACKAGE_DIR / "secrets" / "cookies.txt")))
    )
    output_dir: Path = field(default_factory=lambda: Path(os.environ.get("LIVEMCQ_OUTPUT_DIR", str(PACKAGE_DIR / "output"))))
    state_db_path: Path = field(
        default_factory=lambda: Path(os.environ.get("LIVEMCQ_STATE_DB", str(PACKAGE_DIR / "data" / "state.db")))
    )
    categories_path: Path = field(
        default_factory=lambda: Path(os.environ.get("LIVEMCQ_CATEGORIES_FILE", str(PACKAGE_DIR / "data" / "categories.json")))
    )
    database_url: str | None = field(default_factory=lambda: os.environ.get("DATABASE_URL"))
    request_delay_seconds: float = field(default_factory=lambda: float(os.environ.get("LIVEMCQ_REQUEST_DELAY", "1.5")))
    max_retries: int = field(default_factory=lambda: int(os.environ.get("LIVEMCQ_MAX_RETRIES", "3")))
    user_agent: str = field(
        default_factory=lambda: os.environ.get(
            "LIVEMCQ_USER_AGENT",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/150.0.0.0 Safari/537.36",
        )
    )

    def ensure_dirs(self) -> None:
        self.output_dir.mkdir(parents=True, exist_ok=True)
        self.state_db_path.parent.mkdir(parents=True, exist_ok=True)


settings = Settings()
