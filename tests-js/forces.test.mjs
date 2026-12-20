import assert from "node:assert/strict";
import test from "node:test";
import {
  createGraphSimulation,
  DEFAULT_GRAPH_SETTINGS,
  normalizeGraphSettings,
  reheatGraphSimulation,
  stepGraphSimulation,
} from "../web/graph/forces.mjs";

test("graph force settings clamp stored values and preserve defaults for missing fields", () => {
  const settings = normalizeGraphSettings({ centerStrength: 4, repelStrength: -1, linkDistance: 90, drift: false });
  assert.equal(settings.centerStrength, 1);
  assert.equal(settings.repelStrength, 0);
  assert.equal(settings.linkDistance, 90);
  assert.equal(settings.linkStrength, DEFAULT_GRAPH_SETTINGS.linkStrength);
  assert.equal(settings.drift, false);
});

test("center and repel controls change their corresponding motion", () => {
  const nodes = [{ id: "a" }, { id: "b" }];
  const base = {
    positions3d: new Map([ ["a", { x: 100, y: 0, z: 0 }], ["b", { x: 1000, y: 0, z: 0 }] ]),
    positions2d: new Map([ ["a", { x: 100, y: 0 }], ["b", { x: 1000, y: 0 }] ]),
  };
  const centered = createGraphSimulation(nodes, [], new Map([...base.positions3d].map(([id, point]) => [id, { ...point }])), base.positions2d, {
    ...DEFAULT_GRAPH_SETTINGS, centerStrength: 1, repelStrength: 0,
  });
  const uncentered = createGraphSimulation(nodes, [], new Map([...base.positions3d].map(([id, point]) => [id, { ...point }])), base.positions2d, {
    ...DEFAULT_GRAPH_SETTINGS, centerStrength: 0, repelStrength: 0,
  });
  reheatGraphSimulation(centered);
  reheatGraphSimulation(uncentered);
  stepGraphSimulation(centered, 3);
  stepGraphSimulation(uncentered, 3);
  assert.ok(centered.positions3d.get("a").x < uncentered.positions3d.get("a").x);

  const crowded = createGraphSimulation(nodes, [], new Map([ ["a", { x: 0, y: 0, z: 0 }], ["b", { x: 1, y: 0, z: 0 }] ]), base.positions2d, {
    ...DEFAULT_GRAPH_SETTINGS, centerStrength: 0, repelStrength: 20,
  });
  reheatGraphSimulation(crowded);
  stepGraphSimulation(crowded, 3);
  assert.ok(crowded.positions3d.get("a").x < 0);
  assert.ok(crowded.positions3d.get("b").x > 1);
});

test("link distance changes the target length without changing link strength", () => {
  const nodes = [{ id: "a" }, { id: "b" }];
  const edges = [{ source: "a", target: "b", kind: "wikilink" }];
  function simulationAtDistance(linkDistance) {
    const positions3d = new Map([ ["a", { x: 0, y: 0, z: 0 }], ["b", { x: 200, y: 0, z: 0 }] ]);
    const positions2d = new Map([ ["a", { x: 0, y: 0 }], ["b", { x: 200, y: 0 }] ]);
    const simulation = createGraphSimulation(nodes, edges, positions3d, positions2d, {
      ...DEFAULT_GRAPH_SETTINGS, centerStrength: 0, repelStrength: 0, linkStrength: 1, linkDistance,
    });
    reheatGraphSimulation(simulation);
    stepGraphSimulation(simulation, 3);
    return positions3d.get("a").x;
  }
  assert.ok(simulationAtDistance(80) > simulationAtDistance(200));
});

test("a dragged node stays pinned while linked nodes respond, then rejoins the simulation", () => {
  const nodes = [{ id: "a" }, { id: "b" }];
  const positions3d = new Map([ ["a", { x: 0, y: 0, z: 0 }], ["b", { x: 300, y: 0, z: 0 }] ]);
  const positions2d = new Map([ ["a", { x: 0, y: 0 }], ["b", { x: 300, y: 0 }] ]);
  const simulation = createGraphSimulation(nodes, [{ source: "a", target: "b", kind: "wikilink" }], positions3d, positions2d, {
    ...DEFAULT_GRAPH_SETTINGS,
    centerStrength: 0,
    repelStrength: 0,
    linkStrength: 2,
    linkDistance: 80,
  });
  simulation.pinnedId = "a";
  reheatGraphSimulation(simulation);
  stepGraphSimulation(simulation, 3);
  assert.equal(positions3d.get("a").x, 0);
  assert.ok(positions3d.get("b").x < 300);

  simulation.pinnedId = null;
  reheatGraphSimulation(simulation);
  stepGraphSimulation(simulation, 3);
  assert.ok(positions3d.get("a").x > 0);
});
