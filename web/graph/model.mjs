export function isIndexNode(node) {
  const filename = node.path?.split("/").at(-1) ?? "";
  return /^_?index(?:\.md)?$/i.test(filename);
}

export function createAdjacency(edges) {
  const adjacency = new Map();
  for (const edge of edges) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
    adjacency.get(edge.source).add(edge.target);
    adjacency.get(edge.target).add(edge.source);
  }
  return adjacency;
}

export function getNeighborhood(adjacency, rootId, depth) {
  if (!rootId || depth === "all") return null;
  const visited = new Set([rootId]);
  let frontier = [rootId];
  for (let hop = 0; hop < Number(depth); hop += 1) {
    const next = [];
    for (const id of frontier) {
      for (const other of adjacency.get(id) ?? []) {
        if (visited.has(other)) continue;
        visited.add(other);
        next.push(other);
      }
    }
    frontier = next;
  }
  return visited;
}

export function selectVisibleNodes(nodes, filters, adjacency) {
  let neighborhood = null;
  if (filters.selectedId && filters.depth !== "all") {
    neighborhood = getNeighborhood(adjacency, filters.selectedId, filters.depth);
  }
  return nodes.filter((node) => {
    if (filters.folders.size && !filters.folders.has(node.folder)) return false;
    if (filters.tag && !node.tags.includes(filters.tag)) return false;
    if (!filters.showIndexNotes && isIndexNode(node) && node.id !== filters.selectedId) return false;
    if (!filters.showOrphans && node.degree === 0) return false;
    return !neighborhood || neighborhood.has(node.id);
  });
}
