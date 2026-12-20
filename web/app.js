import { layoutGraph2d, layoutGraph3d } from "./graph/layout.mjs";
import { createAdjacency, selectVisibleNodes } from "./graph/model.mjs";
import { folderColor } from "./graph/palette.mjs";
import { drawGraphFrame, findHitNode as hitTestGraphNode } from "./graph/renderer.mjs";
import { advanceCamera, createCameraState, focusCameraOnNode, orbitCamera, panCamera, resetCamera as resetCameraState, zoomCamera } from "./graph/projection.mjs";
import { renderHud as renderGraphHud } from "./ui/hud.mjs";
import { renderSearchResults } from "./ui/search.mjs";
import { createNoteReader } from "./ui/reader.mjs";

(() => {
  const THEME_KEY = "memory-graph-theme";

  const state = {
    graph: null,
    nodesById: new Map(),
    positionsById: new Map(),
    positions2dById: new Map(),
    projectedById: new Map(),
    edges: [],
    ...createCameraState(),
    dragMoved: false,
    lastX: 0,
    lastY: 0,
    activePointerId: null,
    edgeMode: "both",
    folders: new Set(),
    tag: "",
    showOrphans: true,
    selectedId: null,
    initialSelectionSet: false,
    hoverId: null,
    depth: "all",
    searchIndex: 0,
    theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
  };

  const els = {
    graph: document.getElementById("graph"),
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
    projectionMode: document.getElementById("projection-mode"),
    cameraYaw: document.getElementById("camera-yaw"),
    cameraPitch: document.getElementById("camera-pitch"),
    cameraZoom: document.getElementById("camera-zoom"),
    cameraFlat: document.getElementById("camera-flat"),
    cameraFocus: document.getElementById("camera-focus"),
    driftToggle: document.getElementById("toggle-drift"),
    boundsToggle: document.getElementById("toggle-bounds"),
  };

  const canvasContext = els.graph.getContext("2d", { alpha: true });
  let canvasWidth = window.innerWidth;
  let canvasHeight = window.innerHeight;
  let canvasDpr = 1;

  function resizeCanvas() {
    canvasDpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasWidth = window.innerWidth;
    canvasHeight = window.innerHeight;
    els.graph.width = Math.round(canvasWidth * canvasDpr);
    els.graph.height = Math.round(canvasHeight * canvasDpr);
    els.graph.style.width = `${canvasWidth}px`;
    els.graph.style.height = `${canvasHeight}px`;
    canvasContext.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    if (state.graph?.nodes) layoutGraphNodes2d(state.graph.nodes);
  }

  resizeCanvas();
  els.graph.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    state.dragging = true;
    state.dragMoved = false;
    state.activePointerId = event.pointerId;
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    els.graph.setPointerCapture(event.pointerId);
    els.graph.style.cursor = "grabbing";
  });

  els.graph.addEventListener("pointermove", (event) => {
    if (state.dragging && event.pointerId === state.activePointerId) {
      const dx = event.clientX - state.lastX;
      const dy = event.clientY - state.lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) state.dragMoved = true;
      if (state.dim === 3) orbitCamera(state, dx, dy);
      else panCamera(state, dx, dy);
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      els.tooltip.hidden = true;
      return;
    }

    const rect = els.graph.getBoundingClientRect();
    const node = findHitNode(event.clientX - rect.left, event.clientY - rect.top);
    const nextHoverId = node?.id ?? null;
    if (nextHoverId !== state.hoverId) {
      state.hoverId = nextHoverId;
      updateTooltip(node, event);
    } else if (node) {
      updateTooltip(node, event);
    }
    els.graph.style.cursor = node ? "pointer" : "crosshair";
  });

  function finishPointer(event) {
    if (!state.dragging || event.pointerId !== state.activePointerId) return;
    const moved = state.dragMoved;
    state.dragging = false;
    state.activePointerId = null;
    els.graph.style.cursor = "crosshair";
    if (!moved) {
      const rect = els.graph.getBoundingClientRect();
      const node = findHitNode(event.clientX - rect.left, event.clientY - rect.top);
      if (node) selectNode(node.id, { fly: true, open: true });
      else closeReader();
    }
  }

  els.graph.addEventListener("pointerup", finishPointer);
  els.graph.addEventListener("pointercancel", finishPointer);
  els.graph.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoomCamera(state, event.deltaY);
  }, { passive: false });
  window.addEventListener("resize", resizeCanvas);
  requestAnimationFrame(renderGraph);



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

  function layoutGraphNodes(nodes) {
    state.positionsById = layoutGraph3d(nodes, state.graph, canvasWidth, canvasHeight);
    state.positions2dById = layoutGraph2d(nodes, state.graph, canvasWidth, canvasHeight);
  }

  function layoutGraphNodes2d(nodes) {
    state.positions2dById = layoutGraph2d(nodes, state.graph, canvasWidth, canvasHeight);
  }

  function drawGraph(time) {
    const nodes = visibleNodes();
    state.projectedById = drawGraphFrame(canvasContext, {
      nodes,
      edges: state.edges,
      positions3d: state.positionsById,
      positions2d: state.positions2dById,
      camera: state,
      viewport: { width: canvasWidth, height: canvasHeight, readerOpen: !els.reader.hidden },
      theme: state.theme,
      adjacency: createAdjacency(catalogEdges()),
      time,
    });
    els.graph.setAttribute("aria-label", `Knowledge graph: ${nodes.length} notes rendered in ${state.dim === 2 ? "2D" : "3D"}`);
  }

  function renderGraph(time) {
    advanceCamera(state, time);
    if (els.projectionMode) els.projectionMode.textContent = state.flatMix > 0.5 ? "ORTHO_2D_FLATTENED" : "PERSPECTIVE_3D";
    els.cameraYaw.textContent = state.yaw.toFixed(2);
    els.cameraPitch.textContent = state.pitch.toFixed(2);
    els.cameraZoom.textContent = state.zoom.toFixed(2);
    els.cameraFlat.textContent = state.flatMix.toFixed(2);
    const focusedNode = state.graph?.nodes.find((node) => node.id === state.selectedId);
    els.cameraFocus.textContent = `FOCUS: ${focusedNode?.path.replace(/\\.md$/i, "") || "—"}`;
    drawGraph(time);
    requestAnimationFrame(renderGraph);
  }

  function findHitNode(clientX, clientY) {
    return hitTestGraphNode(visibleNodes(), state.projectedById, clientX, clientY);
  }

  function resetCamera() {
    resetCameraState(state);
    document.querySelectorAll("[data-dim]").forEach((button) => {
      const active = Number(button.getAttribute("data-dim")) === 3;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function visibleNodes() {
    if (!state.graph) return [];
    return selectVisibleNodes(state.graph.nodes, {
      folders: state.folders,
      tag: state.tag,
      showOrphans: state.showOrphans,
      selectedId: state.selectedId,
      depth: state.depth,
    }, createAdjacency(catalogEdges()));
  }

  function applyGraphData() {
    const nodes = visibleNodes();
    const visibleIds = new Set(nodes.map((node) => node.id));
    state.nodesById = new Map(nodes.map((node) => [node.id, node]));
    state.edges = catalogEdges().filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target));
    if (!state.graph) return;
    for (const id of state.positionsById.keys()) {
      if (!state.graph.nodes.some((node) => node.id === id)) state.positionsById.delete(id);
    }
    if (state.hoverId && !visibleIds.has(state.hoverId)) {
      state.hoverId = null;
      updateTooltip(null);
    }
  }

  function flyTo(nodeId) {
    const node = state.nodesById.get(nodeId) || state.graph?.nodes.find((item) => item.id === nodeId);
    const position = state.positionsById.get(nodeId);
    const flatPosition = state.positions2dById.get(nodeId);
    if (!node || !position || !flatPosition) return;

    state.selectedId = nodeId;
    focusCameraOnNode(state, position, flatPosition);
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
    const openInitialNote = !state.initialSelectionSet && payload.nodes.length > 0;
    state.initialSelectionSet = true;
    if (state.positionsById.size !== payload.nodes.length) layoutGraphNodes(payload.nodes);
    if (openInitialNote) state.selectedId = payload.nodes[0].id;
    if (!state.folders.size) {
      payload.folders.forEach((folder) => state.folders.add(folder));
    } else {
      state.folders = new Set([...state.folders].filter((folder) => payload.folders.includes(folder)));
      if (!state.folders.size) payload.folders.forEach((folder) => state.folders.add(folder));
    }
    renderHud();
    applyGraphData();
    if (openInitialNote) openNote(state.selectedId).catch((error) => toast(error.message));
    resetCamera();
  }

  function renderHud() {
    renderGraphHud({
      graph: state.graph,
      state,
      elements: {
        domainList: els.domainList,
        folderCount: els.folderCount,
        tagChips: els.tagChips,
        stats: els.stats,
      },
      folderColor: (folder) => folderColor(folder, state.theme),
      onChange: () => {
        renderHud();
        applyGraphData();
      },
    });
  }

  async function openNote(path) {
    return noteReader.open(path);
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

  const noteReader = createNoteReader({
    elements: {
      reader: els.reader,
      readerPath: els.readerPath,
      readerTitle: els.readerTitle,
      readerBadges: els.readerBadges,
      readerFrontmatter: els.readerFrontmatter,
      readerBody: els.readerBody,
      readerBacklinks: els.readerBacklinks,
      readerSimilar: els.readerSimilar,
      backlinkCount: els.backlinkCount,
    },
    fetchJson,
    getGraph: () => state.graph,
    folderColor: (folder) => folderColor(folder, state.theme),
    onSelect: (path) => selectNode(path, { fly: true, open: true }),
  });

  function toast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    window.setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  function renderSearch(query) {
    state.searchIndex = 0;
    renderSearchResults(els.searchResults, query, state.graph?.nodes ?? [], (folder) => folderColor(folder, state.theme), chooseSearch);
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

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (err) {
      /* ignore quota / private mode */
    }
    drawGraph(performance.now());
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
    resetCamera();
  }

  document.getElementById("search-open").addEventListener("click", openSearch);
  document.getElementById("search-esc").addEventListener("click", closeSearch);
  document.getElementById("reader-close").addEventListener("click", closeReader);
  document.getElementById("rail-reset").addEventListener("click", resetAtlas);
  document.getElementById("reset-camera").addEventListener("click", resetCamera);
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
      state.targetPanX = 0;
      state.targetPanY = 0;
      button.setAttribute("aria-pressed", "true");
      document.querySelectorAll("[data-dim]").forEach((item) => {
        if (item !== button) item.setAttribute("aria-pressed", "false");
      });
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
      event.stopPropagation();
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
  els.driftToggle.addEventListener("click", () => {
    state.drift = !state.drift;
    els.driftToggle.textContent = state.drift ? "[DRIFT: ON]" : "[DRIFT: OFF]";
    els.driftToggle.classList.toggle("active", state.drift);
    els.driftToggle.setAttribute("aria-pressed", String(state.drift));
  });
  els.boundsToggle.addEventListener("click", () => {
    state.showBounds = !state.showBounds;
    els.boundsToggle.classList.toggle("active", state.showBounds);
    els.boundsToggle.setAttribute("aria-pressed", String(state.showBounds));
  });

  applyTheme(state.theme);
  loadGraph().catch((error) => toast(error.message));
})();
