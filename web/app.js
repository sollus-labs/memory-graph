(() => {
  const THEME_KEY = "memory-graph-theme";
  const DOMAIN_COLORS = {
    "bdk-main-work": "#0F766E",
    bdk_research: "#1D4ED8",
    blocksci: "#7C3AED",
    coinswap: "#D97707",
    general: "#475569",
    agents: "#BE123C",
    root: "#475569",
  };
  const FALLBACK_COLORS = [
    "#0F766E",
    "#1D4ED8",
    "#7C3AED",
    "#D97707",
    "#475569",
    "#BE123C",
    "#0E7490",
    "#4338CA",
  ];

  const state = {
    graph: null,
    nodesById: new Map(),
    dim: 3,
    edgeMode: "both",
    folders: new Set(),
    tag: "",
    showOrphans: true,
    selectedId: null,
    hoverId: null,
    depth: "all",
    searchIndex: 0,
    theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
  };

  const els = {
    graph: document.getElementById("graph"),
    labelLayer: document.getElementById("label-layer"),
    tooltip: document.getElementById("hover-tooltip"),
    tooltipDot: document.getElementById("tooltip-dot"),
    tooltipPath: document.getElementById("tooltip-path"),
    tooltipTitle: document.getElementById("tooltip-title"),
    tooltipMeta: document.getElementById("tooltip-meta"),
    domainList: document.getElementById("domain-list"),
    folderCount: document.getElementById("folder-count"),
    tagChips: document.getElementById("tag-chips"),
    orphansToggle: document.getElementById("orphans-toggle"),
    stats: {
      nodes: document.getElementById("stat-nodes"),
      wikilinks: document.getElementById("stat-wikilinks"),
      semantic: document.getElementById("stat-semantic"),
      orphans: document.getElementById("stat-orphans"),
    },
    searchOverlay: document.getElementById("search-overlay"),
    searchInput: document.getElementById("search-input"),
    searchResults: document.getElementById("search-results"),
    reader: document.getElementById("reader"),
    readerPath: document.getElementById("reader-path"),
    readerTitle: document.getElementById("reader-title"),
    readerBadges: document.getElementById("reader-badges"),
    readerFrontmatter: document.getElementById("reader-frontmatter"),
    readerBody: document.getElementById("reader-body"),
    readerBacklinks: document.getElementById("reader-backlinks"),
    readerSimilar: document.getElementById("reader-similar"),
    backlinkCount: document.getElementById("backlink-count"),
    toast: document.getElementById("status-toast"),
    refresh: document.getElementById("refresh"),
  };

  const Graph = new ForceGraph3D(els.graph)
    .backgroundColor("rgba(0,0,0,0)")
    .showNavInfo(false)
    .nodeRelSize(5)
    .nodeOpacity(0.94)
    .nodeResolution(16)
    .linkOpacity(0.7)
    .linkWidth((link) => (link.kind === "semantic" ? 0.55 : 1.15))
    .linkColor((link) => linkColor(link))
    .linkDirectionalParticles((link) => (link.kind === "wikilink" && !link._dim ? 3 : 0))
    .linkDirectionalParticleWidth(1.7)
    .linkDirectionalParticleSpeed(0.006)
    .linkDirectionalParticleColor(() => (state.theme === "dark" ? "#80D5CB" : "#0F766E"))
    .nodeLabel(() => "")
    .nodeColor((node) => nodeColor(node))
    .nodeVal((node) => (node.degree === 0 ? 0.7 : Math.max(1.1, node.degree || 1)))
    .onNodeHover((node, _prev, event) => {
      state.hoverId = node ? node.id : null;
      updateTooltip(node, event);
      Graph.nodeColor(Graph.nodeColor());
      Graph.linkColor(Graph.linkColor());
    })
    .onNodeClick((node) => {
      selectNode(node.id, { fly: true, open: true });
    })
    .onBackgroundClick(() => {
      closeReader();
    });

  Graph.d3Force("charge").strength(-36);
  Graph.d3Force("link").distance((link) => (link.kind === "semantic" ? 58 : 36));
  const centerForce = Graph.d3Force("center");
  if (centerForce && typeof centerForce.strength === "function") {
    centerForce.strength(0.9);
  }
  Graph.onEngineStop(() => {
    if (!state.selectedId) Graph.zoomToFit(500, 90);
  });

  makeCanvasTransparent();

  function makeCanvasTransparent() {
    const renderer = typeof Graph.renderer === "function" ? Graph.renderer() : null;
    if (renderer && typeof renderer.setClearColor === "function") {
      renderer.setClearColor(0x000000, 0);
    }
    const canvas = els.graph.querySelector("canvas");
    if (canvas) canvas.style.background = "transparent";
  }

  function hashFolder(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) {
      hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  function folderColor(folder) {
    if (DOMAIN_COLORS[folder]) return DOMAIN_COLORS[folder];
    return FALLBACK_COLORS[hashFolder(folder) % FALLBACK_COLORS.length];
  }

  function neighborhood(rootId, depth) {
    if (!rootId || depth === "all") return null;
    const hops = Number(depth);
    const adj = adjacency();
    const seen = new Set([rootId]);
    let frontier = [rootId];
    for (let i = 0; i < hops; i += 1) {
      const next = [];
      for (const id of frontier) {
        for (const other of adj.get(id) || []) {
          if (!seen.has(other)) {
            seen.add(other);
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    return seen;
  }

  function catalogEdges() {
    if (!state.graph) return [];
    const edges = [];
    if (state.edgeMode !== "semantic") {
      for (const edge of state.graph.wikilink_edges) {
        edges.push({ ...edge, kind: "wikilink" });
      }
    }
    if (state.edgeMode !== "wikilinks") {
      for (const edge of state.graph.semantic_edges) {
        edges.push({ ...edge, kind: "semantic" });
      }
    }
    return edges;
  }

  function adjacency() {
    const adj = new Map();
    const add = (a, b) => {
      if (!adj.has(a)) adj.set(a, new Set());
      adj.get(a).add(b);
    };
    for (const edge of catalogEdges()) {
      add(edge.source, edge.target);
      add(edge.target, edge.source);
    }
    return adj;
  }

  function highlightSet() {
    if (state.hoverId) return neighborhood(state.hoverId, 1) || new Set([state.hoverId]);
    if (state.selectedId && state.depth !== "all") {
      return neighborhood(state.selectedId, state.depth);
    }
    return null;
  }

  function nodeColor(node) {
    const base = folderColor(node.folder);
    const focus = highlightSet();
    if (focus && !focus.has(node.id)) {
      return state.theme === "dark" ? "rgba(90, 100, 104, 0.22)" : "rgba(110, 121, 119, 0.22)";
    }
    if (node.degree === 0) return `${base}99`;
    return base;
  }

  function linkColor(link) {
    const source = link.source.id || link.source;
    const target = link.target.id || link.target;
    const focus = highlightSet();
    const dim = focus && !(focus.has(source) && focus.has(target));
    link._dim = Boolean(dim);
    if (dim) return state.theme === "dark" ? "rgba(80, 90, 94, 0.1)" : "rgba(110, 121, 119, 0.12)";
    if (link.kind === "semantic") {
      return state.theme === "dark" ? "rgba(255, 183, 125, 0.38)" : "rgba(217, 119, 7, 0.38)";
    }
    return state.theme === "dark" ? "rgba(128, 213, 203, 0.78)" : "rgba(15, 118, 110, 0.72)";
  }

  function passesHudFilters(node) {
    if (state.folders.size && !state.folders.has(node.folder)) return false;
    if (state.tag && !node.tags.includes(state.tag)) return false;
    if (!state.showOrphans && node.degree === 0) return false;
    return true;
  }

  function visibleNodes() {
    if (!state.graph) return [];
    return state.graph.nodes.filter((node) => {
      if (!passesHudFilters(node)) return false;
      if (state.selectedId && state.depth !== "all") {
        const hood = neighborhood(state.selectedId, state.depth);
        if (hood && !hood.has(node.id)) return false;
      }
      return true;
    });
  }

  function visibleEdges() {
    const allowed = new Set(visibleNodes().map((node) => node.id));
    return catalogEdges().filter((edge) => allowed.has(edge.source) && allowed.has(edge.target));
  }

  function applyGraphData() {
    const previous = new Map((Graph.graphData().nodes || []).map((node) => [node.id, node]));
    const nodes = visibleNodes().map((node) => {
      const existing = previous.get(node.id);
      return existing ? Object.assign(existing, node) : { ...node };
    });
    const links = visibleEdges().map((edge) => ({
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      score: edge.score,
      alias: edge.alias,
    }));
    Graph.graphData({ nodes, links });
    state.nodesById = new Map(Graph.graphData().nodes.map((node) => [node.id, node]));
  }

  function flyTo(nodeId) {
    const node = state.nodesById.get(nodeId);
    if (!node) return;
    const distance = 90;
    const hyp = Math.hypot(node.x || 0, node.y || 0, node.z || 0) || 1;
    const distRatio = 1 + distance / hyp;
    const next =
      node.x || node.y || node.z
        ? { x: node.x * distRatio, y: node.y * distRatio, z: (node.z || 0) * distRatio }
        : { x: 0, y: 0, z: distance };
    Graph.cameraPosition(next, node, 550);
  }

  async function fetchJson(url) {
    const response = await fetch(url);
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || `Request failed: ${response.status}`);
    }
    return payload;
  }

  async function loadGraph() {
    const payload = await fetchJson("/api/graph");
    state.graph = payload;
    if (!state.folders.size) {
      payload.folders.forEach((folder) => state.folders.add(folder));
    } else {
      state.folders = new Set([...state.folders].filter((folder) => payload.folders.includes(folder)));
      if (!state.folders.size) payload.folders.forEach((folder) => state.folders.add(folder));
    }
    renderHud();
    applyGraphData();
    makeCanvasTransparent();
    window.setTimeout(() => Graph.zoomToFit(600, 90), 900);
  }

  function folderCounts() {
    const counts = {};
    for (const node of state.graph.nodes) {
      counts[node.folder] = (counts[node.folder] || 0) + 1;
    }
    return counts;
  }

  function renderHud() {
    const { folders, tags, stats } = state.graph;
    const counts = folderCounts();
    els.folderCount.textContent = `${folders.length} folders`;
    els.domainList.innerHTML = "";
    folders.forEach((folder) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "domain-row" + (state.folders.has(folder) ? "" : " inactive");
      button.innerHTML = `<span class="domain-dot" style="background:${folderColor(folder)}"></span><span class="domain-name">${escapeHtml(
        folder
      )}</span><span class="tabular">${counts[folder] || 0}</span>`;
      button.addEventListener("click", () => {
        if (state.folders.has(folder)) state.folders.delete(folder);
        else state.folders.add(folder);
        if (!state.folders.size) folders.forEach((item) => state.folders.add(item));
        renderHud();
        applyGraphData();
      });
      els.domainList.appendChild(button);
    });

    els.tagChips.innerHTML = "";
    tags.forEach((tag) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tag-chip" + (state.tag === tag ? " active" : "");
      button.textContent = `#${tag}`;
      button.addEventListener("click", () => {
        state.tag = state.tag === tag ? "" : tag;
        renderHud();
        applyGraphData();
      });
      els.tagChips.appendChild(button);
    });

    els.stats.nodes.textContent = String(stats.node_count);
    els.stats.wikilinks.textContent = String(stats.wikilink_count);
    els.stats.semantic.textContent = String(stats.semantic_count);
    els.stats.orphans.textContent = String(stats.orphan_count);
  }

  function isTableRow(line) {
    const trimmed = line.trim();
    if (!trimmed.includes("|")) return false;
    if (/^\|?[\s:|-]+$/.test(trimmed) && trimmed.includes("-")) return true;
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) return true;
    return (trimmed.match(/\|/g) || []).length >= 2;
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function renderMarkdown(markdown, noteIndex) {
    const escaped = escapeHtml(markdown);
    const lines = escaped.split(/\r?\n/);
    const html = [];
    let inCode = false;
    let code = [];
    let listType = null;
    let table = [];

    const flushList = () => {
      if (!listType) return;
      html.push(listType === "ol" ? "</ol>" : "</ul>");
      listType = null;
    };
    const flushTable = () => {
      if (!table.length) return;
      const rows = table.filter((row) => !/^\s*\|?\s*:?-{3,}/.test(row));
      html.push("<table>");
      rows.forEach((row, index) => {
        const cells = row
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());
        const tag = index === 0 ? "th" : "td";
        html.push("<tr>" + cells.map((cell) => `<${tag}>${inline(cell, noteIndex)}</${tag}>`).join("") + "</tr>");
      });
      html.push("</table>");
      table = [];
    };

    for (const line of lines) {
      if (line.startsWith("```")) {
        flushList();
        flushTable();
        if (inCode) {
          html.push(`<pre><code>${code.join("\n")}</code></pre>`);
          code = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }
      if (inCode) {
        code.push(line);
        continue;
      }
      if (isTableRow(line)) {
        flushList();
        table.push(line);
        continue;
      }
      flushTable();
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        flushList();
        const level = heading[1].length;
        html.push(`<h${level}>${inline(heading[2], noteIndex)}</h${level}>`);
        continue;
      }
      const ul = /^\s*[-*]\s+(.*)$/.exec(line);
      const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
      if (ul || ol) {
        const type = ul ? "ul" : "ol";
        if (listType !== type) {
          flushList();
          html.push(type === "ol" ? "<ol>" : "<ul>");
          listType = type;
        }
        html.push(`<li>${inline((ul || ol)[1], noteIndex)}</li>`);
        continue;
      }
      flushList();
      if (!line.trim()) continue;
      html.push(`<p>${inline(line, noteIndex)}</p>`);
    }
    flushList();
    flushTable();
    if (inCode) html.push(`<pre><code>${code.join("\n")}</code></pre>`);
    return html.join("");
  }

  function inline(text, noteIndex) {
    let out = text.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/\[\[([^[\]]+?)\]\]/g, (_, inner) => {
      const [targetPart, alias] = inner.split("|");
      const target = targetPart.split("#")[0].trim();
      const label = (alias || targetPart).trim();
      const resolved = resolveClient(target, noteIndex);
      if (!resolved) return `<span class="wikilink missing">${label}</span>`;
      return `<a href="#" class="wikilink" data-note="${escapeHtml(resolved)}">${label}</a>`;
    });
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
      const clean = href.split("#")[0];
      if (!clean.toLowerCase().endsWith(".md")) {
        return `<a href="${href}" rel="noreferrer">${label}</a>`;
      }
      const resolved = resolveClient(clean, noteIndex);
      if (!resolved) return label;
      return `<a href="#" class="wikilink" data-note="${escapeHtml(resolved)}">${label}</a>`;
    });
    return out;
  }

  function resolveClient(target, noteIndex) {
    const raw = target.replace(/\\/g, "/").replace(/^\.\//, "");
    const candidates = [raw, raw.endsWith(".md") ? raw : `${raw}.md`];
    for (const candidate of candidates) {
      if (noteIndex.has(candidate)) return candidate;
      const lower = candidate.toLowerCase();
      for (const path of noteIndex.keys()) {
        if (path.toLowerCase() === lower) return path;
      }
    }
    const stem = raw.split("/").pop().replace(/\.md$/i, "").toLowerCase();
    for (const node of state.graph.nodes) {
      const nodeStem = node.path.split("/").pop().replace(/\.md$/i, "").toLowerCase();
      if (nodeStem === stem || node.title.toLowerCase() === raw.toLowerCase()) {
        return node.path;
      }
    }
    return null;
  }

  function formatFrontmatterValue(value) {
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "boolean") return value ? "true" : "false";
    if (value == null) return "null";
    return String(value);
  }

  async function openNote(path) {
    const note = await fetchJson(`/api/note?path=${encodeURIComponent(path)}`);
    const noteIndex = new Map(state.graph.nodes.map((node) => [node.path, node]));
    els.reader.hidden = false;
    document.body.classList.add("reader-open");
    els.readerPath.textContent = note.path;
    els.readerTitle.textContent = note.title;
    els.readerBadges.innerHTML = "";
    const folderBadge = document.createElement("span");
    folderBadge.className = "domain-badge";
    folderBadge.innerHTML = `<span class="domain-dot" style="background:${folderColor(note.folder)}"></span>${escapeHtml(
      note.folder
    )}`;
    els.readerBadges.appendChild(folderBadge);
    if (note.locked) {
      const locked = document.createElement("span");
      locked.className = "locked-pill";
      locked.textContent = "Locked";
      els.readerBadges.appendChild(locked);
    }

    const entries = Object.entries(note.frontmatter || {}).filter(([key]) => key !== "tags");
    const cells = entries
      .map(
        ([key, value]) =>
          `<div class="fm-key">${escapeHtml(key)}</div><div class="fm-val">${escapeHtml(formatFrontmatterValue(value))}</div>`
      )
      .join("");
    const tagRow = note.tags.length
      ? `<div class="fm-tags"><span class="fm-key">tags</span>${note.tags
          .map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`)
          .join("")}</div>`
      : "";
    els.readerFrontmatter.innerHTML = cells + tagRow;

    const markdown = note.markdown.replace(new RegExp(`^#\\s+${escapeRegExp(note.title)}\\s*\\n+`), "");
    els.readerBody.innerHTML = renderMarkdown(markdown, noteIndex);
    els.readerBody.querySelectorAll("[data-note]").forEach((anchor) => {
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        selectNode(anchor.getAttribute("data-note"), { fly: true, open: true });
      });
    });

    els.backlinkCount.textContent = String(note.backlinks.length);
    renderBacklinks(note.backlinks);
    renderSimilar(note.similar_notes);
  }

  function renderBacklinks(items) {
    els.readerBacklinks.innerHTML = "";
    if (!items.length) {
      els.readerBacklinks.innerHTML = `<div class="card-path">None</div>`;
      return;
    }
    items.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-card";
      button.innerHTML = `<div class="card-top"><strong>${escapeHtml(item.title)}</strong><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8M10 8h6v6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></div><span class="card-path">${escapeHtml(
        item.path
      )}</span>`;
      button.addEventListener("click", () => selectNode(item.path, { fly: true, open: true }));
      els.readerBacklinks.appendChild(button);
    });
  }

  function renderSimilar(items) {
    els.readerSimilar.innerHTML = "";
    if (!items.length) {
      els.readerSimilar.innerHTML = `<div class="card-path">None</div>`;
      return;
    }
    items.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-card";
      button.innerHTML = `<div class="card-top"><strong>${escapeHtml(item.title)}</strong><span class="score">${item.score.toFixed(
        2
      )}</span></div><span class="card-path">${escapeHtml(item.path)}</span>`;
      button.addEventListener("click", () => selectNode(item.path, { fly: true, open: true }));
      els.readerSimilar.appendChild(button);
    });
  }

  function closeReader() {
    els.reader.hidden = true;
    document.body.classList.remove("reader-open");
    state.selectedId = null;
    applyGraphData();
  }

  async function selectNode(nodeId, { fly, open }) {
    state.selectedId = nodeId;
    applyGraphData();
    if (fly) window.setTimeout(() => flyTo(nodeId), 50);
    if (open) {
      try {
        await openNote(nodeId);
      } catch (error) {
        toast(error.message);
      }
    }
  }

  function toast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    window.setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  function searchNotes(query) {
    const q = query.trim().toLowerCase().replace(/^#/, "");
    const nodes = state.graph ? state.graph.nodes : [];
    if (!q) return nodes.slice(0, 12);
    return nodes
      .map((node) => {
        const title = node.title.toLowerCase();
        const path = node.path.toLowerCase();
        const tags = (node.tags || []).join(" ").toLowerCase();
        const snippet = (node.snippet || "").toLowerCase();
        let score = 0;
        if (title === q) score += 100;
        else if (title.startsWith(q)) score += 80;
        else if (title.includes(q)) score += 60;
        if (path.includes(q)) score += 30;
        if (tags.includes(q)) score += 20;
        if (snippet.includes(q)) score += 10;
        return { node, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.node.title.localeCompare(b.node.title))
      .slice(0, 20)
      .map((item) => item.node);
  }

  function lockSvg() {
    return `<svg class="lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="11" width="12" height="8" rx="1.5" fill="currentColor"/><path d="M8.5 11V8.6a3.5 3.5 0 0 1 7 0V11" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
  }

  function renderSearch(query) {
    const results = searchNotes(query);
    state.searchIndex = 0;
    els.searchResults.innerHTML = "";
    results.forEach((node, index) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-hit" + (index === 0 ? " active" : "");
      const tags = (node.tags || []).map((tag) => `#${tag}`).join(" ");
      button.innerHTML = `<span class="domain-dot" style="background:${folderColor(node.folder)}"></span><span><strong>${escapeHtml(
        node.title
      )}${node.locked ? lockSvg() : ""}</strong><span class="search-path">${escapeHtml(node.path)}${
        tags ? " · " + escapeHtml(tags) : ""
      }</span></span><span class="fly-to">Fly to →</span>`;
      button.addEventListener("click", () => chooseSearch(node.id));
      li.appendChild(button);
      els.searchResults.appendChild(li);
    });
  }

  function openSearch() {
    els.searchOverlay.hidden = false;
    els.searchInput.value = "";
    renderSearch("");
    els.searchInput.focus();
  }

  function closeSearch() {
    els.searchOverlay.hidden = true;
  }

  function chooseSearch(nodeId) {
    closeSearch();
    selectNode(nodeId, { fly: true, open: true });
  }

  function updateTooltip(node, event) {
    if (!node) {
      els.tooltip.hidden = true;
      return;
    }
    els.tooltip.hidden = false;
    els.tooltipDot.style.background = folderColor(node.folder);
    els.tooltipPath.textContent = node.path;
    els.tooltipTitle.textContent = node.title;
    const bits = [];
    if (node.locked) bits.push("Locked");
    bits.push(`${node.degree} links`);
    if (node.tags && node.tags.length) bits.push(node.tags.map((tag) => `#${tag}`).join(" "));
    els.tooltipMeta.textContent = bits.join(" • ");
    const x = event && event.clientX != null ? event.clientX + 16 : 24;
    const y = event && event.clientY != null ? event.clientY + 16 : 24;
    els.tooltip.style.left = `${Math.min(x, window.innerWidth - 300)}px`;
    els.tooltip.style.top = `${Math.min(y, window.innerHeight - 110)}px`;
  }

  function labeledIds() {
    const ids = new Set();
    if (state.selectedId) ids.add(state.selectedId);
    if (state.hoverId) {
      ids.add(state.hoverId);
      const hood = neighborhood(state.hoverId, 1);
      if (hood) hood.forEach((id) => ids.add(id));
    } else if (state.selectedId) {
      const hood = neighborhood(state.selectedId, 1);
      if (hood) hood.forEach((id) => ids.add(id));
    }
    return ids;
  }

  function syncOverlays() {
    const nodes = Graph.graphData().nodes || [];
    const labels = labeledIds();
    const html = [];
    for (const node of nodes) {
      if (node.x == null) continue;
      const coords = Graph.graph2ScreenCoords(node.x, node.y, node.z || 0);
      if (!coords) continue;
      if (node.locked) {
        html.push(`<span class="node-halo" style="left:${coords.x}px;top:${coords.y}px"></span>`);
      }
      if (node.degree === 0) {
        html.push(`<span class="node-orphan" style="left:${coords.x}px;top:${coords.y}px"></span>`);
      }
      if (labels.has(node.id)) {
        html.push(
          `<span class="node-label" style="left:${coords.x}px;top:${coords.y}px">${escapeHtml(node.title)}</span>`
        );
      }
    }
    els.labelLayer.innerHTML = html.join("");
    requestAnimationFrame(syncOverlays);
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (err) {
      /* ignore quota / private mode */
    }
    Graph.linkColor(Graph.linkColor());
    Graph.nodeColor(Graph.nodeColor());
    Graph.linkDirectionalParticleColor(() => (theme === "dark" ? "#80D5CB" : "#0F766E"));
    makeCanvasTransparent();
  }

  function resetAtlas() {
    if (state.graph) {
      state.folders = new Set(state.graph.folders);
      state.tag = "";
      state.showOrphans = true;
      els.orphansToggle.checked = true;
      state.depth = "all";
      document.querySelectorAll("[data-depth]").forEach((item) => {
        item.classList.toggle("active", item.getAttribute("data-depth") === "all");
      });
      renderHud();
    }
    closeReader();
    Graph.zoomToFit(700, 90);
  }

  document.getElementById("search-open").addEventListener("click", openSearch);
  document.getElementById("search-esc").addEventListener("click", closeSearch);
  document.getElementById("reader-close").addEventListener("click", closeReader);
  document.getElementById("rail-reset").addEventListener("click", resetAtlas);
  document.getElementById("reset-camera").addEventListener("click", () => Graph.zoomToFit(700, 90));
  document.getElementById("theme-toggle").addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });
  els.refresh.addEventListener("click", () => {
    els.refresh.classList.remove("spinning");
    void els.refresh.offsetWidth;
    els.refresh.classList.add("spinning");
    loadGraph().catch((error) => toast(error.message));
  });
  els.orphansToggle.addEventListener("change", () => {
    state.showOrphans = els.orphansToggle.checked;
    applyGraphData();
  });
  document.querySelectorAll("[data-dim]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-dim]").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.dim = Number(button.getAttribute("data-dim"));
      Graph.numDimensions(state.dim);
      Graph.d3ReheatSimulation();
      window.setTimeout(() => Graph.zoomToFit(700, 90), 900);
    });
  });
  document.querySelectorAll("[data-edges]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-edges]").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.edgeMode = button.getAttribute("data-edges");
      applyGraphData();
    });
  });
  document.querySelectorAll("[data-depth]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-depth]").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.depth = button.getAttribute("data-depth");
      applyGraphData();
    });
  });
  els.searchOverlay.addEventListener("click", (event) => {
    if (event.target === els.searchOverlay) closeSearch();
  });
  els.searchInput.addEventListener("input", () => renderSearch(els.searchInput.value));
  els.searchInput.addEventListener("keydown", (event) => {
    const buttons = [...els.searchResults.querySelectorAll("button")];
    if (event.key === "Escape") {
      closeSearch();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      state.searchIndex = Math.min(buttons.length - 1, state.searchIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      state.searchIndex = Math.max(0, state.searchIndex - 1);
    } else if (event.key === "Enter" && buttons[state.searchIndex]) {
      event.preventDefault();
      buttons[state.searchIndex].click();
      return;
    }
    buttons.forEach((button, index) => button.classList.toggle("active", index === state.searchIndex));
  });
  window.addEventListener("keydown", (event) => {
    const meta = event.metaKey || event.ctrlKey;
    if (
      (meta && event.key.toLowerCase() === "k") ||
      (event.key === "/" && els.searchOverlay.hidden && document.activeElement.tagName !== "INPUT")
    ) {
      event.preventDefault();
      openSearch();
    } else if (event.key === "Escape") {
      if (!els.searchOverlay.hidden) closeSearch();
      else if (!els.reader.hidden) closeReader();
    }
  });
  window.addEventListener("mousemove", (event) => {
    if (!els.tooltip.hidden && state.hoverId) {
      els.tooltip.style.left = `${Math.min(event.clientX + 16, window.innerWidth - 300)}px`;
      els.tooltip.style.top = `${Math.min(event.clientY + 16, window.innerHeight - 110)}px`;
    }
  });
  window.addEventListener("resize", () => {
    Graph.width(window.innerWidth);
    Graph.height(window.innerHeight);
  });

  applyTheme(state.theme);
  requestAnimationFrame(syncOverlays);
  loadGraph().catch((error) => toast(error.message));
})();
