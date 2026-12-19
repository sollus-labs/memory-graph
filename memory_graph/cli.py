"""Command-line entrypoint for memory-graph."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Mapping, Sequence

from memory_graph.server import create_server
from memory_graph.webdir import default_web_dir


def parse_args(
    argv: Sequence[str] | None = None,
    environ: Mapping[str, str] | None = None,
) -> argparse.Namespace:
    env = os.environ if environ is None else environ
    parser = argparse.ArgumentParser(
        prog="memory-graph",
        description="Read-only 3D knowledge graph explorer for Markdown vaults.",
    )
    parser.add_argument(
        "--host",
        default=env.get("MEMORY_GRAPH_HOST", "127.0.0.1"),
        help="Bind address (env: MEMORY_GRAPH_HOST, default: 127.0.0.1)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(env.get("MEMORY_GRAPH_PORT", "8788")),
        help="Bind port (env: MEMORY_GRAPH_PORT, default: 8788)",
    )
    parser.add_argument(
        "--knowledge-dir",
        default=env.get("MEMORY_GRAPH_DIR"),
        help="Markdown vault directory (env: MEMORY_GRAPH_DIR)",
    )
    parser.add_argument(
        "--web-dir",
        default=env.get("MEMORY_GRAPH_WEB_DIR"),
        help=argparse.SUPPRESS,
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    if not args.knowledge_dir:
        parser.error("knowledge directory is required (--knowledge-dir or MEMORY_GRAPH_DIR)")
    return args


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    knowledge_dir = Path(args.knowledge_dir).expanduser()
    web_dir = Path(args.web_dir).expanduser() if args.web_dir else default_web_dir()
    try:
        server = create_server(
            host=args.host,
            port=args.port,
            knowledge_dir=knowledge_dir,
            web_dir=web_dir,
        )
    except FileNotFoundError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    host, port = server.server_address[:2]
    print(f"memory-graph listening on http://{host}:{port}", flush=True)
    print(f"knowledge dir: {knowledge_dir.resolve()}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nshutting down", flush=True)
    finally:
        server.server_close()
    return 0
