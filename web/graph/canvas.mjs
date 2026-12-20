import { getNeighborhood } from "./model.mjs";
import { folderColor, hashFolder } from "./palette.mjs";
import { projectNode, projectPoint } from "./projection.mjs";

const BOUNDS_VERTICES = [
  [-170, -150, -150], [170, -150, -150], [170, 150, -150], [-170, 150, -150],
  [-170, -150, 150], [170, -150, 150], [170, 150, 150], [-170, 150, 150],
];
const BOUNDS_EDGES = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];

function linkColor(edge, focus, theme, focusId) {
  const related = !focus || (focus.has(edge.source) && focus.has(edge.target));
  const highlighted = focus && (edge.source === focusId || edge.target === focusId);
  if (edge.kind === "semantic") {
    const alpha = highlighted ? 0.95 : related ? 0.23 + Math.max(0, (edge.score || 0) - 0.7) * 0.65 : 0.045;
    return theme === "dark" ? `rgba(243,168,113,${alpha})` : `rgba(144,77,24,${alpha})`;
  }
  const alpha = highlighted ? 0.92 : related ? (focus ? 0.78 : 0.28) : 0.045;
  return theme === "dark" ? `rgba(242,242,242,${alpha})` : `rgba(38,38,38,${alpha})`;
}

function drawRadar(context, viewport, theme) {
  const centerX = viewport.width * 0.48 + (viewport.readerOpen ? -55 : 0);
  const centerY = viewport.height / 2;
  context.save();
  context.strokeStyle = theme === "dark" ? "rgba(242,242,242,0.05)" : "rgba(38,38,38,0.06)";
  context.lineWidth = 1;
  [120, 220].forEach((radius, index) => {
    context.beginPath();
    context.setLineDash(index ? [3, 5] : []);
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.stroke();
  });
  context.setLineDash([]);
  context.strokeStyle = theme === "dark" ? "rgba(242,242,242,0.035)" : "rgba(38,38,38,0.04)";
  context.beginPath();
  context.moveTo(centerX - 330, centerY);
  context.lineTo(centerX + 330, centerY);
  context.moveTo(centerX, centerY - 330);
  context.lineTo(centerX, centerY + 330);
  context.stroke();
  context.restore();
}

function drawBounds(context, camera, viewport, theme) {
  if (!camera.showBounds) return;
  const project = (x, y, z) => projectPoint(x, y, z, undefined, camera, viewport);
  const corners = BOUNDS_VERTICES.map(([x, y, z]) => project(x, y, z));
  context.save();
  context.strokeStyle = theme === "dark" ? "rgba(242,242,242,0.10)" : "rgba(38,38,38,0.12)";
  context.lineWidth = 1;
  context.setLineDash([3, 5]);
  for (const [start, end] of BOUNDS_EDGES) {
    context.beginPath();
    context.moveTo(corners[start].x, corners[start].y);
    context.lineTo(corners[end].x, corners[end].y);
    context.stroke();
  }
  context.restore();

  const origin = project(0, 0, 0);
  const axes = [
    { point: project(90, 0, 0), label: "X", color: theme === "dark" ? "rgba(242,242,242,0.45)" : "rgba(38,38,38,0.45)" },
    { point: project(0, -90, 0), label: "Y", color: theme === "dark" ? "rgba(242,242,242,0.45)" : "rgba(38,38,38,0.45)" },
    { point: project(0, 0, 90), label: "Z", color: theme === "dark" ? "rgba(243,168,113,0.75)" : "rgba(144,77,24,0.72)" },
  ];
  context.save();
  context.font = "600 9px ui-monospace, SFMono-Regular, Menlo, monospace";
  for (const axis of axes) {
    context.strokeStyle = axis.color;
    context.fillStyle = axis.color;
    context.beginPath();
    context.moveTo(origin.x, origin.y);
    context.lineTo(axis.point.x, axis.point.y);
    context.stroke();
    context.fillText(axis.label, axis.point.x + 4, axis.point.y + 3);
  }
  context.restore();
}

export function drawGraphFrame(context, {
  nodes,
  edges,
  positions3d,
  positions2d,
  camera,
  viewport,
  theme,
  adjacency,
  time,
}) {
  context.clearRect(0, 0, viewport.width, viewport.height);
  drawRadar(context, viewport, theme);
  drawBounds(context, camera, viewport, theme);

  const focusId = camera.hoverId || camera.selectedId;
  const focus = focusId ? getNeighborhood(adjacency, focusId, 1) : null;
  const projected = nodes.map((node) => {
    const position = positions3d.get(node.id);
    const flatPosition = positions2d.get(node.id);
    const drift = camera.drift && camera.dim === 3 ? Math.sin(time * 0.001 + hashFolder(node.id)) * 2.5 : 0;
    return { node, point: projectNode(node, position, flatPosition, camera, viewport, drift) };
  }).filter((item) => item.point);
  projected.sort((left, right) => right.point.depth - left.point.depth);
  const projectedById = new Map(projected.map(({ node, point }) => [node.id, point]));

  for (const edge of edges) {
    const source = projectedById.get(edge.source);
    const target = projectedById.get(edge.target);
    if (!source || !target) continue;
    const highlighted = focus && (edge.source === focusId || edge.target === focusId);
    context.save();
    context.beginPath();
    context.setLineDash(edge.kind === "semantic" ? [4, 4] : []);
    context.moveTo(source.x, source.y);
    context.lineTo(target.x, target.y);
    context.strokeStyle = linkColor(edge, focus, theme, focusId);
    context.lineWidth = highlighted ? 1.6 : 1;
    context.stroke();
    context.restore();
  }

  for (const { node, point } of projected) {
    const selected = node.id === camera.selectedId;
    const hovered = node.id === camera.hoverId;
    const neighbor = focus ? focus.has(node.id) : true;
    const depthAlpha = Math.max(0.32, Math.min(1, 0.78 - point.depth / 420));
    const radius = (selected ? 7.5 : hovered ? 6.5 : 5) * Math.max(0.7, Math.min(1.35, point.scale));
    context.save();
    context.globalAlpha = selected ? 1 : depthAlpha * (neighbor ? 1 : 0.5);

    if (node.locked) {
      context.beginPath();
      context.arc(point.x, point.y, radius + 4, 0, Math.PI * 2);
      context.strokeStyle = theme === "dark" ? "#F3A871" : "#904D18";
      context.lineWidth = 1.3;
      context.stroke();
    }
    if (selected) {
      const size = radius + 7.5;
      context.strokeStyle = theme === "dark" ? "#F2F2F2" : "#171717";
      context.lineWidth = 1.2;
      context.strokeRect(point.x - size, point.y - size, size * 2, size * 2);
    }

    context.beginPath();
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.fillStyle = node.degree === 0
      ? (theme === "dark" ? "#080808" : "#F7F7F5")
      : (selected || hovered ? (theme === "dark" ? "#F2F2F2" : "#171717") : folderColor(node.folder, theme));
    context.fill();
    context.strokeStyle = theme === "dark" ? "#080808" : "#F7F7F5";
    context.lineWidth = 1.2;
    if (node.degree === 0) context.setLineDash([2, 2]);
    context.stroke();
    context.setLineDash([]);

    if (selected || hovered || (neighbor && point.scale > 1.05)) {
      context.font = `${selected || hovered ? "600" : "500"} 10px ui-monospace, SFMono-Regular, Menlo, monospace`;
      context.fillStyle = theme === "dark" ? "#F2F2F2" : "#171717";
      context.textAlign = "center";
      context.fillText(node.title, point.x, point.y + radius + 14, 210);
    }
    context.restore();
  }
  return projectedById;
}

export function findHitNode(nodes, projectedById, x, y, radius = 16) {
  let best = null;
  let bestDistance = radius;
  for (const node of nodes) {
    const point = projectedById.get(node.id);
    if (!point) continue;
    const distance = Math.hypot(x - point.x, y - point.y);
    if (distance < bestDistance) {
      best = node;
      bestDistance = distance;
    }
  }
  return best;
}
