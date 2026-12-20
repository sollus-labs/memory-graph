export const DEFAULT_GRAPH_SETTINGS = Object.freeze({
  centerStrength: 0.25,
  repelStrength: 10,
  linkStrength: 1,
  linkDistance: 110,
  nodeSize: 1,
  linkThickness: 1,
  zoomSensitivity: 1,
  drift: true,
  bounds: true,
  showIndexNotes: false,
});

const SETTING_LIMITS = {
  centerStrength: [0, 1],
  repelStrength: [0, 40],
  linkStrength: [0, 2],
  linkDistance: [40, 220],
  nodeSize: [0.5, 2.5],
  linkThickness: [0.5, 3],
  zoomSensitivity: [0.5, 2],
};

export function normalizeGraphSettings(value) {
  const settings = { ...DEFAULT_GRAPH_SETTINGS };
  if (!value || typeof value !== "object") return settings;
  for (const [key, [minimum, maximum]] of Object.entries(SETTING_LIMITS)) {
    const candidate = Number(value[key]);
    if (Number.isFinite(candidate)) settings[key] = Math.max(minimum, Math.min(maximum, candidate));
  }
  if (typeof value.drift === "boolean") settings.drift = value.drift;
  if (typeof value.bounds === "boolean") settings.bounds = value.bounds;
  if (typeof value.showIndexNotes === "boolean") settings.showIndexNotes = value.showIndexNotes;
  return settings;
}

export function createGraphSimulation(nodes, edges, positions3d, positions2d, settings) {
  return {
    nodes,
    edges,
    positions3d,
    positions2d,
    settings,
    velocities: new Map(nodes.map(({ id }) => [id, { x: 0, y: 0, z: 0 }])),
    indexById: new Map(nodes.map(({ id }, index) => [id, index])),
    pinnedId: null,
    alpha: 0,
  };
}

export function reheatGraphSimulation(simulation, alpha = 0.72) {
  simulation.alpha = Math.max(simulation.alpha, alpha);
}

function cellKey(x, y, z, size) {
  return `${Math.floor(x / size)},${Math.floor(y / size)},${Math.floor(z / size)}`;
}

export function stepGraphSimulation(simulation, dimension) {
  if (simulation.alpha < 0.018 || simulation.nodes.length < 2) {
    simulation.alpha = 0;
    return false;
  }

  const is3d = dimension === 3;
  const positions = is3d ? simulation.positions3d : simulation.positions2d;
  const settings = simulation.settings;
  const alpha = simulation.alpha;
  const forces = new Map(simulation.nodes.map(({ id }) => [id, { x: 0, y: 0, z: 0 }]));
  const minDistance = 30 + settings.repelStrength * 1.25;
  const cellSize = Math.max(64, minDistance);
  const grid = new Map();

  for (const node of simulation.nodes) {
    const point = positions.get(node.id);
    if (!point) continue;
    const key = cellKey(point.x, point.y, is3d ? point.z : 0, cellSize);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(node);
  }

  const zRange = is3d ? 1 : 0;
  for (let index = 0; index < simulation.nodes.length; index += 1) {
    const node = simulation.nodes[index];
    const point = positions.get(node.id);
    if (!point) continue;
    const cellX = Math.floor(point.x / cellSize);
    const cellY = Math.floor(point.y / cellSize);
    const cellZ = is3d ? Math.floor(point.z / cellSize) : 0;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -zRange; dz <= zRange; dz += 1) {
          const nearby = grid.get(`${cellX + dx},${cellY + dy},${cellZ + dz}`) ?? [];
          for (const other of nearby) {
            if (simulation.indexById.get(other.id) <= index) continue;
            const otherPoint = positions.get(other.id);
            let vx = point.x - otherPoint.x;
            let vy = point.y - otherPoint.y;
            let vz = is3d ? point.z - otherPoint.z : 0;
            const distance = Math.hypot(vx, vy, vz) || 0.01;
            if (distance >= minDistance) continue;
            const amount = (minDistance - distance) * 0.012 * alpha * (settings.repelStrength / 10);
            vx = vx / distance * amount;
            vy = vy / distance * amount;
            vz = vz / distance * amount;
            const first = forces.get(node.id);
            const second = forces.get(other.id);
            first.x += vx; first.y += vy; first.z += vz;
            second.x -= vx; second.y -= vy; second.z -= vz;
          }
        }
      }
    }
  }

  for (const edge of simulation.edges) {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) continue;
    let dx = target.x - source.x;
    let dy = target.y - source.y;
    let dz = is3d ? target.z - source.z : 0;
    const distance = Math.hypot(dx, dy, dz) || 0.01;
    const rest = settings.linkDistance * (edge.kind === "semantic" ? 1.48 : 1);
    const amount = (distance - rest) * 0.0035 * settings.linkStrength * alpha / distance;
    dx *= amount; dy *= amount; dz *= amount;
    const sourceForce = forces.get(edge.source);
    const targetForce = forces.get(edge.target);
    if (sourceForce && edge.source !== simulation.pinnedId) {
      sourceForce.x += dx; sourceForce.y += dy; sourceForce.z += dz;
    }
    if (targetForce && edge.target !== simulation.pinnedId) {
      targetForce.x -= dx; targetForce.y -= dy; targetForce.z -= dz;
    }
  }

  const centerMultiplier = settings.centerStrength * 0.0012 * alpha;
  let moving = false;
  for (const node of simulation.nodes) {
    if (node.id === simulation.pinnedId) continue;
    const point = positions.get(node.id);
    const velocity = simulation.velocities.get(node.id);
    const force = forces.get(node.id);
    force.x -= point.x * centerMultiplier;
    force.y -= point.y * centerMultiplier;
    if (is3d) force.z -= point.z * centerMultiplier;
    velocity.x = (velocity.x + force.x) * 0.78;
    velocity.y = (velocity.y + force.y) * 0.78;
    if (is3d) velocity.z = (velocity.z + force.z) * 0.78;
    const speed = Math.hypot(velocity.x, velocity.y, is3d ? velocity.z : 0);
    if (speed > 4) {
      const scale = 4 / speed;
      velocity.x *= scale;
      velocity.y *= scale;
      if (is3d) velocity.z *= scale;
    }
    point.x += velocity.x;
    point.y += velocity.y;
    if (is3d) point.z += velocity.z;
    if (speed > 0.035) moving = true;
  }

  simulation.alpha *= simulation.pinnedId ? 0.985 : 0.94;
  if (!moving && !simulation.pinnedId) simulation.alpha = 0;
  return simulation.alpha >= 0.018;
}
