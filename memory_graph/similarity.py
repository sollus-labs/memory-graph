"""Lightweight TF-IDF cosine similarity for semantic graph edges."""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict


TOKEN_RE = re.compile(r"[a-z0-9]{2,}")
STOPWORDS = {
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "for",
    "from",
    "in",
    "into",
    "is",
    "it",
    "of",
    "on",
    "or",
    "that",
    "the",
    "this",
    "to",
    "with",
}

DEFAULT_TOP_K = 5
DEFAULT_THRESHOLD = 0.12


def tokenize(text: str) -> list[str]:
    return [token for token in TOKEN_RE.findall(text.lower()) if token not in STOPWORDS]


def tfidf_vectors(documents: dict[str, str]) -> dict[str, dict[str, float]]:
    tokenized = {doc_id: tokenize(text) for doc_id, text in documents.items()}
    df: Counter[str] = Counter()
    for tokens in tokenized.values():
        df.update(set(tokens))
    n_docs = max(len(documents), 1)
    vectors: dict[str, dict[str, float]] = {}
    for doc_id, tokens in tokenized.items():
        if not tokens:
            vectors[doc_id] = {}
            continue
        tf = Counter(tokens)
        length = len(tokens)
        vector: dict[str, float] = {}
        for term, count in tf.items():
            idf = math.log((n_docs + 1) / (df[term] + 1)) + 1.0
            vector[term] = (count / length) * idf
        vectors[doc_id] = vector
    return vectors


def cosine_similarity(left: dict[str, float], right: dict[str, float]) -> float:
    if not left or not right:
        return 0.0
    if len(left) > len(right):
        left, right = right, left
    dot = 0.0
    for term, weight in left.items():
        other = right.get(term)
        if other is not None:
            dot += weight * other
    if dot == 0.0:
        return 0.0
    norm_left = math.sqrt(sum(weight * weight for weight in left.values()))
    norm_right = math.sqrt(sum(weight * weight for weight in right.values()))
    if norm_left == 0.0 or norm_right == 0.0:
        return 0.0
    return dot / (norm_left * norm_right)


def compute_semantic_edges(
    documents: dict[str, str],
    top_k: int = DEFAULT_TOP_K,
    threshold: float = DEFAULT_THRESHOLD,
) -> list[dict[str, float | str]]:
    vectors = tfidf_vectors(documents)
    ids = list(documents)
    neighbors: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for i, left_id in enumerate(ids):
        for right_id in ids[i + 1 :]:
            score = cosine_similarity(vectors[left_id], vectors[right_id])
            if score < threshold:
                continue
            neighbors[left_id].append((score, right_id))
            neighbors[right_id].append((score, left_id))
    chosen: dict[tuple[str, str], float] = {}
    for doc_id, ranked in neighbors.items():
        ranked.sort(key=lambda item: (-item[0], item[1]))
        for score, other_id in ranked[:top_k]:
            pair = tuple(sorted((doc_id, other_id)))
            previous = chosen.get(pair)
            if previous is None or score > previous:
                chosen[pair] = score
    edges = [
        {"source": source, "target": target, "score": round(score, 4)}
        for (source, target), score in sorted(chosen.items())
    ]
    return edges
