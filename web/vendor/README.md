# Vendored frontend libraries

These files are pinned so the UI works offline and over Tailscale with no CDN
and no Node.js runtime on the server.

- `3d-force-graph.min.js` — [3d-force-graph](https://github.com/vasturiano/3d-force-graph) v1.79.0 UMD bundle.
  The bundle already includes Three.js, so the page loads this file alone.
- `three.min.js` — Three.js r160 UMD build, vendored for reference and pinned
  alongside the graph library. The UI does not load it separately, which avoids
  duplicate-runtime warnings.
