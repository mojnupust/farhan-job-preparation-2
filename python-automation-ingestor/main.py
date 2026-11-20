"""Thin entrypoint so you can run ``python main.py <command>`` from this folder."""

from __future__ import annotations

import sys

from livemcq.cli import main

if __name__ == "__main__":
    sys.exit(main())
