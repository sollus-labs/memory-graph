import { DEFAULT_GRAPH_SETTINGS } from "./forces.mjs";

function groupByFolder(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    if (!groups.has(node.folder)) groups.set(node.folder, []);
    groups.get(node.folder).push(node);
  }
  return groups;
}

export function layoutGraph3d(nodes, graph, width, height, settings = DEFAULT_GRAPH_SETTINGS) {
  const positions = new Map();
  const groups = groupByFolder(nodes);
  const folders = [...groups.keys()].sort((a, b) => a.localeCompare(b));
  const orbitRadius = Math.min(185, Math.max(125, Math.min(width, height) * 0.31));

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
      positions.set(node.id, {
        x: center.x + Math.cos(localAngle) * localRadius,
        y: center.y + Math.sin(localAngle) * localRadius * 0.75,
        z: center.z + Math.cos(localAngle * 1.7) * Math.min(24, localRadius * 0.48),
      });
    });
  });

  const springs = [
    ...graph.wikilink_edges.map((edge) => ({ ...edge, rest: settings.linkDistance / 1.8, strength: 0.006 * settings.linkStrength })),
    ...graph.semantic_edges.map((edge) => ({ ...edge, rest: settings.linkDistance * 1.48 / 1.8, strength: 0.006 * settings.linkStrength })),
  ];
  const velocities = new Map(nodes.map((node) => [node.id, { x: 0, y: 0, z: 0 }]));
  const iterations = nodes.length > 300 ? 28 : nodes.length > 100 ? 44 : 72;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const forces = new Map(nodes.map((node) => [node.id, { x: 0, y: 0, z: 0 }]));
    for (let i = 0; i < nodes.length; i += 1) {
      const left = nodes[i];
      const a = positions.get(left.id);
      const fa = forces.get(left.id);
      for (let j = i + 1; j < nodes.length; j += 1) {
        const right = nodes[j];
        const b = positions.get(right.id);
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
        const minimum = (left.folder === right.folder ? 42 : 31) * (0.7 + settings.repelStrength / 33.3);
        if (distance < minimum) {
          const magnitude = (minimum - distance) * 0.024 * settings.repelStrength / 10 / distance;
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
      const a = positions.get(spring.source);
      const b = positions.get(spring.target);
      if (!a || !b) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dz = b.z - a.z;
      const distance = Math.hypot(dx, dy, dz) || 0.01;
      const magnitude = (distance - spring.rest) * spring.strength / distance;
      dx *= magnitude; dy *= magnitude; dz *= magnitude;
      const fa = forces.get(spring.source);
      const fb = forces.get(spring.target);
      fa.x += dx; fa.y += dy; fa.z += dz;
      fb.x -= dx; fb.y -= dy; fb.z -= dz;
    }

    for (const node of nodes) {
      const position = positions.get(node.id);
      const velocity = velocities.get(node.id);
      const force = forces.get(node.id);
      const centerStrength = settings.centerStrength / 0.25;
      velocity.x = (velocity.x + force.x - position.x * 0.00055 * centerStrength) * 0.72;
      velocity.y = (velocity.y + force.y - position.y * 0.00055 * centerStrength) * 0.72;
      velocity.z = (velocity.z + force.z - position.z * 0.0008 * centerStrength) * 0.72;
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

  for (const position of positions.values()) {
    position.x *= 1.8;
    position.y *= 1.8;
    position.z *= 1.8;
  }
  return positions;
}

export function layoutGraph2d(nodes, graph, width, height, settings = DEFAULT_GRAPH_SETTINGS) {
  const positions = new Map();
  const groups = groupByFolder(nodes);
  const folders = [...groups.keys()].sort((a, b) => a.localeCompare(b));
  const columns = Math.ceil(Math.sqrt(folders.length));
  const rows = Math.ceil(folders.length / columns);
  const scale = Math.min(1, Math.max(0.52, Math.min(width / 760, height / 620)));
  const columnSpacing = 185 * scale;
  const rowSpacing = 150 * scale;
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
      const radius = members.length < 2 ? 0 : (24 + 20 * Math.sqrt(memberIndex)) * scale;
      const center = centers.get(folder);
      positions.set(node.id, {
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
      });
    });
  });

  const springs = [
    ...graph.wikilink_edges.map((edge) => ({ ...edge, rest: settings.linkDistance / 1.2, strength: 0.006 * settings.linkStrength })),
    ...graph.semantic_edges.map((edge) => ({ ...edge, rest: settings.linkDistance * 1.48 / 1.2, strength: 0.0035 * settings.linkStrength })),
  ];
  const velocities = new Map(nodes.map((node) => [node.id, { x: 0, y: 0 }]));
  const iterations = nodes.length > 300 ? 28 : nodes.length > 100 ? 42 : 64;

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const forces = new Map(nodes.map((node) => [node.id, { x: 0, y: 0 }]));
    for (let i = 0; i < nodes.length; i += 1) {
      const left = nodes[i];
      const a = positions.get(left.id);
      for (let j = i + 1; j < nodes.length; j += 1) {
        const right = nodes[j];
        const b = positions.get(right.id);
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let distance = Math.hypot(dx, dy);
        if (distance < 0.01) {
          dx = (i + 1) * 0.13;
          dy = (j + 1) * 0.09;
          distance = Math.hypot(dx, dy);
        }
        const minimum = (left.folder === right.folder ? 64 : 48) * (0.7 + settings.repelStrength / 33.3);
        if (distance < minimum) {
          const magnitude = (minimum - distance) * 0.035 * settings.repelStrength / 10 / distance;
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
      const a = positions.get(spring.source);
      const b = positions.get(spring.target);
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
      const position = positions.get(node.id);
      const center = centers.get(node.folder);
      const velocity = velocities.get(node.id);
      const force = forces.get(node.id);
      const centerStrength = settings.centerStrength / 0.25;
      velocity.x = (velocity.x + force.x + (center.x - position.x) * 0.0018 * centerStrength) * 0.68;
      velocity.y = (velocity.y + force.y + (center.y - position.y) * 0.0018 * centerStrength) * 0.68;
      const speed = Math.hypot(velocity.x, velocity.y);
      if (speed > 5) {
        velocity.x *= 5 / speed;
        velocity.y *= 5 / speed;
      }
      position.x += velocity.x;
      position.y += velocity.y;
    }
  }

  for (const position of positions.values()) {
    position.x *= 1.2;
    position.y *= 1.2;
  }
  return positions;
}
