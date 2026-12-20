import assert from "node:assert/strict";
import test from "node:test";
import { createAdjacency, getNeighborhood, selectVisibleNodes } from "../web/graph/model.mjs";

const nodes = [
  { id: "a", folder: "bdk", tags: ["wallet"], degree: 1 },
  { id: "b", folder: "bdk", tags: ["chain"], degree: 2 },
  { id: "c", folder: "research", tags: ["wallet"], degree: 1 },
  { id: "d", folder: "research", tags: [], degree: 0 },
];
const adjacency = createAdjacency([
  { source: "a", target: "b" },
  { source: "b", target: "c" },
]);

test("graph neighborhood expands symmetrically by requested hop depth", () => {
  assert.deepEqual([...getNeighborhood(adjacency, "a", 1)].sort(), ["a", "b"]);
  assert.deepEqual([...getNeighborhood(adjacency, "a", 2)].sort(), ["a", "b", "c"]);
  assert.equal(getNeighborhood(adjacency, "a", "all"), null);
});

test("visible-node filtering composes folder, tag, orphan, and neighborhood rules", () => {
  const visible = selectVisibleNodes(nodes, {
    folders: new Set(["bdk", "research"]),
    tag: "wallet",
    showOrphans: false,
    selectedId: "a",
    depth: 2,
  }, adjacency);
  assert.deepEqual(visible.map((node) => node.id).sort(), ["a", "c"]);

  const folderOnly = selectVisibleNodes(nodes, {
    folders: new Set(["research"]),
    tag: "",
    showOrphans: true,
    selectedId: null,
    depth: "all",
  }, adjacency);
  assert.deepEqual(folderOnly.map((node) => node.id).sort(), ["c", "d"]);
});
