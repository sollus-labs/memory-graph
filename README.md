# memory-graph

Read-only 3D knowledge graph explorer for Markdown vaults that use `[[wikilinks]]` and YAML frontmatter (Basic Memory, Obsidian, and similar). The backend is Python 3 standard library only. The UI is a local WebGL constellation with no CDN and no Node.js runtime.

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

- Orbit, zoom, and pan the 3D constellation; switch to 2D at any time
- Cartographic Paper (light) and Observatory Dark themes, saved in `localStorage`
- Domain colors follow the top-level folder; locked notes carry an amber halo
- Wikilink edges show directional particles; semantic edges are amber and translucent
- Search with `Cmd+K` or `/`
- Filter by domain, tag, orphans, and 1-hop / 2-hop neighborhood
- Open a note in the reader drawer; click a `[[wikilink]]` chip to fly the camera to that note

## Nix flake

```bash
nix build
nix run -- --knowledge-dir /path/to/vault
nix flake check
```

Supported systems: `x86_64-linux`, `aarch64-linux`, `x86_64-darwin`, `aarch64-darwin`.

The flake exposes `packages.<system>.default` and `packages.<system>.memory-graph`.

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
python3 -m unittest tests.test_memory_graph
```

The fixture vault lives in `tests/fixtures/vault/`.
