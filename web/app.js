import { layoutGraph2d, layoutGraph3d } from "./graph/layout.mjs";
import { createAdjacency, isIndexNode, selectVisibleNodes } from "./graph/model.mjs";
import { folderColor } from "./graph/palette.mjs";
import { drawGraphFrame, findHitNode as hitTestGraphNode } from "./graph/renderer.mjs";
import { advanceCamera, createCameraState, focusCameraOnNode, moveNodeToScreen, orbitCamera, panCamera, resetCamera as resetCameraState, zoomCamera } from "./graph/projection.mjs";
import { createGraphSimulation, DEFAULT_GRAPH_SETTINGS, normalizeGraphSettings, reheatGraphSimulation, stepGraphSimulation } from "./graph/forces.mjs";
import { renderHud as renderGraphHud } from "./ui/hud.mjs";
import { renderSearchResults } from "./ui/search.mjs";
import { createNoteReader } from "./ui/reader.mjs";

(() => {
  const THEME_KEY = "memory-graph-theme";
  const SETTINGS_KEY = "memory-graph-settings";
  function loadSettings() {
    try {
      return normalizeGraphSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null"));
    } catch {
      return { ...DEFAULT_GRAPH_SETTINGS };
    }
  }

  const state = {
    graph: null,
    nodesById: new Map(),
    positionsById: new Map(),
    positions2dById: new Map(),
    projectedById: new Map(),
    edges: [],
    ...createCameraState(),
    settings: loadSettings(),
    dragMoved: false,
    dragStartX: 0,
    dragStartY: 0,
    dragKind: null,
    dragNodeId: null,
    simulation: null,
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
    graphAxes: document.getElementById("graph-axes"),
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
    readerResizeHandle: document.getElementById("reader-resize-handle"),
    readerPath: document.getElementById("reader-path"),
    indexNotesToggle: document.getElementById("index-notes-toggle"),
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
    settingsPanel: document.getElementById("graph-settings"),
    settingsToggle: document.getElementById("graph-settings-toggle"),
    settingsClose: document.getElementById("graph-settings-close"),
    settingsReset: document.getElementById("restore-graph-settings"),
    zoomIn: document.getElementById("zoom-in"),
    zoomOut: document.getElementById("zoom-out"),
  };

  const canvasContext = els.graph.getContext("2d", { alpha: true });
  const axesContext = els.graphAxes.getContext("2d", { alpha: true });
  let canvasWidth = window.innerWidth;
  let canvasHeight = window.innerHeight;
  let canvasDpr = 1;
  state.drift = state.settings.drift;
  state.showBounds = state.settings.bounds;
  state.readerWidth = loadReaderWidth();
  applyReaderWidth();

  function loadReaderWidth() {
    try {
      const stored = Number(localStorage.getItem("memory-graph-reader-width"));
      return Number.isFinite(stored) && stored > 0 ? stored : 360;
    } catch {
      return 360;
    }
  }

  function clampReaderWidth(width) {
    return Math.max(300, Math.min(Math.min(720, window.innerWidth - 32), width));
  }

  function applyReaderWidth() {
    state.readerWidth = clampReaderWidth(state.readerWidth);
    document.documentElement.style.setProperty("--reader-width", `${state.readerWidth}px`);
    els.readerResizeHandle.setAttribute("aria-valuemin", "300");
    els.readerResizeHandle.setAttribute("aria-valuemax", String(Math.min(720, window.innerWidth - 32)));
    els.readerResizeHandle.setAttribute("aria-valuenow", String(state.readerWidth));
  }

  function saveReaderWidth() {
    try {
      localStorage.setItem("memory-graph-reader-width", String(state.readerWidth));
    } catch {
      /* Storage is optional for reader sizing. */
    }
  }

  function resizeCanvas() {
    applyReaderWidth();
    canvasDpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasWidth = window.innerWidth;
    canvasHeight = window.innerHeight;
    els.graph.width = Math.round(canvasWidth * canvasDpr);
    els.graph.height = Math.round(canvasHeight * canvasDpr);
    els.graph.style.width = `${canvasWidth}px`;
    els.graph.style.height = `${canvasHeight}px`;
    canvasContext.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    els.graphAxes.width = Math.round(80 * canvasDpr);
    els.graphAxes.height = Math.round(80 * canvasDpr);
    els.graphAxes.style.width = "80px";
    els.graphAxes.style.height = "80px";
    axesContext.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    if (state.graph?.nodes) layoutGraphNodes2d(state.graph.nodes);
  }

  function graphViewport() {
    return { width: canvasWidth, height: canvasHeight, readerOpen: !els.reader.hidden };
  }

  function localPointer(event) {
    const rect = els.graph.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  resizeCanvas();
  els.graph.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || state.dragging) return;
    const point = localPointer(event);
    const node = findHitNode(point.x, point.y);
    state.dragging = true;
    state.dragMoved = false;
    state.dragKind = node ? "node" : "background";
    state.dragNodeId = node?.id ?? null;
    state.dragStartX = state.lastX = event.clientX;
    state.dragStartY = state.lastY = event.clientY;
    state.activePointerId = event.pointerId;
    if (node && state.simulation) {
      state.simulation.pinnedId = node.id;
      const velocity = state.simulation.velocities.get(node.id);
      if (velocity) velocity.x = velocity.y = velocity.z = 0;
    }
    els.graph.setPointerCapture(event.pointerId);
    els.graph.style.cursor = "grabbing";
  });

  els.graph.addEventListener("pointermove", (event) => {
    if (state.dragging && event.pointerId === state.activePointerId) {
      const dx = event.clientX - state.lastX;
      const dy = event.clientY - state.lastY;
      if (Math.hypot(event.clientX - state.dragStartX, event.clientY - state.dragStartY) > 3) state.dragMoved = true;
      if (state.dragKind === "node") {
        if (state.dragMoved) {
          const point = localPointer(event);
          const id = state.dragNodeId;
          const moved = moveNodeToScreen(
            state.positionsById.get(id), state.positions2dById.get(id), point.x, point.y, state, graphViewport(),
          );
          state.positionsById.set(id, moved.position);
          state.positions2dById.set(id, moved.flatPosition);
          if (state.simulation) reheatGraphSimulation(state.simulation, 0.48);
        }
      } else if (state.dim === 3 && event.shiftKey) {
        orbitCamera(state, dx, dy);
      } else {
        panCamera(state, dx, dy);
      }
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      els.tooltip.hidden = true;
      return;
    }

    const point = localPointer(event);
    const node = findHitNode(point.x, point.y);
    const nextHoverId = node?.id ?? null;
    if (nextHoverId !== state.hoverId) {
      state.hoverId = nextHoverId;
      updateTooltip(node, event);
    } else if (node) {
      updateTooltip(node, event);
    }
    els.graph.style.cursor = node ? "pointer" : "grab";
  });

  function finishPointer(event) {
    if (!state.dragging || event.pointerId !== state.activePointerId) return;
    const cancelled = event.type === "pointercancel";
    const moved = state.dragMoved;
    const kind = state.dragKind;
    const nodeId = state.dragNodeId;
    state.dragging = false;
    state.activePointerId = null;
    state.dragKind = null;
    state.dragNodeId = null;
    els.graph.style.cursor = "grab";
    if (kind === "node" && state.simulation) {
      state.simulation.pinnedId = null;
      const velocity = state.simulation.velocities.get(nodeId);
      if (velocity) velocity.x = velocity.y = velocity.z = 0;
      if (moved) reheatGraphSimulation(state.simulation, 0.82);
    }
    if (!cancelled && !moved) {
      if (kind === "node" && nodeId) selectNode(nodeId, { fly: true, open: true });
      else closeReader();
    }
  }

  els.graph.addEventListener("pointerup", finishPointer);
  els.graph.addEventListener("pointercancel", finishPointer);
  els.graph.addEventListener("wheel", (event) => {
    event.preventDefault();
    const point = localPointer(event);
    zoomCamera(state, event.deltaY, point, graphViewport(), state.settings.zoomSensitivity);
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
    state.positionsById = layoutGraph3d(nodes, state.graph, canvasWidth, canvasHeight, state.settings);
    state.positions2dById = layoutGraph2d(nodes, state.graph, canvasWidth, canvasHeight, state.settings);
  }

  function layoutGraphNodes2d(nodes) {
    state.positions2dById = layoutGraph2d(nodes, state.graph, canvasWidth, canvasHeight, state.settings);
    if (state.simulation) state.simulation.positions2d = state.positions2dById;
  }

  function drawGraph(time) {
    const nodes = visibleNodes();
    state.projectedById = drawGraphFrame(canvasContext, {
      nodes,
      edges: state.edges,
      positions3d: state.positionsById,
      positions2d: state.positions2dById,
      camera: state,
      viewport: { width: canvasWidth, height: canvasHeight, readerOpen: !els.reader.hidden, isMobile: canvasWidth <= 860 },
      theme: state.theme,
      settings: state.settings,
      adjacency: createAdjacency(catalogEdges()),
      axesContext,
      time,
    });
    els.graph.setAttribute("aria-label", `Knowledge graph: ${nodes.length} notes rendered in ${state.dim === 2 ? "2D" : "3D"}`);
  }

  function renderGraph(time) {
    advanceCamera(state, time);
    if (state.simulation) stepGraphSimulation(state.simulation, state.dim);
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
    return hitTestGraphNode(visibleNodes(), state.projectedById, clientX, clientY, 18 * state.settings.nodeSize);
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
      showIndexNotes: state.settings.showIndexNotes,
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
    state.simulation = createGraphSimulation(nodes, state.edges, state.positionsById, state.positions2dById, state.settings);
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
    layoutGraphNodes(payload.nodes);
    if (openInitialNote) {
      const initialNode = payload.nodes.find((node) => !isIndexNode(node)) ?? payload.nodes[0];
      state.selectedId = initialNode.id;
    }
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

  function resizeReaderFromPointer(event) {
    state.readerWidth = clampReaderWidth(window.innerWidth - event.clientX - 16);
    applyReaderWidth();
  }

  els.readerResizeHandle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || window.innerWidth <= 860) return;
    event.preventDefault();
    state.readerResizing = true;
    document.body.classList.add("reader-resizing");
    els.readerResizeHandle.setPointerCapture(event.pointerId);
  });
  els.readerResizeHandle.addEventListener("pointermove", (event) => {
    if (state.readerResizing) resizeReaderFromPointer(event);
  });
  function finishReaderResize(event) {
    if (!state.readerResizing) return;
    state.readerResizing = false;
    document.body.classList.remove("reader-resizing");
    saveReaderWidth();
  }
  els.readerResizeHandle.addEventListener("pointerup", finishReaderResize);
  els.readerResizeHandle.addEventListener("pointercancel", finishReaderResize);
  els.readerResizeHandle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    state.readerWidth = clampReaderWidth(state.readerWidth + (event.key === "ArrowLeft" ? 16 : -16) * (event.shiftKey ? 2 : 1));
    applyReaderWidth();
    saveReaderWidth();
  });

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

  function syncGraphSettingsUI() {
    els.indexNotesToggle.checked = state.settings.showIndexNotes;
    for (const input of document.querySelectorAll("[data-setting]")) {
      const key = input.dataset.setting;
      input.value = String(state.settings[key]);
      const output = document.querySelector(`[data-setting-value="${key}"]`);
      if (output) output.value = key === "centerStrength" || key === "linkStrength"
        ? Number(state.settings[key]).toFixed(2)
        : String(state.settings[key]);
    }
    state.drift = state.settings.drift;
    state.showBounds = state.settings.bounds;
    els.driftToggle.textContent = state.drift ? "[DRIFT: ON]" : "[DRIFT: OFF]";
    els.driftToggle.classList.toggle("active", state.drift);
    els.driftToggle.setAttribute("aria-pressed", String(state.drift));
    els.boundsToggle.classList.toggle("active", state.showBounds);
    els.boundsToggle.setAttribute("aria-pressed", String(state.showBounds));
  }

  function applyGraphSettings(nextSettings) {
    const previous = state.settings;
    state.settings = normalizeGraphSettings(nextSettings);
    syncGraphSettingsUI();
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch {
      /* storage may be unavailable in private browsing */
    }
    const forceChanged = ["centerStrength", "repelStrength", "linkStrength", "linkDistance"]
      .some((key) => previous[key] !== state.settings[key]);
    const indexFilterChanged = previous.showIndexNotes !== state.settings.showIndexNotes;
    if (indexFilterChanged) applyGraphData();
    if (state.simulation) {
      state.simulation.settings = state.settings;
      if (forceChanged || indexFilterChanged) reheatGraphSimulation(state.simulation, 0.85);
    }
  }

  function setSettingsOpen(open) {
    els.settingsPanel.hidden = !open;
    els.settingsToggle.setAttribute("aria-expanded", String(open));
    els.settingsToggle.classList.toggle("active", open);
  }

  function zoomAtCenter(deltaY) {
    const centerX = canvasWidth * 0.48 + (!els.reader.hidden ? -55 : 0);
    zoomCamera(state, deltaY, { x: centerX, y: canvasHeight / 2 }, graphViewport(), state.settings.zoomSensitivity);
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
  els.settingsToggle.addEventListener("click", () => setSettingsOpen(els.settingsPanel.hidden));
  els.settingsClose.addEventListener("click", () => setSettingsOpen(false));
  els.settingsReset.addEventListener("click", () => applyGraphSettings({ ...DEFAULT_GRAPH_SETTINGS }));
  els.settingsPanel.addEventListener("input", (event) => {
    if (!event.target.matches("[data-setting]")) return;
    applyGraphSettings({ ...state.settings, [event.target.dataset.setting]: event.target.value });
  });
  document.addEventListener("pointerdown", (event) => {
    if (!els.settingsPanel.hidden && !els.settingsPanel.contains(event.target) && event.target !== els.settingsToggle) {
      setSettingsOpen(false);
    }
  });
  els.zoomIn.addEventListener("click", () => zoomAtCenter(-125));
  els.zoomOut.addEventListener("click", () => zoomAtCenter(125));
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
  els.indexNotesToggle.addEventListener("change", () => {
    applyGraphSettings({ ...state.settings, showIndexNotes: els.indexNotesToggle.checked });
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
    const active = document.activeElement;
    if (
      (meta && event.key.toLowerCase() === "k") ||
      (event.key === "/" && els.searchOverlay.hidden && active.tagName !== "INPUT")
    ) {
      event.preventDefault();
      openSearch();
    } else if (event.key === "Escape") {
      if (!els.settingsPanel.hidden) setSettingsOpen(false);
      else if (!els.searchOverlay.hidden) closeSearch();
      else if (!els.reader.hidden) closeReader();
    } else if (!meta && !event.altKey && active.tagName !== "INPUT" && active.tagName !== "TEXTAREA") {
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomAtCenter(-125);
      } else if (event.key === "-") {
        event.preventDefault();
        zoomAtCenter(125);
      } else if (event.key === "0") {
        resetCamera();
      }
    }
  });
  window.addEventListener("mousemove", (event) => {
    if (!els.tooltip.hidden && state.hoverId) {
      els.tooltip.style.left = `${Math.min(event.clientX + 16, window.innerWidth - 300)}px`;
      els.tooltip.style.top = `${Math.min(event.clientY + 16, window.innerHeight - 110)}px`;
    }
  });
  els.driftToggle.addEventListener("click", () => applyGraphSettings({ ...state.settings, drift: !state.drift }));
  els.boundsToggle.addEventListener("click", () => applyGraphSettings({ ...state.settings, bounds: !state.showBounds }));

  syncGraphSettingsUI();
  applyTheme(state.theme);
  loadGraph().catch((error) => toast(error.message));
})();
