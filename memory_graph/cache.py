"""Mtime-based in-memory vault cache."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

from memory_graph.indexer import build_index, vault_fingerprint


class VaultCache:
    def __init__(self, knowledge_dir: Path) -> None:
        self.knowledge_dir = knowledge_dir.resolve()
        self._lock = threading.Lock()
        self._fingerprint: tuple[tuple[str, int, int], ...] | None = None
        self._index: dict[str, Any] | None = None

    def get_index(self) -> dict[str, Any]:
        fingerprint = vault_fingerprint(self.knowledge_dir)
        with self._lock:
            if self._index is not None and fingerprint == self._fingerprint:
                return self._index
            self._index = build_index(self.knowledge_dir)
            self._fingerprint = fingerprint
            return self._index

    def get_note(self, relpath: str) -> dict[str, Any] | None:
        index = self.get_index()
        return index["notes"].get(relpath)
