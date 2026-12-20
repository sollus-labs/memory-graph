# memory-graph

Read-only 3D knowledge graph explorer for Markdown vaults that use `[[wikilinks]]` and YAML frontmatter (Basic Memory, Obsidian, and similar). The backend is Python 3 standard library only. The frontend draws directly on a local Canvas 2D context: a folder-clustered 3D spring layout is perspective-projected through yaw, pitch, FOV, and depth sorting, while 2D morphs every note to a separately relaxed, non-overlapping folder-cluster layout. There is no WebGL engine, CDN, or Node.js runtime.

## Local usage

Python 3.10+ is enough:

```bash
python3 -m memory_graph --knowledge-dir /path/to/vault
```

Then open [http://127.0.0.1:8788](http://127.0.0.1:8788).

| Flag | Environment variable | Default |
| --- | --- | --- |
| `--host` | `MEMORY_GRAPH_HOST` | `127.0.0.1` |
| `--port` | `MEMORY_GRAPH_PORT` | `8788` |
| `--knowledge-dir` | `MEMORY_GRAPH_DIR` | required |

The process never writes inside the knowledge directory. Hidden folders such as `.git/` are skipped.

### HTTP API

- `GET /api/health` — `{ "ok": true, "nodes": N }`
- `GET /api/graph` — nodes, wikilink edges, TF-IDF semantic edges, folders, tags, stats
- `GET /api/note?path=<relpath>` — note body, backlinks, and similar notes

### UI

- Pan the graph by dragging its background; drag a node to pull its connections, then release it back into the force layout. Hold Shift while dragging the background to orbit in 3D
- Zoom from 0.2× to 6× around the pointer, or use the zoom buttons and `+`/`−` keys; `0` resets the camera
- Open `[GRAPH]` to tune Obsidian-inspired center, repel, link-strength, and link-distance forces, plus node size, link thickness, and zoom sensitivity; settings persist in the browser
- Folder landing notes named `index.md` / `_index.md` stay searchable and readable, but are hidden from the graph by default; toggle `SHOW_INDEX_NOTES` to include them
- Optional slow camera drift; the compact, animated wireframe bounds box/axis triad stays in the lower-right corner
- Smoothly morph to a separate 2D layout that keeps every note visible
- Cartographic Paper (light) and Observatory Dark themes, saved in `localStorage`
- Domain colors follow the top-level folder; locked notes carry an amber halo
- Wikilink edges are solid; TF-IDF similarity edges are dashed amber, with focused-link highlighting
- Search with `Cmd+K` or `/`
- Filter by domain, tag, orphans, and 1-hop / 2-hop neighborhood
- Open a note in the resizable reader drawer; click a `[[wikilink]]` chip to fly the camera to that note

## Nix flake

```bash
nix build
nix run -- --knowledge-dir /path/to/vault
nix flake check
```

Supported systems: `x86_64-linux`, `aarch64-linux`, `x86_64-darwin`, `aarch64-darwin`.

The flake exposes `packages.<system>.default` and `packages.<system>.memory-graph`. Its runtime contains only the Python backend and active frontend modules/styles; legacy 3D-renderer bundles under `web/vendor/` are not packaged or loaded.

The browser app uses native ES modules without a frontend bundler: `web/graph/` owns layout, projection, graph relationships, palette and Canvas rendering; `web/ui/` owns the note reader, Markdown, search, and filter HUD. `web/app.js` orchestrates state and events. The stylesheet links are intentionally ordered `tokens.css`, `components.css`, then `wireframe.css` so the current visual cascade is preserved.

## NixOS module

```nix
{
  imports = [ inputs.memory-graph.nixosModules.default ];

  services.memory-graph = {
    enable = true;
    knowledgeDir = "/var/lib/basic-memory";
    host = "127.0.0.1";
    port = 8788;
    memoryMax = "64M";
    cpuQuota = "10%";
    openFirewall = false;
  };
}
```

The unit is hardened with `ProtectSystem=strict`, `ProtectHome=true`, `PrivateTmp=true`, `NoNewPrivileges=true`, and `ReadOnlyPaths` set to the vault. It starts after `network-online.target` and `tailscaled.service`, and it is skipped when `knowledgeDir` does not exist.

## Tests

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
node --test tests-js/*.test.mjs
nix flake check
```

The frontend uses native ES modules without a bundler: `web/graph/` contains
graph layout, projection, relationship, palette, and Canvas-rendering modules;
`web/ui/` contains the HUD, Markdown, reader, and search modules. `web/app.js`
orchestrates shared state. Stylesheets load in tokens/components/wireframe
order, preserving the established cascade. Node.js is used for development and
flake checks only, not by the runtime UI or NixOS service. The fixture vault
lives in `tests/fixtures/vault/`.
