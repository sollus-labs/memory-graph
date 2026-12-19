"""Path safety helpers for read-only vault access."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import unquote


class UnsafePathError(ValueError):
    """Raised when a requested note path escapes the knowledge directory."""


def resolve_note_path(knowledge_dir: Path, requested: str) -> Path:
    if requested is None:
        raise UnsafePathError("missing path")
    raw = unquote(str(requested)).strip()
    if not raw:
        raise UnsafePathError("empty path")
    if "\x00" in raw:
        raise UnsafePathError("invalid path")
    candidate = Path(raw)
    if candidate.is_absolute():
        raise UnsafePathError("absolute paths are not allowed")
    if any(part == ".." for part in candidate.parts):
        raise UnsafePathError("parent directory segments are not allowed")
    knowledge_root = knowledge_dir.resolve()
    resolved = (knowledge_root / candidate).resolve()
    try:
        resolved.relative_to(knowledge_root)
    except ValueError as exc:
        raise UnsafePathError("path escapes knowledge directory") from exc
    if resolved.suffix.lower() != ".md":
        raise UnsafePathError("only markdown notes can be read")
    return resolved
