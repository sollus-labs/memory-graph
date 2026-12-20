"""Prometheus text exposition metrics for memory-graph."""

from __future__ import annotations

import os
import threading
from collections import Counter
from typing import Any, Mapping

PROMETHEUS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8"

_KNOWN_ROUTES = frozenset({
    "/",
    "/api/health",
    "/api/graph",
    "/api/note",
    "/metrics",
})


def _escape_label(value: str) -> str:
    return value.replace("\\", "\\\\").replace("\n", "\\n").replace('"', '\\"')


def normalize_metrics_path(route: str) -> str:
    """Bound label cardinality while preserving key API and probe routes."""
    if route in {"", "/"}:
        return "/"
    if route in _KNOWN_ROUTES:
        return route
    if route.startswith("/api/"):
        return "/api/*"
    return "/static"


class MetricsRegistry:
    """Thread-safe in-memory Prometheus metrics collector."""

    def __init__(self, git_sha: str | None = None) -> None:
        raw_sha = os.environ.get("GIT_SHA", "dev") if git_sha is None else git_sha
        self.git_sha = (raw_sha or "dev").strip() or "dev"
        self._lock = threading.Lock()
        self._http_requests: Counter[tuple[str, int]] = Counter()

    def record_request(self, route: str, status: int) -> None:
        normalized = normalize_metrics_path(route)
        with self._lock:
            self._http_requests[(normalized, int(status))] += 1

    def render(self, index: Mapping[str, Any]) -> str:
        stats = index["stats"]
        notes_total = int(stats["node_count"])
        wikilink_edges = int(stats["wikilink_count"])
        semantic_edges = int(stats["semantic_count"])

        with self._lock:
            request_counts = sorted(self._http_requests.items())

        lines = [
            "# HELP app_build_info Application build metadata.",
            "# TYPE app_build_info gauge",
            f'app_build_info{{app="memory-graph",sha="{_escape_label(self.git_sha)}"}} 1',
            "# HELP memory_graph_notes_total Total number of indexed Markdown notes.",
            "# TYPE memory_graph_notes_total gauge",
            f"memory_graph_notes_total {notes_total}",
            "# HELP memory_graph_edges_total Total number of graph edges by kind.",
            "# TYPE memory_graph_edges_total gauge",
            f'memory_graph_edges_total{{kind="wikilink"}} {wikilink_edges}',
            f'memory_graph_edges_total{{kind="semantic"}} {semantic_edges}',
            "# HELP memory_graph_http_requests_total Total HTTP requests served by path and status.",
            "# TYPE memory_graph_http_requests_total counter",
        ]
        for (path, status), count in request_counts:
            lines.append(
                f'memory_graph_http_requests_total{{path="{_escape_label(path)}",status="{status}"}} {count}'
            )
        return "\n".join(lines) + "\n"
