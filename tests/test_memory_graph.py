"""Tests for the memory-graph indexer, cache, and HTTP API."""

from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from http.client import HTTPConnection
from pathlib import Path

from memory_graph.cache import VaultCache
from memory_graph.indexer import build_index
from memory_graph.parser import parse_markdown_links, parse_note, parse_wikilinks
from memory_graph.server import create_server
from memory_graph.similarity import compute_semantic_edges, cosine_similarity, tfidf_vectors


FIXTURE_VAULT = Path(__file__).resolve().parent / "fixtures" / "vault"


class ParserTests(unittest.TestCase):
    def test_parse_frontmatter_scalars_and_lists(self) -> None:
        text = (
            "---\n"
            "title: Alpha Project\n"
            "tags:\n"
            "  - work\n"
            "  - graph\n"
            "locked: true\n"
            "priority: 2\n"
            "status: active\n"
            "---\n"
            "\n"
            "# Body\n"
            "Hello world.\n"
        )
        note = parse_note(text, relpath="projects/Alpha Project.md")
        self.assertEqual(note["title"], "Alpha Project")
        self.assertEqual(note["tags"], ["work", "graph"])
        self.assertTrue(note["locked"])
        self.assertEqual(note["frontmatter"]["priority"], 2)
        self.assertEqual(note["frontmatter"]["status"], "active")
        self.assertIn("Hello world.", note["markdown"])
        self.assertNotIn("title:", note["markdown"])

    def test_inline_tag_list_and_missing_title_falls_back_to_stem(self) -> None:
        text = "---\ntags: [hub, index]\n---\n\nJust a body.\n"
        note = parse_note(text, relpath="Home.md")
        self.assertEqual(note["title"], "Home")
        self.assertEqual(note["tags"], ["hub", "index"])
        self.assertFalse(note["locked"])

    def test_parse_wikilinks_with_alias_path_and_heading(self) -> None:
        body = (
            "See [[projects/Alpha Project]], [[Meeting Notes|standup notes]], "
            "and [[Beta Spec#Goals]]. Ignore [[]] empty."
        )
        links = parse_wikilinks(body)
        targets = [(item["target"], item["alias"]) for item in links]
        self.assertIn(("projects/Alpha Project", None), targets)
        self.assertIn(("Meeting Notes", "standup notes"), targets)
        self.assertIn(("Beta Spec", None), targets)

    def test_parse_relative_markdown_links(self) -> None:
        body = (
            "Read [research draft](notes/Research.md) and "
            "[home](../Home.md#top). Skip [ext](https://example.com) "
            "and images ![pic](pic.png)."
        )
        links = parse_markdown_links(body)
        hrefs = [item["href"] for item in links]
        self.assertEqual(hrefs, ["notes/Research.md", "../Home.md"])


class IndexerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.index = build_index(FIXTURE_VAULT)

    def test_skips_hidden_directories_and_git(self) -> None:
        paths = {node["path"] for node in self.index["nodes"]}
        self.assertNotIn(".hidden/Secret.md", paths)
        self.assertNotIn(".git/dummy.md", paths)
        self.assertEqual(len(paths), 6)

    def test_node_metadata_fields(self) -> None:
        by_path = {node["path"]: node for node in self.index["nodes"]}
        alpha = by_path["projects/Alpha Project.md"]
        self.assertEqual(alpha["id"], "projects/Alpha Project.md")
        self.assertEqual(alpha["title"], "Alpha Project")
        self.assertEqual(alpha["folder"], "projects")
        self.assertEqual(alpha["tags"], ["work", "graph"])
        self.assertFalse(alpha["locked"])
        self.assertGreater(alpha["word_count"], 10)
        self.assertIsInstance(alpha["mtime"], float)
        self.assertIn("snippet", alpha)
        self.assertIn("frontmatter", alpha)
        home = by_path["Home.md"]
        self.assertEqual(home["folder"], "root")

    def test_locked_note_flag(self) -> None:
        by_path = {node["path"]: node for node in self.index["nodes"]}
        self.assertTrue(by_path["projects/Beta Spec.md"]["locked"])

    def test_wikilink_resolution_by_path_stem_title_and_alias(self) -> None:
        edges = {
            (edge["source"], edge["target"]) for edge in self.index["wikilink_edges"]
        }
        self.assertIn(("Home.md", "projects/Alpha Project.md"), edges)
        self.assertIn(("Home.md", "notes/Meeting Notes.md"), edges)
        self.assertIn(("Home.md", "notes/Research.md"), edges)
        self.assertIn(("projects/Alpha Project.md", "projects/Beta Spec.md"), edges)
        self.assertIn(("projects/Alpha Project.md", "Home.md"), edges)
        self.assertIn(("projects/Beta Spec.md", "projects/Alpha Project.md"), edges)
        self.assertIn(("projects/Beta Spec.md", "notes/Meeting Notes.md"), edges)
        self.assertIn(("notes/Meeting Notes.md", "projects/Alpha Project.md"), edges)

    def test_degrees_backlinks_and_orphans(self) -> None:
        by_path = {node["path"]: node for node in self.index["nodes"]}
        alpha = by_path["projects/Alpha Project.md"]
        self.assertGreaterEqual(alpha["in_degree"], 2)
        self.assertGreaterEqual(alpha["out_degree"], 2)
        self.assertEqual(alpha["degree"], alpha["in_degree"] + alpha["out_degree"])
        self.assertIn("Home.md", alpha["backlinks"])
        orphan = by_path["journal/Orphan Idea.md"]
        self.assertEqual(orphan["degree"], 0)
        self.assertEqual(orphan["backlinks"], [])
        self.assertEqual(self.index["stats"]["orphan_count"], 1)

    def test_graph_payload_contains_folders_tags_and_stats(self) -> None:
        self.assertIn("projects", self.index["folders"])
        self.assertIn("root", self.index["folders"])
        self.assertIn("graph", self.index["tags"])
        stats = self.index["stats"]
        self.assertEqual(stats["node_count"], 6)
        self.assertEqual(stats["wikilink_count"], len(self.index["wikilink_edges"]))
        self.assertEqual(stats["semantic_count"], len(self.index["semantic_edges"]))
        self.assertIn("indexed_at", stats)


class SimilarityTests(unittest.TestCase):
    def test_cosine_similarity_identical_and_orthogonal(self) -> None:
        self.assertAlmostEqual(cosine_similarity({"a": 1.0}, {"a": 1.0}), 1.0)
        self.assertAlmostEqual(cosine_similarity({"a": 1.0}, {"b": 1.0}), 0.0)

    def test_tfidf_ranks_related_notes_above_orphan(self) -> None:
        docs = {
            "alpha": "knowledge graph embeddings vector similarity markdown notes",
            "research": "knowledge graph embeddings vector similarity cosine neighborhoods",
            "orphan": "saffron rye flour pickled walnuts cardamom pods grocery",
        }
        vectors = tfidf_vectors(docs)
        related = cosine_similarity(vectors["alpha"], vectors["research"])
        unrelated = cosine_similarity(vectors["alpha"], vectors["orphan"])
        self.assertGreater(related, unrelated)
        self.assertGreater(related, 0.2)

    def test_semantic_edges_connect_alpha_and_research(self) -> None:
        index = build_index(FIXTURE_VAULT)
        pairs = {
            frozenset((edge["source"], edge["target"]))
            for edge in index["semantic_edges"]
        }
        self.assertIn(
            frozenset(
                ("projects/Alpha Project.md", "notes/Research.md")
            ),
            pairs,
        )
        for edge in index["semantic_edges"]:
            self.assertGreaterEqual(edge["score"], 0.12)
            self.assertLessEqual(edge["score"], 1.0)
            self.assertNotEqual(edge["source"], edge["target"])


class CacheTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = Path(tempfile.mkdtemp(prefix="memory-graph-cache-"))
        shutil.copytree(FIXTURE_VAULT, self.tmpdir, dirs_exist_ok=True)
        self.cache = VaultCache(self.tmpdir)

    def tearDown(self) -> None:
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_cache_reuses_index_until_mtime_changes(self) -> None:
        first = self.cache.get_index()
        second = self.cache.get_index()
        self.assertIs(first, second)
        target = self.tmpdir / "Home.md"
        original = target.read_text(encoding="utf-8")
        target.write_text(original + "\nExtra sentence about cache invalidation.\n", encoding="utf-8")
        os.utime(target, (time.time() + 5, time.time() + 5))
        third = self.cache.get_index()
        self.assertIsNot(first, third)
        home_before = next(node for node in first["nodes"] if node["path"] == "Home.md")
        home_after = next(node for node in third["nodes"] if node["path"] == "Home.md")
        self.assertGreater(home_after["word_count"], home_before["word_count"])

    def test_cache_detects_added_and_removed_files(self) -> None:
        first = self.cache.get_index()
        self.assertEqual(first["stats"]["node_count"], 6)
        added = self.tmpdir / "notes" / "New Note.md"
        added.write_text("---\ntitle: New Note\n---\n\nLinks to [[Home]].\n", encoding="utf-8")
        second = self.cache.get_index()
        self.assertEqual(second["stats"]["node_count"], 7)
        added.unlink()
        third = self.cache.get_index()
        self.assertEqual(third["stats"]["node_count"], 6)


class HttpApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = create_server(
            host="127.0.0.1",
            port=0,
            knowledge_dir=FIXTURE_VAULT,
            web_dir=Path(__file__).resolve().parents[1] / "web",
        )
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def _get(self, path: str) -> tuple[int, dict | str, str]:
        conn = HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("GET", path)
        response = conn.getresponse()
        body = response.read()
        content_type = response.getheader("Content-Type", "")
        conn.close()
        if "application/json" in content_type:
            return response.status, json.loads(body.decode("utf-8")), content_type
        return response.status, body.decode("utf-8", errors="replace"), content_type

    def test_health(self) -> None:
        status, payload, _ = self._get("/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(payload["ok"], True)
        self.assertEqual(payload["nodes"], 6)

    def test_metrics_endpoint_exposes_prometheus_metrics(self) -> None:
        health_status, _, _ = self._get("/api/health")
        self.assertEqual(health_status, 200)

        status, body, content_type = self._get("/metrics")
        self.assertEqual(status, 200)
        self.assertIn("text/plain", content_type)
        self.assertIn("version=0.0.4", content_type)
        self.assertIn('app_build_info{app="memory-graph",sha="', body)
        self.assertIn("memory_graph_notes_total 6\n", body)
        self.assertIn('memory_graph_edges_total{kind="wikilink"} ', body)
        self.assertIn('memory_graph_edges_total{kind="semantic"} ', body)
        self.assertIn(
            'memory_graph_http_requests_total{path="/api/health",status="200"} ',
            body,
        )

    def test_metrics_uses_git_sha_env_and_tracks_request_statuses(self) -> None:
        previous = os.environ.get("GIT_SHA")
        os.environ["GIT_SHA"] = "abc1234"
        try:
            server = create_server(
                host="127.0.0.1",
                port=0,
                knowledge_dir=FIXTURE_VAULT,
                web_dir=Path(__file__).resolve().parents[1] / "web",
            )
        finally:
            if previous is None:
                os.environ.pop("GIT_SHA", None)
            else:
                os.environ["GIT_SHA"] = previous

        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            def fetch(path: str) -> tuple[int, str]:
                conn = HTTPConnection("127.0.0.1", port, timeout=5)
                conn.request("GET", path)
                resp = conn.getresponse()
                text = resp.read().decode("utf-8", errors="replace")
                conn.close()
                return resp.status, text

            self.assertEqual(fetch("/api/health")[0], 200)
            self.assertEqual(fetch("/api/does-not-exist")[0], 404)
            status, body = fetch("/metrics")
            self.assertEqual(status, 200)
            self.assertIn('app_build_info{app="memory-graph",sha="abc1234"} 1\n', body)
            self.assertIn(
                'memory_graph_http_requests_total{path="/api/health",status="200"} 1\n',
                body,
            )
            self.assertIn(
                'memory_graph_http_requests_total{path="/api/*",status="404"} 1\n',
                body,
            )
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

    def test_graph_endpoint(self) -> None:
        status, payload, _ = self._get("/api/graph")
        self.assertEqual(status, 200)
        self.assertEqual(len(payload["nodes"]), 6)
        self.assertTrue(payload["wikilink_edges"])
        self.assertIn("semantic_edges", payload)
        self.assertIn("folders", payload)
        self.assertIn("tags", payload)
        self.assertEqual(payload["stats"]["node_count"], 6)

    def test_note_endpoint(self) -> None:
        query = urllib.parse.urlencode({"path": "projects/Alpha Project.md"})
        status, payload, _ = self._get(f"/api/note?{query}")
        self.assertEqual(status, 200)
        self.assertEqual(payload["title"], "Alpha Project")
        self.assertIn("knowledge graph embeddings", payload["markdown"])
        self.assertTrue(payload["outgoing_links"])
        self.assertTrue(payload["backlinks"])
        self.assertIn("similar_notes", payload)
        self.assertNotIn("---", payload["markdown"][:4])

    def test_note_path_traversal_is_rejected(self) -> None:
        attacks = [
            "../Home.md",
            "..%2FHome.md",
            "/etc/passwd",
            "projects/../../Home.md",
            "projects/Alpha Project.md/../../.hidden/Secret.md",
        ]
        for attack in attacks:
            query = urllib.parse.urlencode({"path": attack})
            status, payload, _ = self._get(f"/api/note?{query}")
            self.assertIn(status, (400, 403, 404), msg=attack)
            if isinstance(payload, dict):
                self.assertNotIn("markdown", payload)

    def test_missing_note_returns_404(self) -> None:
        query = urllib.parse.urlencode({"path": "does-not-exist.md"})
        status, payload, _ = self._get(f"/api/note?{query}")
        self.assertEqual(status, 404)
        self.assertIn("error", payload)

    def test_serves_frontend_index(self) -> None:
        status, body, content_type = self._get("/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", content_type)
        self.assertIn("memory-graph", body.lower())
        self.assertRegex(body, r'<canvas\b(?=[^>]*\bid="graph")')
        self.assertIn('id="graph-axes"', body)
        self.assertIn('type="module" src="app.js"', body)
        self.assertIn('id="projection-mode"', body)
        self.assertIn('id="graph-settings-toggle"', body)
        self.assertIn('id="index-notes-toggle"', body)
        self.assertIn('id="reader-resize-handle"', body)
        self.assertIn('id="stage-controls"', body)
        stage_match = re.search(
            r'<div class="stage-controls" id="stage-controls">(.*?)</div>\s*<div id="hover-tooltip"',
            body,
            re.DOTALL,
        )
        self.assertIsNotNone(stage_match, msg="stage-controls must wrap HUD and command bar only")
        stage_inner = stage_match.group(1)
        self.assertIn('class="projection-hud"', stage_inner)
        self.assertIn('id="command-bar"', stage_inner)
        self.assertNotIn("hover-tooltip", stage_inner)
        self.assertIn('class="camera-controls-row"', body)
        self.assertIn('data-setting="centerStrength"', body)
        self.assertIn('data-setting="linkDistance"', body)
        self.assertIn('href="styles/tokens.css"', body)
        self.assertIn('href="styles/components.css"', body)
        self.assertIn('href="styles/wireframe.css"', body)
        self.assertNotIn("3d-force-graph.min.js", body)

        for asset in (
            "/app.js",
            "/graph/layout.mjs",
            "/graph/forces.mjs",
            "/graph/canvas.mjs",
            "/graph/model.mjs",
            "/graph/palette.mjs",
            "/graph/projection.mjs",
            "/graph/renderer.mjs",
            "/ui/hud.mjs",
            "/ui/markdown.mjs",
            "/ui/reader.mjs",
            "/ui/search.mjs",
        ):
            with self.subTest(asset=asset):
                asset_status, content, asset_type = self._get(asset)
                self.assertEqual(asset_status, 200)
                self.assertIn("javascript", asset_type)
                self.assertTrue(content.strip())
        for asset in ("/styles/tokens.css", "/styles/components.css", "/styles/wireframe.css"):
            with self.subTest(asset=asset):
                asset_status, content, asset_type = self._get(asset)
                self.assertEqual(asset_status, 200)
                self.assertIn("text/css", asset_type)
                self.assertTrue(content.strip())

    def test_knowledge_dir_is_never_written(self) -> None:
        before = {
            path: path.stat().st_mtime_ns
            for path in FIXTURE_VAULT.rglob("*")
            if path.is_file()
        }
        self._get("/api/graph")
        query = urllib.parse.urlencode({"path": "Home.md"})
        self._get(f"/api/note?{query}")
        after = {
            path: path.stat().st_mtime_ns
            for path in FIXTURE_VAULT.rglob("*")
            if path.is_file()
        }
        self.assertEqual(before, after)


class CliEnvTests(unittest.TestCase):
    def test_cli_reads_environment_defaults(self) -> None:
        from memory_graph.cli import parse_args

        env = {
            "MEMORY_GRAPH_HOST": "0.0.0.0",
            "MEMORY_GRAPH_PORT": "9999",
            "MEMORY_GRAPH_DIR": str(FIXTURE_VAULT),
        }
        args = parse_args([], environ=env)
        self.assertEqual(args.host, "0.0.0.0")
        self.assertEqual(args.port, 9999)
        self.assertEqual(Path(args.knowledge_dir), FIXTURE_VAULT)


if __name__ == "__main__":
    unittest.main()
