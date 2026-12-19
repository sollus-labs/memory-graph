"""Pure-Python Markdown, YAML frontmatter, and link parsing."""

from __future__ import annotations

import re
from typing import Any


FRONTMATTER_RE = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*\r?\n?", re.DOTALL)
WIKILINK_RE = re.compile(r"\[\[([^\[\]]+?)\]\]")
MARKDOWN_LINK_RE = re.compile(r"(?<!!)\[([^\]]*)\]\(([^)]+)\)")
WORD_RE = re.compile(r"[A-Za-z0-9_]+(?:'[A-Za-z0-9_]+)?")
HEADING_RE = re.compile(r"^#{1,6}\s+", re.MULTILINE)


def parse_scalar(raw: str) -> Any:
    value = raw.strip()
    if not value:
        return ""
    if (value.startswith('"') and value.endswith('"')) or (
        value.startswith("'") and value.endswith("'")
    ):
        return value[1:-1]
    lowered = value.lower()
    if lowered in {"true", "yes"}:
        return True
    if lowered in {"false", "no"}:
        return False
    if lowered in {"null", "~", "none"}:
        return None
    if re.fullmatch(r"-?\d+", value):
        return int(value)
    if re.fullmatch(r"-?\d+\.\d+", value):
        return float(value)
    if value.startswith("[") and value.endswith("]"):
        inner = value[1:-1].strip()
        if not inner:
            return []
        return [parse_scalar(part) for part in _split_inline_list(inner)]
    return value


def _split_inline_list(inner: str) -> list[str]:
    parts: list[str] = []
    current: list[str] = []
    quote: str | None = None
    for char in inner:
        if quote:
            current.append(char)
            if char == quote:
                quote = None
            continue
        if char in {'"', "'"}:
            quote = char
            current.append(char)
            continue
        if char == ",":
            parts.append("".join(current).strip())
            current = []
            continue
        current.append(char)
    if current or inner.endswith(","):
        parts.append("".join(current).strip())
    return [part for part in parts if part]


def parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    match = FRONTMATTER_RE.match(text)
    if not match:
        return {}, text
    raw = match.group(1)
    body = text[match.end() :]
    data: dict[str, Any] = {}
    current_list_key: str | None = None
    for line in raw.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        list_item = re.match(r"^[ \t]*-[ \t]+(.*)$", line)
        if list_item and current_list_key is not None:
            existing = data.get(current_list_key)
            if not isinstance(existing, list):
                existing = []
                data[current_list_key] = existing
            existing.append(parse_scalar(list_item.group(1)))
            continue
        keyed = re.match(r"^([A-Za-z0-9_][A-Za-z0-9_ \-]*):[ \t]*(.*)$", line)
        if not keyed:
            current_list_key = None
            continue
        key = keyed.group(1).strip()
        rest = keyed.group(2)
        if rest == "":
            data[key] = []
            current_list_key = key
            continue
        data[key] = parse_scalar(rest)
        current_list_key = None
    return data, body


def normalize_tags(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        tags = [str(item).strip() for item in value if str(item).strip()]
    else:
        tags = [part.strip() for part in str(value).split(",") if part.strip()]
    seen: set[str] = set()
    ordered: list[str] = []
    for tag in tags:
        key = tag.lower()
        if key in seen:
            continue
        seen.add(key)
        ordered.append(tag)
    return ordered


def parse_wikilinks(text: str) -> list[dict[str, str | None]]:
    links: list[dict[str, str | None]] = []
    for match in WIKILINK_RE.finditer(text):
        inner = match.group(1).strip()
        if not inner:
            continue
        alias: str | None = None
        target = inner
        if "|" in inner:
            target, alias = inner.split("|", 1)
            target = target.strip()
            alias = alias.strip() or None
        if "#" in target:
            target = target.split("#", 1)[0].strip()
        if not target:
            continue
        links.append({"target": target, "alias": alias, "raw": match.group(0)})
    return links


def parse_markdown_links(text: str) -> list[dict[str, str]]:
    links: list[dict[str, str]] = []
    for match in MARKDOWN_LINK_RE.finditer(text):
        label = match.group(1).strip()
        href = match.group(2).strip()
        if href.startswith("<") and href.endswith(">"):
            href = href[1:-1].strip()
        href = href.split()[0] if href else href
        if not href or href.startswith("#"):
            continue
        lowered = href.lower()
        if lowered.startswith(("http://", "https://", "mailto:", "ftp://")):
            continue
        path_part = href.split("#", 1)[0]
        if not path_part.lower().endswith(".md"):
            continue
        links.append({"label": label, "href": path_part})
    return links


def word_count(text: str) -> int:
    return len(WORD_RE.findall(text))


def make_snippet(markdown: str, limit: int = 180) -> str:
    text = WIKILINK_RE.sub(lambda m: m.group(1).split("|")[-1], markdown)
    text = MARKDOWN_LINK_RE.sub(lambda m: m.group(1), text)
    text = HEADING_RE.sub("", text)
    text = re.sub(r"[`*_>#-]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text
    clipped = text[: limit - 1].rsplit(" ", 1)[0]
    return clipped + "…"


def parse_note(text: str, relpath: str) -> dict[str, Any]:
    frontmatter, body = parse_frontmatter(text)
    stem = relpath.rsplit("/", 1)[-1]
    if stem.lower().endswith(".md"):
        stem = stem[:-3]
    title_value = frontmatter.get("title")
    title = str(title_value).strip() if title_value not in (None, "") else stem
    locked_value = frontmatter.get("locked", False)
    locked = bool(locked_value) if not isinstance(locked_value, str) else locked_value.lower() in {
        "true",
        "yes",
        "1",
    }
    tags = normalize_tags(frontmatter.get("tags"))
    markdown = body.lstrip("\n")
    return {
        "title": title,
        "tags": tags,
        "locked": locked,
        "frontmatter": frontmatter,
        "markdown": markdown,
        "wikilinks": parse_wikilinks(markdown),
        "markdown_links": parse_markdown_links(markdown),
        "word_count": word_count(markdown),
        "snippet": make_snippet(markdown),
        "stem": stem,
    }
