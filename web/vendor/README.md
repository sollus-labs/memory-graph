# Legacy vendored graph libraries

The current explorer does not load these bundles. Graph layout, perspective
projection, 2D flattening, edge drawing, and node rendering are implemented in
`../app.js` with the browser's Canvas 2D API, so the UI works offline without
WebGL, a CDN, or a Node.js runtime. These pinned files remain only as legacy
artifacts from the previous renderer; the Nix package intentionally excludes
them from its runtime output.
