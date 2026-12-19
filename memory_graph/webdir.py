"""Locate packaged frontend assets."""

from __future__ import annotations

import os
from pathlib import Path


def default_web_dir() -> Path:
    env = os.environ.get("MEMORY_GRAPH_WEB_DIR")
    if env:
        return Path(env).expanduser().resolve()
    package_dir = Path(__file__).resolve().parent
    candidates = [
        package_dir.parent / "web",
        package_dir / "web",
        Path.cwd() / "web",
    ]
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate.resolve()
    return (package_dir.parent / "web").resolve()
