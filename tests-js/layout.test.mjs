import assert from "node:assert/strict";
import test from "node:test";
import { layoutGraph2d, layoutGraph3d } from "../web/graph/layout.mjs";

const nodes = [
  { id: "a.md", folder: "alpha", title: "Alpha", degree: 2 },
  { id: "b.md", folder: "alpha", title: "Beta", degree: 1 },
  { id: "c.md", folder: "beta", title: "Gamma", degree: 1 },
  { id: "d.md", folder: "beta", title: "Delta", degree: 0 },
  { id: "e.md", folder: "root", title: "Epsilon", degree: 0 },
];
const graph = {
  wikilink_edges: [{ source: "a.md", target: "b.md" }, { source: "b.md", target: "c.md" }],
  semantic_edges: [{ source: "a.md", target: "c.md", score: 0.72 }],
};

test("3D layout assigns deterministic finite coordinates to every note", () => {
  const first = layoutGraph3d(nodes, graph, 1280, 720);
  const second = layoutGraph3d(nodes, graph, 1280, 720);
  assert.deepEqual([...first.keys()].sort(), nodes.map((node) => node.id).sort());
  assert.deepEqual([...first], [...second]);
  for (const position of first.values()) {
    assert.ok(Number.isFinite(position.x));
    assert.ok(Number.isFinite(position.y));
    assert.ok(Number.isFinite(position.z));
  }
});

test("2D layout includes each note with finite planar coordinates", () => {
  const positions = layoutGraph2d(nodes, graph, 390, 844);
  assert.deepEqual([...positions.keys()].sort(), nodes.map((node) => node.id).sort());
  for (const position of positions.values()) {
    assert.ok(Number.isFinite(position.x));
    assert.ok(Number.isFinite(position.y));
    assert.equal("z" in position, false);
  }
  assert.equal(new Set([...positions.values()].map(({ x, y }) => `${x.toFixed(3)}:${y.toFixed(3)}`)).size, nodes.length);
});
