"""Threading HTTP server for the graph API and static frontend."""

from __future__ import annotations

import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from memory_graph.cache import VaultCache
from memory_graph.metrics import PROMETHEUS_CONTENT_TYPE, MetricsRegistry
from memory_graph.paths import UnsafePathError, resolve_note_path
from memory_graph.webdir import default_web_dir


def _json_bytes(payload: Any) -> bytes:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


class MemoryGraphHandler(BaseHTTPRequestHandler):
    cache: VaultCache
    knowledge_dir: Path
    web_dir: Path
    metrics: MetricsRegistry

    server_version = "memory-graph/0.1"
    sys_version = ""

    def log_message(self, format: str, *args: Any) -> None:
        # Keep the default access log, but route it through the base implementation.
        super().log_message(format, *args)

    def send_response(self, code: int, message: str | None = None) -> None:
        route = getattr(self, "_metrics_route", None)
        if route is not None:
            self.metrics.record_request(route, code)
            self._metrics_route = None
        super().send_response(code, message)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        route = unquote(parsed.path)
        self._metrics_route = route
        if route == "/metrics":
            self._handle_metrics()
            return
        if route == "/api/health":
            self._handle_health()
            return
        if route == "/api/graph":
            self._handle_graph()
            return
        if route == "/api/note":
            self._handle_note(parsed.query)
            return
        if route.startswith("/api/"):
            self._send_json(404, {"error": "not found"})
            return
        if route == "/favicon.ico":
            self._serve_static("/favicon.svg")
            return
        self._serve_static(route)

    def _handle_health(self) -> None:
        index = self.cache.get_index()
        self._send_json(200, {"ok": True, "nodes": index["stats"]["node_count"]})

    def _handle_metrics(self) -> None:
        index = self.cache.get_index()
        data = self.metrics.render(index).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", PROMETHEUS_CONTENT_TYPE)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _handle_graph(self) -> None:
        index = self.cache.get_index()
        payload = {
            "nodes": index["nodes"],
            "wikilink_edges": index["wikilink_edges"],
            "semantic_edges": index["semantic_edges"],
            "folders": index["folders"],
            "tags": index["tags"],
            "stats": index["stats"],
        }
        self._send_json(200, payload)

    def _handle_note(self, query: str) -> None:
        params = parse_qs(query, keep_blank_values=True)
        values = params.get("path")
        if not values:
            self._send_json(400, {"error": "missing path"})
            return
        requested = values[0]
        try:
            resolved = resolve_note_path(self.knowledge_dir, requested)
        except UnsafePathError as exc:
            self._send_json(403, {"error": str(exc)})
            return
        if not resolved.is_file():
            self._send_json(404, {"error": "note not found"})
            return
        relpath = resolved.relative_to(self.knowledge_dir.resolve()).as_posix()
        note = self.cache.get_note(relpath)
        if note is None:
            self._send_json(404, {"error": "note not found"})
            return
        self._send_json(200, note)

    def _serve_static(self, route: str) -> None:
        relative = "index.html" if route in {"", "/"} else route.lstrip("/")
        if relative.endswith("/"):
            relative = relative + "index.html"
        web_root = self.web_dir.resolve()
        target = (web_root / relative).resolve()
        try:
            target.relative_to(web_root)
        except ValueError:
            self._send_json(403, {"error": "forbidden"})
            return
        if not target.is_file():
            self.send_error(404, "not found")
            return
        content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if target.suffix in {".js", ".mjs"}:
            content_type = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            content_type = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            content_type = "text/html; charset=utf-8"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, status: int, payload: Any) -> None:
        data = _json_bytes(payload)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


def create_server(
    host: str,
    port: int,
    knowledge_dir: Path,
    web_dir: Path | None = None,
    git_sha: str | None = None,
) -> ThreadingHTTPServer:
    knowledge_dir = Path(knowledge_dir).expanduser().resolve()
    if not knowledge_dir.is_dir():
        raise FileNotFoundError(f"knowledge directory not found: {knowledge_dir}")
    resolved_web = Path(web_dir).resolve() if web_dir else default_web_dir()

    class BoundHandler(MemoryGraphHandler):
        pass

    BoundHandler.cache = VaultCache(knowledge_dir)
    BoundHandler.knowledge_dir = knowledge_dir
    BoundHandler.web_dir = resolved_web
    BoundHandler.metrics = MetricsRegistry(git_sha=git_sha)
    server = ThreadingHTTPServer((host, port), BoundHandler)
    server.daemon_threads = True
    return server
