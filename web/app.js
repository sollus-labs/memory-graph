(() => {
  const FOLDER_COLORS = [
    "#7ce7ff",
    "#b794ff",
    "#7dffb3",
    "#ffd27c",
    "#ff8fb8",
    "#8fb4ff",
    "#ffb38a",
    "#9af0e0",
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
  };

  const els = {
    graph: document.getElementById("graph"),
    folderPills: document.getElementById("folder-pills"),
    tagFilter: document.getElementById("tag-filter"),
    orphansToggle: document.getElementById("orphans-toggle"),
    depthPanel: document.getElementById("depth-panel"),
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
    toast: document.getElementById("status-toast"),
  };

  const Graph = new ForceGraph3D(els.graph)
    .backgroundColor("#07090f")
    .showNavInfo(false)
    .nodeRelSize(5)
    .nodeOpacity(0.92)
    .nodeResolution(12)
    .linkOpacity(0.55)
    .linkWidth((link) => (link.kind === "semantic" ? 0.4 : 1.1))
    .linkColor((link) => linkColor(link))
    .linkDirectionalParticles((link) =>
      link.kind === "wikilink" && !link._dim ? 3 : 0
    )
    .linkDirectionalParticleWidth(1.6)
    .linkDirectionalParticleSpeed(0.006)
    .linkDirectionalParticleColor(() => "#d7f7ff")
    .nodeLabel((node) => nodeLabel(node))
    .nodeColor((node) => nodeColor(node))
    .nodeVal((node) => Math.max(1, node.degree || 1))
    .nodeThreeObject((node) => lockedMarker(node))
    .nodeThreeObjectExtend(true)
    .onNodeHover((node) => {
      state.hoverId = node ? node.id : null;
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

  function folderColor(folder) {
    const folders = state.graph ? state.graph.folders : [];
    const index = Math.max(0, folders.indexOf(folder));
    return FOLDER_COLORS[index % FOLDER_COLORS.length];
  }

  function nodeLabel(node) {
    const lock = node.locked ? " · locked" : "";
    return `${node.title}${lock}\n${node.path}`;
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
    if (focus && !focus.has(node.id)) return "rgba(90, 100, 130, 0.18)";
    if (node.id === state.selectedId) return "#ffffff";
    if (node.locked) return "#f5c16c";
    return base;
  }

  function linkColor(link) {
    const source = link.source.id || link.source;
    const target = link.target.id || link.target;
    const focus = highlightSet();
    const dim = focus && !(focus.has(source) && focus.has(target));
    link._dim = Boolean(dim);
    if (dim) return "rgba(80, 90, 120, 0.08)";
    if (link.kind === "semantic") return "rgba(183, 148, 255, 0.28)";
    return "rgba(124, 231, 255, 0.7)";
  }

  function lockedMarker(node) {
    if (!node.locked || typeof THREE === "undefined") return null;
    const geometry = new THREE.TorusGeometry(6.5, 0.45, 8, 24);
    const material = new THREE.MeshBasicMaterial({
      color: 0xf5c16c,
      transparent: true,
      opacity: 0.9,
    });
    return new THREE.Mesh(geometry, material);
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
    return catalogEdges().filter(
      (edge) => allowed.has(edge.source) && allowed.has(edge.target)
    );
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
    Graph.cameraPosition(next, node, 900);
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
      state.folders = new Set(
        [...state.folders].filter((folder) => payload.folders.includes(folder))
      );
      if (!state.folders.size) payload.folders.forEach((folder) => state.folders.add(folder));
    }
    renderHud();
    applyGraphData();
    window.setTimeout(() => Graph.zoomToFit(600, 90), 900);
  }

  function renderHud() {
    const { folders, tags, stats } = state.graph;
    els.folderPills.innerHTML = "";
    folders.forEach((folder) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pill" + (state.folders.has(folder) ? " active" : "");
      button.textContent = folder;
      button.style.boxShadow = `inset 0 0 0 1px ${folderColor(folder)}55`;
      button.addEventListener("click", () => {
        if (state.folders.has(folder)) state.folders.delete(folder);
        else state.folders.add(folder);
        if (!state.folders.size) folders.forEach((item) => state.folders.add(item));
        renderHud();
        applyGraphData();
      });
      els.folderPills.appendChild(button);
    });

    const current = state.tag;
    els.tagFilter.innerHTML = '<option value="">All tags</option>';
    tags.forEach((tag) => {
      const option = document.createElement("option");
      option.value = tag;
      option.textContent = tag;
      els.tagFilter.appendChild(option);
    });
    els.tagFilter.value = current;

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

  async function openNote(path) {
    const note = await fetchJson(`/api/note?path=${encodeURIComponent(path)}`);
    const noteIndex = new Map(state.graph.nodes.map((node) => [node.path, node]));
    els.reader.hidden = false;
    els.readerPath.textContent = note.path;
    els.readerTitle.textContent = note.title;
    els.readerBadges.innerHTML = "";
    const folderBadge = document.createElement("span");
    folderBadge.className = "badge";
    folderBadge.textContent = note.folder;
    els.readerBadges.appendChild(folderBadge);
    note.tags.forEach((tag) => {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = tag;
      els.readerBadges.appendChild(badge);
    });
    if (note.locked) {
      const locked = document.createElement("span");
      locked.className = "badge locked";
      locked.textContent = "locked";
      els.readerBadges.appendChild(locked);
    }
    els.readerFrontmatter.innerHTML = Object.entries(note.frontmatter || {})
      .map(([key, value]) => `<div>${escapeHtml(key)}: ${escapeHtml(JSON.stringify(value))}</div>`)
      .join("");
    const markdown = note.markdown.replace(new RegExp(`^#\\s+${escapeRegExp(note.title)}\\s*\\n+`), "");
    els.readerBody.innerHTML = renderMarkdown(markdown, noteIndex);
    els.readerBody.querySelectorAll("[data-note]").forEach((anchor) => {
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        selectNode(anchor.getAttribute("data-note"), { fly: true, open: true });
      });
    });
    renderLinkList(els.readerBacklinks, note.backlinks, (item) => item.path, (item) => item.title);
    renderLinkList(
      els.readerSimilar,
      note.similar_notes,
      (item) => item.path,
      (item) => `${item.title} · ${item.score.toFixed(2)}`
    );
  }

  function renderLinkList(list, items, pathOf, labelOf) {
    list.innerHTML = "";
    if (!items.length) {
      const empty = document.createElement("li");
      empty.innerHTML = "<small>None</small>";
      list.appendChild(empty);
      return;
    }
    items.forEach((item) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.innerHTML = `${escapeHtml(labelOf(item))}<small>${escapeHtml(pathOf(item))}</small>`;
      button.addEventListener("click", () => {
        selectNode(pathOf(item), { fly: true, open: true });
      });
      li.appendChild(button);
      list.appendChild(li);
    });
  }

  function closeReader() {
    els.reader.hidden = true;
    state.selectedId = null;
    els.depthPanel.hidden = true;
    applyGraphData();
  }

  async function selectNode(nodeId, { fly, open }) {
    state.selectedId = nodeId;
    els.depthPanel.hidden = false;
    applyGraphData();
    if (fly) {
      window.setTimeout(() => flyTo(nodeId), 50);
    }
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
    const q = query.trim().toLowerCase();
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

  function renderSearch(query) {
    const results = searchNotes(query);
    state.searchIndex = 0;
    els.searchResults.innerHTML = "";
    results.forEach((node, index) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = index === 0 ? "active" : "";
      button.innerHTML = `${escapeHtml(node.title)}<small>${escapeHtml(node.path)} · ${escapeHtml(
        node.snippet || ""
      )}</small>`;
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

  document.getElementById("search-open").addEventListener("click", openSearch);
  document.getElementById("reader-close").addEventListener("click", closeReader);
  document.getElementById("reset-camera").addEventListener("click", () => Graph.zoomToFit(700, 48));
  document.getElementById("refresh").addEventListener("click", () => {
    loadGraph().catch((error) => toast(error.message));
  });
  els.orphansToggle.addEventListener("change", () => {
    state.showOrphans = els.orphansToggle.checked;
    applyGraphData();
  });
  els.tagFilter.addEventListener("change", () => {
    state.tag = els.tagFilter.value;
    applyGraphData();
  });
  document.querySelectorAll("[data-dim]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-dim]").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.dim = Number(button.getAttribute("data-dim"));
      Graph.numDimensions(state.dim);
      Graph.d3ReheatSimulation();
      window.setTimeout(() => Graph.zoomToFit(700, 80), 900);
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
    if ((meta && event.key.toLowerCase() === "k") || (event.key === "/" && els.searchOverlay.hidden && document.activeElement.tagName !== "INPUT")) {
      event.preventDefault();
      openSearch();
    } else if (event.key === "Escape") {
      if (!els.searchOverlay.hidden) closeSearch();
      else if (!els.reader.hidden) closeReader();
    }
  });
  window.addEventListener("resize", () => {
    Graph.width(window.innerWidth);
    Graph.height(window.innerHeight);
  });

  loadGraph().catch((error) => toast(error.message));
})();
