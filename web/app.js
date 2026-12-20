(() => {
  const THEME_KEY = "memory-graph-theme";
  const DOMAIN_COLORS = {
    "bdk-main-work": "#F5F5F5",
    bdk_research: "#D4D4D4",
    blocksci: "#A3A3A3",
    coinswap: "#F3A871",
    general: "#737373",
    agents: "#E5E5E5",
    root: "#737373",
  };
  const FALLBACK_COLORS = ["#F5F5F5", "#D4D4D4", "#A3A3A3", "#737373", "#E5E5E5", "#F3A871"];
  const LIGHT_DOMAIN_COLORS = {
    "bdk-main-work": "#262626",
    bdk_research: "#525252",
    blocksci: "#737373",
    coinswap: "#904D18",
    general: "#A3A3A3",
    agents: "#404040",
    root: "#737373",
  };
  const LIGHT_FALLBACK_COLORS = ["#262626", "#525252", "#737373", "#A3A3A3", "#404040", "#904D18"];

  const state = {
    graph: null,
    nodesById: new Map(),
    positionsById: new Map(),
    positions2dById: new Map(),
    projectedById: new Map(),
    edges: [],
    dim: 3,
    flatMix: 0,
    drift: true,
    showBounds: true,
    yaw: 0.42,
    pitch: 0.24,
    zoom: 1.08,
    panX: 0,
    panY: 0,
    targetYaw: 0.42,
    targetPitch: 0.24,
    targetZoom: 1.08,
    targetPanX: 0,
    targetPanY: 0,
    dragging: false,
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
    lastFrameAt: 0,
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
      if (state.dim === 3) {
        state.targetYaw += dx * 0.006;
        state.targetPitch = Math.max(-1.2, Math.min(1.2, state.targetPitch + dy * 0.006));
      } else {
        state.targetPanX += dx / state.zoom;
        state.targetPanY += dy / state.zoom;
      }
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
    const factor = event.deltaY > 0 ? 0.92 : 1.08;
    state.targetZoom = Math.max(0.65, Math.min(1.85, state.targetZoom * factor));
  }, { passive: false });
  window.addEventListener("resize", resizeCanvas);
  requestAnimationFrame(renderGraph);

  function hashFolder(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) {
      hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  function folderColor(folder) {
    const colors = state.theme === "dark" ? DOMAIN_COLORS : LIGHT_DOMAIN_COLORS;
    const fallback = state.theme === "dark" ? FALLBACK_COLORS : LIGHT_FALLBACK_COLORS;
    if (colors[folder]) return colors[folder];
    return fallback[hashFolder(folder) % fallback.length];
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

  function linkColor(link, focus) {
    const related = !focus || (focus.has(link.source) && focus.has(link.target));
    if (link.kind === "semantic") {
      const alpha = related ? 0.23 + Math.max(0, (link.score || 0) - 0.7) * 0.65 : 0.045;
      return state.theme === "dark" ? `rgba(243,168,113,${alpha})` : `rgba(144,77,24,${alpha})`;
    }
    return state.theme === "dark"
      ? `rgba(242,242,242,${related ? (focus ? 0.78 : 0.28) : 0.045})`
      : `rgba(38,38,38,${related ? (focus ? 0.68 : 0.24) : 0.045})`;
  }

  function layoutGraphNodes(nodes) {
    state.positionsById.clear();
    const groups = new Map();
    for (const node of nodes) {
      if (!groups.has(node.folder)) groups.set(node.folder, []);
      groups.get(node.folder).push(node);
    }

    const folders = [...groups.keys()].sort((a, b) => a.localeCompare(b));
    const orbitRadius = Math.min(185, Math.max(125, Math.min(canvasWidth, canvasHeight) * 0.31));
    folders.forEach((folder, folderIndex) => {
      const members = groups.get(folder).slice().sort((a, b) => a.title.localeCompare(b.title));
      const angle = -Math.PI / 2 + folderIndex * Math.PI * 2 / Math.max(1, folders.length);
      const center = {
        x: Math.cos(angle) * orbitRadius,
        y: Math.sin(angle) * orbitRadius * 0.76,
        z: Math.sin(angle * 2) * 46,
      };
      members.forEach((node, index) => {
        const localAngle = index * 2.399963229728653 + folderIndex * 0.73;
        const localRadius = members.length < 2 ? 0 : 18 + 15 * Math.sqrt(index);
        state.positionsById.set(node.id, {
          x: center.x + Math.cos(localAngle) * localRadius,
          y: center.y + Math.sin(localAngle) * localRadius * 0.75,
          z: center.z + Math.cos(localAngle * 1.7) * Math.min(24, localRadius * 0.48),
        });
      });
    });

    const springs = [
      ...state.graph.wikilink_edges.map((edge) => ({ ...edge, rest: 62 })),
      ...state.graph.semantic_edges.map((edge) => ({ ...edge, rest: 94 })),
    ];
    const velocities = new Map(nodes.map((node) => [node.id, { x: 0, y: 0, z: 0 }]));
    const iterations = nodes.length > 300 ? 28 : nodes.length > 100 ? 44 : 72;
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const forces = new Map(nodes.map((node) => [node.id, { x: 0, y: 0, z: 0 }]));
      for (let i = 0; i < nodes.length; i += 1) {
        const left = nodes[i];
        const a = state.positionsById.get(left.id);
        const fa = forces.get(left.id);
        for (let j = i + 1; j < nodes.length; j += 1) {
          const right = nodes[j];
          const b = state.positionsById.get(right.id);
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let dz = a.z - b.z;
          let distance = Math.hypot(dx, dy, dz);
          if (distance < 0.01) {
            dx = (i + 1) * 0.13;
            dy = (j + 1) * 0.09;
            dz = (i + j + 1) * 0.07;
            distance = Math.hypot(dx, dy, dz);
          }
          const minimum = left.folder === right.folder ? 42 : 31;
          if (distance < minimum) {
            const magnitude = (minimum - distance) * 0.024 / distance;
            const fx = dx * magnitude;
            const fy = dy * magnitude;
            const fz = dz * magnitude;
            fa.x += fx; fa.y += fy; fa.z += fz;
            const fb = forces.get(right.id);
            fb.x -= fx; fb.y -= fy; fb.z -= fz;
          }
        }
      }

      for (const spring of springs) {
        const a = state.positionsById.get(spring.source);
        const b = state.positionsById.get(spring.target);
        if (!a || !b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dz = b.z - a.z;
        const distance = Math.hypot(dx, dy, dz) || 0.01;
        const magnitude = (distance - spring.rest) * 0.006 / distance;
        dx *= magnitude; dy *= magnitude; dz *= magnitude;
        const fa = forces.get(spring.source);
        const fb = forces.get(spring.target);
        fa.x += dx; fa.y += dy; fa.z += dz;
        fb.x -= dx; fb.y -= dy; fb.z -= dz;
      }

      for (const node of nodes) {
        const position = state.positionsById.get(node.id);
        const velocity = velocities.get(node.id);
        const force = forces.get(node.id);
        velocity.x = (velocity.x + force.x - position.x * 0.00055) * 0.72;
        velocity.y = (velocity.y + force.y - position.y * 0.00055) * 0.72;
        velocity.z = (velocity.z + force.z - position.z * 0.0008) * 0.72;
        const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
        if (speed > 4) {
          velocity.x *= 4 / speed;
          velocity.y *= 4 / speed;
          velocity.z *= 4 / speed;
        }
        position.x += velocity.x;
        position.y += velocity.y;
        position.z += velocity.z;
      }
    }
    for (const position of state.positionsById.values()) {
      position.x *= 1.8;
      position.y *= 1.8;
      position.z *= 1.8;
    }

    layoutGraphNodes2d(nodes);
  }

  function layoutGraphNodes2d(nodes) {
    state.positions2dById.clear();
    const groups = new Map();
    for (const node of nodes) {
      if (!groups.has(node.folder)) groups.set(node.folder, []);
      groups.get(node.folder).push(node);
    }

    const folders = [...groups.keys()].sort((a, b) => a.localeCompare(b));
    const columns = Math.ceil(Math.sqrt(folders.length));
    const rows = Math.ceil(folders.length / columns);
    const layoutScale = Math.min(1, Math.max(0.52, Math.min(canvasWidth / 760, canvasHeight / 620)));
    const columnSpacing = 185 * layoutScale;
    const rowSpacing = 150 * layoutScale;
    const centers = new Map();

    folders.forEach((folder, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      centers.set(folder, {
        x: (column - (columns - 1) / 2) * columnSpacing,
        y: (row - (rows - 1) / 2) * rowSpacing,
      });
      const members = groups.get(folder).slice().sort((a, b) => a.title.localeCompare(b.title));
      members.forEach((node, memberIndex) => {
        const angle = memberIndex * 2.399963229728653 + index * 0.73;
        const radius = members.length < 2 ? 0 : (24 + 20 * Math.sqrt(memberIndex)) * layoutScale;
        const center = centers.get(folder);
        state.positions2dById.set(node.id, {
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        });
      });
    });

    const springs = [
      ...state.graph.wikilink_edges.map((edge) => ({ ...edge, rest: 92, strength: 0.006 })),
      ...state.graph.semantic_edges.map((edge) => ({ ...edge, rest: 135, strength: 0.0035 })),
    ];
    const velocities = new Map(nodes.map((node) => [node.id, { x: 0, y: 0 }]));
    const iterations = nodes.length > 300 ? 28 : nodes.length > 100 ? 42 : 64;

    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const forces = new Map(nodes.map((node) => [node.id, { x: 0, y: 0 }]));
      for (let i = 0; i < nodes.length; i += 1) {
        const left = nodes[i];
        const a = state.positions2dById.get(left.id);
        for (let j = i + 1; j < nodes.length; j += 1) {
          const right = nodes[j];
          const b = state.positions2dById.get(right.id);
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let distance = Math.hypot(dx, dy);
          if (distance < 0.01) {
            dx = (i + 1) * 0.13;
            dy = (j + 1) * 0.09;
            distance = Math.hypot(dx, dy);
          }
          const minimum = left.folder === right.folder ? 64 : 48;
          if (distance < minimum) {
            const magnitude = (minimum - distance) * 0.035 / distance;
            const fx = dx * magnitude;
            const fy = dy * magnitude;
            forces.get(left.id).x += fx;
            forces.get(left.id).y += fy;
            forces.get(right.id).x -= fx;
            forces.get(right.id).y -= fy;
          }
        }
      }

      for (const spring of springs) {
        const a = state.positions2dById.get(spring.source);
        const b = state.positions2dById.get(spring.target);
        if (!a || !b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 0.01;
        const magnitude = (distance - spring.rest) * spring.strength / distance;
        dx *= magnitude;
        dy *= magnitude;
        forces.get(spring.source).x += dx;
        forces.get(spring.source).y += dy;
        forces.get(spring.target).x -= dx;
        forces.get(spring.target).y -= dy;
      }

      for (const node of nodes) {
        const position = state.positions2dById.get(node.id);
        const center = centers.get(node.folder);
        const velocity = velocities.get(node.id);
        const force = forces.get(node.id);
        velocity.x = (velocity.x + force.x + (center.x - position.x) * 0.0018) * 0.68;
        velocity.y = (velocity.y + force.y + (center.y - position.y) * 0.0018) * 0.68;
        const speed = Math.hypot(velocity.x, velocity.y);
        if (speed > 5) {
          velocity.x *= 5 / speed;
          velocity.y *= 5 / speed;
        }
        position.x += velocity.x;
        position.y += velocity.y;
      }
    }

    for (const position of state.positions2dById.values()) {
      position.x *= 1.2;
      position.y *= 1.2;
    }
  }

  function rotatePosition(position) {
    const depthMix = 1 - state.flatMix;
    const z = position.z * depthMix;
    const yaw = state.yaw * depthMix;
    const pitch = state.pitch * depthMix;
    const x1 = position.x * Math.cos(yaw) - z * Math.sin(yaw);
    const z1 = position.x * Math.sin(yaw) + z * Math.cos(yaw);
    return {
      x: x1,
      y: position.y * Math.cos(pitch) - z1 * Math.sin(pitch),
      depth: position.y * Math.sin(pitch) + z1 * Math.cos(pitch),
    };
  }

  function projectPoint(x, y, z, flatPosition = { x, y }) {
    const rotated = rotatePosition({ x, y, z });
    const fov = 520;
    const perspective = fov / (fov + rotated.depth);
    const scale3d = perspective * state.zoom;
    const x3d = rotated.x * scale3d;
    const y3d = rotated.y * scale3d;
    const x2d = flatPosition.x * state.zoom;
    const y2d = flatPosition.y * state.zoom;
    const xProjected = x3d + (x2d - x3d) * state.flatMix;
    const yProjected = y3d + (y2d - y3d) * state.flatMix;
    const centerX = canvasWidth * 0.48 + (els.reader.hidden ? 0 : -55);
    return {
      x: centerX + xProjected + state.panX,
      y: canvasHeight / 2 + yProjected + state.panY,
      depth: rotated.depth * (1 - state.flatMix),
      scale: scale3d + (state.zoom - scale3d) * state.flatMix,
    };
  }

  function projectNode(node, time) {
    const position = state.positionsById.get(node.id);
    const flatPosition = state.positions2dById.get(node.id);
    if (!position || !flatPosition) return null;
    const drift = state.drift && state.dim === 3 ? Math.sin(time * 0.001 + hashFolder(node.id)) * 2.5 : 0;
    return projectPoint(position.x, position.y + drift, position.z, flatPosition);
  }

  const BOUNDS_VERTICES = [
    [-170, -150, -150], [170, -150, -150], [170, 150, -150], [-170, 150, -150],
    [-170, -150, 150], [170, -150, 150], [170, 150, 150], [-170, 150, 150],
  ];
  const BOUNDS_EDGES = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];

  function drawRadar() {
    const centerX = canvasWidth * 0.48 + (els.reader.hidden ? 0 : -55);
    const centerY = canvasHeight / 2;
    canvasContext.save();
    canvasContext.strokeStyle = state.theme === "dark" ? "rgba(242,242,242,0.05)" : "rgba(38,38,38,0.06)";
    canvasContext.lineWidth = 1;
    [120, 220].forEach((radius, index) => {
      canvasContext.beginPath();
      canvasContext.setLineDash(index ? [3, 5] : []);
      canvasContext.arc(centerX, centerY, radius, 0, Math.PI * 2);
      canvasContext.stroke();
    });
    canvasContext.setLineDash([]);
    canvasContext.strokeStyle = state.theme === "dark" ? "rgba(242,242,242,0.035)" : "rgba(38,38,38,0.04)";
    canvasContext.beginPath();
    canvasContext.moveTo(centerX - 330, centerY);
    canvasContext.lineTo(centerX + 330, centerY);
    canvasContext.moveTo(centerX, centerY - 330);
    canvasContext.lineTo(centerX, centerY + 330);
    canvasContext.stroke();
    canvasContext.restore();
  }

  function drawBounds() {
    if (!state.showBounds) return;
    const corners = BOUNDS_VERTICES.map(([x, y, z]) => projectPoint(x, y, z));
    canvasContext.save();
    canvasContext.strokeStyle = state.theme === "dark" ? "rgba(242,242,242,0.10)" : "rgba(38,38,38,0.12)";
    canvasContext.lineWidth = 1;
    canvasContext.setLineDash([3, 5]);
    for (const [start, end] of BOUNDS_EDGES) {
      canvasContext.beginPath();
      canvasContext.moveTo(corners[start].x, corners[start].y);
      canvasContext.lineTo(corners[end].x, corners[end].y);
      canvasContext.stroke();
    }
    canvasContext.restore();

    const origin = projectPoint(0, 0, 0);
    const axes = [
      { point: projectPoint(90, 0, 0), label: "X", color: state.theme === "dark" ? "rgba(242,242,242,0.45)" : "rgba(38,38,38,0.45)" },
      { point: projectPoint(0, -90, 0), label: "Y", color: state.theme === "dark" ? "rgba(242,242,242,0.45)" : "rgba(38,38,38,0.45)" },
      { point: projectPoint(0, 0, 90), label: "Z", color: state.theme === "dark" ? "rgba(243,168,113,0.75)" : "rgba(144,77,24,0.72)" },
    ];
    canvasContext.save();
    canvasContext.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
    for (const axis of axes) {
      canvasContext.strokeStyle = axis.color;
      canvasContext.fillStyle = axis.color;
      canvasContext.beginPath();
      canvasContext.moveTo(origin.x, origin.y);
      canvasContext.lineTo(axis.point.x, axis.point.y);
      canvasContext.stroke();
      canvasContext.fillText(axis.label, axis.point.x + 4, axis.point.y + 3);
    }
    canvasContext.restore();
  }

  function drawGraph(time) {
    if (!state.graph) return;
    canvasContext.clearRect(0, 0, canvasWidth, canvasHeight);
    drawRadar();
    drawBounds();

    const nodes = visibleNodes();
    const focusId = state.hoverId || state.selectedId;
    const focus = focusId ? neighborhood(focusId, 1) : null;
    const projected = nodes.map((node) => ({ node, point: projectNode(node, time) })).filter((item) => item.point);
    projected.sort((a, b) => b.point.depth - a.point.depth);
    state.projectedById = new Map(projected.map(({ node, point }) => [node.id, point]));
    els.graph.setAttribute("aria-label", `Knowledge graph: ${projected.length} notes rendered in ${state.dim === 2 ? "2D" : "3D"}`);

    for (const edge of state.edges) {
      const source = state.projectedById.get(edge.source);
      const target = state.projectedById.get(edge.target);
      if (!source || !target) continue;
      const highlighted = focus && (edge.source === focusId || edge.target === focusId);
      canvasContext.save();
      canvasContext.beginPath();
      canvasContext.setLineDash(edge.kind === "semantic" ? [4, 4] : []);
      canvasContext.moveTo(source.x, source.y);
      canvasContext.lineTo(target.x, target.y);
      canvasContext.strokeStyle = linkColor(edge, focus);
      canvasContext.lineWidth = highlighted ? 1.6 : 1;
      canvasContext.stroke();
      canvasContext.restore();
    }

    for (const { node, point } of projected) {
      const selected = node.id === state.selectedId;
      const hovered = node.id === state.hoverId;
      const neighbor = focus ? focus.has(node.id) : true;
      const depthAlpha = Math.max(0.32, Math.min(1, 0.78 - point.depth / 420));
      const radius = (selected ? 7.5 : hovered ? 6.5 : 5) * Math.max(0.7, Math.min(1.35, point.scale));
      canvasContext.save();
      canvasContext.globalAlpha = selected ? 1 : depthAlpha * (neighbor ? 1 : 0.5);

      if (node.locked) {
        canvasContext.beginPath();
        canvasContext.arc(point.x, point.y, radius + 4, 0, Math.PI * 2);
        canvasContext.strokeStyle = state.theme === "dark" ? "#F3A871" : "#904D18";
        canvasContext.lineWidth = 1.3;
        canvasContext.stroke();
      }
      if (selected) {
        const size = radius + 7.5;
        canvasContext.strokeStyle = state.theme === "dark" ? "#F2F2F2" : "#171717";
        canvasContext.lineWidth = 1.2;
        canvasContext.strokeRect(point.x - size, point.y - size, size * 2, size * 2);
      }

      canvasContext.beginPath();
      canvasContext.arc(point.x, point.y, radius, 0, Math.PI * 2);
      canvasContext.fillStyle = node.degree === 0
        ? (state.theme === "dark" ? "#080808" : "#F7F7F5")
        : folderColor(node.folder);
      canvasContext.fill();
      canvasContext.strokeStyle = state.theme === "dark" ? "#080808" : "#F7F7F5";
      canvasContext.lineWidth = 1.2;
      if (node.degree === 0) canvasContext.setLineDash([2, 2]);
      canvasContext.stroke();
      canvasContext.setLineDash([]);

      if (selected || hovered || (neighbor && point.scale > 1.05)) {
        canvasContext.font = `${selected || hovered ? "600" : "500"} 10px ui-monospace, SFMono-Regular, Menlo, monospace`;
        canvasContext.fillStyle = state.theme === "dark" ? "#F2F2F2" : "#171717";
        canvasContext.textAlign = "center";
        canvasContext.fillText(node.title, point.x, point.y + radius + 14, 210);
      }
      canvasContext.restore();
    }
  }

  function renderGraph(time) {
    const elapsed = state.lastFrameAt ? Math.min(40, time - state.lastFrameAt) : 16.67;
    state.lastFrameAt = time;
    const ease = 0.11;
    state.yaw += (state.targetYaw - state.yaw) * ease;
    state.pitch += (state.targetPitch - state.pitch) * ease;
    state.zoom += (state.targetZoom - state.zoom) * ease;
    state.panX += (state.targetPanX - state.panX) * ease;
    state.panY += (state.targetPanY - state.panY) * ease;
    const targetFlat = state.dim === 2 ? 1 : 0;
    state.flatMix += (targetFlat - state.flatMix) * 0.12;
    if (state.drift && !state.dragging && state.dim === 3) state.targetYaw += elapsed * 0.00008;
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
    let best = null;
    let bestDistance = 16;
    for (const node of visibleNodes()) {
      const point = state.projectedById.get(node.id);
      if (!point) continue;
      const distance = Math.hypot(clientX - point.x, clientY - point.y);
      if (distance < bestDistance) {
        best = node;
        bestDistance = distance;
      }
    }
    return best;
  }

  function resetCamera() {
    state.targetYaw = 0.42;
    state.targetPitch = 0.28;
    state.targetZoom = 1;
    state.targetPanX = 0;
    state.targetPanY = 0;
    state.dim = 3;
    document.querySelectorAll("[data-dim]").forEach((button) => {
      const active = Number(button.getAttribute("data-dim")) === 3;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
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
    if (state.dim === 2) {
      state.targetYaw = 0;
      state.targetPitch = 0;
      state.targetPanX = -flatPosition.x;
      state.targetPanY = -flatPosition.y;
    } else {
      state.targetYaw = Math.atan2(-position.x, Math.max(40, Math.abs(position.z))) * 0.55;
      state.targetPitch = Math.max(-0.9, Math.min(0.9, -position.y / 280));
    }
    state.targetZoom = 1.28;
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
    els.folderCount.textContent = `[${folders.length}]`;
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
