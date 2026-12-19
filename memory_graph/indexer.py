"""Recursive vault scanner and graph builder."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from memory_graph.parser import parse_note
from memory_graph.similarity import compute_semantic_edges


SKIP_DIR_NAMES = {".git"}


def _is_hidden(name: str) -> bool:
    return name.startswith(".")


def iter_markdown_files(knowledge_dir: Path) -> list[Path]:
    files: list[Path] = []
    for root, dirnames, filenames in os.walk(knowledge_dir):
        dirnames[:] = [
            name
            for name in dirnames
            if not _is_hidden(name) and name not in SKIP_DIR_NAMES
        ]
        for filename in filenames:
            if _is_hidden(filename):
                continue
            if not filename.lower().endswith(".md"):
                continue
            files.append(Path(root) / filename)
    files.sort()
    return files


def vault_fingerprint(knowledge_dir: Path) -> tuple[tuple[str, int, int], ...]:
    entries: list[tuple[str, int, int]] = []
    for path in iter_markdown_files(knowledge_dir):
        stat = path.stat()
        relpath = path.relative_to(knowledge_dir).as_posix()
        entries.append((relpath, stat.st_mtime_ns, stat.st_size))
    return tuple(entries)


def _folder_for(relpath: str) -> str:
    if "/" not in relpath:
        return "root"
    return relpath.split("/", 1)[0]


def _candidate_keys(value: str) -> list[str]:
    cleaned = unquote(value).strip().replace("\\", "/")
    cleaned = cleaned.lstrip("./")
    keys = [cleaned.lower()]
    if cleaned.lower().endswith(".md"):
        keys.append(cleaned[:-3].lower())
    else:
        keys.append(f"{cleaned.lower()}.md")
    stem = Path(cleaned).name
    if stem.lower().endswith(".md"):
        stem = stem[:-3]
    keys.append(stem.lower())
    # Preserve order while dropping duplicates.
    seen: set[str] = set()
    ordered: list[str] = []
    for key in keys:
        if key and key not in seen:
            seen.add(key)
            ordered.append(key)
    return ordered


class LinkResolver:
    def __init__(self, notes: dict[str, dict[str, Any]]) -> None:
        self.notes = notes
        self.by_path: dict[str, str] = {}
        self.by_stem: dict[str, list[str]] = {}
        self.by_title: dict[str, list[str]] = {}
        for relpath, note in notes.items():
            self.by_path[relpath.lower()] = relpath
            no_ext = relpath[:-3] if relpath.lower().endswith(".md") else relpath
            self.by_path[no_ext.lower()] = relpath
            self.by_stem.setdefault(note["stem"].lower(), []).append(relpath)
            self.by_title.setdefault(note["title"].lower(), []).append(relpath)

    def resolve(self, target: str, source_relpath: str) -> str | None:
        raw = unquote(target).strip().replace("\\", "/")
        if not raw:
            return None
        source_dir = str(Path(source_relpath).parent).replace("\\", "/")
        if source_dir == ".":
            source_dir = ""

        relative_candidates = []
        if source_dir:
            relative_candidates.append(f"{source_dir}/{raw}")
        relative_candidates.append(raw)
        for candidate in relative_candidates:
            normalized = str(Path(candidate)).replace("\\", "/")
            if normalized.startswith("../"):
                continue
            hit = self.by_path.get(normalized.lower())
            if hit:
                return hit
            if not normalized.lower().endswith(".md"):
                hit = self.by_path.get(f"{normalized.lower()}.md")
                if hit:
                    return hit

        for key in _candidate_keys(raw):
            path_hit = self.by_path.get(key)
            if path_hit:
                return path_hit

        stem = Path(raw).name
        if stem.lower().endswith(".md"):
            stem = stem[:-3]
        stem_hits = self.by_stem.get(stem.lower(), [])
        if len(stem_hits) == 1:
            return stem_hits[0]
        if len(stem_hits) > 1:
            return _prefer_same_folder(stem_hits, source_relpath)

        title_hits = self.by_title.get(raw.lower(), [])
        if not title_hits:
            title_hits = self.by_title.get(stem.lower(), [])
        if len(title_hits) == 1:
            return title_hits[0]
        if len(title_hits) > 1:
            return _prefer_same_folder(title_hits, source_relpath)
        return None


def _prefer_same_folder(candidates: list[str], source_relpath: str) -> str:
    source_folder = _folder_for(source_relpath)
    same = [path for path in candidates if _folder_for(path) == source_folder]
    pool = same or candidates
    return sorted(pool, key=lambda path: (path.count("/"), len(path), path.lower()))[0]


def _resolve_markdown_href(href: str, source_relpath: str) -> str:
    source_dir = Path(source_relpath).parent
    combined = (source_dir / href).as_posix()
    parts: list[str] = []
    for part in combined.split("/"):
        if part in {"", "."}:
            continue
        if part == "..":
            if parts:
                parts.pop()
            continue
        parts.append(part)
    return "/".join(parts)


def build_index(knowledge_dir: Path) -> dict[str, Any]:
    knowledge_dir = knowledge_dir.resolve()
    notes: dict[str, dict[str, Any]] = {}
    documents: dict[str, str] = {}

    for path in iter_markdown_files(knowledge_dir):
        relpath = path.relative_to(knowledge_dir).as_posix()
        text = path.read_text(encoding="utf-8", errors="replace")
        parsed = parse_note(text, relpath)
        stat = path.stat()
        notes[relpath] = {
            "id": relpath,
            "path": relpath,
            "title": parsed["title"],
            "folder": _folder_for(relpath),
            "tags": parsed["tags"],
            "locked": parsed["locked"],
            "frontmatter": parsed["frontmatter"],
            "word_count": parsed["word_count"],
            "mtime": stat.st_mtime,
            "markdown": parsed["markdown"],
            "wikilinks": parsed["wikilinks"],
            "markdown_links": parsed["markdown_links"],
            "snippet": parsed["snippet"],
            "stem": parsed["stem"],
        }
        documents[relpath] = f"{parsed['title']}\n{parsed['markdown']}"

    resolver = LinkResolver(notes)
    outgoing: dict[str, list[dict[str, Any]]] = {relpath: [] for relpath in notes}
    incoming: dict[str, list[str]] = {relpath: [] for relpath in notes}
    edge_keys: set[tuple[str, str]] = set()
    wikilink_edges: list[dict[str, Any]] = []

    for relpath, note in notes.items():
        seen_targets: set[str] = set()
        for link in note["wikilinks"]:
            resolved = resolver.resolve(str(link["target"]), relpath)
            outgoing[relpath].append(
                {
                    "target": link["target"],
                    "alias": link["alias"],
                    "resolved": resolved,
                    "kind": "wikilink",
                }
            )
            if resolved and resolved != relpath and resolved not in seen_targets:
                seen_targets.add(resolved)
                key = (relpath, resolved)
                if key not in edge_keys:
                    edge_keys.add(key)
                    wikilink_edges.append(
                        {
                            "source": relpath,
                            "target": resolved,
                            "alias": link["alias"],
                        }
                    )
                    incoming[resolved].append(relpath)
        for link in note["markdown_links"]:
            candidate = _resolve_markdown_href(link["href"], relpath)
            resolved = candidate if candidate in notes else resolver.resolve(candidate, relpath)
            outgoing[relpath].append(
                {
                    "target": link["href"],
                    "alias": link["label"] or None,
                    "resolved": resolved,
                    "kind": "markdown",
                }
            )
            if resolved and resolved != relpath and resolved not in seen_targets:
                seen_targets.add(resolved)
                key = (relpath, resolved)
                if key not in edge_keys:
                    edge_keys.add(key)
                    wikilink_edges.append(
                        {
                            "source": relpath,
                            "target": resolved,
                            "alias": link["label"] or None,
                        }
                    )
                    incoming[resolved].append(relpath)

    semantic_edges = compute_semantic_edges(documents)
    similar_map: dict[str, list[dict[str, Any]]] = {relpath: [] for relpath in notes}
    for edge in semantic_edges:
        similar_map[edge["source"]].append(
            {"path": edge["target"], "score": edge["score"]}
        )
        similar_map[edge["target"]].append(
            {"path": edge["source"], "score": edge["score"]}
        )
    for relpath in similar_map:
        similar_map[relpath].sort(key=lambda item: (-item["score"], item["path"]))

    nodes: list[dict[str, Any]] = []
    folders: set[str] = set()
    tags: set[str] = set()
    orphan_count = 0
    for relpath, note in notes.items():
        in_degree = len(incoming[relpath])
        out_degree = len({item["resolved"] for item in outgoing[relpath] if item["resolved"]})
        degree = in_degree + out_degree
        if degree == 0:
            orphan_count += 1
        folders.add(note["folder"])
        tags.update(note["tags"])
        nodes.append(
            {
                "id": note["id"],
                "path": note["path"],
                "title": note["title"],
                "folder": note["folder"],
                "tags": note["tags"],
                "locked": note["locked"],
                "frontmatter": note["frontmatter"],
                "word_count": note["word_count"],
                "mtime": note["mtime"],
                "in_degree": in_degree,
                "out_degree": out_degree,
                "degree": degree,
                "backlinks": sorted(set(incoming[relpath])),
                "snippet": note["snippet"],
            }
        )

    nodes.sort(key=lambda item: item["path"].lower())
    indexed_at = datetime.now(timezone.utc).isoformat()
    public_notes = {}
    for relpath, note in notes.items():
        public_notes[relpath] = {
            "path": relpath,
            "title": note["title"],
            "folder": note["folder"],
            "tags": note["tags"],
            "locked": note["locked"],
            "frontmatter": note["frontmatter"],
            "markdown": note["markdown"],
            "outgoing_links": outgoing[relpath],
            "backlinks": [
                {
                    "path": source,
                    "title": notes[source]["title"],
                }
                for source in sorted(set(incoming[relpath]))
            ],
            "similar_notes": [
                {
                    "path": item["path"],
                    "title": notes[item["path"]]["title"],
                    "score": item["score"],
                }
                for item in similar_map[relpath]
            ],
        }

    return {
        "nodes": nodes,
        "wikilink_edges": wikilink_edges,
        "semantic_edges": semantic_edges,
        "folders": sorted(folders),
        "tags": sorted(tags, key=str.lower),
        "stats": {
            "node_count": len(nodes),
            "wikilink_count": len(wikilink_edges),
            "semantic_count": len(semantic_edges),
            "orphan_count": orphan_count,
            "indexed_at": indexed_at,
        },
        "notes": public_notes,
    }
